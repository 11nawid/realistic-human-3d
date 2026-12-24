import {buildReferenceJeans} from '../../human/referenceJeans';
import {buildReferenceKurtiUpper} from '../../human/referenceKurti';
import * as THREE from 'three';
import { appendWeldedRingCap } from '../../core/caps';
import { ANATOMY } from '../../core/dimensions';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type {
  BuildContext,
  ClothFabricKind,
  HandSide,
  OutfitId,
} from '../../core/types';
import { evaluateArmPoint } from '../../arms/shared/profile';
import { evaluateLegPoint } from '../../legs/shared/profile';
import { evaluateTorsoPoint } from '../../torso/profile';
import { createExtraOutfitMaterials, createReferenceOutfitMaterials, type ExtraOutfitMaterials } from './textures';

export interface ExtraOutfitsBundle {
  materials: ExtraOutfitMaterials;
  dispose: () => void;
}

function registerClothGrid(
  ctx: BuildContext,
  name: string,
  kind: 'kameez' | 'palazzo',
  outfitId: OutfitId,
  fabric: ClothFabricKind,
  mesh: THREE.SkinnedMesh,
  pos: number[],
  segV: number,
  segT: number,
  wrapCols: boolean,
  mobFn: (v: number, u: number) => number
) {
  const basePositions = new Float32Array(pos);
  const row = segT + 1;
  const hemWeights = new Float32Array((segV + 1) * row);
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let it = 0; it <= segT; it++) {
      hemWeights[iv * row + it] = mobFn(v, it / segT);
    }
  }
  ctx.clothEntries.push({
    name,
    kind,
    outfitId,
    fabric,
    mesh,
    basePositions,
    offsets: new Float32Array(basePositions.length),
    velocities: new Float32Array(basePositions.length),
    hemWeights,
    gridRows: segV + 1,
    gridCols: row,
    wrapCols,
  });
}

function buildShoulderCaps(
  ctx: BuildContext,
  mat: THREE.Material,
  outfitId: OutfitId,
  prefix: string,
  extraOffset = 0.011
) {
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const sIdx: number[] = [];
    const sWgt: number[] = [];
    const idx: number[] = [];
    const segU = 24;
    const segV = 16;

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const xCenter = sign * (0.056 + v * 0.148);
      const slopeY =
        1.412 +
        (extraOffset - 0.011) * 0.65 -
        Math.pow(v, 1.25) * 0.040 -
        Math.pow(Math.max(0, v - 0.65) / 0.35, 1.7) * 0.026;
      const halfZ = 0.084 + Math.sin(v * Math.PI * 0.85) * 0.012 - Math.pow(v, 1.8) * 0.026;

      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU;
        const ang = (u - 0.5) * Math.PI;
        const sinA = Math.sin(ang);
        const cosA = Math.cos(ang);
        const z = sinA * halfZ - 0.008 * (1 - v * 0.5);
        const dropFrontBack = Math.pow(Math.abs(sinA), 1.65) * (0.048 - v * 0.016);
        const y = slopeY + cosA * 0.014 - dropFrontBack;
        const x = xCenter - sign * Math.pow(Math.abs(sinA), 2.0) * v * 0.018;

        pos.push(x, y, z);
        uv.push(u * 0.35 + 0.32, v * 0.25 + 0.72);
        const sh = 0.96 + cosA * 0.04;
        col.push(sh, sh, sh);

        const wChest = Math.max(0, (1 - v) * 0.60);
        const wClav = Math.max(0, 0.40 - Math.max(0, v - 0.5) * 0.4);
        const wShld = Math.max(0, 1 - wChest - wClav);
        pushSkinWeight4(sIdx, sWgt, [
          [ctx.boneIdx.chest, wChest],
          [ctx.boneIdx[`${side}Clavicle`], wClav],
          [ctx.boneIdx[`${side}Shoulder`], wShld],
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

    ctx.attachSkinned(
      `${prefix}_ShoulderCap_${side}`,
      finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT: segU }),
      mat,
      { kind: 'kameez', side, outfitId }
    );
  }
}

