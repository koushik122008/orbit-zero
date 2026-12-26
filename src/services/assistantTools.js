import { computeObjectSnapshot } from './orbitCatalog.js';
import { countObjectsInAltitudeRange } from './debrisAnalytics.js';
import { formatUtcIso } from './timeFormat.js';

export const QUICK_QUESTIONS = [
  'Where is the ISS now?',
  'Which monitored pair passes closest in the next 24 hours?',
  'How many tracked fragments are between 750 and 850 km?',
  'Why did this alert appear?',
  'What changed between A and B?',
];

/**
 * Deterministic read-only offline query engine grounded directly in application state
 * and calculations. Never invents values, never mutates missions, never sends alerts.
 */
export function runOfflineAssistantQuery(
  question,
  { catalog = null, alerts = [], selectedAlert = null, whatIf = null, timeMs = Date.now(), screeningState = {} } = {},
) {
  const q = String(question || '').trim();
  const lower = q.toLowerCase();
  const sampledAtUtc = formatUtcIso(timeMs);

  // 1. "Where is the ISS now?" (or general object lookup)
  if (lower.includes('iss') || lower.includes('zarya') || lower.includes('where is')) {
    const iss =
      catalog?.objects?.find((o) => o.id === '25544') ??
      catalog?.objects?.find((o) => /iss|zarya/i.test(o.name));
    if (!iss) {
      return {
        mode: 'offline-deterministic',
        answer: 'ISS (NORAD 25544) is not available in the currently loaded catalog snapshot.',
        evidence: { source: catalog?.source ?? 'Unavailable', sampledAtUtc, scope: 'catalog', isSimulated: false },
        link: { target: 'satellites', label: 'Open Satellites table' },
      };
    }
    const snap = computeObjectSnapshot(iss, new Date(timeMs));
    if (!snap) {
      return {
        mode: 'offline-deterministic',
        answer: `Could not propagate ${iss.name} (${iss.id}) at ${sampledAtUtc}.`,
        evidence: { source: 'SGP4 propagation', sampledAtUtc, scope: iss.id, isSimulated: false },
        link: { target: 'satellites', label: 'Inspect Satellites' },
      };
    }
    const latDir = snap.latDeg >= 0 ? 'N' : 'S';
    const lonDir = snap.lonDeg >= 0 ? 'E' : 'W';
    return {
      mode: 'offline-deterministic',
      answer: `${snap.name} (NORAD ${snap.noradId}) is at ${Math.abs(snap.latDeg).toFixed(2)}° ${latDir}, ${Math.abs(snap.lonDeg).toFixed(2)}° ${lonDir}, altitude ${snap.altitudeKm.toFixed(1)} km, speed ${snap.speedKmS != null ? `${snap.speedKmS.toFixed(2)} km/s` : 'unavailable'}. Element epoch age: ${snap.dataAge}.`,
      evidence: {
        source: snap.source,
        sampledAtUtc,
        epochIso: snap.epochIso,
        scope: `NORAD ${snap.noradId}`,
        isSimulated: false,
      },
      link: { target: 'analytics', label: 'Open ground track' },
    };
  }

  // 2. "Which monitored pair passes closest in the next 24 hours?"
  if (lower.includes('closest') || lower.includes('24 hour') || lower.includes('monitored pair')) {
    if (screeningState?.status === 'running') {
      return {
        mode: 'offline-deterministic',
        answer: 'A 24-hour screening scan is still running. Wait for completion before reading the closest pass.',
        evidence: { source: 'Screening worker', sampledAtUtc, scope: 'running', isSimulated: false },
        link: { target: 'dashboard', label: 'View Dashboard' },
      };
    }
    if (screeningState?.status === 'error') {
      return {
        mode: 'offline-deterministic',
        answer: `Closest-pass data is unavailable because screening failed: ${screeningState.error || 'unknown error'}.`,
        evidence: { source: 'Screening worker', sampledAtUtc, scope: 'error', isSimulated: false },
        link: { target: 'dashboard', label: 'View Alerts panel' },
      };
    }
    if (!alerts || alerts.length === 0) {
      return {
        mode: 'offline-deterministic',
        answer: 'No screened pair passed within the 50 km alert threshold during the latest completed 24-hour run.',
        evidence: {
          source: 'Screening worker',
          sampledAtUtc,
          runId: screeningState?.runId ?? null,
          scope: `${screeningState?.monitoredCount ?? 0} monitored vs ${screeningState?.debrisCount ?? 0} debris`,
          isSimulated: false,
        },
        link: { target: 'dashboard', label: 'Open Dashboard' },
      };
    }
    const closest = [...alerts].sort((a, b) => a.missDistanceKm - b.missDistanceKm)[0];
    return {
      mode: 'offline-deterministic',
      answer: `Closest screened pass: ${closest.primaryName} (${closest.primaryId}) ↔ ${closest.secondaryName} (${closest.secondaryId}) at ${closest.missDistanceKm.toFixed(3)} km separation on ${formatUtcIso(closest.tcaMs)} (${closest.severityLabel} band${closest.isSimulated ? ', SIMULATED' : ''}). Collision probability: ${closest.probabilityStatus || 'Insufficient data'}.`,
      evidence: {
        source: closest.isSimulated ? 'Simplified simulator + demo threat (SIMULATED)' : 'CelesTrak GP JSON (SGP4 screening)',
        sampledAtUtc,
        runId: closest.runId ?? screeningState?.runId ?? null,
        scope: '24-hour screening window',
        isSimulated: Boolean(closest.isSimulated),
      },
      link: { target: 'encounter', alertId: closest.id, label: 'Open Encounter Workspace' },
    };
  }

  // 3. "How many tracked fragments are between X and Y km?"
  const rangeMatch = q.match(/(\d{3,4})\s*(?:km)?\s*(?:and|to|-|–)\s*(\d{3,4})/i);
  if (lower.includes('how many') || lower.includes('fragment') || lower.includes('debris') || rangeMatch) {
    const minAlt = rangeMatch ? Math.min(Number(rangeMatch[1]), Number(rangeMatch[2])) : 750;
    const maxAlt = rangeMatch ? Math.max(Number(rangeMatch[1]), Number(rangeMatch[2])) : 850;
    const res = countObjectsInAltitudeRange({
      catalog,
      dateMs: timeMs,
      minAltKm: minAlt,
      maxAltKm: maxAlt,
      typeFilter: 'debris',
    });
    return {
      mode: 'offline-deterministic',
      answer: `There are ${res.count.toLocaleString('en-US')} tracked debris fragments between ${minAlt} and ${maxAlt} km altitude at ${sampledAtUtc} (checked ${res.totalChecked.toLocaleString('en-US')} catalog debris records; ${res.excluded} excluded due to invalid/decayed propagation).`,
      evidence: {
        source: catalog?.source ?? 'CelesTrak GP JSON',
        sampledAtUtc,
        scope: `${minAlt}–${maxAlt} km (debris only)`,
        isSimulated: false,
      },
      link: { target: 'analytics', label: 'Open Density & Heatmap' },
    };
  }

  // 4. "Why did this alert appear?"
  if (/\bwhy did (this|the) alert\b|\balert appear\b|\bexplain (this|the) alert\b/i.test(lower)) {
    const target = selectedAlert ?? alerts[0] ?? null;
    if (!target) {
      return {
        mode: 'offline-deterministic',
        answer: 'No alert is currently selected or active. Select an alert on the Main Dashboard or stage a SIMULATED demo threat to inspect its screening rationale.',
        evidence: { source: 'Screening engine', sampledAtUtc, scope: 'none', isSimulated: false },
        link: { target: 'dashboard', label: 'Open Main Dashboard' },
      };
    }
    return {
      mode: 'offline-deterministic',
      answer: `${target.primaryName} ↔ ${target.secondaryName} triggered a ${target.severityLabel} screening alert${target.isSimulated ? ' [SIMULATED]' : ''}: ${target.severityReason} Relative speed at TCA: ${Number.isFinite(target.relativeSpeedKmS) ? `${target.relativeSpeedKmS.toFixed(2)} km/s` : 'unavailable'}. Collision probability is marked "${target.probabilityStatus || 'Insufficient data'}" because covariance and object dimensions are not included in GP JSON.`,
      evidence: {
        source: target.isSimulated ? 'Deterministic demo threat (SIMULATED)' : 'CelesTrak GP JSON (SGP4)',
        sampledAtUtc,
        runId: target.runId ?? null,
        scope: 'Screening threshold band',
        isSimulated: Boolean(target.isSimulated),
      },
      link: { target: 'encounter', alertId: target.id, label: 'Open Encounter Replay' },
    };
  }

  // 5. "What changed between A and B?"
  if (lower.includes('changed') || lower.includes('a and b') || lower.includes('what-if') || lower.includes('scenario')) {
    if (!whatIf?.resultA?.valid || !whatIf?.resultB?.valid) {
      return {
        mode: 'offline-deterministic',
        answer: 'Open the What-if Lab first to run Baseline A and Scenario B against the same frozen reference threat and snapshot.',
        evidence: { source: 'What-if Lab (SIMULATED)', sampledAtUtc, scope: 'unavailable', isSimulated: true },
        link: { target: 'what-if', label: 'Open What-if Lab' },
      };
    }
    const { scenarioA, scenarioB, resultA, resultB, newPassesInB, deltaV } = whatIf;
    const sepA = resultA.minSeparationKm != null ? resultA.minSeparationKm.toFixed(2) : 'N/A';
    const sepB = resultB.minSeparationKm != null ? resultB.minSeparationKm.toFixed(2) : 'N/A';
    const dvText = deltaV?.available
      ? `Idealized transfer Δv: ${deltaV.totalDvMS} m/s (~${deltaV.propellantKg} kg propellant at Isp ${deltaV.ispSec} s).`
      : 'Transfer Δv unavailable (alternative launch site or launch time).';
    return {
      mode: 'offline-deterministic',
      answer: `Comparing "${scenarioA.name}" (${scenarioA.altitudeKm} km, ${scenarioA.inclinationDeg}°) vs "${scenarioB.name}" (${scenarioB.altitudeKm} km, ${scenarioB.inclinationDeg}°): min separation moved from ${sepA} km to ${sepB} km; passes ≤50 km changed from ${resultA.passCount} to ${resultB.passCount} (${newPassesInB.length} new pass(es) flagged in B). ${dvText} [SIMULATED]`,
      evidence: {
        source: 'What-if Engine (SIMULATED)',
        sampledAtUtc,
        scope: 'Fixed reference threat + catalog snapshot',
        isSimulated: true,
      },
      link: { target: 'what-if', label: 'Inspect What-if comparison' },
    };
  }

  return {
    mode: 'offline-deterministic',
    answer:
      'In offline deterministic mode, I can answer: (1) Where is the ISS now? (2) Which monitored pair passes closest in the next 24 hours? (3) How many tracked fragments are between 750 and 850 km? (4) Why did this alert appear? (5) What changed between A and B? Connect the optional server-side Amazon Bedrock adapter for open-ended natural-language explanations.',
    evidence: { source: 'Local deterministic router', sampledAtUtc, scope: 'read-only', isSimulated: false },
    link: null,
  };
}

