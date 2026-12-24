import { ramp, skinMask, skinProfile } from './anatomy.ts';
import type { contactPatch } from './contact';

export const reliefStride = 12;
export type Relief = { height: Float32Array; gain: Float32Array };
type Pose = ReturnType<typeof contactPatch>['pose'];
type Life = [number, number, number, number];
type Tone = [number, number];
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

function light(dx: number, dy: number, fat: number, roughness: number) {
  const nz = 1 / Math.sqrt(1 + dx * dx + dy * dy);
  const key = Math.max(0, (0.68 - 0.41 * dx + 0.59 * dy) * nz);
  const wrap = Math.max(0, (0.76 - 0.27 * dx + 0.34 * dy) * nz);
  const rim = Math.max(0, (0.82 + 0.31 * dx - 0.23 * dy) * nz);
  const reflection = Math.max(0, (0.90 - 0.24 * dx + 0.36 * dy) * nz);
  return 112 * (key + (0.11 + fat * 0.24) * Math.max(0, wrap - key)) +
    33 * rim + (10 - roughness * 4) * reflection ** (21 - roughness * 8);
}

// A thin material grid carries horizontal displacement and a true height
// displacement. The high-resolution skin stays in its original atlas.
export function createCheekField(pixelWidth: number, pixelHeight: number, density: number, top: number,
  nose: boolean, relief: Relief) {
  const columns = pixelWidth / reliefStride, rows = pixelHeight / reliefStride;
  const step = reliefStride / density, count = columns * rows;
  const width = columns * step, height = rows * step;
  const mask = new Float32Array(count), fat = new Float32Array(count), stiffness = new Float32Array(count);
  const roughness = new Float32Array(count), restX = new Float32Array(count), restY = new Float32Array(count);
  const xMotion = new Float32Array(count), yMotion = new Float32Array(count), depth = new Float32Array(count);
  const near = new Float32Array(count), far = new Float32Array(count), shadow = new Float32Array(count);
  const rgba = new Uint8Array(count * 4);
  const positions: { x: number; y: number; i: number; side: number; orbicularis: number;
    zygomaticus: number; levator: number; buccinator: number; masseter: number; risorius: number }[] = [];
  const g = (t: number) => Math.exp(-t * t);
  for (let row = 1; row < rows - 1; row++) {
    for (let col = 1; col < columns - 1; col++) {
      const x = (col + 0.5) * step - 4, y = (row + 0.5) * step + top;
      const i = row * columns + col, a = Math.abs(x);
      restX[i] = (relief.height[i + 1] - relief.height[i - 1]) / (2 * step);
      restY[i] = (relief.height[i + columns] - relief.height[i - columns]) / (2 * step);
      const pin = skinMask(x, y, nose);
      if (pin < 0.008) continue;
      const skin = skinProfile(x, y);
      mask[i] = pin;
      fat[i] = skin.fat;
      stiffness[i] = skin.attachments;
      roughness[i] = skin.roughness;
      // Orbital and mimetic pulls are weighted by their underlying fiber paths.
      // The feature mask also acts as a Dirichlet boundary for these drives.
      const cheek = ramp(0.1, 1.13, y) * ramp(4.96, 3.84, y) * ramp(0.72, 1.54, a);
      positions.push({ x, y, i, side: x < 0 ? 0 : 1,
        orbicularis: (0.54 * skin.soof + 0.46 * skin.rim) * cheek,
        zygomaticus: g((y - 3.6 + 1.04 * (a - 1.42)) / 0.79) * g((a - 2.02) / 0.99) * cheek,
        levator: g((a - 1.58 - 0.18 * (y - 2.07)) / 0.47) * g((y - 2.08) / 0.94) * cheek,
        buccinator: skin.buccal * cheek,
        masseter: skin.masseter * cheek,
        risorius: g((y - 3.63 - 0.12 * (a - 2)) / 0.54) * g((a - 2.33) / 0.69) * cheek });
    }
  }
  for (let i = 0; i < count; i++) rgba.set([128, 128, 128, 0], i * 4);
  const motionCode = 560; // ±0.227 facial units with a neutral code of 128.
  const lightCode = 4; // Four codes per grayscale level.
  const range = { left: columns, right: 0, top: rows, bottom: 0 };

  function update(p: Pose, life: Life, tone: Tone) {
    const [breath, jaw, leftLid, rightLid] = life;
    const c = Math.cos(p.angle), s = Math.sin(p.angle);
    const load = p.depth > 0.00045 || Math.abs(p.sx) + Math.abs(p.sy) > 0.001;
    let displaced = 0, compensation = 0;
    for (const node of positions) {
      const { i, x, y, side, orbicularis, zygomaticus, levator, buccinator, masseter, risorius } = node;
      const pin = mask[i], support = stiffness[i], body = fat[i], sign = side === 0 ? -1 : 1;
      const lid = side === 0 ? leftLid : rightLid, tonic = tone[side];
      const fascia = pin * (0.92 - 0.32 * support);
      xMotion[i] = sign * fascia * (0.025 * lid * orbicularis + 0.014 * tonic * zygomaticus +
        jaw * (0.024 * masseter - 0.012 * risorius));
      yMotion[i] = fascia * (jaw * (0.028 * masseter + 0.033 * buccinator) -
        lid * 0.049 * orbicularis - tonic * (0.028 * zygomaticus + 0.012 * levator) -
        breath * 0.010 * buccinator);
      depth[i] = fascia * (lid * 0.019 * orbicularis + 0.022 * jaw * masseter -
        0.014 * jaw * buccinator + 0.012 * tonic * zygomaticus + 0.008 * breath * buccinator);
      near[i] = far[i] = shadow[i] = 0;
      if (!load) continue;

      const dx = x - p.x, dy = y - p.y;
      if (Math.abs(dx) > 2.2 || Math.abs(dy) > 2.2 || x * p.x < -0.16) continue;
      const u = (dx * c + dy * s) / p.width;
      const v = (dy * c - dx * s) / p.height;
      const r = u * u + v * v;
      const k = Math.exp(-r);
      const squeeze = p.pinch;
      const separation = p.span / p.width;
      const padWidth = 0.50 + 0.15 * body;
      const paired = squeeze > 0.005 ? 0.72 * (
        Math.exp(-((u - separation) ** 2 / padWidth + v * v / 0.72)) +
        Math.exp(-((u + separation) ** 2 / padWidth + v * v / 0.72))) : 0;
      const mobility = pin * (1 - 0.64 * support) * (0.84 + 0.22 * body);
      near[i] = mobility * ((1 - squeeze) * k + squeeze * paired);
      far[i] = mobility * (Math.exp(-0.38 * r) + squeeze * 0.42 * Math.exp(-1.45 * u * u - 0.92 * v * v) +
        0.21 * body * Math.exp(-0.57 * u * u - 0.34 * v * v));
      displaced += near[i];
      compensation += far[i];

      // Dermal shear spreads along fibers. The two fingertip contacts draw
      // material inward between them and leave the rest of the field anchored.
      const shear = Math.exp(-0.76 * r);
      const lateral = dx * p.depth * 0.49 * k;
      const vertical = dy * p.depth * 0.44 * k;
      const gather = 0.28 * squeeze * u * p.width * Math.exp(-0.7 * u * u - v * v);
      xMotion[i] += mobility * (p.sx * shear + lateral - c * gather);
      yMotion[i] += mobility * (p.sy * shear + vertical - s * gather);
      shadow[i] = 17 * p.depth * near[i];
    }
    const returnVolume = compensation > 0 ? displaced / compensation : 0;
    if (load) {
      let maxStrain = 0.74;
      const n = columns;
      for (const { i } of positions) {
        depth[i] += 1.27 * p.depth * (returnVolume * far[i] - near[i]);
        // Bound the inverse-map Jacobian on both axes before sampling skin.
        // This prevents the high-resolution surface from folding over at anchors.
        const horizontal = Math.max(Math.abs(xMotion[i + 1] - xMotion[i]), Math.abs(xMotion[i] - xMotion[i - 1])) +
          Math.max(Math.abs(xMotion[i + n] - xMotion[i]), Math.abs(xMotion[i] - xMotion[i - n]));
        const vertical = Math.max(Math.abs(yMotion[i + 1] - yMotion[i]), Math.abs(yMotion[i] - yMotion[i - 1])) +
          Math.max(Math.abs(yMotion[i + n] - yMotion[i]), Math.abs(yMotion[i] - yMotion[i - n]));
        maxStrain = Math.max(maxStrain, horizontal / step, vertical / step);
      }
      const strainLimit = 0.74 / maxStrain;
      if (strainLimit < 1) {
        for (const { i } of positions) {
          xMotion[i] *= strainLimit;
          yMotion[i] *= strainLimit;
        }
      }
    }
    range.left = columns;
    range.right = 0;
    range.top = rows;
    range.bottom = 0;
    for (const { i } of positions) {
      const vx = xMotion[i], vy = yMotion[i];
      const jxx = (xMotion[i + 1] - xMotion[i - 1]) / (2 * step);
      const jyx = (yMotion[i + 1] - yMotion[i - 1]) / (2 * step);
      const jxy = (xMotion[i + columns] - xMotion[i - columns]) / (2 * step);
      const jyy = (yMotion[i + columns] - yMotion[i - columns]) / (2 * step);
      const col = i % columns, row = Math.floor(i / columns);
      const sx = clamp(col - vx / step, 1, columns - 2), sy = clamp(row - vy / step, 1, rows - 2);
      const index = Math.floor(sy) * columns + Math.floor(sx);
      const u = sx % 1, v = sy % 1;
      const gx = interpolate(restX, index, u, v), gy = interpolate(restY, index, u, v);
      const dx = gx * (1 - jxx) - gy * jyx + (depth[i + 1] - depth[i - 1]) / (2 * step);
      const dy = gy * (1 - jyy) - gx * jxy + (depth[i + columns] - depth[i - columns]) / (2 * step);
      const lit = relief.gain[i] * (light(dx, dy, fat[i], roughness[i]) - light(gx, gy, fat[i], roughness[i])) -
        shadow[i];
      const off = i * 4;
      rgba[off] = clamp(Math.round(128 + vx * motionCode), 1, 255);
      rgba[off + 1] = clamp(Math.round(128 + vy * motionCode), 1, 255);
      rgba[off + 2] = clamp(Math.round(128 + lit * lightCode), 1, 255);
      const blend = ramp(0.02, 0.24, mask[i]);
      rgba[off + 3] = Math.round(255 * blend);
      // Restrict the CPU raster to nodes with a measurable change.
      if (rgba[off] !== 128 || rgba[off + 1] !== 128 || rgba[off + 2] !== 128) {
        range.left = Math.min(range.left, col);
        range.right = Math.max(range.right, col);
        range.top = Math.min(range.top, row);
        range.bottom = Math.max(range.bottom, row);
      }
    }
  }

  function interpolate(a: Float32Array, index: number, x: number, y: number) {
    const t = a[index] + x * (a[index + 1] - a[index]);
    const b = a[index + columns] + x * (a[index + columns + 1] - a[index + columns]);
    return t + y * (b - t);
  }

  return { rgba, columns, rows, width, height, range, motionCode, lightCode, update };
}
