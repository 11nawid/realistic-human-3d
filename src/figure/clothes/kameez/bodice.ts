import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext } from '../../core/types';
import { evaluateTorsoPoint } from '../../torso/profile';

/**
 * Evaluates the lower scalloped hem Y position around the kameez circumference.
 * Crisp semicircular scallops matching the reference kurti.
 */
export function kameezScallopY(theta: number): number {
  const scallopCount = 12;
  const phase = Math.abs(Math.sin(theta * scallopCount * 0.5));
  const arch = Math.pow(phase, 0.58);
  return 0.785 - arch * 0.036;
}

/**
 * Evaluates the upper neckline Y position around the kameez circumference.
 * Soft wide scoop neck with a crisp central front V-notch / keyhole slit.
 */
export function kameezNecklineY(theta: number): number {
  const c = Math.cos(theta);
  const absS = Math.abs(Math.sin(theta));
  if (c >= 0) {
    let y = 1.380 - 0.042 * Math.pow(Math.max(0, 1 - absS * 1.45), 1.35);
    const vHalfWidth = 0.145;
    if (absS < vHalfWidth && c > 0.7) {
      const vt = 1 - absS / vHalfWidth;
      y -= vt * 0.068;
    }
    return y;
  }
  return 1.386 - 0.020 * Math.pow(Math.max(0, 1 - absS * 1.35), 1.4);
}

/**
 * Evaluates the tailored, smoothly draped A-line silhouette of the butter-yellow kameez.
 * Guarantees generous outer clearance over bust, waist, hips, and back without any
 * vacuum-sealed chest bumps or ballooned lower-back humps.
 */
export function evaluateKameezPoint(
  y: number,
  theta: number,
  extraFlare = 0
): { x: number; y: number; z: number } {
  const base = evaluateTorsoPoint(Math.max(0.790, Math.min(1.425, y)), theta, 0.0085, {
    includeClavicles: true,
    clothFolds: false,
  });

  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const absS = Math.abs(s);

  // Smooth gentle A-line flare starting below the bust down to the scalloped hem
  const flareT = 1 - smoothstep(0.75, 1.24, y);
  const aLineX = Math.sign(s) * Math.pow(flareT, 1.30) * 0.036 * Math.pow(absS, 0.80);
  // Keep front/back flare graceful so the side silhouette hangs close & elegant (zero floating box!)
  const aLineZFront = Math.max(0, c) * Math.pow(flareT, 1.30) * 0.020;
  const aLineZBack = -Math.max(0, -c) * Math.pow(flareT, 1.38) * 0.012;

  // Soft vertical drapery pleats along the flowing A-line skirt
  const pleatMask = smoothstep(0.08, 0.48, flareT);
  const p1 = Math.sin(theta * 7 + 0.35) * 0.0052 * pleatMask;
  const p2 = Math.sin(theta * 13 - 0.6) * 0.0022 * pleatMask;

  // Body-hugging silk ease over torso (clears tank top 0.0046m cleanly with zero floating gap!)
  const waistEase = gauss(y, 1.05, 0.11) * 0.008;
  const sternumBridge = gauss(y, 1.215, 0.08) * gauss(absS, 0, 0.45) * Math.max(0, c) * 0.009;
  const bustDrape = gauss(y, 1.155, 0.075) * Math.max(0, c) * 0.007;
  const backLowerSmooth = gauss(y, 1.04, 0.12) * Math.max(0, -c) * 0.006;
  const upperFrontClear = smoothstep(1.16, 1.31, y) * Math.max(0, c) * 0.026;
  const upperBackClear = smoothstep(1.18, 1.35, y) * Math.max(0, -c) * 0.020;

  let radX = base.x + aLineX + Math.sign(s) * (waistEase + extraFlare * flareT);
  let radZ =
    base.z +
    aLineZFront +
    aLineZBack +
    c * (waistEase + extraFlare * flareT) +
    bustDrape +
    sternumBridge +
    upperFrontClear -
    backLowerSmooth -
    upperBackClear;

  // Smooth continuous rear drape clearance over sculpted glutes & palazzo waist (zero shelf kink, zero poke-through!)
  const backFade = smoothstep(-0.08, -0.58, c);
  if (backFade > 0.001 && y < 1.16) {
    const drapeEnv = 1 - smoothstep(0.86, 1.16, y);
    const targetBackZ = -0.160 - flareT * 0.012;
    if (radZ > targetBackZ) {
      radZ += (targetBackZ - radZ) * drapeEnv * backFade;
    }
    const maxBackZ = -0.178 - flareT * 0.016;
    if (radZ < maxBackZ) {
      radZ += (maxBackZ - radZ) * drapeEnv * backFade * 0.65;
    }
  }

  // Softly blend bust depth forward into smooth drape line
  if (c > 0.3 && y > 1.14 && y < 1.28) {
    const minFrontZ = 0.132;
    if (radZ < minFrontZ) {
      radZ += (minFrontZ - radZ) * 0.35 * Math.pow(c, 1.5);
    }
  }

  const rLen = Math.hypot(radX, radZ) || 1;
  const foldRad = p1 + p2;
  radX += (radX / rLen) * foldRad;
  radZ += (radZ / rLen) * foldRad;

  return { x: radX, y, z: radZ };
}

