import * as satellite from 'satellite.js';
import {
  MU_EARTH_KM3_S2,
  EARTH_RADIUS_KM,
  KM_TO_WORLD,
  evaluateLaunchState,
} from './launchSimulation.js';

export const SCREENING_WINDOW_S = 24 * 3600;
export const COARSE_STEP_S = 60;
export const FINE_HALF_WINDOW_S = 90;
export const FINE_STEP_S = 1;
export const COARSE_THRESHOLD_KM = 120;
export const ALERT_THRESHOLD_KM = 50;
export const RADIAL_PAD_KM = 160;
export const NUMERICAL_TOLERANCE_S = 0.005;
export const NUMERICAL_TOLERANCE_KM = 0.005;

export const DEFAULT_THRESHOLDS = {
  highMaxKm: 5,
  mediumMaxKm: 15,
  lowMaxKm: 50,
};

/**
 * Normalizes and clamps user-configurable screening threshold bands.
 * Defaults: high < 5 km, medium 5 to < 15 km, low 15 through 50 km, none > 50 km.
 */
export function normalizeThresholds(input) {
  const high = Math.max(0.1, Number(input?.highMaxKm ?? DEFAULT_THRESHOLDS.highMaxKm));
  const medium = Math.max(high + 0.1, Number(input?.mediumMaxKm ?? DEFAULT_THRESHOLDS.mediumMaxKm));
  const low = Math.max(medium + 0.1, Number(input?.lowMaxKm ?? DEFAULT_THRESHOLDS.lowMaxKm));
  return { highMaxKm: high, mediumMaxKm: medium, lowMaxKm: low };
}

/**
 * Classifies separation distance into screening bands (returns null if above lowMaxKm).
 */
export function getSeverity(missDistanceKm, thresholds = DEFAULT_THRESHOLDS) {
  const t = normalizeThresholds(thresholds);
  if (!Number.isFinite(missDistanceKm) || missDistanceKm > t.lowMaxKm) {
    return { key: 'none', label: 'No alert', color: '#8ba3bf', rank: 99 };
  }
  if (missDistanceKm < t.highMaxKm) {
    return { key: 'high', label: 'High', color: '#f26b5e', rank: 0 };
  }
  if (missDistanceKm < t.mediumMaxKm) {
    return { key: 'medium', label: 'Medium', color: '#e89b4c', rank: 1 };
  }
  return { key: 'low', label: 'Low', color: '#5bb8ff', rank: 2 };
}

export function buildSeverityReason(missDistanceKm, thresholds = DEFAULT_THRESHOLDS) {
  const t = normalizeThresholds(thresholds);
  if (!Number.isFinite(missDistanceKm)) return 'Separation unavailable.';
  if (missDistanceKm < t.highMaxKm) {
    return `Miss distance ${missDistanceKm.toFixed(2)} km is below the ${t.highMaxKm} km High screening band.`;
  }
  if (missDistanceKm < t.mediumMaxKm) {
    return `Miss distance ${missDistanceKm.toFixed(2)} km is between ${t.highMaxKm} km and ${t.mediumMaxKm} km (Medium band).`;
  }
  if (missDistanceKm <= t.lowMaxKm) {
    return `Miss distance ${missDistanceKm.toFixed(2)} km is within the ${t.mediumMaxKm}–${t.lowMaxKm} km Low screening band.`;
  }
  return `Miss distance ${missDistanceKm.toFixed(2)} km exceeds the ${t.lowMaxKm} km alert band.`;
}

/**
 * Formats relative time to closest approach. Past encounters never show "now".
 */
export function formatTimeToApproach(tcaMs, nowMs = Date.now()) {
  if (!Number.isFinite(tcaMs) || !Number.isFinite(nowMs)) return 'Unknown';
  const diffSec = Math.round((tcaMs - nowMs) / 1000);
  if (diffSec < -2) {
    const abs = Math.abs(diffSec);
    const hrs = Math.floor(abs / 3600);
    const mins = Math.floor((abs % 3600) / 60);
    const secs = abs % 60;
    if (hrs > 0) return `passed ${hrs}h ${String(mins).padStart(2, '0')}m ago`;
    if (mins > 0) return `passed ${mins}m ${String(secs).padStart(2, '0')}s ago`;
    return `passed ${secs}s ago`;
  }
  if (diffSec <= 2) return 'at TCA';
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) return `in ${hrs}h ${String(mins).padStart(2, '0')}m`;
  if (mins > 0) return `in ${mins}m ${String(secs).padStart(2, '0')}s`;
  return `in ${secs}s`;
}

