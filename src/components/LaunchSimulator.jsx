import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Rocket,
  AlertTriangle,
  FlaskConical,
  GripHorizontal,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  LAUNCH_SITES,
  MIN_ALTITUDE_KM,
  MAX_ALTITUDE_KM,
  SPEED_MULTIPLIERS,
  getLaunchSiteById,
  validateLaunchParams,
  createLaunchConfig,
  evaluateLaunchState,
  formatMissionClock,
} from '../services/launchSimulation.js';
import { createLaunchScene } from './launchScene.js';

function getInitialLaunchPositions() {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const isCompact = vw <= 760;
  if (isCompact) {
    const gap = 8;
    const setupW = Math.max(170, Math.floor((vw - 24 - gap) * 0.56));
    const telW = Math.max(146, Math.floor((vw - 24 - gap) * 0.44));
    return {
      setup: { x: 12, y: 122, w: setupW },
      telemetry: { x: 12 + setupW + gap, y: 122, w: telW },
    };
  }
  return {
    setup: { x: 264, y: 84, w: 320 },
    telemetry: { x: Math.max(604, vw - 252), y: 84, w: 228 },
  };
}

function clampBlock(x, y, w) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const minY = vw <= 820 ? 60 : 10;
  const maxX = Math.max(8, vw - Math.min(w, vw - 16) - 8);
  const maxY = Math.max(minY, vh - 80);
  return {
    x: Math.min(Math.max(8, x), maxX),
    y: Math.min(Math.max(minY, y), maxY),
  };
}

