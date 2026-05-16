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

// Load metro station line info for accurate snapping
let stationNameToLines = new Map();
try {
  const metroStations = require('../src/data/metro_stations.json');
  metroStations.forEach(s => {
    stationNameToLines.set(s.name.toLowerCase().trim(), s.lines);
  });
} catch (e) {
  console.log("Warning: Could not load metro_stations.json for accurate snapping.");
}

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

// ── 2.5. BUILD INTERSECTION NODES FOR MID-ROUTE TRANSFERS ───────────
const CELL_SIZE_INT = 0.005; // 500m grid for intersections
const intersectionGrid = new Map();

busEdges.forEach((e) => {
  if (!e.path) return;
  e.path.forEach((p) => {
    const lng = p[0];
    const lat = p[1];
    const key = Math.floor(lat / CELL_SIZE_INT) + ',' + Math.floor(lng / CELL_SIZE_INT);
    if (!intersectionGrid.has(key)) {
      intersectionGrid.set(key, { routes: new Set(), lat, lng }); // store first point as representative coord
    }
    intersectionGrid.get(key).routes.add(e.name);
  });
});

let transferNodeIdCounter = 1;
const cellToTransferNode = new Map();

for (const [key, cellData] of intersectionGrid.entries()) {
  if (cellData.routes.size > 1) {
    const tNode = {
      id: `transfer_node_${transferNodeIdCounter}`,
      name: `Transit Stop ${transferNodeIdCounter}`,
      lat: cellData.lat,
      lng: cellData.lng,
      type: 'bus_stop',
      project: 'bus_stop'
    };
    transferNodeIdCounter++;
    uniqueNodes.push(tNode);
    cellToTransferNode.set(key, tNode);
  }
}
console.log(`Added ${transferNodeIdCounter - 1} mid-route transfer nodes at intersections.`);

// ── 3. BUILD LOOKUP FOR FAST NAME→NODE ──────────────────────────────
const nameToNode = new Map();
uniqueNodes.forEach(n => {
  nameToNode.set(n.name.toLowerCase().trim(), n);
});

// ── 4. BUILD ADJACENCY EDGES ────────────────────────────────────────
const adjacency = [];

// 4a. BUS EDGES → Segment by mid-route transfer nodes
let busLinked = 0;
let totalBusSegments = 0;

