import * as satellite from 'satellite.js';
import { EARTH_RADIUS_KM } from '../services/launchSimulation.js';
import { getGroupMeta, parseEpochMs } from '../services/orbitCatalog.js';
import {
  SCREENING_WINDOW_S,
  COARSE_STEP_S,
  FINE_HALF_WINDOW_S,
  FINE_STEP_S,
  COARSE_THRESHOLD_KM,
  RADIAL_PAD_KM,
  NUMERICAL_TOLERANCE_S,
  NUMERICAL_TOLERANCE_KM,
  normalizeThresholds,
  getSeverity,
  buildSeverityReason,
  getSatrecRadialBoundsKm,
  findDistinctCandidateWindows,
  refineCandidateEncounter,
  evaluateSimulatedMissionStateEci,
  evaluateDemoThreatStateEci,
} from '../services/screeningMath.js';

function evalStateAtMs(meta, tMs) {
  if (meta.kind === 'simulated') {
    return evaluateSimulatedMissionStateEci(meta.config, tMs);
  }
  if (meta.kind === 'demo') {
    return evaluateDemoThreatStateEci(meta.threat, tMs);
  }
  if (meta.satrec) {
    try {
      const pv = satellite.propagate(meta.satrec, new Date(tMs));
      const p = pv?.position;
      if (p && typeof p !== 'boolean' && Number.isFinite(p.x)) {
        const v = pv?.velocity;
        const vel =
          v && typeof v !== 'boolean' && Number.isFinite(v.x) ? v : null;
        return { pos: p, vel };
      }
    } catch {
      return null;
    }
  }
  return null;
}

function buildPrimaryEntry(meta, startMs, numSteps) {
  const coords = new Float64Array(numSteps * 3);
  const valid = new Uint8Array(numSteps);
  let rMin = Infinity;
  let rMax = -Infinity;
  let validCount = 0;

  for (let i = 0; i < numSteps; i++) {
    const tMs = startMs + i * COARSE_STEP_S * 1000;
    const st = evalStateAtMs(meta, tMs);
    if (st?.pos) {
      coords[i * 3] = st.pos.x;
      coords[i * 3 + 1] = st.pos.y;
      coords[i * 3 + 2] = st.pos.z;
      valid[i] = 1;
      validCount += 1;
      const r = Math.hypot(st.pos.x, st.pos.y, st.pos.z);
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
    }
  }

  return { meta, coords, valid, validCount, rMin, rMax };
}

