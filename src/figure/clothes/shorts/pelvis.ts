import { appendWeldedRingCap } from '../../core/caps';
import { ANATOMY } from '../../core/dimensions';
import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext } from '../../core/types';
import { evaluateTorsoPoint } from '../../torso';
import { shortsSkinWeights } from './weights';

export function buildShortsPelvis(ctx: BuildContext, materials: FigureMaterials): void {
  const segT = 76;
  const segV = 32;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];
  const hemWeights: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2;
      const absS = Math.abs(Math.sin(theta));
      // Full boyshort coverage extending cleanly below torso bottom cap (y=0.768) — zero skin gap!
      const yBot = 0.762 + Math.pow(absS, 1.35) * 0.022;
      const y = yBot + (ANATOMY.shortsWaistY - yBot) * v;
      // Tuck waistband cleanly underneath the ribbed tank hem so zero Z-fighting occurs
      const underTankTuck =
        smoothstep(ANATOMY.tankHemY - 0.012, ANATOMY.tankHemY + 0.008, y) * 0.0044;
      const p = evaluateTorsoPoint(y, theta, 0.0068 - underTankTuck, {
        includeClavicles: false,
        clothFolds: false,
      });

      const front = Math.max(0, Math.cos(theta));
      const groinFold =
        Math.sin((y - ANATOMY.crotchY) * 140 + absS * 4.2) *
        0.0005 *
        gauss(y, 0.875, 0.04) *
        front;
      const pz = p.z + Math.cos(theta) * groinFold;
      const px = p.x + Math.sin(theta) * groinFold;

      pos.push(px, y, pz);
      uv.push(u, (y - ANATOMY.shortsHemY) / 0.25);

      const underTankAO = 1.0 - 0.18 * smoothstep(ANATOMY.tankHemY - 0.015, ANATOMY.shortsWaistY, y);
      const seamAO = 1.0 - 0.055 * gauss(Math.sin(theta), 0, 0.045);
      const sideAO = 1.0 - 0.055 * Math.pow(absS, 1.8);
      const ao = underTankAO * seamAO * sideAO;
      col.push(ao, ao, ao);

      pushSkinWeight4(sIdx, sWgt, shortsSkinWeights(ctx.boneIdx, y, p.x));
      hemWeights.push(0.28 + 0.42 * gauss(v, 0.45, 0.30));
    }
  }

  const row = segT + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let it = 0; it < segT; it++) {
      const a = iv * row + it;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }

  // Solid fitted bottom gusset cap closing the crotch area cleanly with zero skin wedge showing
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
    domeHeight: 0.004,
    radialRings: 2,
    colorTint: [0.78, 0.78, 0.78],
    replaceColor: true,
    fixedUV: [0.5, 0.5],
    uvRadius: 0.04,
  });

  const geo = finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT });
  ctx.attachSkinned('ShortsPelvis', geo, materials.shorts, { kind: 'shorts' });
}
