import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  evaluateLaunchState,
  buildPredictedOrbitPoints,
  surfacePointToThree,
} from '../services/launchSimulation.js';
import { createLVM3Rocket, buildLaunchPlatform } from './lvm3/LVM3Rocket.js';
import { createSmokeParticlePool } from './lvm3/RocketExhaust.js';
import { applyStageSeparation } from './lvm3/StageSeparation.js';
import { createCinematicCamera } from './lvm3/CinematicCamera.js';
import { createMissionAudio } from './lvm3/MissionAudio.js';
import {
  MISSION_MODES,
  COUNTDOWN_START_S,
  getMissionEvents,
  getAscentDurationForMode,
  getTimelineEndSec,
  getCrossedEvents,
  getSlowMoFactor,
  evaluateVehicleMissionState,
} from './lvm3/MissionTimeline.js';

const EARTH_RADIUS = 12.0; // 12× larger planetary scale so LVM3 feels truly small beside Earth!
const AXIAL_TILT_RAD = THREE.MathUtils.degToRad(23.44);
const INITIAL_CAMERA_POS = new THREE.Vector3(5.4, 8.6, 42.0);
const SUN_DIRECTION = new THREE.Vector3(6.2, 2.1, 2.1).normalize();
const MAX_TRAIL_POINTS = 4800;
const PAD_ROCKET_SCALE = 0.055; // Height ≈ 0.055 vs R=12 Earth (~218× smaller than Earth's radius!)

const _upVec = new THREE.Vector3(0, 1, 0);
const _padPos = new THREE.Vector3();
const _padNormal = new THREE.Vector3();
const _rocketPos = new THREE.Vector3();
const _nextPos = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _radial = new THREE.Vector3();
const _desiredNose = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _smokeOrigin = new THREE.Vector3();
const _smokeVel = new THREE.Vector3();
const _rocketWorld = new THREE.Vector3();
const _earthTiltAxis = new THREE.Vector3(0, 0, 1);

function createFallbackEarthTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b2244';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createSolidDataTexture(r, g, b, a = 255) {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

function createStarfield() {
  const count = 2000;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  let seed = 31337;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const radius = 190 + rand() * 140;

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

    const b = 0.35 + Math.pow(rand(), 2.5) * 0.65;
    colors[i * 3] = b * 0.9;
    colors[i * 3 + 1] = b * 0.95;
    colors[i * 3 + 2] = Math.min(1, b * 1.05);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 0.68,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });

  return { mesh: new THREE.Points(geometry, material), geometry, material };
}

