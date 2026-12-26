import * as THREE from 'three';

const EARTH_RADIUS = 2.0;
const ORBIT_RADIUS = 2.62;
const ROUND_DURATION_S = 90;
const SMALL_DEBRIS_COUNT = 18;
const LARGE_DEBRIS_COUNT = 5;
const FAST_DEBRIS_COUNT = 4;
const SATELLITE_COUNT = 10;
const PICKUP_DIST = 0.28;
const LARGE_PICKUP_DIST = 0.34;
const HIT_DIST = 0.28;
const COMBO_WINDOW_S = 5.5;
const MAX_LIVES = 3;

// Velocity physics constants (radians/sec on Earth's orbital shell, all delta-scaled)
const MAX_SPEED = 0.42;
const BOOST_MAX_SPEED = 0.68;
const ACCEL_RATE = 1.65;
const BOOST_ACCEL_RATE = 2.4;
const DRAG_RATE = 3.8; // Smooth exponential glide-to-stop
const MAX_BANK_RAD = THREE.MathUtils.degToRad(20); // Strictly <= 20 deg

const SWALLOW_RANGE = 0.62;
const SWALLOW_DURATION_S = 0.48;
const MAGNET_RANGE = 1.35;
const MAGNET_DURATION_S = 1.8;
const MAGNET_COOLDOWN_S = 8.0;
const SHIELD_DURATION_S = 6.0;
const SHIELD_COOLDOWN_S = 12.0;

const CAMERA_PRESETS = [
  { id: 'chase', label: '3/4 Chase', upOffset: 0.92, northOffset: -1.25 },
  { id: 'overhead', label: 'Overhead', upOffset: 1.95, northOffset: -0.32 },
  { id: 'close', label: 'Close Side', upOffset: 0.36, northOffset: -1.18 },
];

function randomUnitOnSphere(minDotFrom = null, avoidDir = null) {
  const v = new THREE.Vector3();
  for (let attempt = 0; attempt < 18; attempt++) {
    const u = Math.random();
    const w = Math.random();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * w - 1);
    v.set(
      Math.sin(phi) * Math.cos(theta),
      Math.cos(phi),
      Math.sin(phi) * Math.sin(theta),
    );
    if (!avoidDir || minDotFrom == null || v.dot(avoidDir) < minDotFrom) {
      return v;
    }
  }
  return v;
}

/**
 * Generates paired procedural CanvasTextures (albedo + emissive) for the
 * STYLIZED humpback whale from the reference sheet:
 * - Dark slate-blue back fading to mid-blue flanks
 * - Pale cream/ice-blue belly with crisp longitudinal throat grooves
 * - Subtle dark eyes & curved mouth line
 * - Glowing cyan constellation dots & star-lines (emissiveMap)
 *
 * UV convention on the lofted body:
 *   v = 0 (tail peduncle end) -> v = 1 (snout tip)
 *   u = 0.0 / 1.0 (bottom midline), u = 0.25 / 0.75 (flanks), u = 0.5 (top spine)
 */
function createWhaleBodyTextures() {
  const width = 1024;
  const height = 1024;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = width;
  emCanvas.height = height;
  const ectx = emCanvas.getContext('2d');

  // Clear emissive map to black
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, width, height);

  // Base dark slate-blue back with subtle depth gradient
  const backGrad = ctx.createLinearGradient(0, 0, 0, height);
  backGrad.addColorStop(0, '#2a4d7c');
  backGrad.addColorStop(0.5, '#345c92');
  backGrad.addColorStop(1, '#2d5385');
  ctx.fillStyle = backGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle dorsal highlight band along u = 0.5
  const dorsalGrad = ctx.createLinearGradient(width * 0.3, 0, width * 0.7, 0);
  dorsalGrad.addColorStop(0, 'rgba(92, 148, 208, 0)');
  dorsalGrad.addColorStop(0.5, 'rgba(110, 168, 224, 0.32)');
  dorsalGrad.addColorStop(1, 'rgba(92, 148, 208, 0)');
  ctx.fillStyle = dorsalGrad;
  ctx.fillRect(0, 0, width, height);

  // Helper to paint soft pale belly on both u near 0 and u near 1 (wraps seamlessly)
  const paintBellyHalf = (flip) => {
    ctx.save();
    if (flip) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }

    // Main curved pale cream/ice belly shape (canvas y=0 is snout v=1, y=height is tail v=0)
    ctx.beginPath();
    ctx.moveTo(0, height * 0.01);
    ctx.bezierCurveTo(
      width * 0.14,
      height * 0.04,
      width * 0.23,
      height * 0.16,
      width * 0.24,
      height * 0.32,
    );
    ctx.bezierCurveTo(
      width * 0.24,
      height * 0.44,
      width * 0.18,
      height * 0.52,
      width * 0.14,
      height * 0.58,
    );
    ctx.bezierCurveTo(
      width * 0.11,
      height * 0.65,
      width * 0.09,
      height * 0.78,
      width * 0.06,
      height * 0.96,
    );
    ctx.lineTo(0, height * 0.99);
    ctx.closePath();

    const bellyGrad = ctx.createLinearGradient(0, 0, width * 0.25, 0);
    bellyGrad.addColorStop(0, '#eef7fd');
    bellyGrad.addColorStop(0.68, '#d4e7f4');
    bellyGrad.addColorStop(1, '#9fc2de');
    ctx.fillStyle = bellyGrad;
    ctx.fill();

    // Subtle dark throat border / mouth crease
    ctx.strokeStyle = 'rgba(26, 48, 82, 0.75)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(width * 0.02, height * 0.025);
    ctx.bezierCurveTo(
      width * 0.15,
      height * 0.055,
      width * 0.23,
      height * 0.17,
      width * 0.236,
      height * 0.32,
    );
    ctx.stroke();

    // Crisp longitudinal throat pleat grooves running chin -> chest
    ctx.strokeStyle = 'rgba(62, 102, 148, 0.52)';
    ctx.lineWidth = 2.6;
    for (let i = 1; i <= 11; i++) {
      const t = i / 12;
      const topX = width * (0.015 + t * 0.16);
      const midX = width * (0.018 + t * 0.2);
      const endY = height * (0.56 - t * 0.13);
      ctx.beginPath();
      ctx.moveTo(topX, height * (0.03 + t * 0.06));
      ctx.quadraticCurveTo(midX, height * 0.28, midX * 0.72, endY);
      ctx.stroke();
    }

    // Soft stylized dappled spots along upper flank
    ctx.fillStyle = 'rgba(130, 185, 232, 0.18)';
    const spotCoords = [
      [0.32, 0.22, 18, 9],
      [0.38, 0.34, 24, 10],
      [0.31, 0.48, 16, 8],
      [0.36, 0.62, 14, 7],
      [0.42, 0.74, 12, 6],
    ];
    for (const [ux, vy, rx, ry] of spotCoords) {
      ctx.beginPath();
      ctx.ellipse(width * ux, height * vy, rx, ry, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glowing cyan constellation lines & star-dots along the flank (matching sheet)
    const stars = [
      [0.33, 0.27],
      [0.37, 0.33],
      [0.34, 0.41],
      [0.39, 0.48],
      [0.35, 0.56],
      [0.38, 0.65],
      [0.34, 0.73],
    ];

    const drawConstellation = (targetCtx, isGlow) => {
      targetCtx.strokeStyle = isGlow
        ? 'rgba(110, 230, 255, 0.92)'
        : 'rgba(165, 242, 255, 0.85)';
      targetCtx.lineWidth = isGlow ? 3.2 : 2.2;
      targetCtx.beginPath();
      stars.forEach(([sx, sy], idx) => {
        const px = sx * width;
        const py = sy * height;
        if (idx === 0) targetCtx.moveTo(px, py);
        else targetCtx.lineTo(px, py);
      });
      targetCtx.stroke();

      stars.forEach(([sx, sy], idx) => {
        const px = sx * width;
        const py = sy * height;
        const r = idx === 2 || idx === 4 ? 10 : 6.5;

        const g = targetCtx.createRadialGradient(px, py, 0, px, py, r * 2.2);
        g.addColorStop(0, '#e8fbff');
        g.addColorStop(0.35, '#68e2ff');
        g.addColorStop(1, 'rgba(60, 195, 255, 0)');
        targetCtx.fillStyle = g;
        targetCtx.beginPath();
        targetCtx.arc(px, py, r * 2.2, 0, Math.PI * 2);
        targetCtx.fill();

        // Crisp 4-point star sparkle on primary nodes
        if (idx === 2 || idx === 4) {
          targetCtx.fillStyle = '#ffffff';
          targetCtx.beginPath();
          targetCtx.moveTo(px, py - r * 1.4);
          targetCtx.lineTo(px + 2.5, py - 2.5);
          targetCtx.lineTo(px + r * 1.4, py);
          targetCtx.lineTo(px + 2.5, py + 2.5);
          targetCtx.lineTo(px, py + r * 1.4);
          targetCtx.lineTo(px - 2.5, py + 2.5);
          targetCtx.lineTo(px - r * 1.4, py);
          targetCtx.lineTo(px - 2.5, py - 2.5);
          targetCtx.closePath();
          targetCtx.fill();
        }
      });
    };

    drawConstellation(ctx, false);
    if (flip) {
      ectx.save();
      ectx.translate(width, 0);
      ectx.scale(-1, 1);
      drawConstellation(ectx, true);
      ectx.restore();
    } else {
      drawConstellation(ectx, true);
    }

    ctx.restore();
  };

  paintBellyHalf(false);
  paintBellyHalf(true);

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = 4;

  return { colorMap, emissiveMap };
}

/**
 * Generates a paired flipper/fluke texture (dark slate-blue upper with pale cyan edge glow).
 */
function createFinTexture() {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#325a8f');
  g.addColorStop(0.65, '#3e6fa8');
  g.addColorStop(1, '#79c2e8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Delicate constellation sparkle
  const ec = document.createElement('canvas');
  ec.width = w;
  ec.height = h;
  const ectx = ec.getContext('2d');
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const pts = [
    [w * 0.35, h * 0.4],
    [w * 0.56, h * 0.58],
    [w * 0.72, h * 0.76],
  ];
  [ctx, ectx].forEach((t) => {
    t.strokeStyle = 'rgba(115, 232, 255, 0.85)';
    t.lineWidth = 2.5;
    t.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? t.moveTo(x, y) : t.lineTo(x, y)));
    t.stroke();
    pts.forEach(([x, y]) => {
      const rg = t.createRadialGradient(x, y, 0, x, y, 10);
      rg.addColorStop(0, '#ffffff');
      rg.addColorStop(0.4, '#6de2ff');
      rg.addColorStop(1, 'rgba(80, 200, 255, 0)');
      t.fillStyle = rg;
      t.beginPath();
      t.arc(x, y, 10, 0, Math.PI * 2);
      t.fill();
    });
  });

  const colorMap = new THREE.CanvasTexture(c);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { colorMap, emissiveMap };
}