export default function LaunchSimulator({ initialConfig = null, onMissionChange }) {
  const hostRef = useRef(null);
  const sceneRef = useRef(null);

  const [name, setName] = useState(initialConfig?.name ?? 'OrbitZero-1');
  const [siteId, setSiteId] = useState(initialConfig?.site?.id ?? 'sriharikota');
  const [altitudeKm, setAltitudeKm] = useState(
    initialConfig ? String(initialConfig.targetAltitudeKm) : '550',
  );
  const [inclinationDeg, setInclinationDeg] = useState(
    initialConfig ? String(initialConfig.inclinationDeg) : '51.6',
  );
  const [speedMultiplier, setSpeedMultiplier] = useState(60);

  const [missionConfig, setMissionConfig] = useState(initialConfig);
  const [isPaused, setIsPaused] = useState(false);
  const [liveState, setLiveState] = useState(() =>
    initialConfig ? evaluateLaunchState(initialConfig, 0) : null,
  );
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [webglError, setWebglError] = useState(null);
  const [positions, setPositions] = useState(getInitialLaunchPositions);
  const [collapsed, setCollapsed] = useState({ setup: false, telemetry: false });
  const dragRef = useRef(null);
  const hasDraggedRef = useRef(false);

  // Reflow side-by-side cleanly on resize before the user drags manually,
  // or keep manually dragged positions clamped safely inside the viewport.
  useEffect(() => {
    const onResize = () => {
      if (!hasDraggedRef.current) {
        setPositions(getInitialLaunchPositions());
        return;
      }
      setPositions((prev) => ({
        setup: {
          ...prev.setup,
          ...clampBlock(prev.setup.x, prev.setup.y, prev.setup.w),
        },
        telemetry: {
          ...prev.telemetry,
          ...clampBlock(prev.telemetry.x, prev.telemetry.y, prev.telemetry.w),
        },
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const stopBubble = (e) => {
    e.stopPropagation();
  };

  const startDrag = (key) => (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    hasDraggedRef.current = true;
    const start = positions[key];
    dragRef.current = {
      key,
      pointerId: e.pointerId,
      originX: e.clientX,
      originY: e.clientY,
      startX: start.x,
      startY: start.y,
      w: start.w,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const moveDrag = (key) => (e) => {
    const d = dragRef.current;
    if (!d || d.key !== key || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const next = clampBlock(
      d.startX + (e.clientX - d.originX),
      d.startY + (e.clientY - d.originY),
      d.w,
    );
    setPositions((prev) => ({
      ...prev,
      [key]: { ...prev[key], x: next.x, y: next.y },
    }));
  };

  const endDrag = (e) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
      e.stopPropagation();
    }
  };

  const site = useMemo(() => getLaunchSiteById(siteId), [siteId]);

  const validation = useMemo(
    () =>
      validateLaunchParams({
        name,
        site,
        altitudeKm,
        inclinationDeg,
      }),
    [name, site, altitudeKm, inclinationDeg],
  );

  // Mount dedicated Three.js scene
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    try {
      const instance = createLaunchScene(container, {
        onStateUpdate: (state) => setLiveState(state),
      });
      sceneRef.current = instance;
      instance.setSpeedMultiplier(speedMultiplier);
      if (initialConfig) {
        instance.startMission(initialConfig, { autoStart: true });
      } else {
        instance.previewSite(site, 0);
      }
      setWebglError(null);

      return () => {
        instance.dispose();
        sceneRef.current = null;
      };
    } catch (err) {
      setWebglError(
        err instanceof Error
          ? err.message
          : 'WebGL context could not be initialized.',
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep speed multiplier synced live
  useEffect(() => {
    sceneRef.current?.setSpeedMultiplier(speedMultiplier);
  }, [speedMultiplier]);

  // Preview launch pad when user switches site prior to launching
  useEffect(() => {
    if (!missionConfig) {
      sceneRef.current?.previewSite(site, 0);
    }
  }, [site, missionConfig]);

  const handleLaunch = (e) => {
    e.preventDefault();
    setSubmitAttempted(true);

    if (!validation.valid) {
      return;
    }

    const config = {
      ...createLaunchConfig({
        name,
        site,
        altitudeKm,
        inclinationDeg,
        gmst0: 0,
      }),
      launchEpochMs: Date.now(),
    };

    setMissionConfig(config);
    onMissionChange?.(config);
    setIsPaused(false);
    sceneRef.current?.setSpeedMultiplier(speedMultiplier);
    sceneRef.current?.startMission(config, { autoStart: true });
  };

  const handlePauseToggle = () => {
    if (!missionConfig) return;
    const nextPaused = !isPaused;
    setIsPaused(nextPaused);
    sceneRef.current?.setPaused(nextPaused);
  };

  const handleReset = () => {
    if (!missionConfig) return;
    setIsPaused(true);
    sceneRef.current?.resetMission();
  };

  const handleClearMission = () => {
    setMissionConfig(null);
    onMissionChange?.(null);
    setLiveState(null);
    setIsPaused(false);
    sceneRef.current?.clearMission();
    sceneRef.current?.previewSite(site, 0);
  };

  const showIncError = Boolean(validation.errors.inclinationDeg);
  const showAltError = Boolean(validation.errors.altitudeKm);
  const showNameError = submitAttempted && Boolean(validation.errors.name);

  const formatCoord = (deg, posDir, negDir) => {
    if (!Number.isFinite(deg)) return '—';
    const dir = deg >= 0 ? posDir : negDir;
    return `${Math.abs(deg).toFixed(2)}° ${dir}`;
  };

  return (
    <div className="launch-full-stage view-fade">
      <section
        className="earth-stage launch-viewport is-full"
        aria-label="Simulated launch 3D viewport"
      >
        <div ref={hostRef} className="earth-canvas-host" />

        <div className="viewport-overlay-top">
          <div className="viewport-heading">
            <div className="launch-viewport-title-row">
              <h2 className="viewport-title">
                {missionConfig ? missionConfig.name : 'Launch Satellite'}
              </h2>
              <span className="sim-badge">
                <FlaskConical size={12} strokeWidth={2} aria-hidden="true" />
                SIMULATED
              </span>
            </div>
            <p className="viewport-subtitle">
              {missionConfig
                ? `${missionConfig.site.name} → ${missionConfig.targetAltitudeKm} km @ ${missionConfig.inclinationDeg.toFixed(1)}°`
                : `Launch site: ${site.name} — drag setup & telemetry blocks anywhere`}
            </p>
          </div>
        </div>

        <div className="viewport-overlay-bottom">
          <div className="viewport-actions">
            <button
              type="button"
              className="control-btn"
              onClick={() => sceneRef.current?.resetView()}
            >
              <RotateCcw size={14} strokeWidth={1.9} />
              Reset view
            </button>
          </div>

          <div className="path-legend" aria-label="Simulated path legend">
            <span className="legend-item">
              <span className="legend-line is-solid" aria-hidden="true" />
              Travelled (SIMULATED)
            </span>
            <span className="legend-item">
              <span className="legend-line is-dashed" aria-hidden="true" />
              Next orbit (SIMULATED)
            </span>
          </div>
        </div>

        {webglError && (
          <div className="webgl-fallback" role="alert">
            <h2>3D viewport unavailable</h2>
            <p>{webglError}</p>
          </div>
        )}
      </section>

      {/* Independent Draggable Floating Blocks: Launch Setup + Live Telemetry */}
      <div className="inspector-layer">
        {/* Draggable Block 1: Launch Setup */}
        <aside
          className="inspector-block launch-float-block is-draggable"
          aria-label="Simulated launch controls"
          style={{
            left: `${positions.setup.x}px`,
            top: `${positions.setup.y}px`,
            width: `${positions.setup.w}px`,
          }}
          onPointerDown={stopBubble}
          onPointerUp={stopBubble}
          onWheel={stopBubble}
        >
          <div
            className="inspector-drag-bar"
            onPointerDown={startDrag('setup')}
            onPointerMove={moveDrag('setup')}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            title="Drag to move launch setup block"
          >
            <span className="drag-handle-group">
              <GripHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
              <span className="inspector-preview-label">Launch Setup</span>
              <span className="sim-badge is-compact">SIMULATED</span>
            </span>
            <button
              type="button"
              className="inspector-close"
              onClick={() =>
                setCollapsed((prev) => ({ ...prev, setup: !prev.setup }))
              }
              aria-label={collapsed.setup ? 'Expand launch setup' : 'Collapse launch setup'}
              title={collapsed.setup ? 'Expand' : 'Collapse'}
            >
              {collapsed.setup ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
          </div>

          {!collapsed.setup && (
            <form className="launch-form" onSubmit={handleLaunch} noValidate>
              <div className="form-field">
                <label htmlFor="sat-name">Satellite name</label>
                <input
                  id="sat-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="OrbitZero-1"
                  maxLength={40}
                />
                {showNameError && (
                  <p className="field-error" role="alert">
                    {validation.errors.name}
                  </p>
                )}
              </div>

              <div className="form-field">
                <label htmlFor="launch-site">Launch site</label>
                <select
                  id="launch-site"
                  value={siteId}
                  onChange={(e) => setSiteId(e.target.value)}
                >
                  {LAUNCH_SITES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({Math.abs(s.lat).toFixed(1)}°
                      {s.lat >= 0 ? 'N' : 'S'})
                    </option>
                  ))}
                </select>
                <p className="field-hint">
                  Site latitude: {Math.abs(site.lat).toFixed(2)}°
                  {site.lat >= 0 ? 'N' : 'S'} — minimum direct inclination is{' '}
                  {Math.abs(site.lat).toFixed(2)}°.
                </p>
              </div>

              <div className="form-row-two">
                <div className="form-field">
                  <label htmlFor="target-alt">Altitude (km)</label>
                  <input
                    id="target-alt"
                    type="number"
                    min={MIN_ALTITUDE_KM}
                    max={MAX_ALTITUDE_KM}
                    step={10}
                    value={altitudeKm}
                    onChange={(e) => setAltitudeKm(e.target.value)}
                  />
                  {showAltError && (
                    <p className="field-error" role="alert">
                      {validation.errors.altitudeKm}
                    </p>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="target-inc">Inclination (°)</label>
                  <input
                    id="target-inc"
                    type="number"
                    min={0}
                    max={180}
                    step={0.1}
                    value={inclinationDeg}
                    onChange={(e) => setInclinationDeg(e.target.value)}
                    aria-invalid={showIncError}
                  />
                </div>
              </div>

              {showIncError && (
                <div className="validation-alert" role="alert">
                  <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
                  <p>{validation.errors.inclinationDeg}</p>
                </div>
              )}

              <div className="form-field">
                <label htmlFor="speed-mult">
                  Time speed multiplier{' '}
                  <span className="field-value-mono">{speedMultiplier}×</span>
                </label>
                <div
                  className="speed-options"
                  role="group"
                  aria-label="Time speed multiplier"
                >
                  {SPEED_MULTIPLIERS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`speed-chip ${speedMultiplier === m ? 'is-active' : ''}`}
                      onClick={() => setSpeedMultiplier(m)}
                    >
                      {m}×
                    </button>
                  ))}
                </div>
              </div>

              <div className="launch-actions">
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={!validation.valid}
                >
                  <Rocket size={15} strokeWidth={1.9} />
                  Launch (Simulated)
                </button>

                {missionConfig && (
                  <div className="playback-row">
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handlePauseToggle}
                    >
                      {isPaused ? (
                        <>
                          <Play size={14} strokeWidth={2} />
                          Resume
                        </>
                      ) : (
                        <>
                          <Pause size={14} strokeWidth={2} />
                          Pause
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handleReset}
                    >
                      <RotateCcw size={14} strokeWidth={2} />
                      Reset
                    </button>
                  </div>
                )}

                {missionConfig && (
                  <button
                    type="button"
                    className="link-reset-btn"
                    onClick={handleClearMission}
                  >
                    Clear trajectory
                  </button>
                )}
              </div>
            </form>
          )}
        </aside>

        {/* Draggable Block 2: Live Telemetry (compact) */}
        <section
          className="inspector-block launch-float-block is-telemetry-compact is-draggable"
          aria-label="Simulated spacecraft telemetry"
          aria-live="polite"
          style={{
            left: `${positions.telemetry.x}px`,
            top: `${positions.telemetry.y}px`,
            width: `${positions.telemetry.w}px`,
          }}
          onPointerDown={stopBubble}
          onPointerUp={stopBubble}
          onWheel={stopBubble}
        >
          <div
            className="inspector-drag-bar is-compact-bar"
            onPointerDown={startDrag('telemetry')}
            onPointerMove={moveDrag('telemetry')}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            title="Drag to move telemetry block"
          >
            <span className="drag-handle-group">
              <GripHorizontal size={13} strokeWidth={1.8} aria-hidden="true" />
              <span className="inspector-preview-label">Telemetry</span>
              <span className="sim-badge is-compact">SIM</span>
            </span>
            <button
              type="button"
              className="inspector-close is-tiny"
              onClick={() =>
                setCollapsed((prev) => ({
                  ...prev,
                  telemetry: !prev.telemetry,
                }))
              }
              aria-label={
                collapsed.telemetry ? 'Expand telemetry' : 'Collapse telemetry'
              }
              title={collapsed.telemetry ? 'Expand' : 'Collapse'}
            >
              {collapsed.telemetry ? (
                <ChevronDown size={13} />
              ) : (
                <ChevronUp size={13} />
              )}
            </button>
          </div>

          {!collapsed.telemetry && (
            <>
              <div className="tel-compact-head">
                <span className="tel-compact-name">
                  {missionConfig ? missionConfig.name : 'Standby'}
                </span>
                <span className="telemetry-clock">
                  {liveState ? formatMissionClock(liveState.tSec) : 'T+00:00'}
                </span>
              </div>

              {missionConfig && liveState ? (
                <>
                  <div className="tel-compact-phase">
                    <span
                      className={`phase-pill ${
                        liveState.phase === 'ASCENT' ? 'is-ascent' : 'is-orbit'
                      }`}
                    >
                      {liveState.phase === 'ASCENT' ? 'SIM ASCENT' : 'SIM ORBIT'}
                    </span>
                    <span className="tel-compact-period">
                      T={liveState.periodMin.toFixed(1)}m
                    </span>
                  </div>

                  <dl className="tel-compact-grid">
                    <div>
                      <dt>Alt</dt>
                      <dd>{liveState.altitudeKm.toFixed(1)} km</dd>
                    </div>
                    <div>
                      <dt>Vel</dt>
                      <dd>{liveState.speedKmS.toFixed(2)} km/s</dd>
                    </div>
                    <div>
                      <dt>Lat</dt>
                      <dd>{formatCoord(liveState.latDeg, 'N', 'S')}</dd>
                    </div>
                    <div>
                      <dt>Lon</dt>
                      <dd>{formatCoord(liveState.lonDeg, 'E', 'W')}</dd>
                    </div>
                  </dl>
                </>
              ) : (
                <p className="tel-compact-empty">
                  Awaiting launch (SIMULATED).
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
