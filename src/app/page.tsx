'use client';

import { useState, useEffect } from 'react';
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
  const [maxWalkingDist] = useState(1.5);
  const [balancedWeight, setBalancedWeight] = useState(60);
  const [showWalkingNotice, setShowWalkingNotice] = useState(true);

  // Autocomplete suggestions state
  interface AutocompleteStation {
    id: string;
    name: string;
    type: string;
    lat: number;
    lng: number;
  }

  const [stations, setStations] = useState<AutocompleteStation[]>([]);
  const [filteredFromSuggestions, setFilteredFromSuggestions] = useState<AutocompleteStation[]>([]);
  const [filteredToSuggestions, setFilteredToSuggestions] = useState<AutocompleteStation[]>([]);
  const [showFromDropdown, setShowFromDropdown] = useState(false);
  const [showToDropdown, setShowToDropdown] = useState(false);

  // Fetch nodes for autocomplete on mount
  useEffect(() => {
    fetch('/api/nodes')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setStations(data);
        }
      })
      .catch(err => console.error("Error loading autocomplete stations:", err));
  }, []);

  // Dismiss dropdowns when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.input-with-action')) {
        setShowFromDropdown(false);
        setShowToDropdown(false);
      }
    };
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, []);

  const handleFromChange = (val: string) => {
    setFrom(val);
    if (!val.trim()) {
      setFilteredFromSuggestions([]);
      return;
    }
    const filtered = stations.filter(station =>
      station.name.toLowerCase().includes(val.toLowerCase())
    ).slice(0, 8);
    setFilteredFromSuggestions(filtered);
    setShowFromDropdown(true);
  };

  const handleToChange = (val: string) => {
    setTo(val);
    if (!val.trim()) {
      setFilteredToSuggestions([]);
      return;
    }
    const filtered = stations.filter(station =>
      station.name.toLowerCase().includes(val.toLowerCase())
    ).slice(0, 8);
    setFilteredToSuggestions(filtered);
    setShowToDropdown(true);
  };

  const handleFromFocus = () => {
    const term = from.trim();
    const filtered = stations.filter(station =>
      station.name.toLowerCase().includes(term.toLowerCase())
    ).slice(0, 8);
    setFilteredFromSuggestions(filtered);
    setShowFromDropdown(true);
  };

  const handleToFocus = () => {
    const term = to.trim();
    const filtered = stations.filter(station =>
      station.name.toLowerCase().includes(term.toLowerCase())
    ).slice(0, 8);
    setFilteredToSuggestions(filtered);
    setShowToDropdown(true);
  };

  // Auto-select merged route if results are identical and current selection is balanced
  useEffect(() => {
    if (result?.options) {
      const fastestOpt = result.options.fastest;
      const cheapestOpt = result.options.cheapest;
      if (fastestOpt && cheapestOpt) {
        const sameCost = Math.abs(fastestOpt.total_cost_egp - cheapestOpt.total_cost_egp) < 0.1;
        const sameTime = Math.abs(fastestOpt.total_time_mins - cheapestOpt.total_time_mins) < 0.1;
        if (sameCost && sameTime && optimization === 'balanced') {
          setOptimization('cheapest');
        }
      }
    }
  }, [result, optimization]);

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

  // Re-enable walking banner whenever selected route option changes
  useEffect(() => {
    if (selectedTransport) {
      setShowWalkingNotice(true);
    }
  }, [selectedTransport]);

  const fastestOpt = result?.options?.fastest;
  const cheapestOpt = result?.options?.cheapest;
  const balancedOpt = result?.options?.balanced;

  let shouldMerge = false;
  let identical = false;
  let mergedData: any = null;
  let mergedActiveRoute: 'fastest' | 'cheapest' = 'fastest';

  if (fastestOpt && cheapestOpt) {
    const sameCost = Math.abs(fastestOpt.total_cost_egp - cheapestOpt.total_cost_egp) < 0.1;
    const sameTime = Math.abs(fastestOpt.total_time_mins - cheapestOpt.total_time_mins) < 0.1;

    if (sameCost || sameTime) {
      shouldMerge = true;
      if (sameCost && sameTime) {
        identical = true;
        mergedData = cheapestOpt;
        mergedActiveRoute = 'cheapest';
      } else if (sameCost && !sameTime) {
        // Same cost, different times: pick the faster one
        mergedData = fastestOpt.total_time_mins < cheapestOpt.total_time_mins ? fastestOpt : cheapestOpt;
        mergedActiveRoute = fastestOpt.total_time_mins < cheapestOpt.total_time_mins ? 'fastest' : 'cheapest';
      } else if (!sameCost && sameTime) {
        // Same time, different costs: pick the cheaper one ("choose the lest amount of mony")
        mergedData = cheapestOpt.total_cost_egp < fastestOpt.total_cost_egp ? cheapestOpt : fastestOpt;
        mergedActiveRoute = cheapestOpt.total_cost_egp < fastestOpt.total_cost_egp ? 'cheapest' : 'fastest';
      }
    }
  }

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
          subSegments: [seg],
          fromLat: seg.from.lat,
          fromLng: seg.from.lng,
          toLat: seg.to.lat,
          toLng: seg.to.lng
        };
      } else {
        currentPhase.to = seg.to.name;
        currentPhase.cost += (seg.cost_egp || 0);
        currentPhase.time += (seg.time_mins || 0);
        currentPhase.distance += (seg.distance_km || 0);
        currentPhase.subSegments.push(seg);
        currentPhase.toLat = seg.to.lat;
        currentPhase.toLng = seg.to.lng;
      }
    }
    if (currentPhase) groupedPhases.push(currentPhase);
  }
  const walkingPhases = groupedPhases.filter((p: any) => p.type === 'walking');
  const hasWalking = walkingPhases.length > 0;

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
            <div className="input-with-action" style={{ position: 'relative' }}>
              <input
                type="text"
                value={from}
                onChange={(e) => handleFromChange(e.target.value)}
                onFocus={handleFromFocus}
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

              {/* Suggestions Dropdown */}
              {showFromDropdown && filteredFromSuggestions.length > 0 && (
                <div className="autocomplete-dropdown glass">
                  {filteredFromSuggestions.map(station => (
                    <div
                      key={station.id}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setFrom(station.name);
                        setShowFromDropdown(false);
                      }}
                      className="autocomplete-item"
                    >
                      <span className="autocomplete-station-name">
                        {station.name}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className={`input-group ${selectionMode === 'to' ? 'selecting' : ''}`}>
            <label>To</label>
            <div className="input-with-action" style={{ position: 'relative' }}>
              <input
                type="text"
                value={to}
                onChange={(e) => handleToChange(e.target.value)}
                onFocus={handleToFocus}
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

              {/* Suggestions Dropdown */}
              {showToDropdown && filteredToSuggestions.length > 0 && (
                <div className="autocomplete-dropdown glass">
                  {filteredToSuggestions.map(station => (
                    <div
                      key={station.id}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setTo(station.name);
                        setShowToDropdown(false);
                      }}
                      className="autocomplete-item"
                    >
                      <span className="autocomplete-station-name">
                        {station.name}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {result && (
            <div className="options-grid" style={{ gridTemplateColumns: identical ? '1fr' : shouldMerge ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)' }}>
              {shouldMerge ? (
                <>
                  <div
                    className={`option-card glass ${(optimization === 'fastest' || optimization === 'cheapest') ? 'active' : ''}`}
                    onClick={() => setOptimization(mergedActiveRoute)}
                  >
                    <div className="option-header">
                      <span className="icon">⚡💰</span>
                      <span className="label">Cheapest & Fastest</span>
                    </div>
                    {mergedData ? (
                      <div className="option-stats">
                        <span className="time">{mergedData.total_time_mins} min</span>
                        <span className="cost">{Math.round(mergedData.total_cost_egp * 10) / 10} EGP</span>
                      </div>
                    ) : (
                      <div className="option-stats placeholder">
                        <span>-- min</span>
                        <span>-- EGP</span>
                      </div>
                    )}
                  </div>
                  
                  {!identical && (
                    <div
                      className={`option-card glass ${optimization === 'balanced' ? 'active' : ''}`}
                      onClick={() => setOptimization('balanced')}
                    >
                      <div className="option-header">
                        <span className="icon">⚖️</span>
                        <span className="label">Balanced</span>
                      </div>
                      {balancedOpt ? (
                        <div className="option-stats">
                          <span className="time">{balancedOpt.total_time_mins} min</span>
                          <span className="cost">{Math.round(balancedOpt.total_cost_egp * 10) / 10} EGP</span>
                        </div>
                      ) : (
                        <div className="option-stats placeholder">
                          <span>-- min</span>
                          <span>-- EGP</span>
                        </div>
                      )}
                      {optimization === 'balanced' && (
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
                  )}
                </>
              ) : (
                (['fastest', 'cheapest', 'balanced'] as const).map((opt) => {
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
                })
              )}
            </div>
          )}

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


              {/* Taxi Comparison Card */}
              {result?.taxi && (
                <div className="taxi-card glass animate-in" style={{ marginBottom: '20px', padding: '15px', borderRadius: '12px', background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
                  <div className="taxi-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '15px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '24px' }}>🚖</span>
                      <div>
                        <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#f59e0b' }}>Taxi Alternative</h4>
                        <span style={{ fontSize: '11px', opacity: 0.6 }}>Direct Door-to-Door Ride</span>
                      </div>
                    </div>
                    <span className="mode-badge mode-taxi" style={{ padding: '4px 8px', borderRadius: '4px', fontSize: '10px', fontWeight: 600, background: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.3)' }}>Direct</span>
                  </div>
                  <div className="taxi-stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', textAlign: 'center', background: 'rgba(255, 255, 255, 0.02)', padding: '12px', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.05)', marginBottom: '12px' }}>
                    <div>
                      <div style={{ fontSize: '10px', opacity: 0.6, textTransform: 'uppercase', marginBottom: '4px' }}>Est. Cost</div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: '#f59e0b' }}>{Math.round(result.taxi.cost_egp)} EGP</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '10px', opacity: 0.6, textTransform: 'uppercase', marginBottom: '4px' }}>Est. Time</div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: '#fff' }}>{result.taxi.time_mins} min</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '10px', opacity: 0.6, textTransform: 'uppercase', marginBottom: '4px' }}>Distance</div>
                      <div style={{ fontSize: '16px', fontWeight: 700, color: '#fff' }}>{result.taxi.distance_km.toFixed(1)} km</div>
                    </div>
                  </div>
                  <div className="taxi-footer" style={{ fontSize: '12px', padding: '10px', borderRadius: '6px', background: 'rgba(255,255,255,0.03)', borderLeft: '3px solid #f59e0b', lineHeight: '1.4' }}>
                    {result.taxi.cost_egp < selectedTransport.total_cost_egp ? (
                      <div>
                        🚖 Taking a taxi is <strong style={{ color: '#f59e0b' }}>{Math.round(selectedTransport.total_cost_egp - result.taxi.cost_egp)} EGP cheaper</strong> than public transit!
                      </div>
                    ) : (
                      <div>
                        💡 Public transit saves you <strong style={{ color: '#10b981' }}>{Math.round(result.taxi.cost_egp - selectedTransport.total_cost_egp)} EGP</strong> compared to a taxi.
                      </div>
                    )}
                  </div>
                </div>
              )}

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
                    {phase.type === 'walking' && (
                      <button
                        className="google-maps-btn"
                        onClick={() => window.open(`https://www.google.com/maps/dir/?api=1&origin=${phase.fromLat},${phase.fromLng}&destination=${phase.toLat},${phase.toLng}&travelmode=walking`, '_blank')}
                        style={{
                          marginTop: '10px',
                          width: '100%',
                          padding: '8px',
                          borderRadius: '8px',
                          background: 'rgba(66, 133, 244, 0.15)',
                          color: '#4285f4',
                          border: '1px solid rgba(66, 133, 244, 0.3)',
                          cursor: 'pointer',
                          fontWeight: 600,
                          fontSize: '12px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          transition: 'all 0.2s ease-in-out'
                        }}
                      >
                        <span style={{ fontSize: '14px' }}>🗺️</span> Google Maps Directions
                      </button>
                    )}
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

      <section className="map-container" style={{ position: 'relative' }}>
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

        {/* Floating Google Maps recommendation notice */}
        {hasWalking && showWalkingNotice && (
          <div
            className="walking-notice-card glass animate-in"
            style={{
              position: 'absolute',
              top: '20px',
              right: '20px',
              zIndex: 1000,
              width: '320px',
              padding: '16px',
              borderRadius: '12px',
              background: 'rgba(15, 23, 42, 0.9)',
              backdropFilter: 'blur(20px)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              boxShadow: '0 15px 35px rgba(0, 0, 0, 0.5)',
              color: '#fff'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>🚶</span>
                <h4 style={{ margin: 0, fontSize: '13.5px', fontWeight: 600, color: '#4285f4' }}>Google Maps Navigation</h4>
              </div>
              <button
                onClick={() => setShowWalkingNotice(false)}
                style={{ background: 'none', border: 'none', color: '#fff', opacity: 0.6, cursor: 'pointer', fontSize: '14px', padding: 0 }}
                title="Dismiss notice"
              >
                ✕
              </button>
            </div>
            <p style={{ margin: '0 0 12px 0', fontSize: '11.5px', opacity: 0.8, lineHeight: '1.4' }}>
              For walking segments, we recommend using Google Maps walking navigation for maximum real-world accuracy.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '150px', overflowY: 'auto' }}>
              {walkingPhases.map((phase: any, index: number) => (
                <button
                  key={index}
                  onClick={() => window.open(`https://www.google.com/maps/dir/?api=1&origin=${phase.fromLat},${phase.fromLng}&destination=${phase.toLat},${phase.toLng}&travelmode=walking`, '_blank')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'rgba(66, 133, 244, 0.12)',
                    border: '1px solid rgba(66, 133, 244, 0.3)',
                    color: '#e8f0fe',
                    cursor: 'pointer',
                    fontSize: '11px',
                    fontWeight: 600,
                    textAlign: 'left',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '160px' }}>
                    Walk to {phase.to}
                  </span>
                  <span style={{ color: '#4285f4', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10px' }}>
                    🗺️ {phase.distance.toFixed(1)} km
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
