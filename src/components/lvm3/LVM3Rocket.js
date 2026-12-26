import * as THREE from 'three';
import { createRocketMaterialSet } from './RocketMaterials.js';
import { buildSatellitePayload } from './SatellitePayload.js';
import { createPlumeMesh } from './RocketExhaust.js';

/**
 * Hierarchical, multi-stage 3D ISRO LVM3 / GSLV Mark III assembly matching the
 * technical multi-view turnaround reference (total height ≈ 1.0 unit, local +Y nose-up).
 *
 * Independent separable groups:
 *   - boosterLeft  (S200, "ISRO")
 *   - boosterRight (S200, "INDIA")
 *   - coreStage    (L110, twin Vikas nozzles)
 *   - upperStage   (C25 dark charcoal + chevron truss interstage + CE-20 nozzle + adapter)
 *   - fairingLeft  (5 m hammerhead ogive half-shell)
 *   - fairingRight (5 m hammerhead ogive half-shell)
 *   - payload      (Satellite with unfolding solar panels)
 */

function createOgiveFairingHalfGeometry(phiStart) {
  // Lathe profile for bulbous 5 m hammerhead fairing half (matches reference turnaround)
  const pts = [
    new THREE.Vector2(0.064, 0.0),    // lower collar seated on C25
    new THREE.Vector2(0.072, 0.025),  // boat-tail flare out
    new THREE.Vector2(0.074, 0.048),  // max hammerhead diameter start
    new THREE.Vector2(0.074, 0.145),  // cylindrical payload section
    new THREE.Vector2(0.069, 0.188),  // ogive shoulder
    new THREE.Vector2(0.056, 0.228),
    new THREE.Vector2(0.038, 0.262),
    new THREE.Vector2(0.019, 0.285),
    new THREE.Vector2(0.002, 0.296),  // nose cap
  ];
  return new THREE.LatheGeometry(pts, 28, phiStart, Math.PI);
}

function createBoosterNoseGeometry() {
  const pts = [
    new THREE.Vector2(0.048, 0.0),
    new THREE.Vector2(0.047, 0.025),
    new THREE.Vector2(0.042, 0.058),
    new THREE.Vector2(0.031, 0.09),
    new THREE.Vector2(0.016, 0.114),
    new THREE.Vector2(0.002, 0.126),
  ];
  return new THREE.LatheGeometry(pts, 24);
}

function createBoosterNozzleGeometry() {
  const pts = [
    new THREE.Vector2(0.028, 0.0),    // throat mount
    new THREE.Vector2(0.032, -0.016),
    new THREE.Vector2(0.040, -0.036),
    new THREE.Vector2(0.045, -0.056),
    new THREE.Vector2(0.047, -0.066), // ribbed exit lip
  ];
  return new THREE.LatheGeometry(pts, 24);
}

function createVikasNozzleGeometry() {
  const pts = [
    new THREE.Vector2(0.013, 0.0),
    new THREE.Vector2(0.015, -0.012),
    new THREE.Vector2(0.021, -0.034),
    new THREE.Vector2(0.024, -0.046),
  ];
  return new THREE.LatheGeometry(pts, 20);
}

function createCryoNozzleGeometry() {
  const pts = [
    new THREE.Vector2(0.016, 0.0),
    new THREE.Vector2(0.021, -0.014),
    new THREE.Vector2(0.032, -0.042),
    new THREE.Vector2(0.036, -0.058),
  ];
  return new THREE.LatheGeometry(pts, 24);
}

function createCoreBoatTailGeometry() {
  const pts = [
    new THREE.Vector2(0.058, 0.04),
    new THREE.Vector2(0.055, 0.022),
    new THREE.Vector2(0.046, 0.0),
    new THREE.Vector2(0.036, -0.018),
  ];
  return new THREE.LatheGeometry(pts, 28);
}

