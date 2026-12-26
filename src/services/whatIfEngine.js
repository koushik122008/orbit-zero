import {
  MU_EARTH_KM3_S2,
  EARTH_RADIUS_KM,
  createLaunchConfig,
  getLaunchSiteById,
  validateLaunchParams,
} from './launchSimulation.js';
import {
  DEFAULT_THRESHOLDS,
  COARSE_STEP_S,
  FINE_HALF_WINDOW_S,
  FINE_STEP_S,
  COARSE_THRESHOLD_KM,
  RADIAL_PAD_KM,
  getSeverity,
  findDistinctCandidateWindows,
  refineCandidateEncounter,
  evaluateSimulatedMissionStateEci,
  evaluateDemoThreatStateEci,
  getSatrecRadialBoundsKm,
} from './screeningMath.js';
import * as satellite from 'satellite.js';

export const SRIHARIKOTA_PRESET = {
  name: 'Sriharikota-Demo-1',
  siteId: 'sriharikota',
  altitudeKm: 500,
  inclinationDeg: 45,
  launchOffsetMin: 0,
};

const G0_M_S2 = 9.80665;

/**
 * Educational simplified Δv and propellant estimate for an in-orbit circular transfer
 * (Hohmann altitude change + circular plane change) using vis-viva & Tsiolkovsky equation.
 * Clearly distinguishes alternative launches from in-orbit transfers!
 */
export function estimateTransferDeltaV({
  altAKm,
  incADeg,
  altBKm,
  incBDeg,
  siteAId,
  siteBId,
  launchOffsetMinA = 0,
  launchOffsetMinB = 0,
  spacecraftMassKg = 500,
  ispSec = 300,
}) {
  if (siteAId !== siteBId || launchOffsetMinA !== launchOffsetMinB) {
    return {
      available: false,
      mode: 'alternative-launch',
      reason:
        'Scenario A and B use different launch sites or launch times. Those represent two alternative launches rather than a single in-orbit transfer burn, so a simple Hohmann Δv estimate is unavailable.',
    };
  }

  const r1 = EARTH_RADIUS_KM + Number(altAKm);
  const r2 = EARTH_RADIUS_KM + Number(altBKm);
  const diRad = (Math.abs(Number(incBDeg) - Number(incADeg)) * Math.PI) / 180;

  if (!Number.isFinite(r1) || !Number.isFinite(r2) || r1 <= EARTH_RADIUS_KM || r2 <= EARTH_RADIUS_KM) {
    return { available: false, mode: 'invalid', reason: 'Invalid orbit altitudes.' };
  }

  const v1 = Math.sqrt(MU_EARTH_KM3_S2 / r1);
  const v2 = Math.sqrt(MU_EARTH_KM3_S2 / r2);

  // Hohmann transfer burns
  const aTrans = 0.5 * (r1 + r2);
  const vTrans1 = Math.sqrt(MU_EARTH_KM3_S2 * (2 / r1 - 1 / aTrans));
  const vTrans2 = Math.sqrt(MU_EARTH_KM3_S2 * (2 / r2 - 1 / aTrans));
  const dvHohmannKmS = Math.abs(vTrans1 - v1) + Math.abs(v2 - vTrans2);

  // Simple circular plane-change burn performed at the higher altitude (lower speed)
  const vPlane = Math.min(v1, v2);
  const dvPlaneKmS = 2 * vPlane * Math.sin(diRad / 2);

  const totalDvKmS = dvHohmannKmS + dvPlaneKmS;
  const totalDvMS = totalDvKmS * 1000;

  const mass = Number(spacecraftMassKg);
  const isp = Number(ispSec);
  let propellantKg = null;
  if (Number.isFinite(mass) && mass > 0 && Number.isFinite(isp) && isp > 0) {
    const massRatio = Math.exp(totalDvMS / (isp * G0_M_S2));
    propellantKg = mass * (1 - 1 / massRatio);
  }

  return {
    available: true,
    mode: 'in-orbit-transfer',
    dvHohmannMS: Number((dvHohmannKmS * 1000).toFixed(1)),
    dvPlaneMS: Number((dvPlaneKmS * 1000).toFixed(1)),
    totalDvMS: Number(totalDvMS.toFixed(1)),
    spacecraftMassKg: mass,
    ispSec: isp,
    propellantKg: propellantKg != null ? Number(propellantKg.toFixed(2)) : null,
    assumptions:
      'Idealized two-burn Hohmann altitude change plus single circular plane-change burn at higher orbit; ignores J2 nodal precession, drag, gravity losses, and finite-burn arcs.',
  };
}

/**
 * Screens a single scenario config against a frozen catalog snapshot + fixed reference
 * debris trajectory over the exact same time window.
 */
