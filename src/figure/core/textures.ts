import * as THREE from 'three';

export interface ProceduralTextureSet {
  skinAlbedo: THREE.CanvasTexture;
  skinNormal: THREE.CanvasTexture;
  skinRoughness: THREE.CanvasTexture;
  handSkinAlbedo: THREE.CanvasTexture;
  handSkinNormal: THREE.CanvasTexture;
  handSkinRoughness: THREE.CanvasTexture;
  handPalmAlbedo: THREE.CanvasTexture;
  handPalmNormal: THREE.CanvasTexture;
  handPalmRoughness: THREE.CanvasTexture;
  handFingerAlbedo: THREE.CanvasTexture;
  handFingerNormal: THREE.CanvasTexture;
  handFingerRoughness: THREE.CanvasTexture;
  handMicroAlbedo: THREE.CanvasTexture;
  handMicroNormal: THREE.CanvasTexture;
  handMicroRoughness: THREE.CanvasTexture;
  tankAlbedo: THREE.CanvasTexture;
  tankNormal: THREE.CanvasTexture;
  tankRoughness: THREE.CanvasTexture;
  shortsAlbedo: THREE.CanvasTexture;
  shortsNormal: THREE.CanvasTexture;
  shortsRoughness: THREE.CanvasTexture;
  kameezAlbedo: THREE.CanvasTexture;
  kameezNormal: THREE.CanvasTexture;
  kameezRoughness: THREE.CanvasTexture;
  palazzoAlbedo: THREE.CanvasTexture;
  palazzoNormal: THREE.CanvasTexture;
  palazzoRoughness: THREE.CanvasTexture;
  dupattaAlbedo: THREE.CanvasTexture;
  dupattaNormal: THREE.CanvasTexture;
  juttiAlbedo: THREE.CanvasTexture;
  juttiNormal: THREE.CanvasTexture;
  nailAlbedo: THREE.CanvasTexture;
  nailNormal: THREE.CanvasTexture;
  nailRoughness: THREE.CanvasTexture;
  shadowDisc: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += valueNoise(x * freq, y * freq) * amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function heightToNormalCanvas(heights: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hU = sample(x, y - 1);
      const hD = sample(x, y + 1);
      let nx = (hL - hR) * strength;
      let ny = (hU - hD) * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, maxAniso);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Upgraded photorealistic human skin texture: melanin variation, subtle dermal
 * capillary warmth, delicate micro-vein hints, multi-scale skin pores, and
 * realistic sebum/matte roughness breakup.
 */
function generateSkinTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const nu = Math.cos(u * Math.PI * 2) * 1.9 + 4.0;
      const nv = Math.sin(u * Math.PI * 2) * 1.9 + 4.0;
      const broad = fbm(nu * 1.15, nv * 1.15 + v * 5.2, 4);
      const vascular = fbm(nu * 3.4 + 11.2, nv * 3.4 + v * 12.6, 3);
      const veinField = fbm(nu * 5.8 + 4.7, nv * 5.8 + v * 9.3, 3);
      const veinLine = Math.max(0, 1.0 - Math.abs(veinField - 0.5) * 36.0) * .85;

      const poresCoarse = valueNoise(x * 0.36, y * 0.36);
      const poresFine = valueNoise(x * 0.92, y * 0.92);
      const pores = poresCoarse * 0.52 + poresFine * 0.48;

      const microFoldA = Math.sin(v * Math.PI * 260 + broad * 9.0) * 0.08 + 0.5;
      const microFoldB = Math.sin((u + v) * Math.PI * 190 + vascular * 5.0) * 0.04 + 0.5;
      const grain = hash2(x, y);

      // Rich lifelike warm peach-beige base calibrated to the reference photo
      let r = 203 + (broad - 0.5) * 24 + (vascular - 0.5) * 20 + (grain - 0.5) * 3.8;
      let g = 151 + (broad - 0.5) * 19 - (vascular - 0.5) * 9 + (grain - 0.5) * 3.2;
      let b = 129 + (broad - 0.5) * 11 - (vascular - 0.5) * 9 + (grain - 0.5) * 2.8;

      // Ultra-subtle cool bluish-green subsurface vein traces
      r -= veinLine * 5.2;
      g -= veinLine * 2.1;
      b += veinLine * 2.2;

      // Micro pore dimples
      const poreMask = Math.max(0, pores - 0.60) * 2.55;
      r -= poreMask * 8.2;
      g -= poreMask * 7.2;
      b -= poreMask * 6.0;

      // Delicate faint freckles / solar lentigines
      const fSeed = hash2(Math.floor(x / 2.2), Math.floor(y / 2.2));
      if (fSeed > 0.9965) {
        r -= 24;
        g -= 20;
        b -= 16;
      } else if (fSeed < 0.0025) {
        // faint warm capillary speck
        r += 8;
        g -= 5;
        b -= 4;
      }

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      // Natural skin roughness (0.37 - 0.58) with slightly oilier highlights and matte pores
      const roughVal =
        0.54 + (pores - 0.5) * 0.16 + (broad - 0.5) * 0.09 + (grain - 0.5) * 0.035;
      const rByte = Math.max(88, Math.min(186, Math.round(roughVal * 255)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      heights[y * size + x] =
        0.5 -
        poreMask * 0.52 +
        (microFoldA - 0.5) * 0.22 +
        (microFoldB - 0.5) * 0.10 +
        (grain - 0.5) * 0.07;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heights, size, 1.65);

  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 2, 2),
    normal: configureTexture(normalCanvas, false, maxAniso, 2, 2),
    roughness: configureTexture(roughCanvas, false, maxAniso, 2, 2),
  };
}

/**
 * Deep charcoal-gray vertically ribbed 1x1 cotton tank top PBR maps.
 */
function generateRibbedTankTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);
  const ribCount = 96;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const ribPhase = u * ribCount * Math.PI * 2;
      const ribRaw = Math.cos(ribPhase);
      const rib = 0.5 + 0.5 * Math.sign(ribRaw) * Math.pow(Math.abs(ribRaw), 0.7);

      const stitchRow = v * 310 * Math.PI * 2;
      const loop = Math.sin(stitchRow + rib * 1.6) * 0.5 + 0.5;
      const heather = fbm(u * 22, v * 22, 4);
      const fuzz = hash2(x * 1.3, y * 1.7);

      const hemLine = v < 0.032 || v > 0.975 ? 1 : 0;
      const stitchDot =
        (Math.abs(v - 0.025) < 0.0028 || Math.abs(v - 0.017) < 0.0028) &&
        Math.sin(u * 400 * Math.PI * 2) > 0.2
          ? 1
          : 0;

      let base = 46 + rib * 18 + (loop - 0.5) * 4.8 + (heather - 0.5) * 8 + (fuzz - 0.5) * 4.5;
      if (hemLine) base -= 4;
      if (stitchDot) base += 10;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(16, Math.min(96, Math.round(base * 0.96)));
      aImg.data[idx + 1] = Math.max(17, Math.min(99, Math.round(base * 1.0)));
      aImg.data[idx + 2] = Math.max(19, Math.min(104, Math.round(base * 1.03)));
      aImg.data[idx + 3] = 255;

      const roughVal = 0.96 - rib * 0.11 + (fuzz - 0.5) * 0.03;
      const rByte = Math.max(200, Math.min(252, Math.round(roughVal * 255)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      heights[y * size + x] =
        rib * 0.74 + loop * 0.18 + (fuzz - 0.5) * 0.08 + stitchDot * 0.2 + hemLine * 0.08;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heights, size, 3.0);

  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 2, 1),
    normal: configureTexture(normalCanvas, false, maxAniso, 2, 1),
    roughness: configureTexture(roughCanvas, false, maxAniso, 2, 1),
  };
}

/**
 * Smooth matte charcoal jersey-knit cotton boyshort textures.
 */
function generateJerseyShortsTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const jerseyU = Math.sin(u * 240 * Math.PI * 2) * 0.5 + 0.5;
      const jerseyV = Math.sin(v * 260 * Math.PI * 2) * 0.5 + 0.5;
      const weave = jerseyU * 0.55 + jerseyV * 0.45;
      const heather = fbm(u * 19 + 3.1, v * 19 + 7.4, 4);
      const fuzz = hash2(x * 1.1, y * 1.5);

      let base = 42 + (weave - 0.5) * 4.2 + (heather - 0.5) * 7.5 + (fuzz - 0.5) * 3.8;
      if (v < 0.04) base -= 5;
      if (Math.abs(v - 0.032) < 0.003 && Math.sin(u * 280 * Math.PI * 2) > 0.15) base += 10;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(20, Math.min(110, Math.round(base * 0.96)));
      aImg.data[idx + 1] = Math.max(22, Math.min(114, Math.round(base * 1.0)));
      aImg.data[idx + 2] = Math.max(24, Math.min(118, Math.round(base * 1.03)));
      aImg.data[idx + 3] = 255;

      const roughVal = 0.90 - weave * 0.05 + (fuzz - 0.5) * 0.04;
      const rByte = Math.max(205, Math.min(248, Math.round(roughVal * 255)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      heights[y * size + x] = weave * 0.36 + (heather - 0.5) * 0.16 + (fuzz - 0.5) * 0.13;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heights, size, 1.5);

  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 2, 1),
    normal: configureTexture(normalCanvas, false, maxAniso, 2, 1),
    roughness: configureTexture(roughCanvas, false, maxAniso, 2, 1),
  };
}

/**
 * Non-mirrored planar palm PBR atlas (1024×1024):
 * - Matches mapPalmUV(sinTheta, tAlong, cosTheta):
 *     u ∈ [0.06..0.94] = ulnar (-1, pinky) -> radial (+1, thumb)
 *     v ∈ [0.04..0.46] = dorsal back of hand (canvas y ∈ [0.54..0.96]*size, t=0 wrist -> t=1 knuckles)
 *     v ∈ [0.54..0.96] = palmar front (canvas y ∈ [0.04..0.46]*size, t=0 wrist -> t=1 knuckles)
 * - ZERO random cracked-clay fbm lines: draws exact anatomically curved thenar (life),
 *   head, heart, midline, and wrist flexion creases plus microscopic friction ridges.
 */
function generatePalmSkinTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  const gauss1 = (val: number, center: number, sigma: number) => {
    const d = (val - center) / sigma;
    return Math.exp(-0.5 * d * d);
  };
  const sstep = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  for (let y = 0; y < size; y++) {
    // Three.js CanvasTexture default flipY=true: canvas y=size -> v=0, canvas y=0 -> v=1
    const v = 1 - y / size;
    const smoothPalmar = sstep(0.45, 0.55, v);
    const tDors = Math.max(0, Math.min(1, (v - 0.04) / 0.42));
    const tPalm = Math.max(0, Math.min(1, (v - 0.54) / 0.42));

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const sRad = Math.max(-1.15, Math.min(1.15, (u - 0.5) / 0.44)); // -1 ulnar, +1 radial

      const broad = fbm(u * 4.2 + 2.3, v * 5.0 + 1.1, 4);
      const vascular = fbm(u * 9.5 + 7.1, v * 11.2 + 3.8, 3);
      const poresCoarse = valueNoise(x * 0.24, y * 0.24);
      const poresFine = valueNoise(x * 0.58, y * 0.58);
      const pores = poresCoarse * 0.55 + poresFine * 0.45;
      const grain = hash2(x, y);

      // Base matches generateSkinTextures (188, 133, 104) closely for an invisible wrist seam
      let r = 202 + (broad - 0.5) * 14 + (vascular - 0.5) * 11 + (grain - 0.5) * 2.4;
      let g = 150 + (broad - 0.5) * 10 - (vascular - 0.5) * 5 + (grain - 0.5) * 2.0;
      let b = 128 + (broad - 0.5) * 9 - (vascular - 0.5) * 6 + (grain - 0.5) * 1.8;

      // === DORSAL HALF (subtle branching veins, soft micro-pores, knuckle warmth) ===
      const vWobble = (fbm(u * 6.0 + 1.4, tDors * 5.5 + 2.2, 2) - 0.5) * 0.11;
      const vein1S = 0.08 + Math.sin(tDors * 5.4) * 0.08 + vWobble;
      const vein2S = -0.28 - Math.sin(tDors * 4.8 + 0.6) * 0.07 + vWobble * 0.8;
      const vein3S = 0.40 + Math.cos(tDors * 4.2) * 0.07 - vWobble * 0.7;
      const veinBranch = -0.02 + (tDors - 0.34) * 0.72 + vWobble * 0.5;
      const dorsVeinEnv = sstep(0.06, 0.24, tDors) * (1 - sstep(0.68, 0.88, tDors));
      const branchEnv = sstep(0.30, 0.40, tDors) * (1 - sstep(0.62, 0.74, tDors));
      const veinMask =
        Math.min(
          1,
          gauss1(sRad, vein1S, 0.036) * 0.85 +
            gauss1(sRad, vein2S, 0.032) * 0.75 +
            gauss1(sRad, vein3S, 0.028) * 0.55 +
            gauss1(sRad, veinBranch, 0.022) * branchEnv * 0.5
        ) * dorsVeinEnv;

      // Fine diamond skin micro-tessellation (very subtle, never cratered)
      const tessA = Math.sin((u * 42 + tDors * 36) * Math.PI * 2 + broad * 2.2);
      const tessB = Math.sin((u * 42 - tDors * 36) * Math.PI * 2 + vascular * 2.0);
      const microTess = tessA * tessB * 0.5 + 0.5;

      // Subtle MCP knuckle warmth & soft transverse skin folds
      const knuckleBand = gauss1(tDors, 0.93, 0.08);
      const knuckleCenters =
        gauss1(sRad, 0.69, 0.16) +
        gauss1(sRad, 0.22, 0.16) +
        gauss1(sRad, -0.25, 0.16) +
        gauss1(sRad, -0.69, 0.15) * 0.85;
      const knuckleWarm = Math.min(1, knuckleBand * knuckleCenters);
      const knuckleWrinkle =
        knuckleWarm * (0.5 - 0.5 * Math.cos(tDors * 88 * Math.PI + broad * 1.4)) * 0.42;

      const poreMask = Math.max(0, pores - 0.66) * 1.7;
      const dR = -veinMask * 7.8 + knuckleWarm * 6.5 - poreMask * 3.0 - knuckleWrinkle * 3.8;
      const dG = -veinMask * 2.6 - knuckleWarm * 2.8 - poreMask * 2.6 - knuckleWrinkle * 3.2;
      const dB = veinMask * 3.8 - knuckleWarm * 3.4 - poreMask * 2.1 - knuckleWrinkle * 2.7;
      const dRough = 0.44 + (pores - 0.5) * 0.08 + knuckleWrinkle * 0.06 + (broad - 0.5) * 0.05;
      const dHeight =
        0.5 -
        poreMask * 0.14 +
        (microTess - 0.5) * 0.032 -
        knuckleWrinkle * 0.06 +
        (grain - 0.5) * 0.025;

      // === PALMAR HALF (exact curved anatomical creases, subtle friction ridges, rosy pads) ===
      const organicWobble = (fbm(u * 11.0 + 3.7, tPalm * 12.0 + 5.1, 2) - 0.5) * 0.016;

      // 1. Thenar crease (life line) sweeping around the thumb eminence
      const lifeT = Math.max(0, Math.min(1, (tPalm - 0.10) / 0.64));
      const lifeS = 0.25 + 0.35 * Math.sin(lifeT * Math.PI * 0.72) + organicWobble;
      const lifeLine =
        gauss1(sRad, lifeS, 0.015) *
        sstep(0.08, 0.18, tPalm) *
        (1 - sstep(0.68, 0.78, tPalm));

      // 2. Proximal transverse crease (head line)
      const headT = 0.55 + (0.48 - sRad) * 0.12 - Math.pow(sRad + 0.1, 2) * 0.035 + organicWobble * 0.6;
      const headLine =
        gauss1(tPalm, headT, 0.0095) *
        sstep(0.76, 0.50, sRad) *
        sstep(-0.88, -0.45, sRad);

      // 3. Distal transverse crease (heart line)
      const heartT = 0.72 + (0.20 - sRad) * 0.068 + Math.pow(sRad - 0.2, 2) * 0.03 + organicWobble * 0.6;
      const heartLine =
        gauss1(tPalm, heartT, 0.0098) *
        sstep(-0.92, -0.66, sRad) *
        sstep(0.84, 0.52, sRad);

      // 4. Subtle longitudinal palm crease (fate line)
      const fateS = 0.03 - (tPalm - 0.35) * 0.08 + organicWobble * 0.9;
      const fateLine =
        gauss1(sRad, fateS, 0.012) *
        sstep(0.16, 0.28, tPalm) *
        (1 - sstep(0.60, 0.74, tPalm)) *
        0.38;

      // 5. Two soft horizontal wrist flexion creases (rascette lines)
      const wristLine1 = gauss1(tPalm, 0.016, 0.0075) * 0.62;
      const wristLine2 = gauss1(tPalm, 0.056, 0.0072) * 0.42;

      // 6. Very gentle soft companion micro-creases flanking thenar/hypothenar pads
      const miniCrease =
        (gauss1(sRad, -0.44 + (tPalm - 0.35) * 0.22 + organicWobble, 0.009) *
          sstep(0.24, 0.34, tPalm) *
          (1 - sstep(0.56, 0.68, tPalm)) *
          0.26) +
        (gauss1(tPalm, 0.875 + organicWobble * 0.4, 0.008) *
          (1 - Math.pow(Math.abs(sRad), 3)) *
          0.28);

      const mainCrease = Math.min(
        1,
        Math.max(lifeLine * 0.95, headLine * 0.88, heartLine * 0.92, wristLine1, wristLine2) +
          fateLine * 0.45 +
          miniCrease * 0.4
      );
      const creaseHalo = Math.min(
        1,
        gauss1(sRad, lifeS, 0.042) * sstep(0.08, 0.20, tPalm) * (1 - sstep(0.68, 0.80, tPalm)) * 0.25 +
          gauss1(tPalm, headT, 0.028) * sstep(0.76, 0.48, sRad) * sstep(-0.88, -0.42, sRad) * 0.22 +
          gauss1(tPalm, heartT, 0.028) * sstep(-0.92, -0.64, sRad) * sstep(0.84, 0.50, sRad) * 0.22
      );

      // Ultra-fine low-amplitude dermatoglyphic friction ridges following natural palmar arch
      const ridgePhase =
        (tPalm * 76 + Math.sin(sRad * 2.6) * 5.2 + fbm(u * 6.5, tPalm * 6.5, 2) * 1.4) * Math.PI;
      const ridges = Math.sin(ridgePhase) * 0.5 + 0.5;

      // Slightly paler rose-beige thicker palmar skin with flushed thenar, hypothenar & MCP pads
      const palmBase = sstep(0.02, 0.22, tPalm);
      const padFlush = Math.min(
        1,
        gauss1(tPalm, 0.34, 0.20) * sstep(0.10, 0.65, sRad) * 0.9 +
          gauss1(tPalm, 0.44, 0.24) * sstep(-0.08, -0.65, sRad) * 0.72 +
          gauss1(tPalm, 0.86, 0.11) * (1 - Math.abs(sRad) * 0.35) * 0.75
      );
      const pR = palmBase * 7.5 + padFlush * 8.5 - mainCrease * 26.5 - creaseHalo * 6.2 - (1 - ridges) * 1.1;
      const pG = palmBase * 5.8 + padFlush * 1.2 - mainCrease * 25.0 - creaseHalo * 6.8 - (1 - ridges) * 1.0;
      const pB = palmBase * 4.8 + padFlush * 0.4 - mainCrease * 19.5 - creaseHalo * 5.5 - (1 - ridges) * 0.8;
      const pRough = 0.61 + (1 - ridges) * 0.045 + mainCrease * 0.11 + (grain - 0.5) * 0.025;
      const pHeight = 0.5 + (ridges - 0.5) * 0.036 - mainCrease * 0.24 - creaseHalo * 0.05 + (grain - 0.5) * 0.02;

      r += dR * (1 - smoothPalmar) + pR * smoothPalmar;
      g += dG * (1 - smoothPalmar) + pG * smoothPalmar;
      b += dB * (1 - smoothPalmar) + pB * smoothPalmar;

      const roughVal = dRough * (1 - smoothPalmar) + pRough * smoothPalmar;
      const heightVal = dHeight * (1 - smoothPalmar) + pHeight * smoothPalmar;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rByte = Math.max(106, Math.min(200, Math.round(roughVal * 255)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      heights[y * size + x] = heightVal;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Delicate translucent wispy vellus hairs strictly on the DORSAL back of hand (y ∈ [0.58..0.92]*size)
  aCtx.save();
  aCtx.beginPath();
  aCtx.rect(0, size * 0.58, size, size * 0.34);
  aCtx.clip();
  aCtx.strokeStyle = 'rgba(72, 50, 38, 0.068)';
  aCtx.lineWidth = Math.max(0.5, size / 920);
  aCtx.lineCap = 'round';
  const hairCount = Math.round(size * 0.24);
  for (let i = 0; i < hairCount; i++) {
    const hx = hash2(i * 1.73, 4.11) * size;
    const hy = size * (0.60 + hash2(i * 2.19, 9.37) * 0.30);
    const len = size * (0.008 + hash2(i * 3.07, 1.55) * 0.011);
    const ang = -Math.PI * 0.44 + (hash2(i * 4.41, 2.83) - 0.5) * 0.36;
    aCtx.beginPath();
    aCtx.moveTo(hx, hy);
    aCtx.quadraticCurveTo(
      hx + Math.cos(ang) * len * 0.55,
      hy + Math.sin(ang) * len * 0.55 - 0.9,
      hx + Math.cos(ang) * len,
      hy + Math.sin(ang) * len
    );
    aCtx.stroke();
  }
  aCtx.restore();

  const normalCanvas = heightToNormalCanvas(heights, size, 0.95);
  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 1, 1),
    normal: configureTexture(normalCanvas, false, maxAniso, 1, 1),
    roughness: configureTexture(roughCanvas, false, maxAniso, 1, 1),
  };
}

