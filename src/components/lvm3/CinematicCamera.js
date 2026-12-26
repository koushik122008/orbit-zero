import * as THREE from 'three';

/**
 * 10-mode Cinematic Camera System & auto-director for the LVM3 simulation.
 * Smooth damped interpolation, anti-Earth-clipping clamp, and instant manual override
 * when the user drags or zooms with OrbitControls.
 */

export const CAMERA_MODES = [
  { id: 'launch-pad', label: 'Launch Pad' },
  { id: 'ground-tracking', label: 'Ground Tracking' },
  { id: 'rocket-follow', label: 'Rocket Follow' },
  { id: 'side-tracking', label: 'Side Tracking' },
  { id: 'engine-view', label: 'Engine View' },
  { id: 'booster-sep', label: 'Booster Sep' },
  { id: 'payload-sep', label: 'Payload Sep' },
  { id: 'satellite-view', label: 'Satellite View' },
  { id: 'earth-view', label: 'Earth View' },
  { id: 'free-orbit', label: 'Free Orbit' },
];

const _rocketWorld = new THREE.Vector3();
const _rocketUp = new THREE.Vector3();
const _rocketRight = new THREE.Vector3();
const _rocketFwd = new THREE.Vector3();
const _radialOut = new THREE.Vector3();
const _horizonSide = new THREE.Vector3();
const _padWorld = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const _origin = new THREE.Vector3(0, 0, 0);

const _rocketQuat = new THREE.Quaternion();
const _earthMinFactor = 1.0012; // Allows crisp low-altitude horizon framing on R=12 Earth

