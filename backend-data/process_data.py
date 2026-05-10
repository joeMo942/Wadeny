import os
import json
import math
import shapefile
from dbfread import DBF

# Paths
DATA_DIR = r"d:\IDSS\Wadeny\data"
OUTPUT_DIR = r"d:\IDSS\Wadeny"

def get_dbf_path(sub_dir, file_name):
    return os.path.join(DATA_DIR, sub_dir, file_name + ".dbf")

def get_shp_path(sub_dir, file_name):
    return os.path.join(DATA_DIR, sub_dir, file_name + ".shp")

def parse_stops(dbf_path, shp_path, type_label):
    nodes = []
    try:
        table = DBF(dbf_path, encoding='utf-8')
        sf = shapefile.Reader(shp_path)
        shapes = sf.shapes()
        records = list(table)
        
        for i, record in enumerate(records):
            shape = shapes[i]
            # Assuming Points (ShapeType 1)
            if shape.shapeType == 1 and len(shape.points) > 0:
                lon, lat = shape.points[0]
                node_id = f"{type_label}_{record.get('gid', i)}"
                name = record.get('stop_name') or record.get('stop_name_') or f"Stop {i}"
                nodes.append({
                    "id": node_id,
                    "name": name,
                    "lat": lat,
                    "lng": lon,
                    "type": type_label,
                    "project": record.get('project', type_label)
                })
    except Exception as e:
        print(f"Error parsing stops {dbf_path}: {e}")
    return nodes

def build_fare_model(bus_records):
    """
    Build a simple linear regression model: Fare = Base + Rate * Distance
    using known fares to estimate missing ones.
    """
    known_x = []
    known_y = []
    for r in bus_records:
        fare = r.get('fare')
        dist = r.get('len_km')
        if fare is not None and isinstance(fare, (int, float)) and fare > 0:
            if dist is not None and isinstance(dist, (int, float)) and dist > 0:
                known_x.append(dist)
                known_y.append(fare)
    
    if len(known_x) < 2:
        return 5.0, 0.5 # fallback: 5 EGP base + 0.5 per km

    # Simple Linear Regression: y = mx + c
    n = len(known_x)
    sum_x = sum(known_x)
    sum_y = sum(known_y)
    sum_xy = sum(x*y for x, y in zip(known_x, known_y))
    sum_xx = sum(x*x for x in known_x)
    
    denominator = (n * sum_xx - sum_x * sum_x)
    if denominator == 0:
        return 5.0, 0.5
        
    m = (n * sum_xy - sum_x * sum_y) / denominator
    c = (sum_y - m * sum_x) / n
    
    # Ensure sane values (no negative base fare)
    c = max(2.0, c)
    m = max(0.1, m)
    return c, m

def parse_bus_routes(dbf_path, shp_path):
    edges = []
    try:
        table = DBF(dbf_path, encoding='utf-8')
        sf = shapefile.Reader(shp_path)
        shapes = sf.shapes()
        records = list(table)
        
        c, m = build_fare_model(records)
        print(f"Bus Fare Model Built: Base={c:.2f} EGP, Rate={m:.2f} EGP/km")
        
        for i, record in enumerate(records):
            shape = shapes[i]
            # Assuming Polylines (ShapeType 3)
            if shape.shapeType == 3 and len(shape.points) > 0:
                route_id = record.get('route_id') or record.get('trip_id') or f"bus_{i}"
                dist = record.get('len_km', 0)
                fare = record.get('fare')
                
                # Estimate fare if missing
                if fare is None or fare <= 0:
                    fare = c + (m * dist)
                
                # Calculate Bounding Box
                lats = [p[1] for p in shape.points]
                lngs = [p[0] for p in shape.points]
                bbox = [min(lats), min(lngs), max(lats), max(lngs)]
                
                # We store the raw polyline for TomTom API later
                edges.append({
                    "id": route_id,
                    "type": "bus",
                    "name": record.get('route_long', f"Route {route_id}"),
                    "origin": record.get('origin', 'Unknown'),
                    "destination": record.get('destinatio', 'Unknown'),
                    "distance_km": dist,
                    "cost_egp": round(fare, 2),
                    "path": shape.points, # list of [lon, lat]
                    "bbox": bbox
                })
    except Exception as e:
        print(f"Error parsing bus routes {dbf_path}: {e}")
    return edges

def parse_rail_routes(dbf_path, shp_path, type_label):
    edges = []
    try:
        table = DBF(dbf_path, encoding='utf-8')
        sf = shapefile.Reader(shp_path)
        shapes = sf.shapes()
        records = list(table)
        
        for i, record in enumerate(records):
            shape = shapes[i]
            if shape.shapeType == 3 and len(shape.points) > 0:
                route_id = record.get('route_id') or record.get('trip_id') or f"{type_label}_{i}"
                
                # Calculate Bounding Box
                lats = [p[1] for p in shape.points]
                lngs = [p[0] for p in shape.points]
                bbox = [min(lats), min(lngs), max(lats), max(lngs)]

                edges.append({
                    "id": route_id,
                    "type": type_label,
                    "name": record.get('route_long', record.get('route_desc', f"Route {route_id}")),
                    "distance_km": None, # Will be computed later or in routing
                    "cost_egp": None, # Handled dynamically by tier system for metro
                    "path": shape.points,
                    "bbox": bbox
                })
    except Exception as e:
        print(f"Error parsing rail routes {dbf_path}: {e}")
    return edges

def main():
    print("Parsing Nodes (Stops)...")
    metro_nodes = parse_stops(
        get_dbf_path("metro_stops", "metro_stops"),
        get_shp_path("metro_stops", "metro_stops"),
        "metro_stop"
    )
    rail_nodes = parse_stops(
        get_dbf_path("railway_Egypt_stopas", "cairo_rail_projects_stops"),
        get_shp_path("railway_Egypt_stopas", "cairo_rail_projects_stops"),
        "rail_stop"
    )
    all_nodes = metro_nodes + rail_nodes
    print(f"Total Nodes Extracted: {len(all_nodes)}")
    
    print("Parsing Edges (Routes)...")
    bus_edges = parse_bus_routes(
        get_dbf_path("Public_transportation", "processed_trips"),
        get_shp_path("Public_transportation", "processed_trips")
    )
    
    metro_edges = parse_rail_routes(
        get_dbf_path("metro_lineszip", "metro_trips"),
        get_shp_path("metro_lineszip", "metro_trips"),
        "metro"
    )
    
    rail_edges = parse_rail_routes(
        get_dbf_path("railway_Egypt", "cairo_rail_projects"),
        get_shp_path("railway_Egypt", "cairo_rail_projects"),
        "rail"
    )
    
    all_edges = bus_edges + metro_edges + rail_edges
    print(f"Total Edges Extracted: {len(all_edges)} (Buses: {len(bus_edges)}, Metro/Rail: {len(metro_edges) + len(rail_edges)})")
    
    # Save to JSON
    nodes_file = os.path.join(OUTPUT_DIR, "graph_nodes.json")
    edges_file = os.path.join(OUTPUT_DIR, "graph_edges.json")
    
    with open(nodes_file, 'w', encoding='utf-8') as f:
        json.dump(all_nodes, f, ensure_ascii=False, indent=2)
        
    with open(edges_file, 'w', encoding='utf-8') as f:
        json.dump(all_edges, f, ensure_ascii=False, indent=2)
        
    print(f"Graph Data saved to {nodes_file} and {edges_file}")

if __name__ == "__main__":
    main()
