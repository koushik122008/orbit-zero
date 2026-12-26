import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  Rewind,
  FastForward,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  Target,
  Clock,
} from 'lucide-react';
import {
  CLOCK_SPEEDS,
  formatUtcIso,
  formatIstTime,
  useOrbitClock,
} from '../services/clockContext.jsx';

const MODE_LABELS = {
  live: { label: 'LIVE', cls: 'is-live' },
  prediction: { label: 'PRED', cls: 'is-pred' },
  replay: { label: 'REPLAY', cls: 'is-replay' },
  simulated: { label: 'SIM', cls: 'is-sim' },
  offline: { label: 'OFFLINE', cls: 'is-offline' },
};

const WINDOW_BEFORE_S = 2 * 3600;
const WINDOW_AFTER_S = 24 * 3600;

export default function ClockBar({ onJumpToTca, activeTcaLabel }) {
  const {
    timeMs,
    isPlaying,
    direction,
    speed,
    isLive,
    showIst,
    sourceMode,
    scrubBaseMs,
    tcaTargetMs,
    togglePlay,
    stepSec,
    reverse,
    setSpeed,
    scrubTo,
    jumpTo,
    returnToNow,
    setShowIst,
  } = useOrbitClock();

  // Folded by default so Earth & panels always stay completely unobstructed!
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && expanded) setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const offsetSec = Math.round((timeMs - scrubBaseMs) / 1000);
  const clampedOffset = Math.max(-WINDOW_BEFORE_S, Math.min(WINDOW_AFTER_S, offsetSec));
  const modeInfo = MODE_LABELS[sourceMode] ?? MODE_LABELS.live;

  const formatOffset = (sec) => {
    if (Math.abs(sec) <= 2 && isLive) return 'NOW';
    const sign = sec >= 0 ? '+' : '−';
    const abs = Math.abs(sec);
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    if (h > 0) return `${sign}${h}h ${String(m).padStart(2, '0')}m`;
    return `${sign}${m}m ${String(abs % 60).padStart(2, '0')}s`;
  };

  const compactIst = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timeMs));

  const compactTime = showIst
    ? `${compactIst} IST`
    : `${formatUtcIso(timeMs).slice(11, 19)} UTC`;

  return (
    <div className="clock-dock" aria-label="Shared mission IST/UTC timeline">
      {/* Smooth expandable popover drawer */}
      <div
        className={`clock-drawer ${expanded ? 'is-open' : ''}`}
        aria-hidden={!expanded}
      >
        <div className="clock-drawer-top">
          <div className="clock-readouts">
            <span className={`clock-mode-pill ${modeInfo.cls}`}>{modeInfo.label}</span>
            <span className="clock-utc" data-testid="shared-ist-clock">
              <Clock size={12} aria-hidden="true" />
              {showIst ? formatIstTime(timeMs) : formatUtcIso(timeMs)}
            </span>
            {showIst && (
              <span className="clock-ist" data-testid="shared-utc-clock">
                {formatUtcIso(timeMs)}
              </span>
            )}
          </div>
          <div className="clock-drawer-meta">
            <button
              type="button"
              className={`clock-tz-btn ${showIst ? 'is-active' : ''}`}
              onClick={() => setShowIst((v) => !v)}
              title="Switch primary clock between IST (Asia/Kolkata) and UTC"
              aria-pressed={showIst}
            >
              {showIst ? 'IST' : 'UTC'}
            </button>
            <button
              type="button"
              className="clock-icon-btn"
              onClick={() => setExpanded(false)}
              aria-label="Collapse timeline"
              title="Collapse timeline"
            >
              <ChevronDown size={14} />
            </button>
          </div>
        </div>

        <div className="clock-bar-transport" role="group" aria-label="Timeline controls">
          <button
            type="button"
            className={`clock-icon-btn ${direction < 0 ? 'is-active' : ''}`}
            onClick={reverse}
            title={direction < 0 ? 'Playing in reverse (click for forward)' : 'Reverse playback'}
            aria-label="Reverse playback direction"
            aria-pressed={direction < 0}
          >
            <Rewind size={13} />
          </button>
          <button
            type="button"
            className="clock-icon-btn"
            onClick={() => stepSec(-60)}
            title="Step back 60 seconds"
            aria-label="Step back 60 seconds"
          >
            -60s
          </button>
          <button
            type="button"
            className="clock-icon-btn"
            onClick={() => stepSec(-1)}
            title="Step back 1 second"
            aria-label="Step back 1 second"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="clock-play-btn"
            onClick={togglePlay}
            title={isPlaying ? 'Pause shared clock' : 'Play shared clock'}
            aria-label={isPlaying ? 'Pause timeline' : 'Play timeline'}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
          </button>
          <button
            type="button"
            className="clock-icon-btn"
            onClick={() => stepSec(1)}
            title="Step forward 1 second"
            aria-label="Step forward 1 second"
          >
            <ChevronRight size={14} />
          </button>
          <button
            type="button"
            className="clock-icon-btn"
            onClick={() => stepSec(60)}
            title="Step forward 60 seconds"
            aria-label="Step forward 60 seconds"
          >
            +60s
          </button>

          <div className="clock-speed-group" role="group" aria-label="Playback speed">
            <FastForward size={11} className="clock-speed-icon" aria-hidden="true" />
            {CLOCK_SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                className={`clock-speed-chip ${speed === s ? 'is-active' : ''}`}
                onClick={() => setSpeed(s)}
              >
                {s}×
              </button>
            ))}
          </div>
        </div>

        <div className="clock-bar-scrub is-full">
          <span className="clock-offset-label">{formatOffset(offsetSec)}</span>
          <input
            type="range"
            className="clock-slider"
            min={-WINDOW_BEFORE_S}
            max={WINDOW_AFTER_S}
            step={1}
            value={clampedOffset}
            onChange={(e) => scrubTo(scrubBaseMs + Number(e.target.value) * 1000)}
            aria-label="Scrub UTC timeline"
          />
          {(tcaTargetMs || onJumpToTca) && (
            <button
              type="button"
              className="clock-action-btn is-tca"
              onClick={() => {
                if (onJumpToTca) onJumpToTca();
                else if (tcaTargetMs) jumpTo(tcaTargetMs, 'replay', true);
              }}
              title={activeTcaLabel || 'Jump to closest approach (TCA)'}
            >
              <Target size={12} />
              TCA
            </button>
          )}
          <button
            type="button"
            className={`clock-action-btn ${isLive ? 'is-live-now' : ''}`}
            onClick={returnToNow}
            title="Return shared clock to live UTC time"
          >
            <RotateCcw size={11} />
            Now
          </button>
        </div>
      </div>

      {/* Compact folded pill — default state (IST by default) */}
      <button
        type="button"
        className={`clock-pill-toggle ${expanded ? 'is-open' : ''}`}
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        title={expanded ? 'Fold timeline controls' : 'Expand shared IST/UTC timeline controls'}
      >
        <span className={`clock-dot ${modeInfo.cls}`} aria-hidden="true" />
        <span className="clock-pill-mode">{modeInfo.label}</span>
        <span className="clock-pill-time">{compactTime}</span>
        {speed !== 1 && <span className="clock-pill-speed">{speed}×</span>}
        {!isPlaying && <span className="clock-pill-paused">PAUSED</span>}
        {expanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
      </button>
    </div>
  );
}