function buildS200Booster({ label, bodyMat, materials, isLeft, geometries, plumesList }) {
  const group = new THREE.Group();
  group.name = label;

  // Main segmented solid motor cylinder
  const body = new THREE.Mesh(geometries.boosterBody, bodyMat);
  body.position.y = 0.255;
  group.add(body);

  // Subtle horizontal structural motor rings
  [0.08, 0.19, 0.30, 0.41].forEach((ry) => {
    const ring = new THREE.Mesh(geometries.boosterRing, materials.titanium);
    ring.position.y = ry;
    group.add(ring);
  });

  // Ogive nosecone
  const nose = new THREE.Mesh(geometries.boosterNose, materials.whitePaint);
  nose.position.y = 0.445;
  group.add(nose);

  // Flared white aft skirt
  const skirt = new THREE.Mesh(geometries.boosterSkirt, materials.whitePaint);
  skirt.position.y = 0.036;
  group.add(skirt);

  // Outer SITVC control / instrumentation pod (matching side & bottom turnaround views)
  const sideSign = isLeft ? -1 : 1;
  const pod = new THREE.Mesh(geometries.boosterPod, materials.whitePaint);
  pod.position.set(sideSign * 0.053, 0.105, 0);
  group.add(pod);
  const podCap = new THREE.Mesh(geometries.boosterPodCap, materials.whitePaint);
  podCap.position.set(sideSign * 0.053, 0.175, 0);
  group.add(podCap);

  // Dark bronze ribbed S200 nozzle (slightly canted outward per reference)
  const nozzleGroup = new THREE.Group();
  nozzleGroup.position.set(sideSign * 0.004, 0.014, 0);
  nozzleGroup.rotation.z = sideSign * 0.03;

  const nozzle = new THREE.Mesh(geometries.boosterNozzle, materials.s200Nozzle);
  nozzleGroup.add(nozzle);

  // External stiffening ribs around the nozzle bell
  [-0.022, -0.042, -0.058].forEach((ny, idx) => {
    const rib = new THREE.Mesh(
      geometries.nozzleRibs[idx],
      materials.darkMetal,
    );
    rib.position.y = ny;
    nozzleGroup.add(rib);
  });

  // Dark inner throat cap so bottom view looks hollow & deep
  const throat = new THREE.Mesh(geometries.boosterThroat, materials.darkMetal);
  throat.position.y = -0.016;
  nozzleGroup.add(throat);

  // Independent GLSL exhaust plume
  const plume = createPlumeMesh({
    radiusTop: 0.042,
    radiusBottom: 0.088,
    length: 0.56,
    coreColor: '#fff6d8',
    outerColor: '#ff7a22',
    seed: isLeft ? 1.7 : 4.3,
  });
  plume.mesh.position.y = -0.062;
  nozzleGroup.add(plume.mesh);
  plumesList.push(plume);

  group.add(nozzleGroup);

  // Forward & aft attachment struts pointing inward toward the L110 core
  const upperStrut = new THREE.Mesh(geometries.strutUpper, materials.strut);
  upperStrut.position.set(-sideSign * 0.056, 0.365, 0);
  group.add(upperStrut);

  const lowerStrut = new THREE.Mesh(geometries.strutLower, materials.strut);
  lowerStrut.position.set(-sideSign * 0.056, 0.095, 0);
  group.add(lowerStrut);

  // Diagonal stabilizer brace
  const diagStrut = new THREE.Mesh(geometries.strutDiag, materials.strut);
  diagStrut.position.set(-sideSign * 0.056, 0.145, 0);
  diagStrut.rotation.z = sideSign * 0.65;
  group.add(diagStrut);

  return { group, plume };
}

