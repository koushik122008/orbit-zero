import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Magnified local 3D encounter view centered at the TCA midpoint in ECI (km).
 * Shows real kilometer-scale separation & relative trajectory curves with exaggerated
 * marker spheres clearly disclosed in the UI.
 */
export function createEncounterLocalScene(container, { scaleRangeKm = 40 } = {}) {
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 500);
  camera.position.set(1.6, 1.3, 2.2);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.6;
  controls.maxDistance = 8.0;

  // Lighting
  scene.add(new THREE.AmbientLight(0x8bb6e8, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(4, 5, 4);
  scene.add(key);

  // Reference grid in normalized local frame (2.0 world units = 2 * scaleRangeKm)
  const grid = new THREE.GridHelper(2.4, 8, 0x3b6594, 0x1a2d47);
  grid.position.y = -0.35;
  scene.add(grid);

  const norm = 1.0 / Math.max(1, scaleRangeKm);
  let originKm = { x: 0, y: 0, z: 0 };

  const toLocal = (p) =>
    new THREE.Vector3(
      (p.x - originKm.x) * norm,
      (p.z - originKm.z) * norm,
      -(p.y - originKm.y) * norm,
    );

  // Trajectory lines
  const primLineGeo = new THREE.BufferGeometry();
  const primLineMat = new THREE.LineBasicMaterial({ color: 0x5cd4ff, transparent: true, opacity: 0.85 });
  const primLine = new THREE.Line(primLineGeo, primLineMat);
  scene.add(primLine);

  const secLineGeo = new THREE.BufferGeometry();
  const secLineMat = new THREE.LineBasicMaterial({ color: 0xf26b5e, transparent: true, opacity: 0.85 });
  const secLine = new THREE.Line(secLineGeo, secLineMat);
  scene.add(secLine);

  // Dynamic separation line between objects at the current displayed time
  const sepGeo = new THREE.BufferGeometry();
  const sepArr = new Float32Array(6);
  sepGeo.setAttribute('position', new THREE.BufferAttribute(sepArr, 3));
  const sepMat = new THREE.LineBasicMaterial({ color: 0xffe26a });
  const sepLine = new THREE.Line(sepGeo, sepMat);
  scene.add(sepLine);

  // Exaggerated object markers (labeled in UI)
  const markerGeo = new THREE.SphereGeometry(0.055, 20, 14);
  const primMat = new THREE.MeshStandardMaterial({
    color: 0x62d9ff,
    emissive: 0x1a8cff,
    emissiveIntensity: 0.8,
    roughness: 0.3,
  });
  const secMat = new THREE.MeshStandardMaterial({
    color: 0xf26b5e,
    emissive: 0xc2382b,
    emissiveIntensity: 0.85,
    roughness: 0.35,
  });
  const primMarker = new THREE.Mesh(markerGeo, primMat);
  const secMarker = new THREE.Mesh(markerGeo, secMat);
  scene.add(primMarker, secMarker);

  // TCA closest-approach marker ring
  const tcaRingGeo = new THREE.RingGeometry(0.07, 0.088, 32);
  const tcaRingMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.55,
  });
  const tcaRing = new THREE.Mesh(tcaRingGeo, tcaRingMat);
  tcaRing.rotation.x = Math.PI / 2;
  scene.add(tcaRing);

  let disposed = false;

  const setEncounterPaths = ({ series, centerMidpointKm, severityColor, rangeKm }) => {
    const activeRange = Math.max(2, rangeKm || scaleRangeKm);
    const scale = 1.0 / activeRange;
    originKm = centerMidpointKm ?? { x: 0, y: 0, z: 0 };

    const mapPt = (p) => [
      (p.x - originKm.x) * scale,
      (p.z - originKm.z) * scale,
      -(p.y - originKm.y) * scale,
    ];

    const pVerts = [];
    const sVerts = [];
    for (const s of series) {
      if (s.primaryPosKm) pVerts.push(...mapPt(s.primaryPosKm));
      if (s.secondaryPosKm) sVerts.push(...mapPt(s.secondaryPosKm));
    }

    primLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pVerts, 3));
    secLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(sVerts, 3));
    if (severityColor) {
      secLineMat.color.set(severityColor);
      secMat.color.set(severityColor);
    }
  };

  const setObjectsAtTime = ({ primaryPosKm, secondaryPosKm, rangeKm }) => {
    const activeRange = Math.max(2, rangeKm || scaleRangeKm);
    const scale = 1.0 / activeRange;
    const mapVec = (p) =>
      new THREE.Vector3(
        (p.x - originKm.x) * scale,
        (p.z - originKm.z) * scale,
        -(p.y - originKm.y) * scale,
      );

    if (primaryPosKm && secondaryPosKm) {
      const pv = mapVec(primaryPosKm);
      const sv = mapVec(secondaryPosKm);
      primMarker.visible = true;
      secMarker.visible = true;
      sepLine.visible = true;
      primMarker.position.copy(pv);
      secMarker.position.copy(sv);
      sepArr[0] = pv.x;
      sepArr[1] = pv.y;
      sepArr[2] = pv.z;
      sepArr[3] = sv.x;
      sepArr[4] = sv.y;
      sepArr[5] = sv.z;
      sepGeo.attributes.position.needsUpdate = true;
    } else {
      primMarker.visible = false;
      secMarker.visible = false;
      sepLine.visible = false;
    }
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

  const renderFrame = () => {
    if (disposed) return;
    controls.update();
    renderer.render(scene, camera);
  };
  renderer.setAnimationLoop(renderFrame);

  return {
    setEncounterPaths,
    setObjectsAtTime,
    resetView() {
      camera.position.set(1.6, 1.3, 2.2);
      controls.target.set(0, 0, 0);
    },
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      controls.dispose();
      primLineGeo.dispose();
      primLineMat.dispose();
      secLineGeo.dispose();
      secLineMat.dispose();
      sepGeo.dispose();
      sepMat.dispose();
      markerGeo.dispose();
      primMat.dispose();
      secMat.dispose();
      tcaRingGeo.dispose();
      tcaRingMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
