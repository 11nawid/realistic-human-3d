import type * as THREE from 'three';
import { ANATOMY } from '../../core/dimensions';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext } from '../../core/types';
import { evaluateTorsoPoint } from '../profile';

/**
 * Anatomical sculpting for clavicles, suprasternal notch, SCM tendons, and trachea.
 */
export function applyNeckSculpt(
  y: number,
  s: number,
  absS: number,
  frontMask: number
): { dx: number; dz: number } {
  let dx = 0;
  let dz = 0;

  const clavAngle = 0.014 * absS;
  const clavicle =
    gauss(y - clavAngle, 1.384, 0.011) *
    smoothstep(0.10, 0.22, absS) *
    (1 - smoothstep(0.76, 0.94, absS)) *
    Math.pow(frontMask, 1.3);
  dz += 0.008 * clavicle;

  const notch = gauss(y, 1.392, 0.018) * gauss(absS, 0, 0.20) * frontMask;
  dz -= 0.0055 * notch;

  const scmCenter = 0.18 + (y - 1.395) * 3.8;
  const scm =
    gauss(absS, scmCenter, 0.16) *
    smoothstep(1.395, 1.425, y) *
    (1 - smoothstep(1.475, 1.495, y)) *
    frontMask;
  dz += 0.0044 * scm;
  dx += Math.sign(s) * 0.0022 * scm;

  const trachea = gauss(absS, 0, 0.22) * smoothstep(1.41, 1.435, y) * frontMask;
  dz += 0.002 * trachea;

  return { dx, dz };
}

export function buildNeckCap(ctx: BuildContext, neckCapMat: THREE.Material, segT = 64): void {
  const capPos: number[] = [];
  const capUv: number[] = [];
  const capCol: number[] = [];
  const capSIdx: number[] = [];
  const capSWgt: number[] = [];
  const capIdx: number[] = [];

  const centerY = ANATOMY.neckCutY - 0.004;
  capPos.push(0, centerY, -0.002);
  capUv.push(0.5, 0.5);
  capCol.push(1, 1, 1);
  pushSkinWeight4(capSIdx, capSWgt, [[ctx.boneIdx.neck, 1]]);

  for (let it = 0; it <= segT; it++) {
    const u = it / segT;
    const theta = u * Math.PI * 2;
    const p = evaluateTorsoPoint(ANATOMY.neckCutY, theta, -0.0005, { includeClavicles: true });
    capPos.push(p.x, p.y, p.z);
    capUv.push(0.5 + Math.sin(theta) * 0.5, 0.5 + Math.cos(theta) * 0.5);
    capCol.push(1, 1, 1);
    pushSkinWeight4(capSIdx, capSWgt, [[ctx.boneIdx.neck, 1]]);
  }
  for (let it = 1; it <= segT; it++) {
    capIdx.push(0, it + 1, it);
  }
  ctx.attachSkinned(
    'NeckTruncationCap',
    finalizeSkinnedGeometry(capPos, capUv, capCol, capSIdx, capSWgt, capIdx),
    neckCapMat,
    { kind: 'neck' },
    false
  );
}