export function buildAlertExplanation({
  missDistanceKm,
  tcaMs,
  nowMs,
  isSimulated,
  secondaryName,
  thresholds = DEFAULT_THRESHOLDS,
}) {
  const distText = `${Number(missDistanceKm).toFixed(2)} km`;
  const when = formatTimeToApproach(tcaMs, nowMs);
  const t = normalizeThresholds(thresholds);
  if (isSimulated) {
    return `SIMULATED close pass with ${secondaryName} ${when} at ${distText} (screening alert, not an observed incident).`;
  }
  if (missDistanceKm < t.highMaxKm) {
    return `Close pass ${when} at ${distText} — screening alert, not a confirmed collision.`;
  }
  if (missDistanceKm < t.mediumMaxKm) {
    return `Moderate pass ${when} at ${distText} — monitor trajectory (screening alert).`;
  }
  return `Distant pass ${when} at ${distText} — within ${t.lowMaxKm} km screening band.`;
}

/**
 * Bounded adaptive golden-section minimization of a scalar objective (e.g. squared relative distance)
 * on interval [lo, hi]. Never leaves [lo, hi].
 */
export function refineMinimumGoldenSection(evalDistSq, lo, hi, tol = 1e-4, maxIter = 48) {
  const phi = (Math.sqrt(5) - 1) / 2;
  let a = lo;
  let b = hi;
  if (b <= a) {
    const v = evalDistSq(a);
    return { t: a, dSq: v };
  }

  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = evalDistSq(c);
  let fd = evalDistSq(d);

  for (let i = 0; i < maxIter && Math.abs(b - a) > tol; i++) {
    if (!Number.isFinite(fc)) fc = Infinity;
    if (!Number.isFinite(fd)) fd = Infinity;
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = evalDistSq(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = evalDistSq(d);
    }
  }

  const mid = (a + b) / 2;
  const candidates = [
    { t: lo, dSq: evalDistSq(lo) },
    { t: mid, dSq: evalDistSq(mid) },
    { t: hi, dSq: evalDistSq(hi) },
  ].filter((p) => Number.isFinite(p.dSq));

  candidates.sort((x, y) => x.dSq - y.dSq);
  return candidates[0] ?? { t: mid, dSq: Infinity };
}

/**
 * Scans a sequence of coarse samples { tMs, rx, ry, rz, valid } and returns ALL distinct
 * candidate windows where linear-segment or sample distance dips under `coarseGateKm`.
 * Never interpolates across missing/invalid samples and preserves horizon endpoints.
 */
export function findDistinctCandidateWindows(
  samples,
  coarseGateKm = COARSE_THRESHOLD_KM,
  mergeGapMs = 3 * 60 * 1000,
) {
  const hits = [];
  let prev = null;

  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i];
    if (!cur?.valid) {
      prev = null;
      continue;
    }

    const dCur = Math.hypot(cur.rx, cur.ry, cur.rz);
    const next = i + 1 < samples.length && samples[i + 1]?.valid ? samples[i + 1] : null;
    const dPrev = prev?.valid ? Math.hypot(prev.rx, prev.ry, prev.rz) : Infinity;
    const dNext = next ? Math.hypot(next.rx, next.ry, next.rz) : Infinity;
    const isEndpoint = i === 0 || i === samples.length - 1;
    const isTrueLocalMin =
      dCur <= coarseGateKm &&
      (isEndpoint || !prev?.valid || !next || (dCur <= dPrev && dCur <= dNext));

    if (prev?.valid) {
      const dx = cur.rx - prev.rx;
      const dy = cur.ry - prev.ry;
      const dz = cur.rz - prev.rz;
      const dd = dx * dx + dy * dy + dz * dz;
      if (dd > 1e-9) {
        const frac = -(prev.rx * dx + prev.ry * dy + prev.rz * dz) / dd;
        if (frac > 0 && frac < 1) {
          const mx = prev.rx + frac * dx;
          const my = prev.ry + frac * dy;
          const mz = prev.rz + frac * dz;
          const dSeg = Math.hypot(mx, my, mz);
          if (dSeg <= coarseGateKm) {
            hits.push({
              tMs: prev.tMs + frac * (cur.tMs - prev.tMs),
              dKm: dSeg,
            });
          }
        }
      }
    }

    if (isTrueLocalMin) {
      hits.push({ tMs: cur.tMs, dKm: dCur });
    }

    prev = cur;
  }

  if (hits.length === 0) return [];
  hits.sort((a, b) => a.tMs - b.tMs);

  // Merge adjacent hits belonging to the same pass, retaining the lowest-distance anchor
  const merged = [{ tMs: hits[0].tMs, dKm: hits[0].dKm }];
  for (let i = 1; i < hits.length; i++) {
    const h = hits[i];
    const last = merged[merged.length - 1];
    if (h.tMs - last.tMs <= mergeGapMs) {
      if (h.dKm < last.dKm) {
        last.tMs = h.tMs;
        last.dKm = h.dKm;
      }
    } else {
      merged.push({ tMs: h.tMs, dKm: h.dKm });
    }
  }

  return merged;
}

