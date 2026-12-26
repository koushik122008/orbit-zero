import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSeverity,
  refineCandidateEncounter,
  findDistinctCandidateWindows,
  formatTimeToApproach,
  createDemoThreatForTarget,
} from '../src/services/screeningMath.js';
import {
  getGroupMeta,
  parseGpPayload,
} from '../src/services/orbitCatalog.js';
import {
  saveScreeningRun,
  queryAlertHistory,
  clearAlertHistory,
} from '../src/services/alertHistoryStore.js';

test('synthetic fixture (10*(t - 0.37), 1.5, 0) refines within 0.01s and 0.01km', () => {
  const startMs = Date.UTC(2026, 11, 26, 12, 0, 0);
  const res = refineCandidateEncounter({
    evalPrimary: () => ({ pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } }),
    evalSecondary: (tMs) => {
      const t = (tMs - startMs) / 1000;
      return {
        pos: { x: 10 * (t - 0.37), y: 1.5, z: 0 },
        vel: { x: 10, y: 0, z: 0 },
      };
    },
    winStartMs: startMs,
    winEndMs: startMs + 1000,
    fineStepMs: 1000,
  });

  assert.ok(res, 'Expected refined encounter result');
  const tcaS = (res.tcaMs - startMs) / 1000;
  assert.ok(Math.abs(tcaS - 0.37) <= 0.01, `TCA ${tcaS}s not within 0.01s of 0.37s`);
  assert.ok(
    Math.abs(res.missDistanceKm - 1.5) <= 0.01,
    `Miss ${res.missDistanceKm} km not within 0.01 km of 1.5 km`,
  );
  assert.ok(
    Math.abs(res.relativeSpeedKmS - 10) <= 1e-6,
    `Relative speed ${res.relativeSpeedKmS} should be 10 km/s`,
  );
});

test('exact screening threshold boundaries (5 / 15 / 50 km)', () => {
  assert.equal(getSeverity(0).key, 'high');
  assert.equal(getSeverity(4.999).key, 'high');
  assert.equal(getSeverity(5.0).key, 'medium');
  assert.equal(getSeverity(14.999).key, 'medium');
  assert.equal(getSeverity(15.0).key, 'low');
  assert.equal(getSeverity(50.0).key, 'low');
  assert.equal(getSeverity(50.001).key, 'none');
});

test('preserves two distinct close passes of one pair and ignores gaps', () => {
  const base = Date.UTC(2026, 11, 26, 0, 0, 0);
  const samples = [];
  for (let i = 0; i <= 60; i++) {
    const tMs = base + i * 60000;
    // Pass 1 around i=10 (8 km), gap at i=25..27, Pass 2 around i=45 (12 km)
    if (i >= 25 && i <= 27) {
      samples.push({ tMs, valid: false });
      continue;
    }
    const d1 = Math.abs(i - 10) * 18 + 8;
    const d2 = Math.abs(i - 45) * 18 + 12;
    const d = Math.min(d1, d2);
    samples.push({ tMs, valid: true, rx: d, ry: 0, rz: 0 });
  }

  const windows = findDistinctCandidateWindows(samples, 120, 3 * 60 * 1000);
  assert.equal(windows.length, 2, `Expected 2 distinct passes, got ${windows.length}`);
  assert.ok(Math.abs(windows[0].tMs - (base + 10 * 60000)) <= 60000);
  assert.ok(Math.abs(windows[1].tMs - (base + 45 * 60000)) <= 60000);
});

test('handles zero relative motion & horizon endpoint encounters', () => {
  const startMs = Date.UTC(2026, 11, 26, 0, 0, 0);
  const res = refineCandidateEncounter({
    evalPrimary: () => ({ pos: { x: 7000, y: 0, z: 0 }, vel: { x: 0, y: 7.5, z: 0 } }),
    evalSecondary: () => ({ pos: { x: 7002.2, y: 0, z: 0 }, vel: { x: 0, y: 7.5, z: 0 } }),
    winStartMs: startMs,
    winEndMs: startMs + 5000,
    fineStepMs: 1000,
  });
  assert.ok(res);
  assert.ok(Math.abs(res.missDistanceKm - 2.2) < 1e-6);
  assert.equal(res.relativeSpeedKmS, 0);
});