busEdges.forEach(e => {
  const start = nameToNode.get(e.origin?.toLowerCase().trim());
  const end = nameToNode.get(e.destination?.toLowerCase().trim());
  if (start && end && start.id !== end.id && e.path && e.path.length > 0) {
    const cost_egp = (typeof e.cost_egp === 'number' && !Number.isNaN(e.cost_egp))
        ? e.cost_egp
        : ((e.name || '').toLowerCase().includes('minibus') || (e.name || '').toLowerCase().includes('microbus') ? 19 : 13);
        
    let lastNode = start;
    let lastPathIdx = 0;
    
    for (let i = 0; i < e.path.length; i++) {
      const p = e.path[i];
      const key = Math.floor(p[1] / CELL_SIZE_INT) + ',' + Math.floor(p[0] / CELL_SIZE_INT);
      const intersectionNode = cellToTransferNode.get(key);
      
      if (intersectionNode && intersectionNode.id !== lastNode.id) {
        // Calculate distance to this transfer node
        const realDist = haversine(lastNode.lat, lastNode.lng, intersectionNode.lat, intersectionNode.lng);
        // Only segment if the distance is meaningful (e.g., > 50m) to avoid micro-segments
        if (realDist > 0.05) {
          const segmentPath = e.path.slice(lastPathIdx, i + 1);
          adjacency.push({
            from: lastNode.id,
            to: intersectionNode.id,
            type: 'bus',
            name: e.name,
            distance_km: realDist,
            cost_egp,
            path: segmentPath,
            // bounding box approximation based on segment endpoints
            bbox: [Math.min(lastNode.lat, intersectionNode.lat), Math.min(lastNode.lng, intersectionNode.lng), Math.max(lastNode.lat, intersectionNode.lat), Math.max(lastNode.lng, intersectionNode.lng)]
          });
          lastNode = intersectionNode;
          lastPathIdx = i;
          totalBusSegments++;
        }
      }
    }
    
    // Connect remaining path to destination
    const finalDist = haversine(lastNode.lat, lastNode.lng, end.lat, end.lng);
    if (lastNode.id !== end.id) {
      adjacency.push({
        from: lastNode.id,
        to: end.id,
        type: 'bus',
        name: e.name,
        distance_km: finalDist,
        cost_egp,
        path: e.path.slice(lastPathIdx),
        bbox: [Math.min(lastNode.lat, end.lat), Math.min(lastNode.lng, end.lng), Math.max(lastNode.lat, end.lat), Math.max(lastNode.lng, end.lng)]
      });
      totalBusSegments++;
    }
    busLinked++;
  }
});
console.log(`Bus edges linked: ${busLinked}/${busEdges.length} (Segmented into ${totalBusSegments} edges)`);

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
      // If we have line info, strictly respect it
      const nodeName = x.node.name.toLowerCase().trim();
      if (stationNameToLines.has(nodeName)) {
        const allowedLines = stationNameToLines.get(nodeName);
        const currentLineNum = parseInt(e.name.match(/\d+/)?.[0]);
        if (currentLineNum && !allowedLines.includes(currentLineNum)) {
          return false; // Skip if this station doesn't belong to this line
        }
      }

      const globalMin = nodeClosestLineDist.get(x.node.id);
      // It belongs to this line if it is < 800m away, OR it's the station's closest line (up to 1.5km)
      return x.dist < 0.8 || (x.dist <= globalMin + 0.05 && x.dist < 1.5);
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
      type: 'metro',  // Always 'metro' for metro lines, regardless of source edge type
      name: e.name,
      distance_km: d,
      cost_egp: null,
      path: segmentPath,
      bbox: e.bbox
    });
    // Bidirectional
    adjacency.push({
      from: v.id,
      to: u.id,
      type: 'metro',  // Always 'metro' for metro lines
      name: e.name,
      distance_km: d,
      cost_egp: null,
      path: [...segmentPath].reverse(),
      bbox: e.bbox
    });
  }
});

// Diagnostic: check for metro stops that weren't assigned to any metro line
const metroEdgeNodes = new Set();
adjacency.filter(e => e.type === 'metro').forEach(e => { metroEdgeNodes.add(e.from); metroEdgeNodes.add(e.to); });
const disconnectedMetro = uniqueNodes.filter(n => n.type === 'metro_stop' && !metroEdgeNodes.has(n.id));
if (disconnectedMetro.length > 0) {
  console.log(`⚠️  ${disconnectedMetro.length} metro stations not snapped to any line:`);
  disconnectedMetro.forEach(n => {
    let closestDist = Infinity;
    let closestLine = '';
    metroRailEdges.forEach(e => {
      for (let i = 0; i < e.path.length; i++) {
        const d = haversine(n.lat, n.lng, e.path[i][1], e.path[i][0]);
        if (d < closestDist) { closestDist = d; closestLine = e.name; }
      }
    });
    console.log(`   ${n.name} (${n.id}) — closest: ${closestLine} at ${closestDist.toFixed(2)}km`);
  });
}

console.log(`Total adjacency edges: ${adjacency.length}`);

// 4c. WALKING TRANSFERS → connect nearby stations with context-aware distances
// Hub Focus: First, calculate the degree (connectivity) of each node to identify hubs.
const nodeDegree = new Map();
const nodeLines = new Map();
adjacency.forEach(e => {
  nodeDegree.set(e.from, (nodeDegree.get(e.from) || 0) + 1);
  nodeDegree.set(e.to, (nodeDegree.get(e.to) || 0) + 1);
  
  const fromLines = nodeLines.get(e.from) || new Set();
  const toLines = nodeLines.get(e.to) || new Set();
  fromLines.add(e.name);
  toLines.add(e.name);
  nodeLines.set(e.from, fromLines);
  nodeLines.set(e.to, toLines);
});

