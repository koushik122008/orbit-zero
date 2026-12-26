import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  propagateCatalog,
  computeObjectSnapshot,
  KM_TO_WORLD,
} from '../services/orbitCatalog.js';
import {
  evaluateSimulatedMissionEciKm,
  evaluateDemoThreatEciKm,
} from '../services/screeningMath.js';

const EARTH_RADIUS = 1.0;
const AXIAL_TILT_RAD = THREE.MathUtils.degToRad(23.44);
const INITIAL_CAMERA_POS = new THREE.Vector3(0.48, 0.68, 3.92);
const ORIGIN = new THREE.Vector3(0, 0, 0);
const SUN_DIRECTION = new THREE.Vector3(6.2, 2.1, 2.1).normalize();

/**
 * Generates a lightweight seamless-feeling procedural Earth texture fallback
 * in case a local texture file fails to load.
 */
function createFallbackEarthTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#c8d8ea');
  grad.addColorStop(0.12, '#18365b');
  grad.addColorStop(0.5, '#0b2244');
  grad.addColorStop(0.88, '#163358');
  grad.addColorStop(1, '#c4d5e8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Simple stylized landmasses as graceful fallback only
  ctx.fillStyle = '#254a3f';
  const blobs = [
    [130, 82, 46, 28],
    [168, 165, 22, 42],
    [275, 76, 48, 22],
    [278, 134, 30, 38],
    [358, 86, 56, 30],
    [408, 178, 28, 18],
  ];
  blobs.forEach(([x, y, rx, ry]) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0.2, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Generates a subtle procedural cloud veil texture for slow upper-atmosphere parallax.
 */
function createCloudTexture() {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);

  // Deterministic pseudo-random generator for stable visual composition
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 240; i++) {
    const cx = rand() * width;
    const cy = 18 + rand() * (height - 36);
    const rx = 14 + rand() * 52;
    const ry = 4 + rand() * 14;
    const alpha = 0.04 + rand() * 0.1;

    const drawPuff = (x) => {
      const g = ctx.createRadialGradient(x, cy, 0, x, cy, rx);
      g.addColorStop(0, `rgba(220, 236, 255, ${alpha})`);
      g.addColorStop(0.6, `rgba(205, 224, 248, ${alpha * 0.45})`);
      g.addColorStop(1, 'rgba(205, 224, 248, 0)');
      ctx.save();
      ctx.translate(x, cy);
      ctx.scale(1, ry / rx);
      ctx.translate(-x, -cy);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, cy, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    drawPuff(cx);
    if (cx - rx < 0) drawPuff(cx + width);
    if (cx + rx > width) drawPuff(cx - width);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

/**
 * Generates a solid 1x1 data texture used as a neutral fallback for optional maps.
 */
function createSolidDataTexture(r, g, b, a = 255) {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a deep-space starfield shell with subtle magnitude and color variation.
 */
function createStarfield() {
  const count = 2600;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  let seed = 9187;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const radius = 48 + rand() * 38;

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

    const brightness = 0.35 + Math.pow(rand(), 2.6) * 0.65;
    const tint = rand();
    let r = brightness;
    let g = brightness;
    let b = brightness;
    if (tint < 0.28) {
      // Cool blue-white star
      r *= 0.78;
      g *= 0.89;
      b *= 1.05;
    } else if (tint > 0.88) {
      // Faint warm amber star
      r *= 1.05;
      g *= 0.88;
      b *= 0.72;
    }

    colors[i * 3] = Math.min(1, r);
    colors[i * 3 + 1] = Math.min(1, g);
    colors[i * 3 + 2] = Math.min(1, b);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 0.19,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });

  return { mesh: new THREE.Points(geometry, material), geometry, material };
}

/**
 * Creates a subtle equatorial orbital reference ring for mission-control context.
 */
function createOrbitalReferenceRing() {
  const segments = 180;
  const radius = 1.28;
  const positions = new Float32Array((segments + 1) * 3);

  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = Math.sin(angle) * radius;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const material = new THREE.LineBasicMaterial({
    color: 0x5bb8ff,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });

  return { line: new THREE.Line(geometry, material), geometry, material };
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

        // Subtle topographic shade contrast from height map
        float h = texture2D(uBumpMap, vUv).r;
        float hx = texture2D(uBumpMap, vUv + vec2(0.0014, 0.0)).r;
        float hy = texture2D(uBumpMap, vUv + vec2(0.0, 0.0028)).r;
        float relief = clamp((h - hx) * 1.8 + (h - hy) * 1.2, -0.16, 0.16);

        float ndl = dot(N, L);
        float diffuse = smoothstep(-0.18, 0.85, ndl);
        float dayLit = max(ndl, 0.0);

        // Keep dark side dimly legible like Earthshine / instrument visibility
        vec3 ambient = dayColor * vec3(0.055, 0.08, 0.14);
        vec3 litDay = dayColor * (0.3 + 1.05 * diffuse + relief * dayLit);

        // Ocean specular glint (subtle and crisp to avoid milky patches)
        vec3 H = normalize(L + V);
        float specPow = mix(40.0, 128.0, waterMask);
        float spec = pow(max(dot(N, H), 0.0), specPow) * waterMask * smoothstep(0.12, 0.45, ndl);
        vec3 oceanGlint = vec3(0.78, 0.90, 1.0) * spec * 0.16;

        // Twilight scattering band along the terminator
        float twilight = exp(-pow(ndl * 6.0, 2.0));
        vec3 twilightGlow = mix(vec3(0.14, 0.38, 0.82), vec3(0.84, 0.42, 0.2), 0.28) * twilight * 0.18;

        // Isolate warm city lights from earth-night.jpg (filtering out its blue ambient tint)
        float nightMask = 1.0 - smoothstep(-0.14, 0.08, ndl);
        float citySignal = max(nightRaw.r - nightRaw.b * 0.72, 0.0);
        float cityStrength = smoothstep(0.05, 0.48, citySignal);
        vec3 cityLights = vec3(1.0, 0.74, 0.36) * cityStrength * nightMask * 1.35;

        // Crisp atmospheric Fresnel rim kept tight to the horizon
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.8);
        float sunSide = smoothstep(-0.3, 0.65, ndl);
        vec3 limbGlow = uAtmosphereColor * fresnel * (0.16 + 0.66 * sunSide);

        vec3 color = ambient + litDay * smoothstep(-0.22, 0.26, ndl) + oceanGlint + twilightGlow + cityLights + limbGlow;

        // Gentle filmic shoulder so bright clouds/poles stay detailed
        color = color / (color + vec3(0.82));
        color *= 1.52;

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

        // On the BackSide sphere, dot(-N, V) is 0 at the outer silhouette and rises toward Earth's limb.
        float ndv = clamp(dot(-N, V), 0.0, 1.0);
        float glow = pow(ndv, 3.6) * 1.95;
        float sunWeight = 0.2 + 0.8 * smoothstep(-0.3, 0.65, dot(N, L));
        float intensity = clamp(glow * sunWeight, 0.0, 1.0);

        gl_FragColor = vec4(uGlowColor, intensity);
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}

function createGpuPointsMaterial(dpr) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDpr: { value: dpr },
    },
    vertexShader: /* glsl */ `
      uniform float uDpr;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = aColor;
        vAlpha = aAlpha;

        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        if (aAlpha <= 0.01) {
          gl_PointSize = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }

        float distScale = clamp(3.8 / max(-mvPosition.z, 0.5), 0.72, 1.85);
        gl_PointSize = aSize * uDpr * distScale;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        float dist = length(gl_PointCoord - vec2(0.5));
        if (dist > 0.5) discard;

        float core = smoothstep(0.5, 0.12, dist);
        float hot = smoothstep(0.24, 0.0, dist);
        vec3 col = mix(vColor, vec3(1.0), hot * 0.55);
        float alpha = core * vAlpha;

        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });
}

function createSelectionReticleMaterial(dpr) {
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
        float pulse = 1.0 + sin(uTime * 3.8) * 0.14;
        gl_PointSize = 30.0 * uDpr * pulse;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;

      void main() {
        float dist = length(gl_PointCoord - vec2(0.5));
        if (dist > 0.5) discard;

        float ring = smoothstep(0.46, 0.39, dist) - smoothstep(0.35, 0.28, dist);
        float center = smoothstep(0.15, 0.06, dist);
        float alpha = clamp(ring * 0.95 + center * 0.85, 0.0, 1.0);

        gl_FragColor = vec4(mix(uColor, vec3(1.0), center * 0.7), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  });
}

/**
 * Mounts the Orbit Zero interactive 3D Earth scene into a DOM container.
 * Returns imperative helpers for resetting the camera, loading a GP catalog,
 * clearing selection, and cleanly disposing WebGL resources.
 */
export function createEarthScene(
  container,
  { onInteract, onTelemetry, onSelectObject, onCatalogStats } = {},
) {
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
  controls.minDistance = 1.6;
  controls.maxDistance = 6.5;
  controls.rotateSpeed = 0.62;
  controls.zoomSpeed = 0.85;
  controls.target.set(0, 0, 0);

  let isResetting = false;
  let interacted = false;

  const markInteracted = () => {
    isResetting = false;
    cameraFocusPos = null;
    if (!interacted) {
      interacted = true;
      onInteract?.();
    }
  };
  controls.addEventListener('start', markInteracted);

  // Reduced motion check
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduceMotion = reducedMotionQuery.matches;
  const onMotionChange = (e) => {
    reduceMotion = e.matches;
  };
  reducedMotionQuery.addEventListener('change', onMotionChange);

  // Lighting for subtle cloud sphere
  const ambientLight = new THREE.AmbientLight(0x284369, 0.45);
  scene.add(ambientLight);
  const sunLight = new THREE.DirectionalLight(0xeef6ff, 1.35);
  sunLight.position.copy(SUN_DIRECTION).multiplyScalar(10);
  scene.add(sunLight);

  // Starfield
  const stars = createStarfield();
  scene.add(stars.mesh);

  // Axial tilt group
  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.z = AXIAL_TILT_RAD;
  scene.add(tiltGroup);

  // Reference orbital ring
  const orbitRing = createOrbitalReferenceRing();
  tiltGroup.add(orbitRing.line);

  // Initial safe fallback textures swapped immediately as local maps load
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
  // Start facing Europe / Africa / Indian & Atlantic oceans
  earthMesh.rotation.y = -Math.PI * 0.62;
  tiltGroup.add(earthMesh);

  // Load high-resolution bundled local textures from /public/textures
  const loadedTextures = [];
  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const applyLocalTexture = (url, uniformKey, onFallback) => {
    loader.load(
      url,
      (tex) => {
        if (disposed) {
          tex.dispose();
          return;
        }
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.anisotropy = Math.min(maxAniso, 8);
        loadedTextures.push(tex);
        earthMaterial.uniforms[uniformKey].value = tex;
        earthMaterial.needsUpdate = true;
      },
      undefined,
      () => {
        onFallback?.();
      },
    );
  };

  let disposed = false;
  applyLocalTexture('/textures/earth-blue-marble.jpg', 'uDayMap');
  applyLocalTexture('/textures/earth-night.jpg', 'uNightMap');
  applyLocalTexture('/textures/earth-water.png', 'uWaterMap');
  applyLocalTexture('/textures/earth-topology.png', 'uBumpMap');

  // Subtle rotating cloud shell
  const cloudTexture = createCloudTexture();
  const cloudGeometry = new THREE.SphereGeometry(EARTH_RADIUS * 1.011, 48, 48);
  const cloudMaterial = new THREE.MeshLambertMaterial({
    map: cloudTexture,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const cloudMesh = new THREE.Mesh(cloudGeometry, cloudMaterial);
  tiltGroup.add(cloudMesh);

  // Outer Fresnel atmosphere glow
  const atmosphereGeometry = new THREE.SphereGeometry(EARTH_RADIUS * 1.09, 64, 64);
  const atmosphereMaterial = createAtmosphereMaterial();
  const atmosphereMesh = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
  scene.add(atmosphereMesh);

  // Resize observer keeps aspect crisp when window or panel layout changes
  let viewportWidth = width;
  let viewportHeight = height;
  const resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) return;
    const w = Math.max(Math.floor(entry.contentRect.width), 1);
    const h = Math.max(Math.floor(entry.contentRect.height), 1);
    viewportWidth = w;
    viewportHeight = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  });
  resizeObserver.observe(container);

  // ---------- Stage 2: GPU Points Catalog & Selection ----------
  let catalog = null;
  let catalogPositions = null;
  let catalogAlphas = null;
  let pointsMesh = null;
  let pointsGeometry = null;
  let pointsMaterial = null;
  let selectedIndex = -1;
  let lastPropagatedAt = 0;
  let cloudDriftRad = 0;
  let latestGmst = 0;

  const reticleGeometry = new THREE.BufferGeometry();
  const reticlePos = new Float32Array(3);
  reticleGeometry.setAttribute('position', new THREE.BufferAttribute(reticlePos, 3));
  const reticleMaterial = createSelectionReticleMaterial(dpr);
  const reticleMesh = new THREE.Points(reticleGeometry, reticleMaterial);
  reticleMesh.visible = false;
  reticleMesh.renderOrder = 10;
  tiltGroup.add(reticleMesh);

  const disposePointsLayer = () => {
    if (pointsMesh) {
      tiltGroup.remove(pointsMesh);
      pointsMesh = null;
    }
    pointsGeometry?.dispose();
    pointsMaterial?.dispose();
    pointsGeometry = null;
    pointsMaterial = null;
    catalogPositions = null;
    catalogAlphas = null;
  };

  const syncReticleToSelection = () => {
    if (
      !catalog ||
      selectedIndex < 0 ||
      selectedIndex >= catalog.objects.length ||
      !catalogPositions ||
      !catalogAlphas ||
      catalogAlphas[selectedIndex] <= 0.01
    ) {
      reticleMesh.visible = false;
      return;
    }
    reticlePos[0] = catalogPositions[selectedIndex * 3];
    reticlePos[1] = catalogPositions[selectedIndex * 3 + 1];
    reticlePos[2] = catalogPositions[selectedIndex * 3 + 2];
    reticleGeometry.attributes.position.needsUpdate = true;

    const obj = catalog.objects[selectedIndex];
    reticleMaterial.uniforms.uColor.value.setHex(
      obj.type === 'satellite' ? 0x5cd4ff : 0xf2a357,
    );
    reticleMesh.visible = true;
  };

  let externalClockMs = null;

  const getActiveClockMs = () =>
    Number.isFinite(externalClockMs) ? externalClockMs : Date.now();

  const emitSelectedSnapshot = (nowDate = new Date(getActiveClockMs())) => {
    if (!onSelectObject) return;
    if (!catalog || selectedIndex < 0 || selectedIndex >= catalog.objects.length) {
      onSelectObject(null);
      return;
    }
    const obj = catalog.objects[selectedIndex];
    const snap = computeObjectSnapshot(obj, nowDate);
    onSelectObject(snap);
  };

  const propagateNow = (forceStats = false) => {
    if (!catalog || !catalogPositions || !catalogAlphas || !pointsGeometry) return;
    const nowDate = new Date(getActiveClockMs());
    const result = propagateCatalog(catalog, nowDate, catalogPositions, catalogAlphas);
    latestGmst = result.gmst;
    earthMesh.rotation.y = latestGmst;

    pointsGeometry.attributes.position.needsUpdate = true;
    pointsGeometry.attributes.aAlpha.needsUpdate = true;

    syncReticleToSelection();
    if (selectedIndex >= 0) {
      emitSelectedSnapshot(nowDate);
    }

    if (forceStats && onCatalogStats) {
      onCatalogStats({
        satellites: result.propagatedSatellites,
        debris: result.propagatedDebris,
        totalCached: catalog.counts.total,
        failed: result.failed,
        fetchedAt: catalog.fetchedAt,
        source: catalog.source,
      });
    }
  };

  const setCatalog = (nextCatalog) => {
    disposePointsLayer();
    catalog = nextCatalog;
    selectedIndex = -1;
    reticleMesh.visible = false;
    onSelectObject?.(null);

    if (!catalog || !catalog.objects || catalog.objects.length === 0) return;

    const count = catalog.objects.length;
    catalogPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    catalogAlphas = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const isSat = catalog.objects[i].type === 'satellite';
      if (isSat) {
        colors[i * 3] = 0.36;
        colors[i * 3 + 1] = 0.83;
        colors[i * 3 + 2] = 1.0;
        sizes[i] = 10.5;
        catalogAlphas[i] = 1.0;
      } else {
        colors[i * 3] = 0.93;
        colors[i * 3 + 1] = 0.61;
        colors[i * 3 + 2] = 0.31;
        sizes[i] = 4.6;
        catalogAlphas[i] = 0.72;
      }
    }

    pointsGeometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(catalogPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const alphaAttr = new THREE.BufferAttribute(catalogAlphas, 1);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);

    pointsGeometry.setAttribute('position', posAttr);
    pointsGeometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    pointsGeometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    pointsGeometry.setAttribute('aAlpha', alphaAttr);

    pointsMaterial = createGpuPointsMaterial(dpr);
    pointsMesh = new THREE.Points(pointsGeometry, pointsMaterial);
    pointsMesh.frustumCulled = false;
    tiltGroup.add(pointsMesh);

    lastPropagatedAt = performance.now();
    propagateNow(true);
  };

  // Screen-space point picking with Earth-sphere occlusion check
  const tmpWorld = new THREE.Vector3();
  const tmpProj = new THREE.Vector3();
  const tmpRayDir = new THREE.Vector3();
  const tmpToCenter = new THREE.Vector3();

  const isOccludedByEarth = (pointWorld) => {
    tmpRayDir.copy(pointWorld).sub(camera.position);
    const distToPoint = tmpRayDir.length();
    if (distToPoint <= 0.0001) return false;
    tmpRayDir.divideScalar(distToPoint);

    tmpToCenter.copy(ORIGIN).sub(camera.position);
    const proj = tmpToCenter.dot(tmpRayDir);
    if (proj <= 0 || proj >= distToPoint) return false;

    const d2 = tmpToCenter.lengthSq() - proj * proj;
    const occluderRadius = EARTH_RADIUS * 0.99;
    if (d2 >= occluderRadius * occluderRadius) return false;

    const hitDist = proj - Math.sqrt(occluderRadius * occluderRadius - d2);
    return hitDist > 0 && hitDist < distToPoint;
  };

  const pickPointAtClientPos = (clientX, clientY) => {
    if (!catalog || !catalogPositions || !catalogAlphas || !pointsMesh) return -1;

    const rect = renderer.domElement.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    // Update matrices cleanly for accurate screen projection
    tiltGroup.updateMatrixWorld(true);
    const worldMat = pointsMesh.matrixWorld;

    let bestIdx = -1;
    let bestScore = Infinity;
    const maxRadiusPx = 15;

    for (let i = 0; i < catalog.objects.length; i++) {
      if (catalogAlphas[i] <= 0.01) continue;

      tmpWorld.set(
        catalogPositions[i * 3],
        catalogPositions[i * 3 + 1],
        catalogPositions[i * 3 + 2],
      );
      tmpWorld.applyMatrix4(worldMat);

      tmpProj.copy(tmpWorld).project(camera);
      if (tmpProj.z < -1 || tmpProj.z > 1) continue;

      const sx = (tmpProj.x * 0.5 + 0.5) * viewportWidth;
      const sy = (-tmpProj.y * 0.5 + 0.5) * viewportHeight;
      const dx = sx - px;
      const dy = sy - py;
      const distPx = Math.hypot(dx, dy);
      if (distPx > maxRadiusPx) continue;

      if (isOccludedByEarth(tmpWorld)) continue;

      // Gently prioritize satellites/stations when overlapping debris within ~4px
      const isSat = catalog.objects[i].type === 'satellite';
      const score = isSat ? Math.max(0, distPx - 4.0) : distPx;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    return bestIdx;
  };

  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerDownActive = false;
  let lastHoverCheck = 0;

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    pointerDownActive = true;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
  };

  const onPointerUp = (e) => {
    if (!pointerDownActive) return;
    pointerDownActive = false;
    const moved = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
    if (moved > 6) return;

    const hitIdx = pickPointAtClientPos(e.clientX, e.clientY);
    selectedIndex = hitIdx;
    syncReticleToSelection();
    emitSelectedSnapshot(new Date(getActiveClockMs()));
  };

  const onPointerMove = (e) => {
    if (pointerDownActive) return;
    const now = performance.now();
    if (now - lastHoverCheck < 80) return;
    lastHoverCheck = now;

    if (!catalog) return;
    const hitIdx = pickPointAtClientPos(e.clientX, e.clientY);
    renderer.domElement.style.cursor = hitIdx >= 0 ? 'pointer' : '';
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);

  // ---------- Stage 4: Screening Alert Pair Highlight & Synthetic Objects ----------
  const highlightGroup = new THREE.Group();
  highlightGroup.visible = false;
  tiltGroup.add(highlightGroup);

  const primaryOrbitGeo = new THREE.BufferGeometry();
  const primaryOrbitMat = new THREE.LineBasicMaterial({
    color: 0x5cd4ff,
    transparent: true,
    opacity: 0.92,
  });
  const primaryOrbitLine = new THREE.Line(primaryOrbitGeo, primaryOrbitMat);
  highlightGroup.add(primaryOrbitLine);

  const secondaryOrbitGeo = new THREE.BufferGeometry();
  const secondaryOrbitMat = new THREE.LineBasicMaterial({
    color: 0xf26b5e,
    transparent: true,
    opacity: 0.92,
  });
  const secondaryOrbitLine = new THREE.Line(secondaryOrbitGeo, secondaryOrbitMat);
  highlightGroup.add(secondaryOrbitLine);

  const tcaSegGeo = new THREE.BufferGeometry();
  const tcaSegPos = new Float32Array(6);
  tcaSegGeo.setAttribute('position', new THREE.BufferAttribute(tcaSegPos, 3));
  const tcaSegMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
  });
  const tcaSegLine = new THREE.Line(tcaSegGeo, tcaSegMat);
  highlightGroup.add(tcaSegLine);

  const tcaPrimaryMarkerGeo = new THREE.BufferGeometry();
  const tcaPrimaryMarkerPos = new Float32Array(3);
  tcaPrimaryMarkerGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(tcaPrimaryMarkerPos, 3),
  );
  const tcaPrimaryMarkerMat = createSelectionReticleMaterial(dpr);
  tcaPrimaryMarkerMat.uniforms.uColor.value.setHex(0x5cd4ff);
  const tcaPrimaryMarker = new THREE.Points(
    tcaPrimaryMarkerGeo,
    tcaPrimaryMarkerMat,
  );
  tcaPrimaryMarker.renderOrder = 11;
  highlightGroup.add(tcaPrimaryMarker);

  const tcaSecondaryMarkerGeo = new THREE.BufferGeometry();
  const tcaSecondaryMarkerPos = new Float32Array(3);
  tcaSecondaryMarkerGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(tcaSecondaryMarkerPos, 3),
  );
  const tcaSecondaryMarkerMat = createSelectionReticleMaterial(dpr);
  tcaSecondaryMarkerMat.uniforms.uColor.value.setHex(0xf26b5e);
  const tcaSecondaryMarker = new THREE.Points(
    tcaSecondaryMarkerGeo,
    tcaSecondaryMarkerMat,
  );
  tcaSecondaryMarker.renderOrder = 11;
  highlightGroup.add(tcaSecondaryMarker);

  // Live synthetic markers (user SIMULATED launch & DEMO-THREAT-SIM)
  let syntheticState = { simulatedMission: null, demoThreat: null };
  const simCraftGeo = new THREE.BufferGeometry();
  const simCraftPos = new Float32Array(3);
  simCraftGeo.setAttribute('position', new THREE.BufferAttribute(simCraftPos, 3));
  const simCraftMat = createSelectionReticleMaterial(dpr);
  simCraftMat.uniforms.uColor.value.setHex(0x7ee8ff);
  const simCraftMesh = new THREE.Points(simCraftGeo, simCraftMat);
  simCraftMesh.visible = false;
  simCraftMesh.renderOrder = 9;
  tiltGroup.add(simCraftMesh);

  const demoMarkerGeo = new THREE.BufferGeometry();
  const demoMarkerPos = new Float32Array(3);
  demoMarkerGeo.setAttribute('position', new THREE.BufferAttribute(demoMarkerPos, 3));
  const demoMarkerMat = createSelectionReticleMaterial(dpr);
  demoMarkerMat.uniforms.uColor.value.setHex(0xf26b5e);
  const demoMarkerMesh = new THREE.Points(demoMarkerGeo, demoMarkerMat);
  demoMarkerMesh.visible = false;
  demoMarkerMesh.renderOrder = 9;
  tiltGroup.add(demoMarkerMesh);

  let cameraFocusPos = null;
  const syncSyntheticMarkers = (nowMs) => {
    if (syntheticState.simulatedMission) {
      const p = evaluateSimulatedMissionEciKm(syntheticState.simulatedMission, nowMs);
      simCraftPos[0] = p.x * KM_TO_WORLD;
      simCraftPos[1] = p.z * KM_TO_WORLD;
      simCraftPos[2] = -p.y * KM_TO_WORLD;
      simCraftGeo.attributes.position.needsUpdate = true;
      simCraftMesh.visible = true;
    } else {
      simCraftMesh.visible = false;
    }

    if (syntheticState.demoThreat) {
      const d = evaluateDemoThreatEciKm(syntheticState.demoThreat, nowMs);
      demoMarkerPos[0] = d.x * KM_TO_WORLD;
      demoMarkerPos[1] = d.z * KM_TO_WORLD;
      demoMarkerPos[2] = -d.y * KM_TO_WORLD;
      demoMarkerGeo.attributes.position.needsUpdate = true;
      demoMarkerMesh.visible = true;
    } else {
      demoMarkerMesh.visible = false;
    }
  };

  const setSyntheticObjects = (next) => {
    syntheticState = {
      simulatedMission: next?.simulatedMission ?? null,
      demoThreat: next?.demoThreat ?? null,
    };
    syncSyntheticMarkers(Date.now());
  };

  const setHighlightPair = (payload) => {
    if (!payload) {
      highlightGroup.visible = false;
      cameraFocusPos = null;
      return;
    }

    const {
      primaryPath,
      secondaryPath,
      primaryTcaEciKm,
      secondaryTcaEciKm,
      severityColor,
    } = payload;

    primaryOrbitGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(primaryPath, 3),
    );
    secondaryOrbitGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(secondaryPath, 3),
    );
    secondaryOrbitMat.color.set(severityColor || '#f26b5e');
    tcaSecondaryMarkerMat.uniforms.uColor.value.set(severityColor || '#f26b5e');

    const px = primaryTcaEciKm.x * KM_TO_WORLD;
    const py = primaryTcaEciKm.z * KM_TO_WORLD;
    const pz = -primaryTcaEciKm.y * KM_TO_WORLD;
    const sx = secondaryTcaEciKm.x * KM_TO_WORLD;
    const sy = secondaryTcaEciKm.z * KM_TO_WORLD;
    const sz = -secondaryTcaEciKm.y * KM_TO_WORLD;

    tcaPrimaryMarkerPos[0] = px;
    tcaPrimaryMarkerPos[1] = py;
    tcaPrimaryMarkerPos[2] = pz;
    tcaPrimaryMarkerGeo.attributes.position.needsUpdate = true;

    tcaSecondaryMarkerPos[0] = sx;
    tcaSecondaryMarkerPos[1] = sy;
    tcaSecondaryMarkerPos[2] = sz;
    tcaSecondaryMarkerGeo.attributes.position.needsUpdate = true;

    tcaSegPos[0] = px;
    tcaSegPos[1] = py;
    tcaSegPos[2] = pz;
    tcaSegPos[3] = sx;
    tcaSegPos[4] = sy;
    tcaSegPos[5] = sz;
    tcaSegGeo.attributes.position.needsUpdate = true;

    highlightGroup.visible = true;

    // Frame camera smoothly toward the TCA conjunction point
    const worldDir = new THREE.Vector3(px, py, pz)
      .normalize()
      .applyAxisAngle(new THREE.Vector3(0, 0, 1), AXIAL_TILT_RAD);
    cameraFocusPos = worldDir.multiplyScalar(3.45);
    isResetting = false;
  };

  // Animation loop using THREE.Timer (falls back gracefully if unavailable)
  const useTimer = typeof THREE.Timer === 'function';
  const timer = useTimer ? new THREE.Timer() : null;
  let lastTime = performance.now();
  let lastTelemetryAt = 0;
  let elapsedSec = 0;

  const invTiltMatrix = new THREE.Matrix4();
  const localCamPos = new THREE.Vector3();

  const emitTelemetry = (now) => {
    if (!onTelemetry || now - lastTelemetryAt < 140) return;
    lastTelemetryAt = now;

    // Approximate sub-camera latitude/longitude relative to the Earth surface frame
    invTiltMatrix.copy(earthMesh.matrixWorld).invert();
    localCamPos.copy(camera.position).applyMatrix4(invTiltMatrix).normalize();

    const lat = THREE.MathUtils.radToDeg(
      Math.asin(THREE.MathUtils.clamp(localCamPos.y, -1, 1)),
    );
    const lon = THREE.MathUtils.radToDeg(
      Math.atan2(-localCamPos.z, localCamPos.x),
    );
    const distance = camera.position.length();
    const altitudeKm = Math.round(Math.max(0, (distance - EARTH_RADIUS) * 6371));

    onTelemetry({
      lat: lat.toFixed(1),
      lon: lon.toFixed(1),
      altKm: altitudeKm.toLocaleString('en-US'),
    });
  };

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

    elapsedSec += delta;
    reticleMaterial.uniforms.uTime.value = elapsedSec;
    tcaPrimaryMarkerMat.uniforms.uTime.value = elapsedSec;
    tcaSecondaryMarkerMat.uniforms.uTime.value = elapsedSec;
    simCraftMat.uniforms.uTime.value = elapsedSec;
    demoMarkerMat.uniforms.uTime.value = elapsedSec;

    if (catalog) {
      if (externalClockMs == null && timestamp - lastPropagatedAt >= 1000) {
        lastPropagatedAt = timestamp;
        propagateNow(false);
        syncSyntheticMarkers(getActiveClockMs());
      }
      if (!reduceMotion) {
        cloudDriftRad += delta * 0.014;
        stars.mesh.rotation.y += delta * 0.002;
      }
      cloudMesh.rotation.y = latestGmst + cloudDriftRad;
    } else if (!reduceMotion) {
      // Stage 1 fallback gentle spin before catalog finishes loading
      earthMesh.rotation.y += delta * 0.055;
      cloudMesh.rotation.y += delta * 0.072;
      stars.mesh.rotation.y += delta * 0.0025;
    }

    if (cameraFocusPos) {
      camera.position.lerp(cameraFocusPos, Math.min(1, delta * 4.2));
      controls.target.lerp(ORIGIN, Math.min(1, delta * 4.2));
      if (camera.position.distanceTo(cameraFocusPos) < 0.015) {
        cameraFocusPos = null;
      }
    } else if (isResetting) {
      camera.position.lerp(INITIAL_CAMERA_POS, Math.min(1, delta * 5.2));
      controls.target.lerp(ORIGIN, Math.min(1, delta * 5.2));
      if (camera.position.distanceTo(INITIAL_CAMERA_POS) < 0.008) {
        camera.position.copy(INITIAL_CAMERA_POS);
        controls.target.copy(ORIGIN);
        isResetting = false;
      }
    }

    controls.update();
    renderer.render(scene, camera);
    emitTelemetry(timestamp);
  };

  renderer.setAnimationLoop(renderFrame);

  const setClockTimeMs = (nextMs) => {
    if (!Number.isFinite(nextMs)) return;
    const changed = externalClockMs == null || Math.abs(nextMs - externalClockMs) >= 150;
    externalClockMs = nextMs;
    if (changed && catalog) {
      lastPropagatedAt = performance.now();
      propagateNow(false);
      syncSyntheticMarkers(nextMs);
    }
  };

  return {
    resetView() {
      cameraFocusPos = null;
      isResetting = true;
    },
    setCatalog,
    setClockTimeMs,
    setHighlightPair,
    setSyntheticObjects,
    clearSelection() {
      selectedIndex = -1;
      reticleMesh.visible = false;
      onSelectObject?.(null);
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      reducedMotionQuery.removeEventListener('change', onMotionChange);
      controls.removeEventListener('start', markInteracted);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();

      disposePointsLayer();
      reticleGeometry.dispose();
      reticleMaterial.dispose();
      primaryOrbitGeo.dispose();
      primaryOrbitMat.dispose();
      secondaryOrbitGeo.dispose();
      secondaryOrbitMat.dispose();
      tcaSegGeo.dispose();
      tcaSegMat.dispose();
      tcaPrimaryMarkerGeo.dispose();
      tcaPrimaryMarkerMat.dispose();
      tcaSecondaryMarkerGeo.dispose();
      tcaSecondaryMarkerMat.dispose();
      simCraftGeo.dispose();
      simCraftMat.dispose();
      demoMarkerGeo.dispose();
      demoMarkerMat.dispose();

      earthGeometry.dispose();
      earthMaterial.dispose();
      cloudGeometry.dispose();
      cloudMaterial.dispose();
      atmosphereGeometry.dispose();
      atmosphereMaterial.dispose();
      stars.geometry.dispose();
      stars.material.dispose();
      orbitRing.geometry.dispose();
      orbitRing.material.dispose();

      fallbackDay.dispose();
      fallbackNight.dispose();
      fallbackWater.dispose();
      fallbackBump.dispose();
      cloudTexture.dispose();
      loadedTextures.forEach((tex) => tex.dispose());

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
