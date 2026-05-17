'use client';

import { MapContainer, TileLayer, Polyline, Marker, Popup, CircleMarker, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useState, useCallback } from 'react';
import L from 'leaflet';

// Fix default Leaflet marker icon paths
const defaultIcon = L.icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const startIcon = L.icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-green.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const endIcon = L.icon({
  iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-red.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

const DEFAULT_CENTER: [number, number] = [30.0444, 31.2357];

const ROUTE_COLORS: Record<string, string> = {
  metro: '#6366f1',
  bus: '#10b981',
  walking: '#22d3ee',
};

// Metro line colors (distinct, vibrant)
const LINE_COLORS: Record<number, string> = {
  1: '#f97316', // Orange
  2: '#a855f7', // Purple
  3: '#3b82f6', // Blue
};

const LINE_NAMES: Record<number, string> = {
  1: 'Line 1 — Helwan ↔ New El-Marg',
  2: 'Line 2 — Shubra El-Kheima ↔ El-Mounib',
  3: 'Line 3 — Adly Mansour ↔ Kit Kat / Imbaba',
};

const FARE_RULES = [
  { max: 9,   label: '1–9 stations',   fare: 10 },
  { max: 16,  label: '10–16 stations', fare: 12 },
  { max: 23,  label: '17–23 stations', fare: 15 },
  { max: 39,  label: '24–39 stations', fare: 20 },
];

interface MetroStation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  lines: number[];
}

function RouteFit({ segments }: { segments: any[] }) {
  const map = useMap();
  useEffect(() => {
    if (segments && segments.length > 0) {
      const bounds = L.latLngBounds([]);
      segments.forEach((seg: any) => {
        if (seg.path) {
          seg.path.forEach((p: [number, number]) => {
            bounds.extend([p[1], p[0]]);
          });
        }
        // Also include from/to nodes
        bounds.extend([seg.from.lat, seg.from.lng]);
        bounds.extend([seg.to.lat, seg.to.lng]);
      });
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [80, 80] });
      }
    }
  }, [segments, map]);
  return null;
}

function MapClickHandler({ onMapClick, selectionMode }: { onMapClick: (lat: number, lng: number) => void, selectionMode: 'from' | 'to' | null }) {
  useMapEvents({
    click: (e) => {
      if (selectionMode) {
        onMapClick(e.latlng.lat, e.latlng.lng);
      }
    },
  });
  return null;
}

function DraggableMarker({ 
  position, 
  icon, 
  label, 
  isSelecting,
  onDragEnd,
  onConfirm
}: { 
  position: [number, number], 
  icon: L.Icon, 
  label: string, 
  isSelecting?: boolean,
  onDragEnd: (lat: number, lng: number) => void,
  onConfirm?: () => void
}) {
  return (
    <Marker
      draggable={true}
      eventHandlers={{
        dragend: (e) => {
          const marker = e.target;
          const pos = marker.getLatLng();
          onDragEnd(pos.lat, pos.lng);
        },
      }}
      position={position}
      icon={icon}
    >
      <Popup minWidth={120}>
        <div style={{ textAlign: 'center', padding: '4px' }}>
          <div style={{ fontWeight: 600, marginBottom: '8px', fontSize: '14px' }}>{label}</div>
          {isSelecting && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onConfirm?.();
              }}
              style={{
                background: '#6366f1',
                color: 'white',
                border: 'none',
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                width: '100%',
                boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
              }}
            >
              Set Location
            </button>
          )}
        </div>
      </Popup>
    </Marker>
  );
}

