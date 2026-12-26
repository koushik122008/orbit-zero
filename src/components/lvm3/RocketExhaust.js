import * as THREE from 'three';

/**
 * Custom GLSL flickering exhaust plumes & reusable GPU smoke particle pool.
 * Supports independent plumes for S200 left, S200 right, L110 core, and C25 cryogenic stage,
 * with altitude-dependent expansion & thinning.
 */

function createPlumeMaterial({ coreColor, outerColor, seed = 1.0 }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uSeed: { value: seed },
      uCoreColor: { value: new THREE.Color(coreColor) },
      uOuterColor: { value: new THREE.Color(outerColor) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 p = position;
        float tip = 1.0 - uv.y;
        float flicker = sin(uTime * 36.0 + uSeed * 11.3 + uv.y * 16.0) * 0.075 * tip;
        p.x *= 1.0 + flicker;
        p.z *= 1.0 - flicker * 0.8;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSeed;
      uniform vec3 uCoreColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;

      void main() {
        if (uIntensity <= 0.01) discard;
        float axial = vUv.y; // 1 = nozzle exit, 0 = far plume tail
        float wave = 0.85 + 0.15 * sin(uTime * 42.0 - axial * 28.0 + uSeed * 7.0);
        // Subtle shock-diamond bands near nozzle exit
        float diamonds = 0.82 + 0.18 * pow(max(0.0, sin(axial * 24.0)), 4.0);
        vec3 col = mix(uOuterColor, uCoreColor, smoothstep(0.18, 0.92, axial));
        float alpha = smoothstep(0.0, 0.65, axial) * wave * diamonds * uIntensity;
        gl_FragColor = vec4(col * (1.1 + 0.45 * axial), clamp(alpha, 0.0, 0.95));
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function createPlumeMesh({ radiusTop, radiusBottom, length, coreColor, outerColor, seed }) {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, length, 16, 8, true);
  // Shift geometry so nozzle exit is at y=0 and plume points DOWN (-Y)
  geo.translate(0, -length / 2, 0);
  const mat = createPlumeMaterial({ coreColor, outerColor, seed });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  mesh.renderOrder = 6;
  return {
    mesh,
    setState(intensity, timeSec, altitudeKm = 0) {
      const i = THREE.MathUtils.clamp(intensity, 0, 1);
      mesh.visible = i > 0.01;
      if (!mesh.visible) return;
      mat.uniforms.uIntensity.value = i;
      mat.uniforms.uTime.value = timeSec;
      // Vacuum plume expansion as altitude rises above 20 km
      const expand = 1 + Math.min(1.4, Math.max(0, altitudeKm / 85));
      mesh.scale.set(expand, 0.8 + i * 0.45, expand);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * Reusable GPU smoke/exhaust cloud particle pool (no GC allocations per frame).
 */
export function createSmokeParticlePool(dpr = 1, maxParticles = 200) {
  const positions = new Float32Array(maxParticles * 3);
  const sizes = new Float32Array(maxParticles);
  const alphas = new Float32Array(maxParticles);
  const velocities = new Float32Array(maxParticles * 3);
  const ages = new Float32Array(maxParticles);
  const lifetimes = new Float32Array(maxParticles);
  let cursor = 0;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uDpr: { value: dpr },
      uColor: { value: new THREE.Color(0xdce6f2) },
    },
    vertexShader: /* glsl */ `
      uniform float uDpr;
      attribute float aSize;
      attribute float aAlpha;
      varying float vAlpha;

      void main() {
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uDpr * (220.0 / max(0.04, -mv.z)), 4.0, 110.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float puff = smoothstep(0.5, 0.08, d);
        gl_FragColor = vec4(uColor, puff * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;

  const spawn = (originVec, velVec, size = 0.04, life = 1.6) => {
    const i = cursor;
    cursor = (cursor + 1) % maxParticles;
    positions[i * 3] = originVec.x;
    positions[i * 3 + 1] = originVec.y;
    positions[i * 3 + 2] = originVec.z;
    velocities[i * 3] = velVec.x;
    velocities[i * 3 + 1] = velVec.y;
    velocities[i * 3 + 2] = velVec.z;
    sizes[i] = size;
    alphas[i] = 0.52;
    ages[i] = 0;
    lifetimes[i] = life;
  };

  const update = (dt) => {
    for (let i = 0; i < maxParticles; i++) {
      if (lifetimes[i] <= 0) {
        alphas[i] = 0;
        continue;
      }
      ages[i] += dt;
      if (ages[i] >= lifetimes[i]) {
        lifetimes[i] = 0;
        alphas[i] = 0;
        continue;
      }
      positions[i * 3] += velocities[i * 3] * dt;
      positions[i * 3 + 1] += velocities[i * 3 + 1] * dt;
      positions[i * 3 + 2] += velocities[i * 3 + 2] * dt;
      sizes[i] += dt * 0.14;
      const frac = 1 - ages[i] / lifetimes[i];
      alphas[i] = frac * 0.42;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
  };

  const clear = () => {
    lifetimes.fill(0);
    alphas.fill(0);
    geo.attributes.aAlpha.needsUpdate = true;
  };

  return {
    points,
    spawn,
    update,
    clear,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
