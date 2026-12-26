import * as THREE from 'three';

/**
 * Deterministic stage-separation kinematics.
 * Rewind / scrub / restart ALWAYS reconstructs the exact correct assembly state
 * without teleporting, duplicate separations, or detached stages sticking to the core.
 */

const _driftQuat = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

export function applyStageSeparation({
  rocket,
  state,
  simTime,
}) {
  const em = state.eventMap;

  // --- S200 Left & Right Boosters ---
  const tBoostSep = em['booster-sep'].t;
  if (simTime < tBoostSep) {
    rocket.boosterLeft.position.copy(rocket.attachPos.boosterLeft);
    rocket.boosterLeft.quaternion.identity();
    rocket.boosterLeft.visible = true;
    rocket.boosterRight.position.copy(rocket.attachPos.boosterRight);
    rocket.boosterRight.quaternion.identity();
    rocket.boosterRight.visible = true;
  } else {
    const dt = simTime - tBoostSep;
    const clamped = Math.min(dt, 45);
    const outX = 0.08 * clamped + 0.008 * clamped * clamped;
    const dropY = -0.055 * clamped - 0.009 * clamped * clamped;
    const fadeVisible = dt < 40;

    rocket.boosterLeft.visible = fadeVisible;
    rocket.boosterRight.visible = fadeVisible;
    rocket.boosterLeft.position.set(
      rocket.attachPos.boosterLeft.x - outX,
      rocket.attachPos.boosterLeft.y + dropY,
      rocket.attachPos.boosterLeft.z,
    );
    _driftQuat.setFromAxisAngle(_axisZ, Math.min(1.6, clamped * 0.11));
    rocket.boosterLeft.quaternion.copy(_driftQuat);

    rocket.boosterRight.position.set(
      rocket.attachPos.boosterRight.x + outX,
      rocket.attachPos.boosterRight.y + dropY,
      rocket.attachPos.boosterRight.z,
    );
    _driftQuat.setFromAxisAngle(_axisZ, -Math.min(1.6, clamped * 0.11));
    rocket.boosterRight.quaternion.copy(_driftQuat);
  }

  // --- Payload Fairing Halves (5 m hammerhead split) ---
  const tFairSep = em['fairing-sep'].t;
  if (simTime < tFairSep) {
    rocket.fairingLeft.position.copy(rocket.attachPos.fairingLeft);
    rocket.fairingLeft.quaternion.identity();
    rocket.fairingLeft.visible = true;
    rocket.fairingRight.position.copy(rocket.attachPos.fairingRight);
    rocket.fairingRight.quaternion.identity();
    rocket.fairingRight.visible = true;
  } else {
    const dt = simTime - tFairSep;
    const clamped = Math.min(dt, 40);
    const outZ = 0.095 * clamped + 0.012 * clamped * clamped;
    const dropY = -0.045 * clamped - 0.006 * clamped * clamped;
    const vis = dt < 35;

    rocket.fairingLeft.visible = vis;
    rocket.fairingRight.visible = vis;
    rocket.fairingLeft.position.set(
      rocket.attachPos.fairingLeft.x,
      rocket.attachPos.fairingLeft.y + dropY,
      rocket.attachPos.fairingLeft.z + outZ,
    );
    _driftQuat.setFromAxisAngle(_axisX, Math.min(1.4, clamped * 0.15));
    rocket.fairingLeft.quaternion.copy(_driftQuat);

    rocket.fairingRight.position.set(
      rocket.attachPos.fairingRight.x,
      rocket.attachPos.fairingRight.y + dropY,
      rocket.attachPos.fairingRight.z - outZ,
    );
    _driftQuat.setFromAxisAngle(_axisX, -Math.min(1.4, clamped * 0.15));
    rocket.fairingRight.quaternion.copy(_driftQuat);
  }

  // --- L110 Central Core Stage ---
  const tCoreSep = em['core-sep'].t;
  if (simTime < tCoreSep) {
    rocket.coreStage.position.copy(rocket.attachPos.coreStage);
    rocket.coreStage.quaternion.identity();
    rocket.coreStage.visible = true;
  } else {
    const dt = simTime - tCoreSep;
    const clamped = Math.min(dt, 45);
    rocket.coreStage.visible = dt < 42;
    rocket.coreStage.position.set(
      rocket.attachPos.coreStage.x,
      rocket.attachPos.coreStage.y - (0.06 * clamped + 0.011 * clamped * clamped),
      rocket.attachPos.coreStage.z,
    );
    _driftQuat.setFromAxisAngle(_axisZ, Math.min(0.65, clamped * 0.03));
    rocket.coreStage.quaternion.copy(_driftQuat);
  }

  // --- Satellite Deployment & Upper Stage Receding ---
  const tSatDep = em['sat-deploy'].t;
  if (simTime < tSatDep) {
    rocket.upperStage.position.copy(rocket.attachPos.upperStage);
    rocket.upperStage.quaternion.identity();
    rocket.upperStage.visible = true;
    rocket.payload.position.copy(rocket.attachPos.payload);
    rocket.payload.quaternion.identity();
    rocket.payload.visible = true;
    rocket.satellite.setSolarDeployProgress(0);
  } else {
    const dt = simTime - tSatDep;
    const clamped = Math.min(dt, 50);
    // Keep satellite centered at reference point while spent C25 recedes smoothly away
    rocket.upperStage.visible = true;
    rocket.upperStage.position.set(
      rocket.attachPos.upperStage.x,
      rocket.attachPos.upperStage.y - (0.025 * clamped + 0.002 * clamped * clamped),
      rocket.attachPos.upperStage.z,
    );
    rocket.payload.position.set(
      rocket.attachPos.payload.x,
      rocket.attachPos.payload.y + 0.015 * Math.min(clamped, 8),
      rocket.attachPos.payload.z,
    );
    rocket.satellite.setSolarDeployProgress(state.solarDeployProgress);
  }
}
