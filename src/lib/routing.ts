/**
 * Wadeny Routing Engine
 * 
 * Uses pre-processed lightweight graph data (routing_nodes.json / routing_edges.json)
 * produced by scripts/build_graph.js.
 * 
 * Implements Dijkstra's algorithm with multi-criteria weighting:
 *   - Fastest:  minimize travel time
 *   - Cheapest: minimize cost in EGP
 *   - Balanced: weighted combination
 * 
 * Features:
 *   - "Sweat Factor" heuristic for walking edges
 *   - Topological pruning (no consecutive walks)
 *   - "Hail-and-Ride" dynamic bus boarding/alighting via Virtual Node Injection
 *   - Multi-station radius discovery for entry/exit
 */

import fs from 'fs';
import path from 'path';

// ── Types ────────────────────────────────────────────────────────────

export interface GraphNode {
  id: string;
  name: string;
  lat: number;
  lng: number;
  type: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  type: string;
  name: string;
  distance_km: number;
  cost_egp: number | null;
  path: [number, number][];
  bbox?: [number, number, number, number]; // [minLat, minLng, maxLat, maxLng]
}

export interface RouteOptions {
  maxWalkingDist: number;
  optimization: 'fastest' | 'cheapest' | 'balanced';
  balancedWeight?: number;
  originCoords?: { lat: number; lng: number };
  destCoords?: { lat: number; lng: number };
}

export interface RouteSegment {
  from: GraphNode;
  to: GraphNode;
  type: string;
  name: string;
  distance_km: number;
  cost_egp: number;
  time_mins: number;
  path: [number, number][];
}

export interface RouteResult {
  segments: RouteSegment[];
  path: GraphNode[];
  total_distance_km: number;
  total_time_mins: number;
  total_cost_egp: number;
  summary: string[];
}

// ── Constants ────────────────────────────────────────────────────────

const SPEED: Record<string, number> = {
  metro: 40,
  rail: 50,
  bus: 25, // Cairo bus/minibus average in traffic
  walking: 4,
};

const GRAPH_WALKING_ENABLED = true;
const MAX_STATION_SEARCH_RADIUS_KM = 1.5; // Max radius to find entry/exit stations
const HAIL_AND_RIDE_RADIUS_KM = 1.0;      // Max walk to catch a bus en-route

// ── Data Loading ─────────────────────────────────────────────────────

let nodes: GraphNode[] = [];
let edges: GraphEdge[] = [];

try {
  const nodesPath = path.join(process.cwd(), 'src', 'data', 'routing_nodes.json');
  const edgesPath = path.join(process.cwd(), 'src', 'data', 'routing_edges.json');
  
  if (fs.existsSync(nodesPath)) {
    const rawNodes = JSON.parse(fs.readFileSync(nodesPath, 'utf8'));
    // Filter out rail stops from backend processing as requested, keeping it in raw data
    nodes = rawNodes.filter((n: any) => n.type !== 'rail_stop');
  }
  if (fs.existsSync(edgesPath)) {
    const rawEdges: GraphEdge[] = JSON.parse(fs.readFileSync(edgesPath, 'utf8'));
    // Filter out rail edges from backend processing as requested, keeping it in raw data
    edges = rawEdges.filter((e: any) => e.type !== 'rail').map((e: GraphEdge) => {
      let bbox = e.bbox;
      if (!bbox && e.path && e.path.length > 0) {
        const lats = e.path.map((p: [number, number]) => p[1]);
        const lngs = e.path.map((p: [number, number]) => p[0]);
        bbox = [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)];
      }
      return { ...e, bbox };
    });
  }
} catch (err) {
  console.error('[Wadeny] Failed to load graph data:', err);
}

const nodeByIdGlobal = new Map<string, GraphNode>();
const nodeByNameLower = new Map<string, GraphNode>();
nodes.forEach(n => {
  nodeByIdGlobal.set(n.id, n);
  const key = n.name.toLowerCase().trim();
  if (!nodeByNameLower.has(key)) nodeByNameLower.set(key, n);
});

const adjGlobal = new Map<string, { to: string; edge: GraphEdge }[]>();
nodes.forEach(n => adjGlobal.set(n.id, []));
edges.forEach(e => {
  if (e.from && adjGlobal.has(e.from)) {
    adjGlobal.get(e.from)?.push({ to: e.to, edge: e });
  }
});