function buildSleeve(
  ctx: BuildContext,
  mat: THREE.Material,
  outfitId: OutfitId,
  prefix: string,
  side: HandSide,
  opts: {
    endS: number;
    basePad: number;
    flareAmount: number;
    fabric: ClothFabricKind;
    ribCuff?: boolean;
  }
) {
  const sign = side === 'left' ? 1 : -1;
  const shldPos = new THREE.Vector3();
  ctx.bones[`${side}Shoulder`].getWorldPosition(shldPos);

  const segV = 34;
  const segT = 32;
  const sMin = -0.022;
  const sMax = opts.endS;

  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const s = sMin + (sMax - sMin) * v;
    const flareT = smoothstep(0.32, 1.0, v);
    const puff = opts.ribCuff
      ? Math.sin(v * Math.PI) * 0.026 + smoothstep(0.68, 0.88, v) * (1 - smoothstep(0.88, 1.0, v)) * 0.018
      : 0;
    const cuffTighten = opts.ribCuff ? smoothstep(0.87, 0.96, v) * 0.020 : 0;
    const pad = opts.basePad + flareT * opts.flareAmount + puff - cuffTighten;

    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2;
      const p = evaluateArmPoint(Math.min(0.495, Math.max(-0.04, s)), theta, sign);

      const pronate = smoothstep(ANATOMY.upperArmLen + 0.012, 0.51, s);
      const pAng = sign * (Math.PI * 0.5) * pronate;
      const pca = Math.cos(pAng);
      const psa = Math.sin(pAng);
      const rx0 = p.x * pca + p.z * psa;
      const rz0 = -p.x * psa + p.z * pca;
      const rLen = Math.hypot(rx0, rz0) || 1;
      const dr = pad + (opts.flareAmount > 0.02 ? Math.sin(theta * 5) * 0.004 * flareT : 0);

      pos.push(shldPos.x + rx0 + (rx0 / rLen) * dr, shldPos.y + p.y, shldPos.z + rz0 + (rz0 / rLen) * dr);
      // Sample cuff border region of floral/embroidery textures cleanly
      uv.push(u, 0.04 + v * 0.36);

      const cuffAO = opts.ribCuff && v > 0.88 ? 0.92 : 1.0 - (1 - smoothstep(0.0, 0.08, v)) * 0.05;
      col.push(cuffAO, cuffAO, cuffAO);

      const wClav = (1 - smoothstep(-0.022, 0.050, s)) * 0.45;
      const wShld = (1 - wClav) * (1 - smoothstep(ANATOMY.upperArmLen - 0.045, ANATOMY.upperArmLen + 0.045, s));
      const wElbow = Math.max(0, 1 - wClav - wShld);
      pushSkinWeight4(sIdx, sWgt, [
        [ctx.boneIdx[`${side}Clavicle`], wClav],
        [ctx.boneIdx[`${side}Shoulder`], wShld],
        [ctx.boneIdx[`${side}Elbow`], wElbow],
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
    `${prefix}_Sleeve_${side}`,
    finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT }),
    mat,
    { kind: 'kameez', side, outfitId }
  );

  // Subtle mobility on flared cuff so live arm capsules push it naturally
  registerClothGrid(
    ctx,
    `${prefix}_Sleeve_${side}`,
    'kameez',
    outfitId,
    opts.fabric,
    mesh,
    pos,
    segV,
    segT,
    true,
    (v) => (v < 0.25 ? 0 : Math.pow((v - 0.25) / 0.75, 1.6) * (opts.flareAmount > 0.02 ? 0.72 : 0.35))
  );
}

/**
 * Reusable kurti / boho tunic builder tightly connected to body contours with V-neck / keyhole neckline,
 * open side slits, and realistic PBD drape.
 */