test('history store retains and retrieves result #41+ and excludes simulated events', async () => {
  await clearAlertHistory();
  const base = Date.now() + 3600 * 1000;
  const alerts = [];
  for (let i = 1; i <= 55; i++) {
    alerts.push({
      id: `real-${i}`,
      runId: 'run-test-55',
      primaryId: '25544',
      primaryName: 'ISS (ZARYA)',
      secondaryId: `DEB-${i}`,
      secondaryName: `FRAG-${i}`,
      isSimulated: false,
      severity: i <= 5 ? 'high' : i <= 20 ? 'medium' : 'low',
      severityRank: i <= 5 ? 0 : i <= 20 ? 1 : 2,
      missDistanceKm: i * 0.8,
      tcaMs: base + i * 60000,
    });
  }
  // Simulated alert must NOT pollute real history
  alerts.push({
    id: 'sim-excluded-1',
    runId: 'run-test-55',
    primaryId: 'SIM-USER-CRAFT',
    primaryName: 'OrbitZero-1',
    secondaryId: 'DEMO-THREAT-SIM',
    secondaryName: 'DEMO-THREAT-SIM',
    isSimulated: true,
    severity: 'high',
    severityRank: 0,
    missDistanceKm: 1.5,
    tcaMs: base + 1000,
  });

  await saveScreeningRun({ runId: 'run-test-55', screenedAt: new Date().toISOString() }, alerts);
  const page2 = await queryAlertHistory({ page: 2, pageSize: 25, sortBy: 'tca', sortDir: 'asc' });
  assert.equal(page2.total, 55, 'Should retain all 55 real alerts and exclude simulated event');
  assert.equal(page2.items.length, 25);
  assert.equal(page2.items[15].id, 'real-41', 'Result #41 must be retrievable');

  const page3 = await queryAlertHistory({ page: 3, pageSize: 25, sortBy: 'tca', sortDir: 'asc' });
  assert.equal(page3.items.length, 5);
  await clearAlertHistory();
});

test('past encounters never show "now"', () => {
  const now = Date.UTC(2026, 11, 26, 12, 0, 0);
  const label = formatTimeToApproach(now - 90 * 1000, now);
  assert.match(label, /passed/i);
  assert.doesNotMatch(label, /\bnow\b/i);
});

test('active satellite groups remain classified as satellites and deduplicate by NORAD ID', () => {
  assert.equal(getGroupMeta('weather').type, 'satellite');
  assert.equal(getGroupMeta('gps-ops').type, 'satellite');
  assert.equal(getGroupMeta('fengyun-1c-debris').type, 'debris');

  const sampleSat = {
    OBJECT_NAME: 'NOAA 20',
    OBJECT_ID: '2017-073A',
    EPOCH: '2026-12-25T16:51:43.133184',
    MEAN_MOTION: 14.19,
    ECCENTRICITY: 0.00018,
    INCLINATION: 98.7,
    RA_OF_ASC_NODE: 10,
    ARG_OF_PERICENTER: 20,
    MEAN_ANOMALY: 30,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: 'U',
    NORAD_CAT_ID: 43013,
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 45000,
    BSTAR: 0.00001,
    MEAN_MOTION_DOT: 0,
    MEAN_MOTION_DDOT: 0,
  };

  const parsed = parseGpPayload({
    source: 'Test',
    fetchedAt: '2026-12-26T00:00:00Z',
    groups: {
      weather: [sampleSat],
      active: [sampleSat],
      bad: [{ OBJECT_NAME: 'BROKEN' }],
    },
  });

  assert.equal(parsed.counts.satellites, 1);
  assert.equal(parsed.counts.debris, 0);
  assert.equal(parsed.duplicateMerges, 1);
  assert.deepEqual(parsed.objects[0].groups, ['weather', 'active']);
  assert.ok(parsed.excludedRecords.length >= 1);
});

test('demo threat builder is deterministic with identical inputs', () => {
  const tcaMs = Date.UTC(2026, 11, 26, 12, 15, 0);
  const a = createDemoThreatForTarget({
    targetName: 'OrbitZero-1',
    targetId: 'SIM-USER-CRAFT',
    posKm: { x: 6871, y: 0, z: 0 },
    velKm: { x: 0, y: 5.4, z: 5.4 },
    tcaMs,
  });
  const b = createDemoThreatForTarget({
    targetName: 'OrbitZero-1',
    targetId: 'SIM-USER-CRAFT',
    posKm: { x: 6871, y: 0, z: 0 },
    velKm: { x: 0, y: 5.4, z: 5.4 },
    tcaMs,
  });
  assert.deepEqual(a, b);
  assert.equal(a.isSimulated, true);
});
