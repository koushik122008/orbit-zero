import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Gamepad2,
  Zap,
  Sparkles,
  Magnet,
  Shield,
  Camera,
  HelpCircle,
  Heart,
  X,
  Volume2,
  VolumeX,
  AlertTriangle,
  ShieldCheck,
  WifiOff,
  LayoutDashboard,
} from 'lucide-react';
import { createWhaleGame } from './whaleScene.js';
import { formatTimeToApproach } from '../services/screeningMath.js';

const JOY_MAX_RADIUS = 38;
const NORMAL_EXPAND_MS = 5000;

const CONTROLS_LIST = [
  ['WASD / Arrows', 'Move whale (player-controlled only)'],
  ['Shift', 'Boost speed (uses energy)'],
  ['Space', 'Open mouth & swallow nearby debris'],
  ['E', 'Magnet pulse — pulls debris closer (8s cooldown)'],
  ['Q', 'Shield — blocks one satellite hit (12s cooldown)'],
  ['Mouse wheel', 'Zoom camera in / out'],
  ['C', 'Switch camera view (3/4, Overhead, Close Side)'],
  ['P / Esc', 'Pause or resume'],
  ['R', 'Restart round'],
  ['H', 'Show / hide controls'],
];

function formatLastChecked(isoString) {
  if (!isoString) return 'Never';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getAlertObjectName(alert) {
  if (!alert) return 'Unknown object';
  if (alert.secondaryName && alert.primaryName) {
    return `${alert.secondaryName} near ${alert.primaryName}`;
  }
  return alert.secondaryName || alert.primaryName || alert.name || 'Orbital object';
}

function isSeriousAlert(alert) {
  if (!alert) return false;
  return alert.severity?.key === 'high' || Number(alert.missDistanceKm) < 5;
}

function playSeriousWarningTone(muted) {
  if (muted || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [0, 0.22].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(idx === 0 ? 440 : 540, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.11, now + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    });

    setTimeout(() => {
      ctx.close?.().catch(() => {});
    }, 600);
  } catch {
    // Ignore Web Audio blocks or unsupported environments silently
  }
}

