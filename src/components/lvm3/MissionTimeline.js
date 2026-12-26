/**
 * Authoritative mission timeline & deterministic stage-status engine for Orbit Zero LVM3.
 *
 * Mode A ('reference'): Published nominal ISRO LVM3-M5 / CMS-03 mission event timeline
 *   (educational simulated reconstruction — NOT live flight telemetry).
 * Mode B ('custom'): Simplified 510 s custom-orbit ascent timeline (clearly labeled
 *   illustrative — NOT official ISRO flight data).
 */

export const MISSION_MODES = {
  REFERENCE: 'reference',
  CUSTOM: 'custom',
};

export const COUNTDOWN_START_S = -10;

// Official published nominal ISRO LVM3-M5 / CMS-03 event milestones (seconds from liftoff)
export const ISRO_REFERENCE_EVENTS = [
  {
    id: 'countdown',
    t: -10,
    label: 'Countdown',
    banner: 'T-10s TERMINAL COUNTDOWN',
    kind: 'countdown',
    cameraMode: 'launch-pad',
    slowMoWindow: null,
  },
  {
    id: 'liftoff',
    t: 0,
    label: 'Liftoff',
    banner: 'LIFTOFF',
    kind: 'ignition',
    cameraMode: 'launch-pad',
    slowMoWindow: null,
  },
  {
    id: 'core-ignition',
    t: 106.94,
    label: 'Core ignition',
    banner: 'CORE STAGE IGNITION',
    kind: 'ignition',
    cameraMode: 'side-tracking',
    slowMoWindow: null,
  },
  {
    id: 'booster-sep',
    t: 131.14,
    label: 'Booster sep.',
    banner: 'BOOSTER SEPARATION SUCCESSFUL',
    kind: 'separation',
    cameraMode: 'booster-sep',
    slowMoWindow: [129.0, 141.0],
  },
  {
    id: 'fairing-sep',
    t: 198.86,
    label: 'Fairing sep.',
    banner: 'PAYLOAD FAIRING SEPARATED',
    kind: 'separation',
    cameraMode: 'payload-sep',
    slowMoWindow: [197.0, 208.0],
  },
  {
    id: 'core-sep',
    t: 304.7,
    label: 'Core sep.',
    banner: 'CORE STAGE SEPARATION SUCCESSFUL',
    kind: 'separation',
    cameraMode: 'engine-view',
    slowMoWindow: [302.5, 313.0],
  },
  {
    id: 'c25-ignition',
    t: 307.1,
    label: 'C25 ignition',
    banner: 'CRYOGENIC STAGE ACTIVE',
    kind: 'ignition',
    cameraMode: 'rocket-follow',
    slowMoWindow: [306.0, 315.0],
  },
  {
    id: 'c25-cutoff',
    t: 950.94,
    label: 'Engine cutoff',
    banner: 'UPPER-STAGE ENGINE CUTOFF',
    kind: 'cutoff',
    cameraMode: 'rocket-follow',
    slowMoWindow: null,
  },
  {
    id: 'sat-deploy',
    t: 965.94,
    label: 'Sat deploy',
    banner: 'SATELLITE DEPLOYMENT SUCCESSFUL',
    kind: 'separation',
    cameraMode: 'satellite-view',
    slowMoWindow: [963.5, 978.0],
  },
  {
    id: 'mission-complete',
    t: 985.0,
    label: 'Complete',
    banner: 'MISSION COMPLETED',
    kind: 'complete',
    cameraMode: 'earth-view',
    slowMoWindow: null,
  },
];