/**
 * Refines a candidate window [winStartMs, winEndMs] using 1-second sampling followed by
 * bounded adaptive golden-section minimization of squared relative distance.
 */
export function refineCandidateEncounter({
  evalPrimary,
  evalSecondary,
  winStartMs,
  winEndMs,
  fineStepMs = FINE_STEP_S * 1000,
}) {
  let bestTMs = null;
  let bestDSq = Infinity;
  let samplesChecked = 0;

  const evalDistSqAtMs = (tMs) => {
    const p = evalPrimary(tMs);
    const s = evalSecondary(tMs);
    if (!p?.pos || !s?.pos) return Infinity;
    const dx = s.pos.x - p.pos.x;
    const dy = s.pos.y - p.pos.y;
    const dz = s.pos.z - p.pos.z;
    return dx * dx + dy * dy + dz * dz;
  };

  for (let tMs = winStartMs; tMs <= winEndMs; tMs += fineStepMs) {
    const dSq = evalDistSqAtMs(tMs);
    if (Number.isFinite(dSq)) {
      samplesChecked += 1;
      if (dSq < bestDSq) {
        bestDSq = dSq;
        bestTMs = tMs;
      }
    }
  }

  // Always check exact right endpoint
  if (winEndMs > winStartMs) {
    const endDSq = evalDistSqAtMs(winEndMs);
    if (Number.isFinite(endDSq) && endDSq < bestDSq) {
      bestDSq = endDSq;
      bestTMs = winEndMs;
    }
  }

  if (bestTMs == null || !Number.isFinite(bestDSq)) {
    return null;
  }

  const subLo = Math.max(winStartMs, bestTMs - fineStepMs);
  const subHi = Math.min(winEndMs, bestTMs + fineStepMs);
  const refined = refineMinimumGoldenSection(
    (sec) => evalDistSqAtMs(winStartMs + sec * 1000),
    (subLo - winStartMs) / 1000,
    (subHi - winStartMs) / 1000,
    1e-4,
    48,
  );

  const finalTMs = winStartMs + refined.t * 1000;
  const pFinal = evalPrimary(finalTMs);
  const sFinal = evalSecondary(finalTMs);
  if (!pFinal?.pos || !sFinal?.pos) return null;

  const dx = sFinal.pos.x - pFinal.pos.x;
  const dy = sFinal.pos.y - pFinal.pos.y;
  const dz = sFinal.pos.z - pFinal.pos.z;
  const missDistanceKm = Math.sqrt(dx * dx + dy * dy + dz * dz);

  let relativeSpeedKmS = null;
  if (pFinal.vel && sFinal.vel) {
    const dvx = sFinal.vel.x - pFinal.vel.x;
    const dvy = sFinal.vel.y - pFinal.vel.y;
    const dvz = sFinal.vel.z - pFinal.vel.z;
    relativeSpeedKmS = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);
  }

  return {
    tcaMs: finalTMs,
    missDistanceKm,
    relativeSpeedKmS,
    primaryPosKm: pFinal.pos,
    secondaryPosKm: sFinal.pos,
    primaryVelKmS: pFinal.vel ?? null,
    secondaryVelKmS: sFinal.vel ?? null,
    samplesChecked,
  };
}

/**
 * Computes ECI position (km) & velocity (km/s) for a Stage 3 simulated mission anchored to `launchEpochMs`.
 */
export function evaluateSimulatedMissionStateEci(config, dateMs) {
  const epochMs = config.launchEpochMs ?? dateMs;
  const elapsedS = Math.max(0, (dateMs - epochMs) / 1000);
  const pos = evaluateSimulatedMissionEciKm(config, dateMs);
  const dtS = 0.5;
  const pBefore = evaluateSimulatedMissionEciKm(config, dateMs - dtS * 1000);
  const pAfter = evaluateSimulatedMissionEciKm(config, dateMs + dtS * 1000);
  const denom = elapsedS < dtS ? dtS : 2 * dtS;
  const vel = {
    x: (pAfter.x - (elapsedS < dtS ? pos.x : pBefore.x)) / denom,
    y: (pAfter.y - (elapsedS < dtS ? pos.y : pBefore.y)) / denom,
    z: (pAfter.z - (elapsedS < dtS ? pos.z : pBefore.z)) / denom,
  };
  return { pos, vel };
}