export default function OrbitalWhale({
  alerts = [],
  screeningState = { status: 'idle', lastCheckedAt: null, error: null },
  savedSnapshot = null,
  onClearSavedSnapshot,
  onViewOnDashboard,
}) {
  const hostRef = useRef(null);
  const gameRef = useRef(null);
  const joyBaseRef = useRef(null);
  const joyPointerId = useRef(null);
  const toastTimerRef = useRef(null);
  const normalCollapseTimerRef = useRef(null);
  const countdownTimerRef = useRef(null);
  const testSeqRef = useRef(1);
  const lastPlayedSeriousIdRef = useRef(null);
  const prevLiveAlertIdsRef = useRef(new Set((alerts ?? []).map((a) => a.id)));
  const initialSnapshotRef = useRef(savedSnapshot);

  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });
  const [hud, setHud] = useState({
    mode: 'ready',
    alertFrozen: false,
    helpOpen: false,
    score: 0,
    lives: 3,
    maxLives: 3,
    combo: 1,
    comboTimerPct: 0,
    energy: 100,
    timeLeft: 90,
    speedPct: 0,
    debrisCollected: 0,
    smallCleared: 0,
    largeCleared: 0,
    fastCleared: 0,
    satellitesHit: 0,
    swallowActive: false,
    magnetActive: false,
    magnetCd: 0,
    shieldActive: false,
    shieldCd: 0,
    cameraLabel: '3/4 Chase',
    note: null,
  });
  const [result, setResult] = useState(null);
  const [toast, setToast] = useState(null);
  const [webglError, setWebglError] = useState(null);

  // Alert system state
  const [muted, setMuted] = useState(() => savedSnapshot?.muted ?? false);
  const [testOverride, setTestOverride] = useState(
    () => savedSnapshot?.testOverride ?? null,
  );
  const [dismissedIds, setDismissedIds] = useState(
    () => new Set(savedSnapshot?.dismissedIds ?? []),
  );
  const [normalExpanded, setNormalExpanded] = useState(false);
  const [countdown, setCountdown] = useState(null);
  const [resumeNeedsCountdown, setResumeNeedsCountdown] = useState(
    () => Boolean(savedSnapshot?.fromSeriousAlert),
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastNormalKeyRef = useRef(null);

  // Initialize Three.js game once
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    try {
      const instance = createWhaleGame(container, {
        onHudUpdate: (next) => {
          setHud(next);
          if (next.note) {
            setToast(next.note);
            clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => setToast(null), 950);
          }
        },
        onGameOver: (summary) => setResult(summary),
      });
      gameRef.current = instance;
      window.__orbitWhaleDebug = () => instance.getDebugState();
      setWebglError(null);

      const snap = initialSnapshotRef.current;
      if (snap?.scene) {
        instance.importSnapshot(snap.scene);
      }
      const clearSnapTimer = snap?.scene
        ? setTimeout(() => onClearSavedSnapshot?.(), 0)
        : null;

      return () => {
        if (clearSnapTimer) clearTimeout(clearSnapTimer);
        delete window.__orbitWhaleDebug;
        clearTimeout(toastTimerRef.current);
        clearTimeout(normalCollapseTimerRef.current);
        clearTimeout(countdownTimerRef.current);
        instance.dispose();
        gameRef.current = null;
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

  // Keep relative TCA timestamps ticking while not frozen
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // If a brand-new live screening alert arrives while a test override is active,
  // clear the override so real alerts always reach the game live.
  useEffect(() => {
    const currentIds = new Set((alerts ?? []).map((a) => a.id));
    let hasBrandNew = false;
    for (const id of currentIds) {
      if (!prevLiveAlertIdsRef.current.has(id)) {
        hasBrandNew = true;
        break;
      }
    }
    prevLiveAlertIdsRef.current = currentIds;
    if (hasBrandNew) {
      setTestOverride(null);
    }
  }, [alerts]);

  // Compute active alert state (reuses existing screeningMath severities)
  const alertView = useMemo(() => {
    const hasScreeningError = screeningState?.status === 'error';
    const hasLoadedOnce = Boolean(screeningState?.lastCheckedAt);

    if (testOverride?.kind === 'no-data') {
      return {
        level: 'nodata',
        checkedLabel: 'Unavailable',
        seriousAlerts: [],
        normalAlerts: [],
        primaryAlert: null,
        isSimulatedOverride: true,
      };
    }

    if (!testOverride && (hasScreeningError || !hasLoadedOnce)) {
      return {
        level: 'nodata',
        checkedLabel: hasScreeningError ? 'Check failed' : 'Not loaded',
        seriousAlerts: [],
        normalAlerts: [],
        primaryAlert: null,
        isSimulatedOverride: false,
      };
    }

    let pool = [];
    if (testOverride?.kind === 'all-clear') {
      pool = [];
    } else if (
      testOverride?.kind === 'normal' ||
      testOverride?.kind === 'serious'
    ) {
      pool = [testOverride.alert];
    } else {
      pool = Array.isArray(alerts) ? alerts : [];
    }

    const seriousAlerts = pool.filter(isSeriousAlert);
    const normalAlerts = pool.filter((a) => !isSeriousAlert(a));

    const checkedLabel =
      testOverride?.kind === 'all-clear'
        ? formatLastChecked(testOverride.checkedAt)
        : formatLastChecked(
            testOverride?.alert?.checkedAt ?? screeningState?.lastCheckedAt,
          );

    if (seriousAlerts.length > 0) {
      return {
        level: 'serious',
        checkedLabel,
        seriousAlerts,
        normalAlerts,
        primaryAlert: seriousAlerts[0],
        isSimulatedOverride: Boolean(testOverride),
      };
    }

    if (normalAlerts.length > 0) {
      return {
        level: 'normal',
        checkedLabel,
        seriousAlerts,
        normalAlerts,
        primaryAlert: normalAlerts[0],
        isSimulatedOverride: Boolean(testOverride),
      };
    }

    return {
      level: 'clear',
      checkedLabel,
      seriousAlerts: [],
      normalAlerts: [],
      primaryAlert: null,
      isSimulatedOverride: Boolean(testOverride),
    };
  }, [alerts, screeningState, testOverride]);

  // FIFO queue of undismissed serious alerts
  const pendingSeriousQueue = useMemo(
    () => alertView.seriousAlerts.filter((a) => !dismissedIds.has(a.id)),
    [alertView.seriousAlerts, dismissedIds],
  );
  const activeSeriousModal = pendingSeriousQueue[0] ?? null;

  // Normal alert: expand immediately when entering or changing alert ID, shrink after 5s
  useEffect(() => {
    clearTimeout(normalCollapseTimerRef.current);

    if (alertView.level !== 'normal' || !alertView.primaryAlert) {
      lastNormalKeyRef.current = null;
      setNormalExpanded(false);
      return;
    }

    const key = alertView.primaryAlert.id;
    if (lastNormalKeyRef.current !== key) {
      lastNormalKeyRef.current = key;
      setNormalExpanded(true);
      normalCollapseTimerRef.current = setTimeout(() => {
        setNormalExpanded(false);
      }, NORMAL_EXPAND_MS);
    }

    return () => clearTimeout(normalCollapseTimerRef.current);
  }, [alertView.level, alertView.primaryAlert]);

  const resetJoystick = useCallback(() => {
    joyPointerId.current = null;
    setJoyKnob({ x: 0, y: 0 });
    gameRef.current?.setJoystick(0, 0);
  }, []);

  useEffect(() => {
    window.addEventListener('blur', resetJoystick);
    return () => window.removeEventListener('blur', resetJoystick);
  }, [resetJoystick]);

  // Freeze / unfreeze engine whenever a serious modal or 3-2-1 countdown is active
  useEffect(() => {
    const shouldFreeze = Boolean(activeSeriousModal) || countdown !== null;
    if (shouldFreeze) {
      resetJoystick();
      gameRef.current?.setBoost(false);
      gameRef.current?.setAlertFrozen(true);
    } else {
      gameRef.current?.setAlertFrozen(false);
    }
  }, [activeSeriousModal, countdown, resetJoystick]);

  // Play Web Audio warning tone once per newly surfaced serious alert (respects mute)
  useEffect(() => {
    if (!activeSeriousModal) {
      lastPlayedSeriousIdRef.current = null;
      return;
    }
    if (lastPlayedSeriousIdRef.current !== activeSeriousModal.id) {
      lastPlayedSeriousIdRef.current = activeSeriousModal.id;
      playSeriousWarningTone(muted);
    }
  }, [activeSeriousModal, muted]);

  // Drive the 3-2-1 resume countdown (exact 1s steps; keeps scene frozen until finished)
  const beginResumeCountdown = useCallback(
    (alsoUnpause = false) => {
      clearTimeout(countdownTimerRef.current);
      resetJoystick();
      gameRef.current?.clearAllInput();
      gameRef.current?.setAlertFrozen(true);
      setCountdown(3);

      const tick = (val) => {
        if (val > 1) {
          countdownTimerRef.current = setTimeout(() => {
            setCountdown(val - 1);
            tick(val - 1);
          }, 1000);
        } else {
          countdownTimerRef.current = setTimeout(() => {
            setCountdown(null);
            gameRef.current?.clearAllInput();
            gameRef.current?.setAlertFrozen(false);
            if (alsoUnpause) {
              gameRef.current?.togglePause();
            }
          }, 1000);
        }
      };
      tick(3);
    },
    [resetJoystick],
  );

  const handleDismissSeriousAndResume = () => {
    if (!activeSeriousModal) return;
    const idToDismiss = activeSeriousModal.id;
    const moreQueued = pendingSeriousQueue.length > 1;
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(idToDismiss);
      return next;
    });

    if (moreQueued) return;
    if (hud.mode === 'playing') {
      beginResumeCountdown(false);
    }
  };

  const handleViewOnDashboard = () => {
    if (!activeSeriousModal) return;
    const nextDismissed = new Set(dismissedIds);
    nextDismissed.add(activeSeriousModal.id);
    const snapshot = {
      scene: gameRef.current?.exportSnapshot() ?? null,
      dismissedIds: Array.from(nextDismissed),
      testOverride,
      muted,
      fromSeriousAlert: true,
    };
    resetJoystick();
    onViewOnDashboard?.(activeSeriousModal, snapshot);
  };

  const handleResumeFromPause = () => {
    if (resumeNeedsCountdown) {
      setResumeNeedsCountdown(false);
      beginResumeCountdown(true);
    } else {
      gameRef.current?.togglePause();
    }
  };

  // Test override triggers (all clearly marked SIMULATED)
  const triggerTestAllClear = () => {
    clearTimeout(countdownTimerRef.current);
    setCountdown(null);
    setTestOverride({
      kind: 'all-clear',
      checkedAt: new Date().toISOString(),
    });
  };

  const triggerTestNormal = () => {
    clearTimeout(countdownTimerRef.current);
    setCountdown(null);
    const seq = testSeqRef.current++;
    const uid = `${Date.now()}-${seq}`;
    const checkedAt = new Date().toISOString();
    setTestOverride({
      kind: 'normal',
      alert: {
        id: `sim-test-normal-${uid}`,
        primaryId: '25544',
        primaryName: 'ISS (ZARYA)',
        secondaryId: `SIM-NORM-${seq}`,
        secondaryName: `SIM-DEB-N${seq}`,
        secondaryIsSimulated: true,
        isSimulated: true,
        missDistanceKm: 11.4,
        tcaMs: Date.now() + 9 * 60 * 1000,
        checkedAt,
        severity: { key: 'medium', label: 'Medium', color: '#e89b4c', rank: 1 },
        explanation:
          'SIMULATED close pass at 11.40 km in 9m 00s — screening alert, not a confirmed collision.',
      },
    });
  };

  const triggerTestSerious = () => {
    clearTimeout(countdownTimerRef.current);
    setCountdown(null);
    const seq = testSeqRef.current++;
    const uid = `${Date.now()}-${seq}`;
    const checkedAt = new Date().toISOString();
    setTestOverride({
      kind: 'serious',
      alert: {
        id: `sim-test-serious-${uid}`,
        primaryId: '25544',
        primaryName: 'ISS (ZARYA)',
        secondaryId: `SIM-SER-${seq}`,
        secondaryName: `SIM-DEB-S${seq}`,
        secondaryIsSimulated: true,
        isSimulated: true,
        missDistanceKm: 1.8,
        tcaMs: Date.now() + 4 * 60 * 1000,
        checkedAt,
        severity: { key: 'high', label: 'High', color: '#f26b5e', rank: 0 },
        explanation:
          'SIMULATED very close pass at 1.80 km — screening alert, not a confirmed collision.',
      },
    });
  };

  const triggerTestNoData = () => {
    clearTimeout(countdownTimerRef.current);
    setCountdown(null);
    setTestOverride({ kind: 'no-data' });
  };

  const updateJoystickFromEvent = (e) => {
    if (activeSeriousModal || countdown !== null) return;
    const base = joyBaseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > JOY_MAX_RADIUS) {
      dx = (dx / dist) * JOY_MAX_RADIUS;
      dy = (dy / dist) * JOY_MAX_RADIUS;
    }
    setJoyKnob({ x: dx, y: dy });
    gameRef.current?.setJoystick(dx / JOY_MAX_RADIUS, -dy / JOY_MAX_RADIUS);
  };

  const handleJoyDown = (e) => {
    if (activeSeriousModal || countdown !== null) return;
    e.preventDefault();
    joyPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateJoystickFromEvent(e);
  };

  const handleJoyMove = (e) => {
    if (joyPointerId.current !== e.pointerId) return;
    updateJoystickFromEvent(e);
  };

  const handleJoyUp = (e) => {
    if (joyPointerId.current !== e.pointerId) return;
    resetJoystick();
  };

  const handleStart = () => {
    if (activeSeriousModal || countdown !== null) return;
    clearTimeout(countdownTimerRef.current);
    setCountdown(null);
    setResumeNeedsCountdown(false);
    resetJoystick();
    setResult(null);
    setToast(null);
    gameRef.current?.startRound();
  };

  const energyTone =
    hud.energy <= 25 ? 'is-low' : hud.energy <= 55 ? 'is-mid' : 'is-high';

  const controlsFrozen = Boolean(activeSeriousModal) || countdown !== null;
  const primaryAlert = alertView.primaryAlert;
  const primaryIsSim = Boolean(
    primaryAlert?.isSimulated || primaryAlert?.secondaryIsSimulated,
  );
  const seriousIsSim = Boolean(
    activeSeriousModal?.isSimulated || activeSeriousModal?.secondaryIsSimulated,
  );

  return (
    <section
      className="whale-stage view-fade"
      aria-label="Orbital Whale fictional game"
    >
      <div ref={hostRef} className="earth-canvas-host" />

      {/* Steady translucent red tint over the game canvas only while serious modal is open */}
      {activeSeriousModal && (
        <div className="whale-red-tint" aria-hidden="true" />
      )}

      <div className="whale-hud-top">
        <div className="whale-title-block">
          <div className="whale-heading-row">
            <h2 className="viewport-title">Orbital Whale</h2>
            <span className="fictional-badge">
              <Gamepad2 size={12} strokeWidth={2} aria-hidden="true" />
              FICTIONAL GAME
            </span>
          </div>
          <p className="viewport-subtitle">
            Camera: {hud.cameraLabel} · Press H for controls
          </p>
        </div>

        <div className="whale-stats" aria-live="polite">
            <div className="whale-stat">
              <span className="whale-stat-label">Lives</span>
              <div
                className="whale-lives"
                aria-label={`${hud.lives} of ${hud.maxLives} lives remaining`}
              >
                {Array.from({ length: hud.maxLives }).map((_, i) => (
                  <Heart
                    key={i}
                    size={15}
                    strokeWidth={2}
                    className={
                      i < hud.lives ? 'life-heart is-full' : 'life-heart is-empty'
                    }
                    fill={i < hud.lives ? '#f26b5e' : 'none'}
                  />
                ))}
              </div>
            </div>
            <div className="whale-stat">
              <span className="whale-stat-label">Score</span>
              <div className="whale-score-row">
                <strong className="whale-stat-value">{hud.score}</strong>
                {hud.combo > 1 && (
                  <span
                    className="combo-pill"
                    aria-label={`Combo multiplier ${hud.combo}x`}
                  >
                    ×{hud.combo}
                  </span>
                )}
              </div>
            </div>
            <div className="whale-stat">
              <span className="whale-stat-label">Time</span>
              <strong className="whale-stat-value">{hud.timeLeft}s</strong>
            </div>
            <div className="whale-stat">
              <span className="whale-stat-label">Speed</span>
              <strong className="whale-stat-value">{hud.speedPct}%</strong>
            </div>
            <div className="whale-stat is-energy">
              <span className="whale-stat-label">Energy {hud.energy}%</span>
              <div
                className="energy-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={hud.energy}
                aria-label="Whale energy"
              >
                <div
                  className={`energy-fill ${energyTone}`}
                  style={{ width: `${hud.energy}%` }}
                />
              </div>
            </div>

            <div className="whale-hud-actions">
              <button
                type="button"
                className="whale-icon-btn"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute warning sound' : 'Mute warning sound'}
                title={muted ? 'Unmute alerts' : 'Mute alerts'}
              >
                {muted ? (
                  <VolumeX size={14} strokeWidth={2} />
                ) : (
                  <Volume2 size={14} strokeWidth={2} />
                )}
              </button>
              <button
                type="button"
                className="whale-icon-btn"
                onClick={() => gameRef.current?.cycleCamera()}
                aria-label="Switch camera view (C)"
                title="Switch camera view (C)"
                disabled={controlsFrozen}
              >
                <Camera size={14} strokeWidth={2} />
              </button>
              <button
                type="button"
                className="whale-icon-btn"
                onClick={() => gameRef.current?.toggleHelp()}
                aria-label="Show controls (H)"
                title="Show controls (H)"
                disabled={controlsFrozen}
              >
                <HelpCircle size={14} strokeWidth={2} />
              </button>
              {(hud.mode === 'playing' || hud.mode === 'paused') && (
                <>
                  <button
                    type="button"
                    className="whale-icon-btn"
                    onClick={
                      hud.mode === 'paused'
                        ? handleResumeFromPause
                        : () => gameRef.current?.togglePause()
                    }
                    aria-label={
                      hud.mode === 'paused' ? 'Resume game (P)' : 'Pause game (P)'
                    }
                    title={hud.mode === 'paused' ? 'Resume (P)' : 'Pause (P)'}
                    disabled={controlsFrozen}
                  >
                    {hud.mode === 'paused' ? (
                      <Play size={14} strokeWidth={2} />
                    ) : (
                      <Pause size={14} strokeWidth={2} />
                    )}
                  </button>
                  <button
                    type="button"
                    className="whale-icon-btn"
                    onClick={handleStart}
                    aria-label="Restart game (R)"
                    title="Restart (R)"
                    disabled={controlsFrozen}
                  >
                    <RotateCcw size={14} strokeWidth={2} />
                  </button>
                </>
              )}
            </div>
          </div>

        {/* Always-visible Top-Right Screening Alert Box */}
        <aside
          className={`whale-alert-box is-${alertView.level} ${
            alertView.level === 'normal' && normalExpanded ? 'is-expanded' : ''
          }`}
          aria-live="polite"
          aria-label="Screening alert status"
          onClick={() => {
            if (alertView.level === 'normal') {
              clearTimeout(normalCollapseTimerRef.current);
              setNormalExpanded((v) => !v);
            }
          }}
        >
          {alertView.level === 'clear' && (
            <>
              <div className="whale-alert-head">
                <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
                <span className="whale-alert-title">All clear</span>
                {alertView.isSimulatedOverride && (
                  <span className="sim-pill">SIMULATED</span>
                )}
              </div>
              <div className="whale-alert-sub">No threats detected</div>
              <div className="whale-alert-time">
                Checked {alertView.checkedLabel}
              </div>
            </>
          )}

          {alertView.level === 'nodata' && (
            <>
              <div className="whale-alert-head">
                <WifiOff size={14} strokeWidth={2} aria-hidden="true" />
                <span className="whale-alert-title">No data</span>
                {alertView.isSimulatedOverride && (
                  <span className="sim-pill">SIMULATED</span>
                )}
              </div>
              <div className="whale-alert-sub">Alert data unavailable</div>
            </>
          )}

          {alertView.level === 'normal' && primaryAlert && (
            <>
              <div className="whale-alert-head">
                <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
                <span className="whale-alert-title">
                  {normalExpanded ? 'Screening alert' : 'Normal alert'}
                </span>
                {primaryIsSim && <span className="sim-pill">SIMULATED</span>}
              </div>
              {normalExpanded ? (
                <div className="whale-alert-body">
                  <div className="whale-alert-obj">
                    {getAlertObjectName(primaryAlert)}
                  </div>
                  <div className="whale-alert-metrics">
                    <span>
                      {formatTimeToApproach(primaryAlert.tcaMs, nowMs)}
                    </span>
                    <span>
                      {Number(primaryAlert.missDistanceKm).toFixed(2)} km miss
                    </span>
                  </div>
                </div>
              ) : (
                <div className="whale-alert-sub">
                  {Number(primaryAlert.missDistanceKm).toFixed(1)} km ·{' '}
                  {formatTimeToApproach(primaryAlert.tcaMs, nowMs)}
                </div>
              )}
            </>
          )}

          {alertView.level === 'serious' && primaryAlert && (
            <>
              <div className="whale-alert-head">
                <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
                <span className="whale-alert-title">Serious alert</span>
                {primaryIsSim && <span className="sim-pill">SIMULATED</span>}
                {alertView.seriousAlerts.length > 1 && (
                  <span className="whale-alert-count">
                    {alertView.seriousAlerts.length}
                  </span>
                )}
              </div>
              <div className="whale-alert-obj">
                {getAlertObjectName(primaryAlert)}
              </div>
              <div className="whale-alert-metrics">
                <span>{formatTimeToApproach(primaryAlert.tcaMs, nowMs)}</span>
                <span>
                  {Number(primaryAlert.missDistanceKm).toFixed(2)} km miss
                </span>
              </div>
            </>
          )}
        </aside>
      </div>

      {toast && hud.mode === 'playing' && !controlsFrozen && (
        <div
          className={`whale-toast ${toast.startsWith('−') ? 'is-hit' : 'is-gain'}`}
          role="status"
        >
          {toast}
        </div>
      )}

      {hud.mode === 'ready' &&
        !hud.helpOpen &&
        !webglError &&
        !activeSeriousModal && (
          <div className="whale-overlay">
            <div className="whale-card">
              <span className="fictional-badge">
                <Gamepad2 size={12} strokeWidth={2} aria-hidden="true" />
                FICTIONAL GAME
              </span>
              <h3 className="whale-card-title">Orbital Whale</h3>
              <p className="whale-card-copy">
                The whale moves only when you steer. Clear small amber debris
                (+10), 3-bite large rocks (+45), and fast gold streaks (+30) to
                build combos and refill energy. Avoid working cyan satellites —
                each hit costs 1 of your 3 lives unless Shield (Q) is active.
              </p>
              <div className="whale-debris-legend" aria-label="Debris types">
                <span>
                  <i className="d-dot is-small" /> Small (1 bite, +10)
                </span>
                <span>
                  <i className="d-dot is-large" /> Large (3 bites, +45)
                </span>
                <span>
                  <i className="d-dot is-fast" /> Fast (+30 bonus)
                </span>
              </div>
              <p className="whale-controls-hint">
                WASD/Arrows move · Shift boost · Space swallow · E magnet · Q
                shield · H controls
              </p>
              <button
                type="button"
                className="primary-btn"
                onClick={handleStart}
              >
                <Play size={15} strokeWidth={2} />
                Start game
              </button>
            </div>
          </div>
        )}

      {hud.helpOpen && !activeSeriousModal && (
        <div className="whale-overlay">
          <div
            className="whale-card is-wide"
            role="dialog"
            aria-label="Controls help"
          >
            <div className="whale-dialog-header">
              <div>
                <span className="fictional-badge">CONTROLS</span>
                <h3 className="whale-card-title" style={{ marginTop: 8 }}>
                  Flight & Ability Keys
                </h3>
              </div>
              <button
                type="button"
                className="whale-icon-btn"
                onClick={() => gameRef.current?.toggleHelp()}
                aria-label="Close controls"
              >
                <X size={15} />
              </button>
            </div>
            <dl className="whale-keymap">
              {CONTROLS_LIST.map(([key, desc]) => (
                <div key={key} className="whale-keymap-row">
                  <dt>
                    <kbd>{key}</kbd>
                  </dt>
                  <dd>{desc}</dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              className="primary-btn"
              onClick={() => gameRef.current?.toggleHelp()}
            >
              Close controls
            </button>
          </div>
        </div>
      )}

      {hud.mode === 'paused' &&
        !hud.helpOpen &&
        !activeSeriousModal &&
        countdown === null && (
          <div className="whale-overlay">
            <div
              className="whale-card"
              role="dialog"
              aria-label="Game paused"
            >
              <span className="fictional-badge">PAUSED</span>
              <h3 className="whale-card-title">Mission Paused</h3>
              <p className="whale-card-copy">
                Timer, movement, and ability cooldowns are frozen.
                {resumeNeedsCountdown
                  ? ' Resume starts a 3-2-1 countdown from this exact state.'
                  : ' Press P or Esc to resume.'}
              </p>
              <div className="whale-dialog-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={handleResumeFromPause}
                >
                  <Play size={15} strokeWidth={2} />
                  Resume
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={handleStart}
                >
                  <RotateCcw size={14} strokeWidth={2} />
                  Restart (R)
                </button>
              </div>
            </div>
          </div>
        )}

      {hud.mode === 'gameover' &&
        result &&
        !hud.helpOpen &&
        !activeSeriousModal && (
          <div className="whale-overlay">
            <div
              className="whale-card"
              role="dialog"
              aria-label="Game result"
            >
              <span className="fictional-badge">
                <Gamepad2 size={12} strokeWidth={2} aria-hidden="true" />
                FICTIONAL GAME
              </span>
              <h3 className="whale-card-title">{result.reason}</h3>
              <dl className="whale-result-grid">
                <div>
                  <dt>Final score</dt>
                  <dd>{result.score}</dd>
                </div>
                <div>
                  <dt>Time survived</dt>
                  <dd>{result.timeSurvived}s</dd>
                </div>
                <div>
                  <dt>Small / Large / Fast</dt>
                  <dd>
                    {result.smallCleared} / {result.largeCleared} /{' '}
                    {result.fastCleared}
                  </dd>
                </div>
                <div>
                  <dt>Satellites hit</dt>
                  <dd>{result.satellitesHit}</dd>
                </div>
              </dl>
              <button
                type="button"
                className="primary-btn"
                onClick={handleStart}
              >
                <RotateCcw size={15} strokeWidth={2} />
                Play again (R)
              </button>
            </div>
          </div>
        )}

      {/* Centre Serious Screening Alert Pop-up (ONLY closed by View on Dashboard or Resume Game) */}
      {activeSeriousModal && (
        <div
          className="whale-serious-overlay"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="whale-serious-title"
        >
          <div className="whale-serious-modal">
            <div className="whale-serious-head">
              <div className="whale-serious-badge">
                <AlertTriangle size={15} strokeWidth={2.2} aria-hidden="true" />
                <span>Serious screening alert</span>
              </div>
              {seriousIsSim && <span className="sim-pill">SIMULATED</span>}
              {pendingSeriousQueue.length > 1 && (
                <span className="whale-alert-count">
                  1 of {pendingSeriousQueue.length}
                </span>
              )}
            </div>

            <h3 id="whale-serious-title" className="whale-serious-title">
              {getAlertObjectName(activeSeriousModal)}
            </h3>

            <dl className="whale-serious-metrics">
              <div>
                <dt>Closest approach</dt>
                <dd>{formatTimeToApproach(activeSeriousModal.tcaMs, nowMs)}</dd>
              </div>
              <div>
                <dt>Miss distance</dt>
                <dd>
                  {Number(activeSeriousModal.missDistanceKm).toFixed(2)} km
                </dd>
              </div>
            </dl>

            <p className="whale-serious-copy">
              {activeSeriousModal.explanation ||
                'Close orbital pass detected — this is a screening alert, not a confirmed collision. Game movement, timer, debris, and sounds are frozen until you respond.'}
            </p>

            <div className="whale-serious-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={handleViewOnDashboard}
              >
                <LayoutDashboard size={14} strokeWidth={2} />
                View on Dashboard
              </button>
              <button
                type="button"
                className="primary-btn is-danger"
                onClick={handleDismissSeriousAndResume}
              >
                <Play size={14} strokeWidth={2} />
                Resume Game
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3-2-1 Resume Countdown */}
      {countdown !== null && (
        <div
          className="whale-countdown-overlay"
          role="status"
          aria-live="assertive"
        >
          <div className="whale-countdown-num">{countdown}</div>
          <div className="whale-countdown-label">Resuming mission</div>
        </div>
      )}

      {/* Bottom Controls & Compact Simulated Alert Test Strip */}
      <div className="whale-controls-bar" aria-label="Touch steering controls">
        <div
          ref={joyBaseRef}
          className={`whale-joystick ${controlsFrozen ? 'is-disabled' : ''}`}
          role="application"
          aria-label="Touch joystick"
          onPointerDown={handleJoyDown}
          onPointerMove={handleJoyMove}
          onPointerUp={handleJoyUp}
          onPointerCancel={handleJoyUp}
        >
          <div className="whale-joystick-crosshair" aria-hidden="true" />
          <div
            className="whale-joystick-knob"
            style={{
              transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)`,
            }}
          />
        </div>

        <div
          className="whale-alert-testbar"
          role="group"
          aria-label="Simulated alert test buttons"
        >
          <span className="whale-testbar-tag">SIMULATED</span>
          <button
            type="button"
            className={`whale-test-btn ${
              testOverride?.kind === 'all-clear' ? 'is-active-clear' : ''
            }`}
            onClick={triggerTestAllClear}
          >
            All clear
          </button>
          <button
            type="button"
            className={`whale-test-btn ${
              testOverride?.kind === 'normal' ? 'is-active-normal' : ''
            }`}
            onClick={triggerTestNormal}
          >
            Test normal
          </button>
          <button
            type="button"
            className={`whale-test-btn ${
              testOverride?.kind === 'serious' ? 'is-active-serious' : ''
            }`}
            onClick={triggerTestSerious}
          >
            Test serious
          </button>
          <button
            type="button"
            className={`whale-test-btn ${
              testOverride?.kind === 'no-data' ? 'is-active-nodata' : ''
            }`}
            onClick={triggerTestNoData}
          >
            No data
          </button>
        </div>

        <div
          className="whale-ability-cluster"
          role="group"
          aria-label="Whale abilities"
        >
          <button
            type="button"
            className={`touch-btn is-ability ${hud.magnetActive ? 'is-active' : ''}`}
            aria-label="Magnet pulse (E)"
            disabled={hud.mode !== 'playing' || hud.magnetCd > 0 || controlsFrozen}
            onClick={() => gameRef.current?.triggerMagnet()}
          >
            <Magnet size={15} />
            <span>{hud.magnetCd > 0 ? `${hud.magnetCd}s` : 'Magnet'}</span>
            <kbd className="btn-key">E</kbd>
          </button>

          <button
            type="button"
            className={`touch-btn is-ability ${hud.shieldActive ? 'is-shield-on' : ''}`}
            aria-label="Shield (Q)"
            disabled={
              hud.mode !== 'playing' ||
              (hud.shieldCd > 0 && !hud.shieldActive) ||
              controlsFrozen
            }
            onClick={() => gameRef.current?.triggerShield()}
          >
            <Shield size={15} />
            <span>
              {hud.shieldActive
                ? 'Active'
                : hud.shieldCd > 0
                  ? `${hud.shieldCd}s`
                  : 'Shield'}
            </span>
            <kbd className="btn-key">Q</kbd>
          </button>

          <button
            type="button"
            className={`touch-btn is-ability is-swallow ${hud.swallowActive ? 'is-active' : ''}`}
            aria-label="Swallow debris (Space)"
            disabled={hud.mode !== 'playing' || controlsFrozen}
            onClick={() => gameRef.current?.triggerSwallow()}
          >
            <Sparkles size={15} />
            <span>Swallow</span>
            <kbd className="btn-key">SPC</kbd>
          </button>

          <button
            type="button"
            className="touch-btn is-boost"
            aria-label="Boost (Shift)"
            disabled={controlsFrozen}
            onPointerDown={(e) => {
              if (controlsFrozen) return;
              e.preventDefault();
              gameRef.current?.setBoost(true);
            }}
            onPointerUp={() => gameRef.current?.setBoost(false)}
            onPointerLeave={() => gameRef.current?.setBoost(false)}
            onPointerCancel={() => gameRef.current?.setBoost(false)}
          >
            <Zap size={15} />
            <span>Boost</span>
            <kbd className="btn-key">SHF</kbd>
          </button>
        </div>
      </div>

      {webglError && (
        <div className="webgl-fallback" role="alert">
          <h2>3D game unavailable</h2>
          <p>{webglError}</p>
        </div>
      )}
    </section>
  );
}