function sampleCurve(points, s) {
  if (s <= points[0][0]) return points[0][1];
  for (let i = 0; i < points.length - 1; i++) {
    const [s0, v0] = points[i];
    const [s1, v1] = points[i + 1];
    if (s <= s1) {
      const t = (s - s0) / Math.max(1e-5, s1 - s0);
      // Smooth Hermite ease between control stations
      const u = t * t * (3 - 2 * t);
      return v0 + (v1 - v0) * u;
    }
  }
  return points[points.length - 1][1];
}

/**
 * Smooth lofted humpback whale torso geometry traced from the stylized reference
 * sheet's side & top views:
 *   s = 0.0 (narrow tail peduncle tip at -Z) -> s = 1.0 (broad rounded snout at +Z)
 */
function buildWhaleBodyGeometry() {
  const lengthSegs = 44;
  const radialSegs = 32;
  const totalLen = 0.86;

  // Control stations [s, value] matching the stylized humpback reference sheet
  const widthPts = [
    [0.0, 0.015],
    [0.14, 0.024],
    [0.3, 0.044],
    [0.48, 0.08],
    [0.66, 0.112],
    [0.8, 0.106],
    [0.91, 0.078],
    [0.97, 0.044],
    [1.0, 0.002],
  ];

  const topPts = [
    [0.0, 0.022],
    [0.14, 0.03],
    [0.32, 0.056],
    [0.42, 0.072],
    [0.58, 0.095],
    [0.74, 0.092],
    [0.86, 0.07],
    [0.95, 0.04],
    [1.0, 0.002],
  ];

  const botPts = [
    [0.0, 0.018],
    [0.14, 0.024],
    [0.32, 0.048],
    [0.5, 0.094],
    [0.68, 0.118],
    [0.82, 0.104],
    [0.92, 0.072],
    [0.975, 0.036],
    [1.0, 0.002],
  ];

  // Spine vertical sweep: gentle upward arch on the slim tail peduncle
  const spineYPts = [
    [0.0, 0.064],
    [0.16, 0.036],
    [0.34, 0.008],
    [0.6, -0.004],
    [0.84, 0.004],
    [1.0, 0.016],
  ];

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= lengthSegs; i++) {
    const s = i / lengthSegs;
    const z = (s - 0.52) * totalLen;
    const wx = sampleCurve(widthPts, s);
    const ht = sampleCurve(topPts, s);
    const hb = sampleCurve(botPts, s);
    const cy = sampleCurve(spineYPts, s);

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      const x = sinT * wx;
      const ry = cosT < 0 ? ht : hb;
      const y = cy - cosT * ry;

      positions.push(x, y, z);
      uvs.push(u, s);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b);
      indices.push(d, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Long sweeping humpback pectoral flipper (left side extends toward +X).
 */
function buildFlipperGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.032);
  // Subtle scalloped leading edge tubercles
  shape.bezierCurveTo(0.06, 0.044, 0.14, 0.024, 0.21, -0.026);
  shape.quadraticCurveTo(0.255, -0.062, 0.242, -0.082);
  // Trailing edge sweeping gracefully back to shoulder
  shape.bezierCurveTo(0.18, -0.095, 0.095, -0.056, 0, -0.028);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.translate(0, 0, -0.007);
  // Lay flat in XZ plane pointing outward along +X, trailing slightly aft (-Z)
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Wide crescent notched humpback tail fluke in XZ plane extending aft (-Z).
 */
function buildTailFlukeGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.04); // peduncle center attach
  // Right lobe sweeping outward and back
  shape.bezierCurveTo(0.06, 0.038, 0.14, 0.008, 0.185, -0.042);
  shape.quadraticCurveTo(0.195, -0.058, 0.175, -0.06);
  shape.bezierCurveTo(0.115, -0.048, 0.045, -0.066, 0.006, -0.028);
  shape.lineTo(0, -0.016); // central notch
  shape.lineTo(-0.006, -0.028);
  // Left lobe mirror
  shape.bezierCurveTo(-0.045, -0.066, -0.115, -0.048, -0.175, -0.06);
  shape.quadraticCurveTo(-0.195, -0.058, -0.185, -0.042);
  shape.bezierCurveTo(-0.14, 0.008, -0.06, 0.038, 0, 0.04);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.011,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.005,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.translate(0, 0, -0.0055);
  geo.rotateX(-Math.PI / 2);
  // Match tail attachment orientation so notch points aft (-Z)
  geo.rotateY(Math.PI);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Small smooth dorsal ridge hump matching the reference sheet's side view.
 */
function buildDorsalFinGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.05, 0);
  shape.quadraticCurveTo(-0.015, 0.042, 0.032, 0.022);
  shape.quadraticCurveTo(0.055, 0.008, 0.072, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.01,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.005);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the smooth stylized 3D whale matching the uploaded sheet's
 * side, top, and front views (dark blue back, pale grooved belly, long flippers,
 * cyan constellation dots, glowing rings, NO pasted image sheet).
 */
