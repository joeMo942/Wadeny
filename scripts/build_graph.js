/**
 * build_graph.js — Pre-process the raw graph data into an optimized, 
 * lightweight routing graph that the Next.js app can consume efficiently.
 * 
 * Problems in the raw data that this script fixes:
 *   1. Duplicate metro stations (e.g. "Sadat" appears 10 times) → deduplicate
 *   2. Bus edges reference origin/destination names that don't exist as nodes → create them
 *   3. graph_edges.json is 32 MB due to huge polyline paths → strip paths for routing
 *   4. Metro edges are whole-line polylines, not station-to-station segments → segment them
 */

const fs = require('fs');
const path = require('path');

const rawNodes = require('../src/data/graph_nodes.json');
const rawEdges = require('../src/data/graph_edges.json');

// ── Haversine ────────────────────────────────────────────────────────
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── 1. DEDUPLICATE METRO/RAIL STATIONS ──────────────────────────────
// Group by name, keep the one with the lowest id number (first occurrence)
const nodesByName = new Map();
rawNodes.forEach(n => {
  const key = n.name.toLowerCase().trim();
  if (!nodesByName.has(key)) {
    nodesByName.set(key, n);
  }
  // If same name exists, prefer the one with lower id number
});

const uniqueNodes = [...nodesByName.values()];
console.log(`Deduplicated: ${rawNodes.length} → ${uniqueNodes.length} unique station nodes`);

// ── 2. CREATE BUS STOP NODES ────────────────────────────────────────
// Bus edges reference origin/destination names that don't exist as nodes.
// Create a node from the first/last point of the bus polyline path.
const busEdges = rawEdges.filter(e => e.type === 'bus');
const existingNames = new Set(uniqueNodes.map(n => n.name.toLowerCase().trim()));

let busNodeId = 1;
busEdges.forEach(e => {
  if (e.origin && !existingNames.has(e.origin.toLowerCase().trim()) && e.path.length > 0) {
    const firstPt = e.path[0]; // [lng, lat]
    uniqueNodes.push({
      id: `bus_stop_${busNodeId++}`,
      name: e.origin,
      lat: firstPt[1],
      lng: firstPt[0],
      type: 'bus_stop',
      project: 'bus_stop'
    });
    existingNames.add(e.origin.toLowerCase().trim());
  }
  if (e.destination && !existingNames.has(e.destination.toLowerCase().trim()) && e.path.length > 0) {
    const lastPt = e.path[e.path.length - 1]; // [lng, lat]
    uniqueNodes.push({
      id: `bus_stop_${busNodeId++}`,
      name: e.destination,
      lat: lastPt[1],
      lng: lastPt[0],
      type: 'bus_stop',
      project: 'bus_stop'
    });
    existingNames.add(e.destination.toLowerCase().trim());
  }
});

console.log(`After adding bus stops: ${uniqueNodes.length} total nodes`);

// ── 3. BUILD LOOKUP FOR FAST NAME→NODE ──────────────────────────────
const nameToNode = new Map();
uniqueNodes.forEach(n => {
  nameToNode.set(n.name.toLowerCase().trim(), n);
});

// ── 4. BUILD ADJACENCY EDGES ────────────────────────────────────────
const adjacency = [];

// 4a. BUS EDGES → direct origin→destination links
let busLinked = 0;
busEdges.forEach(e => {
  const start = nameToNode.get(e.origin?.toLowerCase().trim());
  const end = nameToNode.get(e.destination?.toLowerCase().trim());
  if (start && end && start.id !== end.id) {
    // IMPORTANT: e.distance_km is the entire polyline length, NOT the direct distance.
    // Recalculate the real crow-flies distance between the two endpoints.
    const realDist = haversine(start.lat, start.lng, end.lat, end.lng);
    adjacency.push({
      from: start.id,
      to: end.id,
      type: 'bus',
      name: e.name,
      distance_km: realDist,
      // Default pricing policy (can be refined later with explicit dataset fields):
      // - bus: 13 EGP
      // - minibus/microbus: 19 EGP
      cost_egp: (typeof e.cost_egp === 'number' && !Number.isNaN(e.cost_egp))
        ? e.cost_egp
        : ((e.name || '').toLowerCase().includes('minibus') || (e.name || '').toLowerCase().includes('microbus') ? 19 : 13),
      // Keep path for rendering, but use real distance for time calc
      path: e.path
    });
    busLinked++;
  }
});
console.log(`Bus edges linked: ${busLinked}/${busEdges.length}`);

// 4b. METRO EDGES → segment whole-line polylines into station-to-station links
const metroRailEdgesAll = rawEdges.filter(e => {
  if (e.type !== 'metro' && !e.name.toLowerCase().includes('metro line')) return false;
  if (e.name.includes('Metro Line 4') || e.name.includes('Metro Line 6')) return false;
  return true;
});

// Keep only the longest polyline for each metro line name to avoid parallel skipped-station edges
const longestMetroEdges = new Map();
metroRailEdgesAll.forEach(e => {
  const existing = longestMetroEdges.get(e.name);
  if (!existing || e.path.length > existing.path.length) {
    longestMetroEdges.set(e.name, e);
  }
});
const metroRailEdges = Array.from(longestMetroEdges.values());

// Pre-calculate the closest line distance for each station to avoid false positives in dense areas
const nodeClosestLineDist = new Map();
uniqueNodes.filter(n => n.type === 'metro_stop').forEach(n => {
  let globalMin = Infinity;
  metroRailEdges.forEach(e => {
    for (let i = 0; i < e.path.length; i++) {
      const p = e.path[i];
      const d = haversine(n.lat, n.lng, p[1], p[0]);
      if (d < globalMin) globalMin = d;
    }
  });
  nodeClosestLineDist.set(n.id, globalMin);
});

