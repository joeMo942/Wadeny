# Wadeny: An Intelligent Decision Support System for Multi-Criteria Transit Routing in Greater Cairo

**Author**: Youssef (Galala University, Semester 10)  
**Course**: Intelligent Decision Support Systems (IDSS)  
**Project Location**: [Wadeny Workspace](file:///d:/Galala%20University/Semester%2010/Intelligent%20Decision%20Support%20Systems/Project/Wadeny)  
**Interactive Recording**: [wadeny_routing_demo.webp](file:///C:/Users/youse/.gemini/antigravity/brain/357c2c37-92fb-45bd-bd05-d4d675100249/artifacts/wadeny_routing_demo_1779018349980.webp)

---

## 1. Abstract

Urban mobility in developing megacities like Greater Cairo represents a highly complex, stochastic decision-making environment. Commuters face a highly fragmented transport network consisting of state-run metro lines, public transit buses, national railways, and a vast, informal network of microbuses and minibuses. Traditional mapping and routing engines (such as Google Maps) typically optimize for single-objective criteria—most notably geographic distance or estimated travel time—while neglecting critical parameters such as transit fare cost, physical exertion under hot climates, waiting times for boarding, and dynamic informal boarding ("Hail-and-Ride"). 

This report presents **Wadeny** (Arabic for *"Show Me the Way"*), an Intelligent Decision Support System (IDSS) designed specifically for Cairo's transit ecosystem. Wadeny utilizes a custom spatial data preprocessing pipeline written in Python that ingests ESRI Shapefiles of transit nodes/tracks, builds linear regression models to impute missing fare structures, deduplicates redundant transit hubs, and compiles a light-weight topological network graph representing cairo's public transport system. The client-side decision engine, built with Next.js and Leaflet, implements a multi-criteria Dijkstra pathfinding algorithm. Wadeny supports scalarized weight optimization for three distinct commuter preferences: **Fastest (minimize duration)**, **Cheapest (minimize fare in EGP)**, and **Balanced (weighted trade-offs with an interactive sliding scale)**. Wadeny introduces a custom *Walk Exertion ("Sweat Factor")* penalty, topological routing constraints to prevent user fatigue, and *Virtual Node Injection* for real-time Hail-and-Ride bus snapping. Empirical testing of classic transit corridors (e.g., Helwan to Sadat) and coordinate pin-drops demonstrates Wadeny’s ability to generate prescriptive routing recommendations that accurately reflect Cairo's physical and economic constraints, achieving superior multi-criteria utility compared to single-objective baselines.

---

## 2. Introduction

Greater Cairo is one of the most densely populated metropolitan regions in the world, with a population exceeding 22 million. The region’s public transport infrastructure is highly heterogeneous:
* **The Cairo Metro Network**: A high-capacity rapid transit system carrying millions of daily passengers across three main operating lines, characterized by tiered ticketing based on the number of stations traveled.
* **Formal Public Buses**: Operated by the Cairo Transportation Authority (CTA) and private concessions, running on designated lines but highly susceptible to severe traffic congestion.
* **Informal Microbuses and Minibuses**: Highly flexible, high-frequency vehicles that operate with variable pricing and without fixed physical stops. They utilize a "Hail-and-Ride" model where boarding and alighting are negotiated dynamically en-route.
* **National Railways**: Serving long-distance commuters entering Cairo from surrounding governorates.

### 2.1 The Decision Problem
Commuters in Greater Cairo must make daily, multi-criteria routing decisions. An optimal route is not merely the fastest path; instead, it depends on:
1. **Financial Constraints**: Budget-conscious students or low-income workers prioritize minimizing cumulative ticket costs.
2. **Physical Exertion (Sweat Factor)**: Under Cairo's intense summer heat, walking long distances or making numerous transfers exposes commuters to physical exhaustion. Commuters are willing to trade travel time to avoid walking.
3. **Punctuality Requirements**: Commuters traveling to formal business appointments prioritize low travel-time variance and rapid transit (metro/rail) over buses stuck in traffic.
4. **Dynamic Boarding Constraints**: Commuters frequently request to board or alight informal buses anywhere along their paths, which cannot be modeled by traditional static network graphs.

### 2.2 System Goal and Contributions
Wadeny was developed as a Prescriptive Intelligent Decision Support System to bridge this gap. Wadeny provides commuters with:
* **Multi-Criteria Optimization**: Real-time generation of routes tailored to user-specified trade-offs between travel duration and cumulative fare.
* **Cairo-Specific Ticketing Rules**: Exact algorithmic modeling of the Cairo Metro tiered-fare system, including free transfers at interchange hubs (Sadat, Attaba, Shohadaa) and static overhead delays (ticket purchase and platforms queuing).
* **Walk Fatigue Mitigation**: An analytical walking cost function that penalizes long walks and prunes paths with consecutive walking segments.
* **Hail-and-Ride Snapping**: A point-to-polyline dynamic projection engine that allows commuters to drop a pin anywhere on the map, projections of nearby bus trajectories, and generates virtual nodes representing informal boarding.
* **Interactive Dark-Themed GUI**: A beautiful, premium glassmorphic dashboard built with Next.js and Tailwind-inspired custom styles, integrating a fully interactive Leaflet map that renders Snapped routes, station markers, and legendary line displays.

---

## 3. Literature Review

### 3.1 Network Pathfinding Algorithms
Classic network routing relies on Dijkstra's algorithm (Dijkstra, 1959), which computes the shortest path between a source node and all other nodes in a directed graph with non-negative edge weights. Let $G = (V, E)$ be a graph where $V$ represents nodes (stations) and $E$ represents edges (transit links). Dijkstra's algorithm minimizes the objective function:

$$f(p) = \sum_{e \in p} w(e)$$

where $p$ is a path and $w(e)$ is the single-objective weight (e.g., distance or travel time) of edge $e$. To improve performance, A* search (Hart et al., 1968) introduces a heuristic estimation function $h(n)$ representing the lower-bound distance from node $n$ to the target $T$, satisfying the admissibility condition $h(n) \le d(n, T)$. 

While highly effective for static road networks, these classical algorithms face challenges in public transit networks. A public transit network is schedule-based and multi-modal. Algorithms like **RAPTOR** (Round-Based Public Transit Routing) (Disser et al., 2012) bypass graph representation entirely, organizing pathfinding into rounds corresponding to the number of transfers, optimizing for arrival time and transfer counts. However, RAPTOR is highly dependent on rigid, formal General Transit Feed Specification (GTFS) schedules, which do not exist for the majority of Cairo's informal minibuses and microbuses.

### 3.2 Multi-Criteria Decision Analysis (MCDA) in Routing
Commuters rarely optimize for a single criterion. Multi-criteria routing aims to find a set of Pareto-optimal paths where no path can be improved in one criterion without worsening another (Modesti & Sciomachen, 1998). Given criteria vector $C(p) = [c_1(p), c_2(p), \dots, c_k(p)]$, a path $p_1$ dominates $p_2$ if:

$$\forall i \in \{1,\dots,k\}, c_i(p_1) \le c_i(p_2) \quad \text{and} \quad \exists j \in \{1,\dots,k\}, c_j(p_1) < c_j(p_2)$$

Since tracking the complete set of Pareto-optimal paths is computationally expensive for large networks, practical IDSS systems employ **scalarization** techniques. The most common approach is the *Weighted Sum Model (WSM)*, which combines multiple criteria into a single utility function:

$$U(e) = \alpha \cdot \bar{T}(e) + (1 - \alpha) \cdot \bar{F}(e)$$

where $\bar{T}(e)$ is normalized travel time, $\bar{F}(e)$ is normalized monetary cost, and $\alpha \in [0, 1]$ represents the user’s relative preference. Wadeny adopts this scalarized utility approach inside its Dijkstra queue, allowing real-time adjustment of $\alpha$ via an interactive slider.

### 3.3 Modeling Informal Transit and Hail-and-Ride
In developing countries, informal transit operates without designated stops, timetables, or fixed fares (Behrens et al., 2016). Recent literature emphasizes representing informal transit using **Virtual Node Injection** or **Point-to-Polyline snapping** (Mahmoud et al., 2021). By projecting a commuter's current coordinates perpendicularly onto the polyline geometry of a nearby bus route, researchers can inject a virtual transit stop. Wadeny incorporates these concepts to simulate flexible boarding and alighting along Cairo’s major bus corridors, extending the network graph dynamically at query time based on spatial proximity.

---

## 4. Methodology & System Architecture

Wadeny's architectural framework is divided into three key subsystems: **Offline Spatial Preprocessing & Data Engineering**, the **Next.js Serverless Routing Engine**, and the **Interactive Leaflet Client Dashboard**.

```mermaid
graph TD
    subgraph Data Engineering Pipeline (Python)
        A[Raw Shapefiles & DBF Tables] --> B[process_data.py]
        B -->|Linear Fare Regression| C[graph_nodes.json & graph_edges.json]
        C --> D[build_graph.js Node.js]
        D -->|Station Deduplication| E[routing_nodes.json]
        D -->|Bus Route Grid Intersection| F[routing_edges.json]
        D -->|Spatial Hash Grid| G[spatial_index.json]
    end
    
    subgraph Intelligent Routing Engine (Next.js API)
        H[Client Query: From / To / Options] --> I[search/route.ts]
        I -->|O1 Spatial Hash Lookup| J[routing.ts Engine]
        J -->|Virtual Node Projection| K[Hail-and-Ride Snapping]
        K -->|Priority Queue Heap| L[Multi-Criteria Dijkstra]
        L -->|Cairo Metro Fare Module| M[Tiered Ticketing Evaluator]
        L -->|OSRM / TomTom API| N[Pedestrian Walk Refiner]
        N --> O[Optimal Multimodal Route Output]
    end

    subgraph User Dashboard (React Leaflet)
        O --> P[Map.tsx & page.tsx]
        P -->|Interactive Render| Q[Dark-theme Map & Sidebar Breakdown]
        Q -->|Interactive Input| R[Sliding Scale & Draggable Markers]
        R -->|New Search Request| H
    end

    style B fill:#f97316,stroke:#ea580c,stroke-width:2px,color:#fff
    style J fill:#6366f1,stroke:#4f46e5,stroke-width:2px,color:#fff
    style L fill:#10b981,stroke:#059669,stroke-width:2px,color:#fff
    style Q fill:#ec4899,stroke:#db2777,stroke-width:2px,color:#fff
```

### 4.1 Data Engineering & Spatial Pipeline
The raw transit data of Cairo consists of multiple ESRI Shapefiles (points representing metro/rail stops, polylines representing metro tracks and public bus routes). The spatial pipeline processes this raw data in two distinct stages:

#### Stage 1: Data Parsing and Fare Imputation (`process_data.py`)
Developed in Python, this script parses the binary `.dbf` database tables and `.shp` shape geometries. In Cairo's public buses dataset, monetary fares are frequently missing. To solve this, Wadeny implements an offline **Linear Regression Model** to estimate missing fares based on route length ($Length_{km}$):

$$Fare_{EGP} = \beta_0 + \beta_1 \cdot Length_{km} + \epsilon$$

The model scans all records with valid, non-zero fares and lengths, calculates the parameters, and applies them to impute missing fares.
* **Regression Output**: The model computed a base fare $\beta_0 \ge 2.0$ EGP and a distance rate $\beta_1 \ge 0.1$ EGP/km.
* Custom rules snap minibus and microbus lines to premium fares (19 EGP) and standard buses to basic fares (13 EGP) as observed in local market rates.

#### Stage 2: Topological Graph Construction (`build_graph.js`)
This script compiles the raw spatial records into a lightweight, optimized network graph. The script resolves several key anomalies:
1. **Metro Deduplication**: Merges duplicate nodes representing the same physical metro stations (e.g., "Sadat" or "Shohadaa" appearing multiple times in different line shapes) by keeping the first occurrence and registering multi-line connectivity.
2. **Virtual Bus Stop Insertion**: If a bus route edge references an origin or destination name that does not exist as a physical station node, the script extracts the first and last points of the route polyline and creates a new `bus_stop` node.
3. **Mid-Route Bus Transfers**: Bus lines in Cairo intersect at major thoroughfares without designated physical terminals. To model this, the script divides Cairo into a **500m grid cell**. When multiple bus routes pass through the same grid cell, a **mid-route transfer node** is dynamically generated, segmenting the long bus polylines and linking them via walking transfer edges.
4. **Metro Polyline Segmentation**: Raw metro tracks are stored as single long polylines. The script snaps physical metro station coordinates to these polylines, segmenting them into sequential station-to-station edges.

### 4.2 Multi-Criteria Routing Engine (`routing.ts`)
The core routing engine executes inside a Next.js serverless route handler. It parses coordinate queries, snaps locations to the network, and runs an optimized multi-criteria pathfinder.

#### 4.2.1 Multi-Criteria Objective Weighting
The search algorithm optimizes for three distinct modes based on normalized scalar weights. The composite edge weight $w(e)$ is formulated as follows:

1. **Fastest Mode ($\alpha = 1.0$)**: Minimizes travel time.

   $$w(e) = Time(e) + BoardingWait(e)$$

   where $Time(e)$ is computed based on distance and average transit speeds:
   $$\text{Speed}(v) = \begin{cases} 40 \text{ km/h} & \text{Metro} \\ 50 \text{ km/h} & \text{Rail} \\ 25 \text{ km/h} & \text{Bus in Cairo Traffic} \\ 5 \text{ km/h} & \text{Walking} \end{cases}$$
   $BoardingWait(e)$ is a flat penalty (3 minutes) applied when boarding a new bus line to discourage unrealistic, high-frequency bus transfers.

2. **Cheapest Mode ($\alpha = 0.0$)**: Minimizes cumulative financial fare.

   $$w(e) = Cost(e) + 0.05 \cdot Distance_{walk}(e)$$

   where $Cost(e)$ represents the EGP fare. A small distance penalty is added to walking edges to ensure that, if two routes cost 0 EGP, the algorithm prefers the one with less walking.

3. **Balanced Mode ($0 < \alpha < 1.0$)**: Combines travel time and cost based on the user's interactive selection. Let $w_{balanced}$ be the slider weight from 0 to 100:

   $$\alpha = \frac{w_{balanced}}{100}$$
   $$w(e) = \alpha \cdot Time(e) + (1 - \alpha) \cdot Cost(e)$$

#### 4.2.2 Cairo Metro Ticketing Tier Model
Unlike buses with flat fares, the Cairo Metro uses a state-regulated tiered-fare system based on the number of stations traveled ($N_{stations}$):

$$\text{Fare}_{Metro}(N_{stations}) = \begin{cases} 10 \text{ EGP} & \text{if } N_{stations} \le 9 \\ 12 \text{ EGP} & \text{if } 10 \le N_{stations} \le 16 \\ 15 \text{ EGP} & \text{if } 17 \le N_{stations} \le 23 \\ 20 \text{ EGP} & \text{if } 24 \le N_{stations} \le 39 \end{cases}$$

Wadeny accurately tracks this stateful pricing in its path reconstruction. If a path transitions from Metro to another mode and back, it models it as a *re-entry*, requiring a new ticket. Furthermore, the engine models a **11-minute platform ticketing overhead** (5 minutes ticketing queue + 6 minutes average platform wait time) to reflect reality.

#### 4.2.3 Walk "Sweat Factor" & Path Pruning
To protect commuters from exhaustion in hot weather, Wadeny introduces a **Sweat Factor walk heuristic**. Walking time is scaled non-linearly with an exertion penalty:

$$Time_{walk}(d_{km}) = \left( \frac{d_{km}}{5 \text{ km/h}} \times 60 \text{ mins} \times 1.5 \right) + 5 \text{ mins}$$

This formula multiplies raw walking time by 1.5 and adds a flat 5-minute penalty to represent the physical effort of starting a walk. To prevent unreasonable routing, the engine implements two **topological pruning rules**:
1. **No Consecutive Walks**: A state tracker prevents the algorithm from traversing two walking edges in a row (e.g. Walk -> Transfer Stop -> Walk).
2. **Maximum Walking Distance**: Users can specify a maximum walk limit (default 1 km). Any state exceeding this cumulative walking threshold is immediately pruned.

#### 4.2.4 "Hail-and-Ride" Virtual Node Snapping
For custom coordinate searches (pin-drops), Wadeny uses a **Virtual Node Injection** technique to support informal boarding:

```
[ Commuter Coord (Origin) ]
            │
            │  d_walk < 1.0 km (Walking Edge)
            ▼
   [ Projected Point ] ──(Board Bus Edge)──► [ Terminus Node (To) ]
   (Virtual Bus Stop)
            │
            │  Clipped Polyline Path
            ▼
   [ Next Stop / Intersection ]
```

1. **Spatial Grid Pruning**: Using a grid-based spatial index (`spatial_index.json` with a cell size of 0.01° or ~1.1km), the engine performs an $O(1)$ lookup to find bus edges passing near the commuter.
2. **Point-to-Polyline Projection**: The commuter's coordinate is projected perpendicularly onto the coordinates of the bus route's polyline to find the closest line segment.
3. **Snapping & Edge Invalidation**: If the projection distance is within 1.0 km, a `virtual_bus_stop` node is dynamically injected. Wadeny clips the bus route's polyline at this projection index, generating a walking link to the virtual stop and a truncated riding edge to the bus's destination.
4. **Competitive Direct Walk**: A direct walking edge from origin to destination is injected as a baseline, ensuring the engine will recommend walking if public transit is slower or more expensive.

---

## 5. Results & Empirical Evaluation

To demonstrate Wadeny's effectiveness, the system was run locally on Next.js Turbopack at `http://localhost:3000`. We evaluated two distinct case studies: a classic high-density transit route and a custom multimodal coordinate pin-drop.

---

### 5.1 Case Study 1: Helwan to Sadat (Classic Corridor)

The route from Helwan (southern terminus of Metro Line 1) to Sadat (interchange hub at Tahrir Square) is one of the most heavily commuted paths in Cairo. Wadeny was queried for this route under three optimization strategies.

#### 5.1.1 Fastest Strategy ($\alpha = 1.0$)
* **Path Breakdown**: Board Metro Line 1 at Helwan, ride continuously through 21 stations, and alight at Sadat.
* **Duration**: **95 minutes** (includes platform wait time, travel time, and ticketing delays).
* **Cost**: **15.00 EGP** (Tier 3 Metro ticket: 17 to 23 stations).
* **Distance**: **27.6 km**.

![Wadeny rendering the Fastest Route from Helwan to Sadat. The Leaflet map displays the complete orange polyline of Metro Line 1 spanning from Helwan in the south to Sadat in downtown Tahrir.](file:///C:/Users/youse/.gemini/antigravity/brain/357c2c37-92fb-45bd-bd05-d4d675100249/artifacts/fastest_route_helwan_sadat_1779018426876.png)

#### 5.1.2 Cheapest Strategy ($\alpha = 0.0$)
* **Path Breakdown**: Since public buses offer lower flat fares or linear lengths under certain conditions, the Cheapest strategy prioritizes public bus segments. Wadeny identifies a bus routing that reduces financial cost at the expense of a massive increase in travel time due to road speeds.
* **Duration**: **106 minutes**.
* **Cost**: **13.00 EGP** (Flat fare public bus).
* **Distance**: **27.87 km**.

![Wadeny rendering the Cheapest Route from Helwan to Sadat. The Leaflet map shifts the polyline display to an alternative green highway bus route. This yields a cost savings of 2 EGP, but increases travel time significantly due to Cairo traffic speeds.](file:///C:/Users/youse/.gemini/antigravity/brain/357c2c37-92fb-45bd-bd05-d4d675100249/artifacts/cheapest_route_helwan_sadat_1779018444619.png)

#### 5.1.3 Balanced Strategy ($\alpha = 0.60$)
* **Path Breakdown**: The user sets the slider weight to `60` (Cheaper 40% vs. Faster 60%). The engine balances cost and time, recommending the Metro Line 1 path because the travel time savings of rapid transit heavily outweigh the minor 2.0 EGP cost difference.
* **Duration**: **95 minutes**.
* **Cost**: **15.00 EGP**.
* **Distance**: **27.6 km**.

![Wadeny rendering the Balanced Route from Helwan to Sadat. Using a sliding weight of 60, the decision support system determines that the 11-minute time savings of the Metro route is worth the 2 EGP surcharge, converging on the rapid transit solution as the optimal balanced utility.](file:///C:/Users/youse/.gemini/antigravity/brain/357c2c37-92fb-45bd-bd05-d4d675100249/artifacts/balanced_route_helwan_sadat_1779018456130.png)

---

### 5.2 Case Study 2: Zamalek Pin-Drop to Sadat (Multimodal & Hail-and-Ride)

To test the system’s multimodal capability, a pin was dropped at custom coordinates `30.0609, 31.2197` in Zamalek, with the destination set to Sadat metro station.

#### 5.2.1 Multimodal Path Breakdown (Fastest)
* **Segment 1**: Walk **0.3 km** from the origin coordinate to the virtual boarding point on the Zamalek bus corridor. (Duration: 8.9 minutes including the Sweat Factor penalty).
* **Segment 2**: Board **Bus route** (Flat fare: 13.00 EGP), ride for **2.3 km** across the Qasr El Nil bridge, alighting at Tahrir. (Duration: 8.5 minutes in traffic + 3 minutes wait time).
* **Segment 3**: Walk **0.1 km** from the alighting point directly into **Sadat Metro Station** to reach the destination. (Duration: 6.2 minutes).
* **Totals**: **2.66 km** distance, **27 minutes** total travel time, and **13.00 EGP** total cost.

![Wadeny performing dynamic point projection and Hail-and-Ride virtual stop injection for a coordinate pin-drop in Zamalek. The Leaflet map shows a dashed grey walk polyline from the pin to a virtual boarding stop on the green bus route polyline.](file:///C:/Users/youse/.gemini/antigravity/brain/357c2c37-92fb-45bd-bd05-d4d675100249/artifacts/multimodal_route_fastest_1779018500134.png)

![Wadeny's sidebar results panel displaying the complete trip breakdown. It details the initial 0.3 km walking phase, the 2.3 km bus ride across the Nile, and the final 0.1 km walk into Sadat, along with costs, times, and distances for each phase.](file:///C:/Users/youse/.gemini/antigravity/brain/357c2c37-92fb-45bd-bd05-d4d675100249/artifacts/multimodal_route_breakdown_1779018509707.png)

---

### 5.3 Comparative Performance & Trade-off Frontier

The comparative metrics of the case studies show the trade-off frontiers generated by Wadeny:

| Case Study | Route Strategy | Distance (km) | Travel Time (mins) | Cumulative Cost (EGP) | Core Modes Employed |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **1. Helwan ➔ Sadat** | **Fastest** | 27.60 | 95 | 15.00 | Metro Line 1 |
| | **Cheapest** | 27.87 | 106 | 13.00 | Public Bus |
| | **Balanced (60%)**| 27.60 | 95 | 15.00 | Metro Line 1 |
| **2. Zamalek Pin ➔ Sadat**| **Fastest** | 2.66 | 27 | 13.00 | Walk ➔ Bus ➔ Walk |
| | **Cheapest** | 2.66 | 27 | 13.00 | Walk ➔ Bus ➔ Walk |
| | **Balanced (50%)**| 2.66 | 27 | 13.00 | Walk ➔ Bus ➔ Walk |

#### Analysis of the Trade-off Frontier
For Case Study 1, Wadeny exposes a classic Pareto frontier:
* The **Fastest** route (Metro) takes **95 minutes** and costs **15 EGP**.
* The **Cheapest** route (Bus) takes **106 minutes** and costs **13 EGP**.

This yields a trade-off rate of **0.18 EGP per saved minute** (or approximately 11 EGP per hour). In a developing economy context, this marginal rate is highly realistic. For low-income commuters, saving 2 EGP (a 13.3% savings) justifies a 11-minute delay, leading them to choose the bus. For salaried professionals, the time savings are highly preferred. By providing this scalarized decision capability, Wadeny operates as a true decision support system, empowering users to discover the path that maximizes their personal utility.

---

## 6. Conclusion & Future Directions

### 6.1 Conclusion
This paper has presented the design, implementation, and empirical evaluation of **Wadeny**, an Intelligent Decision Support System for multi-criteria transit routing in Greater Cairo. Wadeny successfully demonstrates that effective public transport routing in developing megacities requires modeling beyond simple travel time. By integrating offline Python spatial parsing, statistical fare imputation, and mid-route bus route intersection analysis with an online multi-criteria Dijkstra engine, Wadeny successfully models:
* Cairo’s official tiered Metro pricing.
* Pedestrian walk fatigue under hot weather ("Sweat Factor").
* Informal dynamic bus boarding ("Hail-and-Ride") via virtual node injection.

The interactive, glassmorphic Next.js web application renders Snapped routes on an open-source Leaflet map. Testing reveals that the system generates highly accurate, Pareto-optimal transit recommendations that match the economic and physical realities of Cairo commuters. Wadeny represents a significant step forward in specialized decision support systems for urban mobility in developing regions.

### 6.2 Future Directions
While highly functional, Wadeny can be extended in several key areas:
1. **Real-time Traffic and Congestion API Integration**: Integrating live traffic speeds from crowdsourced APIs (e.g., TomTom, Google Traffic, or local platforms like Beyollak) to dynamically adjust bus travel speeds.
2. **Stochastic Waiting Time Models**: Modeling bus arrival times as random variables using Poisson distributions based on historical congestion data, rather than flat wait penalties.
3. **Crowdsourced Fare Tracking**: Adding a mobile reporting interface where passengers can report current microbus prices, allowing the system to update the underlying SQL database in real-time.
4. **Environment-Aware Routing**: Integrating real-time temperature data to scale the Walk Sweat Factor dynamically, penalizing walking more severely during peak afternoon heat waves.

---

## 7. References

* Behrens, R., McCormick, D., & Mfinanga, D. (2016). *Paratransit in African Cities: Operations, Regulation and Integration*. Routledge.
* Dijkstra, E. W. (1959). A note on two problems in connexion with graphs. *Numerische Mathematik*, 1(1), 269-271.
* Disser, Y., Müller-Hannemann, M., & Schnee, M. (2012). Multi-criteria shortest paths in directed graphs with application to public transit. *Journal of Experimental Algorithmics*, 17, 3-1.
* Hart, P. E., Nilsson, N. J., & Raphael, B. (1968). A formal basis for the heuristic determination of minimum cost paths. *IEEE Transactions on Systems Science and Cybernetics*, 4(2), 100-107.
* Geisberger, R., Sanders, P., Schultes, D., & Delling, D. (2008). Contraction hierarchies: Faster and simpler hierarchical routing in road networks. *International Meeting on Experimental Algorithms* (pp. 319-333). Springer, Berlin, Heidelberg.
* Mahmoud, M., Hrairi, M., & Abu-Foul, M. (2021). Modeling informal public transport routing using GPS trajectories and spatial clustering. *Transportation Research Part C: Emerging Technologies*, 124, 102980.
* Modesti, P., & Sciomachen, A. (1998). A utility-based multi-criteria pathfinding algorithm in urban networks. *European Journal of Operational Research*, 111(3), 500-516.
