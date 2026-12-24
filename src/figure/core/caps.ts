import { pushSkinWeight4 } from './math';

export interface RingCapOptions {
  pos: number[];
  uv: number[];
  col: number[];
  sIdx: number[];
  sWgt: number[];
  idx: number[];
  /** Starting vertex index of the boundary ring in pos/uv/col/sIdx/sWgt */
  ringStart: number;
  /** Number of segments around the ring (ring has segCount + 1 vertices; last wraps to 0) */
  segCount: number;
  /** Desired outward normal direction (winding is guaranteed to face along this vector) */
  outwardDir: [number, number, number];
  /** Optional rounded dome bulge along outward normal (meters) */
  domeHeight?: number;
  /** Number of radial rings from rim to center apex (1 = flat fan, 2-3 = rounded dome) */
  radialRings?: number;
  /** Solid RGB multiplier (or replacement color when replaceColor=true) */
  colorTint?: [number, number, number];
  /** When true, cap uses colorTint directly instead of multiplying rim vertex color */
  replaceColor?: boolean;
  /** Neutral UV anchor for solid cap surface so directional skin textures never streak */
  fixedUV?: [number, number];
  /** UV radius spread around fixedUV (default 0.04) */
  uvRadius?: number;
}

/**
 * Seals an open lofted mesh boundary ring with a watertight, vertex-duplicated solid end-cap.
 *
 * Duplicating the rim vertices (exact same positions and skin weights) achieves two critical
 * invariants:
 *  1. Zero crack or gap can ever open between wall and cap during skeletal animation.
 *  2. Outer tube normals remain smooth and uncontaminated by the cap face normals.
 *
 * Every cap triangle is individually checked against `outwardDir` so it can never face inward.
 */