/**
 * Non-mirrored anatomical finger PBR atlas (mapFingerUV(d / totalLen, cosTheta)):
 * - u ∈ [0..1] = MCP root (0) -> PIP (0.475) -> DIP (0.765) -> rounded tip (1.0)
 * - v ∈ [0..0.5] = dorsal (fine pores, curved PIP/DIP knuckle folds, nail-fold blush, sparse proximal hairs)
 * - v ∈ [0.5..1.0] = palmar (exact double flexion creases, fine oval fingertip whorl at u∈[0.77..0.98], matte skin)
 */
function generateFingerSkinTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  const gauss1 = (val: number, center: number, sigma: number) => {
    const d = (val - center) / sigma;
    return Math.exp(-0.5 * d * d);
  };
  const sstep = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  for (let y = 0; y < size; y++) {
    const v = 1 - y / size; // 0.08 dorsal center, 0.50 side, 0.92 palmar center
    const smoothPalmar = sstep(0.36, 0.64, v);
    const palmarCenter = Math.max(0, 1 - Math.abs(v - 0.90) / 0.42);
    const dorsalCenter = Math.max(0, 1 - Math.abs(v - 0.10) / 0.42);

    for (let x = 0; x < size; x++) {
      const u = x / size; // 0 = MCP, ~0.475 = PIP, ~0.765 = DIP, 1.0 = tip

      const broad = fbm(u * 5.2 + 3.1, v * 4.4 + 2.7, 3);
      const pores = valueNoise(x * 0.28, y * 0.28) * 0.55 + valueNoise(x * 0.64, y * 0.64) * 0.45;
      const grain = hash2(x, y);

      let r = 202 + (broad - 0.5) * 12 + (grain - 0.5) * 2.2;
      let g = 150 + (broad - 0.5) * 9 + (grain - 0.5) * 1.9;
      let b = 128 + (broad - 0.5) * 8 + (grain - 0.5) * 1.7;

      // === DORSAL: soft knuckle folds over PIP/DIP, nail-fold blush, fine pores ===
      const pipDors = gauss1(u, 0.475, 0.055) * dorsalCenter;
      const dipDors = gauss1(u, 0.762, 0.042) * dorsalCenter;
      const pipFolds =
        pipDors * (0.5 - 0.5 * Math.cos((u - 0.475) * 230 * Math.PI)) * 0.65;
      const dipFolds =
        dipDors * (0.5 - 0.5 * Math.cos((u - 0.762) * 250 * Math.PI)) * 0.50;
      const knuckleWarm = Math.min(1, pipDors * 0.7 + dipDors * 0.55 + sstep(0.80, 0.96, u) * 0.48);
      const poreMask = Math.max(0, pores - 0.66) * 1.65;

      const dR = knuckleWarm * 8.0 - (pipFolds + dipFolds) * 4.6 - poreMask * 2.6;
      const dG = -knuckleWarm * 2.5 - (pipFolds + dipFolds) * 4.1 - poreMask * 2.3;
      const dB = -knuckleWarm * 3.1 - (pipFolds + dipFolds) * 3.4 - poreMask * 1.9;
      const dRough = 0.43 + (pores - 0.5) * 0.08 + (pipFolds + dipFolds) * 0.06 + (broad - 0.5) * 0.04;
      const dHeight = 0.5 - poreMask * 0.14 - (pipFolds + dipFolds) * 0.09 + (grain - 0.5) * 0.02;

      // === PALMAR: exact double flexion creases + distal oval fingerprint whorl ===
      const wobble = (fbm(u * 14.0 + 1.2, v * 10.0 + 4.3, 2) - 0.5) * 0.008;
      const mcpCrease =
        (gauss1(u + wobble, 0.030, 0.0075) + gauss1(u + wobble, 0.060, 0.007) * 0.65) * palmarCenter;
      const pipCrease =
        (gauss1(u + wobble, 0.456, 0.008) + gauss1(u + wobble, 0.490, 0.008)) * palmarCenter;
      const dipCrease =
        (gauss1(u + wobble, 0.748, 0.0075) + gauss1(u + wobble, 0.778, 0.007) * 0.8) * palmarCenter;
      const fingerCrease = Math.min(1, mcpCrease * 0.72 + pipCrease * 0.88 + dipCrease * 0.80);

      // Oval whorl fingerprint strictly on distal fingertip pad (u ∈ [0.78..0.98])
      const tipPadEnv = sstep(0.76, 0.82, u) * palmarCenter;
      const du = (u - 0.895) / 0.085;
      const dv = (v - 0.88) / 0.24;
      const whorlR = Math.hypot(du, dv * 0.9);
      const whorl = Math.sin(whorlR * 36.0 + fbm(u * 10, v * 10, 2) * 1.4) * 0.5 + 0.5;
      const shaftRidge =
        Math.sin((u * 86 + (v - 0.5) * 8.0 + fbm(u * 8, v * 8, 2) * 1.0) * Math.PI) * 0.5 + 0.5;
      const ridges = whorl * tipPadEnv + shaftRidge * (1 - tipPadEnv);

      const tipBlush = sstep(0.76, 0.96, u) * (0.45 + 0.55 * palmarCenter);
      const pR = 6.5 + tipBlush * 11.5 - fingerCrease * 19.5 - (1 - ridges) * 1.1;
      const pG = 5.0 + tipBlush * 1.4 - fingerCrease * 18.8 - (1 - ridges) * 1.1;
      const pB = 4.2 + tipBlush * 0.8 - fingerCrease * 14.5 - (1 - ridges) * 0.9;
      const pRough = 0.60 + (1 - ridges) * 0.045 + fingerCrease * 0.11 + (grain - 0.5) * 0.02;
      const pHeight = 0.5 + (ridges - 0.5) * (0.04 + tipPadEnv * 0.04) - fingerCrease * 0.24 + (grain - 0.5) * 0.02;

      r += dR * (1 - smoothPalmar) + pR * smoothPalmar;
      g += dG * (1 - smoothPalmar) + pG * smoothPalmar;
      b += dB * (1 - smoothPalmar) + pB * smoothPalmar;

      const roughVal = dRough * (1 - smoothPalmar) + pRough * smoothPalmar;
      const heightVal = dHeight * (1 - smoothPalmar) + pHeight * smoothPalmar;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rByte = Math.max(106, Math.min(200, Math.round(roughVal * 255)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      heights[y * size + x] = heightVal;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Sparse delicate hairs strictly on dorsal proximal phalanx (u < 0.34, y > size * 0.62)
  aCtx.save();
  aCtx.beginPath();
  aCtx.rect(size * 0.04, size * 0.66, size * 0.30, size * 0.28);
  aCtx.clip();
  aCtx.strokeStyle = 'rgba(72, 50, 38, 0.055)';
  aCtx.lineWidth = Math.max(0.45, size / 1000);
  aCtx.lineCap = 'round';
  const hairCount = Math.round(size * 0.055);
  for (let i = 0; i < hairCount; i++) {
    const hx = size * (0.06 + hash2(i * 2.13, 5.19) * 0.26);
    const hy = size * (0.68 + hash2(i * 3.17, 1.91) * 0.24);
    const len = size * (0.008 + hash2(i * 4.07, 7.23) * 0.009);
    const ang = -0.18 + (hash2(i * 5.21, 3.09) - 0.5) * 0.34;
    aCtx.beginPath();
    aCtx.moveTo(hx, hy);
    aCtx.lineTo(hx + Math.cos(ang) * len, hy + Math.sin(ang) * len);
    aCtx.stroke();
  }
  aCtx.restore();

  const normalCanvas = heightToNormalCanvas(heights, size, 0.90);
  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 1, 1),
    normal: configureTexture(normalCanvas, false, maxAniso, 1, 1),
    roughness: configureTexture(roughCanvas, false, maxAniso, 1, 1),
  };
}

/**
 * Seamless 100% tileable periodic micro-skin PBR maps for the unified SDF hand mesh.
 * - Matches generateSkinTextures base (188, 133, 104) closely so wrist seam is invisible.
 * - Contains ONLY natural micro-relief: fine pores, subtle diamond skin tessellation,
 *   delicate capillary freckles, and organic sebum breakup — NO painted creases or giant veins
 *   (anatomical veins, rosy pads/knuckles, and curved creases are shaded seamlessly in 3D).
 */
function generateHandMicroSkinTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  // Periodic wrapped value noise so tiling edges match to exact pixel equality
  const pHash = (ix: number, iy: number, period: number) => {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    return hash2(wx + 13.7, wy + 29.3);
  };
  const pNoise = (u: number, v: number, period: number) => {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = pHash(ix, iy, period);
    const b = pHash(ix + 1, iy, period);
    const c = pHash(ix, iy + 1, period);
    const d = pHash(ix + 1, iy + 1, period);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const pFbm = (u: number, v: number, basePeriod: number, octaves = 4) => {
    let val = 0;
    let amp = 0.5;
    let period = basePeriod;
    for (let i = 0; i < octaves; i++) {
      val += pNoise(u, v, period) * amp;
      period *= 2;
      amp *= 0.5;
    }
    return val;
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const broad = pFbm(u, v, 4, 4);
      const vascular = pFbm(u + 0.31, v + 0.17, 8, 3);
      const poresCoarse = pNoise(u, v, 24);
      const poresMid = pNoise(u, v, 56);
      const poresFine = pNoise(u, v, 112);
      const pores = poresCoarse * 0.35 + poresMid * 0.38 + poresFine * 0.27;
      const grain = hash2(x, y);

      // Organic multi-scale epidermal micro-relief (NO uniform diagonal waffle/grid!)
      const warp = (broad - 0.5) * 0.18;
      const cellA = pFbm(u + warp, v - warp * 0.7, 10, 3);
      const cellB = pFbm(u - warp * 0.6 + 0.37, v + warp + 0.23, 20, 2);
      const skinMicro = cellA * 0.58 + cellB * 0.42;

      // Exact base match to forearm generateSkinTextures (188, 133, 104)
      let r = 203 + (broad - 0.5) * 14 + (vascular - 0.5) * 12 + (skinMicro - 0.5) * 5.0 + (grain - 0.5) * 2.2;
      let g = 151 + (broad - 0.5) * 10 - (vascular - 0.5) * 5.5 + (skinMicro - 0.5) * 3.8 + (grain - 0.5) * 1.8;
      let b = 129 + (broad - 0.5) * 8 - (vascular - 0.5) * 6.5 + (skinMicro - 0.5) * 3.2 + (grain - 0.5) * 1.6;

      // Subtle soft pore dimples & delicate capillary freckles
      const poreMask = Math.max(0, pores - 0.66) * 1.8;
      r -= poreMask * 4.5;
      g -= poreMask * 3.9;
      b -= poreMask * 3.2;

      const fSeed = pHash(Math.floor(x / 3), Math.floor(y / 3), Math.max(1, Math.floor(size / 3)));
      if (fSeed > 0.9972) {
        r -= 14;
        g -= 11;
        b -= 8;
      } else if (fSeed < 0.0024) {
        r += 6;
        g -= 3.5;
        b -= 2.5;
      }

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      // Soft organic epidermal micro-height (0..1)
      const hVal = 0.5 + (skinMicro - 0.5) * 0.24 - poreMask * 0.22 + (grain - 0.5) * 0.04;
      heights[y * size + x] = hVal;

      // Silky epidermis roughness (0.42 - 0.57) in G channel; palm adds matte offset in shader
      const roughVal =
        0.46 + (pores - 0.5) * 0.11 + (broad - 0.5) * 0.07 + (skinMicro - 0.5) * 0.05 + (grain - 0.5) * 0.02;
      const rByte = Math.max(98, Math.min(168, Math.round(roughVal * 255)));
      const hByte = Math.max(0, Math.min(255, Math.round(hVal * 255)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = hByte;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heights, size, 1.35);

  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 1, 1),
    normal: configureTexture(normalCanvas, false, maxAniso, 1, 1),
    roughness: configureTexture(roughCanvas, false, maxAniso, 1, 1),
  };
}

function generateNailMaps(maxAniso: number) {
  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);
  const heights = new Float32Array(size * size);

  // Natural pink-coral translucent nail bed matching hand tone
  const bedGrad = ctx.createLinearGradient(0, size, 0, 0);
  bedGrad.addColorStop(0.0, '#c07e6c');
  bedGrad.addColorStop(0.09, '#cf8e7b');
  bedGrad.addColorStop(0.35, '#da9785');
  bedGrad.addColorStop(0.76, '#d99886');
  bedGrad.addColorStop(0.88, '#e0b8a8');
  bedGrad.addColorStop(1.0, '#e8d7ca');
  ctx.fillStyle = bedGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle translucent ivory free edge (natural unpolished nail margin)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(size, 0);
  ctx.lineTo(size, size * 0.19);
  ctx.quadraticCurveTo(size * 0.5, size * 0.105, 0, size * 0.19);
  ctx.closePath();
  const tipGrad = ctx.createLinearGradient(0, size * 0.19, 0, 0);
  tipGrad.addColorStop(0.0, 'rgba(234, 214, 198, 0.0)');
  tipGrad.addColorStop(0.45, 'rgba(236, 218, 204, 0.30)');
  tipGrad.addColorStop(1.0, 'rgba(238, 224, 212, 0.48)');
  ctx.fillStyle = tipGrad;
  ctx.fill();
  ctx.restore();

  // Feathered soft half-moon lunula near proximal cuticle
  const lunulaGrad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.99,
    size * 0.03,
    size * 0.5,
    size * 0.95,
    size * 0.29
  );
  lunulaGrad.addColorStop(0.0, 'rgba(248, 232, 224, 0.68)');
  lunulaGrad.addColorStop(0.52, 'rgba(241, 218, 207, 0.34)');
  lunulaGrad.addColorStop(0.84, 'rgba(230, 196, 184, 0.08)');
  lunulaGrad.addColorStop(1.0, 'rgba(218, 165, 148, 0.0)');
  ctx.fillStyle = lunulaGrad;
  ctx.fillRect(0, size * 0.60, size, size * 0.40);

  // Ultra-fine longitudinal keratin micro-striations & matte cuticle border
  for (let y = 0; y < size; y++) {
    const v = 1 - y / size;
    const cuticleMask = Math.max(0, 1 - v / 0.16);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const ridge =
        Math.sin(u * 96 * Math.PI * 2 + fbm(u * 10, v * 4, 2) * 1.1) * 0.5 + 0.5;
      const grain = hash2(x * 0.8, y * 0.8);
      heights[y * size + x] = 0.5 + (ridge - 0.5) * 0.13 - cuticleMask * 0.24 + (grain - 0.5) * 0.025;

      const roughVal =
        0.19 + cuticleMask * 0.44 + (1 - ridge) * 0.042 + (grain - 0.5) * 0.02;
      const rByte = Math.max(44, Math.min(188, Math.round(roughVal * 255)));
      const idx = (y * size + x) * 4;
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);

  for (let x = 0; x < size; x += 2) {
    const n = hash2(x * 0.7, 3.1) - 0.5;
    ctx.fillStyle =
      n > 0
        ? `rgba(255,245,238,${(n * 0.035).toFixed(3)})`
        : `rgba(140,86,70,${(-n * 0.032).toFixed(3)})`;
    ctx.fillRect(x, 0, 1.5, size);
  }

  // Soft lateral nail-fold shading & subtle dorsal specular center ribbon
  const sideGrad = ctx.createLinearGradient(0, 0, size, 0);
  sideGrad.addColorStop(0.0, 'rgba(104, 60, 48, 0.24)');
  sideGrad.addColorStop(0.14, 'rgba(126, 78, 64, 0.07)');
  sideGrad.addColorStop(0.42, 'rgba(255, 244, 238, 0.07)');
  sideGrad.addColorStop(0.58, 'rgba(255, 244, 238, 0.02)');
  sideGrad.addColorStop(0.86, 'rgba(126, 78, 64, 0.07)');
  sideGrad.addColorStop(1.0, 'rgba(104, 60, 48, 0.24)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, size, size);

  const normalCanvas = heightToNormalCanvas(heights, size, 0.76);
  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 1, 1),
    normal: configureTexture(normalCanvas, false, maxAniso, 1, 1),
    roughness: configureTexture(roughCanvas, false, maxAniso, 1, 1),
  };
}