export function createLVM3Rocket() {
  const matSet = createRocketMaterialSet();
  const { materials } = matSet;

  const root = new THREE.Group();
  root.name = 'LVM3Rocket';

  const disposableGeos = [];
  const track = (g) => {
    disposableGeos.push(g);
    return g;
  };

  // Shared procedural geometries (reused cleanly across symmetric boosters/rings/struts)
  const geometries = {
    boosterBody: track(new THREE.CylinderGeometry(0.048, 0.048, 0.38, 24, 1)),
    boosterRing: track(new THREE.CylinderGeometry(0.0495, 0.0495, 0.011, 24)),
    boosterNose: track(createBoosterNoseGeometry()),
    boosterSkirt: track(new THREE.CylinderGeometry(0.049, 0.058, 0.068, 24)),
    boosterPod: track(new THREE.CylinderGeometry(0.011, 0.012, 0.135, 12)),
    boosterPodCap: track(new THREE.ConeGeometry(0.011, 0.026, 12)),
    boosterNozzle: track(createBoosterNozzleGeometry()),
    boosterThroat: track(new THREE.CircleGeometry(0.027, 20)),
    nozzleRibs: [
      track(new THREE.TorusGeometry(0.035, 0.0028, 6, 20)),
      track(new THREE.TorusGeometry(0.042, 0.0028, 6, 20)),
      track(new THREE.TorusGeometry(0.046, 0.003, 6, 20)),
    ],
    strutUpper: track(new THREE.BoxGeometry(0.032, 0.014, 0.016)),
    strutLower: track(new THREE.BoxGeometry(0.032, 0.016, 0.02)),
    strutDiag: track(new THREE.BoxGeometry(0.038, 0.009, 0.01)),
    coreBody: track(new THREE.CylinderGeometry(0.058, 0.058, 0.42, 28)),
    coreRing: track(new THREE.CylinderGeometry(0.0605, 0.0605, 0.012, 28)),
    coreRaceway: track(new THREE.BoxGeometry(0.012, 0.34, 0.012)),
    coreBoatTail: track(createCoreBoatTailGeometry()),
    vikasNozzle: track(createVikasNozzleGeometry()),
    c25Body: track(new THREE.CylinderGeometry(0.060, 0.060, 0.21, 28)),
    c25Ring: track(new THREE.CylinderGeometry(0.0625, 0.0625, 0.011, 28)),
    c25Interstage: track(new THREE.CylinderGeometry(0.060, 0.058, 0.05, 28)),
    cryoNozzle: track(createCryoNozzleGeometry()),
    adapter: track(new THREE.CylinderGeometry(0.036, 0.054, 0.028, 24)),
    fairingLeft: track(createOgiveFairingHalfGeometry(-Math.PI / 2)),
    fairingRight: track(createOgiveFairingHalfGeometry(Math.PI / 2)),
    fairingLinerL: track(createOgiveFairingHalfGeometry(-Math.PI / 2)),
    fairingLinerR: track(createOgiveFairingHalfGeometry(Math.PI / 2)),
  };

  // Orient rib tori horizontally around nozzle
  geometries.nozzleRibs.forEach((g) => g.rotateX(Math.PI / 2));
  geometries.boosterThroat.rotateX(Math.PI / 2);

  const plumesList = [];

  // ------------------------------------------------------------------
  // 1. L110 Liquid Core Stage
  // ------------------------------------------------------------------
  const coreStage = new THREE.Group();
  coreStage.name = 'L110CoreStage';

  const coreBody = new THREE.Mesh(geometries.coreBody, materials.l110);
  coreBody.position.y = 0.285;
  coreBody.rotation.y = Math.PI / 2;
  coreStage.add(coreBody);

  // Structural collars matching turnaround
  [0.10, 0.25, 0.42, 0.495].forEach((ry) => {
    const ring = new THREE.Mesh(geometries.coreRing, materials.titanium);
    ring.position.y = ry;
    coreStage.add(ring);
  });

  // External cable raceways on front/rear sides
  [1, -1].forEach((zSign) => {
    const raceway = new THREE.Mesh(geometries.coreRaceway, materials.whitePaint);
    raceway.position.set(0.012, 0.26, zSign * 0.057);
    coreStage.add(raceway);
  });

  // Tapered white boat-tail cone
  const boatTail = new THREE.Mesh(geometries.coreBoatTail, materials.whitePaint);
  boatTail.position.y = 0.05;
  coreStage.add(boatTail);

  // Twin Vikas metallic engine bells (aligned front-to-back per bottom view!)
  const vikasPlumes = [];
  [-0.018, 0.018].forEach((zOff, idx) => {
    const bell = new THREE.Mesh(geometries.vikasNozzle, materials.titanium);
    bell.position.set(0, 0.036, zOff);
    coreStage.add(bell);

    const p = createPlumeMesh({
      radiusTop: 0.022,
      radiusBottom: 0.056,
      length: 0.48,
      coreColor: '#fff1d0',
      outerColor: '#ff9642',
      seed: 9.1 + idx * 2.1,
    });
    p.mesh.position.set(0, -0.008, zOff);
    coreStage.add(p.mesh);
    vikasPlumes.push(p);
    plumesList.push(p);
  });

  root.add(coreStage);

  // ------------------------------------------------------------------
  // 2. S200 Solid Boosters (Left = "ISRO", Right = "INDIA")
  // ------------------------------------------------------------------
  const leftObj = buildS200Booster({
    label: 'S200BoosterLeft',
    bodyMat: materials.boosterLeft,
    materials,
    isLeft: true,
    geometries,
    plumesList,
  });
  leftObj.group.position.set(-0.118, 0.04, 0);
  // Rotate body cylinder texture so vertical "ISRO" faces front (+Z) & rear (-Z)
  leftObj.group.children[0].rotation.y = Math.PI / 2;
  root.add(leftObj.group);

  const rightObj = buildS200Booster({
    label: 'S200BoosterRight',
    bodyMat: materials.boosterRight,
    materials,
    isLeft: false,
    geometries,
    plumesList,
  });
  rightObj.group.position.set(0.118, 0.04, 0);
  rightObj.group.children[0].rotation.y = Math.PI / 2;
  root.add(rightObj.group);

  // ------------------------------------------------------------------
  // 3. C25 Cryogenic Upper Stage (dark charcoal + chevron interstage)
  // ------------------------------------------------------------------
  const upperStage = new THREE.Group();
  upperStage.name = 'C25UpperStage';

  const c25Body = new THREE.Mesh(geometries.c25Body, materials.c25);
  c25Body.position.y = 0.605;
  upperStage.add(c25Body);

  // Metallic ring seams
  [0.505, 0.56, 0.705].forEach((ry) => {
    const r = new THREE.Mesh(geometries.c25Ring, materials.titanium);
    r.position.y = ry;
    upperStage.add(r);
  });

  // White/grey lower interstage rim collar
  const interstage = new THREE.Mesh(geometries.c25Interstage, materials.whitePaint);
  interstage.position.y = 0.495;
  // Slightly inset so chevron texture on c25Body shows boldly above it
  interstage.visible = false;
  upperStage.add(interstage);

  // Payload adapter cone at top of C25
  const adapter = new THREE.Mesh(geometries.adapter, materials.darkMetal);
  adapter.position.y = 0.724;
  upperStage.add(adapter);

  // CE-20 cryogenic engine bell (revealed cleanly after L110 core separation!)
  const cryoBell = new THREE.Mesh(geometries.cryoNozzle, materials.darkMetal);
  cryoBell.position.y = 0.502;
  upperStage.add(cryoBell);

  const c25Plume = createPlumeMesh({
    radiusTop: 0.032,
    radiusBottom: 0.082,
    length: 0.52,
    coreColor: '#eef8ff',
    outerColor: '#4da8ff',
    seed: 13.7,
  });
  c25Plume.mesh.position.y = 0.445;
  upperStage.add(c25Plume.mesh);
  plumesList.push(c25Plume);

  root.add(upperStage);

  // ------------------------------------------------------------------
  // 4. Satellite Payload (tucked inside the 5 m fairing until separation)
  // ------------------------------------------------------------------
  const satellite = buildSatellitePayload();
  const payload = satellite.group;
  payload.position.set(0, 0.736, 0);
  root.add(payload);

  // ------------------------------------------------------------------
  // 5. Payload Fairing Halves (5 m hammerhead ogive with Indian flag)
  // ------------------------------------------------------------------
  const fairingLeft = new THREE.Group();
  fairingLeft.name = 'FairingLeft';
  const fLOuter = new THREE.Mesh(geometries.fairingLeft, materials.fairing);
  fairingLeft.add(fLOuter);
  const fLInner = new THREE.Mesh(geometries.fairingLinerL, materials.fairingInner);
  fLInner.scale.set(0.955, 0.99, 0.955);
  fairingLeft.add(fLInner);
  // Wait: phiStart = -PI/2 centers fairingLeft on +Z (front) and +PI/2 centers fairingRight on -Z (rear)
  // so both Indian flags face straight outward cleanly toward front/rear cameras!
  fairingLeft.position.set(0, 0.708, 0);
  fairingLeft.rotation.y = 0;
  root.add(fairingLeft);

  const fairingRight = new THREE.Group();
  fairingRight.name = 'FairingRight';
  const fROuter = new THREE.Mesh(geometries.fairingRight, materials.fairing);
  fairingRight.add(fROuter);
  const fRInner = new THREE.Mesh(geometries.fairingLinerR, materials.fairingInner);
  fRInner.scale.set(0.955, 0.99, 0.955);
  fairingRight.add(fRInner);
  fairingRight.position.set(0, 0.708, 0);
  fairingRight.rotation.y = 0;
  root.add(fairingRight);

  // Save exact rest positions so StageSeparation.js can deterministically rewind/scrub
  const attachPos = {
    coreStage: coreStage.position.clone(),
    boosterLeft: leftObj.group.position.clone(),
    boosterRight: rightObj.group.position.clone(),
    upperStage: upperStage.position.clone(),
    fairingLeft: fairingLeft.position.clone(),
    fairingRight: fairingRight.position.clone(),
    payload: payload.position.clone(),
  };

  // Subtle engine glow light attached under vehicle base (lit dynamically on thrust)
  const engineGlowLight = new THREE.PointLight(0xff9b42, 0, 1.4, 1.8);
  engineGlowLight.position.set(0, -0.08, 0);
  root.add(engineGlowLight);

  const setExhaustStates = ({ s200 = 0, l110 = 0, c25 = 0, timeSec = 0, altitudeKm = 0 }) => {
    leftObj.plume.setState(s200, timeSec, altitudeKm);
    rightObj.plume.setState(s200, timeSec + 0.13, altitudeKm);
    vikasPlumes.forEach((p, idx) => p.setState(l110, timeSec + idx * 0.1, altitudeKm));
    c25Plume.setState(c25, timeSec, altitudeKm);

    const anyOrange = Math.max(s200, l110);
    if (anyOrange > 0.05) {
      engineGlowLight.color.setHex(0xff8e2c);
      engineGlowLight.intensity = anyOrange * 1.15;
      engineGlowLight.position.set(0, -0.1, 0);
    } else if (c25 > 0.05) {
      engineGlowLight.color.setHex(0x66b8ff);
      engineGlowLight.intensity = c25 * 0.9;
      engineGlowLight.position.set(0, 0.36, 0);
    } else {
      engineGlowLight.intensity = 0;
    }
  };

  return {
    root,
    coreStage,
    boosterLeft: leftObj.group,
    boosterRight: rightObj.group,
    upperStage,
    fairingLeft,
    fairingRight,
    payload,
    satellite,
    attachPos,
    materials,
    setExhaustStates,
    dispose() {
      plumesList.forEach((p) => p.dispose());
      satellite.dispose();
      disposableGeos.forEach((g) => g.dispose());
      matSet.dispose();
    },
  };
}