function buildStylizedWhale() {
  const group = new THREE.Group();

  const bodyTextures = createWhaleBodyTextures();
  const finTextures = createFinTexture();

  const bodyMat = new THREE.MeshStandardMaterial({
    map: bodyTextures.colorMap,
    emissive: new THREE.Color(0x6fe4ff),
    emissiveMap: bodyTextures.emissiveMap,
    emissiveIntensity: 1.05,
    roughness: 0.48,
    metalness: 0.08,
  });

  const finMat = new THREE.MeshStandardMaterial({
    map: finTextures.colorMap,
    emissive: new THREE.Color(0x6fe4ff),
    emissiveMap: finTextures.emissiveMap,
    emissiveIntensity: 0.85,
    roughness: 0.42,
    metalness: 0.08,
  });

  const ringCoreMat = new THREE.MeshBasicMaterial({
    color: 0xaaf4ff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const ringGlowMat = new THREE.MeshBasicMaterial({
    color: 0x4cc9ff,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Main smooth lofted torso (+Z is snout)
  const bodyMesh = new THREE.Mesh(buildWhaleBodyGeometry(), bodyMat);
  group.add(bodyMesh);

  // Subtle dorsal ridge hump matching side view
  const dorsalMesh = new THREE.Mesh(buildDorsalFinGeometry(), finMat);
  dorsalMesh.position.set(0, 0.056, -0.145);
  group.add(dorsalMesh);

  // Stylized expressive eyes positioned cleanly on the cheek surface (s ≈ 0.73)
  // matching the warm friendly eye look from the reference sheet
  const eyeOuterMat = new THREE.MeshStandardMaterial({
    color: 0x1a3052,
    roughness: 0.45,
    metalness: 0.1,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x070d18,
    roughness: 0.08,
    metalness: 0.35,
  });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const rimGeo = new THREE.SphereGeometry(0.019, 12, 12);
  const eyeGeo = new THREE.SphereGeometry(0.0145, 12, 12);
  const glintGeo = new THREE.SphereGeometry(0.0048, 8, 8);
  const glintSmallGeo = new THREE.SphereGeometry(0.0025, 6, 6);

  [-1, 1].forEach((side) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.104, -0.002, 0.178);
    // Slight inward tilt to conform smoothly along the cheek curve
    eyeGroup.rotation.y = side * 0.18;

    // Soft dark-slate eyelid contour ring
    const rim = new THREE.Mesh(rimGeo, eyeOuterMat);
    rim.scale.set(0.55, 0.92, 1.15);
    eyeGroup.add(rim);

    // Glossy dark eyeball slightly protruding from the lid contour
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.scale.set(0.58, 0.95, 1.0);
    eye.position.set(side * 0.004, 0, 0.002);
    eyeGroup.add(eye);

    // Double specular sparkle glints for friendly stylized expression
    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.position.set(side * 0.0085, 0.0055, 0.0085);
    const glintSmall = new THREE.Mesh(glintSmallGeo, glintMat);
    glintSmall.position.set(side * 0.0082, -0.0035, 0.0095);
    eyeGroup.add(glint, glintSmall);

    group.add(eyeGroup);
  });

  // Long sweeping pectoral flippers (mounted on pivots for gentle paddling)
  const flipperGeo = buildFlipperGeometry();
  const leftFlipperPivot = new THREE.Group();
  leftFlipperPivot.position.set(0.094, -0.036, 0.088);
  const leftFlipper = new THREE.Mesh(flipperGeo, finMat);
  leftFlipper.rotation.z = -0.26;
  leftFlipperPivot.add(leftFlipper);
  group.add(leftFlipperPivot);

  const rightFlipperPivot = new THREE.Group();
  rightFlipperPivot.position.set(-0.094, -0.036, 0.088);
  const rightFlipper = new THREE.Mesh(flipperGeo, finMat);
  rightFlipper.scale.x = -1;
  rightFlipper.rotation.z = 0.26;
  rightFlipperPivot.add(rightFlipper);
  group.add(rightFlipperPivot);

  // Tail fluke pivot cleanly attached at the narrow tip of the tail peduncle (-Z)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.062, -0.435);
  const flukeMesh = new THREE.Mesh(buildTailFlukeGeometry(), finMat);
  flukeMesh.rotation.x = 0.2;
  tailPivot.add(flukeMesh);
  group.add(tailPivot);

  // Glowing cyan energy rings encircling mid-body, slim tail peduncle, and flippers
  const ringsGroup = new THREE.Group();
  const addGlowRing = (parent, radius, tube, pos, rot = [0, 0, 0]) => {
    const core = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 48), ringCoreMat);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(radius, tube * 3.0, 8, 48), ringGlowMat);
    const holder = new THREE.Group();
    holder.add(core, halo);
    holder.position.set(...pos);
    holder.rotation.set(...rot);
    parent.add(holder);
    return holder;
  };

  const bodyRing = addGlowRing(ringsGroup, 0.148, 0.0052, [0, -0.006, 0.025], [0.06, 0, 0]);
  const tailRing = addGlowRing(ringsGroup, 0.072, 0.0044, [0, 0.034, -0.295], [-0.22, 0, 0]);
  group.add(ringsGroup);

  // Flipper rings properly aligned perpendicular to the swept flipper blade axis
  addGlowRing(leftFlipperPivot, 0.044, 0.0032, [0.125, -0.034, -0.018], [0, Math.PI * 0.56, 0.26]);
  addGlowRing(rightFlipperPivot, 0.044, 0.0032, [-0.125, -0.034, -0.018], [0, -Math.PI * 0.56, -0.26]);

  // Lower-jaw mouth maw & glowing swallow vortex at the snout (+Z)
  // Tucked cleanly inside chin when closed so snout silhouette stays smooth
  const jawGeo = new THREE.SphereGeometry(0.062, 12, 10);
  const jawMat = new THREE.MeshStandardMaterial({
    color: 0xd9ecfa,
    emissive: 0x3ec8ff,
    emissiveIntensity: 0.35,
    roughness: 0.55,
  });
  const mouthPivot = new THREE.Group();
  mouthPivot.position.set(0, -0.024, 0.228);
  const jawMesh = new THREE.Mesh(jawGeo, jawMat);
  jawMesh.scale.set(0.84, 0.4, 1.25);
  jawMesh.position.set(0, -0.012, 0.048);
  mouthPivot.add(jawMesh);
  mouthPivot.visible = false;
  group.add(mouthPivot);

  const mawGlowMat = new THREE.MeshBasicMaterial({
    color: 0x7ef0ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mawRing = new THREE.Mesh(new THREE.RingGeometry(0.03, 0.095, 24), mawGlowMat);
  mawRing.position.set(0, -0.008, 0.44);
  group.add(mawRing);

  // Expanding cyan magnet pulse ring (sits around the whale in XZ plane)
  const magnetPulseMat = new THREE.MeshBasicMaterial({
    color: 0x5cd8ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const magnetRing = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.0, 48), magnetPulseMat);
  magnetRing.rotation.x = Math.PI / 2;
  magnetRing.visible = false;
  group.add(magnetRing);

  // Translucent cyan energy shield bubble (blocks 1 satellite hit)
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0x62e2ff,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shieldWireMat = new THREE.MeshBasicMaterial({
    color: 0xaaf4ff,
    transparent: true,
    opacity: 0.36,
    wireframe: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shieldGroup = new THREE.Group();
  const shieldSphere = new THREE.Mesh(new THREE.SphereGeometry(0.54, 24, 18), shieldMat);
  const shieldWire = new THREE.Mesh(new THREE.IcosahedronGeometry(0.545, 1), shieldWireMat);
  shieldGroup.add(shieldSphere, shieldWire);
  shieldGroup.visible = false;
  group.add(shieldGroup);

  const pebbles = [];

  // Slightly scale up for clear presence on the orbital shell
  group.scale.setScalar(1.22);

  return {
    group,
    tailPivot,
    leftFlipperPivot,
    rightFlipperPivot,
    bodyRing,
    tailRing,
    mouthPivot,
    mawRing,
    mawGlowMat,
    magnetRing,
    magnetPulseMat,
    shieldGroup,
    shieldMat,
    shieldWireMat,
    pebbles,
    bodyMat,
    ringCoreMat,
    ringGlowMat,
    dispose() {
      group.traverse((child) => {
        if (child.isMesh) child.geometry.dispose();
      });
      bodyTextures.colorMap.dispose();
      bodyTextures.emissiveMap.dispose();
      finTextures.colorMap.dispose();
      finTextures.emissiveMap.dispose();
      bodyMat.dispose();
      finMat.dispose();
      eyeOuterMat.dispose();
      eyeMat.dispose();
      glintMat.dispose();
      jawMat.dispose();
      mawGlowMat.dispose();
      magnetPulseMat.dispose();
      shieldMat.dispose();
      shieldWireMat.dispose();
      ringCoreMat.dispose();
      ringGlowMat.dispose();
    },
  };
}

// ---------- Realistic Procedural Satellite Textures & Builder (Game Only) ----------

function createSatFoilMaps() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  const b = document.createElement('canvas');
  b.width = size;
  b.height = size;
  const bctx = b.getContext('2d');

  ctx.fillStyle = '#d4a33a';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  let seed = 7331;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 190; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 6 + rand() * 14;
    const a1 = rand() * Math.PI * 2;
    const a2 = a1 + 1.4 + rand();
    const a3 = a2 + 1.4 + rand();
    const bright = rand();

    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a1) * r, y + Math.sin(a1) * r);
    ctx.lineTo(x + Math.cos(a2) * r, y + Math.sin(a2) * r);
    ctx.lineTo(x + Math.cos(a3) * r, y + Math.sin(a3) * r);
    ctx.closePath();
    ctx.fillStyle =
      bright > 0.52
        ? `rgba(255, 224, 130, ${0.18 + (bright - 0.52) * 0.45})`
        : `rgba(74, 48, 8, ${0.18 + (0.52 - bright) * 0.4})`;
    ctx.fill();

    bctx.beginPath();
    bctx.moveTo(x + Math.cos(a1) * r, y + Math.sin(a1) * r);
    bctx.lineTo(x + Math.cos(a2) * r, y + Math.sin(a2) * r);
    bctx.lineTo(x + Math.cos(a3) * r, y + Math.sin(a3) * r);
    bctx.closePath();
    const gv = Math.floor(40 + bright * 190);
    bctx.fillStyle = `rgba(${gv},${gv},${gv},0.55)`;
    bctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(b);
  return { map, bumpMap };
}

function createSatSolarMap() {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0e2850';
  ctx.fillRect(0, 0, w, h);

  const cols = 4;
  const rows = 8;
  const cw = w / cols;
  const ch = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#18407a' : '#133362';
      ctx.fillRect(col * cw + 2, r * ch + 2, cw - 4, ch - 4);
      ctx.strokeStyle = 'rgba(130, 195, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(col * cw + cw * 0.5, r * ch + 2);
      ctx.lineTo(col * cw + cw * 0.5, (r + 1) * ch - 2);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = '#b4c6db';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function createVolumetricBeamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x52caff) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float fade = pow(vUv.y, 1.8) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
        float edge = pow(abs(dot(normalize(vNormal), normalize(vViewPos))), 1.6);
        float alpha = fade * edge * 0.28;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createSatelliteResources() {
  const foilMaps = createSatFoilMaps();
  const solarMap = createSatSolarMap();

  const goldMat = new THREE.MeshStandardMaterial({
    map: foilMaps.map,
    bumpMap: foilMaps.bumpMap,
    bumpScale: 0.018,
    metalness: 0.9,
    roughness: 0.34,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    map: solarMap,
    emissive: new THREE.Color(0x0c2b56),
    emissiveIntensity: 0.45,
    metalness: 0.55,
    roughness: 0.22,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xc2cedc,
    metalness: 0.82,
    roughness: 0.32,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xeef4fb,
    metalness: 0.14,
    roughness: 0.32,
    side: THREE.DoubleSide,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x3b4450,
    metalness: 0.78,
    roughness: 0.4,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x2a86d6,
    emissive: 0x164a85,
    emissiveIntensity: 0.75,
    metalness: 0.95,
    roughness: 0.08,
  });
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0x6ce8ff,
  });
  const beamMat = createVolumetricBeamMaterial();

  const dishPts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    dishPts.push(new THREE.Vector2(t * 0.044, t * t * 0.016));
  }

  const geos = {
    bus: new THREE.BoxGeometry(0.086, 0.078, 0.086),
    radiator: new THREE.BoxGeometry(0.01, 0.052, 0.052),
    yoke: new THREE.CylinderGeometry(0.003, 0.003, 0.046, 6),
    frame: new THREE.BoxGeometry(0.082, 0.006, 0.056),
    cells: new THREE.BoxGeometry(0.076, 0.008, 0.05),
    dish: new THREE.LatheGeometry(dishPts, 16),
    feed: new THREE.CylinderGeometry(0.005, 0.003, 0.022, 8),
    lensRing: new THREE.CylinderGeometry(0.013, 0.014, 0.018, 12),
    lensGlass: new THREE.CylinderGeometry(0.01, 0.01, 0.004, 12),
    nozzle: new THREE.CylinderGeometry(0.011, 0.02, 0.028, 12),
    beacon: new THREE.SphereGeometry(0.009, 8, 8),
    beam: new THREE.ConeGeometry(0.115, 0.36, 18, 1, true),
  };

  return {
    foilMaps,
    solarMap,
    mats: { goldMat, solarMat, frameMat, dishMat, darkMat, lensMat, beaconMat, beamMat },
    geos,
    dispose() {
      Object.values(geos).forEach((g) => g.dispose());
      Object.values(this.mats).forEach((m) => m.dispose());
      foilMaps.map.dispose();
      foilMaps.bumpMap.dispose();
      solarMap.dispose();
    },
  };
}

