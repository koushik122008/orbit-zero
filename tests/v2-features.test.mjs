import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SRIHARIKOTA_PRESET,
  evaluateScenarioScreening,
  estimateTransferDeltaV,
} from '../src/services/whatIfEngine.js';
import {
  createDemoThreatForTarget,
  evaluateSimulatedMissionStateEci,
} from '../src/services/screeningMath.js';
import { createLaunchConfig, getLaunchSiteById } from '../src/services/launchSimulation.js';
import {
  buildAltitudeShellBins,
  computeCommsFootprint,
  computeGroundTrackSegments,
  isObjectInEarthShadow,
} from '../src/services/debrisAnalytics.js';
import {
  parseGpPayload,
  computeObjectSnapshot,
} from '../src/services/orbitCatalog.js';
import {
  detectSnapshotAnomalies,
} from '../src/services/assistantTools.js';
import {
  createDynamoRepository,
  createNotificationAdapter,
  createBedrockAdapter,
  createS3SnapshotAdapter,
} from '../server/adapters/awsAdapters.mjs';

const rawGp = JSON.parse(fs.readFileSync(new URL('../public/data/gp-cache.json', import.meta.url), 'utf8'));
const catalog = parseGpPayload(rawGp);

test('independent physical bounds check on cached ISS (NORAD 25544)', () => {
  const iss = catalog.objects.find((o) => o.id === '25544');
  assert.ok(iss, 'ISS must exist in cached catalog');
  const snap = computeObjectSnapshot(iss, new Date(rawGp.fetchedAt));
  assert.ok(snap, 'ISS must propagate cleanly');
  assert.ok(snap.altitudeKm >= 360 && snap.altitudeKm <= 460, `ISS altitude ${snap.altitudeKm} km out of LEO bounds`);
  assert.ok(snap.speedKmS >= 7.5 && snap.speedKmS <= 7.8, `ISS speed ${snap.speedKmS} km/s out of LEO bounds`);
  assert.ok(Math.abs(snap.inclinationDeg - 51.6) < 0.5, `ISS inclination ${snap.inclinationDeg}° unexpected`);
  assert.ok(snap.periodMin >= 90 && snap.periodMin <= 95, `ISS period ${snap.periodMin} min unexpected`);
});

