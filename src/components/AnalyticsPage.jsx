import React, { useMemo, useState } from 'react';
import {
  Layers,
  MapPin,
  Sun,
  Radio,
  Star,
  LocateFixed,
  CloudSun,
  Archive,
} from 'lucide-react';
import {
  buildAltitudeShellBins,
  computeGroundTrackSegments,
  computeObserverPasses,
  computeCommsFootprint,
  getSunDirectionEci,
  isObjectInEarthShadow,
} from '../services/debrisAnalytics.js';
import { computeObjectSnapshot, formatUpdatedTimestamp } from '../services/orbitCatalog.js';
import { formatUtcIso, formatIstTime, useOrbitClock } from '../services/clockContext.jsx';

const BENGALURU_PRESET = { name: 'Bengaluru, India', lat: 12.9716, lon: 77.5946 };

export default function AnalyticsPage({
  catalog,
  spaceWeather,
  snapshotIndex,
  onSelectSnapshot,
  activeSnapshotFile,
  watchlist = [],
  onToggleWatchlist,
}) {
  const { timeMs } = useOrbitClock();

  const [groupFilter, setGroupFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [selectedBinIdx, setSelectedBinIdx] = useState(null);
  const [observerName, setObserverName] = useState(BENGALURU_PRESET.name);
  const [obsLat, setObsLat] = useState(String(BENGALURU_PRESET.lat));
  const [obsLon, setObsLon] = useState(String(BENGALURU_PRESET.lon));
  const [geoStatus, setGeoStatus] = useState(null);
  const [minElDeg, setMinElDeg] = useState(10);
  const [targetNorad, setTargetNorad] = useState('25544');

  const density = useMemo(
    () =>
      buildAltitudeShellBins({
        catalog,
        dateMs: timeMs,
        groupFilter,
        typeFilter,
        binSizeKm: 100,
        minAltKm: 200,
        maxAltKm: 2000,
      }),
    [catalog, timeMs, groupFilter, typeFilter],
  );

  const selectedBin =
    selectedBinIdx != null ? density.bins[selectedBinIdx] ?? null : null;

  const targetObj = useMemo(() => {
    if (!catalog?.objects?.length) return null;
    return (
      catalog.objects.find((o) => o.id === String(targetNorad)) ??
      catalog.objects.find((o) => o.type === 'satellite') ??
      catalog.objects[0]
    );
  }, [catalog, targetNorad]);

  const groundTrackSegments = useMemo(() => {
    if (!targetObj) return [];
    return computeGroundTrackSegments({
      satrec: targetObj.satrec,
      centerMs: timeMs,
      durationMin: 100,
      stepSec: 25,
    });
  }, [targetObj, timeMs]);

  const targetSnap = useMemo(
    () => (targetObj ? computeObjectSnapshot(targetObj, new Date(timeMs)) : null),
    [targetObj, timeMs],
  );

  const eclipseInfo = useMemo(() => {
    if (!targetObj) return null;
    const sunDir = getSunDirectionEci(timeMs);
    const pv = targetObj.satrec ? null : null;
    void pv;
    // Use computeGroundTrackSegments current sample + sun direction check
    const curSeg = groundTrackSegments.flat().reduce((best, p) => {
      if (!best) return p;
      return Math.abs(p.tMs - timeMs) < Math.abs(best.tMs - timeMs) ? p : best;
    }, null);
    if (!curSeg) return null;
    const rKm = 6371 + curSeg.altKm;
    const lat = (curSeg.lat * Math.PI) / 180;
    const lon = (curSeg.lon * Math.PI) / 180;
    const gmst = (timeMs / 86400000) * Math.PI * 2;
    const posEci = {
      x: rKm * Math.cos(lat) * Math.cos(lon + gmst),
      y: rKm * Math.cos(lat) * Math.sin(lon + gmst),
      z: rKm * Math.sin(lat),
    };
    return {
      inShadow: isObjectInEarthShadow(posEci, sunDir),
      footprint: computeCommsFootprint(curSeg.altKm, minElDeg),
    };
  }, [targetObj, timeMs, groundTrackSegments, minElDeg]);

  const passes = useMemo(() => {
    const lat = Number(obsLat);
    const lon = Number(obsLon);
    if (!targetObj || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    return computeObserverPasses({
      satrec: targetObj.satrec,
      observerLatDeg: lat,
      observerLonDeg: lon,
      startMs: timeMs,
      hours: 24,
      stepSec: 45,
      minElevationDeg: Number(minElDeg) || 10,
    }).slice(0, 8);
  }, [targetObj, obsLat, obsLon, timeMs, minElDeg]);

  const handleRequestGeolocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus('Geolocation unavailable in this browser.');
      return;
    }
    setGeoStatus('Requesting location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setObserverName('My location');
        setObsLat(pos.coords.latitude.toFixed(4));
        setObsLon(pos.coords.longitude.toFixed(4));
        setGeoStatus('Updated from device location.');
      },
      (err) => {
        setGeoStatus(`Location declined: ${err.message}`);
      },
      { timeout: 10000 },
    );
  };

  // Map lat/lon to 2D equirectangular SVG
  const mapW = 540;
  const mapH = 220;
  const mapX = (lon) => ((lon + 180) / 360) * mapW;
  const mapY = (lat) => ((90 - lat) / 180) * mapH;

  const isWatched = targetObj ? watchlist.includes(targetObj.id) : false;
  const snapshots = snapshotIndex?.snapshots ?? [];

  return (
    <section className="table-page analytics-page view-fade" aria-labelledby="analytics-title">
      <header className="table-page-header">
        <div className="table-page-title-wrap">
          <span className="page-emblem is-debris" aria-hidden="true">
            <Layers size={18} />
          </span>
          <div>
            <h2 id="analytics-title" className="table-page-title">
              Density, Ground Tracks & Observer
            </h2>
            <p className="table-page-subtitle">
              2D/equal-volume debris concentration, date-line-safe tracks, observer passes, and NOAA SWPC space weather.
            </p>
          </div>
        </div>

        <div className="table-meta-pill">
          <strong>{density.validCount.toLocaleString('en-US')}</strong> valid
          <span className="meta-sep">|</span>
          <span>{density.reconciled ? 'Reconciled ✓' : 'Check mismatch'}</span>
        </div>
      </header>

      <div className="analytics-grid">
        {/* Debris Shell Density (2D accessible fallback / primary chart) */}
        <div className="whatif-card">
          <div className="card-bar-row">
            <span className="card-kicker">Altitude shell concentration (200–2000 km)</span>
            <div className="isolate-chips">
              <select
                aria-label="Filter by group"
                className="compact-select"
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
              >
                <option value="all">All groups</option>
                <option value="stations">Stations</option>
                <option value="fengyun-1c-debris">Fengyun-1C</option>
                <option value="cosmos-2251-debris">Cosmos 2251</option>
                <option value="iridium-33-debris">Iridium 33</option>
              </select>
              <select
                aria-label="Filter by type"
                className="compact-select"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="all">All types</option>
                <option value="satellite">Satellites</option>
                <option value="debris">Debris</option>
              </select>
            </div>
          </div>

          <div className="density-bars" role="list" aria-label="Object count by 100 km altitude shell">
            {density.bins.map((bin) => {
              const pct = density.maxCount > 0 ? (bin.count / density.maxCount) * 100 : 0;
              const isSelected = selectedBinIdx === bin.index;
              const tone =
                pct > 66 ? 'is-high' : pct > 33 ? 'is-mid' : pct > 0 ? 'is-low' : 'is-empty';
              return (
                <button
                  key={bin.index}
                  type="button"
                  role="listitem"
                  className={`density-bar-row ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => setSelectedBinIdx(isSelected ? null : bin.index)}
                >
                  <span className="d-label">{bin.altLow}–{bin.altHigh}</span>
                  <span className="d-track">
                    <span className={`d-fill ${tone}`} style={{ width: `${pct}%` }} />
                  </span>
                  <span className="d-count">{bin.count}</span>
                </button>
              );
            })}
          </div>

          <div className="density-legend">
            <span><i className="leg-dot is-low" /> Low (&lt;33%)</span>
            <span><i className="leg-dot is-mid" /> Medium (33–66%)</span>
            <span><i className="leg-dot is-high" /> High (&gt;66%)</span>
            <span>Out of range: {density.outOfRangeCount} · Excluded: {density.excludedCount}</span>
          </div>

          {selectedBin && (
            <div className="bin-detail-box" role="status">
              <strong>{selectedBin.label}: {selectedBin.count} objects</strong>{' '}
              ({selectedBin.satellites} sat / {selectedBin.debris} deb) · Density{' '}
              {selectedBin.densityPer1e6Km3.toFixed(3)} per 10⁶ km³ · Lat bands: Low {selectedBin.latBands.low}, Mid {selectedBin.latBands.mid}, Polar {selectedBin.latBands.polar}.
            </div>
          )}

          <p className="field-hint" style={{ margin: '6px 0 0' }}>{density.normalizationNote}</p>
        </div>

        {/* Ground Track + Comms Footprint + Eclipse */}
        <div className="whatif-card">
          <div className="card-bar-row">
            <span className="card-kicker">Ground track & eclipse indicator</span>
            <div className="isolate-chips">
              <select
                aria-label="Tracked object"
                className="compact-select"
                value={targetObj?.id ?? ''}
                onChange={(e) => setTargetNorad(e.target.value)}
              >
                {(catalog?.objects ?? []).filter((o) => o.type === 'satellite').slice(0, 30).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.id})
                  </option>
                ))}
              </select>
              {targetObj && onToggleWatchlist && (
                <button
                  type="button"
                  className={`filter-chip ${isWatched ? 'is-active' : ''}`}
                  onClick={() => onToggleWatchlist(targetObj.id)}
                  aria-pressed={isWatched}
                >
                  <Star size={11} fill={isWatched ? 'currentColor' : 'none'} /> {isWatched ? 'Watching' : 'Watch'}
                </button>
              )}
            </div>
          </div>

          <svg className="ground-track-svg" viewBox={`0 0 ${mapW} ${mapH}`} role="img" aria-label="Ground track map with date-line breaks">
            <rect x="0" y="0" width={mapW} height={mapH} fill="#07111f" stroke="#223855" />
            {/* Graticule */}
            {[-60, -30, 0, 30, 60].map((lat) => (
              <line key={lat} x1="0" x2={mapW} y1={mapY(lat)} y2={mapY(lat)} stroke="#1a2f4d" strokeDasharray="3 3" />
            ))}
            {[-120, -60, 0, 60, 120].map((lon) => (
              <line key={lon} x1={mapX(lon)} x2={mapX(lon)} y1="0" y2={mapH} stroke="#1a2f4d" strokeDasharray="3 3" />
            ))}
            {/* Ground track segments (broken cleanly at ±180° date line) */}
            {groundTrackSegments.map((seg, idx) => (
              <polyline
                key={idx}
                fill="none"
                stroke="#5cd4ff"
                strokeWidth="1.8"
                points={seg.map((p) => `${mapX(p.lon).toFixed(1)},${mapY(p.lat).toFixed(1)}`).join(' ')}
              />
            ))}
            {/* Observer pin */}
            {Number.isFinite(Number(obsLat)) && Number.isFinite(Number(obsLon)) && (
              <circle
                cx={mapX(Number(obsLon))}
                cy={mapY(Number(obsLat))}
                r="4"
                fill="#f4a259"
                stroke="#fff"
                strokeWidth="1"
              />
            )}
            {/* Current spacecraft position */}
            {targetSnap && (
              <circle
                cx={mapX(targetSnap.lonDeg)}
                cy={mapY(targetSnap.latDeg)}
                r="4.5"
                fill="#7ee8ff"
                stroke="#04070d"
                strokeWidth="1.2"
              />
            )}
          </svg>

          <div className="gt-meta-row">
            <span>
              <Sun size={12} /> {eclipseInfo ? (eclipseInfo.inShadow ? 'In Earth shadow (eclipse)' : 'Sunlit') : '—'}
            </span>
            <span>
              <Radio size={12} /> Geometric footprint: {eclipseInfo ? `±${eclipseInfo.footprint.halfAngleDeg.toFixed(1)}° (~${Math.round(eclipseInfo.footprint.radiusKm)} km)` : '—'}
            </span>
          </div>
          <p className="field-hint" style={{ margin: '4px 0 0' }}>
            Geometric coverage only — not actual radio reception or service availability.
          </p>
        </div>

        {/* Observer Passes (Bengaluru preset) */}
        <div className="whatif-card">
          <div className="card-bar-row">
            <span className="card-kicker"><MapPin size={12} /> Observer pass predictor (24h)</span>
            <button type="button" className="link-inline-btn" onClick={handleRequestGeolocation}>
              <LocateFixed size={12} /> Use my location
            </button>
          </div>
          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="obs-lat">Observer lat (°)</label>
              <input id="obs-lat" type="number" step="0.01" value={obsLat} onChange={(e) => setObsLat(e.target.value)} />
            </div>
            <div className="form-field">
              <label htmlFor="obs-lon">Observer lon (°)</label>
              <input id="obs-lon" type="number" step="0.01" value={obsLon} onChange={(e) => setObsLon(e.target.value)} />
            </div>
          </div>
          <div className="form-row-two" style={{ alignItems: 'center' }}>
            <div className="form-field">
              <label htmlFor="obs-el">Min elevation (°)</label>
              <input id="obs-el" type="number" min={0} max={80} value={minElDeg} onChange={(e) => setMinElDeg(Number(e.target.value))} />
            </div>
            <span className="field-hint">{observerName}{geoStatus ? ` · ${geoStatus}` : ''}</span>
          </div>

          <div className="passes-list">
            {passes.length === 0 ? (
              <p className="field-hint">No passes above {minElDeg}° in the next 24h.</p>
            ) : (
              <table className="data-table is-compact">
                <thead>
                  <tr>
                    <th>Rise (UTC / IST)</th>
                    <th className="is-right">Max El</th>
                    <th className="is-right">Dur.</th>
                    <th>Visibility</th>
                  </tr>
                </thead>
                <tbody>
                  {passes.map((p) => (
                    <tr key={p.riseMs}>
                      <td className="is-mono" title={formatIstTime(p.riseMs)}>
                        {formatUtcIso(p.riseMs).slice(5, 19)}
                      </td>
                      <td className="is-right is-mono">{p.maxElDeg.toFixed(1)}°</td>
                      <td className="is-right is-mono">{p.durationMin}m</td>
                      <td>
                        <span className={`table-group-pill ${p.opticalCandidate ? 'is-satellite' : 'is-debris'}`}>
                          {p.opticalCandidate ? 'Optical cand.' : 'Horizon only'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <p className="field-hint" style={{ margin: '4px 0 0' }}>
            Optical visibility requires sunlit satellite, dark observer, and clear local weather (weather not modeled).
          </p>
        </div>

        {/* Space Weather + Archived Snapshot Picker */}
        <div className="whatif-card">
          <span className="card-kicker"><CloudSun size={12} /> Space weather & snapshot archive</span>
          {spaceWeather?.latest ? (
            <div className="swpc-box">
              <div className="swpc-main">
                <strong>Kp {spaceWeather.latest.kp}</strong>
                <span className="table-group-pill is-satellite">{spaceWeather.latest.stormLevel}</span>
              </div>
              <div className="field-hint">
                Source: {spaceWeather.source} · Observed {formatUpdatedTimestamp(spaceWeather.observedAt)}
                {spaceWeather.lastError ? ` · Latest fetch failed: ${spaceWeather.lastError}` : ''}
              </div>
            </div>
          ) : (
            <div className="swpc-box is-unavailable">
              Space weather unavailable ({spaceWeather?.lastError || 'not cached'}). Run <code>npm run refresh:feeds</code>.
            </div>
          )}

          <div style={{ marginTop: 12 }}>
            <span className="card-kicker"><Archive size={12} /> Archived GP snapshots ({snapshots.length})</span>
            {snapshots.length <= 1 && (
              <p className="field-hint" style={{ marginTop: 4 }}>
                Only 1 snapshot archived so far — no historical trend is inferred from a single snapshot. Run refreshes over time to compare changes.
              </p>
            )}
            <div className="passes-list" style={{ marginTop: 6 }}>
              {snapshots.map((snap) => {
                const isActive = activeSnapshotFile === snap.file || (!activeSnapshotFile && snap.file === snapshots[0]?.file);
                return (
                  <button
                    key={snap.id}
                    type="button"
                    className={`saved-scn-btn ${isActive ? 'is-active' : ''}`}
                    onClick={() => onSelectSnapshot?.(snap)}
                  >
                    <span>{formatUtcIso(Date.parse(snap.capturedAt))}</span>
                    <span className="is-mono">{snap.totalRecords} obj</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