function buildKurtiTop(
  ctx: BuildContext,
  mat: THREE.Material,
  outfitId: OutfitId,
  prefix: string,
  opts: {
    yBot: number;
    slitTopY: number;
    vDepth: number;
    baseOffset: number;
    hemFlare: number;
    sleeveEndS: number;
    sleeveFlare: number;
    keyhole?: boolean;
  }
) {
  const segV = 54;
  const segT = 64;

  const evalPoint = (y: number, theta: number, extraFlare = 0) => {
    // Sample torso at hip widest point (0.905) below hips so straight kurtis hang cleanly down without pinching into crotch!
    const base = evaluateTorsoPoint(Math.max(0.905, Math.min(1.42, y)), theta, opts.baseOffset, {
      includeClavicles: true,
      clothFolds: false,
    });
    const s = Math.sin(theta);
    const c = Math.cos(theta);
    const absS = Math.abs(s);

    const flareT = 1 - smoothstep(opts.yBot, 1.24, y);
    const waistHug = gauss(y, 1.08, 0.08) * 0.004;
    const upperFrontClear = smoothstep(1.16, 1.32, y) * Math.max(0, c) * 0.022;
    const upperBackClear = smoothstep(1.18, 1.35, y) * Math.max(0, -c) * 0.016;
    const flareX = Math.sign(s) * Math.pow(flareT, 1.10) * opts.hemFlare * Math.pow(absS, 0.78);
    const flareZ =
      Math.max(0, c) * Math.pow(flareT, 1.12) * (opts.hemFlare * 0.48) -
      Math.max(0, -c) * Math.pow(flareT, 1.20) * (opts.hemFlare * 0.30);
    const pleats = Math.sin(theta * 8 + 0.25) * 0.0026 * smoothstep(0.18, 0.72, flareT);

    // Smooth continuous clearance from waist past wide-leg jeans waistband & hips
    const hipClear = smoothstep(1.12, 0.90, y) * 0.016;
    let x = base.x + flareX + Math.sign(s) * (waistHug + hipClear + extraFlare * flareT);
    let z =
      base.z +
      flareZ +
      c * (waistHug + hipClear + extraFlare * flareT) +
      upperFrontClear -
      upperBackClear;

    // Guarantee kurti panel hangs cleanly outside the wide-leg jeans front/back depth at every height
    const belowWaist = 1 - smoothstep(0.84, 1.06, y);
    if (belowWaist > 0.001) {
      const legDrop = Math.max(0, Math.min(1, (0.895 - y) / (0.895 - 0.022)));
      const jeansFrontZ = 0.114 + Math.pow(legDrop, 1.05) * 0.048;
      const jeansBackZ = -(0.160 + Math.pow(legDrop, 1.05) * 0.036);
      if (c >= 0) {
        const minFrontZ = jeansFrontZ + 0.014;
        const frontBlend = smoothstep(0.0, 0.32, c);
        if (z < minFrontZ) z += (minFrontZ - z) * belowWaist * frontBlend;
      } else {
        const minBackZ = jeansBackZ - 0.014;
        const backBlend = smoothstep(0.0, 0.32, -c);
        if (z > minBackZ) z += (minBackZ - z) * belowWaist * backBlend;
      }
    }

    const rLen = Math.hypot(x, z) || 1;
    x += (x / rLen) * pleats;
    z += (z / rLen) * pleats;
    return { x, y, z };
  };

  const necklineY = (theta: number) => {
    const c = Math.cos(theta);
    const absS = Math.abs(Math.sin(theta));
    if (c >= 0) {
      let y = 1.384 - 0.036 * Math.pow(Math.max(0, 1 - absS * 1.45), 1.35);
      const vHalf = opts.keyhole ? 0.11 : 0.19;
      if (absS < vHalf && c > 0.65) {
        const vt = 1 - absS / vHalf;
        y -= vt * opts.vDepth;
      }
      return y;
    }
    return 1.388 - 0.016 * Math.pow(Math.max(0, 1 - absS * 1.35), 1.4);
  };

  const buildPanel = (isFront: boolean) => {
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
        const yTop = necklineY(theta);
        const y = opts.yBot + (yTop - opts.yBot) * v;

        const slitT = 1 - smoothstep(opts.yBot, opts.slitTopY, y);
        const edgeDist = Math.min(u, 1 - u);
        const slitEdge = Math.exp(-Math.pow(edgeDist / 0.08, 2)) * slitT;
        const p = evalPoint(y, theta, slitEdge * 0.008);
        let pz = p.z + (isFront ? 1 : -1) * slitEdge * 0.007;
        // Keep full slit panel width proudly outside wide-leg jeans front/back surface (zero edge tuck-in!)
        if (y < opts.slitTopY) {
          const slitFade = 1 - smoothstep(opts.slitTopY - 0.14, opts.slitTopY, y);
          const legDrop = Math.max(0, Math.min(1, (0.895 - y) / (0.895 - 0.022)));
          if (isFront) {
            const minZ = 0.122 + Math.pow(legDrop, 1.05) * 0.042;
            if (pz < minZ) pz += (minZ - pz) * slitFade;
          } else {
            const maxZ = -(0.162 + Math.pow(legDrop, 1.05) * 0.036);
            if (pz > maxZ) pz += (maxZ - pz) * slitFade;
          }
        }

        pos.push(p.x, p.y, pz);
        // Full panel UV so chest embroidery lands at top (v=1 -> canvas y=0) and hem border at bottom (v=0 -> canvas y=1)
        uv.push(u, v);

        const foldShade = Math.sin(theta * 8 + 0.25) * 0.025 * (1 - smoothstep(opts.yBot, 1.15, y));
        const hemAO = (1 - smoothstep(0.0, 0.07, v)) * -0.04;
        const shade = Math.max(0.82, Math.min(1.02, 0.98 + foldShade + hemAO));
        col.push(shade, shade, shade);

        const absS = Math.abs(Math.sin(theta));
        const wNeck = smoothstep(1.34, 1.40, y) * 0.25;
        const wChest = smoothstep(1.08, 1.24, y) * (1 - wNeck);
        const wSpine = smoothstep(0.92, 1.10, y) * (1 - smoothstep(1.08, 1.24, y));
        const wHipsBase = 1 - smoothstep(0.92, 1.10, y);
        const legFollow = (1 - smoothstep(opts.yBot, 1.00, y)) * 0.56;
        const wHips = wHipsBase * (1 - legFollow);
        const leftFrac = smoothstep(-0.25, 0.25, Math.sin(theta));
        const shldBlend = smoothstep(1.27, 1.36, y) * Math.pow(absS, 2.0) * 0.35;
        const clavBone = Math.sin(theta) >= 0 ? ctx.boneIdx.leftClavicle : ctx.boneIdx.rightClavicle;

        pushSkinWeight4(sIdx, sWgt, [
          [ctx.boneIdx.chest, Math.max(0, wChest - shldBlend)],
          [clavBone, shldBlend],
          [ctx.boneIdx.spine, wSpine],
          [ctx.boneIdx.hips, wHips],
          [ctx.boneIdx.leftHip, wHipsBase * legFollow * leftFrac],
          [ctx.boneIdx.rightHip, wHipsBase * legFollow * (1 - leftFrac)],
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

    const name = `${prefix}_${isFront ? 'Front' : 'Back'}`;
    const mesh = ctx.attachSkinned(
      name,
      finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT }),
      mat,
      { kind: 'kameez', outfitId }
    );

    registerClothGrid(ctx, name, 'kameez', outfitId, 'silk', mesh, pos, segV, segT, false, (v) =>
      v >= 0.88 ? 0 : Math.pow((0.88 - v) / 0.88, 1.65) * 0.56
    );
  };

  buildPanel(true);
  buildPanel(false);
  buildShoulderCaps(ctx, mat, outfitId, prefix, opts.baseOffset);
  buildSleeve(ctx, mat, outfitId, prefix, 'left', {
    endS: opts.sleeveEndS,
    basePad: opts.baseOffset * 0.85,
    flareAmount: opts.sleeveFlare,
    fabric: 'silk',
  });
  buildSleeve(ctx, mat, outfitId, prefix, 'right', {
    endS: opts.sleeveEndS,
    basePad: opts.baseOffset * 0.85,
    flareAmount: opts.sleeveFlare,
    fabric: 'silk',
  });
}

