import { ramp } from '../skin/anatomy.ts';
import { headStrides } from './geometry.ts';
const browArch = (t: number, side: number) => (side ? -0.845 : -0.885) -
  (side ? 0.271 : 0.29) * Math.sin(Math.PI * t ** (side ? 1.32 : 1.45)) +
  (side ? 0.067 : 0.088) * t ** 3;


export type Point = [number, number, number];
export type ScalpSample = { point: Point; normal: Point; a: number; b: number; c: number; s: number; t: number };
const tau = 2 * Math.PI;
export const browSides = 5, browRings = 8;
const norm = (out: Point) => {
  const d = 1 / Math.sqrt(Math.max(1e-16, out[0] * out[0] + out[1] * out[1] + out[2] * out[2]));
  out[0] *= d; out[1] *= d; out[2] *= d;
  return out;
};
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const spokes = Array.from({ length: browSides }, (_, i) => [Math.cos(i * tau / browSides), Math.sin(i * tau / browSides)]);
const ringT = Array.from({ length: browRings }, (_, i) => i / (browRings - 1));
export type BrowStrand = { samples: ScalpSample[]; u: number; thickness: number; tone: number; lift: number;
  coarse: number; kind: number; radius: number[]; elevation: number[] };


// Look up the actual head triangle under each part of each strand. This
// follows the brow ridge into the temple in profile, without a floating card.
export function browStrands(vertices: Float32Array, indices: Uint16Array | Uint32Array, side: number) {
  const dir = side === 1 ? -1 : 1;
  // Bin the skin triangles in the same UV space as the groom. Dense
  // root and shaft sampling then touches only the neighboring triangles.
  const bins = new Map<number, [number, number, number][]>();
  const bin = (n: number) => Math.floor(n * 12);
  const key = (x: number, y: number) => 256 * y + x;
  for (let j = 0; j < indices.length; j += 3) {
    const a = indices[j] * headStrides,
      b = indices[j + 1] * headStrides,
      c = indices[j + 2] * headStrides;
    if (
      [a, b, c].every(
        (i) =>
          vertices[i + 6] > 0.42 &&
          dir * vertices[i + 10] > 0.53 &&
          vertices[i + 11] > -1.87 &&
          vertices[i + 11] < -0.26,
      )
    ) {
      const us = [vertices[a + 10], vertices[b + 10], vertices[c + 10]];
      const vs = [vertices[a + 11], vertices[b + 11], vertices[c + 11]];
      const triangle: [number, number, number] = [a, b, c];
      for (let y = bin(Math.min(...vs) - 0.0001); y <= bin(Math.max(...vs) + 0.0001); y++)
        for (let x = bin(Math.min(...us) - 0.0001); x <= bin(Math.max(...us) + 0.0001); x++) {
          const k = key(x, y);
          const list = bins.get(k);
          if (list) list.push(triangle);
          else bins.set(k, [triangle]);
        }
    }
  }
  const sample = (u: number, v: number): ScalpSample | null => {
    const nearby = bins.get(key(bin(u), bin(v)));
    if (!nearby) return null;
    for (const [a, b, c] of nearby) {
      const au = vertices[a + 10],
        av = vertices[a + 11];
      const bu = vertices[b + 10] - au,
        bv = vertices[b + 11] - av;
      const cu = vertices[c + 10] - au,
        cv = vertices[c + 11] - av;
      const det = bu * cv - bv * cu,
        x = u - au,
        y = v - av;
      if (Math.abs(det) < 0.00001) continue;
      const s = (cv * x - cu * y) / det,
        t = (bu * y - bv * x) / det;
      if (s < -0.0001 || t < -0.0001 || s + t > 1.0001) continue;
      const f = (i: number) => vertices[a + i] * (1 - s - t) + vertices[b + i] * s + vertices[c + i] * t;
      return { a, b, c, s, t, point: [f(0), f(1), f(2)], normal: [f(3), f(4), f(5)] };
    }
    return null;
  };
  const rand = (i: number, salt: number) => {
    const k = 13183.17 * Math.sin(21.159 * (i + 1) + 72.149 * side + salt * 195.931);
    return k - Math.floor(k);
  };
  const hairs: BrowStrand[] = [], roots: [number, number][] = [];
  const count = side ? 808 : 832;
  const arch = (t: number) => browArch(t, side);
  for (let i = 0; i < count; i++) {
    const t = (i + rand(i, 1)) / count;
    // The follicle bed has a dense center and soft upper/lower margins.
    // Triangular sampling lets skin show through instead of tracing a hard edge.
    const row = (rand(i, 2) + rand(i, 15) - 1) * 0.98 + 0.049 * Math.sin(27 * t + side);
    const inner = 1 - ramp(0.015, 0.29, t);
    const tail = ramp(0.62, 1, t);
    const mid = arch(t) + 0.012 * Math.sin(19 * t + 0.9 * side) * Math.sin(Math.PI * t);
    const band = (0.177 + 0.112 * Math.sin(Math.PI * t ** 0.76)) * (1 - 0.55 * tail);
    const edgeDensity = 1 - ramp(0.31, 0.95, Math.abs(row));
    const r = rand(i, 8);
    // Tiny, independently placed density gaps and divergent growth groups.
    const density = 0.96 + 0.04 * Math.sin(41 * t + side * 1.7) -
      0.095 * Math.exp(-(((t - (side ? 0.46 : 0.72)) / 0.075) ** 2));
    if (rand(i, 19) > density && Math.abs(row) > 0.20) continue;
    // Maintain the planted envelope. Fill the middle of it with short
    // undergrowth, rather than extending primary fibers into open space.
    const support = 0.49 + 0.18 * (1 - Math.abs(row)) * (1 - 0.43 * tail);
    const kind = i % 8 === 0 || (edgeDensity < 0.70 && r < 0.29) ? 2 : (r < support + 0.17 * (1 - edgeDensity) ? 1 : 0);
    // Offset a small number of pale transitional follicles just outside
    // the main envelope rather than drawing a uniform sharp border.
    const edge = (row < 0 ? -1 : 1) * (kind === 2 ? 0.039 + 0.058 * rand(i, 13) : 0);
    const v = mid + band * row + edge + 0.012 * Math.sin(25 * t + side) * (1 - tail) +
      0.026 * inner + (rand(i, 3) - 0.5) * 0.035;
    const u = (side ? 0.769 : 0.728) + (side ? 2.72 : 2.81) * t + (rand(i, 10) - 0.5) * (0.060 + 0.078 * inner);
    const minimum = kind === 2 ? 0.0125 : kind === 1 ? 0.0148 : 0.0175;
    if (roots.some(([x, y]) => (u - x) ** 2 + (v - y) ** 2 < minimum ** 2)) continue;
    const archSlope = Math.atan2(arch(Math.min(1, t + 0.012)) - arch(Math.max(0, t - 0.012)), 0.063);
    // Follow a continuous field: rise at the medial head, turn diagonally
    // through the body and lay down along the descending outer arch.
    const tuft = 0.095 * Math.sin(54 * t + 4 * row + side) + 0.054 * Math.sin(91 * t - 2.3 * row);
    const convergence = ramp(0.14, 0.48, t) * (1 - 0.58 * tail) * row;
    const fan = 0.71 * archSlope - 1.35 * inner - 0.25 * (1 - inner) * (1 - tail) -
      0.58 * convergence + 0.41 * (rand(i, 4) - 0.5) + tuft;
    const len = (0.201 + 0.153 * Math.sin(Math.PI * t ** 0.71)) *
      (0.59 + 0.63 * rand(i, 5)) * (1 - 0.61 * tail) * (kind === 2 ? 0.50 : kind === 1 ? 0.67 : 0.95);
    const turn = 0.065 + 0.48 * inner + 0.31 * convergence + 0.26 * (rand(i, 6) - 0.5);
    const bend = 0.083 * Math.sin(41 * t + side) + 0.11 * (rand(i, 0) - 0.5);
    const samples: ScalpSample[] = [];
    // Integrate a curved growth vector through the existing skin UVs.
    let x = u, y = v;
    for (let j = 0; j < browRings; j++) {
      const f = (j + 0.5) / (browRings - 1);
      const a = fan + turn * Math.sin(1.48 * f) + bend * f * f;
      const s = sample(dir * x, y);
      if (!s) break;
      samples.push(s);
      const step = len / (browRings - 1);
      x += step * Math.cos(a);
      y += step * Math.sin(a);
    }
    if (samples.length !== browRings) continue;
    roots.push([u, v]);
    // Head units are about 20 mm. Keep primary shafts below ~0.15 mm
    // diameter so the silhouette does not read as pencil hatching.
    const thickness = (0.00191 + 0.00164 * rand(i, 7) ** 1.27) * (1 - 0.29 * tail) *
      (kind === 2 ? 0.52 : kind === 1 ? 0.76 : 1);
    const lift = (0.011 + 0.020 * rand(i, 12) + 0.007 * inner) * (1 - 0.48 * tail) * (kind === 2 ? 0.68 : 1);
    const coarse = 0.22 + 0.53 * rand(i, 14);
    hairs.push({
      samples, u, thickness, kind, lift, coarse,
      radius: ringT.map(f => browRadius(f, thickness)),
      elevation: ringT.map(f => browClearance(f, thickness, lift, 0.10 + 0.30 * coarse)),
      tone: 0.103 + 0.103 * rand(i, 11) ** 1.39 + 0.022 * tail + (kind === 2 ? 0.139 : kind === 1 ? 0.026 : 0),
    });
  }
  return hairs;
}