// ── Spatial Index Loading ────────────────────────────────────────────
// Grid-based spatial index for O(1) bus route lookups during H&R injection

const busEdgesGlobal = edges.filter(e => e.type === 'bus');

interface SpatialIndex { cellSize: number; index: Record<string, number[]>; }
let spatialIdx: SpatialIndex | null = null;
try {
  const siPath = path.join(process.cwd(), 'src', 'data', 'spatial_index.json');
  if (fs.existsSync(siPath)) {
    spatialIdx = JSON.parse(fs.readFileSync(siPath, 'utf8'));
  }
} catch { /* spatial index is optional, fall back to linear scan */ }

/** Find bus edges near a coordinate using the spatial grid index. Falls back to bbox scan. */
function findNearbyBusEdges(lat: number, lng: number): GraphEdge[] {
  if (spatialIdx) {
    const cellLat = Math.floor(lat / spatialIdx.cellSize);
    const cellLng = Math.floor(lng / spatialIdx.cellSize);
    const candidateIndices = new Set<number>();
    // Check this cell + all 8 neighbors for safety
    for (let dl = -1; dl <= 1; dl++) {
      for (let dc = -1; dc <= 1; dc++) {
        const key = `${cellLat + dl},${cellLng + dc}`;
        const indices = spatialIdx.index[key];
        if (indices) indices.forEach(i => candidateIndices.add(i));
      }
    }
    return [...candidateIndices].map(i => busEdgesGlobal[i]).filter(Boolean);
  }
  // Fallback: linear scan with bbox filter
  return busEdgesGlobal.filter(e => {
    if (!e.bbox) return false;
    const [minLat, minLng, maxLat, maxLng] = e.bbox;
    return lat >= minLat - 0.01 && lat <= maxLat + 0.01 && lng >= minLng - 0.01 && lng <= maxLng + 0.01;
  });
}

// ── Utilities ────────────────────────────────────────────────────────

export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getWalkingWeight(distanceKm: number): number {
  const timeMins = (distanceKm / SPEED.walking) * 60;
  // Sweat Factor: 1.5x multiplier + 5-minute (300s) flat penalty
  return (timeMins * 1.5) + 5;
}

function getRoadFareEGP(e: GraphEdge): number {
  if (e.type !== 'bus') return 0;
  const n = (e.name || '').toLowerCase();
  const isMinibus = n.includes('minibus') || n.includes('microbus') || n.includes('mini bus') || n.includes('mini-bus');
  return isMinibus ? 19 : 13;
}

function isMetroEdge(e: GraphEdge): boolean {
  return e.type === 'metro' || (e.name || '').toLowerCase().includes('metro line');
}

function metroFareIncrement(prevEdges: number, nextEdges: number, metroUsedBefore: boolean): number {
  const prevStations = prevEdges + 1;
  const nextStations = nextEdges + 1;
  let inc = 0;
  if (!metroUsedBefore && nextEdges > 0) inc += 10;
  if (prevStations <  10 && nextStations >= 10) inc += 2;
  if (prevStations <  17 && nextStations >= 17) inc += 3;
  if (prevStations <  24 && nextStations >= 24) inc += 5;
  return inc;
}

function getMetroFare(edgesTraveled: number): number {
  const stations = edgesTraveled + 1;
  if (stations <=  9) return 10;
  if (stations <= 16) return 12;
  if (stations <= 23) return 15;
  if (stations <= 39) return 20;
  return 20;
}

function isMetroExitWalk(edge: GraphEdge, nodeLookup: Map<string, GraphNode>): boolean {
  if (edge.type !== 'walking') return false;
  const fromNode = nodeLookup.get(edge.from);
  const toNode   = nodeLookup.get(edge.to);
  const stationTypes = new Set(['metro_stop']);
  return stationTypes.has(fromNode?.type ?? '') && stationTypes.has(toNode?.type ?? '');
}

// ── Point-to-Polyline Projection ─────────────────────────────────────

function projectPointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): { x: number, y: number, t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return { x: ax, y: ay, t: 0 };
  let t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
  t = Math.max(0, Math.min(1, t));
  return { x: ax + t * dx, y: ay + t * dy, t };
}