self.onmessage = (event) => {
  const {
    runId = `run-${Date.now()}`,
    startMs = Date.now(),
    windowS = SCREENING_WINDOW_S,
    rawGroups,
    simulatedMission = null,
    demoThreat = null,
    monitoredIds = null,
    thresholds: rawThresholds = null,
    catalogFetchedAt = null,
  } = event.data ?? {};

  const startedAt = performance.now();
  const thresholds = normalizeThresholds(rawThresholds);
  const endMs = startMs + windowS * 1000;

  if (!rawGroups || typeof rawGroups !== 'object') {
    self.postMessage({
      type: 'result',
      runId,
      status: 'error',
      error: 'Missing or invalid GP JSON group payload.',
      alerts: [],
      totalFound: 0,
      screenedCount: 0,
      excludedCount: 0,
      coveragePct: 0,
      durationMs: 0,
      screenedAt: new Date().toISOString(),
    });
    return;
  }

  try {
    const numSteps = Math.floor(windowS / COARSE_STEP_S) + 1;
    const monitoredSet =
      Array.isArray(monitoredIds) && monitoredIds.length > 0
        ? new Set(monitoredIds.map(String))
        : null;

    // Deduplicate by NORAD_CAT_ID with EXPLICIT object types (never treating active groups as debris!)
    const byId = new Map();
    let excludedCount = 0;

    for (const [groupKey, records] of Object.entries(rawGroups)) {
      if (!Array.isArray(records)) continue;
      const groupMeta = getGroupMeta(groupKey);

      for (const record of records) {
        if (!record || typeof record !== 'object' || record.NORAD_CAT_ID == null || !record.OBJECT_NAME) {
          excludedCount += 1;
          continue;
        }

        let satrec = null;
        try {
          satrec = satellite.json2satrec(record);
        } catch {
          excludedCount += 1;
          continue;
        }
        if (!satrec) {
          excludedCount += 1;
          continue;
        }
        const bounds = getSatrecRadialBoundsKm(satrec);
        if (!bounds) {
          excludedCount += 1;
          continue;
        }

        const id = String(record.NORAD_CAT_ID);
        const name = String(record.OBJECT_NAME).trim();
        const explicitType =
          groupMeta.type === 'debris'
            ? 'debris'
            : /\bDEB\b/i.test(name) && groupKey !== 'stations'
              ? 'debris'
              : groupMeta.type;

        const existing = byId.get(id);
        if (existing) {
          if (!existing.groups.includes(groupKey)) existing.groups.push(groupKey);
          if (existing.type !== 'satellite' && explicitType === 'satellite') {
            existing.type = 'satellite';
          }
          continue;
        }

        byId.set(id, {
          id,
          noradId: record.NORAD_CAT_ID,
          name,
          kind: 'real',
          type: explicitType,
          group: groupKey,
          groups: [groupKey],
          epochIso: record.EPOCH ?? null,
          epochMs: parseEpochMs(record.EPOCH),
          source: 'CelesTrak GP JSON (SGP4)',
          satrec,
          rMin: bounds.rMin,
          rMax: bounds.rMax,
          isSimulated: false,
        });
      }
    }

    const satelliteEntries = [];
    const debrisEntries = [];
    for (const entry of byId.values()) {
      if (entry.type === 'satellite') {
        if (!monitoredSet || monitoredSet.has(entry.id)) {
          satelliteEntries.push(entry);
        }
      } else {
        debrisEntries.push(entry);
      }
    }

    // Build primaries list: user simulated craft (if launched) + monitored satellites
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
            groups: ['simulated-launch'],
            epochIso: simulatedMission.launchEpochMs
              ? new Date(simulatedMission.launchEpochMs).toISOString()
              : null,
            epochMs: simulatedMission.launchEpochMs ?? startMs,
            source: 'Simplified Orbit Simulator (SIMULATED)',
            config: simulatedMission,
            isSimulated: true,
          },
          startMs,
          numSteps,
        ),
      );
    }

    for (const sat of satelliteEntries) {
      primaries.push(buildPrimaryEntry(sat, startMs, numSteps));
    }

    // Build secondaries list: optional demo threat + all debris + satellites (when screening sim craft)
    const secondaries = [];
    if (demoThreat) {
      secondaries.push({
        id: demoThreat.id,
        noradId: demoThreat.noradId,
        name: demoThreat.name,
        kind: 'demo',
        type: 'debris',
        group: 'demo-simulated',
        groups: ['demo-simulated'],
        epochIso: new Date(demoThreat.tcaMs).toISOString(),
        epochMs: demoThreat.tcaMs,
        source: 'Deterministic Demo Threat (SIMULATED)',
        threat: demoThreat,
        rMin: demoThreat.radiusKm - 5,
        rMax: demoThreat.radiusKm + 5,
        isSimulated: true,
      });
    }

    if (simulatedMission) {
      for (const sat of satelliteEntries) {
        secondaries.push(sat);
      }
    }

    for (const deb of debrisEntries) {
      secondaries.push(deb);
    }

    const alerts = [];
    const seenEncounterKeys = new Set();
    const totalSecondaries = secondaries.length;
    const reportEvery = Math.max(180, Math.floor(totalSecondaries / 10));
    let pairComparisons = 0;

    for (let sIdx = 0; sIdx < totalSecondaries; sIdx++) {
      const sec = secondaries[sIdx];

      if (sIdx % reportEvery === 0) {
        self.postMessage({
          type: 'progress',
          runId,
          done: sIdx,
          total: totalSecondaries,
        });
      }

      const candidatePrimaries = [];
      for (let pIdx = 0; pIdx < primaries.length; pIdx++) {
        const prim = primaries[pIdx];
        if (!Number.isFinite(prim.rMin) || prim.validCount === 0) continue;
        if (prim.meta.id === sec.id) continue;
        // Real satellites are screened against debris & demo threats (avoid N^2 active-active noise unless sim craft)
        if (prim.meta.kind === 'real' && sec.kind === 'real' && sec.type === 'satellite') {
          continue;
        }
        const pairKey =
          prim.meta.id < sec.id
            ? `${prim.meta.id}::${sec.id}`
            : `${sec.id}::${prim.meta.id}`;
        if (seenEncounterKeys.has(pairKey)) continue;
        if (
          sec.rMax + RADIAL_PAD_KM >= prim.rMin &&
          sec.rMin - RADIAL_PAD_KM <= prim.rMax
        ) {
          candidatePrimaries.push({ prim, pairKey });
        }
      }

      if (candidatePrimaries.length === 0) continue;
      pairComparisons += candidatePrimaries.length;

      const sampleLists = candidatePrimaries.map(() => []);
      for (let step = 0; step < numSteps; step++) {
        const tMs = startMs + step * COARSE_STEP_S * 1000;
        const secState = evalStateAtMs(sec, tMs);

        for (let c = 0; c < candidatePrimaries.length; c++) {
          const { prim } = candidatePrimaries[c];
          if (!secState?.pos || !prim.valid[step]) {
            sampleLists[c].push({ tMs, valid: false });
            continue;
          }
          sampleLists[c].push({
            tMs,
            valid: true,
            rx: secState.pos.x - prim.coords[step * 3],
            ry: secState.pos.y - prim.coords[step * 3 + 1],
            rz: secState.pos.z - prim.coords[step * 3 + 2],
          });
        }
      }

      for (let c = 0; c < candidatePrimaries.length; c++) {
        const { prim, pairKey } = candidatePrimaries[c];
        const windows = findDistinctCandidateWindows(
          sampleLists[c],
          COARSE_THRESHOLD_KM,
          3 * 60 * 1000,
        );
        if (windows.length === 0) continue;

        for (const win of windows) {
          const centerMs = Math.round(win.tMs / 1000) * 1000;
          const winStartMs = Math.max(startMs, centerMs - FINE_HALF_WINDOW_S * 1000);
          const winEndMs = Math.min(endMs, centerMs + FINE_HALF_WINDOW_S * 1000);

          const refined = refineCandidateEncounter({
            evalPrimary: (t) => evalStateAtMs(prim.meta, t),
            evalSecondary: (t) => evalStateAtMs(sec, t),
            winStartMs,
            winEndMs,
            fineStepMs: FINE_STEP_S * 1000,
          });

          if (!refined || refined.missDistanceKm > thresholds.lowMaxKm) continue;

          const severity = getSeverity(refined.missDistanceKm, thresholds);
          if (severity.key === 'none') continue;

          const encBucket = Math.round(refined.tcaMs / 30000);
          const encKey = `${pairKey}__${encBucket}`;
          if (seenEncounterKeys.has(encKey)) continue;
          seenEncounterKeys.add(encKey);

          const isSimulated = Boolean(prim.meta.isSimulated || sec.isSimulated);
          const altKm =
            Math.hypot(
              refined.primaryPosKm.x,
              refined.primaryPosKm.y,
              refined.primaryPosKm.z,
            ) - EARTH_RADIUS_KM;

          const primaryAgeHours = prim.meta.epochMs
            ? Number(((refined.tcaMs - prim.meta.epochMs) / 3600000).toFixed(1))
            : null;
          const secondaryAgeHours = sec.epochMs
            ? Number(((refined.tcaMs - sec.epochMs) / 3600000).toFixed(1))
            : null;

          alerts.push({
            id: `${prim.meta.id}__${sec.id}__${Math.round(refined.tcaMs / 1000)}`,
            runId,
            primaryId: prim.meta.id,
            primaryName: prim.meta.name,
            primaryKind: prim.meta.kind,
            primaryType: prim.meta.type,
            primarySource: prim.meta.source,
            primaryEpochIso: prim.meta.epochIso,
            primaryAgeHours,
            primaryIsSimulated: Boolean(prim.meta.isSimulated),
            secondaryId: sec.id,
            secondaryName: sec.name,
            secondaryKind: sec.kind,
            secondaryType: sec.type,
            secondaryGroup: sec.group,
            secondarySource: sec.source,
            secondaryEpochIso: sec.epochIso,
            secondaryAgeHours,
            secondaryIsSimulated: Boolean(sec.isSimulated),
            isSimulated,
            tcaMs: refined.tcaMs,
            missDistanceKm: refined.missDistanceKm,
            relativeSpeedKmS: refined.relativeSpeedKmS,
            altitudeKm: altKm,
            severity: severity.key,
            severityLabel: severity.label,
            severityColor: severity.color,
            severityRank: severity.rank,
            severityReason: buildSeverityReason(refined.missDistanceKm, thresholds),
            probabilityStatus: 'Insufficient data',
            probabilityReason:
              'Collision probability requires compatible state covariance/uncertainty, object sizes (hard-body radius), a documented Pc method, and independent validation.',
            numericalToleranceS: NUMERICAL_TOLERANCE_S,
            numericalToleranceKm: NUMERICAL_TOLERANCE_KM,
            windowStartMs: startMs,
            windowEndMs: endMs,
            primaryTcaEciKm: refined.primaryPosKm,
            secondaryTcaEciKm: refined.secondaryPosKm,
            primaryVelKmS: refined.primaryVelKmS,
            secondaryVelKmS: refined.secondaryVelKmS,
          });
        }
      }
    }

    alerts.sort((a, b) => {
      if (a.severityRank !== b.severityRank) return a.severityRank - b.severityRank;
      return a.tcaMs - b.tcaMs;
    });

    const totalPossible = byId.size + excludedCount;
    const coveragePct =
      totalPossible > 0 ? Number(((byId.size / totalPossible) * 100).toFixed(1)) : 0;
    const durationMs = Math.round(performance.now() - startedAt);

    // NO 40-result truncation: return ALL alerts
    self.postMessage({
      type: 'result',
      runId,
      status: excludedCount > 0 ? 'complete' : 'complete',
      alerts,
      totalFound: alerts.length,
      monitoredCount: satelliteEntries.length + (simulatedMission ? 1 : 0),
      debrisCount: debrisEntries.length,
      pairComparisons,
      screenedCount: primaries.length * secondaries.length,
      excludedCount,
      coveragePct,
      thresholds,
      windowStartMs: startMs,
      windowEndMs: endMs,
      catalogFetchedAt,
      durationMs,
      screenedAt: new Date().toISOString(),
    });
  } catch (err) {
    self.postMessage({
      type: 'result',
      runId,
      status: 'error',
      error: err instanceof Error ? err.message : 'Screening worker execution failed.',
      alerts: [],
      totalFound: 0,
      screenedCount: 0,
      excludedCount: 0,
      coveragePct: 0,
      durationMs: Math.round(performance.now() - startedAt),
      screenedAt: new Date().toISOString(),
    });
  }
};