// ── Metro Layer Toggle Control ────────────────────────────────────────
function MetroLayerControl({
  showMetro,
  onToggle,
}: {
  showMetro: boolean;
  onToggle: () => void;
}) {
  const map = useMap();

  // Prevent map click-through on the control
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      if (el) {
        L.DomEvent.disableClickPropagation(el);
        L.DomEvent.disableScrollPropagation(el);
      }
    },
    [],
  );

  return (
    <div
      ref={ref}
      style={{
        position: 'absolute',
        top: '16px',
        right: '16px',
        zIndex: 1000,
        background: 'rgba(15,15,25,0.88)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(255,255,255,0.12)',
        borderRadius: '12px',
        padding: '10px 14px',
        cursor: 'pointer',
        userSelect: 'none',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        fontSize: '13px',
        fontWeight: 600,
        color: showMetro ? '#a78bfa' : 'rgba(255,255,255,0.5)',
        transition: 'color 0.2s, border-color 0.2s',
        borderColor: showMetro ? 'rgba(167,139,250,0.4)' : 'rgba(255,255,255,0.12)',
        boxShadow: showMetro ? '0 0 12px rgba(167,139,250,0.2)' : 'none',
      }}
      onClick={onToggle}
      title={showMetro ? 'Hide metro stations' : 'Show metro stations'}
    >
      <span style={{ fontSize: '16px' }}>🚇</span>
      <span>Metro Stations</span>
      <span
        style={{
          width: '10px',
          height: '10px',
          borderRadius: '50%',
          background: showMetro ? '#a78bfa' : 'rgba(255,255,255,0.2)',
          display: 'inline-block',
          flexShrink: 0,
          transition: 'background 0.2s',
        }}
      />
    </div>
  );
}

// ── Metro Stations Layer ──────────────────────────────────────────────
function MetroStationsLayer({ stations }: { stations: MetroStation[] }) {
  return (
    <>
      {stations.map((station) => {
        // Interchange stations: show outer ring + inner dot
        const isInterchange = station.lines.length > 1;
        // Primary line color (first line)
        const primaryColor = LINE_COLORS[station.lines[0]] ?? '#94a3b8';

        return (
          <CircleMarker
            key={station.id}
            center={[station.lat, station.lng]}
            radius={isInterchange ? 8 : 6}
            pathOptions={{
              color: isInterchange ? '#ffffff' : primaryColor,
              fillColor: primaryColor,
              fillOpacity: 0.95,
              weight: isInterchange ? 2 : 1.5,
              opacity: 1,
            }}
          >
            <Popup>
              <div style={{ minWidth: '180px', fontFamily: 'system-ui, sans-serif' }}>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: '14px',
                    marginBottom: '6px',
                    color: '#1a1a2e',
                  }}
                >
                  🚇 {station.name}
                </div>

                {/* Line badges */}
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '8px' }}>
                  {station.lines.map((line) => (
                    <span
                      key={line}
                      style={{
                        background: LINE_COLORS[line],
                        color: '#fff',
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '20px',
                      }}
                    >
                      Line {line}
                    </span>
                  ))}
                  {isInterchange && (
                    <span
                      style={{
                        background: '#e5e7eb',
                        color: '#374151',
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '2px 7px',
                        borderRadius: '20px',
                      }}
                    >
                      Interchange
                    </span>
                  )}
                </div>

                {/* Fare table */}
                <div
                  style={{
                    fontSize: '11px',
                    color: '#374151',
                    borderTop: '1px solid #e5e7eb',
                    paddingTop: '6px',
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: '4px', color: '#6b7280' }}>
                    Metro Fare (per ticket)
                  </div>
                  {FARE_RULES.map((rule, i) => (
                    <div
                      key={i}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '1px 0',
                      }}
                    >
                      <span>{rule.label}</span>
                      <strong style={{ color: '#059669' }}>{rule.fare} EGP</strong>
                    </div>
                  ))}
                  <div
                    style={{
                      marginTop: '5px',
                      fontSize: '10px',
                      color: '#9ca3af',
                      fontStyle: 'italic',
                    }}
                  >
                    Free line-change at interchange stations.
                    Re-entry = new ticket.
                  </div>
                </div>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}
    </>
  );
}