function findClosestPointOnPolyline(lat: number, lng: number, path: [number, number][]): { lat: number, lng: number, index: number, dist: number } {
  let bestDist = Infinity;
  let bestPoint = { lat: 0, lng: 0, index: 0 };

  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const proj = projectPointToSegment(lng, lat, a[0], a[1], b[0], b[1]);
    const d = haversine(lat, lng, proj.y, proj.x);
    if (d < bestDist) {
      bestDist = d;
      bestPoint = { lat: proj.y, lng: proj.x, index: i };
    }
  }
  return { ...bestPoint, dist: bestDist };
}

// ── Dijkstra Routing ─────────────────────────────────────────────────

function findRouteCore(
  startId: string,
  endId: string,
  optimization: RouteOptions['optimization'],
  balancedWeight: number,
  adj: Map<string, { to: string; edge: GraphEdge }[]>,
  nodeLookup: Map<string, GraphNode>,
  maxWalkingDist: number
): { pathNodes: GraphNode[]; edgesTaken: GraphEdge[] } | null {
  const MAX_STOPS = 39;
  const BUS_BOARDING_PENALTY_MINS = 3; // Wait time for boarding a new bus
  type State = { nodeId: string; metroUsed: 0 | 1; metroStops: number; consecutiveWalks: number; totalWalkKm: number };
  const keyOf = (s: State) => `${s.nodeId}|${s.metroUsed}|${s.metroStops}|${s.consecutiveWalks}|${Math.round(s.totalWalkKm * 100)}`;

  // ── Binary Min-Heap for O(log N) extract-min ──
  type PQEntry = { key: string; d: number; state: State; lastBusName: string };
  const heap: PQEntry[] = [];
  const heapPush = (entry: PQEntry) => {
    heap.push(entry);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent].d <= heap[i].d) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  };
  const heapPop = (): PQEntry => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1, r = 2 * i + 2;
        if (l < heap.length && heap[l].d < heap[smallest].d) smallest = l;
        if (r < heap.length && heap[r].d < heap[smallest].d) smallest = r;
        if (smallest === i) break;
        [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
        i = smallest;
      }
    }
    return top;
  };

  const startState: State = { nodeId: startId, metroUsed: 0, metroStops: 0, consecutiveWalks: 0, totalWalkKm: 0 };
  const dist = new Map<string, number>();
  const prev = new Map<string, { prevKey: string; edge: GraphEdge }>();

  dist.set(keyOf(startState), 0);
  heapPush({ key: keyOf(startState), d: 0, state: startState, lastBusName: '' });

  while (heap.length > 0) {
    const { key: uKey, d: uDist, state: u, lastBusName } = heapPop();
    if (uDist > (dist.get(uKey) ?? Infinity)) continue;

    // Early termination: first time we pop the end node, it's optimal
    if (u.nodeId === endId) {
      // Reconstruct path
      const edgesTaken: GraphEdge[] = [];
      const pathNodes: GraphNode[] = [];
      let currKey: string | null = uKey;
      while (currKey) {
        const [nodeId] = currKey.split('|');
        const node = nodeLookup.get(nodeId);
        if (node) pathNodes.unshift(node);
        const info = prev.get(currKey);
        if (!info) break;
        edgesTaken.unshift(info.edge);
        currKey = info.prevKey;
      }
      return { pathNodes, edgesTaken };
    }

    const neighbors = adj.get(u.nodeId) ?? [];
    for (const { to: vId, edge: e } of neighbors) {
      if (!GRAPH_WALKING_ENABLED && e.type === 'walking') continue;
      if (isMetroExitWalk(e, nodeLookup)) continue;

      const isWalk = e.type === 'walking';
      if (isWalk && u.consecutiveWalks >= 1) continue;

      const nextTotalWalk = u.totalWalkKm + (isWalk ? e.distance_km : 0);
      if (nextTotalWalk > maxWalkingDist) continue;

      const metro = isMetroEdge(e);
      const speed = metro ? SPEED.metro : (SPEED[e.type] || 20);
      
      // Boarding penalty for new bus
      const isBus = e.type === 'bus';
      const isNewBusBoarding = isBus && e.name !== lastBusName;
      const boardingPenalty = isNewBusBoarding ? BUS_BOARDING_PENALTY_MINS : 0;
      
      const timeMins = isWalk ? getWalkingWeight(e.distance_km) : (metro ? 4 : (e.distance_km / speed) * 60 + boardingPenalty);

      let edgeCostEGP = 0;
      if (isBus) {
        edgeCostEGP = isNewBusBoarding ? getRoadFareEGP(e) : 0;
      } else if (!metro) {
        edgeCostEGP = e.cost_egp ?? 0;
      }

      let metroUsed: 0 | 1 = u.metroUsed;
      let metroStops = u.metroStops;
      let metroIncEGP = 0;

      if (metro) {
        const prevStops = metroStops;
        const nextStops = Math.min(MAX_STOPS, prevStops + 1);
        metroIncEGP = metroFareIncrement(prevStops, nextStops, metroUsed === 1);
        metroUsed = 1;
        metroStops = nextStops;
      } else if (metroStops > 0) {
        metroUsed = 0;
        metroStops = 0;
      }

      const incCostEGP = edgeCostEGP + metroIncEGP;
      let w = 0;
      switch (optimization) {
        case 'fastest': w = timeMins; break;
        case 'cheapest': 
          // Walk penalty prevents picking walking over public transport just to save cost,
          // but allows it if no transportation is available at all.
          const walkCostPenalty = isWalk ? (e.distance_km * 15.0) : 0;
          w = incCostEGP + walkCostPenalty + (timeMins * 0.01); 
          break;
        case 'balanced': 
          const timeRatio = balancedWeight / 100;
          const costRatio = 1 - timeRatio;
          const walkCostPenaltyBalanced = isWalk ? (e.distance_km * 15.0) : 0;
          w = (timeMins * timeRatio) + ((incCostEGP + walkCostPenaltyBalanced) * costRatio) + (timeMins * 0.0001); 
          break;
      }

      const nextBusName = isBus ? e.name : '';
      const v: State = { nodeId: vId, metroUsed, metroStops, consecutiveWalks: isWalk ? u.consecutiveWalks + 1 : 0, totalWalkKm: nextTotalWalk };
      const vKey = keyOf(v);
      const newDist = uDist + w;
      if (newDist < (dist.get(vKey) ?? Infinity)) {
        dist.set(vKey, newDist);
        prev.set(vKey, { prevKey: uKey, edge: e });
        heapPush({ key: vKey, d: newDist, state: v, lastBusName: nextBusName });
      }
    }
  }

  return null;
}