function generateShadowDisc(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.40)');
  grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.12)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Butter-yellow / soft cream-yellow silk-cotton cambric kameez (tunic) texture.
 * Warm sunlit cream-yellow highlights, delicate slub weave, subtle tonal stitch lines.
 */
function generateKameezTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const warp = Math.sin(u * 320 * Math.PI * 2) * 0.5 + 0.5;
      const weft = Math.sin(v * 340 * Math.PI * 2) * 0.5 + 0.5;
      const weave = ((Math.floor(u * 320) + Math.floor(v * 340)) % 2 === 0 ? warp : weft) * 0.65 + (warp + weft) * 0.175;
      const slubX = fbm(u * 60 + 2.1, v * 8 + 1.3, 3);
      const slubY = fbm(u * 9 + 5.2, v * 58 + 3.4, 3);
      const sheenCloud = fbm(u * 12, v * 12, 4);
      const fuzz = hash2(x * 1.1, y * 1.3);

      // Exact soft butter-yellow / cream-yellow palette from reference
      const lum = (weave - 0.5) * 6 + (slubX - 0.5) * 7 + (slubY - 0.5) * 6 + (sheenCloud - 0.5) * 10 + (fuzz - 0.5) * 3;
      const r = 247 + lum * 0.72;
      const g = 231 + lum * 0.78;
      const b = 171 + lum * 0.85;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(185, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(168, Math.min(248, Math.round(g)));
      aImg.data[idx + 2] = Math.max(115, Math.min(205, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const roughVal = 0.76 - weave * 0.08 + (sheenCloud - 0.5) * 0.08 + (fuzz - 0.5) * 0.03;
      const rByte = Math.max(155, Math.min(230, Math.round(roughVal * 255)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      heights[y * size + x] =
        weave * 0.45 + (slubX - 0.5) * 0.25 + (slubY - 0.5) * 0.22 + (fuzz - 0.5) * 0.08;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heights, size, 1.55);

  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 3, 3),
    normal: configureTexture(normalCanvas, false, maxAniso, 3, 3),
    roughness: configureTexture(roughCanvas, false, maxAniso, 3, 3),
  };
}

/**
 * Rich deep burgundy / wine-maroon flowing georgette palazzo texture.
 * Fine vertical crepe pebble grain with luminous rose-wine fold highlights.
 */
function generatePalazzoTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const crepe = fbm(u * 96 + 4.3, v * 108 + 7.1, 3);
      const grainU = Math.sin(u * 290 * Math.PI * 2 + crepe * 2.4) * 0.5 + 0.5;
      const grainV = Math.sin(v * 310 * Math.PI * 2 + crepe * 2.2) * 0.5 + 0.5;
      const weave = grainU * 0.48 + grainV * 0.52;
      const tonal = fbm(u * 14, v * 6, 4);
      const fuzz = hash2(x * 1.4, y * 1.2);

      // Deep wine-burgundy matching reference image (#741c31 mid)
      const mod = (tonal - 0.5) * 16 + (weave - 0.5) * 5 + (crepe - 0.5) * 9 + (fuzz - 0.5) * 2.5;
      const r = 114 + mod * 0.95;
      const g = 27 + mod * 0.28;
      const b = 48 + mod * 0.44;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(42, Math.min(165, Math.round(r)));
      aImg.data[idx + 1] = Math.max(8, Math.min(58, Math.round(g)));
      aImg.data[idx + 2] = Math.max(18, Math.min(82, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const roughVal = 0.72 - weave * 0.08 + (crepe - 0.5) * 0.1 + (fuzz - 0.5) * 0.03;
      const rByte = Math.max(145, Math.min(220, Math.round(roughVal * 255)));
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      heights[y * size + x] =
        weave * 0.42 + crepe * 0.46 + (fuzz - 0.5) * 0.12;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heights, size, 1.9);

  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 3, 4),
    normal: configureTexture(normalCanvas, false, maxAniso, 3, 4),
    roughness: configureTexture(roughCanvas, false, maxAniso, 3, 4),
  };
}