/**
 * Reusable baggy wide-leg washed denim jeans builder with high waist, button/fly accent,
 * and heavy 'denim' PBD cloth physics responding to LIVE animated leg capsules.
 */
function buildBaggyJeans(
  ctx: BuildContext,
  mat: THREE.Material,
  metalMat: THREE.Material,
  outfitId: OutfitId,
  prefix: string,
  baggyFlare = 0.068
) {
  // Pelvis / high waistband block generously clearing base shorts (0.0068) with welded crotch cap
  const segV = 26;
  const segT = 48;
  const yBot = 0.752;
  const yTop = 1.028;

  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const y = yBot + (yTop - yBot) * v;
    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2;
      const pelvisClear = 0.011;
      const p = evaluateTorsoPoint(Math.max(0.875, y), theta, pelvisClear, {
        includeClavicles: false,
        clothFolds: false,
      });
      // Softly tuck lower front/back rim slightly inward so pelvis merges seamlessly into upper leg tubes
      const rimTuck = (1 - smoothstep(yBot, yBot + 0.09, y)) * 0.008;
      const rLen = Math.hypot(p.x, p.z) || 1;
      const px = p.x * 0.96 - (p.x / rLen) * rimTuck;
      const pz = p.z - (p.z / rLen) * rimTuck;
      pos.push(px, y, pz);
      uv.push(u, 0.55 + v * 0.40);

      const beltShade = v > 0.86 ? 0.90 : 0.98;
      col.push(beltShade, beltShade, beltShade);

      const wSpine = smoothstep(0.92, 1.04, y) * 0.55;
      const legFollow = (1 - smoothstep(0.746, 0.90, y)) * 0.48;
      const wHips = Math.max(0, 1 - wSpine - legFollow);
      const leftFrac = smoothstep(-0.08, 0.08, p.x);
      pushSkinWeight4(sIdx, sWgt, [
        [ctx.boneIdx.spine, wSpine],
        [ctx.boneIdx.hips, wHips],
        [ctx.boneIdx.leftHip, legFollow * leftFrac],
        [ctx.boneIdx.rightHip, legFollow * (1 - leftFrac)],
      ]);
    }
  }
  const rowP = segT + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let it = 0; it < segT; it++) {
      const a = iv * rowP + it;
      const b = a + 1;
      const c = a + rowP;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  // Welded bottom gusset cap sealing jeans crotch cleanly over base shorts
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
    colorTint: [0.84, 0.84, 0.86],
    fixedUV: [0.5, 0.5],
  });
  ctx.attachSkinned(
    `${prefix}_JeansPelvis`,
    finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV, segT }),
    mat,
    { kind: 'palazzo', outfitId }
  );

  // Subtle metallic front button on waistband
  const btnGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.004, 14);
  btnGeo.rotateX(Math.PI / 2);
  btnGeo.translate(0, 0.998 - ANATOMY.hipJointY, 0.114);
  ctx.geometries.push(btnGeo);
  const btnMesh = new THREE.Mesh(btnGeo, metalMat);
  btnMesh.name = `${prefix}_JeansButton`;
  btnMesh.userData.grab = { kind: 'palazzo', outfitId };
  ctx.bones.hips.add(btnMesh);

  // Left & right wide-leg baggy denim tubes overlapping snugly into pelvis (no shorts peek!)
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    const lSegV = 42;
    const lSegT = 36;
    const lyTop = 0.895;
    const lyBot = 0.022;

    const lPos: number[] = [];
    const lUv: number[] = [];
    const lCol: number[] = [];
    const lSIdx: number[] = [];
    const lSWgt: number[] = [];
    const lIdx: number[] = [];

    for (let iv = 0; iv <= lSegV; iv++) {
      const v = iv / lSegV; // 0 = hem, 1 = hip
      const y = lyBot + (lyTop - lyBot) * v;
      const drop = 1 - v;
      // Graceful wide-leg flare starting below hip (no sudden ballooning at upper thigh!)
      const legFlare = Math.pow(drop, 1.05) * baggyFlare;
      const stack = Math.sin(drop * Math.PI * 4) * 0.003 * smoothstep(0.72, 1.0, drop);
      const axisX = sign * (0.095 + drop * 0.012);

      for (let it = 0; it <= lSegT; it++) {
        const u = it / lSegT;
        const theta = u * Math.PI * 2;
        const ref = evaluateLegPoint(Math.max(0.05, Math.min(0.86, y)), theta, sign, 0.014);
        const s = Math.sin(theta);
        const c = Math.cos(theta);
        // Match pelvis hip width seamlessly at y=0.895 and flare gracefully straight down
        const rx = Math.max(0.088, Math.abs(ref.x - sign * 0.094)) + legFlare + stack;
        const rz = Math.max(0.094, Math.abs(ref.z)) + legFlare * 0.72 + stack;
        const px = axisX + s * rx;
        const pz = c * rz - 0.004;

        lPos.push(px, y, pz);
        lUv.push(u, v * 0.95);

        const hemAO = v < 0.06 ? 0.88 + v * 1.6 : 0.97 + Math.cos(theta * 2) * 0.018;
        lCol.push(hemAO, hemAO, hemAO);

        const wHip = smoothstep(ANATOMY.kneeY - 0.08, ANATOMY.kneeY + 0.14, y);
        const wKnee = (1 - wHip) * smoothstep(ANATOMY.ankleY - 0.02, ANATOMY.ankleY + 0.12, y);
        const wAnkle = 1 - wHip - wKnee;
        pushSkinWeight4(lSIdx, lSWgt, [
          [ctx.boneIdx[`${side}Hip`], wHip],
          [ctx.boneIdx[`${side}Knee`], wKnee],
          [ctx.boneIdx[`${side}Ankle`], Math.max(0, wAnkle)],
        ]);
      }
    }

    const row = lSegT + 1;
    for (let iv = 0; iv < lSegV; iv++) {
      for (let it = 0; it < lSegT; it++) {
        const a = iv * row + it;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        lIdx.push(a, b, d, a, d, c);
      }
    }

    const name = `${prefix}_JeansLeg_${side}`;
    const mesh = ctx.attachSkinned(
      name,
      finalizeSkinnedGeometry(lPos, lUv, lCol, lSIdx, lSWgt, lIdx, { segV: lSegV, segT: lSegT }),
      mat,
      { kind: 'palazzo', side, outfitId }
    );

    registerClothGrid(ctx, name, 'palazzo', outfitId, 'denim', mesh, lPos, lSegV, lSegT, true, (v) =>
      v >= 0.88 ? 0 : Math.pow((0.88 - v) / 0.88, 1.4) * 0.85
    );
  }
}