let walkingLinked = 0;
for (let i = 0; i < uniqueNodes.length; i++) {
  for (let j = i + 1; j < uniqueNodes.length; j++) {
    const u = uniqueNodes[i];
    const v = uniqueNodes[j];
    
    // Intra-Line Restriction: Never walk between nodes on the same line
    const uLines = nodeLines.get(u.id) || new Set();
    const vLines = nodeLines.get(v.id) || new Set();
    const commonLines = [...uLines].filter(l => vLines.has(l));
    if (commonLines.length > 0) continue;

    const d = haversine(u.lat, u.lng, v.lat, v.lng);

    // Determine max walking threshold based on node types
    let maxDist = 0;
    const types = [u.type, v.type].sort().join('-');

    if (types === 'bus_stop-metro_stop' || types === 'bus_stop-rail_stop') {
      // Bus stop to metro/rail station: walk up to 800m
      maxDist = 0.8;
    } else if (types === 'metro_stop-metro_stop' || types === 'metro_stop-rail_stop' || types === 'rail_stop-rail_stop') {
      // Metro/Rail-to-Metro/Rail line transfer: walk up to 300m (e.g. Sadat, Attaba)
      maxDist = 0.3;
    } else if (types === 'bus_stop-bus_stop') {
      // Bus-to-bus walking: only very close stops (300m per directive)
      maxDist = 0.3;
    }

    if (maxDist === 0) continue;

    // Hub Focus: Only allow walking to/from nodes with sufficient connectivity.
    // Bus-to-bus requires higher degree (> 2) to reduce low-value walking edges.
    // Bus-to-metro/rail requires only degree > 1. Very close stops (< 100m) are always allowed.
    const uDeg = nodeDegree.get(u.id) || 0;
    const vDeg = nodeDegree.get(v.id) || 0;
    const isBusToBus = types === 'bus_stop-bus_stop';
    const minDegree = isBusToBus ? 2 : 1;
    const isHub = uDeg > minDegree || vDeg > minDegree;
    if (!isHub && d > 0.1) continue;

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
  const key = `${e.from}_${e.to}_${e.type}_${e.name}`;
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

// ── 7. BUILD SPATIAL INDEX ──────────────────────────────────────────
// Grid-based spatial hash for bus routes: divide Cairo into 0.01° (~1.1km) cells.
// For each cell, store indices of bus edges whose bbox overlaps that cell.
const CELL_SIZE = 0.01;
const spatialIndex = {};
const busEdgesForIndex = dedupedAdj.filter(e => e.type === 'bus');

busEdgesForIndex.forEach((e, idx) => {
  if (!e.bbox && (!e.path || e.path.length === 0)) return;
  let minLat, minLng, maxLat, maxLng;
  if (e.bbox) {
    [minLat, minLng, maxLat, maxLng] = e.bbox;
  } else {
    const lats = e.path.map(p => p[1]);
    const lngs = e.path.map(p => p[0]);
    minLat = Math.min(...lats); minLng = Math.min(...lngs);
    maxLat = Math.max(...lats); maxLng = Math.max(...lngs);
  }
  
  const cellMinLat = Math.floor(minLat / CELL_SIZE);
  const cellMaxLat = Math.floor(maxLat / CELL_SIZE);
  const cellMinLng = Math.floor(minLng / CELL_SIZE);
  const cellMaxLng = Math.floor(maxLng / CELL_SIZE);
  
  for (let clat = cellMinLat; clat <= cellMaxLat; clat++) {
    for (let clng = cellMinLng; clng <= cellMaxLng; clng++) {
      const key = `${clat},${clng}`;
      if (!spatialIndex[key]) spatialIndex[key] = [];
      spatialIndex[key].push(idx);
    }
  }
});

fs.writeFileSync(
  path.join(outDir, 'spatial_index.json'),
  JSON.stringify({ cellSize: CELL_SIZE, index: spatialIndex })
);
console.log(`✅ Written spatial_index.json (${Object.keys(spatialIndex).length} cells, ${busEdgesForIndex.length} bus edges indexed)`);

// Stats
const nodeTypes = {};
uniqueNodes.forEach(n => { nodeTypes[n.type] = (nodeTypes[n.type] || 0) + 1; });
console.log('\nNode breakdown:', nodeTypes);

const edgeTypes = {};
dedupedAdj.forEach(e => { edgeTypes[e.type] = (edgeTypes[e.type] || 0) + 1; });
console.log('Edge breakdown:', edgeTypes);