/**
 * Sheer translucent burgundy chiffon/georgette dupatta texture.
 */
function generateDupattaTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const threadU = Math.sin(u * 360 * Math.PI * 2) * 0.5 + 0.5;
      const threadV = Math.sin(v * 360 * Math.PI * 2) * 0.5 + 0.5;
      const mesh = threadU * 0.5 + threadV * 0.5;
      const drift = fbm(u * 18, v * 10, 3);
      const fuzz = hash2(x * 1.2, y * 1.5);

      const mod = (drift - 0.5) * 14 + (mesh - 0.5) * 6 + (fuzz - 0.5) * 3;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(48, Math.min(176, Math.round(122 + mod)));
      aImg.data[idx + 1] = Math.max(10, Math.min(64, Math.round(30 + mod * 0.3)));
      aImg.data[idx + 2] = Math.max(22, Math.min(92, Math.round(52 + mod * 0.45)));
      aImg.data[idx + 3] = 255;

      heights[y * size + x] = mesh * 0.65 + drift * 0.25 + (fuzz - 0.5) * 0.1;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heights, size, 1.45);

  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 3, 5),
    normal: configureTexture(normalCanvas, false, maxAniso, 3, 5),
  };
}

/**
 * Cream-ivory silk embroidered jutti / khussa brocade texture with delicate gold floral motif.
 */