test('What-if identical scenarios produce identical results and impossible inclination is rejected', () => {
  const baseEpochMs = Date.parse(rawGp.fetchedAt);
  const siteA = getLaunchSiteById(SRIHARIKOTA_PRESET.siteId);
  const cfgA = {
    ...createLaunchConfig({
      name: SRIHARIKOTA_PRESET.name,
      site: siteA,
      altitudeKm: SRIHARIKOTA_PRESET.altitudeKm,
      inclinationDeg: SRIHARIKOTA_PRESET.inclinationDeg,
      gmst0: 0,
    }),
    launchEpochMs: baseEpochMs,
  };
  const tcaMs = baseEpochMs + 15 * 60 * 1000;
  const st = evaluateSimulatedMissionStateEci(cfgA, tcaMs);
  const fixedThreat = createDemoThreatForTarget({
    targetName: 'A',
    targetId: 'A',
    posKm: st.pos,
    velKm: st.vel,
    tcaMs,
  });

  const r1 = evaluateScenarioScreening({
    scenario: SRIHARIKOTA_PRESET,
    baseEpochMs,
    catalog: { objects: [] },
    fixedThreat,
  });
  const r2 = evaluateScenarioScreening({
    scenario: SRIHARIKOTA_PRESET,
    baseEpochMs,
    catalog: { objects: [] },
    fixedThreat,
  });
  assert.equal(r1.valid, true);
  assert.equal(r1.minSeparationKm, r2.minSeparationKm);
  assert.equal(r1.passCount, r2.passCount);

  // Inclination below Sriharikota latitude (~13.7°) must be rejected
  const invalid = evaluateScenarioScreening({
    scenario: { ...SRIHARIKOTA_PRESET, inclinationDeg: 5 },
    baseEpochMs,
    catalog: { objects: [] },
    fixedThreat,
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.inclinationDeg);
});

test('delta-v estimator distinguishes alternative launches from in-orbit transfers', () => {
  const inOrbit = estimateTransferDeltaV({
    altAKm: 500,
    incADeg: 45,
    altBKm: 550,
    incBDeg: 45,
    siteAId: 'sriharikota',
    siteBId: 'sriharikota',
    spacecraftMassKg: 500,
    ispSec: 300,
  });
  assert.equal(inOrbit.available, true);
  assert.ok(inOrbit.totalDvMS > 20 && inOrbit.totalDvMS < 40);
  assert.ok(inOrbit.propellantKg > 0);

  const altLaunch = estimateTransferDeltaV({
    altAKm: 500,
    incADeg: 45,
    altBKm: 550,
    incBDeg: 45,
    siteAId: 'sriharikota',
    siteBId: 'kourou',
  });
  assert.equal(altLaunch.available, false);
  assert.equal(altLaunch.mode, 'alternative-launch');
});

test('altitude shell density bins reconcile exactly with valid filtered catalog records', () => {
  const res = buildAltitudeShellBins({
    catalog,
    dateMs: Date.parse(rawGp.fetchedAt),
    binSizeKm: 100,
    minAltKm: 200,
    maxAltKm: 2000,
  });
  assert.equal(res.reconciled, true);
  const binSum = res.bins.reduce((s, b) => s + b.count, 0);
  assert.equal(binSum + res.outOfRangeCount, res.validCount);
  assert.ok(res.validCount > 2500);
});

test('ground track splits cleanly at antimeridian and comms footprint/eclipse math behave', () => {
  const iss = catalog.objects.find((o) => o.id === '25544');
  const segs = computeGroundTrackSegments({
    satrec: iss.satrec,
    centerMs: Date.parse(rawGp.fetchedAt),
    durationMin: 180,
    stepSec: 25,
  });
  assert.ok(segs.length >= 2, 'Expected date-line breaks over 180 min');
  for (const seg of segs) {
    for (let i = 1; i < seg.length; i++) {
      assert.ok(Math.abs(seg[i].lon - seg[i - 1].lon) <= 180);
    }
  }

  const fp = computeCommsFootprint(500, 10);
  assert.ok(fp.halfAngleDeg > 10 && fp.halfAngleDeg < 25);
  assert.equal(isObjectInEarthShadow({ x: -7000, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }), true);
  assert.equal(isObjectInEarthShadow({ x: 7000, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }), false);
});

test('anomaly baseline refuses to invent a trend from a single snapshot', () => {
  const single = detectSnapshotAnomalies([{ capturedAt: '2026-12-26T00:00:00Z', totalRecords: 2700 }]);
  assert.equal(single.status, 'insufficient-history');
  assert.equal(single.anomalies.length, 0);
});

test('AWS adapters enforce ownership isolation, notification exclusions, and duplicate suppression', async () => {
  const shared = new Map();
  const alice = createDynamoRepository({ userId: 'alice', store: shared });
  const bob = createDynamoRepository({ userId: 'bob', store: shared });

  alice.put('watchlist', 'w1', { noradId: '25544' });
  assert.ok(alice.get('watchlist', 'w1'));
  assert.equal(bob.get('watchlist', 'w1'), null, 'Bob must never read Alice private data');
  assert.equal(bob.delete('watchlist', 'w1'), false);

  const now = Date.UTC(2026, 11, 26, 12, 0, 0);
  const notifier = createNotificationAdapter({ nowMs: () => now });
  const baseAlert = {
    primaryId: '25544',
    primaryName: 'ISS',
    secondaryId: '99999',
    secondaryName: 'DEB',
    severity: 'high',
    severityLabel: 'High',
    missDistanceKm: 1.5,
    tcaMs: now + 30 * 60 * 1000,
    isSimulated: false,
    isHistorical: false,
    isStale: false,
  };

  assert.equal(notifier.dispatch({ ...baseAlert, isSimulated: true }).reason, 'excluded-simulated');
  assert.equal(notifier.dispatch({ ...baseAlert, isHistorical: true }).reason, 'excluded-historical');
  assert.equal(notifier.dispatch({ ...baseAlert, isStale: true }).reason, 'excluded-stale');
  assert.equal(notifier.dispatch({ ...baseAlert, tcaMs: now - 1000 }).reason, 'excluded-expired');

  const first = notifier.dispatch(baseAlert);
  const dup = notifier.dispatch(baseAlert);
  assert.equal(first.sent, true);
  assert.equal(dup.sent, false);
  assert.equal(dup.reason, 'duplicate-suppressed');
  assert.equal(notifier.getInbox().length, 1);

  const bedrock = createBedrockAdapter({ enabled: false });
  const brRes = await bedrock.explain({ question: 'test', deterministicResult: { answer: 'ok' } });
  assert.equal(brRes.mode, 'offline-fallback');

  const s3 = createS3SnapshotAdapter({ enabled: false });
  assert.equal(s3.status().configured, false);
});