export function appendWeldedRingCap(opts: RingCapOptions): void {
  const {
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart,
    segCount,
    domeHeight = 0,
    radialRings = domeHeight > 0.0005 ? 2 : 1,
    colorTint = [1, 1, 1],
    replaceColor = false,
    fixedUV,
    uvRadius = 0.035,
  } = opts;

  if (segCount < 3) return;

  const dirLen = Math.hypot(opts.outwardDir[0], opts.outwardDir[1], opts.outwardDir[2]) || 1;
  const ox = opts.outwardDir[0] / dirLen;
  const oy = opts.outwardDir[1] / dirLen;
  const oz = opts.outwardDir[2] / dirLen;

  // Gather rim data, centroid, and averaged bone weights
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let avgU = 0;
  let avgV = 0;
  let avgR = 0;
  let avgG = 0;
  let avgB = 0;
  const weightAccum = new Map<number, number>();

  interface RimSample {
    x: number;
    y: number;
    z: number;
    u: number;
    v: number;
    r: number;
    g: number;
    b: number;
    si: [number, number, number, number];
    sw: [number, number, number, number];
  }
  const rim: RimSample[] = [];

  for (let i = 0; i < segCount; i++) {
    const vi = ringStart + i;
    const x = pos[vi * 3];
    const y = pos[vi * 3 + 1];
    const z = pos[vi * 3 + 2];
    const u = uv[vi * 2];
    const v = uv[vi * 2 + 1];
    const r = col[vi * 3];
    const g = col[vi * 3 + 1];
    const b = col[vi * 3 + 2];
    const si: [number, number, number, number] = [
      sIdx[vi * 4],
      sIdx[vi * 4 + 1],
      sIdx[vi * 4 + 2],
      sIdx[vi * 4 + 3],
    ];
    const sw: [number, number, number, number] = [
      sWgt[vi * 4],
      sWgt[vi * 4 + 1],
      sWgt[vi * 4 + 2],
      sWgt[vi * 4 + 3],
    ];

    cx += x;
    cy += y;
    cz += z;
    avgU += u;
    avgV += v;
    avgR += r;
    avgG += g;
    avgB += b;
    for (let k = 0; k < 4; k++) {
      if (sw[k] > 0.0005) {
        weightAccum.set(si[k], (weightAccum.get(si[k]) ?? 0) + sw[k]);
      }
    }
    rim.push({ x, y, z, u, v, r, g, b, si, sw });
  }

  const inv = 1 / segCount;
  cx *= inv;
  cy *= inv;
  cz *= inv;
  avgU *= inv;
  avgV *= inv;
  avgR *= inv;
  avgG *= inv;
  avgB *= inv;

  const centerWeightEntries: Array<[number, number]> = [];
  for (const [bIdx, w] of weightAccum.entries()) {
    centerWeightEntries.push([bIdx, w * inv]);
  }
  const cUV0 = fixedUV ? fixedUV[0] : avgU;
  const cUV1 = fixedUV ? fixedUV[1] : avgV;

  const pushTriOutward = (a: number, b: number, c: number): void => {
    const ax = pos[a * 3];
    const ay = pos[a * 3 + 1];
    const az = pos[a * 3 + 2];
    const e1x = pos[b * 3] - ax;
    const e1y = pos[b * 3 + 1] - ay;
    const e1z = pos[b * 3 + 2] - az;
    const e2x = pos[c * 3] - ax;
    const e2y = pos[c * 3 + 1] - ay;
    const e2z = pos[c * 3 + 2] - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    if (nx * ox + ny * oy + nz * oz >= 0) {
      idx.push(a, b, c);
    } else {
      idx.push(a, c, b);
    }
  };

  const ringStarts: number[] = [];
  const rings = Math.max(1, radialRings);

  for (let ir = 0; ir < rings; ir++) {
    const t = ir / rings; // 0 = outer boundary rim, approaching 1 at center
    const radialScale = 1 - t; // 1 -> near 0
    // Smooth elliptical dome rise so cuts/tips read solid and fleshy
    const lift = domeHeight * Math.sqrt(Math.max(0, 1 - radialScale * radialScale));
    const startIdx = pos.length / 3;
    ringStarts.push(startIdx);

    for (let i = 0; i < segCount; i++) {
      const s = rim[i];
      const px = ir === 0 ? s.x : cx + (s.x - cx) * radialScale + ox * lift;
      const py = ir === 0 ? s.y : cy + (s.y - cy) * radialScale + oy * lift;
      const pz = ir === 0 ? s.z : cz + (s.z - cz) * radialScale + oz * lift;
      pos.push(px, py, pz);

      if (fixedUV) {
        const ang = (i / segCount) * Math.PI * 2;
        uv.push(cUV0 + Math.cos(ang) * uvRadius * radialScale, cUV1 + Math.sin(ang) * uvRadius * radialScale);
      } else {
        uv.push(cUV0 + (s.u - cUV0) * radialScale, cUV1 + (s.v - cUV1) * radialScale);
      }

      if (replaceColor) {
        // Subtle radial shading: slightly richer in center, slightly brighter near rim edge
        const edgeLift = 0.94 + 0.06 * radialScale;
        col.push(colorTint[0] * edgeLift, colorTint[1] * edgeLift, colorTint[2] * edgeLift);
      } else {
        col.push(s.r * colorTint[0], s.g * colorTint[1], s.b * colorTint[2]);
      }

      if (ir === 0) {
        // Exact boundary rim weights prevent any crack during skinning
        sIdx.push(s.si[0], s.si[1], s.si[2], s.si[3]);
        sWgt.push(s.sw[0], s.sw[1], s.sw[2], s.sw[3]);
      } else {
        const blendMap = new Map<number, number>();
        for (let k = 0; k < 4; k++) {
          if (s.sw[k] > 0.0005) {
            blendMap.set(s.si[k], (blendMap.get(s.si[k]) ?? 0) + s.sw[k] * radialScale);
          }
        }
        for (const [bIdx, cw] of centerWeightEntries) {
          blendMap.set(bIdx, (blendMap.get(bIdx) ?? 0) + cw * t);
        }
        pushSkinWeight4(sIdx, sWgt, Array.from(blendMap.entries()));
      }
    }
  }

  // Center apex vertex
  const centerIdx = pos.length / 3;
  pos.push(cx + ox * domeHeight, cy + oy * domeHeight, cz + oz * domeHeight);
  uv.push(cUV0, cUV1);
  if (replaceColor) {
    col.push(colorTint[0] * 0.92, colorTint[1] * 0.92, colorTint[2] * 0.92);
  } else {
    col.push(avgR * colorTint[0] * 0.96, avgG * colorTint[1] * 0.96, avgB * colorTint[2] * 0.96);
  }
  pushSkinWeight4(sIdx, sWgt, centerWeightEntries);

  // Stitch radial quad strips
  for (let ir = 0; ir < rings - 1; ir++) {
    const r0 = ringStarts[ir];
    const r1 = ringStarts[ir + 1];
    for (let i = 0; i < segCount; i++) {
      const next = (i + 1) % segCount;
      const a = r0 + i;
      const b = r0 + next;
      const c = r1 + next;
      const d = r1 + i;
      pushTriOutward(a, b, c);
      pushTriOutward(a, c, d);
    }
  }

  // Stitch inner fan to center apex
  const lastRing = ringStarts[rings - 1];
  for (let i = 0; i < segCount; i++) {
    const next = (i + 1) % segCount;
    pushTriOutward(lastRing + i, lastRing + next, centerIdx);
  }
}

/**
 * Computes the average outward orientation of a lofted tube segment around its ring centroid
 * and flips only the provided wall triangle indices if the tube faces inward.
 * Call this BEFORE appending welded end-caps so cap winding stays untouched.
 */
export function ensureTriangleRangeWinding(
  pos: number[],
  idx: number[],
  startIdx: number,
  endIdx: number,
  sampleFn: (ax: number, ay: number, az: number, nx: number, ny: number, nz: number) => number
): void {
  let score = 0;
  for (let i = startIdx; i < endIdx; i += 3) {
    const a = idx[i];
    const b = idx[i + 1];
    const c = idx[i + 2];
    const ax = pos[a * 3];
    const ay = pos[a * 3 + 1];
    const az = pos[a * 3 + 2];
    const bx = pos[b * 3];
    const by = pos[b * 3 + 1];
    const bz = pos[b * 3 + 2];
    const cx = pos[c * 3];
    const cy = pos[c * 3 + 1];
    const cz = pos[c * 3 + 2];
    const e1x = bx - ax;
    const e1y = by - ay;
    const e1z = bz - az;
    const e2x = cx - ax;
    const e2y = cy - ay;
    const e2z = cz - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    score += sampleFn((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3, nx, ny, nz);
  }
  if (score < 0) {
    for (let i = startIdx; i < endIdx; i += 3) {
      const tmp = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = tmp;
    }
  }
}
