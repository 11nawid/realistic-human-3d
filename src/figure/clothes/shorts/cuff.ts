import { ANATOMY } from '../../core/dimensions';
import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext, HandSide } from '../../core/types';
import { evaluateLegPoint } from '../../legs/shared/profile';
import { shortsSkinWeights } from './weights';

export function buildShortsCuff(
  ctx: BuildContext,
  materials: FigureMaterials,
  side: HandSide
): void {
  const sign = side === 'left' ? 1 : -1;
  const cSegY = 24;
  const cSegT = 44;
  const cPos: number[] = [];
  const cUv: number[] = [];
  const cCol: number[] = [];
  const cSIdx: number[] = [];
  const cSWgt: number[] = [];
  const cIdx: number[] = [];
  const hemWeights: number[] = [];

  for (let iy = 0; iy <= cSegY; iy++) {
    const v = iy / cSegY;
    const y = ANATOMY.shortsHemY + (0.882 - ANATOMY.shortsHemY) * v;
    for (let it = 0; it <= cSegT; it++) {
      const u = it / cSegT;
      const theta = u * Math.PI * 2;
      const outerMask = Math.max(0, Math.sin(theta) * sign);
      const innerMask = Math.max(0, -Math.sin(theta) * sign);

      const hemRoll = gauss(y, ANATOMY.shortsHemY + 0.006, 0.008) * 0.0010;
      const hipFlare = smoothstep(0.765, 0.855, y) * (0.0024 * outerMask);
      const p = evaluateLegPoint(y, theta, sign, 0.0038 + hemRoll + hipFlare);
      const innerPull = innerMask * smoothstep(0.28, 0.88, v) * 0.014;
      const px = sign > 0 ? Math.max(-0.003, p.x - innerPull) : Math.min(0.003, p.x + innerPull);
      const hemCurveY = (1 - v) * (-0.004 * innerMask + 0.003 * outerMask);

      cPos.push(px, p.y + hemCurveY, p.z);
      cUv.push(u, (y - ANATOMY.shortsHemY) / 0.25);

      const hemAO = 0.86 + 0.14 * smoothstep(0.0, 0.20, v);
      const innerAO = 1.0 - 0.12 * innerMask * smoothstep(0.15, 0.90, v);
      const outerAO = 1.0 - 0.05 * outerMask;
      const ao = hemAO * innerAO * outerAO;
      cCol.push(ao, ao, ao);

      pushSkinWeight4(cSIdx, cSWgt, shortsSkinWeights(ctx.boneIdx, y, p.x, side));
      hemWeights.push(Math.max(0.12, 1.0 - smoothstep(0.0, 0.82, v)));
    }
  }

  const cRow = cSegT + 1;
  for (let iy = 0; iy < cSegY; iy++) {
    for (let it = 0; it < cSegT; it++) {
      const a = iy * cRow + it;
      const b = a + 1;
      const c = a + cRow;
      const d = c + 1;
      cIdx.push(a, b, d, a, d, c);
    }
  }

  const name = `${side}ShortsCuff`;
  const geo = finalizeSkinnedGeometry(cPos, cUv, cCol, cSIdx, cSWgt, cIdx, {
    segV: cSegY,
    segT: cSegT,
  });
  ctx.attachSkinned(name, geo, materials.shorts, { kind: 'shorts', side });
}