metroRailEdges.forEach(e => {
  // Find all stations near this polyline
  const stationsNearLine = uniqueNodes
    .filter(n => n.type === 'metro_stop')
    .map(n => {
      // Find the closest point on the polyline and its index
      let minD = Infinity;
      let bestIdx = 0;
      // Search all points for exact ordering
      for (let i = 0; i < e.path.length; i++) {
        const p = e.path[i];
        const d = haversine(n.lat, n.lng, p[1], p[0]);
        if (d < minD) { minD = d; bestIdx = i; }
      }
      return { node: n, dist: minD, pathIdx: bestIdx };
    })
    .filter(x => {
      const globalMin = nodeClosestLineDist.get(x.node.id);
      // It belongs to this line if it is < 500m away, OR it's the station's closest line (up to 1km)
      return x.dist < 0.5 || (x.dist <= globalMin + 0.05 && x.dist < 1.0);
    })
    .sort((a, b) => a.pathIdx - b.pathIdx); // sort along the polyline direction

  // Create sequential station-to-station edges
  for (let i = 0; i < stationsNearLine.length - 1; i++) {
    const uInfo = stationsNearLine[i];
    const vInfo = stationsNearLine[i + 1];
    const u = uInfo.node;
    const v = vInfo.node;
    const d = haversine(u.lat, u.lng, v.lat, v.lng);
    
    const startIdx = Math.min(uInfo.pathIdx, vInfo.pathIdx);
    const endIdx = Math.max(uInfo.pathIdx, vInfo.pathIdx);
    // Slice the exact track points between the two stations
    const segmentPath = e.path.slice(startIdx, endIdx + 1);

    // Avoid duplicate edges
    adjacency.push({
      from: u.id,
      to: v.id,
      type: e.type,
      name: e.name,
      distance_km: d,
      cost_egp: null,
      path: segmentPath
    });
    // Bidirectional
    adjacency.push({
      from: v.id,
      to: u.id,
      type: e.type,
      name: e.name,
      distance_km: d,
      cost_egp: null,
      path: [...segmentPath].reverse()
    });
  }
});

console.log(`Total adjacency edges: ${adjacency.length}`);

// 4c. WALKING TRANSFERS → connect nearby stations with context-aware distances
let walkingLinked = 0;
for (let i = 0; i < uniqueNodes.length; i++) {
  for (let j = i + 1; j < uniqueNodes.length; j++) {
    const u = uniqueNodes[i];
    const v = uniqueNodes[j];
    const d = haversine(u.lat, u.lng, v.lat, v.lng);

    // Determine max walking threshold based on node types
    let maxDist = 0;
    const types = [u.type, v.type].sort().join('-');

    if (types === 'bus_stop-metro_stop' || types === 'bus_stop-rail_stop') {
      // Bus stop to metro/rail station: walk up to 800m
      maxDist = 0.8;
    } else if (types === 'metro_stop-metro_stop' || types === 'metro_stop-rail_stop') {
      // Metro-to-metro line transfer: walk up to 300m (e.g. Sadat, Attaba)
      maxDist = 0.3;
    } else if (types === 'bus_stop-bus_stop') {
      // Bus-to-bus walking: only very close stops (same interchange area)
      maxDist = 0.2;
    }

    if (d > 0 && d < maxDist) {
      adjacency.push({
        from: u.id, to: v.id,
        type: 'walking', name: 'Walking Transfer',
        distance_km: d, cost_egp: 0,
        path: [[u.lng, u.lat], [v.lng, v.lat]]
      });
      adjacency.push({
        from: v.id, to: u.id,
        type: 'walking', name: 'Walking Transfer',
        distance_km: d, cost_egp: 0,
        path: [[v.lng, v.lat], [u.lng, u.lat]]
      });
      walkingLinked++;
    }
  }
}
console.log(`Walking edges linked: ${walkingLinked}`);

// ── 5. DEDUPLICATE ADJACENCY EDGES ──────────────────────────────────
const edgeSet = new Set();
const dedupedAdj = [];
adjacency.forEach(e => {
  const key = `${e.from}_${e.to}_${e.type}`;
  if (!edgeSet.has(key)) {
    edgeSet.add(key);
    dedupedAdj.push(e);
  }
});
console.log(`After dedup: ${dedupedAdj.length} adjacency edges`);

// ── 6. WRITE OUTPUT ─────────────────────────────────────────────────
const outDir = path.join(__dirname, '..', 'src', 'data');

// Lightweight nodes (no path data, just location)
fs.writeFileSync(
  path.join(outDir, 'routing_nodes.json'),
  JSON.stringify(uniqueNodes, null, 2)
);

// Lightweight adjacency list
fs.writeFileSync(
  path.join(outDir, 'routing_edges.json'),
  JSON.stringify(dedupedAdj, null, 2)
);

console.log(`\n✅ Written routing_nodes.json (${uniqueNodes.length} nodes)`);
console.log(`✅ Written routing_edges.json (${dedupedAdj.length} edges)`);

// Stats
const nodeTypes = {};
uniqueNodes.forEach(n => { nodeTypes[n.type] = (nodeTypes[n.type] || 0) + 1; });
console.log('\nNode breakdown:', nodeTypes);

const edgeTypes = {};
dedupedAdj.forEach(e => { edgeTypes[e.type] = (edgeTypes[e.type] || 0) + 1; });
console.log('Edge breakdown:', edgeTypes);