function buildShoes(
  ctx: BuildContext,
  upperMat: THREE.Material,
  soleMat: THREE.Material,
  outfitId: OutfitId,
  prefix: string,
  chunky = true
) {
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    const anklePos = new THREE.Vector3();
    ctx.bones[`${side}Ankle`].getWorldPosition(anklePos);
    const localX = sign * 0.092 - anklePos.x;

    // Grounded sneaker/flat sole
    const soleGeo = new THREE.BoxGeometry(0.088, chunky ? 0.022 : 0.010, 0.242, 4, 1, 8);
    const sPos = soleGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const z = sPos.getZ(i);
      const x = sPos.getX(i);
      const taper = z > 0.05 ? 1 - (z - 0.05) * 2.2 : z < -0.07 ? 0.88 : 1.0;
      sPos.setX(i, x * Math.max(0.62, taper));
    }
    soleGeo.computeVertexNormals();
    soleGeo.translate(localX, (chunky ? 0.011 : 0.005) - anklePos.y + 0.0005, 0.036 - anklePos.z);
    ctx.geometries.push(soleGeo);
    const soleMesh = new THREE.Mesh(soleGeo, soleMat);
    soleMesh.name = `${prefix}_ShoeSole_${side}`;
    soleMesh.castShadow = true;
    soleMesh.receiveShadow = true;
    soleMesh.userData.grab = { kind: 'foot', side, outfitId };
    ctx.bones[`${side}Ankle`].add(soleMesh);

    // Sculpted upper dome
    const upGeo = new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
    upGeo.scale(0.044, chunky ? 0.058 : 0.034, 0.118);
    upGeo.translate(localX, (chunky ? 0.020 : 0.010) - anklePos.y, 0.034 - anklePos.z);
    ctx.geometries.push(upGeo);
    const upMesh = new THREE.Mesh(upGeo, upperMat);
    upMesh.name = `${prefix}_ShoeUpper_${side}`;
    upMesh.castShadow = true;
    upMesh.receiveShadow = true;
    upMesh.userData.grab = { kind: 'foot', side, outfitId };
    ctx.bones[`${side}Ankle`].add(upMesh);
  }
}

