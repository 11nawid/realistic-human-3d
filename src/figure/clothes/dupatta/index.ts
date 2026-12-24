import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext } from '../../core/types';
import { enforceDupattaOutsideGarments } from '../../physics/clothPhysics';
import { evaluateTorsoPoint } from '../../torso/profile';

/**
 * Builds the sheer deep burgundy chiffon/georgette dupatta (scarf/shawl):
 *  1. Snug, layered twisted wrap hugging the ACTUAL neck base/collarbone
 *     (zero floating halo!) and sweeping continuously across the left shoulder.
 *  2. Long sheer cascading trailing panels anchored directly ON the left shoulder
 *     crest (zero air gap!) flowing softly down the upper back and behind the left
 *     arm alongside the palazzo leg, ending in crisp scallops.
 */
export function buildDupatta(ctx: BuildContext, materials: FigureMaterials): void {
  // 1. Snug neck wrap resting directly against the lower neck & upper trapezius
  const buildNeckWrap = () => {
    const segU = 84;
    const segV = 24;

    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const sIdx: number[] = [];
    const sWgt: number[] = [];
    const idx: number[] = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV; // 0 = lower rim, 1 = upper rim
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        // Closed smooth wrap all around the neck (zero open bow/crumple knot)
        const theta = u * Math.PI * 2;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const front = Math.max(0, cosT);
        const back = Math.max(0, -cosT);
        const leftSweep = smoothstep(0.15, 0.98, sinT);

        // Rests directly OUTSIDE the kameez neckline & shoulder caps (`evaluateKameezPoint` uses 0.013 offset)
        const bandHeight = 0.048 + front * 0.008 - back * 0.006;
        const yCenter = 1.410 - front * 0.008 - leftSweep * 0.009;
        const y = yCenter + (v - 0.5) * bandHeight + Math.sin(theta * 2 + 0.5) * 0.0022;

        const basePt = evaluateTorsoPoint(Math.max(1.372, Math.min(1.468, y)), theta, 0.0155, {
          includeClavicles: true,
        });

        // Soft stacked horizontal scarf pleats hugging smoothly outside neckline & sweeping over left shoulder
        const fold = Math.sin(v * Math.PI * 5.0 + theta * 2.0) * 0.0028 * (0.55 + 0.45 * front);
        const puff = Math.sin(v * Math.PI) * (0.0032 + front * 0.003);
        const shoulderExtendX = leftSweep * (1 - v * 0.6) * 0.044;

        const rLen = Math.hypot(basePt.x, basePt.z) || 1;
        const rawX = basePt.x + (basePt.x / rLen) * (fold + puff) + shoulderExtendX;
        const rawZ = basePt.z + (basePt.z / rLen) * (fold + puff);
        const [x, py, z] = enforceDupattaOutsideGarments(rawX, y, rawZ, false, 0.001);

        pos.push(x, py, z);
        uv.push(u * 2.2, v * 0.45);

        const pleatShade = Math.sin(v * Math.PI * 5.0 + theta * 2.0) * 0.14;
        const shade = Math.max(0.58, Math.min(1.16, 0.94 + pleatShade));
        col.push(shade, shade * 0.90, shade * 0.94);

        const wNeck = smoothstep(0.35, 0.85, v) * 0.65;
        const wClav = leftSweep * 0.30 * (1 - wNeck);
        const wChest = Math.max(0, 1 - wNeck - wClav);

        pushSkinWeight4(sIdx, sWgt, [
          [ctx.boneIdx.chest, wChest],
          [ctx.boneIdx.neck, wNeck],
          [ctx.boneIdx.leftClavicle, wClav],
        ]);
      }
    }

    const row = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * row + iu;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
    }

    const mesh = ctx.attachSkinned(
      'DupattaNeckWrap',
      finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT: segU }),
      materials.dupatta,
      { kind: 'dupatta' }
    );

    const basePositions = new Float32Array(pos);
    const hemWeights = new Float32Array((segV + 1) * (segU + 1));
    for (let iv = 0; iv <= segV; iv++) {
      for (let iu = 0; iu <= segU; iu++) {
        // Snug wrapped neck cloth stays firmly seated on collarbone/trapezius
        hemWeights[iv * row + iu] = 0.03 + 0.09 * (1 - iv / segV);
      }
    }

    ctx.clothEntries.push({
      name: 'DupattaNeckWrap',
      kind: 'dupatta',
      fabric: 'collar',
      mesh,
      basePositions,
      offsets: new Float32Array(basePositions.length),
      velocities: new Float32Array(basePositions.length),
      hemWeights,
      gridRows: segV + 1,
      gridCols: segU + 1,
      wrapCols: true,
    });
  };

  // 2. Seamless draped shoulder bridge + long sheer trailing panel cascading down the back-left side
  const buildTrailingPanel = (layerIdx: number) => {
    const segV = 72; // top anchored directly into neck wrap -> curved over left shoulder -> bottom scalloped hem
    const segU = 42;

    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const sIdx: number[] = [];
    const sWgt: number[] = [];
    const idx: number[] = [];

    const scallopCount = 7;
    const layerPad = layerIdx * 0.004;
    const zBackOffset = -0.004 * layerIdx;
    const yBottomBase = 0.355 + layerIdx * 0.022;
    const yTopBase = 1.418;

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV; // 0 = bottom scalloped hem, 1 = top anchored directly over left neck wrap
      const drop = 1 - v; // 0 = top shoulder wrap, 1 = bottom tip

      // Starts smoothly draped across the left shoulder wrap, widens softly as it cascades down the back
      const width = 0.118 + Math.pow(drop, 0.72) * 0.148;
      // Curves smoothly from left neck wrap (x=0.095) across shoulder blade (x=0.145) down beside left palazzo
      const centerX = 0.095 + Math.pow(drop, 0.62) * 0.132 + layerIdx * 0.008;
      // Hugs closely over the shoulder crest, contours gently along the back/glutes, then drapes along palazzo
      const archBackZ =
        -0.014 -
        Math.pow(smoothstep(0.0, 0.13, drop), 0.80) * 0.098 -
        Math.pow(drop, 0.88) * 0.044 -
        Math.sin(drop * Math.PI * 0.88) * 0.012 +
        zBackOffset;

      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU; // 0 = inner edge toward spine, 1 = outer flowing edge
        const scallopPhase = Math.abs(Math.sin(u * scallopCount * Math.PI));
        const scallopDrop = Math.pow(scallopPhase, 0.56) * 0.022;
        const yBot = yBottomBase - scallopDrop;
        // Soft natural curve resting flush across the shoulder crest (zero floating arch!)
        const shoulderCrestArch = Math.exp(-Math.pow((drop - 0.04) / 0.06, 2)) * 0.006;
        const rawY = yBot + (yTopBase - yBot) * v + shoulderCrestArch;

        const span = u - 0.5;
        const pleatMask = smoothstep(0.03, 0.28, drop);
        const pleat =
          (Math.sin(u * Math.PI * 5.0 + drop * 1.4 + layerIdx * 0.9) * (0.007 + drop * 0.013) +
            Math.cos(u * Math.PI * 9.0 - drop * 0.8) * (0.0025 + drop * 0.005)) *
          pleatMask;

        const rawX = centerX + span * width + Math.sin(drop * 2.1) * 0.008;
        // Curve backward (never forward into the back panel!) for natural draping silk pleats
        const wrapCurveZ = -Math.pow(span, 2) * 0.022;
        const rawZ = archBackZ + pleat + wrapCurveZ;

        // Strictly project every single vertex tightly outside kameez bodice, shoulder cap, and palazzo
        const [wx, wy, wz] = enforceDupattaOutsideGarments(rawX, rawY, rawZ, drop > 0.03, layerPad);

        pos.push(wx, wy, wz);
        uv.push(u * 1.0, v * 2.0);

        const foldShade =
          Math.sin(u * Math.PI * 5.0 + drop * 1.4 + layerIdx * 0.9) * 0.14 * pleatMask;
        const edgeLight = Math.pow(Math.abs(span * 2), 1.8) * 0.12;
        const hemAO = (1 - smoothstep(0.0, 0.08, v)) * -0.05;
        const shade = Math.max(0.56, Math.min(1.18, 0.94 + foldShade + edgeLight + hemAO));
        col.push(shade, shade * 0.90, shade * 0.94);

        // Match KameezBackPanel skinning weights so torso bending/twisting never pushes the back panel through the scarf!
        const wChest = smoothstep(1.08, 1.24, wy);
        const wSpine = smoothstep(0.92, 1.10, wy) * (1 - smoothstep(1.08, 1.24, wy));
        const wHipsBase = 1 - smoothstep(0.92, 1.10, wy);
        const legFollow = (1 - smoothstep(0.74, 1.00, wy)) * 0.52;
        const wHips = wHipsBase * (1 - legFollow);
        const wLeftHip = wHipsBase * legFollow;
        const wClav = smoothstep(1.27, 1.38, wy) * 0.28;

        pushSkinWeight4(sIdx, sWgt, [
          [ctx.boneIdx.chest, Math.max(0, wChest - wClav)],
          [ctx.boneIdx.leftClavicle, wClav],
          [ctx.boneIdx.spine, wSpine],
          [ctx.boneIdx.hips, wHips],
          [ctx.boneIdx.leftHip, wLeftHip],
        ]);
      }
    }

    const row = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * row + iu;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
    }

    const name = layerIdx === 0 ? 'DupattaTrailMain' : 'DupattaTrailSheer';
    const mesh = ctx.attachSkinned(
      name,
      finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT: segU }),
      materials.dupatta,
      { kind: 'dupatta', side: 'left' }
    );

    const basePositions = new Float32Array(pos);
    const hemWeights = new Float32Array((segV + 1) * (segU + 1));
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      // Pinned completely tight across shoulder crest (drop <= 0.06); flows freely under gravity to scalloped hem!
      const mob = v >= 0.94 ? 0 : Math.pow(Math.max(0, 0.94 - v) / 0.94, 1.3);
      for (let iu = 0; iu <= segU; iu++) {
        hemWeights[iv * row + iu] = mob;
      }
    }

    ctx.clothEntries.push({
      name,
      kind: 'dupatta',
      fabric: 'chiffon',
      mesh,
      basePositions,
      offsets: new Float32Array(basePositions.length),
      velocities: new Float32Array(basePositions.length),
      hemWeights,
      gridRows: segV + 1,
      gridCols: segU + 1,
      wrapCols: false,
    });
  };

  buildNeckWrap();
  buildTrailingPanel(0);
  buildTrailingPanel(1);
}
