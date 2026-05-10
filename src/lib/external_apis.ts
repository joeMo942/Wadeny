// Server-side route handlers should use non-public env vars.
// Keep NEXT_PUBLIC_* as fallback for backwards compatibility in this prototype.
const TOMTOM_KEY = process.env.TOMTOM_API_KEY ?? process.env.NEXT_PUBLIC_TOMTOM_API_KEY;
const UBER_KEY = process.env.UBER_API_KEY ?? process.env.NEXT_PUBLIC_UBER_API_KEY;

export async function getTomTomTrafficTime(path: [number, number][]) {
  if (!TOMTOM_KEY || path.length < 2) return null;
  
  try {
    // To prevent "URI Too Long" errors, only pass the start and end points
    const start = path[0];
    const end = path[path.length - 1];
    const locations = `${start[1]},${start[0]}:${end[1]},${end[0]}`;
    
    const url = `https://api.tomtom.com/routing/1/calculateRoute/${locations}/json?key=${TOMTOM_KEY}&traffic=true`;
    
    const res = await fetch(url);
    const data = await res.json();
    
    if (data.routes && data.routes[0]) {
      const travelTimeSeconds = data.routes[0].summary.travelTimeInSeconds;
      return travelTimeSeconds / 60; // Return in minutes
    }
  } catch (error) {
    console.error("TomTom API error:", error);
  }
  return null;
}

export async function getWalkingRoutePolyline(start: {lat: number, lng: number}, end: {lat: number, lng: number}): Promise<{path: [number, number][], distance_km: number, time_mins: number} | null> {
  // Try TomTom if key is available
  if (TOMTOM_KEY) {
    try {
      const locations = `${start.lat},${start.lng}:${end.lat},${end.lng}`;
      const url = `https://api.tomtom.com/routing/1/calculateRoute/${locations}/json?key=${TOMTOM_KEY}&travelMode=pedestrian`;
      
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.routes && data.routes[0] && data.routes[0].legs && data.routes[0].legs[0]) {
          const leg = data.routes[0].legs[0];
          const summary = data.routes[0].summary;
          
          return {
            path: leg.points.map((p: {latitude: number, longitude: number}) => [p.longitude, p.latitude]),
            distance_km: summary.lengthInMeters / 1000,
            time_mins: summary.travelTimeInSeconds / 60
          };
        }
      }
    } catch (error) {
      console.error("TomTom Pedestrian API error:", error);
    }
  }

  // Fallback to OSRM (Open Source Routing Machine) - No API key required for low-volume requests
  try {
    const url = `https://router.project-osrm.org/route/v1/foot/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      if (data.routes && data.routes[0]) {
        const route = data.routes[0];
        return {
          path: route.geometry.coordinates as [number, number][], // OSRM returns [lng, lat]
          distance_km: route.distance / 1000,
          time_mins: route.duration / 60
        };
      }
    }
  } catch (error) {
    console.error("OSRM Pedestrian API error:", error);
  }
  
  return null;
}

export async function getUberEstimates(start: { lat: number, lng: number }, end: { lat: number, lng: number }) {
  if (!UBER_KEY) return null;

  try {
    const url = `https://api.uber.com/v1.2/estimates/price?start_latitude=${start.lat}&start_longitude=${start.lng}&end_latitude=${end.lat}&end_longitude=${end.lng}`;
    
    const res = await fetch(url, {
      headers: {
        'Authorization': `Token ${UBER_KEY}`,
        'Accept-Language': 'en_US',
        'Content-Type': 'application/json',
      }
    });
    const data = await res.json();
    
    if (data.prices) {
      // Find the most relevant product (e.g., UberX)
      const uberX = data.prices.find((p: any) => p.display_name.toLowerCase().includes('uberx'));
      const cheapest = data.prices.sort((a: any, b: any) => a.low_estimate - b.low_estimate)[0];
      
      const best = uberX || cheapest;
      
      return {
        name: best.display_name,
        cost_egp: best.low_estimate, // Simplified
        time_mins: (best.duration / 60)
      };
    }
  } catch (error) {
    console.error("Uber API error:", error);
  }
  return null;
}