function buildShoulderBag(
  ctx: BuildContext,
  mat: THREE.Material,
  outfitId: OutfitId,
  prefix: string,
  side: HandSide,
  size: 'tote' | 'baguette' | 'mini'
) {
  const sign = side === 'left' ? 1 : -1;
  const chestPos = new THREE.Vector3();
  ctx.bones.chest.getWorldPosition(chestPos);

  const bagDrop = size === 'tote' ? 0.30 : size === 'baguette' ? 0.25 : 0.34;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(sign * 0.132, 1.402 - chestPos.y, 0.045),
    new THREE.Vector3(sign * 0.138, 1.422 - chestPos.y, -0.008),
    new THREE.Vector3(sign * 0.134, 1.400 - chestPos.y, -0.062),
    new THREE.Vector3(sign * 0.168, 1.402 - bagDrop - chestPos.y, -0.048),
    new THREE.Vector3(sign * 0.172, 1.402 - bagDrop - chestPos.y, 0.032),
  ]);
  const strapGeo = new THREE.TubeGeometry(curve, 24, size === 'mini' ? 0.006 : 0.010, 8, true);
  ctx.geometries.push(strapGeo);
  const strap = new THREE.Mesh(strapGeo, mat);
  strap.name = `${prefix}_BagStrap_${side}`;
  strap.castShadow = true;
  strap.userData.grab = { kind: 'kameez', side, outfitId };
  ctx.bones.chest.add(strap);

  // Soft rounded leather pouch silhouette instead of harsh sharp-edged cube
  const dims =
    size === 'tote'
      ? [0.036, 0.115, 0.105]
      : size === 'baguette'
        ? [0.030, 0.058, 0.092]
        : [0.026, 0.052, 0.072];
  const bodyGeo = new THREE.SphereGeometry(1, 20, 14);
  bodyGeo.scale(dims[0], dims[1], dims[2]);
  bodyGeo.translate(sign * 0.172, 1.402 - bagDrop - dims[1] * 0.82 - chestPos.y, -0.008);
  ctx.geometries.push(bodyGeo);
  const body = new THREE.Mesh(bodyGeo, mat);
  body.name = `${prefix}_BagBody_${side}`;
  body.castShadow = true;
  body.userData.grab = { kind: 'kameez', side, outfitId };
  ctx.bones.chest.add(body);
}

function buildSilverCrossNecklace(
  ctx: BuildContext,
  silverMat: THREE.Material,
  outfitId: OutfitId,
  prefix: string
) {
  const chestPos = new THREE.Vector3();
  ctx.bones.chest.getWorldPosition(chestPos);

  const chainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.052, 1.418 - chestPos.y, 0.010),
    new THREE.Vector3(-0.042, 1.380 - chestPos.y, 0.066),
    new THREE.Vector3(0.0, 1.340 - chestPos.y, 0.088),
    new THREE.Vector3(0.042, 1.380 - chestPos.y, 0.066),
    new THREE.Vector3(0.052, 1.418 - chestPos.y, 0.010),
  ]);
  const chainGeo = new THREE.TubeGeometry(chainCurve, 28, 0.0018, 6, false);
  ctx.geometries.push(chainGeo);
  const chain = new THREE.Mesh(chainGeo, silverMat);
  chain.name = `${prefix}_NecklaceChain`;
  chain.userData.grab = { kind: 'kameez', outfitId };
  ctx.bones.chest.add(chain);

  const vBar = new THREE.BoxGeometry(0.003, 0.022, 0.002);
  vBar.translate(0, 1.326 - chestPos.y, 0.092);
  ctx.geometries.push(vBar);
  const vMesh = new THREE.Mesh(vBar, silverMat);
  vMesh.name = `${prefix}_CrossV`;
  vMesh.userData.grab = { kind: 'kameez', outfitId };
  ctx.bones.chest.add(vMesh);

  const hBar = new THREE.BoxGeometry(0.015, 0.003, 0.002);
  hBar.translate(0, 1.330 - chestPos.y, 0.092);
  ctx.geometries.push(hBar);
  const hMesh = new THREE.Mesh(hBar, silverMat);
  hMesh.name = `${prefix}_CrossH`;
  hMesh.userData.grab = { kind: 'kameez', outfitId };
  ctx.bones.chest.add(hMesh);
}

/**
 * Outfit 4: Crisp white ribbed tank top + pastel yellow open zip-up fleece hoodie with hood collar,
 * metallic zipper track, ribbed cuffs/waistband, dropped puffy sleeves & blue wide-leg jeans.
 */
