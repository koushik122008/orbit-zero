import React, { useEffect, useMemo, useState } from 'react';
import {
  GitCompare,
  RotateCcw,
  Save,
  Copy,
  Download,
  AlertTriangle,
  FlaskConical,
  Plus,
} from 'lucide-react';
import {
  LAUNCH_SITES,
  MIN_ALTITUDE_KM,
  MAX_ALTITUDE_KM,
  getLaunchSiteById,
  createLaunchConfig,
} from '../services/launchSimulation.js';
import {
  createDemoThreatForTarget,
  evaluateSimulatedMissionStateEci,
  formatTimeToApproach,
} from '../services/screeningMath.js';
import {
  SRIHARIKOTA_PRESET,
  evaluateScenarioScreening,
  estimateTransferDeltaV,
} from '../services/whatIfEngine.js';
import { formatUtcIso } from '../services/clockContext.jsx';

const STORAGE_KEY = 'orbit-zero-whatif-scenarios-v2';

function loadSavedScenarios() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function WhatIfLab({
  catalog,
  initialAlert,
  onSelectScenarioBForExport,
  onExportComparison,
}) {
  const [baseEpochMs] = useState(() => initialAlert?.tcaMs ? initialAlert.tcaMs - 15 * 60 * 1000 : Date.now());
  const [scenarioA, setScenarioA] = useState(() => ({ ...SRIHARIKOTA_PRESET, name: 'Baseline A (Sriharikota)' }));
  const [scenarioB, setScenarioB] = useState(() => ({
    ...SRIHARIKOTA_PRESET,
    name: 'Scenario B (+30 km Alt)',
    altitudeKm: 530,
  }));
  const [massKg, setMassKg] = useState(500);
  const [ispSec, setIspSec] = useState(300);
  const [savedList, setSavedList] = useState(loadSavedScenarios);
  const [renameText, setRenameText] = useState('Scenario B (+30 km Alt)');
  const [saveNote, setSaveNote] = useState(null);

  // Freeze ONE fixed deterministic reference debris threat anchored to Baseline A!
  // NEVER regenerated when Scenario B changes.
  const fixedThreat = useMemo(() => {
    const siteA = getLaunchSiteById(scenarioA.siteId);
    const cfgA = {
      ...createLaunchConfig({
        name: scenarioA.name,
        site: siteA,
        altitudeKm: scenarioA.altitudeKm,
        inclinationDeg: scenarioA.inclinationDeg,
        gmst0: 0,
      }),
      launchEpochMs: baseEpochMs,
    };
    const tcaMs = baseEpochMs + 15 * 60 * 1000;
    const st = evaluateSimulatedMissionStateEci(cfgA, tcaMs);
    return createDemoThreatForTarget({
      targetName: scenarioA.name,
      targetId: 'SCENARIO-A',
      posKm: st.pos,
      velKm: st.vel,
      tcaMs,
      missOffsetKm: 1.5,
      crossingAngleDeg: 68,
      seed: 'SRIHARIKOTA-FIXED-V2',
    });
  }, [scenarioA, baseEpochMs]);

  const resultA = useMemo(
    () =>
      evaluateScenarioScreening({
        scenario: scenarioA,
        baseEpochMs,
        catalog,
        fixedThreat,
      }),
    [scenarioA, baseEpochMs, catalog, fixedThreat],
  );

  const resultB = useMemo(
    () =>
      evaluateScenarioScreening({
        scenario: scenarioB,
        baseEpochMs,
        catalog,
        fixedThreat,
      }),
    [scenarioB, baseEpochMs, catalog, fixedThreat],
  );

  const deltaV = useMemo(
    () =>
      estimateTransferDeltaV({
        altAKm: scenarioA.altitudeKm,
        incADeg: scenarioA.inclinationDeg,
        altBKm: scenarioB.altitudeKm,
        incBDeg: scenarioB.inclinationDeg,
        siteAId: scenarioA.siteId,
        siteBId: scenarioB.siteId,
        launchOffsetMinA: scenarioA.launchOffsetMin,
        launchOffsetMinB: scenarioB.launchOffsetMin,
        spacecraftMassKg: massKg,
        ispSec,
      }),
    [scenarioA, scenarioB, massKg, ispSec],
  );

  const newPassesInB = useMemo(() => {
    if (!resultA.valid || !resultB.valid) return [];
    const aIds = new Set(resultA.encounters.map((e) => e.secondaryId));
    return resultB.encounters.filter((e) => !aIds.has(e.secondaryId));
  }, [resultA, resultB]);

  useEffect(() => {
    onSelectScenarioBForExport?.({ scenarioA, scenarioB, resultA, resultB, deltaV, newPassesInB, fixedThreat });
  }, [scenarioA, scenarioB, resultA, resultB, deltaV, newPassesInB, fixedThreat, onSelectScenarioBForExport]);

  const persistScenarios = (next) => {
    setSavedList(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  };

  const handleSaveB = () => {
    const entry = {
      id: `scn-${Date.now()}`,
      ...scenarioB,
      name: renameText.trim() || scenarioB.name,
      savedAt: new Date().toISOString(),
    };
    persistScenarios([entry, ...savedList.slice(0, 19)]);
    setSaveNote(`Saved "${entry.name}"`);
    setTimeout(() => setSaveNote(null), 2000);
  };

  const handleCloneAtoB = () => {
    const cloned = { ...scenarioA, name: 'Scenario B (Clone of A)' };
    setScenarioB(cloned);
    setRenameText(cloned.name);
  };

  const handleResetB = () => {
    const next = { ...SRIHARIKOTA_PRESET, name: 'Scenario B (+30 km Alt)', altitudeKm: 530 };
    setScenarioB(next);
    setRenameText(next.name);
  };

  const isolateVariable = (field) => {
    const next = { ...scenarioA, name: `Scenario B (${field} only)` };
    if (field === 'altitude') next.altitudeKm = Math.min(MAX_ALTITUDE_KM, Number(scenarioA.altitudeKm) + 50);
    if (field === 'inclination') next.inclinationDeg = Math.min(130, Number(scenarioA.inclinationDeg) + 3);
    if (field === 'time') next.launchOffsetMin = Number(scenarioA.launchOffsetMin) + 5;
    setScenarioB(next);
    setRenameText(next.name);
  };

  const exportJson = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            exportedAtUtc: new Date().toISOString(),
            simulationLabel: 'SIMULATED',
            baselineA: scenarioA,
            scenarioB,
            fixedReferenceThreat: {
              id: fixedThreat.id,
              tcaUtc: new Date(fixedThreat.tcaMs).toISOString(),
              seed: fixedThreat.seed,
            },
            results: {
              A: resultA.valid
                ? {
                    periodMin: resultA.periodMin,
                    speedKmS: resultA.orbitalSpeedKmS,
                    minSeparationKm: resultA.minSeparationKm,
                    passCount: resultA.passCount,
                    worstSeverity: resultA.worstSeverity.label,
                  }
                : { errors: resultA.errors },
              B: resultB.valid
                ? {
                    periodMin: resultB.periodMin,
                    speedKmS: resultB.orbitalSpeedKmS,
                    minSeparationKm: resultB.minSeparationKm,
                    passCount: resultB.passCount,
                    worstSeverity: resultB.worstSeverity.label,
                  }
                : { errors: resultB.errors },
            },
            newPassesInB,
            deltaV,
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'orbit-zero-whatif-comparison.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderOrbitSvg = () => {
    const W = 280;
    const H = 200;
    const cx = W / 2;
    const cy = H / 2;
    const rEarth = 56;
    const scale = rEarth / 6371;
    const rA = (6371 + Math.max(300, Number(scenarioA.altitudeKm) || 500)) * scale * 1.15;
    const rB = (6371 + Math.max(300, Number(scenarioB.altitudeKm) || 500)) * scale * 1.15;
    const tiltA = ((Number(scenarioA.inclinationDeg) || 45) - 45) * 0.55;
    const tiltB = ((Number(scenarioB.inclinationDeg) || 45) - 45) * 0.55;
    return (
      <svg className="whatif-orbit-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Overlay of Baseline A and Scenario B orbits">
        <circle cx={cx} cy={cy} r={rEarth} fill="#102845" stroke="#4f88c2" strokeWidth="1.2" />
        <ellipse
          cx={cx}
          cy={cy}
          rx={rA * 1.25}
          ry={rA * 0.52}
          transform={`rotate(${tiltA} ${cx} ${cy})`}
          fill="none"
          stroke="#5cd4ff"
          strokeWidth="2"
        />
        {resultB.valid && (
          <ellipse
            cx={cx}
            cy={cy}
            rx={rB * 1.25}
            ry={rB * 0.52}
            transform={`rotate(${tiltB} ${cx} ${cy})`}
            fill="none"
            stroke="#f4a259"
            strokeWidth="2"
            strokeDasharray="6 4"
          />
        )}
        <circle cx={cx + rA * 0.85} cy={cy - rA * 0.3} r="4.5" fill="#f26b5e" />
        <text x={cx} y={H - 8} textAnchor="middle" fontSize="9.5" fill="#8fa7c4">
          Cyan solid: A · Amber dashed: B · Red dot: Fixed threat
        </text>
      </svg>
    );
  };

  return (
    <section className="table-page whatif-page view-fade" aria-labelledby="whatif-title">
      <header className="table-page-header">
        <div className="table-page-title-wrap">
          <span className="page-emblem is-satellite" aria-hidden="true">
            <GitCompare size={18} />
          </span>
          <div>
            <div className="inline-title-row">
              <h2 id="whatif-title" className="table-page-title">What-if Lab</h2>
              <span className="sim-badge is-compact">
                <FlaskConical size={11} aria-hidden="true" /> SIMULATED
              </span>
            </div>
            <p className="table-page-subtitle">
              Baseline A and Scenario B share the exact same catalog snapshot, clock, and fixed reference threat.
            </p>
          </div>
        </div>

        <div className="whatif-top-actions">
          <button type="button" className="secondary-btn" onClick={handleCloneAtoB}>
            <Copy size={13} /> Identical (Clone A→B)
          </button>
          <button type="button" className="secondary-btn" onClick={handleResetB}>
            <RotateCcw size={13} /> Reset B
          </button>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => (onExportComparison ? onExportComparison() : exportJson())}
          >
            <Download size={13} /> Export JSON
          </button>
        </div>
      </header>

      <div className="whatif-grid">
        {/* Controls Column */}
        <div className="whatif-panel">
          <div className="whatif-card">
            <div className="card-bar-row">
              <span className="card-kicker">Baseline A (Frozen reference)</span>
              <span className="table-group-pill is-satellite">Sriharikota 500 km / 45°</span>
            </div>
            <div className="whatif-base-summary">
              <span>{getLaunchSiteById(scenarioA.siteId).name}</span>
              <span className="is-mono">{scenarioA.altitudeKm} km · {scenarioA.inclinationDeg}°</span>
            </div>
          </div>

          <div className="whatif-card">
            <div className="card-bar-row">
              <span className="card-kicker">Scenario B (Editable)</span>
              <div className="isolate-chips">
                <button type="button" className="filter-chip" onClick={() => isolateVariable('altitude')}>+50 km</button>
                <button type="button" className="filter-chip" onClick={() => isolateVariable('inclination')}>+3° inc</button>
                <button type="button" className="filter-chip" onClick={() => isolateVariable('time')}>+5m T₀</button>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="whatif-name">Scenario B name</label>
              <input
                id="whatif-name"
                value={renameText}
                onChange={(e) => {
                  setRenameText(e.target.value);
                  setScenarioB((p) => ({ ...p, name: e.target.value }));
                }}
              />
            </div>

            <div className="form-field">
              <label htmlFor="whatif-site">Launch site</label>
              <select
                id="whatif-site"
                value={scenarioB.siteId}
                onChange={(e) => setScenarioB((p) => ({ ...p, siteId: e.target.value }))}
              >
                {LAUNCH_SITES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({Math.abs(s.lat).toFixed(1)}°{s.lat >= 0 ? 'N' : 'S'})
                  </option>
                ))}
              </select>
            </div>

            <div className="form-row-two">
              <div className="form-field">
                <label htmlFor="whatif-alt">Altitude (km)</label>
                <input
                  id="whatif-alt"
                  type="number"
                  min={MIN_ALTITUDE_KM}
                  max={MAX_ALTITUDE_KM}
                  step={10}
                  value={scenarioB.altitudeKm}
                  onChange={(e) => setScenarioB((p) => ({ ...p, altitudeKm: Number(e.target.value) }))}
                />
              </div>
              <div className="form-field">
                <label htmlFor="whatif-inc">Inclination (°)</label>
                <input
                  id="whatif-inc"
                  type="number"
                  min={0}
                  max={180}
                  step={0.5}
                  value={scenarioB.inclinationDeg}
                  onChange={(e) => setScenarioB((p) => ({ ...p, inclinationDeg: Number(e.target.value) }))}
                />
              </div>
            </div>

            <div className="form-row-two">
              <div className="form-field">
                <label htmlFor="whatif-offset">Launch offset (min)</label>
                <input
                  id="whatif-offset"
                  type="number"
                  min={-60}
                  max={60}
                  step={1}
                  value={scenarioB.launchOffsetMin}
                  onChange={(e) => setScenarioB((p) => ({ ...p, launchOffsetMin: Number(e.target.value) }))}
                />
              </div>
              <div className="form-field" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="secondary-btn" onClick={handleSaveB}>
                  <Save size={13} /> Save B
                </button>
              </div>
            </div>

            {saveNote && <p className="field-hint" role="status">{saveNote}</p>}

            {!resultB.valid && (
              <div className="validation-alert" role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <p>{Object.values(resultB.errors).join(' ')}</p>
              </div>
            )}
          </div>

          {savedList.length > 0 && (
            <div className="whatif-card">
              <span className="card-kicker">Saved scenarios ({savedList.length})</span>
              <div className="saved-scenarios-list">
                {savedList.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="saved-scn-btn"
                    onClick={() => {
                      setScenarioB({
                        name: s.name,
                        siteId: s.siteId,
                        altitudeKm: s.altitudeKm,
                        inclinationDeg: s.inclinationDeg,
                        launchOffsetMin: s.launchOffsetMin ?? 0,
                      });
                      setRenameText(s.name);
                    }}
                  >
                    <Plus size={12} /> {s.name} ({s.altitudeKm} km / {s.inclinationDeg}°)
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Comparison & Delta-V Column */}
        <div className="whatif-panel">
          <div className="whatif-card">
            <div className="card-bar-row">
              <span className="card-kicker">Side-by-side comparison</span>
              <span className="alerts-status-text">
                Fixed threat TCA {formatUtcIso(fixedThreat.tcaMs).slice(11, 19)} UTC
              </span>
            </div>

            {renderOrbitSvg()}

            <table className="data-table is-compact">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th className="is-right">Baseline A</th>
                  <th className="is-right">Scenario B</th>
                  <th className="is-right">Delta</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Period (min)</td>
                  <td className="is-right is-mono">{resultA.valid ? resultA.periodMin.toFixed(2) : '—'}</td>
                  <td className="is-right is-mono">{resultB.valid ? resultB.periodMin.toFixed(2) : '—'}</td>
                  <td className="is-right is-mono">
                    {resultA.valid && resultB.valid ? `${(resultB.periodMin - resultA.periodMin >= 0 ? '+' : '')}${(resultB.periodMin - resultA.periodMin).toFixed(2)}` : '—'}
                  </td>
                </tr>
                <tr>
                  <td>Orbital speed (km/s)</td>
                  <td className="is-right is-mono">{resultA.valid ? resultA.orbitalSpeedKmS.toFixed(3) : '—'}</td>
                  <td className="is-right is-mono">{resultB.valid ? resultB.orbitalSpeedKmS.toFixed(3) : '—'}</td>
                  <td className="is-right is-mono">
                    {resultA.valid && resultB.valid ? `${(resultB.orbitalSpeedKmS - resultA.orbitalSpeedKmS >= 0 ? '+' : '')}${(resultB.orbitalSpeedKmS - resultA.orbitalSpeedKmS).toFixed(3)}` : '—'}
                  </td>
                </tr>
                <tr>
                  <td>Min separation (km)</td>
                  <td className="is-right is-mono">{resultA.minSeparationKm != null ? resultA.minSeparationKm.toFixed(2) : '—'}</td>
                  <td className="is-right is-mono">{resultB.minSeparationKm != null ? resultB.minSeparationKm.toFixed(2) : '—'}</td>
                  <td className="is-right is-mono">
                    {resultA.minSeparationKm != null && resultB.minSeparationKm != null
                      ? `${resultB.minSeparationKm - resultA.minSeparationKm >= 0 ? '+' : ''}${(resultB.minSeparationKm - resultA.minSeparationKm).toFixed(2)} km`
                      : '—'}
                  </td>
                </tr>
                <tr>
                  <td>Passes ≤ 50 km</td>
                  <td className="is-right is-mono">{resultA.passCount ?? '—'}</td>
                  <td className="is-right is-mono">{resultB.passCount ?? '—'}</td>
                  <td className="is-right is-mono">
                    {resultA.valid && resultB.valid ? resultB.passCount - resultA.passCount : '—'}
                  </td>
                </tr>
                <tr>
                  <td>Worst severity</td>
                  <td className="is-right">{resultA.worstSeverity?.label ?? '—'}</td>
                  <td className="is-right">{resultB.worstSeverity?.label ?? '—'}</td>
                  <td className="is-right is-mono">
                    {newPassesInB.length > 0 ? `+${newPassesInB.length} new` : '0 new'}
                  </td>
                </tr>
                <tr>
                  <td>Closest pass TCA</td>
                  <td className="is-right is-mono">
                    {resultA.closestEncounter ? formatTimeToApproach(resultA.closestEncounter.tcaMs, baseEpochMs) : '—'}
                  </td>
                  <td className="is-right is-mono">
                    {resultB.closestEncounter ? formatTimeToApproach(resultB.closestEncounter.tcaMs, baseEpochMs) : '—'}
                  </td>
                  <td className="is-right">—</td>
                </tr>
              </tbody>
            </table>

            {newPassesInB.length > 0 && (
              <div className="validation-alert is-warn" role="status">
                <AlertTriangle size={14} aria-hidden="true" />
                <p>
                  Scenario B introduces {newPassesInB.length} new close pass(es) under 50 km:{' '}
                  {newPassesInB.slice(0, 3).map((e) => `${e.secondaryName} (${e.missDistanceKm.toFixed(1)} km)`).join(', ')}.
                </p>
              </div>
            )}
          </div>

          <div className="whatif-card">
            <span className="card-kicker">Educational Δv & propellant estimate</span>
            <div className="form-row-two" style={{ marginTop: 6 }}>
              <div className="form-field">
                <label htmlFor="dv-mass">Spacecraft mass (kg)</label>
                <input
                  id="dv-mass"
                  type="number"
                  min={10}
                  max={20000}
                  value={massKg}
                  onChange={(e) => setMassKg(Number(e.target.value))}
                />
              </div>
              <div className="form-field">
                <label htmlFor="dv-isp">Isp (seconds)</label>
                <input
                  id="dv-isp"
                  type="number"
                  min={50}
                  max={4000}
                  value={ispSec}
                  onChange={(e) => setIspSec(Number(e.target.value))}
                />
              </div>
            </div>

            {deltaV.available ? (
              <div className="dv-summary">
                <div><span>Hohmann Δv</span><strong>{deltaV.dvHohmannMS} m/s</strong></div>
                <div><span>Plane-change Δv</span><strong>{deltaV.dvPlaneMS} m/s</strong></div>
                <div><span>Total Δv</span><strong>{deltaV.totalDvMS} m/s</strong></div>
                <div><span>Propellant (Tsiolkovsky)</span><strong>{deltaV.propellantKg} kg</strong></div>
                <p className="field-hint" style={{ gridColumn: '1 / -1', margin: 0 }}>
                  {deltaV.assumptions}
                </p>
              </div>
            ) : (
              <p className="field-hint" role="status">{deltaV.reason}</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
