import { NextResponse } from 'next/server';
import { findRoute, findNodeByQuery, getAllStationNames, RouteResult } from '@/lib/routing';
import { getWalkingRoutePolyline } from '@/lib/external_apis';

const WALKING_ENABLED = true;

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
    const results: Record<string, RouteResult & { from: string; to: string }> = {};
    const walkPromises: Promise<void>[] = [];
    const polylineCache = new Map<string, Promise<{ path: [number, number][], distance_km: number, time_mins: number } | null>>();

    for (const opt of strategies) {
      const res = findRoute(startNode.id, endNode.id, {
        optimization: opt,
        maxWalkingDist: options?.maxWalkingDist || 1,
        balancedWeight: options?.balancedWeight ?? 60,
        originCoords,
        destCoords
      });

      if (res) {
        // Queue walking segments for parallel polyline enhancement
        if (WALKING_ENABLED) {
          for (const seg of res.segments) {
            if (seg.type === 'walking' && seg.path.length <= 10) { 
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

    // After all walking segments are potentially updated, recalculate totals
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
        error: `No route found between "${startNode.name}" and "${endNode.name}".`,
        from_resolved: startNode.name,
        to_resolved: endNode.name,
      }, { status: 404 });
    }

    return NextResponse.json({
      options: results,
      uber: null,
    });
  } catch (error) {
    console.error('[/api/route/search] Error:', error);
    return NextResponse.json({ error: 'Internal server error during route calculation.' }, { status: 500 });
  }
}