export function createCinematicCamera({ camera, controls, earthRadius = 12.0 }) {
  let mode = 'launch-pad';
  let cinematicAuto = true;
  let userOverriding = false;
  let isTransitioning = false;
  let pendingSnap = false;

  const setMode = (nextMode, { fromDirector = false, snap = false } = {}) => {
    if (!CAMERA_MODES.some((m) => m.id === nextMode)) return;
    mode = nextMode;
    if (!fromDirector) {
      userOverriding = nextMode === 'free-orbit';
    } else {
      userOverriding = false;
    }
    isTransitioning = true;
    if (snap) pendingSnap = true;
  };

  const setCinematicAuto = (enabled) => {
    cinematicAuto = Boolean(enabled);
  };

  const onUserControlStart = () => {
    userOverriding = true;
    isTransitioning = false;
    pendingSnap = false;
    if (mode !== 'free-orbit') {
      mode = 'free-orbit';
    }
  };

  const computeBasis = (rocketRoot) => {
    rocketRoot.getWorldPosition(_rocketWorld);
    rocketRoot.getWorldQuaternion(_rocketQuat);
    _rocketUp.set(0, 1, 0).applyQuaternion(_rocketQuat).normalize();
    _rocketRight.set(1, 0, 0).applyQuaternion(_rocketQuat).normalize();
    _rocketFwd.set(0, 0, 1).applyQuaternion(_rocketQuat).normalize();
    // Horizon-safe radial basis: _radialOut points strictly away from Earth center,
    // _horizonSide is strictly tangent to the horizon & perpendicular to the rocket axis.
    _radialOut.copy(_rocketWorld).normalize();
    _horizonSide.crossVectors(_rocketUp, _radialOut);
    if (_horizonSide.lengthSq() < 0.001) {
      _horizonSide.copy(_rocketFwd);
    } else {
      _horizonSide.normalize();
    }
  };

  const update = ({
    dt,
    rocketRoot,
    padGroup,
    visualScale = 0.08,
    flightPhase = 'PRE-LAUNCH',
    allowMove = true,
  }) => {
    if (!allowMove || userOverriding || mode === 'free-orbit') return;

    const s = Math.max(0.03, visualScale);
    computeBasis(rocketRoot);
    if (padGroup && padGroup.visible) padGroup.getWorldPosition(_padWorld);
    else _padWorld.copy(_rocketWorld);

    switch (mode) {
      case 'launch-pad':
        // Crisp sunlit front 3/4 pad view showcasing flags, ISRO/INDIA, C25 chevron & tower
        _desiredTarget.copy(_rocketWorld).addScaledVector(_rocketUp, s * 0.48);
        _desiredPos
          .copy(_rocketWorld)
          .addScaledVector(_rocketRight, s * 0.25)
          .addScaledVector(_rocketFwd, s * 2.15)
          .addScaledVector(_rocketUp, s * 0.56);
        break;

      case 'ground-tracking':
        _desiredTarget.copy(_rocketWorld).addScaledVector(_rocketUp, s * 0.46);
        _desiredPos
          .copy(_rocketWorld)
          .addScaledVector(_horizonSide, s * 2.2)
          .addScaledVector(_radialOut, s * 0.55);
        break;

      case 'rocket-follow':
        // Horizon-safe 3/4 space shot: Earth below/behind, rocket centered with plume downward
        _desiredTarget.copy(_rocketWorld).addScaledVector(_rocketUp, s * 0.5);
        _desiredPos
          .copy(_rocketWorld)
          .addScaledVector(_horizonSide, s * 2.1)
          .addScaledVector(_rocketUp, s * 0.42)
          .addScaledVector(_radialOut, s * 0.45);
        break;

      case 'side-tracking':
        _desiredTarget.copy(_rocketWorld).addScaledVector(_rocketUp, s * 0.48);
        _desiredPos
          .copy(_rocketWorld)
          .addScaledVector(_horizonSide, s * 2.35)
          .addScaledVector(_rocketUp, s * 0.48)
          .addScaledVector(_radialOut, s * 0.4);
        break;

      case 'engine-view':
        _desiredTarget.copy(_rocketWorld).addScaledVector(_rocketUp, s * 0.35);
        _desiredPos
          .copy(_rocketWorld)
          .addScaledVector(_rocketUp, -s * 0.35)
          .addScaledVector(_horizonSide, s * 1.55)
          .addScaledVector(_radialOut, s * 0.55);
        break;

      case 'booster-sep':
        // Wide horizon-safe shot framing BOTH detaching S200 boosters AND the upright L110/fairing stack!
        _desiredTarget.copy(_rocketWorld).addScaledVector(_rocketUp, s * 0.42);
        _desiredPos
          .copy(_rocketWorld)
          .addScaledVector(_horizonSide, s * 2.65)
          .addScaledVector(_rocketUp, s * 0.48)
          .addScaledVector(_radialOut, s * 0.65);
        break;

      case 'payload-sep':
        // Elevated close-up focused on the splitting fairing halves & gold satellite!
        _desiredTarget.copy(_rocketWorld).addScaledVector(_rocketUp, s * 0.72);
        _desiredPos
          .copy(_rocketWorld)
          .addScaledVector(_horizonSide, s * 1.55)
          .addScaledVector(_rocketUp, s * 0.72)
          .addScaledVector(_radialOut, s * 0.5);
        break;

      case 'satellite-view':
        _desiredTarget.copy(_rocketWorld).addScaledVector(_rocketUp, s * 0.78);
        _desiredPos
          .copy(_rocketWorld)
          .addScaledVector(_horizonSide, s * 0.78)
          .addScaledVector(_radialOut, s * 0.68)
          .addScaledVector(_rocketUp, s * 0.72);
        break;

      case 'earth-view':
      default: {
        const side = new THREE.Vector3(0, 1, 0).cross(_radialOut);
        if (side.lengthSq() < 0.001) side.set(1, 0, 0);
        side.normalize();
        _desiredTarget.copy(_origin);
        _desiredPos
          .copy(_radialOut)
          .multiplyScalar(earthRadius * 3.15)
          .addScaledVector(side, earthRadius * 0.65)
          .addScaledVector(new THREE.Vector3(0, 1, 0), earthRadius * 0.25);
        break;
      }
    }

    // Clamp so camera NEVER clips through Earth's surface
    const minDistFromCenter = earthRadius * _earthMinFactor;
    if (_desiredPos.length() < minDistFromCenter) {
      _desiredPos.normalize().multiplyScalar(minDistFromCenter);
    }

    if (pendingSnap) {
      camera.position.copy(_desiredPos);
      controls.target.copy(_desiredTarget);
      pendingSnap = false;
      isTransitioning = false;
    } else {
      const alpha = Math.min(1, dt * (isTransitioning ? 7.5 : 8.5));
      camera.position.lerp(_desiredPos, alpha);
      controls.target.lerp(_desiredTarget, alpha);
    }

    if (camera.position.length() < minDistFromCenter) {
      camera.position.normalize().multiplyScalar(minDistFromCenter);
    }

    if (camera.position.distanceTo(_desiredPos) < 0.003 && flightPhase) {
      isTransitioning = false;
    }
  };

  return {
    getMode: () => mode,
    isCinematicAuto: () => cinematicAuto,
    isUserOverriding: () => userOverriding,
    setMode,
    setCinematicAuto,
    onUserControlStart,
    onMissionEvent(evt) {
      if (!cinematicAuto || !evt?.cameraMode) return;
      setMode(evt.cameraMode, { fromDirector: true });
    },
    reset() {
      userOverriding = false;
      isTransitioning = true;
    },
    update,
  };
}
