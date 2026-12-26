import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  evaluateLaunchState,
  buildPredictedOrbitPoints,
  surfacePointToThree,
} from '../services/launchSimulation.js';

const EARTH_RADIUS = 1.0;
const AXIAL_TILT_RAD = THREE.MathUtils.degToRad(23.44);
const INITIAL_CAMERA_POS = new THREE.Vector3(0.45, 0.72, 3.85);
const ORIGIN = new THREE.Vector3(0, 0, 0);
const SUN_DIRECTION = new THREE.Vector3(6.2, 2.1, 2.1).normalize();
const MAX_TRAIL_POINTS = 4800;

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
    const radius = 48 + rand() * 34;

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
    size: 0.18,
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

function createCraftHaloMaterial(dpr) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDpr: { value: dpr },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x5cd4ff) },
    },
    vertexShader: /* glsl */ `
      uniform float uDpr;
      uniform float uTime;

      void main() {
        float pulse = 1.0 + sin(uTime * 4.5) * 0.16;
        gl_PointSize = 26.0 * uDpr * pulse;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;

      void main() {
        float dist = length(gl_PointCoord - vec2(0.5));
        if (dist > 0.5) discard;
        float core = smoothstep(0.22, 0.04, dist);
        float ring = smoothstep(0.46, 0.37, dist) - smoothstep(0.33, 0.25, dist);
        gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.85), clamp(core + ring * 0.9, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
}

/**
 * Mounts the dedicated Stage 3 SIMULATED Launch & Circular Orbit scene.
 */
export function createLaunchScene(container, { onStateUpdate } = {}) {
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 200);
  camera.position.copy(INITIAL_CAMERA_POS);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;
  controls.enablePan = false;
  controls.minDistance = 1.55;
  controls.maxDistance = 6.8;
  controls.rotateSpeed = 0.65;
  controls.target.set(0, 0, 0);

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

  const atmosphereGeometry = new THREE.SphereGeometry(EARTH_RADIUS * 1.09, 64, 64);
  const atmosphereMaterial = createAtmosphereMaterial();
  const atmosphereMesh = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
  scene.add(atmosphereMesh);

  // Launch pad pin on Earth surface
  const padGeometry = new THREE.SphereGeometry(0.017, 16, 16);
  const padMaterial = new THREE.MeshBasicMaterial({ color: 0xe89b4c });
  const padMesh = new THREE.Mesh(padGeometry, padMaterial);
  padMesh.visible = false;
  tiltGroup.add(padMesh);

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
    opacity: 0.96,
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
    dashSize: 0.052,
    gapSize: 0.036,
    transparent: true,
    opacity: 0.85,
  });
  const predLine = new THREE.Line(predGeometry, predMaterial);
  predLine.visible = false;
  predLine.frustumCulled = false;
  tiltGroup.add(predLine);

  // Spacecraft marker (bright pulsing sprite)
  const craftGeometry = new THREE.BufferGeometry();
  const craftPos = new Float32Array(3);
  craftGeometry.setAttribute('position', new THREE.BufferAttribute(craftPos, 3));
  const craftMaterial = createCraftHaloMaterial(dpr);
  const craftMesh = new THREE.Points(craftGeometry, craftMaterial);
  craftMesh.visible = false;
  craftMesh.renderOrder = 10;
  tiltGroup.add(craftMesh);

  // Simulation state
  let config = null;
  let simTime = 0;
  let isRunning = false;
  let speedMultiplier = 60;
  let trailCount = 0;
  let lastTrailTime = -1;
  let lastPredictedAt = -1;
  let lastUiUpdateAt = 0;
  let cameraTargetPos = null;

  const focusOnPointWorld = (localVec, distance = 3.55) => {
    const worldDir = new THREE.Vector3(localVec.x, localVec.y, localVec.z)
      .normalize()
      .applyAxisAngle(new THREE.Vector3(0, 0, 1), AXIAL_TILT_RAD);
    cameraTargetPos = worldDir.multiplyScalar(distance);
  };

  const appendTrailPoint = (pos) => {
    if (trailCount >= MAX_TRAIL_POINTS) {
      // Shift buffer cleanly so the most recent path stays dense and smooth
      trailPositions.copyWithin(0, 3);
      trailCount = MAX_TRAIL_POINTS - 1;
    }
    trailPositions[trailCount * 3] = pos.x;
    trailPositions[trailCount * 3 + 1] = pos.y;
    trailPositions[trailCount * 3 + 2] = pos.z;
    trailCount += 1;
    trailAttr.needsUpdate = true;
    trailGeometry.setDrawRange(0, trailCount);
  };

  const syncVisuals = (forcePredicted = false, forceEmit = false) => {
    if (!config) return;

    const state = evaluateLaunchState(config, simTime);
    earthMesh.rotation.y = state.gmst;

    const padPos = surfacePointToThree(
      config.site.lat,
      config.site.lon,
      state.gmst,
      EARTH_RADIUS * 1.006,
    );
    padMesh.position.set(padPos.x, padPos.y, padPos.z);
    padMesh.visible = true;

    craftPos[0] = state.threePos.x;
    craftPos[1] = state.threePos.y;
    craftPos[2] = state.threePos.z;
    craftGeometry.attributes.position.needsUpdate = true;
    craftMesh.visible = true;

    // Color shifts subtly: amber during ASCENT, luminous cyan once in ORBIT
    craftMaterial.uniforms.uColor.value.setHex(
      state.phase === 'ASCENT' ? 0xf2a357 : 0x5cd4ff,
    );

    if (trailCount === 0 || simTime - lastTrailTime >= Math.max(4, speedMultiplier * 0.16)) {
      appendTrailPoint(state.threePos);
      lastTrailTime = simTime;
    }

    if (forcePredicted || lastPredictedAt < 0 || simTime - lastPredictedAt >= 20) {
      const nextPts = buildPredictedOrbitPoints(config, state, predSegments);
      predPositions.set(nextPts);
      predAttr.needsUpdate = true;
      predLine.computeLineDistances();
      predLine.visible = true;
      lastPredictedAt = simTime;
    }

    const nowMs = performance.now();
    if (forceEmit || nowMs - lastUiUpdateAt >= 80) {
      lastUiUpdateAt = nowMs;
      onStateUpdate?.(state);
    }
  };

  const startMission = (nextConfig, { autoStart = true } = {}) => {
    config = nextConfig;
    simTime = 0;
    trailCount = 0;
    lastTrailTime = -1;
    lastPredictedAt = -1;
    trailGeometry.setDrawRange(0, 0);
    isRunning = autoStart;

    const initial = evaluateLaunchState(config, 0);
    appendTrailPoint(initial.threePos);
    lastTrailTime = 0;
    syncVisuals(true, true);

    focusOnPointWorld(initial.threePos, 3.65);
  };

  const previewSite = (site, gmst0 = 0) => {
    earthMesh.rotation.y = gmst0;
    const p = surfacePointToThree(site.lat, site.lon, gmst0, EARTH_RADIUS * 1.006);
    padMesh.position.set(p.x, p.y, p.z);
    padMesh.visible = true;
    focusOnPointWorld(p, 3.85);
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
    cameraTargetPos = null;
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
    craftMaterial.uniforms.uTime.value = elapsed;

    if (config && isRunning) {
      const prevSim = simTime;
      const dtSim = delta * speedMultiplier;

      // Sub-step large time jumps so the solid travelled line remains smooth
      const steps = Math.max(1, Math.min(18, Math.ceil(dtSim / 25)));
      const subDt = dtSim / steps;
      for (let i = 1; i <= steps; i++) {
        simTime = prevSim + subDt * i;
        const stepState = evaluateLaunchState(config, simTime);
        if (i < steps && simTime - lastTrailTime >= 15) {
          appendTrailPoint(stepState.threePos);
          lastTrailTime = simTime;
        }
      }

      syncVisuals(false, false);
    }

    if (cameraTargetPos) {
      camera.position.lerp(cameraTargetPos, Math.min(1, delta * 3.8));
      controls.target.lerp(ORIGIN, Math.min(1, delta * 3.8));
      if (camera.position.distanceTo(cameraTargetPos) < 0.015) {
        cameraTargetPos = null;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  };

  renderer.setAnimationLoop(renderFrame);

  return {
    startMission,
    previewSite,
    setPaused(paused) {
      isRunning = !paused;
    },
    setSpeedMultiplier(next) {
      speedMultiplier = Math.max(1, Number(next) || 1);
    },
    resetMission() {
      if (!config) return;
      startMission(config, { autoStart: false });
    },
    resetView() {
      cameraTargetPos = INITIAL_CAMERA_POS.clone();
    },
    clearMission() {
      config = null;
      isRunning = false;
      simTime = 0;
      trailCount = 0;
      trailGeometry.setDrawRange(0, 0);
      predLine.visible = false;
      craftMesh.visible = false;
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();

      padGeometry.dispose();
      padMaterial.dispose();
      trailGeometry.dispose();
      trailMaterial.dispose();
      predGeometry.dispose();
      predMaterial.dispose();
      craftGeometry.dispose();
      craftMaterial.dispose();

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
  };
}