function buildYellowHoodieOutfit(ctx: BuildContext, mats: ExtraOutfitMaterials) {
  const outfitId: OutfitId = 'yellow_hoodie';
  const prefix = 'YellowHoodie';

  // Crisp white ribbed tank top sitting outside charcoal base tank top (0.0092) & covering bodice completely
  const wSegV = 36;
  const wSegT = 56;
  const wPos: number[] = [];
  const wUv: number[] = [];
  const wCol: number[] = [];
  const wSIdx: number[] = [];
  const wSWgt: number[] = [];
  const wIdx: number[] = [];
  for (let iv = 0; iv <= wSegV; iv++) {
    const v = iv / wSegV;
    const y = 0.990 + (1.352 - 0.990) * v;
    for (let it = 0; it <= wSegT; it++) {
      const u = it / wSegT;
      const theta = u * Math.PI * 2;
      const clearExtra = 0.0135 + smoothstep(1.22, 1.35, y) * 0.004;
      const p = evaluateTorsoPoint(y, theta, clearExtra, { includeClavicles: true, clothFolds: false });
      wPos.push(p.x, p.y, p.z);
      wUv.push(u * 2, v);
      wCol.push(0.99, 0.99, 0.98);
      const wChest = smoothstep(1.06, 1.22, y);
      const wSpine = (1 - wChest) * smoothstep(0.95, 1.06, y);
      const wHips = Math.max(0, 1 - wChest - wSpine);
      pushSkinWeight4(wSIdx, wSWgt, [
        [ctx.boneIdx.chest, wChest],
        [ctx.boneIdx.spine, wSpine],
        [ctx.boneIdx.hips, wHips],
      ]);
    }
  }
  const wRow = wSegT + 1;
  for (let iv = 0; iv < wSegV; iv++) {
    for (let it = 0; it < wSegT; it++) {
      const a = iv * wRow + it;
      const b = a + 1;
      const c = a + wRow;
      const d = c + 1;
      wIdx.push(a, b, d, a, d, c);
    }
  }
  ctx.attachSkinned(
    `${prefix}_WhiteTank`,
    finalizeSkinnedGeometry(wPos, wUv, wCol, wSIdx, wSWgt, wIdx, { segV: wSegV, segT: wSegT }),
    mats.whiteRibTank,
    { kind: 'kameez', outfitId }
  );

  // Open pastel-yellow zip-up fleece hoodie body (open front gap from -0.34..+0.34 rad so white tank shines cleanly!)
  const hSegV = 42;
  const hSegT = 72;
  const hPos: number[] = [];
  const hUv: number[] = [];
  const hCol: number[] = [];
  const hSIdx: number[] = [];
  const hSWgt: number[] = [];
  const hIdx: number[] = [];

  const tMin = 0.34;
  const tMax = Math.PI * 2 - 0.34;
  for (let iv = 0; iv <= hSegV; iv++) {
    const v = iv / hSegV;
    const y = 0.945 + (1.402 - 0.945) * v;
    const ribWaist = v < 0.12 ? -0.014 * (1 - v / 0.12) : 0;
    const fleeceBulk = 0.022 + Math.sin(v * Math.PI) * 0.014 + ribWaist;
    for (let it = 0; it <= hSegT; it++) {
      const u = it / hSegT;
      const theta = tMin + (tMax - tMin) * u;
      const p = evaluateTorsoPoint(Math.min(1.40, y), theta, fleeceBulk, {
        includeClavicles: true,
        clothFolds: false,
      });
      const edgeProx = Math.exp(-Math.pow(Math.min(u, 1 - u) / 0.06, 2));
      const pX = p.x + Math.sign(p.x) * edgeProx * 0.008;
      hPos.push(pX, p.y, p.z + edgeProx * 0.010);
      hUv.push(u, v);

      const shade = v < 0.12 ? 0.92 : 0.98 + Math.sin(u * Math.PI) * 0.03;
      hCol.push(shade, shade, shade * 0.97);

      const wChest = smoothstep(1.10, 1.24, y);
      const wSpine = smoothstep(0.92, 1.10, y) * (1 - wChest);
      const wHips = Math.max(0, 1 - wChest - wSpine);
      pushSkinWeight4(hSIdx, hSWgt, [
        [ctx.boneIdx.chest, wChest],
        [ctx.boneIdx.spine, wSpine],
        [ctx.boneIdx.hips, wHips],
      ]);
    }
  }
  const hRow = hSegT + 1;
  for (let iv = 0; iv < hSegV; iv++) {
    for (let it = 0; it < hSegT; it++) {
      const a = iv * hRow + it;
      const b = a + 1;
      const c = a + hRow;
      const d = c + 1;
      hIdx.push(a, b, d, a, d, c);
    }
  }
  const hoodieMesh = ctx.attachSkinned(
    `${prefix}_Body`,
    finalizeSkinnedGeometry(hPos, hUv, hCol, hSIdx, hSWgt, hIdx, { segV: hSegV, segT: hSegT }),
    mats.yellowFleece,
    { kind: 'kameez', outfitId }
  );
  registerClothGrid(ctx, `${prefix}_Body`, 'kameez', outfitId, 'fleece', hoodieMesh, hPos, hSegV, hSegT, false, (v) =>
    v >= 0.85 ? 0 : Math.pow((0.85 - v) / 0.85, 1.45) * 0.50
  );

  // Metallic silver open zipper tracks flanking both front edges
  const chestPos = new THREE.Vector3();
  ctx.bones.chest.getWorldPosition(chestPos);
  for (const sign of [-1, 1] as const) {
    const zCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sign * 0.050, 0.96 - chestPos.y, 0.120),
      new THREE.Vector3(sign * 0.058, 1.12 - chestPos.y, 0.132),
      new THREE.Vector3(sign * 0.068, 1.28 - chestPos.y, 0.122),
      new THREE.Vector3(sign * 0.064, 1.385 - chestPos.y, 0.072),
    ]);
    const zipGeo = new THREE.TubeGeometry(zCurve, 22, 0.0028, 6, false);
    ctx.geometries.push(zipGeo);
    const zip = new THREE.Mesh(zipGeo, mats.silver);
    zip.name = `${prefix}_Zipper_${sign > 0 ? 'L' : 'R'}`;
    zip.userData.grab = { kind: 'kameez', outfitId };
    ctx.bones.chest.add(zip);
  }

  // Soft plush draped hood collar peeking cleanly behind & flanking the neck
  const hoodGeo = new THREE.SphereGeometry(1, 20, 14);
  hoodGeo.scale(0.132, 0.056, 0.098);
  hoodGeo.rotateX(0.20);
  hoodGeo.translate(0, 1.406 - chestPos.y, -0.072);
  ctx.geometries.push(hoodGeo);
  const hood = new THREE.Mesh(hoodGeo, mats.yellowFleece);
  hood.name = `${prefix}_Hood`;
  hood.castShadow = true;
  hood.userData.grab = { kind: 'kameez', outfitId };
  ctx.bones.chest.add(hood);

  // Dropped puffy fleece sleeves with ribbed cuffs
  buildShoulderCaps(ctx, mats.yellowFleece, outfitId, prefix, 0.022);
  buildSleeve(ctx, mats.yellowFleece, outfitId, prefix, 'left', {
    endS: 0.475,
    basePad: 0.020,
    flareAmount: 0.012,
    fabric: 'fleece',
    ribCuff: true,
  });
  buildSleeve(ctx, mats.yellowFleece, outfitId, prefix, 'right', {
    endS: 0.475,
    basePad: 0.020,
    flareAmount: 0.012,
    fabric: 'fleece',
    ribCuff: true,
  });

  // Medium-wash blue wide-leg baggy jeans + cream sneakers
  buildBaggyJeans(ctx, mats.mediumBlueJeans, mats.silver, outfitId, prefix, 0.072);
  buildShoes(ctx, mats.creamSneaker, mats.sneakerSole, outfitId, prefix, true);
}