export const browRadius = (f: number, root: number) =>
  root * (0.88 + 0.12 * ramp(0, 0.16, f)) * (1 - 0.989 * f ** 1.67);

export function browClearance(f: number, root: number, height: number, loft = 0.22) {
  // Bury the base, curve the shaft over the skin, then let the fine tip
  // settle back toward its surface instead of holding a parallel gap.
  const arch = Math.sin(Math.PI * (0.94 * f ** 0.77));
  const heel = (height + 1.24 * root) * arch - 1.24 * root * (1 - ramp(0, 0.27, f));
  return heel + height * loft * f * f;
}

// Retain the sample API used by feature inspection.
export function browFiber(sample: ScalpSample, f: number, c: number, thickness: number, lift: number, tx = 1, ty = 0): Point {
  const normal = norm([...sample.normal]);
  const axis = norm([tx, ty, -(normal[0] * tx + normal[1] * ty) / Math.max(0.3, normal[2])]);
  const bin = norm(cross(normal, axis)), n = cross(axis, bin);
  const [cos, sin] = spokes[c];
  const r = browRadius(f, thickness), h = browClearance(f, thickness, 0.020);
  return sample.point.map((p, d) => p + normal[d] * h + r * (bin[d] * cos + n[d] * sin) + lift * (d === 1 ? 0.86 : 0)) as Point;
}

