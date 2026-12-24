import { ANATOMY } from '../../core/dimensions';
import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext } from '../../core/types';
import { evaluateTorsoPoint, torsoSkinWeights } from '../../torso';

export const TANK_SEG_T = 80;
export const TANK_SEG_V = 46;

/**
 * Smooth curved top rim defining front scoop neckline, shoulder strap anchors, and U-back.
 */
export function tankTopY(theta: number): number {
  const c = Math.cos(theta);
  const absS = Math.abs(Math.sin(theta));
  const frontScoop = Math.max(0, c);
  const backScoop = Math.max(0, -c);
  const armhole = Math.pow(absS, 2.0);

  let top = 1.305;
  top -= Math.pow(frontScoop, 3.2) * 0.062;
  top -= Math.pow(backScoop, 2.8) * 0.044;
  top -= armhole * 0.078;

  const strapAnchor = gauss(absS, 0.66, 0.21);
  top += strapAnchor * 0.022;
  return top;
}

export function buildTankBodice(ctx: BuildContext, materials: FigureMaterials): void {
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];
  const hemWeights: number[] = [];

  for (let iv = 0; iv <= TANK_SEG_V; iv++) {
    const v = iv / TANK_SEG_V;
    for (let it = 0; it <= TANK_SEG_T; it++) {
      const u = it / TANK_SEG_T;
      const theta = u * Math.PI * 2;
      const yTop = tankTopY(theta);
      const y = ANATOMY.tankHemY + (yTop - ANATOMY.tankHemY) * v;
      const p = evaluateTorsoPoint(y, theta, 0.0130, { includeClavicles: true, clothFolds: false });
      pos.push(p.x, p.y, p.z);
      uv.push(u, (y - ANATOMY.tankHemY) / 0.45);

      const hemAO = 0.84 + 0.16 * smoothstep(ANATOMY.tankHemY, ANATOMY.tankHemY + 0.036, y);
      const underbustAO = 1.0 - 0.18 * gauss(y, 1.148, 0.028) * Math.max(0, Math.cos(theta));
      const foldAO =
        1.0 -
        0.14 * Math.max(0, -Math.sin(y * 125 + Math.sin(theta * 2) * 0.9)) * gauss(y, 1.06, 0.055);
      const sideAO = 1.0 - 0.12 * Math.pow(Math.abs(Math.sin(theta)), 1.6);
      const rimAO = 1.0 - 0.06 * smoothstep(0.92, 1.0, v);
      const ao = hemAO * underbustAO * foldAO * sideAO * rimAO;
      col.push(ao, ao, ao);

      pushSkinWeight4(sIdx, sWgt, torsoSkinWeights(ctx.boneIdx, y, p.x));

      // Highest cloth freedom at bottom hem & lower waist, pinned near stitched neckline/armholes
      const hemFree = 1.0 - smoothstep(0.0, 0.48, v);
      const bellyFree = gauss(v, 0.42, 0.25) * 0.65;
      const chestFree = gauss(v, 0.72, 0.18) * 0.45;
      const topPin = 1.0 - smoothstep(0.86, 1.0, v);
      hemWeights.push(Math.max(0.05, Math.min(1.0, (hemFree + bellyFree + chestFree) * topPin)));
    }
  }

  const row = TANK_SEG_T + 1;
  for (let iv = 0; iv < TANK_SEG_V; iv++) {
    for (let it = 0; it < TANK_SEG_T; it++) {
      const a = iv * row + it;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }

  const geo = finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, {
    segV: TANK_SEG_V,
    segT: TANK_SEG_T,
  });
  ctx.attachSkinned('RibbedTankTop', geo, materials.tank, { kind: 'tankTop' });
}
