import * as THREE from 'three';

/**
 * Procedural PBR CanvasTextures & shared materials matching the LVM3 / GSLV Mark III
 * multi-view turnaround reference (flag, ISRO/INDIA lettering, C25 charcoal chevron
 * interstage, segmented panel lines, metallic nozzles). No pasted turnaround images.
 */

function configureTex(canvas, repeatX = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, 1);
  tex.anisotropy = 4;
  return tex;
}

function drawIndianFlag(ctx, x, y, w, h) {
  const band = h / 3;
  ctx.fillStyle = '#FF7722';
  ctx.fillRect(x, y, w, band);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y + band, w, band);
  ctx.fillStyle = '#138808';
  ctx.fillRect(x, y + band * 2, w, band);

  // Subtle navy Ashoka Chakra wheel with 24 spokes
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = band * 0.4;
  ctx.strokeStyle = '#0A2B7A';
  ctx.lineWidth = Math.max(1.2, r * 0.14);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = Math.max(0.7, r * 0.08);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(20,28,38,0.28)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
}

function drawEmblemSilhouette(ctx, cx, cy, size) {
  ctx.save();
  ctx.fillStyle = '#474f59';
  ctx.beginPath();
  ctx.ellipse(cx, cy - size * 0.18, size * 0.28, size * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(cx - size * 0.34, cy + size * 0.18, size * 0.68, size * 0.14);
  ctx.fillStyle = '#7b8591';
  ctx.beginPath();
  ctx.arc(cx, cy - size * 0.25, size * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPanelSeams(ctx, w, h, rows, cols, color = 'rgba(30,40,52,0.16)') {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  for (let r = 1; r < rows; r++) {
    const y = (r / rows) * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.lineWidth = 1.5;
  for (let c = 1; c < cols; c++) {
    const x = (c / cols) * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
}

export function createFairingTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Satin off-white body (avoids highlight blowout under directional sunlight)
  ctx.fillStyle = '#d6dde6';
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical shading & seams
  drawPanelSeams(ctx, w, h, 7, 4, 'rgba(30,42,56,0.22)');

  // Split seam accent ring near lower fairing collar
  ctx.fillStyle = '#ccd4de';
  ctx.fillRect(0, h - 42, w, 12);
  ctx.fillStyle = '#9aa5b2';
  ctx.fillRect(0, h - 18, w, 6);

  // Indian flag + emblem centered cleanly on the outer face of each fairing half
  drawIndianFlag(ctx, w * 0.31, h * 0.44, w * 0.38, h * 0.16);
  drawEmblemSilhouette(ctx, w * 0.5, h * 0.72, 46);

  return configureTex(canvas, 1);
}

export function createC25Texture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Dark charcoal-slate upper cryogenic stage
  ctx.fillStyle = '#383f47';
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed ring bands
  ctx.fillStyle = '#2d333b';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#5a636e';
  ctx.fillRect(0, 44, w, 12);
  ctx.fillStyle = '#48505a';
  ctx.fillRect(0, h * 0.56, w, 24);
  drawPanelSeams(ctx, w, h * 0.7, 6, 8, 'rgba(15,20,26,0.38)');

  // Iconic lower interstage white band with dark/white chevron truss bracing (V/W lines)
  const trussTop = h * 0.72;
  const trussH = h - trussTop;
  ctx.fillStyle = '#cfd6de';
  ctx.fillRect(0, trussTop, w, trussH);

  ctx.fillStyle = '#3c434d';
  const teeth = 12;
  const step = w / teeth;
  for (let i = 0; i < teeth; i++) {
    const x0 = i * step;
    ctx.beginPath();
    ctx.moveTo(x0 + 3, trussTop + 8);
    ctx.lineTo(x0 + step - 3, trussTop + 8);
    ctx.lineTo(x0 + step / 2, h - 18);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#e7edf3';
  ctx.fillRect(0, h - 18, w, 18);

  return configureTex(canvas, 1);
}

export function createL110CoreTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Satin off-white L110 liquid core stage
  ctx.fillStyle = '#d2dae4';
  ctx.fillRect(0, 0, w, h);

  // Structural metal bands matching turnaround sheet
  ctx.fillStyle = '#9aa6b4';
  ctx.fillRect(0, 0, w, 26);
  ctx.fillRect(0, h * 0.34, w, 16);
  ctx.fillRect(0, h * 0.78, w, 18);
  drawPanelSeams(ctx, w, h, 8, 6, 'rgba(32,44,58,0.24)');

  // Draw crisp ISRO badge on both front & rear sides (UV x = 0.25 and 0.75)
  [w * 0.25, w * 0.75].forEach((cx) => {
    const cy = h * 0.18;
    // Orange + blue dynamic orbital chevron mark inspired by ISRO logo
    ctx.fillStyle = '#e86a24';
    ctx.beginPath();
    ctx.moveTo(cx - 32, cy + 16);
    ctx.lineTo(cx + 12, cy - 26);
    ctx.lineTo(cx + 22, cy - 12);
    ctx.lineTo(cx - 12, cy + 20);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1b6dc4';
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy + 24);
    ctx.lineTo(cx + 28, cy - 10);
    ctx.lineTo(cx + 34, cy + 2);
    ctx.lineTo(cx + 6, cy + 28);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1e2733';
    ctx.font = 'bold 26px "IBM Plex Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ISRO', cx, cy + 48);
  });

  return configureTex(canvas, 1);
}

export function createBoosterTexture(verticalWord = 'ISRO') {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Segmented off-white S200 solid booster
  ctx.fillStyle = '#d5dce5';
  ctx.fillRect(0, 0, w, h);

  // Horizontal solid-motor segment joint rings
  ctx.fillStyle = '#a2aebc';
  [0.14, 0.36, 0.58, 0.80, 0.94].forEach((frac) => {
    ctx.fillRect(0, h * frac, w, 10);
  });
  drawPanelSeams(ctx, w, h, 8, 4, 'rgba(32,44,58,0.2)');

  // Vertical crisp dark lettering ("ISRO" on left booster, "INDIA" on right booster)
  const letters = verticalWord.split('');
  [w * 0.25, w * 0.75].forEach((cx) => {
    ctx.fillStyle = '#1f2833';
    ctx.font = '700 44px "Space Grotesk", "IBM Plex Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startY = h * 0.24;
    const stepY = h * 0.088;
    letters.forEach((ch, idx) => {
      ctx.fillText(ch, cx, startY + idx * stepY);
    });
  });

  return configureTex(canvas, 1);
}

export function createRocketMaterialSet() {
  const textures = {
    fairing: createFairingTexture(),
    c25: createC25Texture(),
    l110: createL110CoreTexture(),
    boosterLeft: createBoosterTexture('ISRO'),
    boosterRight: createBoosterTexture('INDIA'),
  };

  const materials = {
    fairing: new THREE.MeshStandardMaterial({
      map: textures.fairing,
      roughness: 0.42,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    c25: new THREE.MeshStandardMaterial({
      map: textures.c25,
      roughness: 0.52,
      metalness: 0.36,
    }),
    l110: new THREE.MeshStandardMaterial({
      map: textures.l110,
      roughness: 0.44,
      metalness: 0.14,
    }),
    boosterLeft: new THREE.MeshStandardMaterial({
      map: textures.boosterLeft,
      roughness: 0.46,
      metalness: 0.1,
    }),
    boosterRight: new THREE.MeshStandardMaterial({
      map: textures.boosterRight,
      roughness: 0.46,
      metalness: 0.1,
    }),
    whitePaint: new THREE.MeshStandardMaterial({
      color: 0xcfd7e1,
      roughness: 0.56,
      metalness: 0.08,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      roughness: 0.46,
      metalness: 0.72,
    }),
    titanium: new THREE.MeshStandardMaterial({
      color: 0x8b95a3,
      roughness: 0.36,
      metalness: 0.84,
    }),
    s200Nozzle: new THREE.MeshStandardMaterial({
      color: 0x5d4132,
      roughness: 0.48,
      metalness: 0.68,
    }),
    strut: new THREE.MeshStandardMaterial({
      color: 0x6f7986,
      roughness: 0.48,
      metalness: 0.74,
    }),
    fairingInner: new THREE.MeshStandardMaterial({
      color: 0x454e59,
      roughness: 0.75,
      metalness: 0.25,
    }),
    padConcrete: new THREE.MeshStandardMaterial({
      color: 0x333b46,
      roughness: 0.92,
      metalness: 0.06,
    }),
    towerSteel: new THREE.MeshStandardMaterial({
      color: 0x5c6674,
      roughness: 0.62,
      metalness: 0.58,
    }),
  };

  return {
    textures,
    materials,
    dispose() {
      Object.values(textures).forEach((t) => t.dispose());
      Object.values(materials).forEach((m) => m.dispose());
    },
  };
}