/**
 * Detailed launch platform & steel umbilical tower (seated flush on Earth at launch site).
 */
export function buildLaunchPlatform(materials) {
  const group = new THREE.Group();
  group.name = 'LaunchPlatform';

  const geos = [];
  const t = (g) => {
    geos.push(g);
    return g;
  };

  // Concrete launch deck slab
  const slab = new THREE.Mesh(
    t(new THREE.BoxGeometry(0.68, 0.055, 0.56)),
    materials.padConcrete,
  );
  slab.position.set(0, -0.028, 0);
  group.add(slab);

  // Dark flame trench cutout strip
  const trench = new THREE.Mesh(
    t(new THREE.BoxGeometry(0.38, 0.06, 0.19)),
    materials.darkMetal,
  );
  trench.position.set(0, -0.025, 0);
  group.add(trench);

  // Hold-down clamps around rocket base
  [-0.085, 0.085].forEach((x) => {
    [-0.065, 0.065].forEach((z) => {
      const clamp = new THREE.Mesh(
        t(new THREE.BoxGeometry(0.026, 0.065, 0.026)),
        materials.darkMetal,
      );
      clamp.position.set(x, 0.032, z);
      group.add(clamp);
    });
  });

  // Steel lattice umbilical tower (beside the rocket at -X side)
  const towerX = -0.26;
  const towerH = 0.88;
  [-0.045, 0.045].forEach((ox) => {
    [-0.045, 0.045].forEach((oz) => {
      const leg = new THREE.Mesh(
        t(new THREE.BoxGeometry(0.012, towerH, 0.012)),
        materials.towerSteel,
      );
      leg.position.set(towerX + ox, towerH / 2, oz);
      group.add(leg);
    });
  });

  // Cross-braced horizontal platforms on the umbilical tower
  for (let i = 1; i <= 5; i++) {
    const py = (i / 5.5) * towerH;
    const deck = new THREE.Mesh(
      t(new THREE.BoxGeometry(0.105, 0.012, 0.105)),
      materials.towerSteel,
    );
    deck.position.set(towerX, py, 0);
    group.add(deck);
  }

  // Swing umbilical service arms hinged cleanly at tower edge (+X face) so they retract before liftoff
  const armPivots = [];
  const towerEdgeX = towerX + 0.045;
  [0.34, 0.56, 0.72].forEach((ay) => {
    const pivot = new THREE.Group();
    pivot.position.set(towerEdgeX, ay, 0);
    const arm = new THREE.Mesh(
      t(new THREE.BoxGeometry(0.145, 0.014, 0.02)),
      materials.strut,
    );
    arm.position.set(0.0725, 0, 0);
    pivot.add(arm);
    group.add(pivot);
    armPivots.push(pivot);
  });

  // 4 slender perimeter lightning protection masts framing the launch pad
  [
    [-0.3, -0.22],
    [0.3, -0.22],
    [-0.3, 0.22],
    [0.3, 0.22],
  ].forEach(([mx, mz]) => {
    const mast = new THREE.Mesh(
      t(new THREE.CylinderGeometry(0.005, 0.01, 0.72, 6)),
      materials.towerSteel,
    );
    mast.position.set(mx, 0.36, mz);
    group.add(mast);
  });

  // Lightning rod mast atop umbilical tower supporting the red obstruction beacon
  const topMast = new THREE.Mesh(
    t(new THREE.CylinderGeometry(0.004, 0.007, 0.08, 6)),
    materials.towerSteel,
  );
  topMast.position.set(towerX, towerH + 0.04, 0);
  group.add(topMast);

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4d4f });
  const beacon = new THREE.Mesh(
    t(new THREE.SphereGeometry(0.013, 10, 10)),
    beaconMat,
  );
  beacon.position.set(towerX, towerH + 0.084, 0);
  group.add(beacon);

  // Subtle pad spotlight illuminating rocket on ground during countdown & liftoff
  const padLight = new THREE.PointLight(0xffe0b0, 0.4, 1.4, 1.8);
  padLight.position.set(0.32, 0.42, 0.36);
  group.add(padLight);

  // Retract service arms cleanly outward around liftoff (0 = connected, 1 = fully swung away)
  const setArmRetract = (progress) => {
    const p = THREE.MathUtils.clamp(progress, 0, 1);
    const angle = p * 1.15;
    armPivots.forEach((pv) => {
      pv.rotation.y = angle;
    });
  };
  setArmRetract(0);

  return {
    group,
    padLight,
    setArmRetract,
    dispose() {
      geos.forEach((g) => g.dispose());
      beaconMat.dispose();
    },
  };
}