// ── Unified Legend Control ─────────────────────────────────────────────
function MapLegend({ showMetro }: { showMetro: boolean }) {
  return (
    <div
      style={{
        position: 'absolute',
        bottom: '24px',
        right: '16px',
        zIndex: 1000,
        background: 'rgba(10, 10, 18, 0.9)',
        backdropFilter: 'blur(16px)',
        border: '1px solid rgba(255, 255, 255, 0.15)',
        borderRadius: '16px',
        padding: '14px 18px',
        fontSize: '12px',
        color: 'rgba(255, 255, 255, 0.85)',
        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.05)',
        width: '280px',
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div style={{ fontWeight: 700, fontSize: '13px', color: '#a78bfa', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span>🗺️</span> Map Legend
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div style={{ fontWeight: 600, fontSize: '11px', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          Transit Modes
        </div>
        
        {/* Metro Line 1 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            style={{
              width: '24px',
              height: '5px',
              borderRadius: '2.5px',
              background: '#f97316',
              display: 'inline-block',
              flexShrink: 0,
              boxShadow: '0 0 4px rgba(249,115,22,0.5)',
            }}
          />
          <span>Metro Line 1</span>
        </div>

        {/* Metro Line 2 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            style={{
              width: '24px',
              height: '5px',
              borderRadius: '2.5px',
              background: '#a855f7',
              display: 'inline-block',
              flexShrink: 0,
              boxShadow: '0 0 4px rgba(168,85,247,0.5)',
            }}
          />
          <span>Metro Line 2</span>
        </div>

        {/* Metro Line 3 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            style={{
              width: '24px',
              height: '5px',
              borderRadius: '2.5px',
              background: '#3b82f6',
              display: 'inline-block',
              flexShrink: 0,
              boxShadow: '0 0 4px rgba(59,130,246,0.5)',
            }}
          />
          <span>Metro Line 3</span>
        </div>

        {/* Transit Bus */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            style={{
              width: '24px',
              height: '5px',
              borderRadius: '2.5px',
              background: '#10b981',
              display: 'inline-block',
              flexShrink: 0,
              boxShadow: '0 0 4px rgba(16,185,129,0.5)',
            }}
          />
          <span>Cairo Bus / Minibus</span>
        </div>

        {/* Walking Path */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            style={{
              width: '24px',
              height: '5px',
              borderRadius: '2.5px',
              background: 'repeating-linear-gradient(90deg, #22d3ee, #22d3ee 4px, transparent 4px, transparent 8px)',
              display: 'inline-block',
              flexShrink: 0,
              boxShadow: '0 0 4px rgba(34,211,238,0.3)',
            }}
          />
          <span style={{ color: '#22d3ee', fontWeight: 500 }}>Walking Connector</span>
        </div>
      </div>

      {showMetro && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '8px' }}>
          <div style={{ fontWeight: 600, fontSize: '11px', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Station Indicators
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                border: '2px solid #fff',
                background: '#f97316',
                display: 'inline-block',
                flexShrink: 0,
              }}
            />
            <span style={{ color: 'rgba(255,255,255,0.6)' }}>Interchange Station</span>
          </div>
        </div>
      )}
    </div>
  );
}

interface MapProps {
  segments?: any[];
  startNode?: { lat: number; lng: number; name: string } | null;
  endNode?: { lat: number; lng: number; name: string } | null;
  fromValue: string;
  toValue: string;
  selectionMode: 'from' | 'to' | null;
  onPointSelect: (lat: number, lng: number, type?: 'from' | 'to') => void;
  onConfirm: () => void;
}

const parseCoords = (val: string): [number, number] | null => {
  if (!val) return null;
  const parts = val.split(',').map(p => parseFloat(p.trim()));
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return [parts[0], parts[1]];
  }
  return null;
};

export default function Map({ 
  segments, 
  startNode, 
  endNode, 
  fromValue, 
  toValue, 
  selectionMode,
  onPointSelect,
  onConfirm
}: MapProps) {
  const [showMetro, setShowMetro] = useState(true);
  const [metroStations, setMetroStations] = useState<MetroStation[]>([]);
  const [lastSelectionMode, setLastSelectionMode] = useState<'from' | 'to' | null>(null);

  useEffect(() => {
    fetch('/api/metro/stations')
      .then((r) => r.json())
      .then((data) => {
        if (data.stations) setMetroStations(data.stations);
      })
      .catch(() => {/* silently ignore */});
  }, []);

  const fromCoords = parseCoords(fromValue);
  const toCoords = parseCoords(toValue);

  // Component to handle auto-placement when selection mode is enabled
  function AutoPlacer() {
    const map = useMap();
    useEffect(() => {
      if (selectionMode && selectionMode !== lastSelectionMode) {
        const currentVal = selectionMode === 'from' ? fromValue : toValue;
        if (!parseCoords(currentVal)) {
          const center = map.getCenter();
          onPointSelect(center.lat, center.lng, selectionMode);
        }
        setLastSelectionMode(selectionMode);
      } else if (!selectionMode) {
        setLastSelectionMode(null);
      }
    }, [selectionMode, map]);
    return null;
  }

  return (
    <MapContainer
      center={DEFAULT_CENTER}
      zoom={11}
      style={{ height: '100%', width: '100%' }}
      zoomControl={false}
      attributionControl={false}
    >
      <AutoPlacer />
      <TileLayer
        url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
      />

      {/* Metro station layer */}
      {showMetro && metroStations.length > 0 && (
        <MetroStationsLayer stations={metroStations} />
      )}

      {/* Route polylines */}
      {segments && segments.map((seg: any, i: number) => (
        <Polyline
          key={i}
          positions={
            Array.isArray(seg.path) && seg.path.length >= 2
              ? seg.path.map((p: [number, number]) => [p[1], p[0]])
              : [
                  [seg.from.lat, seg.from.lng],
                  [seg.to.lat, seg.to.lng],
                ]
          }
          color={
            seg.type === 'metro'
              ? (seg.name || '').toLowerCase().includes('line 1')
                ? '#f97316'
                : (seg.name || '').toLowerCase().includes('line 2')
                ? '#a855f7'
                : (seg.name || '').toLowerCase().includes('line 3')
                ? '#3b82f6'
                : '#6366f1'
              : ROUTE_COLORS[seg.type] || '#6366f1'
          }
          weight={seg.type === 'walking' ? 4 : 5}
          opacity={0.85}
          dashArray={seg.type === 'walking' ? '6, 6' : undefined}
        />
      ))}

      {/* Origin Marker */}
      {fromCoords && (
        <DraggableMarker 
          position={fromCoords} 
          icon={startIcon} 
          label={startNode?.name || "Start Point"}
          isSelecting={selectionMode === 'from'}
          onDragEnd={(lat, lng) => onPointSelect(lat, lng, 'from')}
          onConfirm={onConfirm}
        />
      )}

      {/* Destination Marker */}
      {toCoords && (
        <DraggableMarker 
          position={toCoords} 
          icon={endIcon} 
          label={endNode?.name || "Destination"}
          isSelecting={selectionMode === 'to'}
          onDragEnd={(lat, lng) => onPointSelect(lat, lng, 'to')}
          onConfirm={onConfirm}
        />
      )}

      {/* Ghost Pin for new selection if point doesn't exist yet */}
      {selectionMode === 'from' && !fromCoords && (
        <div style={{ pointerEvents: 'none' }}>
           {/* We can't easily do a crosshair in Leaflet without a map event, 
               so for now we'll allow click-to-place which immediately creates 
               the draggable marker. */}
        </div>
      )}

      {segments && <RouteFit segments={segments} />}
      <MapClickHandler onMapClick={onPointSelect} selectionMode={selectionMode} />

      {/* Layer controls */}
      <MetroLayerControl showMetro={showMetro} onToggle={() => setShowMetro((v) => !v)} />
      <MapLegend showMetro={showMetro} />
    </MapContainer>
  );
}
