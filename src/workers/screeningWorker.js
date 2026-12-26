import * as satellite from 'satellite.js';
import { EARTH_RADIUS_KM } from '../services/launchSimulation.js';
import {
  SCREENING_WINDOW_S,
  COARSE_STEP_S,
  FINE_HALF_WINDOW_S,
  FINE_STEP_S,
  COARSE_THRESHOLD_KM,
  ALERT_THRESHOLD_KM,
  RADIAL_PAD_KM,
  getSeverity,
  getSatrecRadialBoundsKm,
  evaluateSimulatedMissionEciKm,
  evaluateDemoThreatEciKm,
} from '../services/screeningMath.js';

function distKm(ax, ay, az, bx, by, bz) {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function buildPrimaryEntry(meta, startMs, numSteps) {
  const coords = new Float64Array(numSteps * 3);
  const valid = new Uint8Array(numSteps);
  let rMin = Infinity;
  let rMax = -Infinity;

  for (let i = 0; i < numSteps; i++) {
    const tMs = startMs + i * COARSE_STEP_S * 1000;
    let p = null;

    if (meta.kind === 'simulated') {
      p = evaluateSimulatedMissionEciKm(meta.config, tMs);
    } else if (meta.satrec) {
      const pv = satellite.propagate(meta.satrec, new Date(tMs));
      if (pv?.position && typeof pv.position !== 'boolean' && Number.isFinite(pv.position.x)) {
        p = pv.position;
      }
    }

    if (p) {
      coords[i * 3] = p.x;
      coords[i * 3 + 1] = p.y;
      coords[i * 3 + 2] = p.z;
      valid[i] = 1;
      const r = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
    }
  }

  return { meta, coords, valid, rMin, rMax };
}

function evalAtMs(meta, tMs) {
  if (meta.kind === 'simulated') {
    return evaluateSimulatedMissionEciKm(meta.config, tMs);
  }
  if (meta.kind === 'demo') {
    return evaluateDemoThreatEciKm(meta.threat, tMs);
  }
  if (meta.satrec) {
    const pv = satellite.propagate(meta.satrec, new Date(tMs));
    const p = pv?.position;
    if (p && typeof p !== 'boolean' && Number.isFinite(p.x)) {
      return p;
    }
  }
  return null;
}

self.onmessage = (event) => {
  const { startMs, rawGroups, simulatedMission, demoThreat } = event.data ?? {};
  const startedAt = performance.now();

  if (!rawGroups || typeof rawGroups !== 'object') {
    self.postMessage({
      type: 'result',
      alerts: [],
      screenedCount: 0,
      durationMs: 0,
      screenedAt: new Date().toISOString(),
    });
    return;
  }

  const numSteps = Math.floor(SCREENING_WINDOW_S / COARSE_STEP_S) + 1;

  // Parse stations & debris with json2satrec
  const stationEntries = [];
  const debrisEntries = [];

  for (const [groupKey, records] of Object.entries(rawGroups)) {
    if (!Array.isArray(records)) continue;
    const isStation = groupKey === 'stations';

    for (const record of records) {
      let satrec = null;
      try {
        satrec = satellite.json2satrec(record);
      } catch {
        continue;
      }
      if (!satrec) continue;
      const bounds = getSatrecRadialBoundsKm(satrec);
      if (!bounds) continue;

      const entry = {
        id: String(record.NORAD_CAT_ID),
        noradId: record.NORAD_CAT_ID,
        name: String(record.OBJECT_NAME).trim(),
        kind: 'real',
        type: isStation ? 'satellite' : 'debris',
        group: groupKey,
        satrec,
        rMin: bounds.rMin,
        rMax: bounds.rMax,
        isSimulated: false,
      };

      if (isStation) {
        stationEntries.push(entry);
      } else {
        debrisEntries.push(entry);
      }
    }
  }

  // Build primaries list: user simulated craft (if launched) + all stations
  const primaries = [];
  if (simulatedMission) {
    primaries.push(
      buildPrimaryEntry(
        {
          id: 'SIM-USER-CRAFT',
          noradId: 'SIM-00001',
          name: simulatedMission.name || 'Simulated Satellite',
          kind: 'simulated',
          type: 'satellite',
          group: 'simulated-launch',
          config: simulatedMission,
          isSimulated: true,
        },
        startMs,
        numSteps,
      ),
    );
  }

  for (const st of stationEntries) {
    primaries.push(buildPrimaryEntry(st, startMs, numSteps));
  }

  // Build secondaries list: optional demo threat + all debris + stations (for simulated craft)
  const secondaries = [];
  if (demoThreat) {
    secondaries.push({
      id: demoThreat.id,
      noradId: demoThreat.noradId,
      name: demoThreat.name,
      kind: 'demo',
      type: 'debris',
      group: 'demo-simulated',
      threat: demoThreat,
      rMin: demoThreat.radiusKm - 5,
      rMax: demoThreat.radiusKm + 5,
      isSimulated: true,
    });
  }

  if (simulatedMission) {
    for (const st of stationEntries) {
      secondaries.push(st);
    }
  }

  for (const deb of debrisEntries) {
    secondaries.push(deb);
  }

  const alerts = [];
  const totalSecondaries = secondaries.length;
  const reportEvery = Math.max(250, Math.floor(totalSecondaries / 8));

  for (let sIdx = 0; sIdx < totalSecondaries; sIdx++) {
    const sec = secondaries[sIdx];

    if (sIdx % reportEvery === 0) {
      self.postMessage({
        type: 'progress',
        done: sIdx,
        total: totalSecondaries,
      });
    }

    // Filter primaries whose altitude envelope can plausibly overlap this secondary
    const candidatePrimaries = [];
    for (let pIdx = 0; pIdx < primaries.length; pIdx++) {
      const prim = primaries[pIdx];
      if (!Number.isFinite(prim.rMin)) continue;
      // Avoid self-comparison; real stations are only screened against debris & demo threats
      if (prim.meta.id === sec.id) continue;
      if (prim.meta.kind === 'real' && sec.kind === 'real' && sec.type === 'satellite') {
        continue;
      }
      const overlap =
        sec.rMax + RADIAL_PAD_KM >= prim.rMin &&
        sec.rMin - RADIAL_PAD_KM <= prim.rMax;
      if (overlap) {
        candidatePrimaries.push(prim);
      }
    }

    if (candidatePrimaries.length === 0) continue;

    // Track coarse candidate windows per primary using linear segment closest-approach
    // so fast LEO crossings (10-15 km/s) can never step over the 120 km coarse gate
    // between 60 s samples regardless of startMs phase.
    const numC = candidatePrimaries.length;
    const minDistPerPrim = new Float64Array(numC);
    const minTimePerPrim = new Float64Array(numC);
    minDistPerPrim.fill(Infinity);
    minTimePerPrim.fill(-1);

    const prevRelX = new Float64Array(numC);
    const prevRelY = new Float64Array(numC);
    const prevRelZ = new Float64Array(numC);
    const prevValid = new Uint8Array(numC);

    // Coarse pass: 60 s steps over 24 hours with segment interpolation
    for (let step = 0; step < numSteps; step++) {
      const tMs = startMs + step * COARSE_STEP_S * 1000;
      const sp = evalAtMs(sec, tMs);
      if (!sp) {
        prevValid.fill(0);
        continue;
      }

      for (let c = 0; c < numC; c++) {
        const prim = candidatePrimaries[c];
        if (!prim.valid[step]) {
          prevValid[c] = 0;
          continue;
        }

        const rx = sp.x - prim.coords[step * 3];
        const ry = sp.y - prim.coords[step * 3 + 1];
        const rz = sp.z - prim.coords[step * 3 + 2];

        const dPoint = Math.sqrt(rx * rx + ry * ry + rz * rz);
        if (dPoint < minDistPerPrim[c]) {
          minDistPerPrim[c] = dPoint;
          minTimePerPrim[c] = tMs;
        }

        if (prevValid[c]) {
          const ax = prevRelX[c];
          const ay = prevRelY[c];
          const az = prevRelZ[c];
          const dx = rx - ax;
          const dy = ry - ay;
          const dz = rz - az;
          const dd = dx * dx + dy * dy + dz * dz;
          if (dd > 1e-6) {
            const frac = Math.max(0, Math.min(1, -(ax * dx + ay * dy + az * dz) / dd));
            const mx = ax + frac * dx;
            const my = ay + frac * dy;
            const mz = az + frac * dz;
            const dSeg = Math.sqrt(mx * mx + my * my + mz * mz);
            if (dSeg < minDistPerPrim[c]) {
              minDistPerPrim[c] = dSeg;
              minTimePerPrim[c] = tMs - (1 - frac) * COARSE_STEP_S * 1000;
            }
          }
        }

        prevRelX[c] = rx;
        prevRelY[c] = ry;
        prevRelZ[c] = rz;
        prevValid[c] = 1;
      }
    }

    // Fine pass: exact 1-second steps around each candidate under COARSE_THRESHOLD_KM
    for (let c = 0; c < numC; c++) {
      if (minDistPerPrim[c] > COARSE_THRESHOLD_KM || minTimePerPrim[c] < 0) {
        continue;
      }

      const prim = candidatePrimaries[c];
      const centerMs = Math.round(minTimePerPrim[c] / 1000) * 1000;
      const winStartMs = Math.max(startMs, centerMs - FINE_HALF_WINDOW_S * 1000);
      const winEndMs = Math.min(
        startMs + SCREENING_WINDOW_S * 1000,
        centerMs + FINE_HALF_WINDOW_S * 1000,
      );

      let bestD = Infinity;
      let bestTMs = centerMs;
      let bestP = null;
      let bestS = null;

      for (let tMs = winStartMs; tMs <= winEndMs; tMs += FINE_STEP_S * 1000) {
        const pPos = evalAtMs(prim.meta, tMs);
        const sPos = evalAtMs(sec, tMs);
        if (!pPos || !sPos) continue;

        const d = distKm(pPos.x, pPos.y, pPos.z, sPos.x, sPos.y, sPos.z);
        if (d < bestD) {
          bestD = d;
          bestTMs = tMs;
          bestP = pPos;
          bestS = sPos;
        }
      }

      if (bestD <= ALERT_THRESHOLD_KM && bestP && bestS) {
        const severity = getSeverity(bestD);
        const isSimulated = Boolean(prim.meta.isSimulated || sec.isSimulated);
        const altKm =
          Math.sqrt(bestP.x * bestP.x + bestP.y * bestP.y + bestP.z * bestP.z) -
          EARTH_RADIUS_KM;

        alerts.push({
          id: `${prim.meta.id}__${sec.id}__${Math.round(bestTMs / 1000)}`,
          primaryId: prim.meta.id,
          primaryName: prim.meta.name,
          primaryKind: prim.meta.kind,
          primaryIsSimulated: Boolean(prim.meta.isSimulated),
          secondaryId: sec.id,
          secondaryName: sec.name,
          secondaryKind: sec.kind,
          secondaryGroup: sec.group,
          secondaryIsSimulated: Boolean(sec.isSimulated),
          isSimulated,
          tcaMs: bestTMs,
          missDistanceKm: bestD,
          altitudeKm: altKm,
          severity: severity.key,
          severityLabel: severity.label,
          severityColor: severity.color,
          severityRank: severity.rank,
          primaryTcaEciKm: bestP,
          secondaryTcaEciKm: bestS,
        });
      }
    }
  }

  // Sort: simulated demo first only if high severity (natural rank sorting by severity then soonest TCA)
  alerts.sort((a, b) => {
    if (a.severityRank !== b.severityRank) return a.severityRank - b.severityRank;
    return a.tcaMs - b.tcaMs;
  });

  const durationMs = Math.round(performance.now() - startedAt);
  self.postMessage({
    type: 'result',
    alerts: alerts.slice(0, 40),
    totalFound: alerts.length,
    screenedCount: primaries.length * secondaries.length,
    durationMs,
    screenedAt: new Date().toISOString(),
  });
};