function createEarthSurfaceMaterial(textures) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDayMap: { value: textures.day },
      uNightMap: { value: textures.night },
      uWaterMap: { value: textures.water },
      uBumpMap: { value: textures.bump },
      uSunDir: { value: SUN_DIRECTION.clone() },
      uAtmosphereColor: { value: new THREE.Color(0x52a8ff) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDayMap;
      uniform sampler2D uNightMap;
      uniform sampler2D uWaterMap;
      uniform sampler2D uBumpMap;
      uniform vec3 uSunDir;
      uniform vec3 uAtmosphereColor;

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      vec3 toLinear(vec3 srgb) {
        return pow(max(srgb, vec3(0.0)), vec3(2.2));
      }

      vec3 toSrgb(vec3 lin) {
        return pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2));
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        vec3 dayColor = toLinear(texture2D(uDayMap, vUv).rgb);
        vec3 nightRaw = texture2D(uNightMap, vUv).rgb;
        float waterMask = texture2D(uWaterMap, vUv).r;

        float ndl = dot(N, L);
        float diffuse = smoothstep(-0.18, 0.85, ndl);

        vec3 ambient = dayColor * vec3(0.06, 0.085, 0.15);
        vec3 litDay = dayColor * (0.32 + 1.0 * diffuse);

        vec3 H = normalize(L + V);
        float specPow = mix(40.0, 128.0, waterMask);
        float spec = pow(max(dot(N, H), 0.0), specPow) * waterMask * smoothstep(0.12, 0.45, ndl);
        vec3 oceanGlint = vec3(0.78, 0.90, 1.0) * spec * 0.14;

        float twilight = exp(-pow(ndl * 6.0, 2.0));
        vec3 twilightGlow = mix(vec3(0.14, 0.38, 0.82), vec3(0.84, 0.42, 0.2), 0.28) * twilight * 0.16;

        float nightMask = 1.0 - smoothstep(-0.14, 0.08, ndl);
        float citySignal = max(nightRaw.r - nightRaw.b * 0.72, 0.0);
        vec3 cityLights = vec3(1.0, 0.74, 0.36) * smoothstep(0.05, 0.48, citySignal) * nightMask * 1.3;

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.8);
        vec3 limbGlow = uAtmosphereColor * fresnel * (0.16 + 0.64 * smoothstep(-0.3, 0.65, ndl));

        vec3 color = ambient + litDay * smoothstep(-0.22, 0.26, ndl) + oceanGlint + twilightGlow + cityLights + limbGlow;
        color = color / (color + vec3(0.82));
        color *= 1.5;

        gl_FragColor = vec4(toSrgb(clamp(color, 0.0, 1.0)), 1.0);
      }
    `,
  });
}

function createAtmosphereMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: SUN_DIRECTION.clone() },
      uGlowColor: { value: new THREE.Color(0x52b0ff) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uGlowColor;

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        float ndv = clamp(dot(-N, V), 0.0, 1.0);
        float glow = pow(ndv, 3.6) * 1.9;
        float sunWeight = 0.2 + 0.8 * smoothstep(-0.3, 0.65, dot(N, L));
        gl_FragColor = vec4(uGlowColor, clamp(glow * sunWeight, 0.0, 1.0));
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * Returns quality multiplier configuration for pixel ratio & smoke density.
 */
function resolveQuality(quality) {
  const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
  switch (quality) {
    case 'low':
      return { dpr: 1, smokeRate: 0.35 };
    case 'medium':
      return { dpr: Math.min(maxDpr, 1.35), smokeRate: 0.65 };
    case 'high':
      return { dpr: Math.min(maxDpr, 1.75), smokeRate: 1.0 };
    case 'ultra':
      return { dpr: maxDpr, smokeRate: 1.35 };
    case 'auto':
    default:
      return { dpr: maxDpr, smokeRate: 0.9 };
  }
}

/**
 * Mounts the Orbit Zero 3D ISRO LVM3 / GSLV Mark III Launch & Orbital Simulation.
 * Replaces the legacy glowing dot with a fully articulated multistage 3D rocket.
 */
export function createLaunchScene(
  container,
  { onStateUpdate, onMissionEvent, onCameraModeChange } = {},
) {
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);
  const initialDpr = Math.min(window.devicePixelRatio || 1, 2);

  const scene = new THREE.Scene();
  // Near 0.005 / Far 650 handles R=12 Earth + close-up 0.055 rocket with zero z-fighting
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.005, 650);
  camera.position.copy(INITIAL_CAMERA_POS);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(initialDpr);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 0.025;
  controls.maxDistance = 68.0;
  controls.rotateSpeed = 0.7;
  controls.target.set(0, 0, 0);

  // Balanced aerospace lighting + soft camera-attached Earthshine fill light
  // (keeps gold payload, dark charcoal C25 & Indian flags crisply visible on ALL sides!)
  const ambientLight = new THREE.AmbientLight(0xb8cbe6, 0.34);
  scene.add(ambientLight);
  const keyLight = new THREE.DirectionalLight(0xfff2dc, 1.18);
  keyLight.position.copy(SUN_DIRECTION).multiplyScalar(120);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x6bb4ff, 0.52);
  rimLight.position.set(-70, 40, -60);
  scene.add(rimLight);
  const fillLight = new THREE.HemisphereLight(0x9ac8ff, 0x182130, 0.28);
  scene.add(fillLight);
  const earthshineFill = new THREE.DirectionalLight(0xd2e6ff, 0.78);
  scene.add(earthshineFill);
  scene.add(earthshineFill.target);

  const stars = createStarfield();
  scene.add(stars.mesh);

  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.z = AXIAL_TILT_RAD;
  scene.add(tiltGroup);

  const fallbackDay = createFallbackEarthTexture();
  const fallbackNight = createSolidDataTexture(0, 0, 0);
  const fallbackWater = createSolidDataTexture(110, 110, 110);
  const fallbackBump = createSolidDataTexture(128, 128, 128);

  const earthGeometry = new THREE.SphereGeometry(EARTH_RADIUS, 64, 64);
  const earthMaterial = createEarthSurfaceMaterial({
    day: fallbackDay,
    night: fallbackNight,
    water: fallbackWater,
    bump: fallbackBump,
  });
  const earthMesh = new THREE.Mesh(earthGeometry, earthMaterial);
  tiltGroup.add(earthMesh);

  const loadedTextures = [];
  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  let disposed = false;

  const loadTex = (url, key) => {
    loader.load(url, (tex) => {
      if (disposed) {
        tex.dispose();
        return;
      }
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = Math.min(maxAniso, 8);
      loadedTextures.push(tex);
      earthMaterial.uniforms[key].value = tex;
      earthMaterial.needsUpdate = true;
    });
  };
  loadTex('/textures/earth-blue-marble.jpg', 'uDayMap');
  loadTex('/textures/earth-night.jpg', 'uNightMap');
  loadTex('/textures/earth-water.png', 'uWaterMap');
  loadTex('/textures/earth-topology.png', 'uBumpMap');

  // Thin realistic atmospheric shell (≈160 km around R=12 Earth instead of inflated balloon)
  const atmosphereGeometry = new THREE.SphereGeometry(EARTH_RADIUS * 1.026, 64, 64);
  const atmosphereMaterial = createAtmosphereMaterial();
  const atmosphereMesh = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
  scene.add(atmosphereMesh);

  // Small crisp ground marker visible ONLY from high orbital Earth View
  const padMarkerGeo = new THREE.RingGeometry(0.055, 0.095, 32);
  padMarkerGeo.rotateX(-Math.PI / 2);
  const padMarkerMat = new THREE.MeshBasicMaterial({
    color: 0xe89b4c,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
  });
  const padMarker = new THREE.Mesh(padMarkerGeo, padMarkerMat);
  padMarker.visible = false;
  tiltGroup.add(padMarker);

  // Travelled path (solid glowing cyan line)
  const trailPositions = new Float32Array(MAX_TRAIL_POINTS * 3);
  const trailGeometry = new THREE.BufferGeometry();
  const trailAttr = new THREE.BufferAttribute(trailPositions, 3);
  trailAttr.setUsage(THREE.DynamicDrawUsage);
  trailGeometry.setAttribute('position', trailAttr);
  trailGeometry.setDrawRange(0, 0);
  const trailMaterial = new THREE.LineBasicMaterial({
    color: 0x5cd4ff,
    transparent: true,
    opacity: 0.94,
  });
  const trailLine = new THREE.Line(trailGeometry, trailMaterial);
  trailLine.frustumCulled = false;
  tiltGroup.add(trailLine);

  // Predicted next-orbit path (dashed amber-gold line)
  const predSegments = 180;
  const predPositions = new Float32Array((predSegments + 1) * 3);
  const predGeometry = new THREE.BufferGeometry();
  const predAttr = new THREE.BufferAttribute(predPositions, 3);
  predAttr.setUsage(THREE.DynamicDrawUsage);
  predGeometry.setAttribute('position', predAttr);
  const predMaterial = new THREE.LineDashedMaterial({
    color: 0xf4c26b,
    dashSize: 0.42,
    gapSize: 0.28,
    transparent: true,
    opacity: 0.84,
  });
  const predLine = new THREE.Line(predGeometry, predMaterial);
  predLine.visible = false;
  predLine.frustumCulled = false;
  tiltGroup.add(predLine);

  // ------------------------------------------------------------------
  // Hierarchical 3D ISRO LVM3 Rocket + Launch Platform + Smoke Pool
  // ------------------------------------------------------------------
  const rocket = createLVM3Rocket();
  rocket.root.visible = false;
  tiltGroup.add(rocket.root);

  const platform = buildLaunchPlatform(rocket.materials);
  platform.group.visible = false;
  tiltGroup.add(platform.group);

  const smokePool = createSmokeParticlePool(initialDpr, 220);
  tiltGroup.add(smokePool.points);

  const cineCam = createCinematicCamera({
    camera,
    controls,
    earthRadius: EARTH_RADIUS,
  });

  const audio = createMissionAudio();

  // Simulation clock & options
  let config = null;
  let simConfig = null; // Config copy with mode-specific ascentDurationS
  let missionMode = MISSION_MODES.REFERENCE;
  let simTime = COUNTDOWN_START_S;
  let isRunning = false;
  let speedMultiplier = 1;
  let autoSlowMo = true;
  let qualitySettings = resolveQuality('auto');
  let trailCount = 0;
  let lastTrailTime = -999;
  let lastPredictedAt = -999;
  let lastUiUpdateAt = 0;
  let currentVisualScale = PAD_ROCKET_SCALE;
  let visualScaleExaggerated = true;
  let smokeSpawnAccum = 0;
  let lastEventId = null;

  const scalePos = (p) => ({
    x: p.x * EARTH_RADIUS,
    y: p.y * EARTH_RADIUS,
    z: p.z * EARTH_RADIUS,
  });

  const rebuildSimConfig = () => {
    if (!config) {
      simConfig = null;
      return;
    }
    simConfig = {
      ...config,
      ascentDurationS: getAscentDurationForMode(missionMode),
    };
  };

  const appendTrailPoint = (pos) => {
    const sp = scalePos(pos);
    if (trailCount >= MAX_TRAIL_POINTS) {
      trailPositions.copyWithin(0, 3);
      trailCount = MAX_TRAIL_POINTS - 1;
    }
    trailPositions[trailCount * 3] = sp.x;
    trailPositions[trailCount * 3 + 1] = sp.y;
    trailPositions[trailCount * 3 + 2] = sp.z;
    trailCount += 1;
    trailAttr.needsUpdate = true;
    trailGeometry.setDrawRange(0, trailCount);
  };

  const rebuildTrailUpTo = (targetT) => {
    trailCount = 0;
    lastTrailTime = -999;
    trailGeometry.setDrawRange(0, 0);
    if (!simConfig || targetT <= 0) return;

    const samples = Math.min(280, Math.max(24, Math.ceil(targetT / 4)));
    for (let i = 0; i <= samples; i++) {
      const t = (i / samples) * targetT;
      const st = evaluateLaunchState(simConfig, t);
      appendTrailPoint(st.threePos);
      lastTrailTime = t;
    }
  };

  const orientPlatform = (site, gmstRad) => {
    const p = surfacePointToThree(site.lat, site.lon, gmstRad, EARTH_RADIUS * 1.0001);
    _padPos.set(p.x, p.y, p.z);
    _padNormal.copy(_padPos).normalize();

    // Exact 1:1 scale match between launch platform/tower and LVM3 rocket on the pad!
    // Hide pad smoothly once rocket clears launch complex (no giant slab photobombing flight shots).
    const showPad = simTime < 40;
    platform.group.visible = showPad;
    if (showPad) {
      platform.group.position.copy(_padPos);
      platform.group.quaternion.setFromUnitVectors(_upVec, _padNormal);
      platform.group.scale.setScalar(PAD_ROCKET_SCALE);
      // Retract umbilical service arms smoothly between T-3.0s and T+0.8s
      const retract = THREE.MathUtils.clamp((simTime + 3.0) / 3.8, 0, 1);
      platform.setArmRetract(retract);
    }

    // Small site ring appears cleanly only from far orbital Earth View
    padMarker.position.copy(_padPos).addScaledVector(_padNormal, 0.015);
    padMarker.quaternion.setFromUnitVectors(_upVec, _padNormal);
    padMarker.visible = cineCam.getMode() === 'earth-view';
  };

  const updateRocketScale = () => {
    rocket.root.getWorldPosition(_rocketWorld);
    const camDist = camera.position.distanceTo(_rocketWorld);
    // Keep rocket compact relative to massive R=12 Earth (only enlarges slightly when zoomed out to Earth View)
    const desiredScale = THREE.MathUtils.clamp(camDist * 0.032, PAD_ROCKET_SCALE, 0.14);
    currentVisualScale = THREE.MathUtils.lerp(currentVisualScale, desiredScale, 0.25);
    rocket.root.scale.setScalar(currentVisualScale);
    // Real LVM3 height is 43.5 m vs 6,371 km Earth -> still visually scaled for visibility
    visualScaleExaggerated = true;
  };

  const syncVisuals = (forcePredicted = false, forceEmit = false, elapsedSec = 0) => {
    const activeSite = config?.site;
    if (!activeSite) return;

    const evalT = Math.max(0, simTime);
    const orbState = simConfig
      ? evaluateLaunchState(simConfig, evalT)
      : {
          tSec: 0,
          gmst: 0,
          phase: 'ASCENT',
          ascentProgress: 0,
          altitudeKm: 0,
          speedKmS: 0.44,
          latDeg: activeSite.lat,
          lonDeg: activeSite.lon,
          periodMin: 95.6,
          threePos: surfacePointToThree(activeSite.lat, activeSite.lon, 0, EARTH_RADIUS * 1.001),
        };

    earthMesh.rotation.y = orbState.gmst;
    orientPlatform(activeSite, orbState.gmst);

    const vState = evaluateVehicleMissionState(missionMode, simTime);

    // Position & orient LVM3 rocket (100% continuous C1 curve — ZERO T+15s teleport snap!)
    if (simTime < 0) {
      // Countdown: seated precisely atop launch deck (nozzles flush above flame trench)
      rocket.root.position.copy(_padPos).addScaledVector(_padNormal, PAD_ROCKET_SCALE * 0.004);
      _targetQuat.setFromUnitVectors(_upVec, _padNormal);
      rocket.root.quaternion.copy(_targetQuat);
    } else if (simConfig) {
      const sp = scalePos(orbState.threePos);
      _rocketPos.set(sp.x, sp.y, sp.z);
      _radial.copy(_rocketPos).normalize();
      // Tiny continuous radial offset so engine bells sit cleanly above concrete deck at T+0
      // and separating boosters never clip into Earth's curvature at low altitude.
      const baseClear = PAD_ROCKET_SCALE * 0.004 + THREE.MathUtils.smoothstep(simTime, 15, 110) * 0.025;
      _rocketPos.addScaledVector(_radial, baseClear);
      rocket.root.position.copy(_rocketPos);

      // Smooth quaternion gravity turn from vertical pad normal toward velocity tangent
      const ahead = evaluateLaunchState(simConfig, evalT + 2.5);
      const spAhead = scalePos(ahead.threePos);
      _tangent.set(spAhead.x - sp.x, spAhead.y - sp.y, spAhead.z - sp.z);
      if (_tangent.lengthSq() > 1e-12) {
        _tangent.normalize();
        const turnBlend = THREE.MathUtils.smoothstep(
          simTime,
          12,
          Math.min(260, simConfig.ascentDurationS * 0.65),
        );
        _desiredNose.copy(_radial).lerp(_tangent, Math.min(0.68, turnBlend)).normalize();
        _targetQuat.setFromUnitVectors(_upVec, _desiredNose);
        rocket.root.quaternion.slerp(_targetQuat, 0.25);
      }
    }

    rocket.root.visible = true;
    updateRocketScale();

    // Deterministic stage separation & satellite solar-panel unfolding
    applyStageSeparation({
      rocket,
      state: vState,
      simTime,
    });

    // Exhaust plume intensities (smooth ignition & cutoff ramps)
    const ramp = (t, start, end, fade = 1.2) => {
      if (t < start || t >= end) return 0;
      const inR = Math.min(1, (t - start) / fade);
      const outR = Math.min(1, (end - t) / fade);
      return Math.min(inR, outR);
    };
    const em = vState.eventMap;
    const s200 = ramp(simTime, em.liftoff.t, em['booster-sep'].t, 0.8);
    const l110 = ramp(simTime, em['core-ignition'].t, em['core-sep'].t, 1.0);
    const c25 = ramp(simTime, em['c25-ignition'].t, em['c25-cutoff'].t, 1.4);

    rocket.setExhaustStates({
      s200,
      l110,
      c25,
      timeSec: elapsedSec,
      altitudeKm: orbState.altitudeKm,
    });

    // Pad engine glow during liftoff (kept controlled so rocket stays crisply shaded)
    platform.padLight.intensity = simTime >= -1 && simTime < 18
      ? 0.45 + s200 * 1.1 * Math.max(0, 1 - simTime / 18)
      : 0.4;

    // Travelled path trail (only after liftoff)
    if (simConfig && simTime >= 0) {
      if (trailCount === 0 || simTime - lastTrailTime >= Math.max(3.5, speedMultiplier * 0.14)) {
        appendTrailPoint(orbState.threePos);
        lastTrailTime = simTime;
      }
      if (forcePredicted || lastPredictedAt < 0 || simTime - lastPredictedAt >= 20) {
        const nextPts = buildPredictedOrbitPoints(simConfig, orbState, predSegments);
        for (let i = 0; i < nextPts.length; i++) {
          predPositions[i] = nextPts[i] * EARTH_RADIUS;
        }
        predAttr.needsUpdate = true;
        predLine.computeLineDistances();
        predLine.visible = true;
        lastPredictedAt = simTime;
      }
    } else {
      predLine.visible = false;
    }

    const activeSlowFactor = autoSlowMo ? getSlowMoFactor(missionMode, simTime) : 1.0;

    const nowMs = performance.now();
    if (forceEmit || nowMs - lastUiUpdateAt >= 75) {
      lastUiUpdateAt = nowMs;
      onStateUpdate?.({
        ...orbState,
        tSec: simTime,
        vehicle: vState,
        slowMoActive: activeSlowFactor < 1.0,
        effectiveSpeed: speedMultiplier * activeSlowFactor,
        cameraMode: cineCam.getMode(),
        visualScaleExaggerated,
        missionMode,
      });
    }
  };

  const handleCrossedEvents = (prevT, nextT) => {
    const crossed = getCrossedEvents(missionMode, prevT, nextT);
    for (const evt of crossed) {
      lastEventId = evt.id;
      cineCam.onMissionEvent(evt);
      onCameraModeChange?.(cineCam.getMode());
      audio.onEvent(evt);
      onMissionEvent?.(evt);
    }
  };

  const startMission = (
    nextConfig,
    { autoStart = true, mode = missionMode, startTime = COUNTDOWN_START_S } = {},
  ) => {
    config = nextConfig;
    missionMode = mode;
    rebuildSimConfig();
    simTime = startTime;
    trailCount = 0;
    lastTrailTime = -999;
    lastPredictedAt = -999;
    lastEventId = null;
    smokePool.clear();
    rebuildTrailUpTo(Math.max(0, startTime));
    isRunning = autoStart;

    cineCam.setMode('launch-pad', { fromDirector: true, snap: true });
    onCameraModeChange?.('launch-pad');

    syncVisuals(true, true, 0);

    // Trigger initial countdown banner immediately if starting at T-10
    const evts = getMissionEvents(missionMode);
    if (startTime <= evts[0].t) {
      onMissionEvent?.(evts[0]);
    }
  };

  const previewSite = (site, gmst0 = 0) => {
    config = {
      name: 'LVM3 Standby',
      site,
      targetAltitudeKm: 550,
      inclinationDeg: Math.max(Math.abs(site.lat), 51.6),
    };
    simConfig = null;
    simTime = COUNTDOWN_START_S;
    earthMesh.rotation.y = gmst0;
    orientPlatform(site, gmst0);
    rocket.root.position.copy(_padPos).addScaledVector(_padNormal, PAD_ROCKET_SCALE * 0.004);
    rocket.root.quaternion.setFromUnitVectors(_upVec, _padNormal);
    rocket.root.scale.setScalar(PAD_ROCKET_SCALE);
    currentVisualScale = PAD_ROCKET_SCALE;
    rocket.root.visible = true;
    applyStageSeparation({
      rocket,
      state: evaluateVehicleMissionState(missionMode, COUNTDOWN_START_S),
      simTime: COUNTDOWN_START_S,
    });
    rocket.setExhaustStates({ s200: 0, l110: 0, c25: 0, timeSec: 0, altitudeKm: 0 });
    predLine.visible = false;
    trailGeometry.setDrawRange(0, 0);
    smokePool.clear();

    cineCam.setMode('launch-pad', { fromDirector: true, snap: true });
    onCameraModeChange?.('launch-pad');
    syncVisuals(false, true, 0);
  };

  const scrubTo = (targetTime) => {
    // Clamp timeline scrub precisely inside [T-10, timelineEndS]
    const endT = getTimelineEndSec(missionMode);
    const clamped = Math.max(COUNTDOWN_START_S, Math.min(targetTime, endT));
    const prevT = simTime;
    simTime = clamped;
    smokePool.clear();
    rebuildTrailUpTo(Math.max(0, clamped));
    lastPredictedAt = -999;

    // Emit latest crossed event banner for instant feedback without spamming audio
    const crossed = getCrossedEvents(missionMode, prevT, clamped);
    if (crossed.length > 0) {
      const latest = crossed[crossed.length - 1];
      lastEventId = latest.id;
      if (cineCam.isCinematicAuto() && latest.cameraMode) {
        cineCam.setMode(latest.cameraMode, { fromDirector: true });
        onCameraModeChange?.(cineCam.getMode());
      }
      onMissionEvent?.(latest);
    }

    syncVisuals(true, true, elapsed);
  };

  const jumpToEvent = (eventId) => {
    const evt = getMissionEvents(missionMode).find((e) => e.id === eventId);
    if (!evt) return;
    simTime = evt.t - (evt.kind === 'separation' ? 1.5 : 0);
    smokePool.clear();
    rebuildTrailUpTo(Math.max(0, simTime));
    lastPredictedAt = -999;
    lastEventId = evt.id;
    cineCam.setMode(evt.cameraMode || 'rocket-follow', { fromDirector: true, snap: true });
    onCameraModeChange?.(cineCam.getMode());
    onMissionEvent?.(evt);
    syncVisuals(true, true, elapsed);
  };

  const replayLastSeparation = () => {
    const seps = getMissionEvents(missionMode).filter(
      (e) => e.kind === 'separation' && e.t <= simTime + 2,
    );
    const target = seps.length > 0 ? seps[seps.length - 1] : getMissionEvents(missionMode).find((e) => e.kind === 'separation');
    if (target) jumpToEvent(target.id);
  };

  const skipToNextEvent = () => {
    const next = getMissionEvents(missionMode).find((e) => e.t > simTime + 0.5);
    if (next) jumpToEvent(next.id);
  };

  const resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) return;
    const w = Math.max(Math.floor(entry.contentRect.width), 1);
    const h = Math.max(Math.floor(entry.contentRect.height), 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  });
  resizeObserver.observe(container);

  const onControlStart = () => {
    cineCam.onUserControlStart();
    onCameraModeChange?.('free-orbit');
  };
  controls.addEventListener('start', onControlStart);

  const useTimer = typeof THREE.Timer === 'function';
  const timer = useTimer ? new THREE.Timer() : null;
  let lastTime = performance.now();
  let elapsed = 0;

  const renderFrame = (timestamp) => {
    if (disposed) return;

    let delta = 0.016;
    if (timer) {
      timer.update(timestamp);
      delta = Math.min(timer.getDelta(), 0.05);
    } else {
      delta = Math.min((timestamp - lastTime) / 1000, 0.05);
      lastTime = timestamp;
    }

    elapsed += delta;

    if (simConfig && isRunning) {
      const prevSim = simTime;
      const slowFactor = autoSlowMo ? getSlowMoFactor(missionMode, simTime) : 1.0;
      // Terminal countdown runs precisely at 1× real-time unless user explicitly scrubs/jumps
      const effectiveSpeed = simTime < 0 ? 1.0 : speedMultiplier * slowFactor;
      const dtSim = delta * effectiveSpeed;
      const nextSim = prevSim + dtSim;

      // Authoritative event crossing check (catches EVERY event even at 500x!)
      handleCrossedEvents(prevSim, nextSim);

      // Sub-step large time jumps so trajectory trail remains smooth
      const steps = Math.max(1, Math.min(18, Math.ceil(dtSim / 20)));
      const subDt = dtSim / steps;
      for (let i = 1; i <= steps; i++) {
        simTime = prevSim + subDt * i;
        if (simTime >= 0 && i < steps && simTime - lastTrailTime >= 15) {
          const stepState = evaluateLaunchState(simConfig, simTime);
          appendTrailPoint(stepState.threePos);
          lastTrailTime = simTime;
        }
      }

      // Emit billowing launch smoke clouds scaled proportionally to the R=12 planet & compact rocket
      const orbNow = evaluateLaunchState(simConfig, Math.max(0, simTime));
      if (simTime >= 0 && simTime < 45 && orbNow.altitudeKm < 28) {
        smokeSpawnAccum += delta * 60 * qualitySettings.smokeRate;
        while (smokeSpawnAccum >= 1) {
          smokeSpawnAccum -= 1;
          if (simTime < 14) {
            _smokeOrigin.copy(_padPos).addScaledVector(_padNormal, PAD_ROCKET_SCALE * 0.03);
            _smokeVel
              .set(
                (Math.random() - 0.5) * PAD_ROCKET_SCALE * 1.4,
                (Math.random() - 0.5) * PAD_ROCKET_SCALE * 0.5,
                (Math.random() - 0.5) * PAD_ROCKET_SCALE * 1.4,
              )
              .applyAxisAngle(_earthTiltAxis, 0);
            smokePool.spawn(_smokeOrigin, _smokeVel, PAD_ROCKET_SCALE * 0.45, 2.2);
          } else {
            _smokeOrigin
              .copy(rocket.root.position)
              .addScaledVector(new THREE.Vector3(0, -1, 0).applyQuaternion(rocket.root.quaternion), currentVisualScale * 0.14);
            _smokeVel.set(
              (Math.random() - 0.5) * currentVisualScale * 0.45,
              (Math.random() - 0.5) * currentVisualScale * 0.45,
              (Math.random() - 0.5) * currentVisualScale * 0.45,
            );
            smokePool.spawn(_smokeOrigin, _smokeVel, currentVisualScale * 0.28, 1.3);
          }
        }
      }

      syncVisuals(false, false, elapsed);
    } else if (config) {
      // Keep exhaust flicker & subtle shimmer alive even while paused on pad/mid-burn
      syncVisuals(false, false, elapsed);
    }

    smokePool.update(delta);

    const vNow = evaluateVehicleMissionState(missionMode, simTime);
    cineCam.update({
      dt: delta,
      rocketRoot: rocket.root,
      padGroup: platform.group,
      visualScale: currentVisualScale,
      flightPhase: vNow.flightPhase,
      allowMove: rocket.root.visible,
    });

    // Gently track camera-attached Earthshine fill light toward the current camera view target
    earthshineFill.position.copy(camera.position);
    earthshineFill.target.position.copy(controls.target);

    controls.update();
    renderer.render(scene, camera);
  };

  renderer.setAnimationLoop(renderFrame);

  return {
    startMission,
    previewSite,
    setMissionMode(mode) {
      missionMode = mode;
      rebuildSimConfig();
      syncVisuals(true, true, elapsed);
    },
    setPaused(paused) {
      isRunning = !paused;
    },
    setSpeedMultiplier(next) {
      speedMultiplier = Math.max(1, Number(next) || 1);
    },
    setCinematicMode(enabled) {
      cineCam.setCinematicAuto(enabled);
    },
    setAutoSlowMo(enabled) {
      autoSlowMo = Boolean(enabled);
    },
    setCameraMode(mode) {
      cineCam.setMode(mode, { fromDirector: false });
      onCameraModeChange?.(cineCam.getMode());
    },
    resetCamera() {
      cineCam.setMode('launch-pad', { fromDirector: true });
      cineCam.reset();
      onCameraModeChange?.('launch-pad');
    },
    setQuality(quality) {
      qualitySettings = resolveQuality(quality);
      renderer.setPixelRatio(qualitySettings.dpr);
    },
    setAudioOptions({ muted, volume, voiceEnabled }) {
      if (muted !== undefined) audio.setMuted(muted);
      if (volume !== undefined) audio.setVolume(volume);
      if (voiceEnabled !== undefined) audio.setVoiceEnabled(voiceEnabled);
    },
    scrubTo,
    jumpToEvent,
    replayLastSeparation,
    skipToNextEvent,
    resetMission() {
      if (!config) return;
      startMission(config, { autoStart: false, mode: missionMode, startTime: COUNTDOWN_START_S });
    },
    resetView() {
      cineCam.setMode('earth-view', { fromDirector: false });
      onCameraModeChange?.('earth-view');
    },
    clearMission() {
      simConfig = null;
      isRunning = false;
      simTime = COUNTDOWN_START_S;
      trailCount = 0;
      trailGeometry.setDrawRange(0, 0);
      predLine.visible = false;
      smokePool.clear();
      if (config?.site) previewSite(config.site, 0);
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();

      rocket.dispose();
      platform.dispose();
      smokePool.dispose();
      audio.dispose();

      padMarkerGeo.dispose();
      padMarkerMat.dispose();
      trailGeometry.dispose();
      trailMaterial.dispose();
      predGeometry.dispose();
      predMaterial.dispose();

      earthGeometry.dispose();
      earthMaterial.dispose();
      atmosphereGeometry.dispose();
      atmosphereMaterial.dispose();
      stars.geometry.dispose();
      stars.material.dispose();

      fallbackDay.dispose();
      fallbackNight.dispose();
      fallbackWater.dispose();
      fallbackBump.dispose();
      loadedTextures.forEach((t) => t.dispose());

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
    getLastEventId: () => lastEventId,
  };
}