function generateJuttiTextures(size: number, maxAniso: number) {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const weave =
        (Math.sin(u * 260 * Math.PI * 2) * 0.5 + 0.5) * 0.5 +
        (Math.sin(v * 260 * Math.PI * 2) * 0.5 + 0.5) * 0.5;
      // Repeating delicate gold floral medallion embroidery
      const fu = ((u * 8) % 1) - 0.5;
      const fv = ((v * 8) % 1) - 0.5;
      const rad = Math.hypot(fu, fv);
      const ang = Math.atan2(fv, fu);
      const petal = Math.exp(-Math.pow((rad - 0.24 - Math.cos(ang * 6) * 0.08) / 0.06, 2));
      const dot = Math.exp(-Math.pow(rad / 0.08, 2));
      const goldMask = Math.min(1, Math.max(petal * 0.9, dot * 0.85));

      const baseR = 238 + (weave - 0.5) * 10;
      const baseG = 225 + (weave - 0.5) * 10;
      const baseB = 196 + (weave - 0.5) * 12;

      const r = baseR * (1 - goldMask) + 216 * goldMask;
      const g = baseG * (1 - goldMask) + 183 * goldMask;
      const b = baseB * (1 - goldMask) + 112 * goldMask;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(120, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(105, Math.min(248, Math.round(g)));
      aImg.data[idx + 2] = Math.max(70, Math.min(230, Math.round(b)));
      aImg.data[idx + 3] = 255;

      heights[y * size + x] = weave * 0.28 + goldMask * 0.72;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  const normalCanvas = heightToNormalCanvas(heights, size, 2.2);

  return {
    albedo: configureTexture(albedoCanvas, true, maxAniso, 2, 2),
    normal: configureTexture(normalCanvas, false, maxAniso, 2, 2),
  };
}

export function createProceduralTextureSet(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  anatomicOnly = false
): ProceduralTextureSet {
  // Legacy procedural mannequin materials are never used by the anatomical
  // body. Avoid baking millions of noise samples during its first mount.
  const res = isSoftwareGl || anatomicOnly ? 512 : 1024;
  const flat=(color:string)=>{const c=document.createElement('canvas');c.width=c.height=2;const g=c.getContext('2d')!;g.fillStyle=color;g.fillRect(0,0,2,2);return new THREE.CanvasTexture(c);};
  const unused=anatomicOnly?{albedo:flat('#ffffff'),normal:flat('#8080ff'),roughness:flat('#aaaaaa')}:undefined;
  const skin = unused ?? generateSkinTextures(res, maxAnisotropy);
  const handPalm = unused ?? generatePalmSkinTextures(res, maxAnisotropy);
  const handFinger = unused ?? generateFingerSkinTextures(res, maxAnisotropy);
  const handMicro = unused ?? generateHandMicroSkinTextures(512, maxAnisotropy);
  const tank = generateRibbedTankTextures(res, maxAnisotropy);
  const shorts = generateJerseyShortsTextures(res, maxAnisotropy);
  const kameez = unused ?? generateKameezTextures(res, maxAnisotropy);
  const palazzo = unused ?? generatePalazzoTextures(res, maxAnisotropy);
  const dupatta = generateDupattaTextures(res, maxAnisotropy);
  const jutti = unused ?? generateJuttiTextures(Math.min(512, res), maxAnisotropy);
  const nailMaps = generateNailMaps(maxAnisotropy);
  const shadowDisc = generateShadowDisc();

  return {
    skinAlbedo: skin.albedo,
    skinNormal: skin.normal,
    skinRoughness: skin.roughness,
    handSkinAlbedo: handPalm.albedo,
    handSkinNormal: handPalm.normal,
    handSkinRoughness: handPalm.roughness,
    handPalmAlbedo: handPalm.albedo,
    handPalmNormal: handPalm.normal,
    handPalmRoughness: handPalm.roughness,
    handFingerAlbedo: handFinger.albedo,
    handFingerNormal: handFinger.normal,
    handFingerRoughness: handFinger.roughness,
    handMicroAlbedo: handMicro.albedo,
    handMicroNormal: handMicro.normal,
    handMicroRoughness: handMicro.roughness,
    tankAlbedo: tank.albedo,
    tankNormal: tank.normal,
    tankRoughness: tank.roughness,
    shortsAlbedo: shorts.albedo,
    shortsNormal: shorts.normal,
    shortsRoughness: shorts.roughness,
    kameezAlbedo: kameez.albedo,
    kameezNormal: kameez.normal,
    kameezRoughness: kameez.roughness,
    palazzoAlbedo: palazzo.albedo,
    palazzoNormal: palazzo.normal,
    palazzoRoughness: palazzo.roughness,
    dupattaAlbedo: dupatta.albedo,
    dupattaNormal: dupatta.normal,
    juttiAlbedo: jutti.albedo,
    juttiNormal: jutti.normal,
    nailAlbedo: nailMaps.albedo,
    nailNormal: nailMaps.normal,
    nailRoughness: nailMaps.roughness,
    shadowDisc,
    dispose: () => {
      skin.albedo.dispose();
      skin.normal.dispose();
      skin.roughness.dispose();
      handPalm.albedo.dispose();
      handPalm.normal.dispose();
      handPalm.roughness.dispose();
      handFinger.albedo.dispose();
      handFinger.normal.dispose();
      handFinger.roughness.dispose();
      handMicro.albedo.dispose();
      handMicroNormalDispose(handMicro.normal);
      handMicro.roughness.dispose();
      tank.albedo.dispose();
      tank.normal.dispose();
      tank.roughness.dispose();
      shorts.albedo.dispose();
      shorts.normal.dispose();
      shorts.roughness.dispose();
      kameez.albedo.dispose();
      kameezNormalDispose(kameez.normal);
      kameez.roughness.dispose();
      palazzo.albedo.dispose();
      palazzo.normal.dispose();
      palazzo.roughness.dispose();
      dupatta.albedo.dispose();
      dupatta.normal.dispose();
      jutti.albedo.dispose();
      jutti.normal.dispose();
      nailMaps.albedo.dispose();
      nailMaps.normal.dispose();
      nailMaps.roughness.dispose();
      shadowDisc.dispose();
    },
  };
}

function kameezNormalDispose(tex: THREE.CanvasTexture): void {
  tex.dispose();
}

function handMicroNormalDispose(tex: THREE.CanvasTexture): void {
  tex.dispose();
}
