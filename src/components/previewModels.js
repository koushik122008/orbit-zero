import * as THREE from 'three';

// ---------- Deterministic pseudo-random helper ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Procedural PBR Canvas Textures ----------

function createCrinkledFoilMaps(baseHex = '#cfa03c', darkHex = '#8a641b', seed = 101) {
  const size = 256;
  const rand = mulberry32(seed);

  const colorC = document.createElement('canvas');
  colorC.width = size;
  colorC.height = size;
  const cctx = colorC.getContext('2d');

  const bumpC = document.createElement('canvas');
  bumpC.width = size;
  bumpC.height = size;
  const bctx = bumpC.getContext('2d');

  cctx.fillStyle = baseHex;
  cctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Faceted crinkle triangles simulating Kapton MLI foil blankets
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 20;
    const a1 = rand() * Math.PI * 2;
    const a2 = a1 + 1.2 + rand() * 1.4;
    const a3 = a2 + 1.2 + rand() * 1.4;
    const bright = rand();

    cctx.beginPath();
    cctx.moveTo(x + Math.cos(a1) * r, y + Math.sin(a1) * r);
    cctx.lineTo(x + Math.cos(a2) * r, y + Math.sin(a2) * r);
    cctx.lineTo(x + Math.cos(a3) * r, y + Math.sin(a3) * r);
    cctx.closePath();
    cctx.fillStyle =
      bright > 0.55
        ? `rgba(255, 224, 130, ${0.14 + (bright - 0.55) * 0.45})`
        : `rgba(60, 38, 6, ${0.16 + (0.55 - bright) * 0.4})`;
    cctx.fill();

    bctx.beginPath();
    bctx.moveTo(x + Math.cos(a1) * r, y + Math.sin(a1) * r);
    bctx.lineTo(x + Math.cos(a2) * r, y + Math.sin(a2) * r);
    bctx.lineTo(x + Math.cos(a3) * r, y + Math.sin(a3) * r);
    bctx.closePath();
    const g = Math.floor(45 + bright * 185);
    bctx.fillStyle = `rgba(${g}, ${g}, ${g}, 0.55)`;
    bctx.fill();
  }

  // Faint seam tape lines
  cctx.strokeStyle = darkHex;
  cctx.globalAlpha = 0.25;
  cctx.lineWidth = 2;
  cctx.strokeRect(6, 6, size - 12, size - 12);
  cctx.beginPath();
  cctx.moveTo(size / 2, 0);
  cctx.lineTo(size / 2, size);
  cctx.stroke();
  cctx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(colorC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpC);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