export function evaluateScenarioScreening({
  scenario,
  baseEpochMs,
  windowS = 2 * 3600,
  catalog,
  fixedThreat,
  thresholds = DEFAULT_THRESHOLDS,
}) {
  const site = getLaunchSiteById(scenario.siteId);
  const validation = validateLaunchParams({
    name: scenario.name,
    site,
    altitudeKm: scenario.altitudeKm,
    inclinationDeg: scenario.inclinationDeg,
  });

  if (!validation.valid) {
    return { valid: false, errors: validation.errors, encounters: [] };
  }

  const launchEpochMs = baseEpochMs + Number(scenario.launchOffsetMin || 0) * 60 * 1000;
  const config = {
    ...createLaunchConfig({
      name: scenario.name,
      site,
      altitudeKm: scenario.altitudeKm,
      inclinationDeg: scenario.inclinationDeg,
      gmst0: 0,
    }),
    launchEpochMs,
  };

  const numSteps = Math.floor(windowS / COARSE_STEP_S) + 1;
  const endMs = baseEpochMs + windowS * 1000;
  const evalPrim = (t) => evaluateSimulatedMissionStateEci(config, t);

  const primRadius = config.orbitRadiusKm;
  const secondaries = [];

  if (fixedThreat) {
    secondaries.push({
      id: fixedThreat.id,
      name: fixedThreat.name,
      isSimulated: true,
      rMin: fixedThreat.radiusKm - 5,
      rMax: fixedThreat.radiusKm + 5,
      evalAt: (t) => evaluateDemoThreatStateEci(fixedThreat, t),
    });
  }

  if (catalog?.objects) {
    for (const obj of catalog.objects) {
      const bounds = getSatrecRadialBoundsKm(obj.satrec);
      if (!bounds) continue;
      if (bounds.rMax + RADIAL_PAD_KM < primRadius - 500 || bounds.rMin - RADIAL_PAD_KM > primRadius + 50) {
        continue;
      }
      secondaries.push({
        id: obj.id,
        name: obj.name,
        isSimulated: false,
        rMin: bounds.rMin,
        rMax: bounds.rMax,
        evalAt: (t) => {
          try {
            const pv = satellite.propagate(obj.satrec, new Date(t));
            const p = pv?.position;
            if (!p || typeof p === 'boolean' || !Number.isFinite(p.x)) return null;
            const v = pv?.velocity;
            return {
              pos: p,
              vel: v && typeof v !== 'boolean' && Number.isFinite(v.x) ? v : null,
            };
          } catch {
            return null;
          }
        },
      });
    }
  }

  const encounters = [];
  let minSeparationKm = Infinity;
  let closestEncounter = null;

  for (const sec of secondaries) {
    const samples = [];
    for (let i = 0; i < numSteps; i++) {
      const tMs = baseEpochMs + i * COARSE_STEP_S * 1000;
      const p = evalPrim(tMs);
      const s = sec.evalAt(tMs);
      if (!p?.pos || !s?.pos) {
        samples.push({ tMs, valid: false });
        continue;
      }
      samples.push({
        tMs,
        valid: true,
        rx: s.pos.x - p.pos.x,
        ry: s.pos.y - p.pos.y,
        rz: s.pos.z - p.pos.z,
      });
    }

    const windows = findDistinctCandidateWindows(samples, COARSE_THRESHOLD_KM, 3 * 60 * 1000);
    for (const w of windows) {
      const centerMs = Math.round(w.tMs / 1000) * 1000;
      const refined = refineCandidateEncounter({
        evalPrimary: evalPrim,
        evalSecondary: sec.evalAt,
        winStartMs: Math.max(baseEpochMs, centerMs - FINE_HALF_WINDOW_S * 1000),
        winEndMs: Math.min(endMs, centerMs + FINE_HALF_WINDOW_S * 1000),
        fineStepMs: FINE_STEP_S * 1000,
      });
      if (!refined) continue;

      if (refined.missDistanceKm < minSeparationKm) {
        minSeparationKm = refined.missDistanceKm;
        closestEncounter = {
          secondaryId: sec.id,
          secondaryName: sec.name,
          isSimulated: sec.isSimulated,
          tcaMs: refined.tcaMs,
          missDistanceKm: refined.missDistanceKm,
          relativeSpeedKmS: refined.relativeSpeedKmS,
          severity: getSeverity(refined.missDistanceKm, thresholds),
        };
      }

      if (refined.missDistanceKm <= thresholds.lowMaxKm) {
        encounters.push({
          key: `${sec.id}`,
          secondaryId: sec.id,
          secondaryName: sec.name,
          isSimulated: sec.isSimulated,
          tcaMs: refined.tcaMs,
          missDistanceKm: refined.missDistanceKm,
          relativeSpeedKmS: refined.relativeSpeedKmS,
          severity: getSeverity(refined.missDistanceKm, thresholds),
        });
      }
    }
  }

  encounters.sort((a, b) => a.missDistanceKm - b.missDistanceKm);

  return {
    valid: true,
    config,
    periodMin: config.orbitalPeriodS / 60,
    orbitalSpeedKmS: config.orbitalSpeedKmS,
    minSeparationKm: Number.isFinite(minSeparationKm) ? minSeparationKm : null,
    closestEncounter,
    encounters,
    passCount: encounters.length,
    worstSeverity:
      encounters.length > 0 ? encounters[0].severity : { key: 'none', label: 'No alert', color: '#8ba3bf' },
  };
}