function buildSatelliteMesh(res) {
  const g = new THREE.Group();
  const { geos, mats } = res;

  // Gold MLI foil bus + silver radiator patch
  const bus = new THREE.Mesh(geos.bus, mats.goldMat);
  const rad = new THREE.Mesh(geos.radiator, mats.frameMat);
  rad.position.set(-0.045, 0, 0);
  g.add(bus, rad);

  // Two long segmented blue solar panel wings
  [-1, 1].forEach((side) => {
    const yoke = new THREE.Mesh(geos.yoke, mats.frameMat);
    yoke.rotation.z = Math.PI / 2;
    yoke.position.set(side * 0.056, 0, 0);
    g.add(yoke);

    for (let seg = 0; seg < 2; seg++) {
      const xPos = side * (0.11 + seg * 0.088);
      const fr = new THREE.Mesh(geos.frame, mats.frameMat);
      fr.position.set(xPos, 0, 0);
      const cl = new THREE.Mesh(geos.cells, mats.solarMat);
      cl.position.set(xPos, 0, 0);
      g.add(fr, cl);
    }
  });

  // White parabolic dish antenna + feed horn
  const dish = new THREE.Mesh(geos.dish, mats.dishMat);
  dish.rotation.z = -Math.PI / 2;
  dish.position.set(0.052, 0.014, 0.012);
  const feed = new THREE.Mesh(geos.feed, mats.frameMat);
  feed.rotation.z = -Math.PI / 2;
  feed.position.set(0.078, 0.014, 0.012);
  g.add(dish, feed);

  // Camera lens on side + rear thruster nozzle
  const ring = new THREE.Mesh(geos.lensRing, mats.darkMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(-0.01, 0.012, 0.046);
  const glass = new THREE.Mesh(geos.lensGlass, mats.lensMat);
  glass.rotation.x = Math.PI / 2;
  glass.position.set(-0.01, 0.012, 0.055);
  const nozzle = new THREE.Mesh(geos.nozzle, mats.darkMat);
  nozzle.rotation.x = -Math.PI / 2;
  nozzle.position.set(0, 0, -0.056);
  g.add(ring, glass, nozzle);

  // Blinking cyan beacon LED
  const beacon = new THREE.Mesh(geos.beacon, mats.beaconMat);
  beacon.position.set(0, 0.048, 0);
  g.add(beacon);

  // Volumetric soft downlink light cone pointing gently toward Earth (+Z in lookAt(0,0,0) frame)
  const beam = new THREE.Mesh(geos.beam, mats.beamMat);
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(0, 0, 0.21);
  g.add(beam);

  g.scale.setScalar(1.38);
  return { group: g, beacon };
}

function createSoftParticleMaterial(sizeScale = 1.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: sizeScale },
    },
    vertexShader: /* glsl */ `
      uniform float uScale;
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aColor;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vAlpha = aAlpha;
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        if (aAlpha <= 0.005) {
          gl_PointSize = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        gl_PointSize = aSize * uScale * (3.6 / max(-mv.z, 0.4));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = pow(1.0 - d * 2.0, 2.2);
        gl_FragColor = vec4(mix(vColor, vec3(1.0), glow * 0.45), glow * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function createVolumetricSunShafts() {
  const group = new THREE.Group();
  const shaftMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x8bd8ff) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float across = exp(-pow((vUv.x - 0.5) * 4.4, 2.0));
        float along = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
        float shimmer = 0.88 + 0.12 * sin(uTime * 0.65 + vUv.x * 6.0);
        float alpha = across * along * shimmer * 0.16;
        gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.94, 0.82), 0.32), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const planeGeo = new THREE.PlaneGeometry(5.5, 9.5);
  const specs = [
    [[2.4, 1.8, -1.8], [0.22, -0.35, -0.58], 1.0],
    [[3.1, 0.9, -1.4], [0.18, -0.22, -0.72], 0.82],
    [[1.6, 2.5, -2.2], [0.3, -0.4, -0.44], 0.9],
  ];
  specs.forEach(([pos, rot, sc]) => {
    const m = new THREE.Mesh(planeGeo, shaftMat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.scale.setScalar(sc);
    group.add(m);
  });

  return {
    group,
    material: shaftMat,
    dispose() {
      planeGeo.dispose();
      shaftMat.dispose();
    },
  };
}

function createStarfield() {
  const count = 1100;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const dir = randomUnitOnSphere();
    const r = 24 + Math.random() * 20;
    positions[i * 3] = dir.x * r;
    positions[i * 3 + 1] = dir.y * r;
    positions[i * 3 + 2] = dir.z * r;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0xd9ecff,
    size: 0.11,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  return { mesh: new THREE.Points(geometry, material), geometry, material };
}

/**
 * Stylized Orbital Whale fictional game engine.
 * NO auto-play, NO autopilot: moves strictly from player input with smooth
 * delta-scaled velocity, drag, quaternion slerp turning, <=20° banking, and
 * shake-free damped camera tracking.
 */
export function createWhaleGame(container, { onHudUpdate, onGameOver } = {}) {
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, width / height, 0.08, 120);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  // Soft studio-in-space lighting so dark blue back and pale grooved belly read crisply
  scene.add(new THREE.AmbientLight(0x6389bd, 0.92));
  const keyLight = new THREE.DirectionalLight(0xf3f8ff, 1.85);
  keyLight.position.set(7, 9, 8);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x66c4ff, 0.95);
  fillLight.position.set(-6, -5, -4);
  scene.add(fillLight);

  const stars = createStarfield();
  scene.add(stars.mesh);

  // Subtle volumetric crepuscular sunlight shafts sweeping past Earth's horizon
  const sunShafts = createVolumetricSunShafts();
  scene.add(sunShafts.group);

  // Ambient orbital sparkle dust motes surrounding the shell
  const DUST_COUNT = 220;
  const dustPos = new Float32Array(DUST_COUNT * 3);
  const dustCol = new Float32Array(DUST_COUNT * 3);
  const dustSize = new Float32Array(DUST_COUNT);
  const dustAlpha = new Float32Array(DUST_COUNT);
  for (let i = 0; i < DUST_COUNT; i++) {
    const d = randomUnitOnSphere();
    const r = ORBIT_RADIUS - 0.3 + Math.random() * 0.95;
    dustPos[i * 3] = d.x * r;
    dustPos[i * 3 + 1] = d.y * r;
    dustPos[i * 3 + 2] = d.z * r;
    const warm = Math.random() > 0.72;
    dustCol[i * 3] = warm ? 1.0 : 0.56;
    dustCol[i * 3 + 1] = warm ? 0.86 : 0.88;
    dustCol[i * 3 + 2] = warm ? 0.58 : 1.0;
    dustSize[i] = 8 + Math.random() * 14;
    dustAlpha[i] = 0.25 + Math.random() * 0.45;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dustCol, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSize, 1));
  dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dustAlpha, 1));
  const dustMat = createSoftParticleMaterial(dpr);
  const dustMesh = new THREE.Points(dustGeo, dustMat);
  scene.add(dustMesh);

  // Pooled burst & whale wake particles (smooth radial glow sprites)
  const FX_MAX = 180;
  const fxPos = new Float32Array(FX_MAX * 3);
  const fxVel = new Float32Array(FX_MAX * 3);
  const fxCol = new Float32Array(FX_MAX * 3);
  const fxSize = new Float32Array(FX_MAX);
  const fxAlpha = new Float32Array(FX_MAX);
  const fxLife = new Float32Array(FX_MAX);
  const fxMaxLife = new Float32Array(FX_MAX);
  let fxCursor = 0;

  const fxGeo = new THREE.BufferGeometry();
  fxGeo.setAttribute('position', new THREE.BufferAttribute(fxPos, 3).setUsage(THREE.DynamicDrawUsage));
  fxGeo.setAttribute('aColor', new THREE.BufferAttribute(fxCol, 3).setUsage(THREE.DynamicDrawUsage));
  fxGeo.setAttribute('aSize', new THREE.BufferAttribute(fxSize, 1).setUsage(THREE.DynamicDrawUsage));
  fxGeo.setAttribute('aAlpha', new THREE.BufferAttribute(fxAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const fxMat = createSoftParticleMaterial(dpr);
  const fxMesh = new THREE.Points(fxGeo, fxMat);
  fxMesh.frustumCulled = false;
  scene.add(fxMesh);

  const spawnParticle = (pos, vel, hexColor, size, life) => {
    const i = fxCursor;
    fxCursor = (fxCursor + 1) % FX_MAX;
    fxPos[i * 3] = pos.x;
    fxPos[i * 3 + 1] = pos.y;
    fxPos[i * 3 + 2] = pos.z;
    fxVel[i * 3] = vel.x;
    fxVel[i * 3 + 1] = vel.y;
    fxVel[i * 3 + 2] = vel.z;
    const c = new THREE.Color(hexColor);
    fxCol[i * 3] = c.r;
    fxCol[i * 3 + 1] = c.g;
    fxCol[i * 3 + 2] = c.b;
    fxSize[i] = size;
    fxAlpha[i] = 0.9;
    fxLife[i] = life;
    fxMaxLife[i] = life;
  };

  const spawnBurst = (pos, hexColor, count = 14, speed = 0.42) => {
    for (let k = 0; k < count; k++) {
      const dir = randomUnitOnSphere();
      const s = speed * (0.45 + Math.random() * 0.95);
      spawnParticle(
        pos,
        { x: dir.x * s, y: dir.y * s, z: dir.z * s },
        hexColor,
        16 + Math.random() * 14,
        0.55 + Math.random() * 0.35,
      );
    }
  };
  let wakeTimer = 0;

  // Lightweight Earth reusing existing local Blue Marble texture
  const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 36, 26);
  const earthMat = new THREE.MeshStandardMaterial({
    color: 0x1e4c80,
    roughness: 0.85,
    metalness: 0.04,
  });
  const earthMesh = new THREE.Mesh(earthGeo, earthMat);
  scene.add(earthMesh);

  let disposed = false;
  let earthTexture = null;
  new THREE.TextureLoader().load('/textures/earth-blue-marble.jpg', (tex) => {
    if (disposed) {
      tex.dispose();
      return;
    }
    tex.colorSpace = THREE.SRGBColorSpace;
    earthTexture = tex;
    earthMat.color.setHex(0xffffff);
    earthMat.map = tex;
    earthMat.needsUpdate = true;
  });

  // Soft atmosphere glow halo
  const haloGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.075, 32, 24);
  const haloMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float glow = pow(clamp(dot(-N, V), 0.0, 1.0), 3.2) * 1.5;
        gl_FragColor = vec4(0.32, 0.72, 1.0, clamp(glow, 0.0, 0.8));
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  scene.add(new THREE.Mesh(haloGeo, haloMat));

  // Stylized whale
  const whale = buildStylizedWhale();
  scene.add(whale.group);

  // Debris types:
  // 1. Small (amber octahedron — easy points, pulled by Magnet E)
  const smallDebrisGeo = new THREE.OctahedronGeometry(0.064, 0);
  const smallDebrisMat = new THREE.MeshStandardMaterial({
    color: 0xf4a259,
    emissive: 0xc96b1f,
    emissiveIntensity: 0.9,
    roughness: 0.35,
    flatShading: true,
  });

  // 2. Large (heavy copper-coral fractured dodecahedron — requires 3 bites!)
  const largeDebrisGeo = new THREE.DodecahedronGeometry(0.118, 0);
  const largeDebrisMat = new THREE.MeshStandardMaterial({
    color: 0xd96e3b,
    emissive: 0x993714,
    emissiveIntensity: 0.72,
    roughness: 0.52,
    metalness: 0.22,
    flatShading: true,
  });

  // 3. Fast (sleek bright gold diamond — zips across orbit for bonus points!)
  const fastDebrisGeo = new THREE.OctahedronGeometry(0.056, 0);
  fastDebrisGeo.scale(0.65, 0.65, 1.85);
  const fastDebrisMat = new THREE.MeshStandardMaterial({
    color: 0xffe26a,
    emissive: 0xe6a817,
    emissiveIntensity: 1.05,
    roughness: 0.22,
    metalness: 0.25,
    flatShading: true,
  });

  // Realistic procedural satellites (gold MLI foil, solar cell wings, dish, volumetric beam)
  const satRes = createSatelliteResources();

  const debrisItems = [];
  const addDebrisPool = (kind, count, geo, baseMat, maxHp, points, energyGain) => {
    for (let i = 0; i < count; i++) {
      // Clone material only for large rocks so individual bite-flash stays isolated
      const mat = kind === 'large' ? baseMat.clone() : baseMat;
      const mesh = new THREE.Mesh(geo, mat);
      scene.add(mesh);
      debrisItems.push({
        kind,
        mesh,
        mat,
        dir: new THREE.Vector3(),
        axis: new THREE.Vector3(0, 1, 0),
        orbitSpeed: kind === 'fast' ? 0.22 + Math.random() * 0.1 : 0,
        spinRate: kind === 'large' ? 0.35 + Math.random() * 0.3 : 0.75 + Math.random() * 1.1,
        hp: maxHp,
        maxHp,
        points,
        energyGain,
        active: true,
        respawnTimer: 0,
        spawnScale: 1,
        biteCooldown: 0,
        flashTimer: 0,
      });
    }
  };

  addDebrisPool('small', SMALL_DEBRIS_COUNT, smallDebrisGeo, smallDebrisMat, 1, 10, 12);
  addDebrisPool('large', LARGE_DEBRIS_COUNT, largeDebrisGeo, largeDebrisMat, 3, 45, 25);
  addDebrisPool('fast', FAST_DEBRIS_COUNT, fastDebrisGeo, fastDebrisMat, 1, 30, 18);

  const satelliteItems = [];
  for (let i = 0; i < SATELLITE_COUNT; i++) {
    const built = buildSatelliteMesh(satRes);
    scene.add(built.group);
    satelliteItems.push({
      group: built.group,
      beacon: built.beacon,
      dir: new THREE.Vector3(),
      axis: new THREE.Vector3(0, 1, 0),
      speed: 0.045 + Math.random() * 0.055,
    });
  }

  // ---------- Movement & Camera State (Strictly Right-Handed) ----------
  const posDir = new THREE.Vector3(0, 0.25, 1).normalize();
  const velocity = new THREE.Vector3(); // tangent velocity vector (rad/s equivalent)
  const heading = new THREE.Vector3(1, 0, 0); // initial facing (+X eastward along equator)

  // Stable camera reference north/up basis so sharp reversals never whip the camera
  const smoothCamPosDir = posDir.clone();
  const smoothCamUp = new THREE.Vector3(0, 1, 0);
  const whaleQuat = new THREE.Quaternion();
  const targetQuat = new THREE.Quaternion();
  const basisMat = new THREE.Matrix4();
  const bankQuat = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);

  const tmpX = new THREE.Vector3();
  const tmpY = new THREE.Vector3();
  const tmpZ = new THREE.Vector3();
  const tmpDesired = new THREE.Vector3();
  const tmpCamFwd = new THREE.Vector3();
  const tmpCamRight = new THREE.Vector3();
  const tmpTargetCamPos = new THREE.Vector3();
  const tmpLookAt = new THREE.Vector3();
  const tmpCross = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();

  const buildRightHandedQuat = (upDir, fwdDir, outQuat) => {
    // Strictly right-handed basis: X = up × forward, Y = up, Z = forward (det = +1)
    tmpY.copy(upDir).normalize();
    tmpZ.copy(fwdDir).addScaledVector(tmpY, -fwdDir.dot(tmpY));
    if (tmpZ.lengthSq() < 1e-6) {
      tmpZ.set(0, 0, 1).addScaledVector(tmpY, -tmpY.z);
    }
    tmpZ.normalize();
    tmpX.crossVectors(tmpY, tmpZ).normalize();
    tmpZ.crossVectors(tmpX, tmpY).normalize();
    basisMat.makeBasis(tmpX, tmpY, tmpZ);
    outQuat.setFromRotationMatrix(basisMat);
    return outQuat;
  };

  // Game state
  let mode = 'ready'; // 'ready' | 'playing' | 'paused' | 'gameover'
  let alertFrozen = false; // separate from user pause so serious alerts freeze everything immediately
  let helpOpen = false;
  let score = 0;
  let lives = MAX_LIVES;
  let comboStreak = 0;
  let comboTimer = 0;
  let energy = 100;
  let timeLeft = ROUND_DURATION_S;
  let debrisCollected = 0;
  let smallCleared = 0;
  let largeCleared = 0;
  let fastCleared = 0;
  let satellitesHit = 0;
  let hitCooldown = 0;
  let hitFlash = 0;
  let pickupFlash = 0;
  let visualBank = 0;
  let swimPhase = 0;
  let idleTime = 0;
  let lastHudEmit = 0;

  const getComboMultiplier = (streak) => {
    if (streak >= 7) return 4;
    if (streak >= 4) return 3;
    if (streak >= 2) return 2;
    return 1;
  };

  // Group 1 abilities & camera state
  let swallowTimer = 0;
  let magnetTimer = 0;
  let magnetCooldown = 0;
  let shieldTimer = 0;
  let shieldCooldown = 0;
  let cameraPresetIdx = 0;
  let zoomScale = 1.0;

  // Input state: keyboard + analog touch joystick
  const keys = { left: false, right: false, up: false, down: false, boost: false };
  const joy = { x: 0, y: 0, boost: false };

  const clearAllInput = () => {
    keys.left = false;
    keys.right = false;
    keys.up = false;
    keys.down = false;
    keys.boost = false;
    joy.x = 0;
    joy.y = 0;
    joy.boost = false;
  };

  const emitHud = (force = false, note = null) => {
    const now = performance.now();
    if (!force && now - lastHudEmit < 90) return;
    lastHudEmit = now;
    onHudUpdate?.({
      mode,
      alertFrozen,
      helpOpen,
      score,
      lives,
      maxLives: MAX_LIVES,
      combo: getComboMultiplier(comboStreak),
      comboTimerPct:
        comboTimer > 0 ? Math.round((comboTimer / COMBO_WINDOW_S) * 100) : 0,
      energy: Math.round(energy),
      timeLeft: Math.max(0, Math.ceil(timeLeft)),
      speedPct: Math.min(100, Math.round((velocity.length() / MAX_SPEED) * 100)),
      debrisCollected,
      smallCleared,
      largeCleared,
      fastCleared,
      satellitesHit,
      swallowActive: swallowTimer > 0,
      magnetActive: magnetTimer > 0,
      magnetCd: Math.max(0, Math.ceil(magnetCooldown)),
      shieldActive: shieldTimer > 0,
      shieldCd: Math.max(0, Math.ceil(shieldCooldown)),
      cameraLabel: CAMERA_PRESETS[cameraPresetIdx].label,
      note,
    });
  };

  const setAlertFrozen = (frozen) => {
    const next = Boolean(frozen);
    if (alertFrozen === next) return;
    alertFrozen = next;
    clearAllInput();
    emitHud(true);
  };

  const triggerSwallow = () => {
    if (mode !== 'playing' || helpOpen || alertFrozen) return;
    if (swallowTimer > 0.12) return;
    swallowTimer = SWALLOW_DURATION_S;
    emitHud(true);
  };

  const triggerMagnet = () => {
    if (mode !== 'playing' || helpOpen || alertFrozen) return;
    if (magnetCooldown > 0) return;
    magnetTimer = MAGNET_DURATION_S;
    magnetCooldown = MAGNET_COOLDOWN_S;
    emitHud(true, 'Magnet pulse!');
  };

  const triggerShield = () => {
    if (mode !== 'playing' || helpOpen || alertFrozen) return;
    if (shieldCooldown > 0 || shieldTimer > 0) return;
    shieldTimer = SHIELD_DURATION_S;
    shieldCooldown = SHIELD_COOLDOWN_S;
    emitHud(true, 'Shield active');
  };

  const cycleCamera = () => {
    if (alertFrozen) return;
    cameraPresetIdx = (cameraPresetIdx + 1) % CAMERA_PRESETS.length;
    emitHud(true, `Camera: ${CAMERA_PRESETS[cameraPresetIdx].label}`);
  };

  const togglePause = () => {
    if (alertFrozen) return;
    if (mode === 'playing') {
      clearAllInput();
      mode = 'paused';
      emitHud(true);
    } else if (mode === 'paused' && !helpOpen) {
      mode = 'playing';
      emitHud(true);
    }
  };

  const toggleHelp = () => {
    if (alertFrozen) return;
    helpOpen = !helpOpen;
    if (helpOpen && mode === 'playing') {
      clearAllInput();
      mode = 'paused';
    } else if (!helpOpen && mode === 'paused') {
      mode = 'playing';
    }
    emitHud(true);
  };

  const placeEntities = () => {
    posDir.set(0, 0.25, 1).normalize();
    velocity.set(0, 0, 0);
    heading.set(1, 0, 0);
    heading.addScaledVector(posDir, -heading.dot(posDir)).normalize();
    buildRightHandedQuat(posDir, heading, whaleQuat);

    smoothCamPosDir.copy(posDir);
    smoothCamUp.set(0, 1, 0).addScaledVector(posDir, -posDir.y).normalize();

    for (const d of debrisItems) {
      d.dir.copy(randomUnitOnSphere(0.75, posDir));
      d.axis.copy(randomUnitOnSphere(0.35, d.dir)).cross(d.dir).normalize();
      d.mesh.position.copy(d.dir).multiplyScalar(ORBIT_RADIUS);
      d.hp = d.maxHp;
      d.active = true;
      d.respawnTimer = 0;
      d.spawnScale = 1;
      d.biteCooldown = 0;
      d.flashTimer = 0;
      d.mesh.visible = true;
      d.mesh.scale.setScalar(1);
    }

    for (const s of satelliteItems) {
      s.dir.copy(randomUnitOnSphere(0.65, posDir));
      s.axis.copy(randomUnitOnSphere(0.35, s.dir)).cross(s.dir).normalize();
      s.group.position.copy(s.dir).multiplyScalar(ORBIT_RADIUS);
      s.group.lookAt(0, 0, 0);
    }
  };

  const exportSnapshot = () => ({
    mode: mode === 'playing' ? 'paused' : mode,
    score,
    lives,
    comboStreak,
    comboTimer,
    energy,
    timeLeft,
    debrisCollected,
    smallCleared,
    largeCleared,
    fastCleared,
    satellitesHit,
    hitCooldown,
    hitFlash,
    pickupFlash,
    visualBank,
    swimPhase,
    idleTime,
    swallowTimer,
    magnetTimer,
    magnetCooldown,
    shieldTimer,
    shieldCooldown,
    cameraPresetIdx,
    zoomScale,
    posDir: { x: posDir.x, y: posDir.y, z: posDir.z },
    heading: { x: heading.x, y: heading.y, z: heading.z },
    velocity: { x: velocity.x, y: velocity.y, z: velocity.z },
    smoothCamPosDir: { x: smoothCamPosDir.x, y: smoothCamPosDir.y, z: smoothCamPosDir.z },
    smoothCamUp: { x: smoothCamUp.x, y: smoothCamUp.y, z: smoothCamUp.z },
    debrisItems: debrisItems.map((d) => ({
      dir: { x: d.dir.x, y: d.dir.y, z: d.dir.z },
      axis: { x: d.axis.x, y: d.axis.y, z: d.axis.z },
      hp: d.hp,
      active: d.active,
      respawnTimer: d.respawnTimer,
      spawnScale: d.spawnScale,
      biteCooldown: d.biteCooldown,
      flashTimer: d.flashTimer,
    })),
    satelliteItems: satelliteItems.map((s) => ({
      dir: { x: s.dir.x, y: s.dir.y, z: s.dir.z },
      axis: { x: s.axis.x, y: s.axis.y, z: s.axis.z },
    })),
  });

  const importSnapshot = (snap) => {
    if (!snap) return;
    clearAllInput();
    helpOpen = false;
    alertFrozen = false;
    mode = snap.mode === 'gameover' ? 'gameover' : snap.mode === 'ready' ? 'ready' : 'paused';
    score = Number(snap.score) || 0;
    lives = typeof snap.lives === 'number' ? snap.lives : MAX_LIVES;
    comboStreak = Number(snap.comboStreak) || 0;
    comboTimer = Number(snap.comboTimer) || 0;
    energy = typeof snap.energy === 'number' ? snap.energy : 100;
    timeLeft = typeof snap.timeLeft === 'number' ? snap.timeLeft : ROUND_DURATION_S;
    debrisCollected = Number(snap.debrisCollected) || 0;
    smallCleared = Number(snap.smallCleared) || 0;
    largeCleared = Number(snap.largeCleared) || 0;
    fastCleared = Number(snap.fastCleared) || 0;
    satellitesHit = Number(snap.satellitesHit) || 0;
    hitCooldown = Number(snap.hitCooldown) || 0;
    hitFlash = Number(snap.hitFlash) || 0;
    pickupFlash = Number(snap.pickupFlash) || 0;
    visualBank = Number(snap.visualBank) || 0;
    swimPhase = Number(snap.swimPhase) || 0;
    idleTime = Number(snap.idleTime) || 0;
    swallowTimer = Number(snap.swallowTimer) || 0;
    magnetTimer = Number(snap.magnetTimer) || 0;
    magnetCooldown = Number(snap.magnetCooldown) || 0;
    shieldTimer = Number(snap.shieldTimer) || 0;
    shieldCooldown = Number(snap.shieldCooldown) || 0;
    cameraPresetIdx =
      typeof snap.cameraPresetIdx === 'number'
        ? Math.min(CAMERA_PRESETS.length - 1, Math.max(0, snap.cameraPresetIdx))
        : 0;
    zoomScale = typeof snap.zoomScale === 'number' ? snap.zoomScale : 1.0;

    if (snap.posDir) posDir.set(snap.posDir.x, snap.posDir.y, snap.posDir.z).normalize();
    if (snap.heading) heading.set(snap.heading.x, snap.heading.y, snap.heading.z).normalize();
    if (snap.velocity) velocity.set(snap.velocity.x, snap.velocity.y, snap.velocity.z);
    if (snap.smoothCamPosDir) {
      smoothCamPosDir
        .set(snap.smoothCamPosDir.x, snap.smoothCamPosDir.y, snap.smoothCamPosDir.z)
        .normalize();
    } else {
      smoothCamPosDir.copy(posDir);
    }
    if (snap.smoothCamUp) {
      smoothCamUp
        .set(snap.smoothCamUp.x, snap.smoothCamUp.y, snap.smoothCamUp.z)
        .normalize();
    }

    buildRightHandedQuat(posDir, heading, whaleQuat);
    whale.group.position.copy(posDir).multiplyScalar(ORBIT_RADIUS);
    whale.group.quaternion.copy(whaleQuat);
    whale.group.visible = true;

    if (Array.isArray(snap.debrisItems)) {
      snap.debrisItems.forEach((ds, idx) => {
        const d = debrisItems[idx];
        if (!d || !ds) return;
        if (ds.dir) d.dir.set(ds.dir.x, ds.dir.y, ds.dir.z).normalize();
        if (ds.axis) d.axis.set(ds.axis.x, ds.axis.y, ds.axis.z).normalize();
        d.hp = typeof ds.hp === 'number' ? ds.hp : d.maxHp;
        d.active = ds.active !== false;
        d.respawnTimer = Number(ds.respawnTimer) || 0;
        d.spawnScale = typeof ds.spawnScale === 'number' ? ds.spawnScale : 1;
        d.biteCooldown = Number(ds.biteCooldown) || 0;
        d.flashTimer = Number(ds.flashTimer) || 0;
        d.mesh.position.copy(d.dir).multiplyScalar(ORBIT_RADIUS);
        d.mesh.visible = d.active;
        const hpScale = d.kind === 'large' ? 0.56 + 0.44 * (d.hp / d.maxHp) : 1;
        d.mesh.scale.setScalar(d.spawnScale * hpScale);
      });
    }

    if (Array.isArray(snap.satelliteItems)) {
      snap.satelliteItems.forEach((ss, idx) => {
        const s = satelliteItems[idx];
        if (!s || !ss) return;
        if (ss.dir) s.dir.set(ss.dir.x, ss.dir.y, ss.dir.z).normalize();
        if (ss.axis) s.axis.set(ss.axis.x, ss.axis.y, ss.axis.z).normalize();
        s.group.position.copy(s.dir).multiplyScalar(ORBIT_RADIUS);
        s.group.lookAt(0, 0, 0);
      });
    }

    const camPreset = CAMERA_PRESETS[cameraPresetIdx];
    camera.position
      .copy(smoothCamPosDir)
      .multiplyScalar(ORBIT_RADIUS + camPreset.upOffset * zoomScale)
      .addScaledVector(smoothCamUp, camPreset.northOffset * zoomScale);
    camera.up.copy(smoothCamUp);
    camera.lookAt(smoothCamPosDir.clone().multiplyScalar(ORBIT_RADIUS));

    emitHud(true);
  };

  const startRound = () => {
    clearAllInput();
    helpOpen = false;
    alertFrozen = false;
    score = 0;
    lives = MAX_LIVES;
    comboStreak = 0;
    comboTimer = 0;
    energy = 100;
    timeLeft = ROUND_DURATION_S;
    debrisCollected = 0;
    smallCleared = 0;
    largeCleared = 0;
    fastCleared = 0;
    satellitesHit = 0;
    hitCooldown = 0;
    hitFlash = 0;
    pickupFlash = 0;
    visualBank = 0;
    swallowTimer = 0;
    magnetTimer = 0;
    magnetCooldown = 0;
    shieldTimer = 0;
    shieldCooldown = 0;
    whale.group.visible = true;
    mode = 'playing';
    placeEntities();
    emitHud(true);
  };

  const finishRound = (reason) => {
    clearAllInput();
    helpOpen = false;
    mode = 'gameover';
    velocity.set(0, 0, 0);
    swallowTimer = 0;
    magnetTimer = 0;
    shieldTimer = 0;
    whale.group.visible = true;
    emitHud(true);
    onGameOver?.({
      reason,
      score,
      lives,
      debrisCollected,
      smallCleared,
      largeCleared,
      fastCleared,
      satellitesHit,
      timeSurvived: Math.round(ROUND_DURATION_S - Math.max(0, timeLeft)),
    });
  };

  // Keyboard handlers (Shift = boost, Space = swallow, E = magnet, Q = shield,
  // C = camera, P/Esc = pause, R = restart, H = help)
  const onKeyDown = (e) => {
    if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(
        e.code,
      )
    ) {
      e.preventDefault();
    }

    if (e.repeat && ['Space', 'KeyE', 'KeyQ', 'KeyC', 'KeyP', 'Escape', 'KeyR', 'KeyH'].includes(e.code)) {
      return;
    }

    // Ignore all game keys while frozen by a serious screening alert
    if (alertFrozen) return;

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = true;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = true;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.boost = true;

    if (e.code === 'Space') triggerSwallow();
    if (e.code === 'KeyE') triggerMagnet();
    if (e.code === 'KeyQ') triggerShield();
    if (e.code === 'KeyC') cycleCamera();
    if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
    if (e.code === 'KeyR') startRound();
    if (e.code === 'KeyH') toggleHelp();
  };

  const onKeyUp = (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.boost = false;
  };

  const onWheel = (e) => {
    if (alertFrozen) return;
    e.preventDefault();
    zoomScale = THREE.MathUtils.clamp(zoomScale + e.deltaY * 0.0009, 0.62, 1.8);
  };

  const onVisibilityChange = () => {
    if (document.hidden) clearAllInput();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearAllInput);
  document.addEventListener('visibilitychange', onVisibilityChange);
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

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

  placeEntities();

  // Position camera in a clean 3/4 side-above showcase angle so the arched back,
  // pale grooved belly edge, slim tail peduncle, glowing rings, and fluke all read clearly!
  const setInitialCamera = () => {
    const up = posDir.clone().normalize();
    const north = new THREE.Vector3(0, 1, 0).addScaledVector(up, -up.y).normalize();
    camera.position
      .copy(up)
      .multiplyScalar(ORBIT_RADIUS + 0.92)
      .addScaledVector(north, -1.25);
    camera.up.copy(north);
    camera.lookAt(posDir.clone().multiplyScalar(ORBIT_RADIUS));
  };
  setInitialCamera();

  const timer = typeof THREE.Timer === 'function' ? new THREE.Timer() : null;
  let lastTime = performance.now();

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

    // Serious screening alert: freeze EVERY single motion, timer, cooldown, particle & glow in place!
    if (alertFrozen) {
      renderer.render(scene, camera);
      return;
    }

    idleTime += delta;

    // Debris spin, fast debris orbital travel, crack flash & timed regeneration
    for (const d of debrisItems) {
      if (!d.active) {
        if (mode === 'playing') {
          d.respawnTimer -= delta;
          if (d.respawnTimer <= 0) {
            d.dir.copy(randomUnitOnSphere(0.72, posDir));
            d.axis.copy(randomUnitOnSphere(0.35, d.dir)).cross(d.dir).normalize();
            d.mesh.position.copy(d.dir).multiplyScalar(ORBIT_RADIUS);
            d.hp = d.maxHp;
            d.active = true;
            d.spawnScale = 0.05;
            d.biteCooldown = 0;
            d.flashTimer = 0;
            d.mesh.scale.setScalar(d.spawnScale);
            d.mesh.visible = true;
          }
        }
        continue;
      }

      if (mode === 'playing') {
        d.biteCooldown = Math.max(0, d.biteCooldown - delta);
        if (d.kind === 'fast') {
          tmpQ.setFromAxisAngle(d.axis, d.orbitSpeed * delta);
          d.dir.applyQuaternion(tmpQ).normalize();
          d.mesh.position.copy(d.dir).multiplyScalar(ORBIT_RADIUS);
          // Point fast shard forward along its travel direction
          tmpCross.crossVectors(d.axis, d.dir).normalize();
          tmpLookAt.copy(d.mesh.position).add(tmpCross);
          d.mesh.lookAt(tmpLookAt);
        }
      }

      // Compute visible shrink stage for damaged large debris
      const hpScale = d.kind === 'large' ? 0.56 + 0.44 * (d.hp / d.maxHp) : 1;
      if (d.spawnScale < 1) {
        d.spawnScale = Math.min(1, d.spawnScale + delta * 2.4);
      }
      d.mesh.scale.setScalar(d.spawnScale * hpScale);

      if (d.kind === 'large') {
        if (d.flashTimer > 0) {
          d.flashTimer = Math.max(0, d.flashTimer - delta * 4.0);
          d.mat.emissive.setHex(0xffe0a3).lerp(new THREE.Color(0x993714), 1 - d.flashTimer);
          d.mat.emissiveIntensity = 0.72 + d.flashTimer * 1.1;
        } else {
          d.mat.emissive.setHex(0x993714);
          d.mat.emissiveIntensity = 0.72;
        }
      }

      if (d.kind !== 'fast') {
        d.mesh.rotation.x += delta * d.spinRate * 0.7;
        d.mesh.rotation.y += delta * d.spinRate * 0.5;
      }
    }
    if (mode === 'playing') {
      for (const s of satelliteItems) {
        tmpQ.setFromAxisAngle(s.axis, s.speed * delta);
        s.dir.applyQuaternion(tmpQ).normalize();
        s.group.position.copy(s.dir).multiplyScalar(ORBIT_RADIUS);
        s.group.lookAt(0, 0, 0);
      }
    }

    let speed = velocity.length();
    let targetBank = 0;

    if (mode === 'playing') {
      // Combine keyboard + analog touch joystick
      let ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0) + joy.x;
      let iy = (keys.up ? 1 : 0) - (keys.down ? 1 : 0) + joy.y;
      const inputLen = Math.hypot(ix, iy);
      if (inputLen > 1) {
        ix /= inputLen;
        iy /= inputLen;
      }
      const hasInput = inputLen > 0.06;
      const boosting = hasInput && (keys.boost || joy.boost) && energy > 0;

      // Camera-tangent movement axes so every direction & reversal matches the screen
      tmpCamFwd.copy(smoothCamUp).addScaledVector(posDir, -smoothCamUp.dot(posDir));
      if (tmpCamFwd.lengthSq() < 1e-6) {
        tmpCamFwd.set(0, 1, 0).addScaledVector(posDir, -posDir.y);
      }
      tmpCamFwd.normalize();
      tmpCamRight.crossVectors(tmpCamFwd, posDir).normalize();

      if (hasInput) {
        tmpDesired
          .set(0, 0, 0)
          .addScaledVector(tmpCamRight, ix)
          .addScaledVector(tmpCamFwd, iy)
          .normalize();

        const accel = boosting ? BOOST_ACCEL_RATE : ACCEL_RATE;
        const maxSpd = boosting ? BOOST_MAX_SPEED : MAX_SPEED;

        // Smooth delta-scaled acceleration toward desired direction
        velocity.addScaledVector(tmpDesired, accel * delta);
        const curLen = velocity.length();
        if (curLen > maxSpd) {
          velocity.multiplyScalar(maxSpd / curLen);
        }

        // Energy only drains while actively swimming/boosting
        const drainRate = boosting ? 5.2 : 1.15 * Math.min(1, inputLen);
        energy = Math.max(0, energy - drainRate * delta);
      } else {
        // Zero input: glide smoothly to a full stop via exponential drag
        const drag = Math.exp(-DRAG_RATE * delta);
        velocity.multiplyScalar(drag);
        if (velocity.lengthSq() < 1e-6) {
          velocity.set(0, 0, 0);
        }
      }

      // Advance whale ONLY from player-driven velocity
      speed = velocity.length();
      if (speed > 0) {
        posDir.addScaledVector(velocity, delta).normalize();
        // Re-project velocity onto the new tangent plane so speed stays true on sphere
        velocity.addScaledVector(posDir, -velocity.dot(posDir));

        // Update desired heading smoothly toward velocity direction
        tmpDesired.copy(velocity).normalize();

        // Compute signed bank angle from turning cross product, strictly clamped to ±20°
        tmpCross.crossVectors(heading, tmpDesired);
        const turnSign = tmpCross.dot(posDir);
        const speedFactor = Math.min(1, speed / MAX_SPEED);
        targetBank = THREE.MathUtils.clamp(turnSign * 1.45 * speedFactor, -MAX_BANK_RAD, MAX_BANK_RAD);

        heading.lerp(tmpDesired, 1 - Math.exp(-9.0 * delta));
        heading.addScaledVector(posDir, -heading.dot(posDir));
        if (heading.lengthSq() > 1e-6) heading.normalize();
      }

      // Game timer, combo decay & ability timers count down strictly while playing
      timeLeft -= delta;
      hitCooldown = Math.max(0, hitCooldown - delta);
      hitFlash = Math.max(0, hitFlash - delta * 2.8);
      pickupFlash = Math.max(0, pickupFlash - delta * 2.8);
      swallowTimer = Math.max(0, swallowTimer - delta);
      magnetTimer = Math.max(0, magnetTimer - delta);
      magnetCooldown = Math.max(0, magnetCooldown - delta);
      shieldTimer = Math.max(0, shieldTimer - delta);
      shieldCooldown = Math.max(0, shieldCooldown - delta);

      if (comboTimer > 0) {
        comboTimer = Math.max(0, comboTimer - delta);
        if (comboTimer <= 0) {
          comboStreak = 0;
        }
      }

      // Magnet pulse pulls ONLY small debris closer along the sphere
      const whalePos = whale.group.position;
      if (magnetTimer > 0) {
        for (const d of debrisItems) {
          if (!d.active || d.kind !== 'small') continue;
          const dist = whalePos.distanceTo(d.mesh.position);
          if (dist < MAGNET_RANGE && dist > 0.08) {
            d.dir.lerp(posDir, Math.min(1, delta * (2.3 / Math.max(0.42, dist)))).normalize();
            d.mesh.position.copy(d.dir).multiplyScalar(ORBIT_RADIUS);
          }
        }
      }

      // Compute snout-forward swallow center
      const swallowCenterX = whalePos.x + heading.x * 0.28;
      const swallowCenterY = whalePos.y + heading.y * 0.28;
      const swallowCenterZ = whalePos.z + heading.z * 0.28;

      // Debris collisions (small, 3-bite large, fast bonus)
      for (const d of debrisItems) {
        if (!d.active || d.biteCooldown > 0) continue;
        const bodyDist = whalePos.distanceTo(d.mesh.position);
        const reach = d.kind === 'large' ? LARGE_PICKUP_DIST : PICKUP_DIST;
        let struck = bodyDist < reach;

        if (!struck && swallowTimer > 0) {
          const sx = d.mesh.position.x - swallowCenterX;
          const sy = d.mesh.position.y - swallowCenterY;
          const sz = d.mesh.position.z - swallowCenterZ;
          if (Math.hypot(sx, sy, sz) < SWALLOW_RANGE) {
            struck = true;
          }
        }

        if (!struck) continue;

        d.hp -= 1;
        d.biteCooldown = 0.45;
        d.flashTimer = 1.0;

        if (d.hp > 0) {
          // Large rock chipped — spawn crack sparks & keep playing until 3 bites break it!
          pickupFlash = 0.45;
          spawnBurst(d.mesh.position, 0xffaa55, 10, 0.35);
          emitHud(
            true,
            `Bite! ${d.hp} ${d.hp === 1 ? 'bite' : 'bites'} left`,
          );
          continue;
        }

        // Debris cleared — burst sparkles, increment combo, award points & refill energy
        spawnBurst(
          d.mesh.position,
          d.kind === 'fast' ? 0xffe86e : d.kind === 'large' ? 0xff944d : 0xf6b76b,
          d.kind === 'large' ? 20 : 14,
          d.kind === 'fast' ? 0.56 : 0.42,
        );
        comboStreak += 1;
        comboTimer = COMBO_WINDOW_S;
        const mult = getComboMultiplier(comboStreak);
        const gained = d.points * mult;

        score += gained;
        energy = Math.min(100, energy + d.energyGain);
        debrisCollected += 1;
        if (d.kind === 'small') smallCleared += 1;
        if (d.kind === 'large') largeCleared += 1;
        if (d.kind === 'fast') fastCleared += 1;
        pickupFlash = 1.0;

        // Hide cleared shard and regenerate at a fresh spot after 3–5 seconds
        d.active = false;
        d.respawnTimer = 3.0 + Math.random() * 2.0;
        d.mesh.visible = false;

        const kindText =
          d.kind === 'large'
            ? 'Large cleared!'
            : d.kind === 'fast'
              ? 'Fast bonus!'
              : 'Debris cleared!';
        emitHud(
          true,
          `+${gained} ${kindText}${mult > 1 ? ` (×${mult})` : ''}`,
        );
      }

      if (hitCooldown <= 0) {
        for (const s of satelliteItems) {
          if (whalePos.distanceTo(s.group.position) < HIT_DIST) {
            if (shieldTimer > 0) {
              // Shield cleanly blocks one hit & protects life + combo!
              shieldTimer = 0;
              hitCooldown = 1.0;
              pickupFlash = 0.9;
              spawnBurst(whalePos, 0x76f0ff, 22, 0.58);
              emitHud(true, 'Shield blocked hit!');
              break;
            }
            lives = Math.max(0, lives - 1);
            comboStreak = 0;
            comboTimer = 0;
            energy = Math.max(0, energy - 10);
            satellitesHit += 1;
            hitCooldown = 1.5;
            hitFlash = 1.0;
            spawnBurst(whalePos, 0xf26b5e, 18, 0.48);
            emitHud(
              true,
              lives > 0 ? `−1 Life! Satellite hit` : 'Out of lives!',
            );
            break;
          }
        }
      }

      if (lives <= 0) {
        finishRound('Out of lives');
      } else if (energy <= 0) {
        finishRound('Energy depleted');
      } else if (timeLeft <= 0) {
        timeLeft = 0;
        finishRound('90-second mission complete');
      } else {
        emitHud(false);
      }
    } else if (mode === 'paused') {
      // Strictly frozen when paused (keeps velocity/position/timers untouched)
    } else {
      // Ready / Game Over: ZERO translation, ZERO Earth spin, ZERO autopilot!
      velocity.set(0, 0, 0);
      speed = 0;
    }

    // Gentle vertical bobbing when idle or gliding
    const bobOffset = Math.sin(idleTime * 1.65) * 0.022;
    whale.group.position.copy(posDir).multiplyScalar(ORBIT_RADIUS + bobOffset);

    // Smooth quaternion slerp toward travel direction + clamped <= 20° bank
    buildRightHandedQuat(posDir, heading, targetQuat);
    whaleQuat.slerp(targetQuat, 1 - Math.exp(-7.5 * delta));
    visualBank += (targetBank - visualBank) * (1 - Math.exp(-8.0 * delta));
    bankQuat.setFromAxisAngle(zAxis, -visualBank);
    whale.group.quaternion.copy(whaleQuat).multiply(bankQuat);

    // Animate tail up-and-down and flippers gently — faster when swimming faster!
    const swimRate = 1.85 + (speed / MAX_SPEED) * 7.2;
    swimPhase += delta * swimRate;
    const tailAmp = 0.14 + Math.min(1, speed / MAX_SPEED) * 0.22;
    whale.tailPivot.rotation.x = Math.sin(swimPhase) * tailAmp;
    whale.leftFlipperPivot.rotation.z = -0.18 + Math.sin(swimPhase * 0.72) * (0.06 + (speed / MAX_SPEED) * 0.12);
    whale.rightFlipperPivot.rotation.z = 0.18 - Math.sin(swimPhase * 0.72) * (0.06 + (speed / MAX_SPEED) * 0.12);

    // Subtle floating motion on glowing energy rings & orbiting pebbles
    whale.bodyRing.rotation.z += delta * 0.35;
    whale.tailRing.rotation.z -= delta * 0.45;
    whale.pebbles.forEach((p, idx) => {
      p.rotation.x += delta * (0.3 + idx * 0.1);
      p.rotation.y += delta * (0.4 + idx * 0.08);
    });

    // Subtle bioluminescent flash on pickup / hit
    if (hitFlash > 0.01) {
      whale.bodyMat.emissive.setHex(0xf26b5e).lerp(new THREE.Color(0x6fe4ff), 1 - hitFlash);
      whale.bodyMat.emissiveIntensity = 1.05 + hitFlash * 0.9;
      whale.ringCoreMat.color.setHex(0xf26b5e).lerp(new THREE.Color(0xaaf4ff), 1 - hitFlash);
    } else if (pickupFlash > 0.01) {
      whale.bodyMat.emissive.setHex(0xffd07a).lerp(new THREE.Color(0x6fe4ff), 1 - pickupFlash);
      whale.bodyMat.emissiveIntensity = 1.05 + pickupFlash * 0.75;
      whale.ringCoreMat.color.setHex(0xffd996).lerp(new THREE.Color(0xaaf4ff), 1 - pickupFlash);
    } else {
      whale.bodyMat.emissive.setHex(0x6fe4ff);
      whale.bodyMat.emissiveIntensity = 1.05;
      whale.ringCoreMat.color.setHex(0xaaf4ff);
    }

    // Animate mouth opening (Space swallow), tucked cleanly inside chin when closed
    const mouthOpenAmt =
      swallowTimer > 0
        ? Math.sin((swallowTimer / SWALLOW_DURATION_S) * Math.PI)
        : 0;
    whale.mouthPivot.visible = mouthOpenAmt > 0.04;
    whale.mouthPivot.rotation.x = mouthOpenAmt * 0.58;
    whale.mawGlowMat.opacity = mouthOpenAmt * 0.65;
    whale.mawRing.scale.setScalar(0.8 + mouthOpenAmt * 1.1);

    // Subtle invulnerability blink after losing a life
    if (mode === 'playing' && hitCooldown > 0 && hitFlash > 0.05) {
      whale.group.visible = Math.floor(idleTime * 16) % 2 === 0;
    } else {
      whale.group.visible = true;
    }

    if (magnetTimer > 0) {
      const mProg = 1 - magnetTimer / MAGNET_DURATION_S;
      const ringWave = (mProg * 2.2) % 1;
      whale.magnetRing.visible = true;
      whale.magnetRing.scale.setScalar(0.35 + ringWave * 1.15);
      whale.magnetPulseMat.opacity = (1 - ringWave) * 0.65;
    } else {
      whale.magnetRing.visible = false;
    }

    if (shieldTimer > 0) {
      whale.shieldGroup.visible = true;
      whale.shieldGroup.rotation.y += delta * 0.65;
      const pulse = 0.96 + Math.sin(idleTime * 5) * 0.04;
      whale.shieldGroup.scale.setScalar(pulse);
    } else {
      whale.shieldGroup.visible = false;
    }

    // Animate volumetric sun shafts, satellite beacons, ambient dust & wake/burst particles
    sunShafts.material.uniforms.uTime.value = idleTime;
    const blink = Math.sin(idleTime * 6.5) > 0.25 ? 1.0 : 0.35;
    satRes.mats.beaconMat.color.setRGB(0.42 * blink, 0.91 * blink, 1.0 * blink);
    dustMesh.rotation.y += delta * 0.01;

    // Gentle bioluminescent wake trail behind the whale tail fluke
    wakeTimer += delta * (1 + (speed / MAX_SPEED) * 3.5);
    if (wakeTimer > 0.085) {
      wakeTimer = 0;
      const tailPos = whale.group.position.clone().addScaledVector(heading, -0.44);
      spawnParticle(
        tailPos,
        {
          x: (Math.random() - 0.5) * 0.06,
          y: (Math.random() - 0.5) * 0.06,
          z: (Math.random() - 0.5) * 0.06,
        },
        0x66e4ff,
        speed > 0.04 ? 14 : 9,
        0.75 + Math.random() * 0.4,
      );
    }

    for (let i = 0; i < FX_MAX; i++) {
      if (fxLife[i] <= 0) {
        fxAlpha[i] = 0;
        continue;
      }
      fxLife[i] -= delta;
      if (fxLife[i] <= 0) {
        fxAlpha[i] = 0;
        continue;
      }
      fxPos[i * 3] += fxVel[i * 3] * delta;
      fxPos[i * 3 + 1] += fxVel[i * 3 + 1] * delta;
      fxPos[i * 3 + 2] += fxVel[i * 3 + 2] * delta;
      fxVel[i * 3] *= Math.exp(-1.6 * delta);
      fxVel[i * 3 + 1] *= Math.exp(-1.6 * delta);
      fxVel[i * 3 + 2] *= Math.exp(-1.6 * delta);
      fxAlpha[i] = Math.max(0, (fxLife[i] / fxMaxLife[i]) * 0.92);
    }
    fxGeo.attributes.position.needsUpdate = true;
    fxGeo.attributes.aColor.needsUpdate = true;
    fxGeo.attributes.aSize.needsUpdate = true;
    fxGeo.attributes.aAlpha.needsUpdate = true;

    // Smooth, shake-free orbital camera with preset & wheel zoom
    const camPreset = CAMERA_PRESETS[cameraPresetIdx];
    const camSmooth = 1 - Math.exp(-3.8 * delta);
    smoothCamPosDir.lerp(posDir, camSmooth).normalize();

    tmpCamFwd.copy(smoothCamUp).addScaledVector(smoothCamPosDir, -smoothCamUp.dot(smoothCamPosDir));
    if (tmpCamFwd.lengthSq() > 1e-4) {
      tmpCamFwd.normalize();
      smoothCamUp.lerp(tmpCamFwd, camSmooth).normalize();
    }

    tmpTargetCamPos
      .copy(smoothCamPosDir)
      .multiplyScalar(ORBIT_RADIUS + camPreset.upOffset * zoomScale)
      .addScaledVector(smoothCamUp, camPreset.northOffset * zoomScale);

    camera.position.lerp(tmpTargetCamPos, camSmooth);
    tmpLookAt.copy(smoothCamPosDir).multiplyScalar(ORBIT_RADIUS);
    camera.up.copy(smoothCamUp);
    camera.lookAt(tmpLookAt);

    renderer.render(scene, camera);
  };

  renderer.setAnimationLoop(renderFrame);

  return {
    startRound,
    triggerSwallow,
    triggerMagnet,
    triggerShield,
    cycleCamera,
    togglePause,
    toggleHelp,
    clearAllInput,
    setAlertFrozen,
    exportSnapshot,
    importSnapshot,
    setJoystick(x, y) {
      if (alertFrozen) return;
      joy.x = THREE.MathUtils.clamp(Number(x) || 0, -1, 1);
      joy.y = THREE.MathUtils.clamp(Number(y) || 0, -1, 1);
    },
    setBoost(pressed) {
      if (alertFrozen) {
        joy.boost = false;
        return;
      }
      joy.boost = Boolean(pressed);
    },
    getDebugState() {
      return {
        mode,
        alertFrozen,
        helpOpen,
        pos: {
          x: Number(posDir.x.toFixed(4)),
          y: Number(posDir.y.toFixed(4)),
          z: Number(posDir.z.toFixed(4)),
        },
        speed: Number(velocity.length().toFixed(4)),
        bankDeg: Number(THREE.MathUtils.radToDeg(visualBank).toFixed(2)),
        timeLeft: Number(timeLeft.toFixed(2)),
        zoomScale: Number(zoomScale.toFixed(2)),
        camera: CAMERA_PRESETS[cameraPresetIdx].label,
      };
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllInput);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      renderer.domElement.removeEventListener('wheel', onWheel);

      whale.dispose();
      earthGeo.dispose();
      earthMat.dispose();
      earthTexture?.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      smallDebrisGeo.dispose();
      smallDebrisMat.dispose();
      largeDebrisGeo.dispose();
      largeDebrisMat.dispose();
      fastDebrisGeo.dispose();
      fastDebrisMat.dispose();
      debrisItems.forEach((d) => {
        if (d.kind === 'large') d.mat.dispose();
      });
      satRes.dispose();
      sunShafts.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      fxGeo.dispose();
      fxMat.dispose();
      stars.geometry.dispose();
      stars.material.dispose();

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