function createSolarPanelMap(cracked = false) {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Deep silicon photovoltaic navy-blue
  ctx.fillStyle = '#0e2447';
  ctx.fillRect(0, 0, w, h);

  const cols = 4;
  const rows = 8;
  const cw = w / cols;
  const ch = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const shade = (r + col) % 2 === 0 ? '#163566' : '#122c57';
      ctx.fillStyle = shade;
      ctx.fillRect(col * cw + 3, r * ch + 3, cw - 6, ch - 6);

      // Subtle vertical cell collector grid lines
      ctx.strokeStyle = 'rgba(130, 185, 240, 0.22)';
      ctx.lineWidth = 1;
      for (let s = 1; s < 4; s++) {
        const lx = col * cw + 3 + ((cw - 6) * s) / 4;
        ctx.beginPath();
        ctx.moveTo(lx, r * ch + 3);
        ctx.lineTo(lx, (r + 1) * ch - 3);
        ctx.stroke();
      }
    }
  }

  // Crisp silver cell border frame & corner tabs
  ctx.strokeStyle = '#9bb2cc';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  if (cracked) {
    // Jagged impact cracks & scorch marks
    ctx.strokeStyle = 'rgba(10, 14, 22, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(20, 40);
    ctx.lineTo(118, 185);
    ctx.lineTo(90, 290);
    ctx.lineTo(220, 380);
    ctx.moveTo(118, 185);
    ctx.lineTo(215, 110);
    ctx.stroke();

    ctx.fillStyle = 'rgba(20, 16, 14, 0.45)';
    ctx.beginPath();
    ctx.arc(118, 185, 36, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function createAsteroidMaps(seed = 404) {
  const size = 256;
  const rand = mulberry32(seed);

  const colC = document.createElement('canvas');
  colC.width = size;
  colC.height = size;
  const cctx = colC.getContext('2d');

  const bumpC = document.createElement('canvas');
  bumpC.width = size;
  bumpC.height = size;
  const bctx = bumpC.getContext('2d');

  cctx.fillStyle = '#6f6a62';
  cctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Dusty grey-brown regolith blotches
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 5;
    const tone = rand();
    const base = Math.floor(68 + tone * 82);
    const warm = Math.floor(tone * 10);
    cctx.fillStyle = `rgba(${base + warm}, ${base + Math.floor(warm * 0.6)}, ${base - 4}, 0.24)`;
    cctx.beginPath();
    cctx.arc(x, y, r, 0, Math.PI * 2);
    cctx.fill();

    const bv = Math.floor(40 + tone * 175);
    bctx.fillStyle = `rgba(${bv}, ${bv}, ${bv}, 0.28)`;
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }

  // Painted mini-craters with darker bowls & lighter ejecta rims
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 16;

    const rimGrad = cctx.createRadialGradient(x, y, r * 0.5, x, y, r * 1.15);
    rimGrad.addColorStop(0, 'rgba(42, 38, 34, 0.55)');
    rimGrad.addColorStop(0.75, 'rgba(138, 130, 118, 0.28)');
    rimGrad.addColorStop(1, 'rgba(110, 105, 98, 0)');
    cctx.fillStyle = rimGrad;
    cctx.beginPath();
    cctx.arc(x, y, r * 1.15, 0, Math.PI * 2);
    cctx.fill();

    const bGrad = bctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    bGrad.addColorStop(0, 'rgba(20, 20, 20, 0.75)');
    bGrad.addColorStop(0.78, 'rgba(210, 210, 210, 0.45)');
    bGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bctx.fillStyle = bGrad;
    bctx.beginPath();
    bctx.arc(x, y, r, 0, Math.PI * 2);
    bctx.fill();
  }

  const map = new THREE.CanvasTexture(colC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpC);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

// ---------- Model 1: Realistic Orbital Satellite ----------

function buildSatellitePreview() {
  const root = new THREE.Group();
  const textures = [];

  const goldMaps = createCrinkledFoilMaps('#d4a33a', '#7c5612', 111);
  const silverMaps = createCrinkledFoilMaps('#b9c3cf', '#6d7785', 222);
  const solarMap = createSolarPanelMap(false);
  textures.push(goldMaps.map, goldMaps.bumpMap, silverMaps.map, silverMaps.bumpMap, solarMap);

  const goldFoilMat = new THREE.MeshStandardMaterial({
    map: goldMaps.map,
    bumpMap: goldMaps.bumpMap,
    bumpScale: 0.032,
    metalness: 0.92,
    roughness: 0.34,
  });

  const silverFoilMat = new THREE.MeshStandardMaterial({
    map: silverMaps.map,
    bumpMap: silverMaps.bumpMap,
    bumpScale: 0.025,
    metalness: 0.88,
    roughness: 0.38,
  });

  const solarMat = new THREE.MeshStandardMaterial({
    map: solarMap,
    metalness: 0.55,
    roughness: 0.22,
  });

  const metalFrameMat = new THREE.MeshStandardMaterial({
    color: 0xb6c1ce,
    metalness: 0.82,
    roughness: 0.34,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x3b4450,
    metalness: 0.78,
    roughness: 0.42,
  });

  const dishWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf5,
    metalness: 0.12,
    roughness: 0.32,
    side: THREE.DoubleSide,
  });

  const lensGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1a5f9e,
    emissive: 0x0a294d,
    emissiveIntensity: 0.6,
    metalness: 0.95,
    roughness: 0.08,
  });

  // Main gold MLI foil bus cube
  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.62, 0.66), goldFoilMat);
  root.add(bus);

  // Silver thermal radiator patch on side
  const sidePatch = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.42), silverFoilMat);
  sidePatch.position.set(-0.34, 0.02, 0);
  root.add(sidePatch);

  // Structural corner rail trims
  const railGeo = new THREE.BoxGeometry(0.035, 0.66, 0.035);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, metalFrameMat);
      rail.position.set(sx * 0.335, 0, sz * 0.325);
      root.add(rail);
    }
  }

  // Two long blue solar panel wings with V-shaped truss yokes
  const addSolarWing = (side) => {
    const wing = new THREE.Group();

    // Truss yoke arms
    const yokeBarGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.34, 8);
    const armL = new THREE.Mesh(yokeBarGeo, metalFrameMat);
    armL.position.set(side * 0.48, 0, -0.14);
    armL.rotation.z = Math.PI / 2;
    armL.rotation.y = side * -0.45;
    wing.add(armL);

    const armR = new THREE.Mesh(yokeBarGeo, metalFrameMat);
    armR.position.set(side * 0.48, 0, 0.14);
    armR.rotation.z = Math.PI / 2;
    armR.rotation.y = side * 0.45;
    wing.add(armR);

    // Two articulated segmented panel frames per wing
    for (let seg = 0; seg < 2; seg++) {
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.026, 0.46),
        metalFrameMat,
      );
      const cells = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 0.032, 0.42),
        solarMat,
      );
      const xPos = side * (0.9 + seg * 0.62);
      frame.position.set(xPos, 0, 0);
      cells.position.set(xPos, 0, 0);
      wing.add(frame, cells);
    }

    // Rotate wing gently vertically/horizontally to frame nicely inside preview box
    wing.rotation.z = 0;
    root.add(wing);
  };

  addSolarWing(1);
  addSolarWing(-1);

  // White parabolic dish antenna on right/front corner
  const dishPts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    dishPts.push(new THREE.Vector2(t * 0.28, t * t * 0.095));
  }
  const dishGroup = new THREE.Group();
  const dishMesh = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 28), dishWhiteMat);
  dishGroup.add(dishMesh);

  // Tripod feed horn struts
  const strutGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.26, 6);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const strut = new THREE.Mesh(strutGeo, metalFrameMat);
    strut.position.set(Math.cos(a) * 0.1, 0.14, Math.sin(a) * 0.1);
    strut.rotation.z = Math.cos(a) * 0.68;
    strut.rotation.x = -Math.sin(a) * 0.68;
    dishGroup.add(strut);
  }
  const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.012, 0.06, 12), metalFrameMat);
  feedHorn.position.set(0, 0.23, 0);
  dishGroup.add(feedHorn);

  dishGroup.rotation.z = -Math.PI / 2;
  dishGroup.position.set(0.36, 0.06, 0.12);
  root.add(dishGroup);

  // Optical camera lenses on front face (+Z)
  const addLens = (x, y, radius) => {
    const housing = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius * 1.05, 0.14, 18),
      darkMetalMat,
    );
    housing.rotation.x = Math.PI / 2;
    housing.position.set(x, y, 0.36);

    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.78, radius * 0.78, 0.02, 18),
      lensGlassMat,
    );
    glass.rotation.x = Math.PI / 2;
    glass.position.set(x, y, 0.425);
    root.add(housing, glass);
  };
  addLens(-0.1, 0.12, 0.095);
  addLens(-0.1, -0.14, 0.072);

  // Rear main engine nozzle (-Z)
  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.15, 0.22, 20),
    darkMetalMat,
  );
  nozzle.rotation.x = -Math.PI / 2;
  nozzle.position.set(0, 0, -0.43);
  root.add(nozzle);

  // Corner RCS attitude thruster cones
  const rcsGeo = new THREE.ConeGeometry(0.028, 0.075, 10);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const rcs = new THREE.Mesh(rcsGeo, darkMetalMat);
      rcs.position.set(sx * 0.34, sy * 0.34, -0.22);
      rcs.rotation.z = sx * -0.55;
      rcs.rotation.x = sy * 0.45;
      root.add(rcs);
    }
  }

  // Fit comfortably inside the preview camera frustum
  root.scale.setScalar(0.58);
  root.rotation.set(0.22, -0.52, 0.08);
  return { root, textures };
}