// ── Public API ───────────────────────────────────────────────────────

export function findNodeByQuery(query: string): GraphNode | undefined {
  if (query.includes(',')) {
    const parts = query.split(',').map(s => parseFloat(s.trim()));
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return findNearestNode(parts[0], parts[1]);
    }
  }
  const byName = nodeByNameLower.get(query.toLowerCase().trim());
  if (byName) return byName;
  const lowerQ = query.toLowerCase().trim();
  for (const [name, node] of nodeByNameLower) {
    if (name.includes(lowerQ) || lowerQ.includes(name)) return node;
  }
  return undefined;
}

export function findNearestNode(lat: number, lng: number): GraphNode {
  if (nodes.length === 0) return { id: 'null', name: 'Unknown', lat, lng, type: 'location' };
  let best = nodes[0];
  let bestDist = Infinity;
  for (const n of nodes) {
    const d = haversine(lat, lng, n.lat, n.lng);
    if (d < bestDist) { bestDist = d; best = n; }
  }
  return best;
}

export function getAllStationNames(): string[] {
  return nodes.map(n => n.name);
}

export function getAllNodes(): GraphNode[] {
  return nodes;
}

export function findRoute(startId: string, endId: string, options: RouteOptions): RouteResult | null {
  const sessionAdj = new Map<string, { to: string; edge: GraphEdge }[]>();
  const sessionNodes = new Map<string, GraphNode>();
  nodeByIdGlobal.forEach((n, id) => sessionNodes.set(id, n));
  adjGlobal.forEach((neighbors, id) => sessionAdj.set(id, [...neighbors]));

  const originCoords = options.originCoords;
  const destCoords = options.destCoords;

  if (originCoords || destCoords) {
    // ── H&R Deduplication Maps ──────────────────────────────────────
    // Track best projection per route name to avoid duplicate virtual edges
    // for the same bus route. Key = route name, Value = { dist, projection data }
    const bestBoardByRoute = new Map<string, { dist: number; proj: ReturnType<typeof findClosestPointOnPolyline>; edge: GraphEdge }>();
    const bestAlightByRoute = new Map<string, { dist: number; proj: ReturnType<typeof findClosestPointOnPolyline>; edge: GraphEdge }>();

    // ── Pre-scan: find best projection per route name (using spatial index) ──
    if (originCoords) {
      const nearbyBoardEdges = findNearbyBusEdges(originCoords.lat, originCoords.lng);
      nearbyBoardEdges.forEach(e => {
        const proj = findClosestPointOnPolyline(originCoords.lat, originCoords.lng, e.path);
        if (proj.dist < HAIL_AND_RIDE_RADIUS_KM) {
          const routeName = e.name;
          const existing = bestBoardByRoute.get(routeName);
          if (!existing || proj.dist < existing.dist) {
            bestBoardByRoute.set(routeName, { dist: proj.dist, proj, edge: e });
          }
        }
      });
    }

    if (destCoords) {
      const nearbyAlightEdges = findNearbyBusEdges(destCoords.lat, destCoords.lng);
      nearbyAlightEdges.forEach(e => {
        const proj = findClosestPointOnPolyline(destCoords.lat, destCoords.lng, e.path);
        if (proj.dist < HAIL_AND_RIDE_RADIUS_KM) {
          const routeName = e.name;
          const existing = bestAlightByRoute.get(routeName);
          if (!existing || proj.dist < existing.dist) {
            bestAlightByRoute.set(routeName, { dist: proj.dist, proj, edge: e });
          }
        }
      });
    }
    
    if (originCoords) {
      const originNode: GraphNode = { id: 'origin', name: 'My Location', lat: originCoords.lat, lng: originCoords.lng, type: 'location' };
      sessionNodes.set('origin', originNode);
      sessionAdj.set('origin', []);
      
      // 1. Connect origin to ALL physical stations within discovery radius.
      nodes.forEach(n => {
        const d = haversine(originCoords.lat, originCoords.lng, n.lat, n.lng);
        if (d < MAX_STATION_SEARCH_RADIUS_KM) {
          sessionAdj.get('origin')?.push({
            to: n.id,
            edge: { from: 'origin', to: n.id, type: 'walking', name: 'Walk to Station', distance_km: d, cost_egp: 0, path: [[originCoords.lng, originCoords.lat], [n.lng, n.lat]] }
          });
        }
      });

      // 2. Connect origin to Hail-and-Ride bus boarding points (deduplicated per route)
      for (const [, best] of bestBoardByRoute) {
        const e = best.edge;
        const proj = best.proj;
        const vNodeId = `v_board_${e.name.replace(/\s+/g, '_')}`;
        const vNode: GraphNode = { id: vNodeId, name: `Board ${e.name}`, lat: proj.lat, lng: proj.lng, type: 'virtual_bus_stop' };
        sessionNodes.set(vNodeId, vNode);
        sessionAdj.get('origin')?.push({ to: vNodeId, edge: { from: 'origin', to: vNodeId, type: 'walking', name: 'Walk to Bus', distance_km: proj.dist, cost_egp: 0, path: [[originCoords.lng, originCoords.lat], [proj.lng, proj.lat]] } });
        let rideDist = 0;
        for (let i = proj.index; i < e.path.length - 1; i++) rideDist += haversine(e.path[i][1], e.path[i][0], e.path[i+1][1], e.path[i+1][0]);
        const ridePath = e.path.slice(proj.index);
        ridePath[0] = [proj.lng, proj.lat];
        if (!sessionAdj.has(vNodeId)) sessionAdj.set(vNodeId, []);
        sessionAdj.get(vNodeId)?.push({ to: e.to, edge: { from: vNodeId, to: e.to, type: 'bus', name: e.name, distance_km: rideDist, cost_egp: e.cost_egp, path: ridePath } });
      }
      startId = 'origin';
    }
    
    if (destCoords) {
      const destNode: GraphNode = { id: 'dest', name: 'Destination', lat: destCoords.lat, lng: destCoords.lng, type: 'location' };
      sessionNodes.set('dest', destNode);
      if (!sessionAdj.has('dest')) sessionAdj.set('dest', []);

      // 1. Connect ALL nearby physical stations to dest
      nodes.forEach(n => {
        const d = haversine(n.lat, n.lng, destCoords.lat, destCoords.lng);
        if (d < MAX_STATION_SEARCH_RADIUS_KM) {
          if (!sessionAdj.has(n.id)) sessionAdj.set(n.id, []);
          sessionAdj.get(n.id)?.push({
            to: 'dest',
            edge: { from: n.id, to: 'dest', type: 'walking', name: 'Walk to Destination', distance_km: d, cost_egp: 0, path: [[n.lng, n.lat], [destCoords.lng, destCoords.lat]] }
          });
        }
      });

      // 2. Connect Hail-and-Ride bus alighting points to dest (deduplicated per route)
      for (const [, best] of bestAlightByRoute) {
        const e = best.edge;
        const proj = best.proj;
        const vNodeId = `v_alight_${e.name.replace(/\s+/g, '_')}`;
        const vNode: GraphNode = { id: vNodeId, name: `Alight ${e.name}`, lat: proj.lat, lng: proj.lng, type: 'virtual_bus_stop' };
        sessionNodes.set(vNodeId, vNode);
        let rideDist = 0;
        for (let i = 0; i < proj.index; i++) rideDist += haversine(e.path[i][1], e.path[i][0], e.path[i+1][1], e.path[i+1][0]);
        const ridePath = e.path.slice(0, proj.index + 1);
        ridePath[ridePath.length - 1] = [proj.lng, proj.lat];
        if (!sessionAdj.has(e.from)) sessionAdj.set(e.from, []);
        sessionAdj.get(e.from)?.push({ to: vNodeId, edge: { from: e.from, to: vNodeId, type: 'bus', name: e.name, distance_km: rideDist, cost_egp: e.cost_egp, path: ridePath } });
        if (!sessionAdj.has(vNodeId)) sessionAdj.set(vNodeId, []);
        sessionAdj.get(vNodeId)?.push({ to: 'dest', edge: { from: vNodeId, to: 'dest', type: 'walking', name: 'Walk to Destination', distance_km: proj.dist, cost_egp: 0, path: [[proj.lng, proj.lat], [destCoords.lng, destCoords.lat]] } });
      }

      // 3. Board-to-Alight Shortcut: If both origin and dest project onto the same bus route,
      // create a direct virtual edge with the clipped polyline in between.
      if (originCoords) {
        for (const [routeName, boardInfo] of bestBoardByRoute) {
          const alightInfo = bestAlightByRoute.get(routeName);
          if (!alightInfo) continue;

          const boardEdge = boardInfo.edge;
          const alightEdge = alightInfo.edge;

          // Directional Validation: boarding point must come BEFORE alighting point
          // on the polyline. We use the edge's path array — both projections must be
          // on the same physical edge (same from/to or at least same path).
          // If they're on different edges of the same route, the shortcut goes
          // board→terminal→alight which is already handled by the graph.
          if (boardEdge === alightEdge && boardInfo.proj.index < alightInfo.proj.index) {
            const boardVNodeId = `v_board_${routeName.replace(/\s+/g, '_')}`;
            const alightVNodeId = `v_alight_${routeName.replace(/\s+/g, '_')}`;

            // Clip the polyline between board and alight points
            const clippedPath = boardEdge.path.slice(boardInfo.proj.index, alightInfo.proj.index + 1);
            clippedPath[0] = [boardInfo.proj.lng, boardInfo.proj.lat];
            clippedPath[clippedPath.length - 1] = [alightInfo.proj.lng, alightInfo.proj.lat];

            let clipDist = 0;
            for (let i = 0; i < clippedPath.length - 1; i++) {
              clipDist += haversine(clippedPath[i][1], clippedPath[i][0], clippedPath[i+1][1], clippedPath[i+1][0]);
            }

            if (!sessionAdj.has(boardVNodeId)) sessionAdj.set(boardVNodeId, []);
            sessionAdj.get(boardVNodeId)?.push({
              to: alightVNodeId,
              edge: {
                from: boardVNodeId, to: alightVNodeId,
                type: 'bus', name: routeName,
                distance_km: clipDist,
                cost_egp: boardEdge.cost_egp,
                path: clippedPath
              }
            });
          }
        }

        // 4. Competitive Direct Walk
        const d = haversine(originCoords.lat, originCoords.lng, destCoords.lat, destCoords.lng);
        sessionAdj.get('origin')?.push({
          to: 'dest',
          edge: { from: 'origin', to: 'dest', type: 'walking', name: 'Direct Walk', distance_km: d, cost_egp: 0, path: [[originCoords.lng, originCoords.lat], [destCoords.lng, destCoords.lat]] }
        });
      }
      endId = 'dest';
    }
  }

  const res = findRouteCore(startId, endId, options.optimization, options.balancedWeight ?? 60, sessionAdj, sessionNodes, options.maxWalkingDist || 10);
  if (!res) return null;
  const { pathNodes, edgesTaken } = res;

  // ── Post-process: merge consecutive bus segments from the same route ──
  // This catches any remaining duplicates that slipped through Dijkstra
  const mergedEdges: GraphEdge[] = [];
  for (let i = 0; i < edgesTaken.length; i++) {
    const curr = edgesTaken[i];
    const prev = mergedEdges.length > 0 ? mergedEdges[mergedEdges.length - 1] : null;
    if (prev && prev.type === 'bus' && curr.type === 'bus' && prev.name === curr.name) {
      // Merge: extend prev edge to cover curr
      prev.to = curr.to;
      prev.distance_km += curr.distance_km;
      if (curr.path && curr.path.length > 0) {
        // Append path (skip first point to avoid duplicate)
        prev.path = [...prev.path, ...curr.path.slice(1)];
      }
      // Don't double-count fare — same ride
    } else {
      mergedEdges.push({ ...curr });
    }
  }

  let totalDist = 0; let totalTime = 0; let totalCost = 0;
  const metroTickets: { startSegIdx: number; stopCount: number; segIndices: number[] }[] = [];
  let currentTicket: { startSegIdx: number; stopCount: number; segIndices: number[] } | null = null;
  const segments: RouteSegment[] = [];
  const summary: string[] = [];

  for (let i = 0; i < mergedEdges.length; i++) {
    const e = mergedEdges[i];
    const fromNode = sessionNodes.get(e.from)!;
    const toNode = sessionNodes.get(e.to)!;
    const metro = isMetroEdge(e);
    const isWalk = e.type === 'walking';
    const speed = metro ? SPEED.metro : (SPEED[e.type] || 20);
    const time = isWalk ? (e.distance_km / SPEED.walking) * 60 : (metro ? 4 : (e.distance_km / speed) * 60);
    let cost = 0;
    if (metro) {
      if (!currentTicket) currentTicket = { startSegIdx: segments.length, stopCount: 0, segIndices: [] };
      currentTicket.stopCount++;
      currentTicket.segIndices.push(segments.length);
    } else {
      if (currentTicket) { metroTickets.push(currentTicket); currentTicket = null; }
      cost = e.type === 'bus' ? getRoadFareEGP(e) : (e.cost_egp ?? 0);
      totalCost += cost;
    }
    totalDist += e.distance_km;
    totalTime += time;
    let segPath = e.path ? [...e.path] : [];
    if (segPath.length >= 2) {
      segPath[0] = [fromNode.lng, fromNode.lat];
      segPath[segPath.length - 1] = [toNode.lng, toNode.lat];
    } else {
      segPath = [[fromNode.lng, fromNode.lat], [toNode.lng, toNode.lat]];
    }
    segments.push({ from: fromNode, to: toNode, type: metro ? 'metro' : e.type, name: e.name, distance_km: e.distance_km, cost_egp: cost, time_mins: time, path: segPath });
  }
  if (currentTicket) metroTickets.push(currentTicket);
  for (const ticket of metroTickets) {
    const fare = getMetroFare(ticket.stopCount);
    totalCost += fare; totalTime += 11;
    segments[ticket.startSegIdx].time_mins += 11;
    segments[ticket.startSegIdx].cost_egp = fare;
    for (const idx of ticket.segIndices) if (idx !== ticket.startSegIdx) segments[idx].cost_egp = 0;
  }
  let lastMode = '';
  for (const s of segments) {
    if (s.name !== lastMode) {
      lastMode = s.name;
      if (s.type === 'metro') summary.push(`🚇 Metro (${s.name})`);
      else if (s.type === 'bus') summary.push(`🚌 Bus: ${s.name}`);
      else summary.push(`🚶 Walk`);
    }
  }
  return { segments, path: pathNodes, total_distance_km: Math.round(totalDist * 100) / 100, total_time_mins: Math.round(totalTime), total_cost_egp: Math.round(totalCost * 100) / 100, summary };
}
