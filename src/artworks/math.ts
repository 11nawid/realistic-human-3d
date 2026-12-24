export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Normalized 4x4 Bayer ordered-dither threshold in (0, 1). */
export function bayerThreshold(x: number, y: number): number {
  const ix = ((Math.floor(x) % 4) + 4) % 4;
  const iy = ((Math.floor(y) % 4) + 4) % 4;
  return (BAYER_4X4[iy * 4 + ix] + 0.5) / 16;
}

/** Deterministic pseudo-random hash in [0, 1). */
export function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/** Smooth 2D value noise in [0, 1]. */
export function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

/** Divergence-free 2D curl-like flow direction vector. */
export function curlNoise2D(x: number, y: number, t: number): Vec2 {
  const eps = 0.08;
  const n1 = valueNoise2D(x, y + eps + t * 0.18);
  const n2 = valueNoise2D(x, y - eps + t * 0.18);
  const n3 = valueNoise2D(x + eps + t * 0.12, y);
  const n4 = valueNoise2D(x - eps + t * 0.12, y);
  const dx = (n1 - n2) / (2 * eps);
  const dy = -(n3 - n4) / (2 * eps);
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

/** Fits source aspect ratio cleanly inside destination rect with padding fraction. */
export function fitContainRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  paddingFraction = 0.04,
): Rect {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const padX = dstW * paddingFraction;
  const padY = dstH * paddingFraction;
  const availW = Math.max(1, dstW - padX * 2);
  const availH = Math.max(1, dstH - padY * 2);
  const scale = Math.min(availW / safeSrcW, availH / safeSrcH);
  const w = safeSrcW * scale;
  const h = safeSrcH * scale;
  return {
    x: (dstW - w) / 2,
    y: (dstH - h) / 2,
    w,
    h,
  };
}

/** Computes radial pointer force vector (positive strength attracts, negative repels). */
export function radialForce(
  px: number,
  py: number,
  mx: number,
  my: number,
  radius: number,
  strength: number,
): Vec2 {
  const dx = mx - px;
  const dy = my - py;
  const distSq = dx * dx + dy * dy;
  if (distSq === 0 || distSq > radius * radius) {
    return { x: 0, y: 0 };
  }
  const dist = Math.sqrt(distSq);
  const falloff = 1 - dist / radius;
  const mag = falloff * falloff * strength;
  return {
    x: (dx / dist) * mag,
    y: (dy / dist) * mag,
  };
}

/** Expanding damped ring wave displacement caused by clicks. */
export function pulseWaveOffset(
  dist: number,
  age: number,
  speed = 460,
  width = 85,
  amp = 22,
): number {
  if (age < 0 || age > 3.2) return 0;
  const waveRadius = age * speed;
  const delta = dist - waveRadius;
  if (Math.abs(delta) > width) return 0;
  const env = Math.exp(-age * 1.45);
  const band = Math.cos((delta / width) * Math.PI * 0.5);
  return band * band * env * amp;
}

/** Wrap-around index stepping for keyboard gallery cycling. */
export function nextIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return 0;
  return (((current + delta) % total) + total) % total;
}

const BAYER_8X8 = [
   0, 32,  8, 40,  2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44,  4, 36, 14, 46,  6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
   3, 35, 11, 43,  1, 33,  9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47,  7, 39, 13, 45,  5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];

/** Normalized 8x8 Bayer ordered-dither threshold in (0, 1) for crisp museum halftones. */
export function bayer8Threshold(x: number, y: number): number {
  const ix = ((x | 0) & 7);
  const iy = ((y | 0) & 7);
  return (BAYER_8X8[(iy << 3) | ix] + 0.5) / 64;
}

/** 3-octave fractional Brownian motion value noise in [0, 1]. */
export function fbm2D(x: number, y: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / (norm || 1);
}

/** Classic Chladni acoustic resonance standing-wave amplitude in [-2, 2]. */
export function chladni(x: number, y: number, n: number, m: number): number {
  const pi = Math.PI;
  return (
    Math.cos(n * pi * x) * Math.cos(m * pi * y) -
    Math.cos(m * pi * x) * Math.cos(n * pi * y)
  );
}
