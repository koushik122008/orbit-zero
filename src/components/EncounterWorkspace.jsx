import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Target,
  ChevronLeft,
  ChevronRight,
  Table,
  TrendingDown,
  FlaskConical,
  AlertTriangle,
  X,
  Download,
  GitCompare,
} from 'lucide-react';
import {
  sampleEncounterSeries,
  evaluateAnyObjectStateEci,
  DEFAULT_THRESHOLDS,
  formatTimeToApproach,
} from '../services/screeningMath.js';
import { formatUtcIso, formatIstTime, useOrbitClock } from '../services/clockContext.jsx';
import { createEncounterLocalScene } from './encounterLocalScene.js';

const HALF_WINDOW_S = 120;
const STEP_S = 2;

export default function EncounterWorkspace({
  alert,
  catalog,
  simulatedMission,
  demoThreat,
  thresholds = DEFAULT_THRESHOLDS,
  onClose,
  onOpenWhatIf,
  onExportReport,
}) {
  const { timeMs, isPlaying, speed, play, pause, stepSec, setSpeed, jumpTo, scrubTo } =
    useOrbitClock();

  const localHostRef = useRef(null);
  const localSceneRef = useRef(null);
  const [showTable, setShowTable] = useState(false);
  const [webglError, setWebglError] = useState(null);

  const descriptors = useMemo(() => {
    if (!alert) return null;
    const resolve = (id, kind) => {
      if (kind === 'simulated' && simulatedMission) {
        return { kind: 'simulated', config: simulatedMission };
      }
      if (kind === 'demo' && demoThreat) {
        return { kind: 'demo', threat: demoThreat };
      }
      const match = catalog?.objects?.find((o) => o.id === id);
      return match ? { kind: 'real', satrec: match.satrec } : null;
    };
    const primary = resolve(alert.primaryId, alert.primaryKind);
    const secondary = resolve(alert.secondaryId, alert.secondaryKind);
    if (!primary || !secondary) return null;
    return { primary, secondary };
  }, [alert, catalog, simulatedMission, demoThreat]);

  const series = useMemo(() => {
    if (!descriptors || !alert) return [];
    return sampleEncounterSeries({
      primaryDesc: descriptors.primary,
      secondaryDesc: descriptors.secondary,
      centerMs: alert.tcaMs,
      halfWindowS: HALF_WINDOW_S,
      stepS: STEP_S,
    });
  }, [descriptors, alert]);

  const localScaleKm = useMemo(() => {
    const miss = alert?.missDistanceKm ?? 10;
    return Math.max(8, Math.min(80, Math.ceil(miss * 3.5)));
  }, [alert]);

  const midpointKm = useMemo(() => {
    if (!alert?.primaryTcaEciKm || !alert?.secondaryTcaEciKm) return { x: 0, y: 0, z: 0 };
    return {
      x: (alert.primaryTcaEciKm.x + alert.secondaryTcaEciKm.x) * 0.5,
      y: (alert.primaryTcaEciKm.y + alert.secondaryTcaEciKm.y) * 0.5,
      z: (alert.primaryTcaEciKm.z + alert.secondaryTcaEciKm.z) * 0.5,
    };
  }, [alert]);

  // Mount magnified local 3D relative-motion view
  useEffect(() => {
    const host = localHostRef.current;
    if (!host) return;
    try {
      const scene = createEncounterLocalScene(host, { scaleRangeKm: localScaleKm });
      localSceneRef.current = scene;
      setWebglError(null);
      return () => {
        scene.dispose();
        localSceneRef.current = null;
      };
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'Local 3D view unavailable.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push encounter paths whenever alert changes
  useEffect(() => {
    if (!localSceneRef.current || series.length === 0) return;
    const zoomed = series.filter((s) => Math.abs(s.offsetS) <= 45);
    localSceneRef.current.setEncounterPaths({
      series: zoomed.length > 1 ? zoomed : series,
      centerMidpointKm: midpointKm,
      severityColor: alert?.severityColor,
      rangeKm: localScaleKm,
    });
  }, [series, midpointKm, alert, localScaleKm]);

  // Update object positions in local 3D view at exact shared UTC clock time
  const livePair = useMemo(() => {
    if (!descriptors) return null;
    const p = evaluateAnyObjectStateEci(descriptors.primary, timeMs);
    const s = evaluateAnyObjectStateEci(descriptors.secondary, timeMs);
    if (!p?.pos || !s?.pos) return null;
    const distKm = Math.hypot(s.pos.x - p.pos.x, s.pos.y - p.pos.y, s.pos.z - p.pos.z);
    const relSpeedKmS =
      p.vel && s.vel
        ? Math.hypot(s.vel.x - p.vel.x, s.vel.y - p.vel.y, s.vel.z - p.vel.z)
        : null;
    return {
      primaryPosKm: p.pos,
      secondaryPosKm: s.pos,
      distKm,
      relSpeedKmS,
    };
  }, [descriptors, timeMs]);

  useEffect(() => {
    if (!localSceneRef.current) return;
    localSceneRef.current.setObjectsAtTime({
      primaryPosKm: livePair?.primaryPosKm ?? null,
      secondaryPosKm: livePair?.secondaryPosKm ?? null,
      rangeKm: localScaleKm,
    });
  }, [livePair, localScaleKm]);

  if (!alert) return null;

  // Build SVG distance-vs-time chart with explicit gap breaks for missing samples
  const chartW = 540;
  const chartH = 152;
  const padL = 44;
  const padR = 14;
  const padT = 12;
  const padB = 26;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const validDistances = series.map((s) => s.distanceKm).filter((v) => Number.isFinite(v));
  const maxY = Math.max(
    thresholds.lowMaxKm + 10,
    Math.min(1800, Math.max(...validDistances, 60)),
  );
  const xForOffset = (off) => padL + ((off + HALF_WINDOW_S) / (HALF_WINDOW_S * 2)) * plotW;
  const yForDist = (d) => padT + plotH - (Math.min(maxY, Math.max(0, d)) / maxY) * plotH;

  // Split polyline paths cleanly across missing samples (gaps!)
  const segments = [];
  let currentSeg = [];
  for (const s of series) {
    if (s.distanceKm == null) {
      if (currentSeg.length > 0) {
        segments.push(currentSeg);
        currentSeg = [];
      }
      continue;
    }
    currentSeg.push(`${xForOffset(s.offsetS).toFixed(1)},${yForDist(s.distanceKm).toFixed(1)}`);
  }
  if (currentSeg.length > 0) segments.push(currentSeg);

  const cursorOffsetS = Math.max(
    -HALF_WINDOW_S,
    Math.min(HALF_WINDOW_S, (timeMs - alert.tcaMs) / 1000),
  );
  const cursorX = xForOffset(cursorOffsetS);
  const tcaX = xForOffset(0);

  const handleChartPointer = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * chartW;
    const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
    const offsetS = -HALF_WINDOW_S + frac * HALF_WINDOW_S * 2;
    scrubTo(alert.tcaMs + offsetS * 1000, alert.isSimulated ? 'simulated' : 'replay');
  };

  const resetReplay = () => {
    jumpTo(alert.tcaMs - 60 * 1000, alert.isSimulated ? 'simulated' : 'replay', true);
  };

  return (
    <section
      className="encounter-workspace view-fade"
      aria-label="Encounter analysis and replay workspace"
    >
      <header className="encounter-header">
        <div className="encounter-title-group">
          <div className="encounter-badges">
            <span className={`severity-pill is-${alert.severity}`}>
              <AlertTriangle size={12} aria-hidden="true" />
              {alert.severityLabel} screening alert
            </span>
            {alert.isSimulated && (
              <span className="sim-badge is-compact">
                <FlaskConical size={11} aria-hidden="true" />
                SIMULATED
              </span>
            )}
            <span className="encounter-run-id">Run {alert.runId || 'live'}</span>
          </div>
          <h2 className="encounter-title">
            {alert.primaryName} <span className="muted-arrow">↔</span> {alert.secondaryName}
          </h2>
          <p className="encounter-subtitle">{alert.severityReason}</p>
        </div>

        <div className="encounter-header-actions">
          {onOpenWhatIf && (
            <button type="button" className="secondary-btn" onClick={() => onOpenWhatIf(alert)}>
              <GitCompare size={14} />
              What-if
            </button>
          )}
          {onExportReport && (
            <button type="button" className="secondary-btn" onClick={() => onExportReport(alert)}>
              <Download size={14} />
              Report
            </button>
          )}
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Close encounter workspace"
          >
            <X size={16} />
          </button>
        </div>
      </header>

      <div className="encounter-grid">
        {/* Left: Magnified local 3D relative-motion view with scale bar */}
        <div className="encounter-local-card">
          <div className="encounter-card-bar">
            <span className="card-kicker">Magnified local encounter view</span>
            <span className="scale-bar-chip" title="Local grid scale">
              Grid width ≈ {(localScaleKm * 2.4).toFixed(0)} km
            </span>
          </div>

          <div ref={localHostRef} className="encounter-local-canvas">
            {webglError && (
              <div className="local-fallback">
                <p>{webglError}</p>
              </div>
            )}
            <div className="local-overlay-label">
              Object sizes exaggerated for visibility · Driven at shared UTC clock
            </div>
            <div className="local-live-dist">
              {livePair ? `${livePair.distKm.toFixed(2)} km` : 'Gap / N/A'}
            </div>
          </div>

          <div className="replay-controls" role="group" aria-label="Encounter replay controls">
            <button
              type="button"
              className="replay-btn"
              onClick={() => stepSec(-1)}
              aria-label="Step back 1 second"
            >
              <ChevronLeft size={14} /> −1s
            </button>
            <button
              type="button"
              className="replay-btn is-primary"
              onClick={() => (isPlaying ? pause() : play())}
              aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
            >
              {isPlaying ? <Pause size={13} /> : <Play size={13} />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              className="replay-btn"
              onClick={() => stepSec(1)}
              aria-label="Step forward 1 second"
            >
              +1s <ChevronRight size={14} />
            </button>
            <button
              type="button"
              className={`replay-btn ${speed === 0.2 ? 'is-active' : ''}`}
              onClick={() => setSpeed(speed === 0.2 ? 1 : 0.2)}
            >
              {speed === 0.2 ? '0.2× Slow' : 'Slow 0.2×'}
            </button>
            <button
              type="button"
              className="replay-btn"
              onClick={() => jumpTo(alert.tcaMs, alert.isSimulated ? 'simulated' : 'replay', true)}
            >
              <Target size={13} /> TCA
            </button>
            <button type="button" className="replay-btn" onClick={resetReplay}>
              <RotateCcw size={13} /> Reset
            </button>
          </div>
        </div>

        {/* Right: Metrics, provenance, probability notice & interactive chart */}
        <div className="encounter-details-card">
          <div className="encounter-metrics-grid">
            <div>
              <span className="m-label">TCA miss distance</span>
              <strong className="m-val">{alert.missDistanceKm.toFixed(3)} km</strong>
              <span className="m-sub">±{alert.numericalToleranceKm ?? 0.005} km num. tol.</span>
            </div>
            <div>
              <span className="m-label">Relative speed</span>
              <strong className="m-val">
                {Number.isFinite(alert.relativeSpeedKmS)
                  ? `${alert.relativeSpeedKmS.toFixed(2)} km/s`
                  : '—'}
              </strong>
              <span className="m-sub">vector |v₂ − v₁|</span>
            </div>
            <div>
              <span className="m-label">Altitude at TCA</span>
              <strong className="m-val">
                {Number.isFinite(alert.altitudeKm) ? `${alert.altitudeKm.toFixed(1)} km` : '—'}
              </strong>
              <span className="m-sub">{formatTimeToApproach(alert.tcaMs, Date.now())}</span>
            </div>
            <div>
              <span className="m-label">Collision probability</span>
              <strong className="m-val is-muted">
                {alert.probabilityStatus || 'Insufficient data'}
              </strong>
              <span className="m-sub">Never inferred from distance</span>
            </div>
          </div>

          <div className="encounter-provenance-grid">
            <div className="prov-box">
              <div className="prov-title">Primary · {alert.primaryName}</div>
              <div className="prov-row"><span>NORAD / ID</span><span>{alert.primaryId}</span></div>
              <div className="prov-row"><span>Source</span><span>{alert.primarySource || 'GP JSON'}</span></div>
              <div className="prov-row"><span>Epoch</span><span>{alert.primaryEpochIso ? formatUtcIso(Date.parse(alert.primaryEpochIso)) : '—'}</span></div>
              <div className="prov-row"><span>Age at TCA</span><span>{alert.primaryAgeHours != null ? `${alert.primaryAgeHours} h` : '—'}</span></div>
            </div>
            <div className="prov-box">
              <div className="prov-title">Secondary · {alert.secondaryName}</div>
              <div className="prov-row"><span>NORAD / ID</span><span>{alert.secondaryId}</span></div>
              <div className="prov-row"><span>Source</span><span>{alert.secondarySource || 'GP JSON'}</span></div>
              <div className="prov-row"><span>Epoch</span><span>{alert.secondaryEpochIso ? formatUtcIso(Date.parse(alert.secondaryEpochIso)) : '—'}</span></div>
              <div className="prov-row"><span>Age at TCA</span><span>{alert.secondaryAgeHours != null ? `${alert.secondaryAgeHours} h` : '—'}</span></div>
            </div>
          </div>

          <div className="encounter-tca-line">
            <span><strong>TCA:</strong> {formatUtcIso(alert.tcaMs)}</span>
            <span>{formatIstTime(alert.tcaMs)}</span>
          </div>

          <div className="encounter-chart-wrap">
            <div className="encounter-card-bar">
              <span className="card-kicker">
                <TrendingDown size={13} aria-hidden="true" /> Separation vs time (click/drag to scrub)
              </span>
              <button
                type="button"
                className="link-inline-btn"
                onClick={() => setShowTable((v) => !v)}
              >
                <Table size={12} /> {showTable ? 'Show graph' : 'Accessible table'}
              </button>
            </div>

            {showTable ? (
              <div className="encounter-table-scroll">
                <table className="data-table is-compact">
                  <thead>
                    <tr>
                      <th>Offset (s)</th>
                      <th>UTC Time</th>
                      <th className="is-right">Distance (km)</th>
                      <th className="is-right">Rel. speed (km/s)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {series.filter((_, idx) => idx % 3 === 0 || idx === series.length - 1).map((s) => (
                      <tr
                        key={s.offsetS}
                        className="is-clickable"
                        tabIndex={0}
                        onClick={() =>
                          scrubTo(s.tMs, alert.isSimulated ? 'simulated' : 'replay')
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            scrubTo(s.tMs, alert.isSimulated ? 'simulated' : 'replay');
                          }
                        }}
                      >
                        <td className="is-mono">{s.offsetS > 0 ? `+${s.offsetS}` : s.offsetS}s</td>
                        <td className="is-mono">{formatUtcIso(s.tMs).replace(' UTC', '')}</td>
                        <td className="is-right is-mono">
                          {s.distanceKm != null ? s.distanceKm.toFixed(2) : 'Gap'}
                        </td>
                        <td className="is-right is-mono">
                          {s.relSpeedKmS != null ? s.relSpeedKmS.toFixed(2) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <svg
                className="encounter-chart-svg"
                viewBox={`0 0 ${chartW} ${chartH}`}
                role="img"
                aria-label={`Distance versus time chart for ${alert.primaryName} and ${alert.secondaryName}`}
                onClick={handleChartPointer}
              >
                {/* Threshold bands */}
                {[
                  { km: thresholds.lowMaxKm, color: '#5bb8ff', label: `${thresholds.lowMaxKm}` },
                  { km: thresholds.mediumMaxKm, color: '#e89b4c', label: `${thresholds.mediumMaxKm}` },
                  { km: thresholds.highMaxKm, color: '#f26b5e', label: `${thresholds.highMaxKm}` },
                ].map((th) => {
                  const y = yForDist(th.km);
                  if (y < padT || y > padT + plotH) return null;
                  return (
                    <g key={th.km}>
                      <line
                        x1={padL}
                        x2={chartW - padR}
                        y1={y}
                        y2={y}
                        stroke={th.color}
                        strokeDasharray="4 4"
                        strokeOpacity="0.45"
                      />
                      <text x={padL - 5} y={y + 3} textAnchor="end" fontSize="9" fill={th.color}>
                        {th.label}
                      </text>
                    </g>
                  );
                })}

                {/* Distance curve (split cleanly across missing gaps) */}
                {segments.map((pts, idx) => (
                  <polyline
                    key={idx}
                    fill="none"
                    stroke="#7ee8ff"
                    strokeWidth="2"
                    points={pts.join(' ')}
                  />
                ))}

                {/* TCA vertical line */}
                <line
                  x1={tcaX}
                  x2={tcaX}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="#f26b5e"
                  strokeDasharray="3 3"
                  strokeOpacity="0.8"
                />
                <text x={tcaX + 4} y={padT + 10} fontSize="9" fill="#ffb9b2">
                  TCA
                </text>

                {/* Live cursor linked to shared UTC clock */}
                <line
                  x1={cursorX}
                  x2={cursorX}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="#ffe26a"
                  strokeWidth="1.5"
                />

                {/* Axes labels */}
                <text x={padL} y={chartH - 6} fontSize="9" fill="#8fa7c4">−{HALF_WINDOW_S}s</text>
                <text x={tcaX} y={chartH - 6} textAnchor="middle" fontSize="9" fill="#8fa7c4">0s</text>
                <text x={chartW - padR} y={chartH - 6} textAnchor="end" fontSize="9" fill="#8fa7c4">+{HALF_WINDOW_S}s</text>
              </svg>
            )}
          </div>

          <p className="encounter-disclaimer">
            {alert.probabilityReason} Uncertainty shown above is numerical minimization
            tolerance only — operational orbital prediction error depends on element age, drag,
            and unmodeled maneuvers.
          </p>
        </div>
      </div>
    </section>
  );
}