// Scaled illustrative timeline synced cleanly to the existing 510 s custom launch mode
export const CUSTOM_LAUNCH_EVENTS = [
  { id: 'countdown', t: -10, label: 'Countdown', banner: 'T-10s TERMINAL COUNTDOWN', kind: 'countdown', cameraMode: 'launch-pad', slowMoWindow: null },
  { id: 'liftoff', t: 0, label: 'Liftoff', banner: 'LIFTOFF (CUSTOM SIM)', kind: 'ignition', cameraMode: 'launch-pad', slowMoWindow: null },
  { id: 'core-ignition', t: 55, label: 'Core ignition', banner: 'CORE STAGE IGNITION', kind: 'ignition', cameraMode: 'side-tracking', slowMoWindow: null },
  { id: 'booster-sep', t: 75, label: 'Booster sep.', banner: 'BOOSTER SEPARATION SUCCESSFUL', kind: 'separation', cameraMode: 'booster-sep', slowMoWindow: [73, 83] },
  { id: 'fairing-sep', t: 120, label: 'Fairing sep.', banner: 'PAYLOAD FAIRING SEPARATED', kind: 'separation', cameraMode: 'payload-sep', slowMoWindow: [118, 128] },
  { id: 'core-sep', t: 210, label: 'Core sep.', banner: 'CORE STAGE SEPARATION SUCCESSFUL', kind: 'separation', cameraMode: 'engine-view', slowMoWindow: [208, 217] },
  { id: 'c25-ignition', t: 212, label: 'C25 ignition', banner: 'CRYOGENIC STAGE ACTIVE', kind: 'ignition', cameraMode: 'rocket-follow', slowMoWindow: [211, 219] },
  { id: 'c25-cutoff', t: 495, label: 'Engine cutoff', banner: 'UPPER-STAGE ENGINE CUTOFF', kind: 'cutoff', cameraMode: 'rocket-follow', slowMoWindow: null },
  { id: 'sat-deploy', t: 510, label: 'Sat deploy', banner: 'SATELLITE DEPLOYMENT SUCCESSFUL', kind: 'separation', cameraMode: 'satellite-view', slowMoWindow: [508, 520] },
  { id: 'mission-complete', t: 530, label: 'Complete', banner: 'MISSION COMPLETED', kind: 'complete', cameraMode: 'earth-view', slowMoWindow: null },
];

export function getMissionEvents(mode) {
  return mode === MISSION_MODES.CUSTOM ? CUSTOM_LAUNCH_EVENTS : ISRO_REFERENCE_EVENTS;
}

export function getEventMap(mode) {
  const list = getMissionEvents(mode);
  return Object.fromEntries(list.map((e) => [e.id, e]));
}

export function getTimelineEndSec(mode) {
  return mode === MISSION_MODES.CUSTOM ? 530 : 985;
}

export function getAscentDurationForMode(mode) {
  return mode === MISSION_MODES.CUSTOM ? 510 : 965.94;
}

/**
 * Deterministic detection of every mission event crossed between `prevT` and `nextT`.
 * Works accurately at any playback speed (1x through 500x) with zero skipped events.
 */
export function getCrossedEvents(mode, prevT, nextT) {
  if (nextT <= prevT) return [];
  const events = getMissionEvents(mode);
  return events.filter((e) => e.t > prevT && e.t <= nextT);
}

export function getSlowMoFactor(mode, tSec) {
  const events = getMissionEvents(mode);
  for (const e of events) {
    if (e.slowMoWindow && tSec >= e.slowMoWindow[0] && tSec <= e.slowMoWindow[1]) {
      return 0.25;
    }
  }
  return 1.0;
}

export function isSeparationInProgress(mode, tSec) {
  const events = getMissionEvents(mode);
  for (const e of events) {
    if (e.kind === 'separation' && tSec >= e.t && tSec <= e.t + 10) {
      return true;
    }
  }
  return false;
}

/**
 * Returns deterministic vehicle state, active propulsion, stage statuses, and
 * illustrative remaining burn-progress percentages (NOT fabricated fuel mass).
 */
