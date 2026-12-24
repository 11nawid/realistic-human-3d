import { appendWeldedRingCap, ensureTriangleRangeWinding } from '../core/caps';
import { ANATOMY } from '../core/dimensions';
import type { FigureMaterials } from '../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  skinTint,
  smoothstep,
} from '../core/math';
import type { BuildContext } from '../core/types';
import { chestSkinWarmth } from './chest';
import { evaluateTorsoPoint } from './profile';

export { evaluateTorsoPoint } from './profile';

export function torsoSkinWeights(
  boneIdx: Record<string, number>,
  y: number,
  x: number
): Array<[number, number]> {
  const wHipsBase = 1 - smoothstep(0.90, 1.05, y);
  const wSpine = smoothstep(0.90, 1.05, y) * (1 - smoothstep(1.10, 1.24, y));
  const wChest = smoothstep(1.10, 1.24, y) * (1 - smoothstep(1.39, 1.445, y));
  const wNeck = smoothstep(1.39, 1.445, y);

  // Smoothly blend lower pelvis/glutes into left & right hip bones so walking/posing never tears or leaves gaps
  const legFollow = (1 - smoothstep(0.768, 0.875, y)) * 0.42;
  const wHips = wHipsBase * (1 - legFollow);
  const leftFrac = smoothstep(-0.04, 0.04, x);
  const wLeftHip = wHipsBase * legFollow * leftFrac;
  const wRightHip = wHipsBase * legFollow * (1 - leftFrac);

  const absX = Math.abs(x);
  const isLeft = x >= 0;
  const wClav =
    smoothstep(0.06, 0.145, absX) *
    smoothstep(1.31, 1.385, y) *
    (1 - smoothstep(1.41, 1.44, y)) *
    0.45;

  const entries: Array<[number, number]> = [
    [boneIdx.hips, wHips],
    [boneIdx.spine, wSpine],
    [boneIdx.chest, Math.max(0, wChest - wClav)],
    [boneIdx.neck, wNeck],
  ];
  if (wLeftHip > 0.004) entries.push([boneIdx.leftHip, wLeftHip]);
  if (wRightHip > 0.004) entries.push([boneIdx.rightHip, wRightHip]);
  if (wClav > 0.005) {
    entries.push([isLeft ? boneIdx.leftClavicle : boneIdx.rightClavicle, wClav]);
  }
  return entries;
}

export function buildTorso(ctx: BuildContext, materials: FigureMaterials): void {
  const segY = 76;
  const segT = 104;
  // Extends continuously down through the pelvis & glutes (y=0.768) to tuck smoothly between upper thighs — ZERO gap or shelf!
  const yMin = 0.768;
  const yMax = ANATOMY.neckCutY;

  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    const y = yMin + (yMax - yMin) * v;
    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2 + Math.PI;
      const p = evaluateTorsoPoint(y, theta, 0, { includeClavicles: true, clothFolds: false });
      pos.push(p.x, p.y, p.z);
      uv.push(u, v * 1.4);

      const front = Math.max(0, Math.cos(theta));
      const back = Math.max(0, -Math.cos(theta));
      const absS = Math.abs(Math.sin(theta));
      const warmth =
        chestSkinWarmth(y, front) +
        gauss(y, 0.858, 0.068) * back * 0.025 +
        gauss(y, 0.988, 0.015) * gauss(absS, 0, 0.06) * front * -0.025;
      const infraAO = 1.0 - 0.055 * gauss(y, 1.140, 0.020) * gauss(absS, 0.42, 0.25) * front;
      const cleftAO = 1.0 - 0.082 * gauss(absS, 0, 0.12) * gauss(y, 0.852, 0.080) * back;
      const subGluteAO = 1.0 - 0.014 * (1 - smoothstep(0.768, 0.822, y)) * back;
      const neckShadow =
        1.0 -
        0.055 * gauss(y, 1.40, 0.020) * (1 - front * 0.5) -
        0.04 * smoothstep(1.465, 1.49, y);
      const [cr, cg, cb] = skinTint(
        warmth,
        -warmth * 0.35,
        -warmth * 0.45,
        neckShadow * infraAO * cleftAO * subGluteAO
      );
      col.push(cr, cg, cb);

      pushSkinWeight4(sIdx, sWgt, torsoSkinWeights(ctx.boneIdx, y, p.x));
    }
  }

  const row = segT + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let it = 0; it < segT; it++) {
      const a = iy * row + it;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }

  ensureTriangleRangeWinding(pos, idx, 0, idx.length, (ax, _ay, az, nx, _ny, nz) => {
    return ax * nx + az * nz;
  });

  // Solid rounded pelvic base cap (warm skin tone, gently arched between inner thighs — zero flat dark bar!)
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: 0,
    segCount: segT,
    outwardDir: [0, -1, 0],
    domeHeight: 0.012,
    radialRings: 3,
    colorTint: [0.93, 0.72, 0.62],
    replaceColor: true,
    fixedUV: [0.5, 0.5],
    uvRadius: 0.025,
  });

  // The live portrait collar supplies this opening. No overlapping neck cap.
  const geo=finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segY, segT });
  // Match the analytic neck normal on both sides of the shared rim.
  const normals=geo.getAttribute('normal');
  for(let it=0;it<=segT;it++){
    const a=it/segT*Math.PI*2+Math.PI;
    const p=evaluateTorsoPoint(yMax,a,0,{includeClavicles:true});
    const q=evaluateTorsoPoint(yMax,a+.001,0,{includeClavicles:true});
    const r=evaluateTorsoPoint(yMax-.001,a,0,{includeClavicles:true});
    const ax=q.x-p.x,az=q.z-p.z,bx=p.x-r.x,by=.001,bz=p.z-r.z;
    const nx=-az*by,ny=az*bx-ax*bz,nz=ax*by,mag=Math.hypot(nx,ny,nz)||1;
    normals.setXYZ(segY*row+it,nx/mag,ny/mag,nz/mag);
  }
  normals.needsUpdate=true;
  ctx.attachSkinned(
    'BodyTorsoNeck',
    geo,
    materials.skin,
    { kind: 'chest' }
  );
}
