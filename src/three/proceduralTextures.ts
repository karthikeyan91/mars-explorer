import * as THREE from 'three';

export interface ProceduralTextureSet {
  regolithAlbedo: THREE.CanvasTexture;
  regolithNormal: THREE.CanvasTexture;
  regolithRoughness: THREE.CanvasTexture;
  regolithAo: THREE.CanvasTexture;
  rockAlbedo: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  rockRoughness: THREE.CanvasTexture;
  kaptonMap: THREE.CanvasTexture;
  kaptonBump: THREE.CanvasTexture;
  solarPanelMap: THREE.CanvasTexture;
  tireTreadMap: THREE.CanvasTexture;
  tireTreadBump: THREE.CanvasTexture;
  stationPanelMap: THREE.CanvasTexture;
  hazardPadMap: THREE.CanvasTexture;
  trackDecalMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dustSpriteMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hashPx(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function tileableNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const v00 = hashPx(x0, y0, seed);
  const v10 = hashPx(x1, y0, seed);
  const v01 = hashPx(x0, y1, seed);
  const v11 = hashPx(x1, y1, seed);

  const a = v00 + (v10 - v00) * sx;
  const b = v01 + (v11 - v01) * sx;
  return a + (b - a) * sy;
}

function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const hL = height[y * size + xm];
      const hR = height[y * size + xp];
      const hU = height[ym * size + x];
      const hD = height[yp * size + x];

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz) || 1;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const textures: THREE.Texture[] = [];
  const register = (tex: THREE.CanvasTexture, isColor: boolean, repeatX = 1, repeatY = 1) => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    textures.push(tex);
    return tex;
  };

  // 1. High-Detail Multi-Layer Martian Regolith PBR Set (Albedo + Normal + Roughness + AO)
  const regSize = 512;
  const regHeight = new Float32Array(regSize * regSize);
  const [regAlbCanvas, regAlbCtx] = makeCanvas(regSize, regSize);
  const [regRghCanvas, regRghCtx] = makeCanvas(regSize, regSize);
  const [regAoCanvas, regAoCtx] = makeCanvas(regSize, regSize);

  const albImg = regAlbCtx.createImageData(regSize, regSize);
  const rghImg = regRghCtx.createImageData(regSize, regSize);
  const aoImg = regAoCtx.createImageData(regSize, regSize);

  for (let y = 0; y < regSize; y++) {
    const v = y / regSize;
    for (let x = 0; x < regSize; x++) {
      const u = x / regSize;

      // Multi-octave tileable soil & wind ripples + mineral granularity (seamless, no artificial loops)
      const macro = tileableNoise(u, v, 3, 1);
      const med = tileableNoise(u, v, 9, 2);
      const fine = tileableNoise(u, v, 27, 3);
      const micro = tileableNoise(u, v, 64, 4);

      const warp = (macro - 0.5) * 0.45 + (med - 0.5) * 0.22;
      const ripplePhase = (v * 10 + u * 2 + warp * 1.1) * Math.PI * 2;
      const ripple = Math.sin(ripplePhase) * 0.5 + 0.5;
      const sharpRipple = Math.pow(ripple, 1.45);
      const fineRipple = Math.sin((v * 22 - u * 4 + med * 0.8) * Math.PI * 2) * 0.5 + 0.5;

      const h = clamp01(0.32 * sharpRipple + 0.14 * fineRipple + 0.24 * med + 0.18 * fine + 0.12 * micro);
      regHeight[y * regSize + x] = h;

      // Subtle warm-neutral variation that preserves vertex geology colors seamlessly
      const tone = 0.82 + h * 0.26;
      const gritTint = (micro - 0.5) * 0.09 + (fine - 0.5) * 0.06;
      const idx = (y * regSize + x) * 4;
      albImg.data[idx] = Math.round(clamp01(tone * 1.03 + gritTint) * 255);
      albImg.data[idx + 1] = Math.round(clamp01(tone * 0.94 + gritTint * 0.6) * 255);
      albImg.data[idx + 2] = Math.round(clamp01(tone * 0.88) * 255);
      albImg.data[idx + 3] = 255;

      // Strictly matte mineral roughness (0.88..0.98 — zero wet/plastic specular)
      const roughVal = Math.round((0.88 + (1 - h) * 0.06 + micro * 0.04) * 255);
      rghImg.data[idx] = roughVal;
      rghImg.data[idx + 1] = roughVal;
      rghImg.data[idx + 2] = roughVal;
      rghImg.data[idx + 3] = 255;

      // Micro trough ambient occlusion
      const aoVal = Math.round(clamp01(0.8 + h * 0.2) * 255);
      aoImg.data[idx] = aoVal;
      aoImg.data[idx + 1] = aoVal;
      aoImg.data[idx + 2] = aoVal;
      aoImg.data[idx + 3] = 255;
    }
  }

  // Add scattered small stone/pebble grit into regolith height & albedo
  for (let i = 0; i < 4200; i++) {
    const px = Math.floor(hashPx(i, 1, 13) * regSize);
    const py = Math.floor(hashPx(i, 2, 17) * regSize);
    const rad = 1 + (i % 2);
    const dark = i % 3 === 0;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (dx * dx + dy * dy > rad * rad) continue;
        const sx = (px + dx + regSize) % regSize;
        const sy = (py + dy + regSize) % regSize;
        const idx = (sy * regSize + sx) * 4;
        regHeight[sy * regSize + sx] = Math.min(1, regHeight[sy * regSize + sx] + 0.14);
        const shift = dark ? -22 : 14;
        albImg.data[idx] = clampByte(albImg.data[idx] + shift);
        albImg.data[idx + 1] = clampByte(albImg.data[idx + 1] + shift * 0.8);
        albImg.data[idx + 2] = clampByte(albImg.data[idx + 2] + shift * 0.7);
      }
    }
  }

  regAlbCtx.putImageData(albImg, 0, 0);
  regRghCtx.putImageData(rghImg, 0, 0);
  regAoCtx.putImageData(aoImg, 0, 0);
  const regNormCanvas = buildNormalFromHeight(regHeight, regSize, 3.1);

  const regolithAlbedo = register(new THREE.CanvasTexture(regAlbCanvas), true, 42, 42);
  const regolithNormal = register(new THREE.CanvasTexture(regNormCanvas), false, 42, 42);
  const regolithRoughness = register(new THREE.CanvasTexture(regRghCanvas), false, 42, 42);
  const regolithAo = register(new THREE.CanvasTexture(regAoCanvas), false, 42, 42);

  // 2. Stratified Weathered Martian Rock PBR Set (Albedo + Normal + Roughness)
  const rkSize = 256;
  const rkHeight = new Float32Array(rkSize * rkSize);
  const [rkAlbCanvas, rkAlbCtx] = makeCanvas(rkSize, rkSize);
  const [rkRghCanvas, rkRghCtx] = makeCanvas(rkSize, rkSize);
  const rkAlbImg = rkAlbCtx.createImageData(rkSize, rkSize);
  const rkRghImg = rkRghCtx.createImageData(rkSize, rkSize);

  for (let y = 0; y < rkSize; y++) {
    const v = y / rkSize;
    for (let x = 0; x < rkSize; x++) {
      const u = x / rkSize;
      const n1 = tileableNoise(u, v, 6, 21);
      const n2 = tileableNoise(u, v, 18, 22);
      const pits = tileableNoise(u, v, 40, 23);
      // Horizontal sedimentary bedding strata warped slightly by fractures
      const strata = Math.sin((v * 8 + (n1 - 0.5) * 0.9) * Math.PI * 2) * 0.5 + 0.5;
      const h = clamp01(strata * 0.36 + n1 * 0.32 + n2 * 0.22 + pits * 0.1);
      rkHeight[y * rkSize + x] = h;

      const idx = (y * rkSize + x) * 4;
      const band = 0.62 + strata * 0.24 + (n2 - 0.5) * 0.18 + (pits - 0.5) * 0.1;
      rkAlbImg.data[idx] = Math.round(clamp01(band * 1.04) * 255);
      rkAlbImg.data[idx + 1] = Math.round(clamp01(band * 0.86) * 255);
      rkAlbImg.data[idx + 2] = Math.round(clamp01(band * 0.78) * 255);
      rkAlbImg.data[idx + 3] = 255;

      const rgh = Math.round((0.86 + (1 - h) * 0.11) * 255);
      rkRghImg.data[idx] = rgh;
      rkRghImg.data[idx + 1] = rgh;
      rkRghImg.data[idx + 2] = rgh;
      rkRghImg.data[idx + 3] = 255;
    }
  }
  rkAlbCtx.putImageData(rkAlbImg, 0, 0);
  rkRghCtx.putImageData(rkRghImg, 0, 0);
  const rkNormCanvas = buildNormalFromHeight(rkHeight, rkSize, 4.2);

  const rockAlbedo = register(new THREE.CanvasTexture(rkAlbCanvas), true, 1, 1);
  const rockNormal = register(new THREE.CanvasTexture(rkNormCanvas), false, 1, 1);
  const rockRoughness = register(new THREE.CanvasTexture(rkRghCanvas), false, 1, 1);

  // 3. Gold/Bronze Kapton Thermal Foil for Rover Chassis
  const [kapCanvas, kapCtx] = makeCanvas(256, 256);
  kapCtx.fillStyle = '#c88a22';
  kapCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 180; i++) {
    const x = Math.abs(Math.sin(i * 3.17)) * 256;
    const y = Math.abs(Math.cos(i * 5.41)) * 256;
    const size = 14 + (i % 26);
    kapCtx.fillStyle = i % 2 === 0 ? 'rgba(248, 200, 75, 0.28)' : 'rgba(130, 75, 10, 0.26)';
    kapCtx.beginPath();
    kapCtx.moveTo(x, y);
    kapCtx.lineTo(x + size, y + (i % 15) - 7);
    kapCtx.lineTo(x + (i % 14), y + size);
    kapCtx.closePath();
    kapCtx.fill();
  }
  const kaptonMap = register(new THREE.CanvasTexture(kapCanvas), true, 2, 2);
  const kaptonBump = register(new THREE.CanvasTexture(kapCanvas), false, 2, 2);

  // 4. Photovoltaic Solar Array Grid
  const [solCanvas, solCtx] = makeCanvas(512, 512);
  solCtx.fillStyle = '#0e1b33';
  solCtx.fillRect(0, 0, 512, 512);
  const cols = 8;
  const rows = 12;
  const cw = 512 / cols;
  const rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      solCtx.fillStyle = (r + c) % 2 === 0 ? '#12264a' : '#0f2140';
      solCtx.fillRect(c * cw + 2, r * rh + 2, cw - 4, rh - 4);
      solCtx.fillStyle = 'rgba(186, 210, 240, 0.5)';
      solCtx.fillRect(c * cw + cw * 0.5, r * rh + 2, 1.5, rh - 4);
    }
  }
  solCtx.strokeStyle = '#94a3b8';
  solCtx.lineWidth = 4;
  solCtx.strokeRect(2, 2, 508, 508);
  const solarPanelMap = register(new THREE.CanvasTexture(solCanvas), true, 1, 1);

  // 5. Anodized Metallic Chevron Rover Wheel Tread & Grouser Cleats
  const [tireCanvas, tireCtx] = makeCanvas(256, 256);
  tireCtx.fillStyle = '#3f3832';
  tireCtx.fillRect(0, 0, 256, 256);
  tireCtx.strokeStyle = '#9aa1ab';
  tireCtx.lineWidth = 8;
  for (let y = -32; y < 288; y += 32) {
    tireCtx.beginPath();
    tireCtx.moveTo(8, y);
    tireCtx.lineTo(128, y + 18);
    tireCtx.lineTo(248, y);
    tireCtx.stroke();
  }
  const tireTreadMap = register(new THREE.CanvasTexture(tireCanvas), true, 1, 3);
  const tireTreadBump = register(new THREE.CanvasTexture(tireCanvas), false, 1, 3);

  // 6. Abandoned Station Composite Plating with Rust Weathering
  const [stCanvas, stCtx] = makeCanvas(512, 512);
  stCtx.fillStyle = '#cbd2da';
  stCtx.fillRect(0, 0, 512, 512);
  stCtx.strokeStyle = '#64748b';
  stCtx.lineWidth = 3;
  for (let x = 0; x <= 512; x += 128) {
    stCtx.beginPath();
    stCtx.moveTo(x, 0);
    stCtx.lineTo(x, 512);
    stCtx.stroke();
  }
  for (let y = 0; y <= 512; y += 128) {
    stCtx.beginPath();
    stCtx.moveTo(0, y);
    stCtx.lineTo(512, y);
    stCtx.stroke();
  }
  const dustGrad = stCtx.createLinearGradient(0, 280, 0, 512);
  dustGrad.addColorStop(0, 'rgba(154, 72, 40, 0)');
  dustGrad.addColorStop(1, 'rgba(148, 66, 36, 0.58)');
  stCtx.fillStyle = dustGrad;
  stCtx.fillRect(0, 280, 512, 232);
  const stationPanelMap = register(new THREE.CanvasTexture(stCanvas), true, 2, 1);

  // 7. Rover Charging Bay Hazard Pad
  const [padCanvas, padCtx] = makeCanvas(512, 512);
  padCtx.fillStyle = '#272b33';
  padCtx.fillRect(0, 0, 512, 512);
  padCtx.strokeStyle = '#eab308';
  padCtx.lineWidth = 22;
  padCtx.strokeRect(18, 18, 476, 476);
  padCtx.fillStyle = '#eab308';
  for (let i = 0; i < 512; i += 48) {
    padCtx.fillRect(i, 6, 22, 20);
    padCtx.fillRect(i, 486, 22, 20);
  }
  padCtx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
  padCtx.lineWidth = 6;
  padCtx.beginPath();
  padCtx.arc(256, 256, 130, 0, Math.PI * 2);
  padCtx.stroke();
  const hazardPadMap = register(new THREE.CanvasTexture(padCanvas), true, 1, 1);

  // 8. Crisp Chevron Tire Track Imprint Decal
  const [trkCanvas, trkCtx] = makeCanvas(128, 128);
  trkCtx.clearRect(0, 0, 128, 128);
  trkCtx.strokeStyle = 'rgba(54, 20, 10, 0.74)';
  trkCtx.lineWidth = 9;
  trkCtx.lineCap = 'round';
  for (let y = 14; y < 120; y += 26) {
    trkCtx.beginPath();
    trkCtx.moveTo(16, y);
    trkCtx.lineTo(64, y + 12);
    trkCtx.lineTo(112, y);
    trkCtx.stroke();
  }
  const trackDecalMap = register(new THREE.CanvasTexture(trkCanvas), true, 1, 1);
  trackDecalMap.wrapS = THREE.ClampToEdgeWrapping;
  trackDecalMap.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Soft Radial Contact Shadow
  const [shCanvas, shCtx] = makeCanvas(256, 256);
  const shGrad = shCtx.createRadialGradient(128, 128, 16, 128, 128, 124);
  shGrad.addColorStop(0, 'rgba(18, 8, 4, 0.68)');
  shGrad.addColorStop(0.6, 'rgba(18, 8, 4, 0.28)');
  shGrad.addColorStop(1, 'rgba(18, 8, 4, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 256, 256);
  const contactShadowMap = register(new THREE.CanvasTexture(shCanvas), true, 1, 1);
  contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;

  // 10. Soft Dust Particle Sprite
  const [duCanvas, duCtx] = makeCanvas(128, 128);
  const duGrad = duCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  duGrad.addColorStop(0, 'rgba(225, 138, 92, 0.78)');
  duGrad.addColorStop(0.5, 'rgba(198, 105, 65, 0.36)');
  duGrad.addColorStop(1, 'rgba(198, 105, 65, 0)');
  duCtx.fillStyle = duGrad;
  duCtx.fillRect(0, 0, 128, 128);
  const dustSpriteMap = register(new THREE.CanvasTexture(duCanvas), true, 1, 1);
  dustSpriteMap.wrapS = THREE.ClampToEdgeWrapping;
  dustSpriteMap.wrapT = THREE.ClampToEdgeWrapping;

  return {
    regolithAlbedo,
    regolithNormal,
    regolithRoughness,
    regolithAo,
    rockAlbedo,
    rockNormal,
    rockRoughness,
    kaptonMap,
    kaptonBump,
    solarPanelMap,
    tireTreadMap,
    tireTreadBump,
    stationPanelMap,
    hazardPadMap,
    trackDecalMap,
    contactShadowMap,
    dustSpriteMap,
    dispose: () => {
      textures.forEach((t) => t.dispose());
    },
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}