/**
 * Transparent statistical anomaly baseline across archived GP snapshots.
 * Strictly separated from physical screening bands; discloses single-snapshot limits.
 */
export function detectSnapshotAnomalies(snapshots = []) {
  if (!Array.isArray(snapshots) || snapshots.length < 2) {
    return {
      status: 'insufficient-history',
      anomalies: [],
      note: 'At least 2 archived GP snapshots are required for a statistical baseline. No anomaly trend is inferred from a single snapshot.',
    };
  }

  const ordered = [...snapshots].sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));
  const latest = ordered[ordered.length - 1];
  const prev = ordered.slice(0, -1);
  const counts = prev.map((s) => Number(s.totalRecords) || 0);
  const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
  const variance = counts.reduce((s, c) => s + (c - mean) ** 2, 0) / counts.length;
  const std = Math.sqrt(variance);
  const diff = (Number(latest.totalRecords) || 0) - mean;
  const pctChange = mean > 0 ? (diff / mean) * 100 : 0;

  const anomalies = [];
  if (Math.abs(pctChange) >= 5 || (std > 0 && Math.abs(diff / std) >= 2.5)) {
    anomalies.push({
      metric: 'Total catalog record count',
      latestValue: latest.totalRecords,
      baselineMean: Number(mean.toFixed(1)),
      pctChange: Number(pctChange.toFixed(2)),
      explanation: latest.hasPartialError
        ? 'Shift coincides with a partial group refresh error — check catalog coverage before interpreting.'
        : 'Statistically notable count change relative to prior archived snapshots.',
    });
  }

  return {
    status: 'ok',
    baselineCount: prev.length,
    anomalies,
    note: 'Transparent mean/percentage baseline separated from physical screening thresholds.',
  };
}