// ---------- Model 2: Realistic Broken Space Debris ----------

function buildDebrisPreview() {
  const root = new THREE.Group();
  const textures = [];

  const goldMaps = createCrinkledFoilMaps('#dfb148', '#7d5612', 333);
  const silverMaps = createCrinkledFoilMaps('#c1cbd6', '#697380', 444);
  const crackedSolarMap = createSolarPanelMap(true);
  textures.push(
    goldMaps.map,
    goldMaps.bumpMap,
    silverMaps.map,
    silverMaps.bumpMap,
    crackedSolarMap,
  );

  const charredFrameMat = new THREE.MeshStandardMaterial({
    color: 0x626b78,
    metalness: 0.65,
    roughness: 0.54,
  });

  const interiorDarkMat = new THREE.MeshStandardMaterial({
    color: 0x2f3640,
    metalness: 0.35,
    roughness: 0.78,
  });

  const tornGoldMat = new THREE.MeshStandardMaterial({
    map: goldMaps.map,
    bumpMap: goldMaps.bumpMap,
    bumpScale: 0.045,
    metalness: 0.86,
    roughness: 0.44,
    side: THREE.DoubleSide,
  });

  const tornSilverMat = new THREE.MeshStandardMaterial({
    map: silverMaps.map,
    bumpMap: silverMaps.bumpMap,
    bumpScale: 0.04,
    metalness: 0.8,
    roughness: 0.48,
    side: THREE.DoubleSide,
  });

  const crackedPanelMat = new THREE.MeshStandardMaterial({
    map: crackedSolarMap,
    metalness: 0.5,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });

  const wireMat = new THREE.MeshStandardMaterial({
    color: 0x687280,
    metalness: 0.55,
    roughness: 0.52,
  });

  // Damaged hollow satellite skeleton frame
  const coreInner = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.5, 0.52), interiorDarkMat);
  root.add(coreInner);

  // Small exposed avionics boxes peeking out the broken front cavity
  const boxA = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.16), charredFrameMat);
  boxA.position.set(-0.11, -0.06, 0.2);
  boxA.rotation.set(0.12, -0.18, 0.08);
  const boxB = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.14), silverMaps ? tornSilverMat : charredFrameMat);
  boxB.position.set(0.14, 0.08, 0.18);
  boxB.rotation.set(-0.15, 0.22, -0.12);
  root.add(boxA, boxB);

  // Bent corner structural struts
  const strutGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.78, 8);
  const strutConfigs = [
    [-0.31, 0.29, 0, 0.08, 0, Math.PI / 2 + 0.12],
    [0.31, -0.29, 0, -0.12, 0.06, Math.PI / 2 - 0.14],
    [-0.3, -0.28, 0.26, 0.15, 0.08, 0.08],
    [0.3, 0.28, -0.25, -0.16, 0.05, -0.14],
    [-0.32, 0.02, -0.28, 0.22, 0, 0.18],
    [0.32, -0.04, 0.28, -0.18, 0.1, -0.15],
  ];
  strutConfigs.forEach(([x, y, z, rx, ry, rz]) => {
    const s = new THREE.Mesh(strutGeo, charredFrameMat);
    s.position.set(x, y, z);
    s.rotation.set(rx, ry, rz);
    root.add(s);
  });

  // Torn crumpled gold & silver foil flaps wrapping exterior asymmetrically
  const foilFlapConfigs = [
    [0.52, 0.34, [-0.24, 0.12, -0.28], [0.18, -0.25, 0.1], tornGoldMat],
    [0.44, 0.28, [0.22, -0.1, -0.3], [-0.22, 0.3, -0.15], tornSilverMat],
    [0.38, 0.3, [-0.34, -0.08, 0.04], [0.1, -Math.PI / 2 + 0.22, 0.25], tornGoldMat],
    [0.36, 0.26, [0.33, 0.15, -0.02], [-0.14, Math.PI / 2 - 0.28, -0.12], tornSilverMat],
    [0.42, 0.24, [0.06, 0.31, -0.06], [Math.PI / 2 - 0.25, 0.12, 0.3], tornGoldMat],
  ];
  foilFlapConfigs.forEach(([w, h, pos, rot, mat]) => {
    const flapGeo = new THREE.PlaneGeometry(w, h, 4, 4);
    const pAttr = flapGeo.attributes.position;
    for (let i = 0; i < pAttr.count; i++) {
      const vx = pAttr.getX(i);
      const vy = pAttr.getY(i);
      pAttr.setZ(i, Math.sin(vx * 11) * 0.028 + Math.cos(vy * 13) * 0.024);
    }
    flapGeo.computeVertexNormals();
    const flap = new THREE.Mesh(flapGeo, mat);
    flap.position.set(...pos);
    flap.rotation.set(...rot);
    root.add(flap);
  });

  // Cracked & jagged solar panel fragments hanging off broken hinges
  const addShard = (w, h, pos, rot) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, h), crackedPanelMat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    root.add(m);
  };
  addShard(0.46, 0.36, [-0.52, 0.22, 0.08], [0.42, 0.28, 0.65]);
  addShard(0.32, 0.28, [0.48, -0.18, 0.18], [-0.36, -0.22, -0.58]);
  addShard(0.28, 0.2, [0.08, 0.36, -0.26], [0.85, 0.45, 0.22]);

  // Loose dangling curved wires (TubeGeometry)
  const wireCurves = [
    [
      [-0.14, -0.22, 0.24],
      [-0.24, -0.42, 0.3],
      [-0.12, -0.58, 0.18],
    ],
    [
      [0.12, -0.2, 0.22],
      [0.26, -0.38, 0.32],
      [0.36, -0.48, 0.16],
    ],
    [
      [0.22, 0.14, 0.2],
      [0.42, 0.28, 0.34],
      [0.48, 0.12, 0.44],
    ],
  ];
  wireCurves.forEach((pts) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.012, 6, false), wireMat);
    root.add(tube);
  });

  root.scale.setScalar(0.95);
  root.rotation.set(0.2, -0.45, 0.14);
  return { root, textures };
}

