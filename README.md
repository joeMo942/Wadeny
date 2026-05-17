# Wadeny (واديني) — Intelligent Public Transit Decision Support System for Greater Cairo

Wadeny (*Arabic for "Show Me the Way"*) is a premium **Intelligent Decision Support System (IDSS)** tailored specifically for Greater Cairo’s fragmented and multi-modal transit ecosystem. 

Designed for Cairo’s 22+ million commuters, Wadeny bridges the gap left by generic mapping apps by modeling state-regulated Metro ticketing tiers, informal public bus corridors, real-world pedestrian walking speeds under Cairo's hot climate, door-to-door taxi cost comparisons, and dynamic **"Hail-and-Ride"** bus boarding.

---

## 🌟 Key System Features

Wadeny introduces a series of Cairo-specific, state-of-the-art decision-making capabilities:

### 1. Multi-Criteria Dijkstra Pathfinder
Optimizes routes in real-time according to three customizable commuter preferences:
*   ⚡ **Fastest Mode**: Minimizes cumulative travel time.
*   💰 **Cheapest Mode**: Minimizes cumulative ticketing fares (incorporating a Walk Exertion "Sweat Factor" penalty to avoid extreme walking).
*   ⚖️ **Balanced Mode**: Weighted trade-offs with an interactive slider.

### 2. The Equal-Cost Tie-Breaker Heuristic
Public transit networks frequently present routes with identical monetary costs. Standard cost-only pathfinders yield slow, winding paths due to arbitrary tie-breaking. Wadeny introduces a joint-optimality tie-breaker using an infinitesimally small time penalty weight ($Time_{mins} \times 0.0001$). This guarantees the system will **never** recommend a more expensive route, but will **always** choose the fastest route among equal-cost alternatives.

### 3. Cairo Metro Tiered Ticket Model
Accurately models Cairo's state-regulated Metro ticket gates pricing:
*   **10 EGP**: up to 9 stations.
*   **12 EGP**: 10 to 16 stations.
*   **15 EGP**: 17 to 23 stations.
*   **20 EGP**: 24 to 39 stations.
*   Tracks *re-entry ticketing costs* when transferring out of the Metro and back, and applies a realistic **11-minute ticketing/waiting delay**.

### 4. Egyptian Door-to-Door Taxi Comparisons
Provides a dynamic taxi alternative calculated using standard local tariffs: a **15 EGP base fare** + **4 EGP per kilometer** traveled. The dashboard highlights the exact saving amount when taking public transit instead.

### 5. Google Maps Navigation Deep-Linking & Repositioned Walking Notice
For route segments requiring walking, a custom **Walking Recommendation Card** floats elegantly in the top-right corner of the Leaflet map overlay (keeping the sidebar clean). It contains direct coordinate deep-links that launch standard Google Maps for walking directions only.

### 6. Intelligent Pure-Text Autocomplete suggestions
Real-time server-backed autocomplete that filters Cairo's stations case-insensitively as you type. To maximize visual focus, it renders strictly the **pure text name** of the station, stripping away layout-cluttering emojis or tags.

### 7. Decision Engine Merging & UI Simplification Rules
*   **The "Cheapest & Fastest" tab**: Automatically merges "Fastest" and "Cheapest" paths into a single card if their travel metrics match, ensuring no duplicate cards clutter the page.
*   **Balanced Card Pruning**: Automatically hides the "Balanced" tab if the cheapest and fastest routes are identical, keeping user choices straightforward.

### 8. Walking Pace & Rail Filtration Parameters
*   Walking speeds are calibrated to the realistic commuter standard of **$1\text{ km in }15\text{ mins}$ ($4\text{ km/h}$)**.
*   Long-distance National Railways are filtered out of the local pathing interface to ensure clean urban results.

---

## 📸 System Screenshots

### Unified Client Interface & Autocomplete
The glassmorphic dashboard displays clean autocomplete dropdown suggestions, dynamic route savings, door-to-door Cairo taxi comparisons, and the floating Walking Recommendation Notice:

![Wadeny Final Interface showing Autocomplete, Taxi alternative calculations, and floating Leaflet Map overlays.](docs/images/wadeny_final_screenshot.png)

### The Equal-Cost Tie-Breaker Fix
Shows the decision-merging engine in action. After applying our $0.0001 \times Time$ tie-breaker, Cheapest and Fastest match, yielding a single **"Cheapest & Fastest"** option card:

![Fixed Option Cards showing matched Fastest and Cheapest times](docs/images/wadeny_routing_fixed_tied_results.png)

---

## 🛠️ Technology Stack & Architecture

Wadeny is built as a high-performance modern web app:
*   **Framework**: Next.js 15 (React 19, TypeScript, Tailwind-inspired Vanilla CSS Glassmorphic Styling).
*   **Mapping**: Leaflet.js client rendering with Leaflet Markercluster.
*   **Spatial Operations**: Turf.js (Point-to-polyline projection for snapped dynamic bus stops).
*   **Graph Engine**: Custom static topology compiler resolving mid-route bus transfers, metro segmentations, and transfer grid deduplication.

### Core File Structure
*   [`src/app/page.tsx`](src/app/page.tsx): Main client dashboard, Leaflet coordinates renderer, taxi comparisons, and autocomplete inputs.
*   [`src/app/page.css`](src/app/page.css): Glassmorphic styling, custom scrollbars, animations, and map overlay styling.
*   [`src/lib/routing.ts`](src/lib/routing.ts): Modified Dijkstra multi-criteria routing pathfinder containing our Sweat Exertion formulas and Equal-Cost Tie-Breaker algorithms.
*   [`Wadeny_Project_Report.md`](Wadeny_Project_Report.md): Full academic/technical project report covering abstract, methodology, literature review, references, and all 3 multimodal Cairo transit Case Studies.

---

## 🚀 Getting Started

### Prerequisites
Make sure you have Node.js (version 18 or above) installed on your system.

### 1. Install Dependencies
Run the following command in the project root folder to install all packages:
```bash
npm install
```

### 2. Start the Development Server
Run the local Next.js Turbopack compiler:
```bash
npm run dev
```

### 3. Open the Dashboard
Open your browser and navigate to:
👉 [http://localhost:3000](http://localhost:3000)

---

## 📖 Academic Project Report
The complete IDSS academic project report, detailing methodology, statistical regressions, topological compiling, literature reviews, and three empirical Case Studies is available here:
👉 **[Wadeny Project Report (Wadeny_Project_Report.md)](Wadeny_Project_Report.md)**
