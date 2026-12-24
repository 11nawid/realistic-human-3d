import * as THREE from 'three';
import { ANATOMY } from '../../core/dimensions';
import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext, HandSide } from '../../core/types';
import { evaluateArmPoint } from '../../arms/shared/profile';

/**
 * Builds graceful long bell sleeves with a CLOSED rounded fabric shoulder cap
 * completely enveloping the bare arm shoulder dome from every angle (front, side,
 * back, and top-down), flaring gracefully past the elbow into scalloped cuffs!
 */
export function buildKameezBellSleeve(
  ctx: BuildContext,
  materials: FigureMaterials,
  side: HandSide
): void {
  const sign = side === 'left' ? 1 : -1;
  const shldPos = new THREE.Vector3();
  ctx.bones[`${side}Shoulder`].getWorldPosition(shldPos);

  const segS = 62;
  const segT = 64;
  // Extend ABOVE the humeral head (s = -0.056) closing cleanly to a tiny center apex
  const sMin = -0.056;
  const sMaxBase = ANATOMY.upperArmLen + ANATOMY.forearmLen + 0.015;
  const scallopCount = 9;

  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  for (let is = 0; is <= segS; is++) {
    const v = is / segS;
    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2;

      const scallopPhase = Math.abs(Math.sin(theta * scallopCount * 0.5));
      const scallopDrop = Math.pow(scallopPhase, 0.58) * 0.024;
      const sMax = sMaxBase + scallopDrop;
      const s = sMin + (sMax - sMin) * v;

      // For the upper dome (s < -0.008), generate a smooth closed hemisphere OUTSIDE the bare arm head
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let wx: number;
      let wy: number;
      let wz: number;
      const inner = Math.max(0, -sinT * sign);

      if (s < 0.004) {
        // Hemisphere spanning s = -0.056 (top apex, closed!) to s = +0.004 (sleeve upper arm rim)
        const domeT = Math.max(0, Math.min(1, (s - sMin) / (0.004 - sMin))); // 0 = apex, 1 = rim
        const phi = domeT * Math.PI * 0.5;
        const radX = 0.062 * Math.sin(phi); // strictly OUTSIDE bare arm rx=0.049!
        const radZ = 0.064 * Math.sin(phi); // strictly OUTSIDE bare arm rz=0.050!
        const localX = sinT * radX - sign * (1 - domeT) * 0.012;
        const localZ = cosT * radZ;
        wx = shldPos.x + localX;
        wy = shldPos.y - s;
        wz = shldPos.z + localZ;
      } else {
        const armP = evaluateArmPoint(
          Math.min(ANATOMY.upperArmLen + ANATOMY.forearmLen, s),
          theta,
          sign
        );

        const flareT = smoothstep(0.16, sMaxBase + 0.01, s);
        const easeUpper = 0.013 + gauss(s, 0.015, 0.045) * 0.001;
        const bellExtra = Math.pow(flareT, 1.48) * 0.068;
        const ripple =
          (Math.sin(theta * 5 + 0.4) * 0.009 + Math.cos(theta * 9 - 0.5) * 0.004) *
          Math.pow(flareT, 1.3);

        const pronate = smoothstep(
          ANATOMY.upperArmLen + 0.012,
          ANATOMY.upperArmLen + ANATOMY.forearmLen - 0.01,
          s
        );
        const pAng = sign * (Math.PI * 0.5) * pronate;
        const pca = Math.cos(pAng);
        const psa = Math.sin(pAng);

        const rad = easeUpper + bellExtra + ripple;
        const localX = armP.x + sinT * rad;
        const localZ = armP.z + cosT * rad;

        wx = shldPos.x + (localX * pca + localZ * psa);
        wy = shldPos.y - s;
        wz = shldPos.z + (-localX * psa + localZ * pca);
      }

      pos.push(wx, wy, wz);
      uv.push(u * 1.1, v * 1.1);

      const flareShade = smoothstep(0.16, sMaxBase + 0.01, s);
      const rippleShade = Math.sin(theta * 5 + 0.4) * 0.04 * flareShade;
      const cuffAO = smoothstep(0.86, 1.0, v) * 0.045;
      const armpitAO = inner * (1 - smoothstep(0.06, 0.28, v)) * 0.08;
      const shade = Math.max(0.77, Math.min(1.04, 0.98 + rippleShade - cuffAO - armpitAO));
      col.push(shade, shade * 0.99, shade * 0.96);

      // Anchor upper closed dome seamlessly to clavicle/chest/shoulder so lifting never opens a gap
      const wTopAnchor =
        (1 - smoothstep(-0.056, 0.036 + inner * 0.032, s)) * (0.48 + 0.52 * inner);
      const wClav = wTopAnchor * 0.62;
      const wChest = wTopAnchor * 0.38;
      const wShld =
        (1 - wTopAnchor) *
        (1 - smoothstep(ANATOMY.upperArmLen - 0.052, ANATOMY.upperArmLen + 0.052, s));
      const wElbow =
        smoothstep(ANATOMY.upperArmLen - 0.052, ANATOMY.upperArmLen + 0.052, s) *
        (1 - smoothstep(sMaxBase - 0.06, sMaxBase + 0.015, s));
      const wWrist = smoothstep(sMaxBase - 0.06, sMaxBase + 0.015, s) * 0.22;
      const wElbowFinal = wElbow + smoothstep(sMaxBase - 0.06, sMaxBase + 0.015, s) * 0.78;

      pushSkinWeight4(sIdx, sWgt, [
        [ctx.boneIdx.chest, wChest],
        [ctx.boneIdx[`${side}Clavicle`], wClav],
        [ctx.boneIdx[`${side}Shoulder`], wShld],
        [ctx.boneIdx[`${side}Elbow`], wElbowFinal],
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

  const mesh = ctx.attachSkinned(
    `KameezBellSleeve_${side}`,
    finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segS, segT }),
    materials.kameez,
    { kind: 'kameez', side }
  );

  const basePositions = new Float32Array(pos);
  const hemWeights = new Float32Array((segS + 1) * (segT + 1));
  for (let is = 0; is <= segS; is++) {
    const v = is / segS;
    const mob = v <= 0.30 ? 0 : Math.pow(smoothstep(0.30, 1.0, v), 1.35);
    for (let it = 0; it <= segT; it++) {
      hemWeights[is * row + it] = mob;
    }
  }

  ctx.clothEntries.push({
    name: `KameezBellSleeve_${side}`,
    kind: 'kameez',
    fabric: 'silk',
    mesh,
    basePositions,
    offsets: new Float32Array(basePositions.length),
    velocities: new Float32Array(basePositions.length),
    hemWeights,
    gridRows: segS + 1,
    gridCols: segT + 1,
    wrapCols: true,
  });
}
