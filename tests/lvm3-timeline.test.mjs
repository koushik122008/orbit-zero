import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MISSION_MODES,
  ISRO_REFERENCE_EVENTS,
  CUSTOM_LAUNCH_EVENTS,
  getCrossedEvents,
  getSlowMoFactor,
  evaluateVehicleMissionState,
  getAscentDurationForMode,
  getTimelineEndSec,
  formatMissionTClock,
} from '../src/components/lvm3/MissionTimeline.js';
import {
  createLaunchConfig,
  evaluateLaunchState,
  getLaunchSiteById,
} from '../src/services/launchSimulation.js';

test('ISRO LVM3 reference timeline matches published nominal timestamps', () => {
  const map = Object.fromEntries(ISRO_REFERENCE_EVENTS.map((e) => [e.id, e.t]));
  assert.equal(map.liftoff, 0);
  assert.equal(map['core-ignition'], 106.94);
  assert.equal(map['booster-sep'], 131.14);
  assert.equal(map['fairing-sep'], 198.86);
  assert.equal(map['core-sep'], 304.7);
  assert.equal(map['c25-ignition'], 307.1);
  assert.equal(map['c25-cutoff'], 950.94);
  assert.equal(map['sat-deploy'], 965.94);
  assert.equal(map['mission-complete'], 985);
});

test('getCrossedEvents never skips or duplicates events even on huge 500x step', () => {
  const crossed = getCrossedEvents(MISSION_MODES.REFERENCE, -11, 990);
  assert.equal(crossed.length, ISRO_REFERENCE_EVENTS.length);
  assert.deepEqual(
    crossed.map((e) => e.id),
    ISRO_REFERENCE_EVENTS.map((e) => e.id),
  );
  // Stepping backwards yields zero events
  assert.equal(getCrossedEvents(MISSION_MODES.REFERENCE, 500, 100).length, 0);
  // Stepping narrowly across booster sep catches only booster-sep
  const narrow = getCrossedEvents(MISSION_MODES.REFERENCE, 130.5, 132.0);
  assert.deepEqual(narrow.map((e) => e.id), ['booster-sep']);
});

test('evaluateVehicleMissionState reconstructs exact deterministic staging & solar deploy', () => {
  // Pre-launch
  const pre = evaluateVehicleMissionState(MISSION_MODES.REFERENCE, -5);
  assert.equal(pre.flightPhase, 'PRE-LAUNCH');
  assert.equal(pre.attachedCount, 6);
  assert.equal(pre.s200Active, false);

  // Boosters + L110 overlap burn
  const overlap = evaluateVehicleMissionState(MISSION_MODES.REFERENCE, 115);
  assert.equal(overlap.s200Active, true);
  assert.equal(overlap.l110Active, true);
  assert.equal(overlap.activePropulsion, 'S200 ×2 + L110 Core');

  // After booster sep, before fairing sep
  const postBoost = evaluateVehicleMissionState(MISSION_MODES.REFERENCE, 150);
  assert.equal(postBoost.s200Separated, true);
  assert.equal(postBoost.fairingSeparated, false);
  assert.equal(postBoost.l110Active, true);
  assert.equal(postBoost.attachedCount, 4);

  // After core sep + C25 ignition
  const cryo = evaluateVehicleMissionState(MISSION_MODES.REFERENCE, 400);
  assert.equal(cryo.fairingSeparated, true);
  assert.equal(cryo.l110Separated, true);
  assert.equal(cryo.c25Active, true);
  assert.equal(cryo.attachedCount, 2);

  // Deployed + solar arrays unfolding
  const dep = evaluateVehicleMissionState(MISSION_MODES.REFERENCE, 980);
  assert.equal(dep.satDeployed, true);
  assert.equal(dep.solarDeployProgress, 1);
  assert.equal(dep.attachedCount, 1);

  // Rewind back to pre-launch restores all 6 attached components identically
  const rewound = evaluateVehicleMissionState(MISSION_MODES.REFERENCE, -5);
  assert.equal(rewound.attachedCount, 6);
  assert.equal(rewound.solarDeployProgress, 0);
});

test('custom 510 s timeline stays independent from ISRO reference mission', () => {
  assert.equal(getAscentDurationForMode(MISSION_MODES.CUSTOM), 510);
  assert.equal(getAscentDurationForMode(MISSION_MODES.REFERENCE), 965.94);
  assert.equal(getTimelineEndSec(MISSION_MODES.CUSTOM), 530);
  assert.equal(getTimelineEndSec(MISSION_MODES.REFERENCE), 985);
  const cMap = Object.fromEntries(CUSTOM_LAUNCH_EVENTS.map((e) => [e.id, e.t]));
  assert.equal(cMap['sat-deploy'], 510);
  assert.notEqual(cMap['booster-sep'], ISRO_REFERENCE_EVENTS.find((e) => e.id === 'booster-sep').t);
});

test('auto slow-motion activates around separations and restores 1.0x outside', () => {
  assert.equal(getSlowMoFactor(MISSION_MODES.REFERENCE, 50), 1.0);
  assert.equal(getSlowMoFactor(MISSION_MODES.REFERENCE, 131.5), 0.25); // booster sep
  assert.equal(getSlowMoFactor(MISSION_MODES.REFERENCE, 200), 0.25); // fairing sep
  assert.equal(getSlowMoFactor(MISSION_MODES.REFERENCE, 305), 0.25); // core sep
  assert.equal(getSlowMoFactor(MISSION_MODES.REFERENCE, 600), 1.0);
  assert.equal(getSlowMoFactor(MISSION_MODES.REFERENCE, 966), 0.25); // sat deploy
  assert.equal(formatMissionTClock(-10), 'T−00:10');
  assert.equal(formatMissionTClock(131.14), 'T+02:11');
});

test('evaluateLaunchState computes accurate downrange and slant range distances', () => {
  const site = getLaunchSiteById('sriharikota');
  const cfg = {
    ...createLaunchConfig({
      name: 'CMS-03',
      site,
      altitudeKm: 550,
      inclinationDeg: 51.6,
      gmst0: 0,
    }),
    ascentDurationS: 965.94,
  };

  // On pad at T+0: altitude = 0, downrange = 0, slantRange = 0
  const t0 = evaluateLaunchState(cfg, 0);
  assert.ok(Math.abs(t0.altitudeKm) < 1e-6);
  assert.ok(t0.downrangeKm < 0.01);
  assert.ok(t0.slantRangeKm < 0.01);

  // At insertion (T+965.94): altitude = 550 km, downrange ~1530 km, slant >= altitude
  const ins = evaluateLaunchState(cfg, 965.94);
  assert.ok(Math.abs(ins.altitudeKm - 550) < 0.01);
  assert.ok(ins.downrangeKm > 1000 && ins.downrangeKm < 2200, `downrange=${ins.downrangeKm}`);
  assert.ok(ins.slantRangeKm >= ins.altitudeKm);
  assert.ok(Number.isFinite(ins.downrangeKm) && Number.isFinite(ins.slantRangeKm));
});
