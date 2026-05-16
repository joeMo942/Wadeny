'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import './page.css';

const Map = dynamic(() => import('@/components/Map'), { ssr: false });

export default function Home() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [optimization, setOptimization] = useState<'fastest' | 'cheapest' | 'balanced'>('fastest');
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestionTarget, setSuggestionTarget] = useState<'from' | 'to'>('from');
  const [selectionMode, setSelectionMode] = useState<'from' | 'to' | null>(null);
  const [maxWalkingDist, setMaxWalkingDist] = useState(1);
  const [balancedWeight, setBalancedWeight] = useState(60);

  const handleSearch = async () => {
    if (!from.trim() || !to.trim()) {
      setError('Please enter both a start and destination.');
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    setSuggestions([]);
    try {
      const res = await fetch('/api/route/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, options: { optimization, maxWalkingDist, balancedWeight } })
      });
      const data = await res.json();
      if (data.error) {
        setError(data.error);
        if (data.suggestions) setSuggestions(data.suggestions);
        if (data.field === 'to' || data.field === 'from') setSuggestionTarget(data.field);
      } else {
        setResult(data);
      }
    } catch {
      setError('Could not connect to the server.');
    } finally {
      setLoading(false);
    }
  };

  const onMapClick = (lat: number, lng: number, type?: 'from' | 'to') => {
    const coordString = `${lat.toFixed(6)},${lng.toFixed(6)}`;
    
    // If a type is provided (from a drag event), update that specific field
    if (type === 'from') {
      setFrom(coordString);
      return;
    }
    if (type === 'to') {
      setTo(coordString);
      return;
    }

    // Standard click-to-select logic
    if (selectionMode === 'from') {
      setFrom(coordString);
      setSelectionMode('to');
    } else if (selectionMode === 'to') {
      setTo(coordString);
      setSelectionMode(null);
    }
  };

  const handleConfirm = () => {
    if (selectionMode === 'from') {
      setSelectionMode('to');
    } else if (selectionMode === 'to') {
      setSelectionMode(null);
    }
  };

  const selectedTransport = result?.options?.[optimization] || null;

  // Extract start/end nodes for markers
  const startNode = selectedTransport?.path?.[0] || null;
  const endNode = selectedTransport?.path?.[selectedTransport.path.length - 1] || null;

  // Group segments by name for detailed UI display, merging consecutive same-route bus phases
  const groupedPhases: any[] = [];
  if (selectedTransport?.segments) {
    let currentPhase: any = null;
    for (const seg of selectedTransport.segments) {
      // Merge consecutive bus segments with the same route name (prevents "2 bus passes" display)
      const shouldMerge = currentPhase && currentPhase.name === seg.name;
      if (!shouldMerge) {
        if (currentPhase) groupedPhases.push(currentPhase);
        // Detect Hail-and-Ride: virtual bus stops have IDs starting with "v_board" or "v_alight"
        const isHailAndRide = seg.type === 'bus' && (
          seg.from.id?.startsWith('v_board') || seg.from.id?.startsWith('v_alight') ||
          seg.to.id?.startsWith('v_board') || seg.to.id?.startsWith('v_alight') ||
          seg.from.type === 'virtual_bus_stop' || seg.to.type === 'virtual_bus_stop'
        );
        currentPhase = {
          name: seg.name,
          type: seg.type,
          from: seg.from.name,
          to: seg.to.name,
          cost: seg.cost_egp || 0,
          time: seg.time_mins || 0,
          distance: seg.distance_km || 0,
          isHailAndRide,
          subSegments: [seg]
        };
      } else {
        currentPhase.to = seg.to.name;
        currentPhase.cost += (seg.cost_egp || 0);
        currentPhase.time += (seg.time_mins || 0);
        currentPhase.distance += (seg.distance_km || 0);
        currentPhase.subSegments.push(seg);
      }
    }
    if (currentPhase) groupedPhases.push(currentPhase);
  }

  return (
    <main className="main-layout">
      <aside className="sidebar glass animate-in">
        <header className="sidebar-header">
          <h1 className="logo">Wadeny</h1>
          <p className="tagline">Intelligent DSS for Egyptian Commuters</p>
        </header>

        <section className="search-section">
          <div className={`input-group ${selectionMode === 'from' ? 'selecting' : ''}`}>
            <label>From</label>
            <div className="input-with-action">
              <input
                type="text"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                placeholder="e.g. Helwan"
                className="glass-input"
              />
              <button
                className={`map-picker ${selectionMode === 'from' ? 'active' : ''}`}
                onClick={() => setSelectionMode(selectionMode === 'from' ? null : 'from')}
                title="Select on map"
              >
                📍
              </button>
            </div>
          </div>
          <div className={`input-group ${selectionMode === 'to' ? 'selecting' : ''}`}>
            <label>To</label>
            <div className="input-with-action">
              <input
                type="text"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="e.g. Sadat"
                className="glass-input"
              />
              <button
                className={`map-picker ${selectionMode === 'to' ? 'active' : ''}`}
                onClick={() => setSelectionMode(selectionMode === 'to' ? null : 'to')}
                title="Select on map"
              >
                📍
              </button>
            </div>
          </div>

          <div className="input-group">
            <label>Max Walking Distance (km)</label>
            <input
              type="number"
              min="0.1"
              step="0.1"
              value={maxWalkingDist}
              onChange={(e) => setMaxWalkingDist(parseFloat(e.target.value) || 0.1)}
              className="glass-input"
            />
          </div>

          <div className="options-grid">
            {(['fastest', 'cheapest', 'balanced'] as const).map((opt) => {
              const optData = result?.options?.[opt];
              return (
                <div
                  key={opt}
                  className={`option-card glass ${optimization === opt ? 'active' : ''}`}
                  onClick={() => setOptimization(opt)}
                >
                  <div className="option-header">
                    <span className="icon">
                      {opt === 'fastest' ? '⚡' : opt === 'cheapest' ? '💰' : '⚖️'}
                    </span>
                    <span className="label">{opt.charAt(0).toUpperCase() + opt.slice(1)}</span>
                  </div>
                  {optData ? (
                    <div className="option-stats">
                      <span className="time">{optData.total_time_mins} min</span>
                      <span className="cost">{Math.round(optData.total_cost_egp * 10) / 10} EGP</span>
                    </div>
                  ) : (
                    <div className="option-stats placeholder">
                      <span>-- min</span>
                      <span>-- EGP</span>
                    </div>
                  )}
                  {opt === 'balanced' && optimization === 'balanced' && (
                    <div className="slider-container" onClick={(e) => e.stopPropagation()} style={{ marginTop: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px', opacity: 0.8 }}>
                        <span>Cheaper</span>
                        <span>Faster</span>
                      </div>
                      <input 
                        type="range" 
                        min="0" 
                        max="100" 
                        value={balancedWeight} 
                        onChange={(e) => setBalancedWeight(Number(e.target.value))}
                        onMouseUp={handleSearch}
                        onTouchEnd={handleSearch}
                        style={{ width: '100%', cursor: 'pointer' }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <button
            className="search-button"
            onClick={handleSearch}
            disabled={loading}
          >
            {loading ? 'Calculating Route...' : 'Find Best Route'}
          </button>

          {error && <p className="error-text">{error}</p>}
          {suggestions.length > 0 && (
            <div className="suggestions">
              <span className="suggestions-label">Did you mean:</span>
              {suggestions.map((s, i) => (
                <button key={i} className="suggestion-chip" onClick={() => {
                  if (suggestionTarget === 'from') setFrom(s);
                  else setTo(s);
                  setSuggestions([]);
                }}>{s}</button>
              ))}
            </div>
          )}
          {selectionMode && (
            <p className="hint-text">
              <strong>Drag the pin</strong> on the map to set your {selectionMode === 'from' ? 'starting point' : 'destination'}
            </p>
          )}
        </section>

        <section className="results-section">
          {selectedTransport && (
            <div className="results-container animate-in">
              <div className="result-header">
                <h2 className="section-title">
                  {selectedTransport.from} → {selectedTransport.to}
                </h2>
              </div>

              {/* Detailed Route Phases */}
              <div className="phases-list">
                <h3 className="phases-title">Trip Breakdown</h3>
                {groupedPhases.map((phase: any, i: number) => (
                  <div key={i} className="phase-card glass">
                    <div className="phase-header">
                      <span className={`mode-badge mode-${phase.type}`}>{phase.type}</span>
                      {phase.isHailAndRide && <span className="mode-badge mode-hail" title="Board/alight anywhere along the route">🖐️ Hail</span>}
                      <span className="phase-name">{phase.name}</span>
                    </div>
                    <div className="phase-route">
                      <strong>{phase.from}</strong> → <strong>{phase.to}</strong>
                    </div>
                    <div className="phase-stats">
                      <span title="Time">⏱️ {Math.round(phase.time)} min</span>
                      <span title="Cost">💰 {Math.round(phase.cost * 100) / 100} EGP</span>
                      <span title="Distance">📏 {Math.round(phase.distance * 10) / 10} km</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!result && !loading && (
            <div className="empty-state">
              <p>Enter stations to find the optimal route.</p>
              <p className="example-text">Try: Helwan → Sadat</p>
            </div>
          )}
        </section>
      </aside>

      <section className="map-container">
        <Map
          segments={selectedTransport?.segments}
          startNode={startNode}
          endNode={endNode}
          fromValue={from}
          toValue={to}
          selectionMode={selectionMode}
          onPointSelect={onMapClick}
          onConfirm={handleConfirm}
        />
      </section>
    </main>
  );
}