/**
 * Builds the butter-yellow kameez bodice with crisp V-notch neckline,
 * seamless full-coverage curved shoulder yoke, flowing A-line drape,
 * open side slits (chaak), and semicircular scalloped hem.
 */
export function buildKameezBodice(ctx: BuildContext, materials: FigureMaterials): void {
  const segV = 78;
  const segT = 96;

  const buildPanel = (isFront: boolean, name: string) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const sIdx: number[] = [];
    const sWgt: number[] = [];
    const idx: number[] = [];

    const tStart = isFront ? -Math.PI * 0.5 : Math.PI * 0.5;
    const tEnd = isFront ? Math.PI * 0.5 : Math.PI * 1.5;

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      for (let it = 0; it <= segT; it++) {
        const u = it / segT;
        const theta = tStart + (tEnd - tStart) * u;
        const yBot = kameezScallopY(theta);
        const yTop = kameezNecklineY(theta);
        const y = yBot + (yTop - yBot) * v;

        const absS = Math.abs(Math.sin(theta));
        const slitT = 1 - smoothstep(0.75, 0.98, y);
        const edgeDist = Math.min(u, 1 - u);
        const slitEdge = Math.exp(-Math.pow(edgeDist / 0.08, 2)) * slitT;
        const flareOpen = slitEdge * 0.012;

        const p = evaluateKameezPoint(y, theta, flareOpen);
        const zSep = (isFront ? 1 : -1) * slitEdge * 0.008;
        pos.push(p.x, p.y, p.z + zSep);
        uv.push((isFront ? u : u + 1) * 0.5, v * 1.15);

        const foldShade =
          Math.sin(theta * 7 + 0.35) * 0.036 * (1 - smoothstep(0.76, 1.2, y)) +
          Math.cos(theta * 13 - 0.6) * 0.016 * (1 - smoothstep(0.76, 1.1, y));
        const hemCrest = (1 - smoothstep(0.0, 0.09, v)) * -0.052;
        const underBustAO = gauss(y, 1.145, 0.06) * Math.max(0, Math.cos(theta)) * -0.022;
        const armpitAO = gauss(y, 1.28, 0.045) * Math.pow(absS, 2.2) * -0.065;
        const shade = Math.max(0.79, Math.min(1.04, 0.98 + foldShade + hemCrest + underBustAO + armpitAO));
        col.push(shade, shade * 0.99, shade * 0.96);

        const wNeck = smoothstep(1.34, 1.40, y) * 0.25;
        const wChest = smoothstep(1.08, 1.24, y) * (1 - wNeck);
        const wSpine = smoothstep(0.92, 1.10, y) * (1 - smoothstep(1.08, 1.24, y));
        const wHipsBase = 1 - smoothstep(0.92, 1.10, y);

        const skirtLegFollow = (1 - smoothstep(0.74, 1.00, y)) * 0.52;
        const wHips = wHipsBase * (1 - skirtLegFollow);
        const leftFrac = smoothstep(-0.25, 0.25, Math.sin(theta));
        const wLeftHip = wHipsBase * skirtLegFollow * leftFrac;
        const wRightHip = wHipsBase * skirtLegFollow * (1 - leftFrac);

        const shldBlend = smoothstep(1.27, 1.36, y) * Math.pow(absS, 2.0) * 0.35;
        const clavBone = Math.sin(theta) >= 0 ? ctx.boneIdx.leftClavicle : ctx.boneIdx.rightClavicle;

        pushSkinWeight4(sIdx, sWgt, [
          [ctx.boneIdx.chest, Math.max(0, wChest - shldBlend)],
          [clavBone, shldBlend],
          [ctx.boneIdx.spine, wSpine],
          [ctx.boneIdx.hips, wHips],
          [ctx.boneIdx.leftHip, wLeftHip],
          [ctx.boneIdx.rightHip, wRightHip],
          [ctx.boneIdx.neck, wNeck],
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
        idx.push(a, b, d, a, d, c);
      }
    }

    const mesh = ctx.attachSkinned(
      name,
      finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT }),
      materials.kameez,
      { kind: 'kameez' }
    );

    const basePositions = new Float32Array(pos);
    const hemWeights = new Float32Array((segV + 1) * (segT + 1));
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const mob = v >= 0.90 ? 0 : Math.pow(Math.max(0, 0.90 - v) / 0.90, 1.45) * 0.94;
      for (let it = 0; it <= segT; it++) {
        hemWeights[iv * row + it] = mob;
      }
    }

    ctx.clothEntries.push({
      name,
      kind: 'kameez',
      fabric: 'silk',
      mesh,
      basePositions,
      offsets: new Float32Array(basePositions.length),
      velocities: new Float32Array(basePositions.length),
      hemWeights,
      gridRows: segV + 1,
      gridCols: segT + 1,
      wrapCols: false,
    });
  };

  buildPanel(true, 'KameezFrontPanel');
  buildPanel(false, 'KameezBackPanel');

  // Solid, full-coverage curved shoulder dome bridges wrapping cleanly OUTSIDE the bare shoulders
  // from neck scoop edge (x = ±0.056) all the way past the humeral head (x = ±0.212) — zero gaps from top/side/back!
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const sIdx: number[] = [];
    const sWgt: number[] = [];
    const idx: number[] = [];

    const segU = 36;
    const segV2 = 24;
    for (let iv = 0; iv <= segV2; iv++) {
      const v = iv / segV2; // 0 = inner collarbone edge, 1 = outer arm/deltoid wrap
      // Match torso trapezius slope outside bare skin (+0.014m clearance above bone/skin)
      const xCenter = sign * (0.056 + v * 0.146);
      const slopeY =
        1.412 -
        Math.pow(v, 1.25) * 0.042 -
        Math.pow(Math.max(0, v - 0.65) / 0.35, 1.7) * 0.028;
      // Taper depth cleanly toward outer shoulder seam so zero bare crescent shows
      const halfZ = 0.082 + Math.sin(v * Math.PI * 0.85) * 0.012 - Math.pow(v, 1.8) * 0.028;

      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU; // 0 = back panel seam, 1 = front panel seam
        const ang = (u - 0.5) * Math.PI;
        const sinA = Math.sin(ang);
        const cosA = Math.cos(ang);

        const z = sinA * halfZ - 0.008 * (1 - v * 0.5);
        // Arch gently downward into bodice & sleeve seam without hanging below the rear arm crease
        const dropFrontBack = Math.pow(Math.abs(sinA), 1.65) * (0.048 - v * 0.018);
        const y = slopeY + cosA * 0.014 - dropFrontBack;

        // Softly round outer front/back corners inward into the closed sleeve dome
        const x = xCenter - sign * Math.pow(Math.abs(sinA), 2.0) * v * 0.022;

        pos.push(x, y, z);
        uv.push(u, v);
        const edgeShade = 0.97 + cosA * 0.03;
        col.push(edgeShade, edgeShade * 0.99, edgeShade * 0.96);

        const wChest = Math.max(0, (1 - v) * 0.62);
        const wClav = Math.max(0, 0.38 - Math.max(0, v - 0.5) * 0.4);
        const wShld = Math.max(0, 1 - wChest - wClav);
        pushSkinWeight4(sIdx, sWgt, [
          [ctx.boneIdx.chest, wChest],
          [ctx.boneIdx[`${side}Clavicle`], wClav],
          [ctx.boneIdx[`${side}Shoulder`], wShld],
        ]);
      }
    }

    const row = segU + 1;
    for (let iv = 0; iv < segV2; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * row + iu;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
    }

    ctx.attachSkinned(
      `KameezShoulderCap_${side}`,
      finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segV2, segT: segU }),
      materials.kameez,
      { kind: 'kameez', side }
    );
  }
}
