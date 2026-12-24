import * as THREE from 'three';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return (min + max) * 0.5;
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  const safeDt = Math.max(0, Math.min(dt, 0.1));
  return lerp(current, target, 1 - Math.exp(-lambda * safeDt));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function gauss(x: number, center: number, sigma: number): number {
  const d = (x - center) / sigma;
  return Math.exp(-d * d);
}

export function weldSeamNormals(geo: THREE.BufferGeometry, segV: number, segT: number): void {
  const n = geo.attributes.normal;
  if (!n) return;
  const row = segT + 1;
  for (let iv = 0; iv <= segV; iv++) {
    const i0 = iv * row;
    const i1 = iv * row + segT;
    const nx = n.getX(i0) + n.getX(i1);
    const ny = n.getY(i0) + n.getY(i1);
    const nz = n.getZ(i0) + n.getZ(i1);
    const len = Math.hypot(nx, ny, nz) || 1;
    n.setXYZ(i0, nx / len, ny / len, nz / len);
    n.setXYZ(i1, nx / len, ny / len, nz / len);
  }
  n.needsUpdate = true;
}

export function pushSkinWeight4(
  skinIndices: number[],
  skinWeights: number[],
  entries: Array<[number, number]>
): void {
  const filtered = entries
    .filter(([, w]) => w > 0.0005)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  if (filtered.length === 0) {
    skinIndices.push(0, 0, 0, 0);
    skinWeights.push(1, 0, 0, 0);
    return;
  }
  const sum = filtered.reduce((acc, [, w]) => acc + w, 0) || 1;
  for (let i = 0; i < 4; i++) {
    if (i < filtered.length) {
      skinIndices.push(filtered[i][0]);
      skinWeights.push(filtered[i][1] / sum);
    } else {
      skinIndices.push(0);
      skinWeights.push(0);
    }
  }
}

export function finalizeSkinnedGeometry(
  positions: number[],
  uvs: number[],
  colors: number[],
  skinIndices: number[],
  skinWeights: number[],
  indices: number[],
  seamSegs?: { segV: number; segT: number }
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if (seamSegs) {
    weldSeamNormals(geo, seamSegs.segV, seamSegs.segT);
  }
  return geo;
}

/**
 * Computes anatomical vertex color tint for bare skin (rosy joints, subtle AO hollows).
 */
export function skinTint(
  rBoost: number,
  gShift: number,
  bShift: number,
  ao = 1.0
): [number, number, number] {
  return [
    Math.max(0.45, Math.min(1.08, (1.0 + rBoost) * ao)),
    Math.max(0.40, Math.min(1.05, (1.0 + gShift) * ao)),
    Math.max(0.38, Math.min(1.04, (1.0 + bShift) * ao)),
  ];
}

export function sampleStop<T extends { y: number }>(
  stops: T[],
  y: number
): { a: T; b: T; t: number } {
  if (y <= stops[0].y) return { a: stops[0], b: stops[0], t: 0 };
  const last = stops[stops.length - 1];
  if (y >= last.y) return { a: last, b: last, t: 0 };
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (y >= a.y && y <= b.y) {
      const linearT = (y - a.y) / (b.y - a.y);
      const t = linearT * linearT * (3 - 2 * linearT);
      return { a, b, t };
    }
  }
  return { a: last, b: last, t: 0 };
}

/**
 * Evaluates a smooth C1 Catmull-Rom spline through 4 control values (zero flat shelves at stops).
 */
export function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * Returns 4 clamped neighboring stops and normalized linear parameter t for C1 Catmull-Rom evaluation.
 */
export function sampleStopCatmullRom<T extends { y: number }>(
  stops: T[],
  y: number
): { p0: T; p1: T; p2: T; p3: T; t: number } {
  const n = stops.length;
  if (y <= stops[0].y) return { p0: stops[0], p1: stops[0], p2: stops[0], p3: stops[0], t: 0 };
  if (y >= stops[n - 1].y) {
    const last = stops[n - 1];
    return { p0: last, p1: last, p2: last, p3: last, t: 0 };
  }
  for (let i = 0; i < n - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (y >= a.y && y <= b.y) {
      const t = (y - a.y) / Math.max(1e-6, b.y - a.y);
      return {
        p0: stops[Math.max(0, i - 1)],
        p1: a,
        p2: b,
        p3: stops[Math.min(n - 1, i + 2)],
        t,
      };
    }
  }
  const last = stops[n - 1];
  return { p0: last, p1: last, p2: last, p3: last, t: 0 };
}

