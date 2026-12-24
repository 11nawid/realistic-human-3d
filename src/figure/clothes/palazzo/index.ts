import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext, HandSide } from '../../core/types';
import { evaluateTorsoPoint } from '../../torso/profile';

/**
 * Builds the ultra-wide flowing deep burgundy / wine-maroon palazzo trousers
 * matching the reference outfit: tailored high waistband, lush multi-pleat
 * vertical drapery, wide flare from hip to floor, and soft undulating hem
 * hovering gracefully above the embroidered jutti toes.
 */
export function buildPalazzo(ctx: BuildContext, materials: FigureMaterials): void {
  // 1. Fitted high waistband / upper pelvis shell hidden cleanly under kameez
  const buildPelvisTop = () => {
    const segV = 24;
    const segT = 72;
    const yMin = 0.78;
    const yMax = 0.99;

    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const sIdx: number[] = [];
    const sWgt: number[] = [];
    const idx: number[] = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const y = yMin + (yMax - yMin) * v;
      for (let it = 0; it <= segT; it++) {
        const u = it / segT;
        const theta = u * Math.PI * 2;
        const base = evaluateTorsoPoint(y, theta, 0.0102, { includeClavicles: false });
        const pleat = Math.sin(theta * 10 + 0.2) * 0.003 * (1 - v * 0.4);
        const rLen = Math.hypot(base.x, base.z) || 1;
        pos.push(base.x + (base.x / rLen) * pleat, y, base.z + (base.z / rLen) * pleat);
        uv.push(u * 2, v * 0.5);
        const shade = Math.max(0.68, Math.min(1.05, 0.92 + Math.sin(theta * 10 + 0.2) * 0.1));
        col.push(shade, shade * 0.92, shade * 0.94);

        const leftFrac = smoothstep(-0.22, 0.22, Math.sin(theta));
        const legFollow = (1 - smoothstep(0.78, 0.90, y)) * 0.35;
        pushSkinWeight4(sIdx, sWgt, [
          [ctx.boneIdx.hips, 1 - legFollow],
          [ctx.boneIdx.leftHip, legFollow * leftFrac],
          [ctx.boneIdx.rightHip, legFollow * (1 - leftFrac)],
        ]);
      }
    }

    const row = segT + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let it = 0; it < segT; it++) {
        const a = iv * row + it;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
    }

    ctx.attachSkinned(
      'PalazzoPelvis',
      finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT }),
      materials.palazzo,
      { kind: 'palazzo' }
    );
  };

  // 2. Wide, richly pleated left & right palazzo legs flaring to floor-grazing hem
  const buildLeg = (side: HandSide) => {
    const sign = side === 'left' ? 1 : -1;
    const segV = 72;
    const segT = 76;
    const yTop = 0.845;
    const yBotBase = 0.022;

    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const sIdx: number[] = [];
    const sWgt: number[] = [];
    const idx: number[] = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV; // 0 = bottom floor hem, 1 = hip top
      const dropT = 1 - v; // 0 = hip top, 1 = bottom floor hem

      // Generous wide-leg palazzo silhouette tucked neatly inside kameez hem at top, fanning wide to floor
      const flare = Math.pow(dropT, 1.05);
      const rx = 0.082 + flare * 0.112;
      const rzFront = 0.090 + flare * 0.104;
      const rzBack = 0.096 + flare * 0.116;
      const centerX = sign * (0.090 + flare * 0.058);
      const centerZ = 0.002 + flare * 0.006;

      for (let it = 0; it <= segT; it++) {
        const u = it / segT;
        const theta = u * Math.PI * 2;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const inner = Math.max(0, -sinT * sign);
        const front = Math.max(0, cosT);

        // Soft undulating hem lifting cleanly above embroidered jutti front almond toes
        const hemWave =
          (Math.sin(theta * 6 + sign * 0.4) * 0.009 +
            Math.cos(theta * 11 - sign * 0.7) * 0.004) *
          Math.pow(dropT, 1.6);
        const toePeek = Math.pow(front, 1.8) * gauss(sinT * sign, 0.0, 0.55) * 0.036 * Math.pow(dropT, 2.0);
        const y = yBotBase + (yTop - yBotBase) * v + hemWave + toePeek;

        // Lush deep vertical chiffon pleats matching reference folds
        const pleatAmp = 0.004 + flare * 0.025;
        const p1 = Math.sin(theta * 6 + sign * 0.55 + dropT * 0.5) * pleatAmp;
        const p2 = Math.cos(theta * 11 - sign * 0.9 - dropT * 0.35) * (pleatAmp * 0.46);
        const p3 = Math.sin(theta * 17 + 0.3) * (pleatAmp * 0.18);
        const poolRipple = Math.exp(-Math.pow(dropT - 0.96, 2) / 0.008) * 0.014 * (0.5 + 0.5 * Math.sin(theta * 8));

        const rz = cosT >= 0 ? rzFront : rzBack;
        let lx = sinT * rx;
        let lz = cosT * rz;
        // Gently flatten inner side near crotch/inner thigh so both legs drape smoothly side-by-side
        const innerFlatten = inner * (1 - smoothstep(0.0, 0.35, dropT)) * 0.25;
        lx *= 1 - innerFlatten;
        // Keep inner bottom folds just clear of midline x = 0 at rest
        const worldXUnclamped = centerX + lx;
        const rLen = Math.hypot(lx, lz) || 1;
        const foldOffset = p1 + p2 + p3 + poolRipple;
        let wx = worldXUnclamped + (lx / rLen) * foldOffset;
        const wz = centerZ + lz + (lz / rLen) * foldOffset;
        // Keep inner palazzo drape softly touching near midline without slicing far through opposite leg
        if (sign > 0 && wx < 0.004) {
          wx = 0.004 + (wx - 0.004) * 0.15;
        } else if (sign < 0 && wx > -0.004) {
          wx = -0.004 + (wx + 0.004) * 0.15;
        }

        pos.push(wx, Math.max(0.008, y), wz);
        uv.push(u * 1.4, v * 1.6);

        // Rich burgundy vertical crease shading: luminous wine highlights on ridges, deep merlot in troughs
        const foldLight =
          Math.sin(theta * 6 + sign * 0.55 + dropT * 0.5) * 0.14 +
          Math.cos(theta * 11 - sign * 0.9 - dropT * 0.35) * 0.065;
        const innerAO = inner * 0.18;
        const hemAO = (1 - smoothstep(0.0, 0.12, v)) * 0.10;
        const shade = Math.max(0.54, Math.min(1.16, 0.96 + foldLight - innerAO - hemAO));
        col.push(shade, shade * 0.90, shade * 0.93);

        // Smooth hip -> knee -> gentle ankle follow so wide pleats trail & billow realistically when walking
        const wHips = smoothstep(0.76, 0.86, y) * 0.55;
        const wLegHip = (1 - wHips) * smoothstep(0.32, 0.62, y);
        const wKnee = (1 - wHips - wLegHip) * smoothstep(0.04, 0.34, y);
        const wKneeTrail = Math.max(0, 1 - wHips - wLegHip - wKnee);

        pushSkinWeight4(sIdx, sWgt, [
          [ctx.boneIdx.hips, wHips],
          [ctx.boneIdx[`${side}Hip`], wLegHip],
          [ctx.boneIdx[`${side}Knee`], wKnee + wKneeTrail * 0.85],
          [ctx.boneIdx[`${side}Ankle`], wKneeTrail * 0.15],
        ]);
      }
    }

    const row = segT + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let it = 0; it < segT; it++) {
        const a = iv * row + it;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
    }

    const mesh = ctx.attachSkinned(
      `PalazzoLeg_${side}`,
      finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT }),
      materials.palazzo,
      { kind: 'palazzo', side }
    );

    const basePositions = new Float32Array(pos);
    const hemWeights = new Float32Array((segV + 1) * (segT + 1));
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      // Waistband pinned firmly; hem flows freely with real gravity & leg-swing inertia
      const mob = v >= 0.96 ? 0 : Math.pow(Math.max(0, 0.96 - v) / 0.96, 1.35);
      for (let it = 0; it <= segT; it++) {
        hemWeights[iv * row + it] = mob;
      }
    }

    ctx.clothEntries.push({
      name: `PalazzoLeg_${side}`,
      kind: 'palazzo',
      fabric: 'georgette',
      mesh,
      basePositions,
      offsets: new Float32Array(basePositions.length),
      velocities: new Float32Array(basePositions.length),
      hemWeights,
      gridRows: segV + 1,
      gridCols: segT + 1,
      wrapCols: true,
    });
  };

  buildPelvisTop();
  buildLeg('left');
  buildLeg('right');
}
