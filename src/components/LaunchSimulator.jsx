import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Rewind,
  FastForward,
  Rocket,
  AlertTriangle,
  FlaskConical,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  Video,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Gauge,
  RefreshCw,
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
} from '../services/launchSimulation.js';
import { createLaunchScene } from './launchScene.js';
import RocketSchematic from './lvm3/RocketSchematic.jsx';
import { CAMERA_MODES } from './lvm3/CinematicCamera.js';
import {
  MISSION_MODES,
  COUNTDOWN_START_S,
  getMissionEvents,
  getTimelineEndSec,
  getAscentDurationForMode,
  isSeparationInProgress,
  evaluateVehicleMissionState,
  formatMissionTClock,
} from './lvm3/MissionTimeline.js';

const QUALITY_OPTIONS = ['auto', 'low', 'medium', 'high', 'ultra'];

function formatCoord(deg, posDir, negDir) {
  if (!Number.isFinite(deg)) return '—';
  return `${Math.abs(deg).toFixed(2)}° ${deg >= 0 ? posDir : negDir}`;
}

export default function LaunchSimulator({ initialConfig = null, onMissionChange }) {
  const hostRef = useRef(null);
  const sceneRef = useRef(null);
  const toastTimerRef = useRef(null);

  const isNarrowInit = typeof window !== 'undefined' && window.innerWidth <= 960;
  const [leftOpen, setLeftOpen] = useState(!isNarrowInit);
  const [rightOpen, setRightOpen] = useState(!isNarrowInit);

  const [missionMode, setMissionMode] = useState(MISSION_MODES.REFERENCE);
  const [name, setName] = useState(initialConfig?.name ?? 'CMS-03 (LVM3-M5)');
  const [siteId, setSiteId] = useState(initialConfig?.site?.id ?? 'sriharikota');
  const [altitudeKm, setAltitudeKm] = useState(
    initialConfig ? String(initialConfig.targetAltitudeKm) : '550',
  );
  const [inclinationDeg, setInclinationDeg] = useState(
    initialConfig ? String(initialConfig.inclinationDeg) : '51.6',
  );
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [cinematicMode, setCinematicMode] = useState(true);
  const [autoSlowMo, setAutoSlowMo] = useState(true);
  const [cameraMode, setCameraMode] = useState('launch-pad');
  const [quality, setQuality] = useState('auto');

  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(0.5);
  const [voiceEnabled, setVoiceEnabled] = useState(false);

  const [missionConfig, setMissionConfig] = useState(initialConfig);
  const [isPaused, setIsPaused] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [webglError, setWebglError] = useState(null);
  const [eventBanner, setEventBanner] = useState(null);
  const [eventHistory, setEventHistory] = useState([]);

  const [liveState, setLiveState] = useState(() => {
    const t0 = COUNTDOWN_START_S;
    const v0 = evaluateVehicleMissionState(MISSION_MODES.REFERENCE, t0);
    if (initialConfig) {
      return {
        ...evaluateLaunchState(initialConfig, 0),
        tSec: t0,
        vehicle: v0,
        slowMoActive: false,
        effectiveSpeed: 30,
        cameraMode: 'launch-pad',
        visualScaleExaggerated: true,
        missionMode: MISSION_MODES.REFERENCE,
      };
    }
    return {
      tSec: t0,
      altitudeKm: 0,
      speedKmS: 0.44,
      downrangeKm: 0,
      slantRangeKm: 0,
      latDeg: getLaunchSiteById('sriharikota').lat,
      lonDeg: getLaunchSiteById('sriharikota').lon,
      periodMin: 95.6,
      phase: 'ASCENT',
      vehicle: v0,
      slowMoActive: false,
      effectiveSpeed: 1,
      cameraMode: 'launch-pad',
      visualScaleExaggerated: true,
      missionMode: MISSION_MODES.REFERENCE,
    };
  });

  const site = useMemo(() => getLaunchSiteById(siteId), [siteId]);
  const timelineEvents = useMemo(() => getMissionEvents(missionMode), [missionMode]);
  const timelineEndS = useMemo(() => getTimelineEndSec(missionMode), [missionMode]);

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

  // Auto-collapse side panels cleanly when resizing down to tablet/phone widths
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth <= 960) {
        setLeftOpen(false);
        setRightOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const pushBanner = (evt) => {
    if (!evt) return;
    setEventBanner(evt);
    setEventHistory((prev) => {
      if (prev[0]?.id === evt.id) return prev;
      return [{ id: evt.id, label: evt.label, banner: evt.banner, t: evt.t }, ...prev].slice(0, 6);
    });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setEventBanner((cur) => (cur?.id === evt.id ? null : cur));
    }, 4500);
  };

  // Mount Three.js LVM3 launch scene once
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    try {
      const instance = createLaunchScene(container, {
        onStateUpdate: (state) => setLiveState(state),
        onMissionEvent: (evt) => pushBanner(evt),
        onCameraModeChange: (nextMode) => setCameraMode(nextMode),
      });
      sceneRef.current = instance;
      instance.setSpeedMultiplier(speedMultiplier);
      instance.setCinematicMode(cinematicMode);
      instance.setAutoSlowMo(autoSlowMo);
      instance.setQuality(quality);
      instance.setAudioOptions({ muted, volume, voiceEnabled });

      if (initialConfig) {
        instance.startMission(initialConfig, {
          autoStart: true,
          mode: MISSION_MODES.REFERENCE,
          startTime: COUNTDOWN_START_S,
        });
      } else {
        instance.previewSite(site, 0);
      }
      setWebglError(null);

      return () => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        instance.dispose();
        sceneRef.current = null;
      };
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'WebGL context could not be initialized.',
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneRef.current?.setSpeedMultiplier(speedMultiplier);
  }, [speedMultiplier]);

  useEffect(() => {
    sceneRef.current?.setCinematicMode(cinematicMode);
  }, [cinematicMode]);

  useEffect(() => {
    sceneRef.current?.setAutoSlowMo(autoSlowMo);
  }, [autoSlowMo]);

  useEffect(() => {
    sceneRef.current?.setQuality(quality);
  }, [quality]);

  useEffect(() => {
    sceneRef.current?.setAudioOptions({ muted, volume, voiceEnabled });
  }, [muted, volume, voiceEnabled]);

  useEffect(() => {
    if (!missionConfig) {
      sceneRef.current?.previewSite(site, 0);
    }
  }, [site, missionConfig]);

  const handleModeSwitch = (nextMode) => {
    setMissionMode(nextMode);
    if (nextMode === MISSION_MODES.REFERENCE) {
      setName('CMS-03 (LVM3-M5)');
      setSiteId('sriharikota');
    } else if (name === 'CMS-03 (LVM3-M5)') {
      setName('OrbitZero-1');
    }
    setEventHistory([]);
    sceneRef.current?.setMissionMode(nextMode);
  };

  const handleLaunch = (e) => {
    e?.preventDefault?.();
    setSubmitAttempted(true);
    if (!validation.valid) return;

    const base = createLaunchConfig({
      name,
      site,
      altitudeKm,
      inclinationDeg,
      gmst0: 0,
    });
    const config = {
      ...base,
      ascentDurationS: getAscentDurationForMode(missionMode),
      launchEpochMs: Date.now(),
    };

    setMissionConfig(config);
    onMissionChange?.(config);
    setIsPaused(false);
    setEventHistory([]);
    sceneRef.current?.setSpeedMultiplier(speedMultiplier);
    sceneRef.current?.startMission(config, {
      autoStart: true,
      mode: missionMode,
      startTime: COUNTDOWN_START_S,
    });
  };

  const handlePauseToggle = () => {
    if (!missionConfig) {
      handleLaunch();
      return;
    }
    const nextPaused = !isPaused;
    setIsPaused(nextPaused);
    sceneRef.current?.setPaused(nextPaused);
  };

  const handleRestart = () => {
    if (!missionConfig) {
      handleLaunch();
      return;
    }
    setIsPaused(false);
    setEventHistory([]);
    sceneRef.current?.startMission(missionConfig, {
      autoStart: true,
      mode: missionMode,
      startTime: COUNTDOWN_START_S,
    });
  };

  const handleRewind = () => {
    const nextT = Math.max(COUNTDOWN_START_S, (liveState?.tSec ?? 0) - 15);
    sceneRef.current?.scrubTo(nextT);
  };

  const handleScrub = (e) => {
    const val = Number(e.target.value);
    if (!missionConfig && validation.valid) {
      const config = {
        ...createLaunchConfig({ name, site, altitudeKm, inclinationDeg, gmst0: 0 }),
        ascentDurationS: getAscentDurationForMode(missionMode),
        launchEpochMs: Date.now(),
      };
      setMissionConfig(config);
      onMissionChange?.(config);
      setIsPaused(true);
      sceneRef.current?.startMission(config, { autoStart: false, mode: missionMode, startTime: val });
      return;
    }
    sceneRef.current?.scrubTo(val);
  };

  const handleJumpEvent = (evtId) => {
    if (!missionConfig && validation.valid) {
      const config = {
        ...createLaunchConfig({ name, site, altitudeKm, inclinationDeg, gmst0: 0 }),
        ascentDurationS: getAscentDurationForMode(missionMode),
        launchEpochMs: Date.now(),
      };
      setMissionConfig(config);
      onMissionChange?.(config);
      setIsPaused(false);
      sceneRef.current?.startMission(config, { autoStart: true, mode: missionMode, startTime: COUNTDOWN_START_S });
    }
    sceneRef.current?.jumpToEvent(evtId);
  };

  const vState = liveState?.vehicle;
  const tNow = liveState?.tSec ?? COUNTDOWN_START_S;
  const sepInProgress = isSeparationInProgress(missionMode, tNow);

  const showIncError = Boolean(validation.errors.inclinationDeg);
  const showAltError = Boolean(validation.errors.altitudeKm);
  const showNameError = submitAttempted && Boolean(validation.errors.name);

  return (
    <div className={`lvm3-shell view-fade ${leftOpen ? 'has-left' : ''} ${rightOpen ? 'has-right' : ''}`}>
      {/* ---------------- LEFT PANEL: Mission & Vehicle Setup ---------------- */}
      {leftOpen && (
        <aside className="lvm3-panel lvm3-left" aria-label="Mission configuration">
          <div className="lvm3-panel-head">
            <div className="lvm3-panel-title">
              <Rocket size={15} strokeWidth={2} aria-hidden="true" />
              <span>LVM3 Mission Setup</span>
            </div>
            <button
              type="button"
              className="lvm3-icon-btn"
              onClick={() => setLeftOpen(false)}
              aria-label="Collapse mission setup panel"
              title="Collapse left panel"
            >
              <PanelLeftClose size={15} />
            </button>
          </div>

          <div className="lvm3-panel-body">
            {/* Mission Mode Switch */}
            <div className="lvm3-mode-switch" role="group" aria-label="Mission mode">
              <button
                type="button"
                className={`lvm3-mode-btn ${missionMode === MISSION_MODES.REFERENCE ? 'is-active' : ''}`}
                onClick={() => handleModeSwitch(MISSION_MODES.REFERENCE)}
              >
                ISRO Reference
              </button>
              <button
                type="button"
                className={`lvm3-mode-btn ${missionMode === MISSION_MODES.CUSTOM ? 'is-active' : ''}`}
                onClick={() => handleModeSwitch(MISSION_MODES.CUSTOM)}
              >
                Custom Launch
              </button>
            </div>

            <p className="lvm3-disclaimer">
              <FlaskConical size={12} aria-hidden="true" />
              {missionMode === MISSION_MODES.REFERENCE
                ? 'Simulated reconstruction of the published LVM3-M5 / CMS-03 nominal timeline.'
                : 'Illustrative custom 510 s ascent timeline — not official ISRO flight data.'}
            </p>

            <form className="launch-form" onSubmit={handleLaunch} noValidate>
              <div className="form-field">
                <label htmlFor="sat-name">Mission / Satellite name</label>
                <input
                  id="sat-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={40}
                />
                {showNameError && (
                  <p className="field-error" role="alert">{validation.errors.name}</p>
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
                      {s.name} ({Math.abs(s.lat).toFixed(1)}°{s.lat >= 0 ? 'N' : 'S'})
                    </option>
                  ))}
                </select>
                <p className="field-hint">
                  Min direct inclination: {Math.abs(site.lat).toFixed(2)}°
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
                  {showAltError && <p className="field-error">{validation.errors.altitudeKm}</p>}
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
                  <AlertTriangle size={14} strokeWidth={2} />
                  <p>{validation.errors.inclinationDeg}</p>
                </div>
              )}

              <button type="submit" className="primary-btn" disabled={!validation.valid}>
                <Rocket size={15} strokeWidth={1.9} />
                {missionConfig ? 'Relaunch LVM3 (Simulated)' : 'Launch LVM3 (Simulated)'}
              </button>
            </form>

            {/* Graphics Quality & Audio Controls */}
            <div className="lvm3-section-box">
              <div className="lvm3-sub-label">Graphics quality</div>
              <div className="lvm3-quality-row" role="group" aria-label="Graphics quality">
                {QUALITY_OPTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className={`lvm3-chip ${quality === q ? 'is-active' : ''}`}
                    onClick={() => setQuality(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="lvm3-section-box">
              <div className="lvm3-sub-label">Mission audio (cinematic feedback)</div>
              <div className="lvm3-audio-row">
                <button
                  type="button"
                  className={`lvm3-chip ${!muted ? 'is-active' : ''}`}
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                >
                  {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  {muted ? 'Muted' : 'Sound on'}
                </button>
                <button
                  type="button"
                  className={`lvm3-chip ${voiceEnabled ? 'is-active' : ''}`}
                  onClick={() => setVoiceEnabled((v) => !v)}
                  disabled={muted}
                  aria-label={voiceEnabled ? 'Disable voice cues' : 'Enable voice cues'}
                >
                  {voiceEnabled ? <Mic size={13} /> : <MicOff size={13} />}
                  Voice
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                disabled={muted}
                aria-label="Audio volume"
                className="lvm3-vol-slider"
              />
            </div>

            <div className="lvm3-section-box">
              <div className="lvm3-sub-label">Recent mission events</div>
              {eventHistory.length === 0 ? (
                <p className="lvm3-empty-note">Launch or scrub timeline to log events.</p>
              ) : (
                <ul className="lvm3-event-log">
                  {eventHistory.map((ev, idx) => (
                    <li key={`${ev.id}-${idx}`}>
                      <span className="lvm3-mono">{formatMissionTClock(ev.t)}</span>
                      <span>{ev.label}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* ---------------- CENTER: Dominant 3D LVM3 Viewport ---------------- */}
      <section className="lvm3-viewport" aria-label="3D LVM3 rocket launch viewport">
        <div ref={hostRef} className="earth-canvas-host" />

        {/* Top overlay bar */}
        <div className="lvm3-vp-top">
          <div className="lvm3-vp-left-group">
            {!leftOpen && (
              <button
                type="button"
                className="control-btn"
                onClick={() => {
                  setLeftOpen(true);
                  if (typeof window !== 'undefined' && window.innerWidth <= 960) {
                    setRightOpen(false);
                  }
                }}
                aria-label="Open mission setup panel"
              >
                <PanelLeftOpen size={14} /> Setup
              </button>
            )}
            <div className="lvm3-title-card">
              <div className="lvm3-title-row">
                <h2>{missionConfig?.name ?? name}</h2>
                <span className="sim-badge">
                  <FlaskConical size={11} aria-hidden="true" /> SIMULATED
                </span>
              </div>
              <p>ISRO LVM3 / GSLV Mark III · {site.name}</p>
            </div>
          </div>

          <div className="lvm3-vp-right-group">
            <span className="lvm3-scale-pill" title="Earth enlarged to R=12u (218× rocket height at pad); rocket remains modestly scaled for visibility">
              Planet R=12u · Scaled for visibility
            </span>
            {liveState?.slowMoActive && autoSlowMo && (
              <span className="lvm3-slowmo-pill">
                <Gauge size={12} aria-hidden="true" /> SLOW-MO 0.25×
              </span>
            )}
            {!rightOpen && (
              <button
                type="button"
                className="control-btn"
                onClick={() => {
                  setRightOpen(true);
                  if (typeof window !== 'undefined' && window.innerWidth <= 960) {
                    setLeftOpen(false);
                  }
                }}
                aria-label="Open telemetry panel"
              >
                <PanelRightOpen size={14} /> Telemetry
              </button>
            )}
          </div>
        </div>

        {/* Countdown display right before T+0 */}
        {missionConfig && tNow < 0 && (
          <div className="lvm3-countdown-hud" aria-live="assertive">
            <span className="lvm3-countdown-clock">{formatMissionTClock(tNow)}</span>
            <span className="lvm3-countdown-sub">TERMINAL COUNTDOWN · IGNITION STANDBY</span>
          </div>
        )}

        {/* Animated mission event notification toast */}
        {eventBanner && (
          <div
            className={`lvm3-event-toast is-${eventBanner.kind}`}
            role="status"
            aria-live="polite"
          >
            <span className="lvm3-mono">{formatMissionTClock(eventBanner.t)}</span>
            <strong>{eventBanner.banner}</strong>
          </div>
        )}

        {/* Bottom-left path legend inside viewport */}
        <div className="lvm3-vp-legend">
          <span className="legend-item">
            <span className="legend-line is-solid" aria-hidden="true" /> Travelled
          </span>
          <span className="legend-item">
            <span className="legend-line is-dashed" aria-hidden="true" /> Next orbit
          </span>
        </div>

        {webglError && (
          <div className="webgl-fallback" role="alert">
            <h2>3D viewport unavailable</h2>
            <p>{webglError}</p>
          </div>
        )}
      </section>

      {/* ---------------- RIGHT PANEL: Telemetry + Interactive Schematic ---------------- */}
      {rightOpen && (
        <aside className="lvm3-panel lvm3-right" aria-label="Mission telemetry and rocket schematic">
          <div className="lvm3-panel-head">
            <div className="lvm3-panel-title">
              <span className={`phase-pill ${sepInProgress ? 'is-ascent' : 'is-orbit'}`}>
                {vState?.flightPhase ?? 'PRE-LAUNCH'}
              </span>
              <span className="lvm3-met">{formatMissionTClock(tNow)}</span>
            </div>
            <button
              type="button"
              className="lvm3-icon-btn"
              onClick={() => setRightOpen(false)}
              aria-label="Collapse telemetry panel"
              title="Collapse right panel"
            >
              <PanelRightClose size={15} />
            </button>
          </div>

          <div className="lvm3-panel-body">
            {/* Compact Core Telemetry with Exact Downrange & Slant Range */}
            <dl className="lvm3-tel-grid">
              <div>
                <dt>Altitude</dt>
                <dd>{(liveState?.altitudeKm ?? 0).toFixed(liveState?.altitudeKm < 20 ? 2 : 1)} km</dd>
              </div>
              <div>
                <dt>Velocity</dt>
                <dd>{(liveState?.speedKmS ?? 0.44).toFixed(2)} km/s</dd>
              </div>
              <div>
                <dt>Downrange</dt>
                <dd>{(liveState?.downrangeKm ?? 0).toFixed(1)} km</dd>
              </div>
              <div>
                <dt>Slant range</dt>
                <dd>{(liveState?.slantRangeKm ?? 0).toFixed(1)} km</dd>
              </div>
              <div>
                <dt>Latitude</dt>
                <dd>{formatCoord(liveState?.latDeg, 'N', 'S')}</dd>
              </div>
              <div>
                <dt>Longitude</dt>
                <dd>{formatCoord(liveState?.lonDeg, 'E', 'W')}</dd>
              </div>
              <div>
                <dt>Propulsion</dt>
                <dd>{vState?.activePropulsion ?? 'Standby'}</dd>
              </div>
              <div>
                <dt>Attached</dt>
                <dd>{vState?.attachedCount ?? 6} / 6 parts</dd>
              </div>
              <div>
                <dt>Target</dt>
                <dd>{altitudeKm} km · {Number(inclinationDeg).toFixed(1)}°</dd>
              </div>
              <div>
                <dt>Next event</dt>
                <dd>
                  {vState?.nextEvent
                    ? `${vState.nextEvent.label} (${Math.ceil(vState.countdownToNextS)}s)`
                    : 'Complete'}
                </dd>
              </div>
            </dl>

            {/* Interactive SVG Rocket Schematic */}
            <div className="lvm3-section-box">
              <div className="lvm3-sub-label">Interactive vehicle schematic</div>
              <RocketSchematic vehicleState={vState} />
            </div>

            {/* 6 Individual Stage Status Cards + Illustrative Burn Progress */}
            <div className="lvm3-section-box">
              <div className="lvm3-sub-label">Stage status · illustrative burn progress</div>
              <div className="lvm3-stages-list">
                {vState?.stageStatuses.map((st) => (
                  <div key={st.id} className="lvm3-stage-row">
                    <div className="lvm3-stage-top">
                      <span className="lvm3-stage-name">{st.label}</span>
                      <span className={`lvm3-st-badge is-${st.status.toLowerCase()}`}>
                        {st.status}
                      </span>
                    </div>
                    {st.burnPct !== null && (
                      <div className="lvm3-burn-track" title={`Illustrative burn remaining: ${st.burnPct}%`}>
                        <div
                          className={`lvm3-burn-fill ${st.status === 'Active' ? 'is-firing' : ''}`}
                          style={{ width: `${st.burnPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* ---------------- BOTTOM BAR: Timeline, Playback, Camera Director ---------------- */}
      <footer className="lvm3-bottom" aria-label="Mission timeline and playback controls">
        {/* Interactive Event Marker Timeline */}
        <div className="lvm3-timeline-row">
          <span className="lvm3-tl-clock">{formatMissionTClock(Math.min(timelineEndS, tNow))}</span>

          <div className="lvm3-tl-track-wrap">
            <input
              type="range"
              min={COUNTDOWN_START_S}
              max={timelineEndS}
              step={0.5}
              value={Math.min(timelineEndS, Math.max(COUNTDOWN_START_S, tNow))}
              onChange={handleScrub}
              className="lvm3-tl-slider"
              aria-label="Mission timeline scrubber"
            />
            <div className="lvm3-tl-markers" aria-label="Jump to mission event">
              {timelineEvents.map((evt) => {
                const pct = ((evt.t - COUNTDOWN_START_S) / (timelineEndS - COUNTDOWN_START_S)) * 100;
                const isDone = tNow >= evt.t + 0.5;
                const isSepNow = evt.kind === 'separation' && tNow >= evt.t && tNow <= evt.t + 10;
                const isActive = vState?.prevEvent?.id === evt.id && !isSepNow;
                const colorClass = isSepNow
                  ? 'is-amber'
                  : isActive
                    ? 'is-cyan'
                    : isDone
                      ? 'is-green'
                      : 'is-grey';
                return (
                  <button
                    key={evt.id}
                    type="button"
                    className={`lvm3-tl-dot ${colorClass}`}
                    style={{ left: `${pct}%` }}
                    onClick={() => handleJumpEvent(evt.id)}
                    title={`${evt.label} (${formatMissionTClock(evt.t)})`}
                    aria-label={`Jump to ${evt.label}`}
                  />
                );
              })}
            </div>
          </div>

          <span className="lvm3-tl-end">{formatMissionTClock(timelineEndS)}</span>
        </div>

        {/* Playback, Speed, Cinematic & 10-mode Camera Controls */}
        <div className="lvm3-ctrl-row">
          <div className="lvm3-ctrl-group">
            <button type="button" className="lvm3-btn is-primary" onClick={handlePauseToggle}>
              {missionConfig && !isPaused ? <Pause size={14} /> : <Play size={14} />}
              {missionConfig && !isPaused ? 'Pause' : missionConfig ? 'Resume' : 'Start'}
            </button>
            <button type="button" className="lvm3-btn" onClick={handleRewind} title="Rewind 15s">
              <Rewind size={14} /> -15s
            </button>
            <button type="button" className="lvm3-btn" onClick={handleRestart} title="Restart mission">
              <RotateCcw size={14} /> Restart
            </button>
            <button
              type="button"
              className="lvm3-btn"
              onClick={() => sceneRef.current?.replayLastSeparation()}
              title="Replay last separation"
            >
              <RefreshCw size={13} /> Replay sep
            </button>
            <button
              type="button"
              className="lvm3-btn"
              onClick={() => sceneRef.current?.skipToNextEvent()}
              title="Skip to next mission event"
            >
              <FastForward size={14} /> Next
            </button>
          </div>

          <div className="lvm3-ctrl-group" role="group" aria-label="Simulation speed">
            {SPEED_MULTIPLIERS.map((m) => (
              <button
                key={m}
                type="button"
                className={`lvm3-chip ${speedMultiplier === m ? 'is-active' : ''}`}
                onClick={() => setSpeedMultiplier(m)}
              >
                {m}×
              </button>
            ))}
          </div>

          <div className="lvm3-ctrl-group">
            <button
              type="button"
              className={`lvm3-chip ${cinematicMode ? 'is-active' : ''}`}
              onClick={() => setCinematicMode((v) => !v)}
              title="Auto cinematic camera director"
            >
              <Video size={13} /> Cinematic
            </button>
            <button
              type="button"
              className={`lvm3-chip ${autoSlowMo ? 'is-active' : ''}`}
              onClick={() => setAutoSlowMo((v) => !v)}
              title="Auto slow-motion during separations"
            >
              <Gauge size={13} /> Slow-mo
            </button>

            <select
              className="lvm3-cam-select"
              aria-label="Camera mode"
              value={cameraMode}
              onChange={(e) => {
                const m = e.target.value;
                setCameraMode(m);
                sceneRef.current?.setCameraMode(m);
              }}
            >
              {CAMERA_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  Cam: {m.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="lvm3-chip"
              onClick={() => sceneRef.current?.resetCamera()}
              title="Reset camera to launch pad"
            >
              Reset cam
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
