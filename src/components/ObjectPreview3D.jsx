import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Satellite, Orbit, Sparkles } from 'lucide-react';
import {
  buildProceduralPreviewModel,
  disposePreviewModel,
} from './previewModels.js';

// Singleton reusable WebGLRenderer + shared manifest cache
let sharedRenderer = null;
let sharedManifestPromise = null;

function getSharedRenderer() {
  if (sharedRenderer) return sharedRenderer;
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'default',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;
  sharedRenderer = renderer;
  return renderer;
}

function loadModelsManifest() {
  if (sharedManifestPromise) return sharedManifestPromise;
  sharedManifestPromise = fetch('/models/manifest.json', { cache: 'no-cache' })
    .then((res) => (res.ok ? res.json() : {}))
    .catch(() => ({}));
  return sharedManifestPromise;
}

function FallbackIcon({ type }) {
  if (type === 'satellite') return <Satellite size={36} strokeWidth={1.4} />;
  if (type === 'debris') return <Orbit size={36} strokeWidth={1.4} />;
  return <Sparkles size={36} strokeWidth={1.4} />;
}

/**
 * Reusable 3D object preview widget placed at the TOP of object detail cards.
 * - Uses ONE shared WebGLRenderer across the entire app
 * - Stops rendering immediately and frees geometries/materials/textures on close
 * - 400 ms ease-out scale + fade entrance, then gentle auto-rotation
 * - Drag to rotate & scroll to zoom isolated strictly inside this preview
 */
export default function ObjectPreview3D({ type = 'satellite', seedKey }) {
  const hostRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let cancelled = false;
    let disposed = false;
    let activeModel = null;
    let isDragging = false;
    let entranceStart = performance.now();

    let renderer;
    try {
      renderer = getSharedRenderer();
      setFailed(false);
    } catch {
      setFailed(true);
      return;
    }

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    renderer.setSize(width, height, false);
    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.opacity = '0';
    canvas.style.transition = 'opacity 400ms ease-out';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);
    camera.position.set(0, 0.55, 3.25);

    // Soft studio key + front fill + cool rim lighting for PBR metals, debris & rock
    scene.add(new THREE.HemisphereLight(0xdcebff, 0x2a3b57, 1.45));
    const keyLight = new THREE.DirectionalLight(0xfff6eb, 2.55);
    keyLight.position.set(4.5, 5.2, 4.5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcbe0ff, 1.35);
    fillLight.position.set(-2.5, -1.5, 5.0);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x6ac8ff, 1.65);
    rimLight.position.set(-4.2, 2.2, -3.5);
    scene.add(rimLight);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 1.65;
    controls.maxDistance = 5.4;
    controls.target.set(0, 0, 0);

    const onStart = () => {
      isDragging = true;
    };
    const onEnd = () => {
      isDragging = false;
    };
    controls.addEventListener('start', onStart);
    controls.addEventListener('end', onEnd);

    // Isolate pointer & wheel events so dragging/zooming here NEVER moves the globe
    const stopPropagation = (e) => {
      e.stopPropagation();
    };
    canvas.addEventListener('pointerdown', stopPropagation);
    canvas.addEventListener('pointermove', stopPropagation);
    canvas.addEventListener('wheel', stopPropagation, { passive: true });

    const modelPivot = new THREE.Group();
    modelPivot.scale.setScalar(0.68);
    scene.add(modelPivot);

    const attachModel = (modelEntry) => {
      if (disposed || cancelled) {
        disposePreviewModel(modelEntry);
        return;
      }
      if (activeModel) {
        modelPivot.remove(activeModel.root);
        disposePreviewModel(activeModel);
      }
      activeModel = modelEntry;
      modelPivot.add(modelEntry.root);
      entranceStart = performance.now();
      requestAnimationFrame(() => {
        if (!disposed) canvas.style.opacity = '1';
      });
    };

    // Check optional /public/models/manifest.json for drop-in .glb overrides (zero 404s)
    loadModelsManifest().then((manifest) => {
      if (cancelled || disposed) return;
      const glbUrl = manifest?.[type];
      if (glbUrl && typeof glbUrl === 'string') {
        new GLTFLoader().load(
          glbUrl,
          (gltf) => {
            if (cancelled || disposed) return;
            const box = new THREE.Box3().setFromObject(gltf.scene);
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z) || 1;
            const center = box.getCenter(new THREE.Vector3());
            gltf.scene.position.sub(center);
            gltf.scene.scale.setScalar(1.65 / maxDim);
            attachModel({ root: gltf.scene, textures: [] });
          },
          undefined,
          () => {
            attachModel(buildProceduralPreviewModel(type, seedKey));
          },
        );
      } else {
        attachModel(buildProceduralPreviewModel(type, seedKey));
      }
    });

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || disposed) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 1);
      const h = Math.max(Math.floor(entry.contentRect.height), 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    let lastTime = performance.now();
    const renderLoop = (now) => {
      if (disposed) return;
      const delta = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // 400 ms ease-out scale-up entrance
      const t = Math.min(1, (now - entranceStart) / 400);
      const easeOut = 1 - Math.pow(1 - t, 3);
      modelPivot.scale.setScalar(0.68 + 0.32 * easeOut);

      // Gentle slow rotation when not dragging
      if (!isDragging && activeModel) {
        modelPivot.rotation.y += delta * 0.42;
      }

      controls.update();
      renderer.render(scene, camera);
    };

    renderer.setAnimationLoop(renderLoop);

    return () => {
      cancelled = true;
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onStart);
      controls.removeEventListener('end', onEnd);
      canvas.removeEventListener('pointerdown', stopPropagation);
      canvas.removeEventListener('pointermove', stopPropagation);
      canvas.removeEventListener('wheel', stopPropagation);
      controls.dispose();

      if (activeModel) {
        modelPivot.remove(activeModel.root);
        disposePreviewModel(activeModel);
        activeModel = null;
      }
      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
    };
  }, [type, seedKey]);

  return (
    <div className="object-preview-wrap">
      <div
        ref={hostRef}
        className="object-preview-box"
        aria-label={`Interactive 3D illustrative ${type} preview`}
      >
        {failed && (
          <div className="object-preview-fallback">
            <FallbackIcon type={type} />
            <span>3D preview unavailable</span>
          </div>
        )}
      </div>
      <p className="preview-caption">Illustrative model - not the actual object</p>
    </div>
  );
}
