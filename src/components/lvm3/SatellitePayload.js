import * as THREE from 'three';

/**
 * Detailed 3D satellite payload tucked inside the LVM3 5 m hammerhead fairing,
 * with articulated solar panels that smoothly unfold upon orbital deployment.
 */
export function buildSatellitePayload() {
  const group = new THREE.Group();
  group.name = 'SatellitePayload';

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd9a638,
    roughness: 0.32,
    metalness: 0.88,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x164488,
    emissive: 0x092044,
    emissiveIntensity: 0.4,
    roughness: 0.26,
    metalness: 0.65,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xecf1f7,
    roughness: 0.36,
    metalness: 0.15,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x7b8594,
    roughness: 0.42,
    metalness: 0.8,
  });

  // Main hexagonal/rectangular gold MLI bus
  const busGeo = new THREE.BoxGeometry(0.056, 0.088, 0.056);
  const bus = new THREE.Mesh(busGeo, goldMat);
  bus.position.y = 0.05;
  group.add(bus);

  // Communications dish antenna on +X face
  const dishGeo = new THREE.CylinderGeometry(0.026, 0.008, 0.012, 18);
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.rotation.z = Math.PI / 2;
  dish.position.set(0.036, 0.058, 0);
  group.add(dish);

  // Earth observation lens barrel on top (+Y)
  const lensGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.022, 16);
  const lens = new THREE.Mesh(lensGeo, frameMat);
  lens.position.set(0, 0.102, 0.008);
  group.add(lens);

  // Articulated solar wings (left & right hinges folded flush against bus until deploy)
  const wingGeo = new THREE.BoxGeometry(0.004, 0.084, 0.044);
  const strutGeo = new THREE.BoxGeometry(0.024, 0.006, 0.008);

  const leftWingPivot = new THREE.Group();
  leftWingPivot.position.set(-0.031, 0.05, 0);
  const leftWing1 = new THREE.Mesh(wingGeo, solarMat);
  leftWing1.position.y = 0.0;
  leftWingPivot.add(leftWing1);
  const leftStrut = new THREE.Mesh(strutGeo, frameMat);
  leftStrut.position.set(-0.01, 0, 0);
  leftWingPivot.add(leftStrut);
  const leftOuter = new THREE.Mesh(wingGeo, solarMat);
  leftOuter.position.set(-0.006, 0, 0);
  leftWingPivot.add(leftOuter);
  group.add(leftWingPivot);

  const rightWingPivot = new THREE.Group();
  rightWingPivot.position.set(0.031, 0.05, 0);
  const rightWing1 = new THREE.Mesh(wingGeo, solarMat);
  rightWingPivot.add(rightWing1);
  const rightStrut = new THREE.Mesh(strutGeo, frameMat);
  rightStrut.position.set(0.01, 0, 0);
  rightWingPivot.add(rightStrut);
  const rightOuter = new THREE.Mesh(wingGeo, solarMat);
  rightOuter.position.set(0.006, 0, 0);
  rightWingPivot.add(rightOuter);
  group.add(rightWingPivot);

  // Update folding/deployment smoothly (0 = folded inside fairing, 1 = deployed wide!)
  const setSolarDeployProgress = (progress) => {
    const p = THREE.MathUtils.clamp(progress, 0, 1);
    const ease = 1 - Math.pow(1 - p, 3);
    leftWingPivot.rotation.z = ease * (Math.PI / 2);
    rightWingPivot.rotation.z = -ease * (Math.PI / 2);
    leftWing1.position.y = ease * 0.048;
    leftOuter.position.set(0, ease * 0.136, 0);
    rightWing1.position.y = ease * 0.048;
    rightOuter.position.set(0, ease * 0.136, 0);
  };
  setSolarDeployProgress(0);

  return {
    group,
    setSolarDeployProgress,
    dispose() {
      busGeo.dispose();
      dishGeo.dispose();
      lensGeo.dispose();
      wingGeo.dispose();
      strutGeo.dispose();
      goldMat.dispose();
      solarMat.dispose();
      dishMat.dispose();
      frameMat.dispose();
    },
  };
}
