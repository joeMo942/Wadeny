import { NextResponse } from 'next/server';
import { findRoute, findNodeByQuery, getAllStationNames } from '@/lib/routing';
import { getWalkingRoutePolyline } from '@/lib/external_apis';

const WALKING_ENABLED = true;

// ── Haversine helper (server-side) ───────────────────────────────────
function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Bus "hail and ride" optimisation ────────────────────────────────
// In Egyptian microbus culture, you board at a stop but can exit ANYWHERE
// along the route. This function checks if the user would save time by
// hopping off the last bus segment earlier (closer to their destination).
function optimiseBusExit(segments: any[], destCoords: { lat: number; lng: number } | undefined) {
  if (!WALKING_ENABLED) return segments;
  if (!destCoords || segments.length === 0) return segments;

  // Only optimise the LAST bus segment (the one closest to the destination)
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    if (seg.type !== 'bus') continue;

    const path: [number, number][] = seg.path; // [lng, lat]
    if (!path || path.length < 2) break;

    // Find the closest point on the bus path to the destination
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let p = 0; p < path.length; p++) {
      const d = haversine(destCoords.lat, destCoords.lng, path[p][1], path[p][0]);
      if (d < bestDist) { bestDist = d; bestIdx = p; }
    }

    // Current walk distance from the bus terminal to destination
    const terminalDist = haversine(
      seg.to.lat, seg.to.lng,
      destCoords.lat, destCoords.lng
    );

    // Only optimise if the mid-route exit saves meaningful walking (>50m)
    if (bestDist < terminalDist - 0.05 && bestIdx < path.length - 1) {
      const exitPoint = path[bestIdx]; // [lng, lat]
      const exitLat = exitPoint[1];
      const exitLng = exitPoint[0];

      // Shorten the bus path to the exit point
      seg.path = path.slice(0, bestIdx + 1);

      // Recalculate bus segment distance (points traversed on path)
      let newDist = 0;
      for (let p = 1; p <= bestIdx; p++) {
        newDist += haversine(path[p-1][1], path[p-1][0], path[p][1], path[p][0]);
      }
      seg.distance_km = Math.max(newDist, 0.1);
      seg.time_mins = (seg.distance_km / 25) * 60;

      // Insert a walking segment from exit point to destination
      const walkDist = bestDist;
      const walkTime = (walkDist / 5) * 60;

      const exitNode = {
        id: 'bus_exit',
        name: `Bus Exit (${seg.name})`,
        lat: exitLat,
        lng: exitLng,
        type: 'bus_exit',
      };

      // Update the bus segment's "to" node to be the exit point
      seg.to = exitNode;

      // Remove any subsequent segments that were already going to the destination
      // (they are now replaced by the new walk)
      const after = segments.splice(i + 1);

      // Add walk from bus exit to destination
      const destNode = after.length > 0 ? after[after.length - 1]?.to : {
        id: 'dest', name: 'Destination',
        lat: destCoords.lat, lng: destCoords.lng, type: 'location'
      };

      segments.push({
        from: exitNode,
        to: destNode,
        type: 'walking',
        name: 'Walk to Destination',
        distance_km: walkDist,
        cost_egp: 0,
        time_mins: walkTime,
        path: [[exitLng, exitLat], [destCoords.lng, destCoords.lat]],
        isBusExit: true,
      });
    }
    break; // Only optimise the last bus segment
  }

  return segments;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { from, to, options } = body;

    if (!from || !to) {
      return NextResponse.json({ error: 'Please provide both "from" and "to" locations.' }, { status: 400 });
    }

    const startNode = findNodeByQuery(from);
    const endNode = findNodeByQuery(to);

    if (!startNode) {
      return NextResponse.json({ 
        error: `Could not find "${from}". Try a station name like "Helwan", "Sadat", or "Maadi".`,
        field: 'from',
        suggestions: getAllStationNames().filter(n => n.toLowerCase().includes(from.toLowerCase().slice(0, 3))).slice(0, 5)
      }, { status: 404 });
    }

    if (!endNode) {
      return NextResponse.json({ 
        error: `Could not find "${to}". Try a station name like "Helwan", "Sadat", or "Maadi".`,
        field: 'to',
        suggestions: getAllStationNames().filter(n => n.toLowerCase().includes(to.toLowerCase().slice(0, 3))).slice(0, 5)
      }, { status: 404 });
    }

    let originCoords: { lat: number; lng: number } | undefined;
    let destCoords: { lat: number; lng: number } | undefined;

    if (from.includes(',')) {
      const parts = from.split(',').map(Number);
      if (parts.length === 2 && !isNaN(parts[0])) originCoords = { lat: parts[0], lng: parts[1] };
    }
    
    if (to.includes(',')) {
      const parts = to.split(',').map(Number);
      if (parts.length === 2 && !isNaN(parts[0])) destCoords = { lat: parts[0], lng: parts[1] };
    }

    const strategies: ('fastest'|'cheapest'|'balanced')[] = ['fastest', 'cheapest', 'balanced'];
    const results: Record<string, any> = {};
    const walkPromises: Promise<void>[] = [];
    const polylineCache = new Map<string, Promise<any>>();

    for (const opt of strategies) {
      const res = findRoute(startNode.id, endNode.id, {
        optimization: opt,
        maxWalkingDist: options?.maxWalkingDist || 1,
        originCoords,
        destCoords
      });

      if (res) {
        // Note: hail-and-ride bus boarding/alighting clipping is applied
        // inside findRoute() via applyHailAndRide() in routing.ts.
        // Totals are already recalculated there — no extra pass needed.

        // Queue walking segments for parallel polyline enhancement
        // Queue walking segments for parallel polyline enhancement
        if (WALKING_ENABLED) {
          for (const seg of res.segments) {
            if (seg.type === 'walking' && seg.path.length <= 10) { // Enhance short pre-baked walks and new location walks
              const p1 = seg.path[0];
              const p2 = seg.path[seg.path.length - 1];
              const cacheKey = `${p1[0]},${p1[1]}_${p2[0]},${p2[1]}`;

              if (!polylineCache.has(cacheKey)) {
                polylineCache.set(cacheKey, getWalkingRoutePolyline(
                  { lat: p1[1], lng: p1[0] },
                  { lat: p2[1], lng: p2[0] }
                ));
              }

              walkPromises.push(
                polylineCache.get(cacheKey)!.then(data => {
                  if (data) {
                    seg.path = data.path;
                    seg.distance_km = data.distance_km;
                    seg.time_mins = data.time_mins;
                  }
                })
              );
            }
          }
        }

        results[opt] = {
          from: startNode.name,
          to: endNode.name,
          ...res
        };
      }
    }

    // Wait for all TomTom API calls in parallel
    await Promise.all(walkPromises);

    // After all walking segments are potentially updated, recalculate totals for each option
    for (const opt in results) {
      const res = results[opt];
      let totalDist = 0;
      let totalTime = 0;
      for (const seg of res.segments) {
        totalDist += seg.distance_km;
        totalTime += seg.time_mins;
      }
      res.total_distance_km = Math.round(totalDist * 100) / 100;
      res.total_time_mins = Math.round(totalTime);
    }

    if (Object.keys(results).length === 0) {
      return NextResponse.json({ 
        error: `No route found between "${startNode.name}" and "${endNode.name}". They may not be connected in the current network.`,
        from_resolved: startNode.name,
        to_resolved: endNode.name,
      }, { status: 404 });
    }

    return NextResponse.json({
      options: results,
      uber: null, // Paused for now
    });
  } catch (error) {
    console.error('[/api/route/search] Error:', error);
    return NextResponse.json({ error: 'Internal server error during route calculation.' }, { status: 500 });
  }
}
