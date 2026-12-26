import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { formatUtcIso, formatIstTime } from './timeFormat.js';

export { formatUtcIso, formatIstTime };

const ClockContext = createContext(null);

export const CLOCK_SPEEDS = [1, 10, 30, 60, 180, 500];

export function ClockProvider({ children }) {
  const [anchorWallMs] = useState(() => Date.now());
  const [timeMs, setTimeMs] = useState(() => Date.now());
  const [isPlaying, setIsPlaying] = useState(true);
  const [direction, setDirection] = useState(1); // 1 = forward, -1 = reverse
  const [speed, setSpeedState] = useState(1);
  const [isLive, setIsLive] = useState(true);
  const [showIst, setShowIst] = useState(true);
  const [sourceMode, setSourceMode] = useState('live'); // live | prediction | replay | simulated | offline
  const [scrubBaseMs, setScrubBaseMs] = useState(() => Date.now());
  const [tcaTargetMs, setTcaTargetMs] = useState(null);

  const lastTickRef = useRef(Date.now());
  const stateRef = useRef({ isPlaying, direction, speed, isLive });
  stateRef.current = { isPlaying, direction, speed, isLive };

  useEffect(() => {
    lastTickRef.current = performance.now();
    const id = setInterval(() => {
      const nowPerf = performance.now();
      const dtSec = Math.min((nowPerf - lastTickRef.current) / 1000, 1.0);
      lastTickRef.current = nowPerf;
      const st = stateRef.current;
      if (!st.isPlaying) return;

      if (st.isLive && st.direction === 1 && st.speed === 1) {
        setTimeMs(Date.now());
        return;
      }

      setTimeMs((prev) => prev + dtSec * 1000 * st.speed * st.direction);
    }, 200);
    return () => clearInterval(id);
  }, []);

  const play = useCallback(() => {
    lastTickRef.current = performance.now();
    setIsPlaying(true);
  }, []);

  const pause = useCallback(() => {
    setIsPlaying(false);
    setIsLive(false);
  }, []);

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (!next) {
        setIsLive(false);
      } else {
        lastTickRef.current = performance.now();
      }
      return next;
    });
  }, []);

  const stepSec = useCallback((deltaSec) => {
    setIsPlaying(false);
    setIsLive(false);
    setTimeMs((prev) => {
      const next = prev + deltaSec * 1000;
      setSourceMode((m) => (m === 'simulated' || m === 'offline' ? m : next > Date.now() + 5000 ? 'prediction' : 'replay'));
      return next;
    });
  }, []);

  const reverse = useCallback(() => {
    setIsLive(false);
    setDirection((d) => (d === 1 ? -1 : 1));
    setSourceMode((m) => (m === 'simulated' || m === 'offline' ? m : 'replay'));
  }, []);

  const setSpeed = useCallback((nextSpeed) => {
    const val = Math.max(0.1, Number(nextSpeed) || 1);
    setSpeedState(val);
    if (val !== 1) {
      setIsLive(false);
      setSourceMode((m) => (m === 'simulated' || m === 'offline' ? m : 'prediction'));
    }
  }, []);

  const scrubTo = useCallback((targetMs, explicitMode = null) => {
    if (!Number.isFinite(targetMs)) return;
    setIsLive(false);
    setTimeMs(targetMs);
    if (explicitMode) {
      setSourceMode(explicitMode);
    } else {
      setSourceMode((m) =>
        m === 'simulated' || m === 'offline'
          ? m
          : targetMs > Date.now() + 5000
            ? 'prediction'
            : 'replay',
      );
    }
  }, []);

  const jumpTo = useCallback((targetMs, explicitMode = 'replay', pauseAtTarget = true) => {
    if (!Number.isFinite(targetMs)) return;
    setIsLive(false);
    setTimeMs(targetMs);
    setScrubBaseMs(targetMs);
    if (pauseAtTarget) setIsPlaying(false);
    setSourceMode(explicitMode);
  }, []);

  const returnToNow = useCallback(() => {
    const now = Date.now();
    setTimeMs(now);
    setScrubBaseMs(now);
    setDirection(1);
    setSpeedState(1);
    setIsLive(true);
    setIsPlaying(true);
    setSourceMode('live');
  }, []);

  const value = useMemo(
    () => ({
      anchorWallMs,
      timeMs,
      isPlaying,
      direction,
      speed,
      isLive,
      showIst,
      sourceMode,
      scrubBaseMs,
      tcaTargetMs,
      setTcaTargetMs,
      setSourceMode,
      setShowIst,
      play,
      pause,
      togglePlay,
      stepSec,
      reverse,
      setSpeed,
      scrubTo,
      jumpTo,
      returnToNow,
    }),
    [
      anchorWallMs,
      timeMs,
      isPlaying,
      direction,
      speed,
      isLive,
      showIst,
      sourceMode,
      scrubBaseMs,
      tcaTargetMs,
      play,
      pause,
      togglePlay,
      stepSec,
      reverse,
      setSpeed,
      scrubTo,
      jumpTo,
      returnToNow,
    ],
  );

  return <ClockContext.Provider value={value}>{children}</ClockContext.Provider>;
}

export function useOrbitClock() {
  const ctx = useContext(ClockContext);
  if (!ctx) {
    throw new Error('useOrbitClock must be used inside <ClockProvider>');
  }
  return ctx;
}