export function evaluateSimulatedMissionEciKm(config, dateMs) {
  const elapsedS = Math.max(0, (dateMs - (config.launchEpochMs ?? dateMs)) / 1000);
  const state = evaluateLaunchState(config, elapsedS);
  const radiusKm = EARTH_RADIUS_KM + state.altitudeKm;

  const cosO = Math.cos(config.raanRad);
  const sinO = Math.sin(config.raanRad);
  const cosU = Math.cos(state.uRad);
  const sinU = Math.sin(state.uRad);
  const cosI = Math.cos(config.incRad);
  const sinI = Math.sin(config.incRad);

  return {
    x: radiusKm * (cosO * cosU - sinO * sinU * cosI),
    y: radiusKm * (sinO * cosU + cosO * sinU * cosI),
    z: radiusKm * (sinU * sinI),
  };
}

/**
 * Computes ECI position (km) & velocity (km/s) for a synthetic SIMULATED demo threat circular orbit.
 */
export function evaluateDemoThreatStateEci(threat, dateMs) {
  const dtS = (dateMs - threat.tcaMs) / 1000;
  const u = threat.meanMotionRadS * dtS;
  const cosU = Math.cos(u);
  const sinU = Math.sin(u);
  const r = threat.radiusKm;
  const vMag = r * threat.meanMotionRadS;

  return {
    pos: {
      x: r * (cosU * threat.e1.x + sinU * threat.e2.x),
      y: r * (cosU * threat.e1.y + sinU * threat.e2.y),
      z: r * (cosU * threat.e1.z + sinU * threat.e2.z),
    },
    vel: {
      x: vMag * (-sinU * threat.e1.x + cosU * threat.e2.x),
      y: vMag * (-sinU * threat.e1.y + cosU * threat.e2.y),
      z: vMag * (-sinU * threat.e1.z + cosU * threat.e2.z),
    },
  };
}

export function evaluateDemoThreatEciKm(threat, dateMs) {
  return evaluateDemoThreatStateEci(threat, dateMs).pos;
}

function vecCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vecLen(v) {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function vecNorm(v) {
  const l = vecLen(v) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function vecDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/**
 * Constructs a deterministic SIMULATED crossing debris object guaranteed to pass
 * ~1.5 km from the target at `tcaMs`. Never regenerated to chase modified What-if scenarios.
 */
export function createDemoThreatForTarget({
  targetName,
  targetId,
  posKm,
  velKm,
  tcaMs,
  missOffsetKm = 1.5,
  crossingAngleDeg = 68,
  seed = 'ORBIT-ZERO-DEMO-V2',
}) {
  const rTarget = vecLen(posKm);
  const rHat = vecNorm(posKm);
  const radiusKm = rTarget + missOffsetKm;
  const e1 = rHat;

  let tHat = velKm ? vecNorm(velKm) : vecNorm(vecCross(rHat, { x: 0, y: 0, z: 1 }));
  const dotR = vecDot(tHat, rHat);
  tHat = vecNorm({
    x: tHat.x - rHat.x * dotR,
    y: tHat.y - rHat.y * dotR,
    z: tHat.z - rHat.z * dotR,
  });
  const sideHat = vecNorm(vecCross(rHat, tHat));

  const angle = (crossingAngleDeg * Math.PI) / 180;
  const e2 = vecNorm({
    x: Math.cos(angle) * tHat.x + Math.sin(angle) * sideHat.x,
    y: Math.cos(angle) * tHat.y + Math.sin(angle) * sideHat.y,
    z: Math.cos(angle) * tHat.z + Math.sin(angle) * sideHat.z,
  });

  const periodS = 2 * Math.PI * Math.sqrt((radiusKm ** 3) / MU_EARTH_KM3_S2);
  const meanMotionRadS = (2 * Math.PI) / periodS;

  return {
    id: 'DEMO-THREAT-SIM',
    noradId: 'SIM-99901',
    name: 'DEMO-THREAT-SIM',
    type: 'debris',
    typeLabel: 'SIMULATED Debris',
    group: 'demo-simulated',
    groupLabel: 'Demo Threat (SIMULATED)',
    seed,
    isSimulated: true,
    targetName,
    targetId,
    tcaMs,
    radiusKm,
    periodS,
    meanMotionRadS,
    e1,
    e2,
  };
}

export function getSatrecRadialBoundsKm(satrec) {
  if (!satrec || !Number.isFinite(satrec.no) || satrec.no <= 0) {
    return null;
  }
  const nRadS = satrec.no / 60;
  const aKm = Math.cbrt(MU_EARTH_KM3_S2 / (nRadS * nRadS));
  const e = Number.isFinite(satrec.ecco) ? Math.min(0.95, Math.max(0, satrec.ecco)) : 0;
  if (!Number.isFinite(aKm) || aKm < EARTH_RADIUS_KM * 0.9) return null;
  return {
    rMin: aKm * (1 - e),
    rMax: aKm * (1 + e),
    periodS: (2 * Math.PI) / nRadS,
  };
}

export function evaluateAnyObjectStateEci(descriptor, dateMs) {
  if (!descriptor) return null;
  if (descriptor.kind === 'simulated') {
    return evaluateSimulatedMissionStateEci(descriptor.config, dateMs);
  }
  if (descriptor.kind === 'demo') {
    return evaluateDemoThreatStateEci(descriptor.threat, dateMs);
  }
  if (descriptor.satrec) {
    try {
      const pv = satellite.propagate(descriptor.satrec, new Date(dateMs));
      const p = pv?.position;
      if (!p || typeof p === 'boolean' || !Number.isFinite(p.x)) return null;
      const v = pv?.velocity;
      const vel =
        v && typeof v !== 'boolean' && Number.isFinite(v.x) ? v : null;
      return { pos: p, vel };
    } catch {
      return null;
    }
  }
  return null;
}

export function evaluateAnyObjectEciKm(descriptor, dateMs) {
  return evaluateAnyObjectStateEci(descriptor, dateMs)?.pos ?? null;
}

/**
 * Samples ~1 full orbital path centered around `centerMs` in Three.js world units.
 */
export function sampleOrbitPathThree(descriptor, centerMs, segments = 180) {
  let periodS = 95 * 60;
  if (descriptor.kind === 'simulated') {
    periodS = descriptor.config.orbitalPeriodS;
  } else if (descriptor.kind === 'demo') {
    periodS = descriptor.threat.periodS;
  } else if (descriptor.satrec) {
    const bounds = getSatrecRadialBoundsKm(descriptor.satrec);
    if (bounds?.periodS) {
      periodS = Math.min(bounds.periodS, 12 * 3600);
    }
  }

  const pts = new Float32Array((segments + 1) * 3);
  const startMs = centerMs - periodS * 0.5 * 1000;
  const stepMs = (periodS * 1000) / segments;
  let lastValid = { x: 0, y: 0, z: 0 };

  for (let i = 0; i <= segments; i++) {
    const tMs = startMs + i * stepMs;
    const p = evaluateAnyObjectEciKm(descriptor, tMs);
    const eci = p ?? lastValid;
    if (p) lastValid = p;

    pts[i * 3] = eci.x * KM_TO_WORLD;
    pts[i * 3 + 1] = eci.z * KM_TO_WORLD;
    pts[i * 3 + 2] = -eci.y * KM_TO_WORLD;
  }

  return pts;
}

/**
 * Samples relative separation distance vs time around an encounter for charts & replay.
 * Missing propagation samples remain `null` (displayed as gaps, never interpolated).
 */
export function sampleEncounterSeries({
  primaryDesc,
  secondaryDesc,
  centerMs,
  halfWindowS = 180,
  stepS = 2,
}) {
  const series = [];
  for (let offsetS = -halfWindowS; offsetS <= halfWindowS; offsetS += stepS) {
    const tMs = centerMs + offsetS * 1000;
    const pState = evaluateAnyObjectStateEci(primaryDesc, tMs);
    const sState = evaluateAnyObjectStateEci(secondaryDesc, tMs);
    if (!pState?.pos || !sState?.pos) {
      series.push({
        offsetS,
        tMs,
        distanceKm: null,
        relSpeedKmS: null,
        primaryPosKm: null,
        secondaryPosKm: null,
      });
      continue;
    }

    const dx = sState.pos.x - pState.pos.x;
    const dy = sState.pos.y - pState.pos.y;
    const dz = sState.pos.z - pState.pos.z;
    const distanceKm = Math.sqrt(dx * dx + dy * dy + dz * dz);

    let relSpeedKmS = null;
    if (pState.vel && sState.vel) {
      relSpeedKmS = Math.hypot(
        sState.vel.x - pState.vel.x,
        sState.vel.y - pState.vel.y,
        sState.vel.z - pState.vel.z,
      );
    }

    series.push({
      offsetS,
      tMs,
      distanceKm,
      relSpeedKmS,
      primaryPosKm: pState.pos,
      secondaryPosKm: sState.pos,
    });
  }
  return series;
}