// ---------- Model 3: Realistic Cratered Asteroid ----------

function buildAsteroidPreview(seedInput = 42) {
  const root = new THREE.Group();
  const textures = [];
  const maps = createAsteroidMaps(seedInput);
  textures.push(maps.map, maps.bumpMap);

  const rand = mulberry32(seedInput * 17 + 7);
  const geo = new THREE.IcosahedronGeometry(0.76, 5);
  const posAttr = geo.attributes.position;
  const v = new THREE.Vector3();

  // Pre-generate deterministic impact crater centers & radii on unit sphere
  const craters = Array.from({ length: 14 }, () => {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    return {
      dir: new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta),
      ),
      radius: 0.22 + rand() * 0.28,
      depth: 0.055 + rand() * 0.075,
    };
  });

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i);
    const dir = v.clone().normalize();

    // Irregular tri-axial lumpiness
    let r =
      0.74 +
      Math.sin(dir.x * 3.1 + dir.y * 2.4) * 0.07 +
      Math.cos(dir.y * 2.7 - dir.z * 3.4) * 0.06 +
      Math.sin(dir.z * 5.2 + dir.x * 4.7) * 0.032 +
      Math.cos(dir.x * 9.3 - dir.z * 8.1) * 0.015;

    // Slight non-spherical elongation
    v.set(dir.x * r * 1.06, dir.y * r * 0.94, dir.z * r * 1.02);

    // Carve smooth concave craters with subtle raised rims
    for (const c of craters) {
      const d = dir.distanceTo(c.dir);
      if (d < c.radius * 1.25) {
        const u = d / c.radius;
        if (u < 1.0) {
          const bowl = (1 - u * u) * c.depth;
          v.addScaledVector(dir, -bowl);
        } else {
          const rim = Math.sin(((u - 1.0) / 0.25) * Math.PI) * c.depth * 0.22;
          v.addScaledVector(dir, rim);
        }
      }
    }

    posAttr.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: maps.map,
    bumpMap: maps.bumpMap,
    bumpScale: 0.06,
    roughness: 0.94,
    metalness: 0.04,
  });

  const mesh = new THREE.Mesh(geo, mat);
  root.add(mesh);

  return { root, textures };
}

export function buildProceduralPreviewModel(type, seedKey) {
  let seed = 42;
  if (seedKey != null) {
    const str = String(seedKey);
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = (h * 31 + str.charCodeAt(i)) | 0;
    }
    seed = Math.abs(h) + 17;
  }

  if (type === 'satellite') return buildSatellitePreview();
  if (type === 'debris') return buildDebrisPreview();
  return buildAsteroidPreview(seed);
}

export function disposePreviewModel(modelEntry) {
  if (!modelEntry) return;
  const geometries = new Set();
  const materials = new Set();

  modelEntry.root.traverse((child) => {
    if (child.isMesh) {
      if (child.geometry) geometries.add(child.geometry);
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => materials.add(m));
      } else if (child.material) {
        materials.add(child.material);
      }
    }
  });

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  modelEntry.textures?.forEach((t) => t.dispose());
}
