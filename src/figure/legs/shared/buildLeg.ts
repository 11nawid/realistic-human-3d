import { appendWeldedRingCap, ensureTriangleRangeWinding } from '../../core/caps';
import { ANATOMY } from '../../core/dimensions';
import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  skinTint,
  smoothstep,
} from '../../core/math';
import type { BuildContext, HandSide } from '../../core/types';
import { evaluateLegPoint } from './profile';

export function buildLegMesh(ctx: BuildContext, materials: FigureMaterials, side: HandSide): void {
  const sign = side === 'left' ? 1 : -1;
  const segY = 72;
  const segT = 46;
  const yMin = 0.014;
  const yMax = 0.880;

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
      const theta = u * Math.PI * 2;
      const p = evaluateLegPoint(y, theta, sign, 0);
      pos.push(p.x, p.y, p.z);
      uv.push(u, v * 1.8);

      const front = Math.max(0, Math.cos(theta));
      const inner = Math.max(0, -Math.sin(theta) * sign);
      const kneeWarm = gauss(y, ANATOMY.kneeY + 0.008, 0.055) * Math.pow(front, 1.05) * 0.095;
      const ankleWarm = gauss(y, ANATOMY.ankleY, 0.04) * 0.036;
      // Soft natural subgluteal occlusion — zero harsh seam band at pelvis!
      const subGluteAO = 1.0 - 0.014 * smoothstep(0.78, 0.88, y);
      const innerThighAO = 1.0 - 0.10 * inner * smoothstep(0.46, 0.80, y);
      const kneeHollowAO =
        1.0 -
        0.085 *
          gauss(y, ANATOMY.kneeY - 0.025, 0.022) *
          Math.abs(Math.sin(theta)) *
          front;
      const [cr, cg, cb] = skinTint(
        kneeWarm + ankleWarm,
        -(kneeWarm + ankleWarm) * 0.40,
        -(kneeWarm + ankleWarm) * 0.46,
        subGluteAO * innerThighAO * kneeHollowAO
      );
      col.push(cr, cg, cb);

      const wPelvis = smoothstep(0.785, 0.880, y) * 0.56;
      const wHipBase = smoothstep(ANATOMY.kneeY - 0.045, ANATOMY.kneeY + 0.055, y);
      const wHip = Math.max(0, wHipBase - wPelvis);
      const wKnee = (1 - wHipBase) * smoothstep(ANATOMY.ankleY - 0.02, ANATOMY.ankleY + 0.055, y);
      const wAnkle = 1 - smoothstep(ANATOMY.ankleY - 0.02, ANATOMY.ankleY + 0.055, y);

      pushSkinWeight4(sIdx, sWgt, [
        [ctx.boneIdx.hips, wPelvis],
        [ctx.boneIdx[`${side}Hip`], wHip],
        [ctx.boneIdx[`${side}Knee`], wKnee],
        [ctx.boneIdx[`${side}Ankle`], wAnkle],
      ]);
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

  const ringCentroid = (startVert: number): [number, number, number] => {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let it = 0; it < segT; it++) {
      const vi = (startVert + it) * 3;
      cx += pos[vi];
      cy += pos[vi + 1];
      cz += pos[vi + 2];
    }
    return [cx / segT, cy / segT, cz / segT];
  };
  const cBot = ringCentroid(0);
  const cTop = ringCentroid(segY * row);
  const axX = cTop[0] - cBot[0];
  const axY = cTop[1] - cBot[1];
  const axZ = cTop[2] - cBot[2];
  const axLenSq = axX * axX + axY * axY + axZ * axZ || 1;
  ensureTriangleRangeWinding(pos, idx, 0, idx.length, (ax, ay, az, nx, ny, nz) => {
    const t = ((ax - cBot[0]) * axX + (ay - cBot[1]) * axY + (az - cBot[2]) * axZ) / axLenSq;
    return (ax - (cBot[0] + axX * t)) * nx + (ay - (cBot[1] + axY * t)) * ny + (az - (cBot[2] + axZ * t)) * nz;
  });

  // Solid ankle bottom cap tucked inside foot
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
    domeHeight: 0.002,
    radialRings: 2,
    colorTint: [0.98, 0.92, 0.90],
    fixedUV: [0.5, 0.5],
    uvRadius: 0.02,
  });

  // Solid rounded hip/thigh top dome tucked cleanly inside pelvis
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: segY * row,
    segCount: segT,
    outwardDir: [0, 1, 0],
    domeHeight: 0.014,
    radialRings: 2,
    colorTint: [0.96, 0.88, 0.85],
    fixedUV: [0.5, 0.5],
    uvRadius: 0.02,
  });

  ctx.attachSkinned(
    `${side}Leg`,
    finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segY, segT }),
    materials.skin,
    { kind: 'knee', side }
  );
}
