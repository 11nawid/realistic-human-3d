import * as THREE from 'three';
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
import { evaluateArmPoint } from './profile';

export function buildArmMesh(ctx: BuildContext, materials: FigureMaterials, side: HandSide): void {
  const sign = side === 'left' ? 1 : -1;
  const shldPos = new THREE.Vector3();
  ctx.bones[`${side}Shoulder`].getWorldPosition(shldPos);

  const segS = 64;
  const segT = 44;
  const sMin = -0.056;
  const sMax = ANATOMY.upperArmLen + ANATOMY.forearmLen + 0.012;
  const wristY = ANATOMY.upperArmLen + ANATOMY.forearmLen;

  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  for (let is = 0; is <= segS; is++) {
    const v = is / segS;
    const s = sMin + (sMax - sMin) * v;
    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2;
      const p = evaluateArmPoint(s, theta, sign);

      const outer = Math.max(0, Math.sin(theta) * sign);
      const inner = Math.max(0, -Math.sin(theta) * sign);

      // Smooth anatomical forearm pronation across 21 cm from elbow to wrist (zero wrist pinch!)
      const pronate = smoothstep(ANATOMY.upperArmLen + 0.012, wristY - 0.008, s);
      const pAng = sign * (Math.PI * 0.5) * pronate;
      const pca = Math.cos(pAng);
      const psa = Math.sin(pAng);
      const wx = shldPos.x + (p.x * pca + p.z * psa);
      const wy = shldPos.y + p.y;
      const wz = shldPos.z + (-p.x * psa + p.z * pca);
      pos.push(wx, wy, wz);
      uv.push(u, v * 1.4);

      const back = Math.max(0, -Math.cos(theta));
      const elbowWarm = gauss(s, ANATOMY.upperArmLen, 0.036) * back * 0.055;
      const deltoidWarm = gauss(s, 0.028, 0.055) * outer * 0.028;
      // Fade innerAO cleanly to 0 at both shoulder root and wrist seam so joints match torso & hand brightness identically
      const innerAO =
        1.0 -
        0.10 *
          inner *
          smoothstep(-0.005, 0.065, s) *
          (1 - smoothstep(0.18, 0.42, s));
      const [cr, cg, cb] = skinTint(
        elbowWarm + deltoidWarm,
        -elbowWarm * 0.35,
        -elbowWarm * 0.45,
        innerAO
      );
      col.push(cr, cg, cb);

      // Smooth rounded humeral-head blend: medial/top anchored to clavicle/chest, lateral/lower rides smoothly on shoulder
      const wTopAnchor =
        (1 - smoothstep(-0.056, 0.040 + inner * 0.036, s)) * (0.55 + 0.45 * inner);
      const wClav = wTopAnchor * 0.56;
      const wChest = wTopAnchor * 0.44;
      const wShldBase =
        (1 - wTopAnchor) *
        (1 - smoothstep(ANATOMY.upperArmLen - 0.048, ANATOMY.upperArmLen + 0.048, s));
      const wElbow =
        smoothstep(ANATOMY.upperArmLen - 0.048, ANATOMY.upperArmLen + 0.048, s) *
        (1 - smoothstep(wristY - 0.052, wristY - 0.004, s));
      const wWrist = smoothstep(wristY - 0.052, wristY - 0.004, s);

      pushSkinWeight4(sIdx, sWgt, [
        [ctx.boneIdx.chest, wChest],
        [ctx.boneIdx[`${side}Clavicle`], wClav],
        [ctx.boneIdx[`${side}Shoulder`], wShldBase],
        [ctx.boneIdx[`${side}Elbow`], wElbow],
        [ctx.boneIdx[`${side}Wrist`], wWrist],
      ]);
    }
  }

  const row = segT + 1;
  for (let is = 0; is < segS; is++) {
    for (let it = 0; it < segT; it++) {
      const a = is * row + it;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, d, b, a, c, d);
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

  const cTop = ringCentroid(0);
  const cTopNext = ringCentroid(row);
  const cBot = ringCentroid(segS * row);
  const cBotPrev = ringCentroid((segS - 1) * row);

  // Ensure arm wall faces outward away from centerline before adding caps
  const axX = cBot[0] - cTop[0];
  const axY = cBot[1] - cTop[1];
  const axZ = cBot[2] - cTop[2];
  const axLenSq = axX * axX + axY * axY + axZ * axZ || 1;
  ensureTriangleRangeWinding(pos, idx, 0, idx.length, (ax, ay, az, nx, ny, nz) => {
    const t = ((ax - cTop[0]) * axX + (ay - cTop[1]) * axY + (az - cTop[2]) * axZ) / axLenSq;
    return (ax - (cTop[0] + axX * t)) * nx + (ay - (cTop[1] + axY * t)) * ny + (az - (cTop[2] + axZ * t)) * nz;
  });

  // Solid shoulder cap (rounded dome tucked cleanly inside torso in Full view, solid in Arms view)
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: 0,
    segCount: segT,
    outwardDir: [cTop[0] - cTopNext[0], cTop[1] - cTopNext[1], cTop[2] - cTopNext[2]],
    domeHeight: 0.003,
    radialRings: 2,
    colorTint: [0.96, 0.88, 0.85],
    fixedUV: [0.5, 0.5],
    uvRadius: 0.02,
  });

  // Solid wrist end cap (matches forearm skin brightness seamlessly inside hand socket)
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: segS * row,
    segCount: segT,
    outwardDir: [cBot[0] - cBotPrev[0], cBot[1] - cBotPrev[1], cBot[2] - cBotPrev[2]],
    domeHeight: 0.0012,
    radialRings: 2,
    colorTint: [0.98, 0.94, 0.92],
    fixedUV: [0.5, 0.5],
    uvRadius: 0.02,
  });

  ctx.attachSkinned(
    `${side}Arm`,
    finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segS, segT }),
    materials.skin,
    { kind: 'forearm', side }
  );
}
