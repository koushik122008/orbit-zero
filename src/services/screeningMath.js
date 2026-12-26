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

export function getSeverity(missDistanceKm) {
  if (missDistanceKm < 5) {
    return { key: 'high', label: 'High', color: '#f26b5e', rank: 0 };
  }
  if (missDistanceKm < 15) {
    return { key: 'medium', label: 'Medium', color: '#e89b4c', rank: 1 };
  }
  return { key: 'low', label: 'Low', color: '#5bb8ff', rank: 2 };
}

export function formatTimeToApproach(tcaMs, nowMs = Date.now()) {
  const diffSec = Math.round((tcaMs - nowMs) / 1000);
  if (diffSec <= 0) return 'now';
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
}) {
  const distText = `${missDistanceKm.toFixed(2)} km`;
  const when = formatTimeToApproach(tcaMs, nowMs);
  if (isSimulated) {
    return `SIMULATED close pass with ${secondaryName} ${when} at ${distText} (screening alert).`;
  }
  if (missDistanceKm < 5) {
    return `Very close pass ${when} at ${distText} — screening alert, not a confirmed collision.`;
  }
  if (missDistanceKm < 15) {
    return `Close pass ${when} at ${distText} — monitor trajectory (screening alert).`;
  }
  return `Distant pass ${when} at ${distText} — within 50 km screening band.`;
}

/**
 * Computes ECI position (km) for a Stage 3 simulated mission anchored to `launchEpochMs`.
 */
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
 * Computes ECI position (km) for a synthetic SIMULATED demo threat circular orbit.
 */
export function evaluateDemoThreatEciKm(threat, dateMs) {
  const dtS = (dateMs - threat.tcaMs) / 1000;
  const u = threat.meanMotionRadS * dtS;
  const cosU = Math.cos(u);
  const sinU = Math.sin(u);
  const r = threat.radiusKm;

  return {
    x: r * (cosU * threat.e1.x + sinU * threat.e2.x),
    y: r * (cosU * threat.e1.y + sinU * threat.e2.y),
    z: r * (cosU * threat.e1.z + sinU * threat.e2.z),
  };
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
 * Constructs a SIMULATED crossing debris object mathematically guaranteed to pass
 * ~1.5 km from the target object ~15 minutes in the future. The Web Worker still
 * discovers it organically through the same 60s coarse + 1s fine screening math.
 */
export function createDemoThreatForTarget({ targetName, targetId, posKm, velKm, tcaMs }) {
  const rTarget = vecLen(posKm);
  const rHat = vecNorm(posKm);

  // Offset by ~1.5 km radially outward (or inward if very high)
  const missOffsetKm = 1.5;
  const radiusKm = rTarget + missOffsetKm;
  const e1 = rHat;

  // Build an orbit plane tilted ~65° relative to target's velocity direction
  let tHat = velKm ? vecNorm(velKm) : vecNorm(vecCross(rHat, { x: 0, y: 0, z: 1 }));
  // Remove any radial component to ensure tangent direction
  const dotR = vecDot(tHat, rHat);
  tHat = vecNorm({
    x: tHat.x - rHat.x * dotR,
    y: tHat.y - rHat.y * dotR,
    z: tHat.z - rHat.z * dotR,
  });
  const sideHat = vecNorm(vecCross(rHat, tHat));

  // Crossing angle ~68° so both paths visibly form a crisp X at TCA
  const angle = (68 * Math.PI) / 180;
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

/**
 * Estimates radial min/max envelope (km) for fast altitude-band pre-filtering.
 */
export function getSatrecRadialBoundsKm(satrec) {
  if (!satrec || !Number.isFinite(satrec.no) || satrec.no <= 0) {
    return null;
  }
  // satrec.no is radians/minute; convert to radians/second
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

/**
 * Computes ECI position (km) for any object descriptor: real GP satrec, simulated
 * mission config, or staged demo threat.
 */
export function evaluateAnyObjectEciKm(descriptor, dateMs) {
  if (!descriptor) return null;
  if (descriptor.kind === 'simulated') {
    return evaluateSimulatedMissionEciKm(descriptor.config, dateMs);
  }
  if (descriptor.kind === 'demo') {
    return evaluateDemoThreatEciKm(descriptor.threat, dateMs);
  }
  if (descriptor.satrec) {
    const pv = satellite.propagate(descriptor.satrec, new Date(dateMs));
    const p = pv?.position;
    if (!p || typeof p === 'boolean' || !Number.isFinite(p.x)) return null;
    return p;
  }
  return null;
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
  const startMs = centerMs - (periodS * 0.5) * 1000;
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