export function evaluateVehicleMissionState(mode, tSec) {
  const events = getMissionEvents(mode);
  const em = getEventMap(mode);

  const tLiftoff = em.liftoff.t;
  const tCoreIgn = em['core-ignition'].t;
  const tBoostSep = em['booster-sep'].t;
  const tFairSep = em['fairing-sep'].t;
  const tCoreSep = em['core-sep'].t;
  const tC25Ign = em['c25-ignition'].t;
  const tC25Cut = em['c25-cutoff'].t;
  const tSatDep = em['sat-deploy'].t;
  const tDone = em['mission-complete'].t;

  const s200Active = tSec >= tLiftoff && tSec < tBoostSep;
  const s200Separated = tSec >= tBoostSep;
  const l110Active = tSec >= tCoreIgn && tSec < tCoreSep;
  const l110Separated = tSec >= tCoreSep;
  const fairingSeparated = tSec >= tFairSep;
  const c25Active = tSec >= tC25Ign && tSec < tC25Cut;
  const c25Cutoff = tSec >= tC25Cut;
  const satDeployed = tSec >= tSatDep;

  // Illustrative burn progress remaining (0–100%), clamped safely
  const pctRemaining = (t, start, end) => {
    if (t < start) return 100;
    if (t >= end) return 0;
    return Math.round((1 - (t - start) / Math.max(1, end - start)) * 100);
  };

  let activePropulsion = 'Standby';
  if (tSec < tLiftoff) activePropulsion = 'Pre-launch';
  else if (s200Active && l110Active) activePropulsion = 'S200 ×2 + L110 Core';
  else if (s200Active) activePropulsion = 'S200 Boosters ×2';
  else if (l110Active) activePropulsion = 'L110 Vikas Core';
  else if (c25Active) activePropulsion = 'C25 Cryogenic';
  else if (satDeployed) activePropulsion = 'Deployed / Coast';
  else if (c25Cutoff) activePropulsion = 'Coast phase';
  else if (l110Separated && !c25Active) activePropulsion = 'Interstage coast';

  let flightPhase = 'PRE-LAUNCH';
  if (tSec >= tDone) flightPhase = 'COMPLETE';
  else if (satDeployed) flightPhase = 'DEPLOYED';
  else if (c25Cutoff) flightPhase = 'COAST';
  else if (c25Active) flightPhase = 'UPPER STAGE';
  else if (tSec >= tCoreSep) flightPhase = 'CORE SEP';
  else if (tSec >= tFairSep) flightPhase = 'FAIRING SEP';
  else if (tSec >= tBoostSep) flightPhase = 'BOOSTER SEP';
  else if (tSec >= tCoreIgn) flightPhase = 'CORE IGN';
  else if (tSec >= tLiftoff) flightPhase = 'LIFTOFF';

  let prevEvent = events[0];
  let nextEvent = null;
  for (const e of events) {
    if (e.t <= tSec) prevEvent = e;
    else if (!nextEvent) nextEvent = e;
  }

  const stageStatuses = [
    {
      id: 's200-left',
      label: 'S200 Left Booster',
      purpose: 'Solid rocket strap-on booster providing high liftoff thrust.',
      status: s200Separated ? 'Separated' : s200Active ? 'Active' : 'Attached',
      burnPct: pctRemaining(tSec, tLiftoff, tBoostSep),
      eventTime: tBoostSep,
    },
    {
      id: 's200-right',
      label: 'S200 Right Booster',
      purpose: 'Symmetric solid booster paired with S200 Left for ascent stability.',
      status: s200Separated ? 'Separated' : s200Active ? 'Active' : 'Attached',
      burnPct: pctRemaining(tSec, tLiftoff, tBoostSep),
      eventTime: tBoostSep,
    },
    {
      id: 'l110',
      label: 'L110 Core Stage',
      purpose: 'Twin Vikas liquid-fuelled central stage sustaining ascent.',
      status: l110Separated ? 'Separated' : l110Active ? 'Active' : 'Attached',
      burnPct: pctRemaining(tSec, tCoreIgn, tCoreSep),
      eventTime: tCoreSep,
    },
    {
      id: 'c25',
      label: 'C25 Upper Stage',
      purpose: 'Cryogenic LOX/LH2 stage placing payload into target orbit.',
      status: c25Active ? 'Active' : c25Cutoff ? 'Inactive' : 'Attached',
      burnPct: pctRemaining(tSec, tC25Ign, tC25Cut),
      eventTime: tC25Cut,
    },
    {
      id: 'fairing',
      label: 'Payload Fairing',
      purpose: 'Aerodynamic 5 m hammerhead shell shielding the satellite in air.',
      status: fairingSeparated ? 'Separated' : 'Attached',
      burnPct: null,
      eventTime: tFairSep,
    },
    {
      id: 'payload',
      label: 'Satellite Payload',
      purpose: 'Mission spacecraft deployed cleanly with solar arrays unfolded.',
      status: satDeployed ? 'Deployed' : 'Attached',
      burnPct: null,
      eventTime: tSatDep,
    },
  ];

  const attachedCount = stageStatuses.filter(
    (s) => s.status !== 'Separated' && s.status !== 'Deployed',
  ).length;

  return {
    tSec,
    mode,
    isReference: mode === MISSION_MODES.REFERENCE,
    flightPhase,
    activePropulsion,
    prevEvent,
    nextEvent,
    countdownToNextS: nextEvent ? Math.max(0, nextEvent.t - tSec) : 0,
    s200Active,
    s200Separated,
    l110Active,
    l110Separated,
    fairingSeparated,
    c25Active,
    c25Cutoff,
    satDeployed,
    solarDeployProgress: satDeployed
      ? Math.min(1, Math.max(0, (tSec - tSatDep - 2.0) / 10.0))
      : 0,
    stageStatuses,
    attachedCount,
    eventMap: em,
    events,
    separationActive: isSeparationInProgress(mode, tSec),
  };
}

export function formatMissionTClock(tSec) {
  const sign = tSec < 0 ? 'T−' : 'T+';
  const abs = Math.abs(tSec);
  const mins = Math.floor(abs / 60);
  const secs = Math.floor(abs % 60);
  return `${sign}${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