/**
 * Builds all 4 requested reference outfits alongside the default butter-yellow kameez ensemble.
 * Inactive outfits are hidden instantly and completely skipped by the PBD cloth solver.
 */
export function buildExtraOutfits(ctx: BuildContext): ExtraOutfitsBundle {
  const mats = createExtraOutfitMaterials();

  // 1. Magenta berry floral kurti + baggy indigo jeans + black tote + cream sneakers
  buildKurtiTop(ctx, mats.magentaKurti, 'magenta_kurti', 'MagentaKurti', {
    yBot: 0.565,
    slitTopY: 0.90,
    vDepth: 0.088,
    baseOffset: 0.0082,
    hemFlare: 0.028,
    sleeveEndS: 0.375,
    sleeveFlare: 0.004,
  });
  buildBaggyJeans(ctx, mats.indigoJeans, mats.silver, 'magenta_kurti', 'MagentaKurti', 0.062);
  buildShoulderBag(ctx, mats.blackLeather, 'magenta_kurti', 'MagentaKurti', 'left', 'tote');
  buildShoes(ctx, mats.creamSneaker, mats.sneakerSole, 'magenta_kurti', 'MagentaKurti', true);

  // 2. Dusty rose chikankari short kurti + charcoal wide jeans + brown baguette bag + dark flats
  buildKurtiTop(ctx, mats.roseKurti, 'rose_chikankari', 'RoseChikankari', {
    yBot: 0.775,
    slitTopY: 0.91,
    vDepth: 0.078,
    baseOffset: 0.008,
    hemFlare: 0.032,
    sleeveEndS: 0.355,
    sleeveFlare: 0.006,
    keyhole: true,
  });
  buildBaggyJeans(ctx, mats.charcoalJeans, mats.silver, 'rose_chikankari', 'RoseChikankari', 0.068);
  buildShoulderBag(ctx, mats.brownLeather, 'rose_chikankari', 'RoseChikankari', 'right', 'baguette');
  buildShoes(ctx, mats.darkFlat, mats.darkFlat, 'rose_chikankari', 'RoseChikankari', false);

  // 3. Off-white floral boho embroidered tunic + light grey wide jeans + black mini bag + silver cross necklace
  buildKurtiTop(ctx, mats.whiteBoho, 'white_floral', 'WhiteFloral', {
    yBot: 0.755,
    slitTopY: 0.88,
    vDepth: 0.095,
    baseOffset: 0.009,
    hemFlare: 0.036,
    sleeveEndS: 0.470,
    sleeveFlare: 0.044,
  });
  buildBaggyJeans(ctx, mats.lightGreyJeans, mats.silver, 'white_floral', 'WhiteFloral', 0.066);
  buildShoulderBag(ctx, mats.blackLeather, 'white_floral', 'WhiteFloral', 'right', 'mini');
  buildSilverCrossNecklace(ctx, mats.silver, 'white_floral', 'WhiteFloral');
  buildShoes(ctx, mats.creamSneaker, mats.sneakerSole, 'white_floral', 'WhiteFloral', true);

  // 4. Pastel butter-yellow open zip-up fleece hoodie + white tank + medium-wash blue wide jeans
  buildYellowHoodieOutfit(ctx, mats);

  return {
    materials: mats,
    dispose: () => mats.dispose(),
  };
}

/** Build only the reference outfit; no legacy body or extra accessories. */
export function buildReferenceOutfit(ctx:BuildContext){
 const mats=createReferenceOutfitMaterials(),start=ctx.meshes.length;
 const upper=buildReferenceKurtiUpper(ctx,mats.kurti);
 buildReferenceJeans(ctx,mats.denim,mats.seam);
 return {meshes:ctx.meshes.slice(start),kurtiMaterial:mats.kurti,sampleWaist:upper.sampleWaist,upperMesh:upper.mesh,dispose:mats.dispose};
}