// Reused across the serial feature update. No per-ring array allocations
// are needed for the smoothing pass or the transported tube frame.
const points = () => Array.from({ length: browRings }, (): Point => [0, 0, 0]);
const centers = points(), normals = points(), surface = points(), groomed = points();
const tangent: Point = [0, 0, 0], rail: Point = [0, 0, 0], top: Point = [0, 0, 0];
function crossInto(out: Point, a: Point, b: Point) {
  out[0] = a[1] * b[2] - a[2] * b[1];
  out[1] = a[2] * b[0] - a[0] * b[2];
  out[2] = a[0] * b[1] - a[1] * b[0];
}
export function poseBrow(vertices: Float32Array, first: number, hair: BrowStrand, sway: number) {
  const { samples, radius, elevation } = hair;
  let rootX = 0, rootY = 0, rootZ = 0;
  for (let j = 0; j < browRings; j++) {
    const { a, b, c, s, t, normal } = samples[j], f = ringT[j];
    const ux = vertices[b] - vertices[a], uy = vertices[b + 1] - vertices[a + 1], uz = vertices[b + 2] - vertices[a + 2];
    const vx = vertices[c] - vertices[a], vy = vertices[c + 1] - vertices[a + 1], vz = vertices[c + 2] - vertices[a + 2];
    const n = normals[j];
    // Skin normals are already area-weighted over the posed mesh. Their
    // interpolation is continuous across triangle edges, unlike a face normal.
    const w = 1 - s - t;
    for (let d = 0; d < 3; d++) {
      const k = d + 3;
      n[d] = 0.10 * normal[d] + 0.90 * (vertices[a + k] * w + vertices[b + k] * s + vertices[c + k] * t);
    }
    norm(n);
    const point = surface[j];
    point[0] = vertices[a] + s * ux + t * vx;
    point[1] = vertices[a + 1] + s * uy + t * vy;
    point[2] = vertices[a + 2] + s * uz + t * vz;
    const slide = sway * 0.25 * f * f;
    const h = elevation[j];
    const x = point[0] + n[0] * h, y = point[1] + n[1] * h, z = point[2] + n[2] * h;
    if (j <= 1) {
      const sign = j ? 1 : -1;
      rootX += sign * x; rootY += sign * y; rootZ += sign * z;
    }
    const center = centers[j];
    center[0] = x; center[1] = y + slide; center[2] = z - slide * n[1] / Math.max(0.42, n[2]);
  }
  // Relax the shaft over the posed skin rather than following each
  // triangle edge. Keep the root fixed and prevent individual rings from
  // dipping back under the skin (the source of some broken strokes).
  for (let j = 0; j < browRings; j++) {
    const p = centers[j], q = groomed[j], n = normals[j], at = surface[j];
    const before = centers[Math.max(0, j - 1)], after = centers[Math.min(browRings - 1, j + 1)];
    const w = j > 0 && j < browRings - 1 ? (j === 1 ? 0.15 : 0.28) : 0;
    for (let d = 0; d < 3; d++) q[d] = p[d] + w * (0.5 * (before[d] + after[d]) - p[d]);
    if (j > 0) {
      const clearance = (q[0] - at[0]) * n[0] + (q[1] - at[1]) * n[1] + (q[2] - at[2]) * n[2];
      const safe = Math.max(0, 1.10 * radius[j] + 0.0016 - clearance);
      for (let d = 0; d < 3; d++) q[d] += safe * n[d];
    }
  }
  for (let j = 0; j < browRings; j++) {
    const f = ringT[j], center = groomed[j], n = normals[j];
    const a = groomed[Math.max(0, j - 1)], b = groomed[Math.min(browRings - 1, j + 1)];
    tangent[0] = j ? b[0] - a[0] : rootX;
    tangent[1] = j ? b[1] - a[1] : rootY;
    tangent[2] = j ? b[2] - a[2] : rootZ;
    const axis = norm(tangent);
    if (!j) {
      crossInto(rail, n, axis);
    } else {
      // Parallel transport avoids twisting each pentagonal cross-section
      // whenever the mesh normal changes from one skin triangle to the next.
      const stretch = dot(rail, axis);
      for (let d = 0; d < 3; d++) rail[d] -= stretch * axis[d];
    }
    const bin = norm(rail);
    crossInto(top, axis, bin);
    const r = radius[j];
    for (let k = 0; k < browSides; k++) {
      const [c, s] = spokes[k], i = first + (j * browSides + k) * headStrides;
      const side = c * r, up = s * r * 0.91;
      for (let d = 0; d < 3; d++) {
        vertices[i + d] = center[d] + bin[d] * side + top[d] * up;
        vertices[i + d + 3] = bin[d] * c + top[d] * s;
      }
      vertices[i + 6] = r; vertices[i + 7] = -1.15; vertices[i + 8] = hair.coarse;
      vertices[i + 9] = hair.tone * (0.92 + 0.10 * ramp(0.0, 0.8, f));
      vertices[i + 10] = f; vertices[i + 11] = 1;
      // Reuse unused tissue channels for the local strand tangent. The
      // shader rotates it with the head, independent of the studio light.
      vertices[i + 12] = axis[0]; vertices[i + 13] = axis[1]; vertices[i + 14] = axis[2];
      vertices[i + 15] = f * (0.43 + hair.coarse * 0.34);
    }
  }
}
