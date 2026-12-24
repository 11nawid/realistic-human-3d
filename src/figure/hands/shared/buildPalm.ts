import * as THREE from 'three';
import { appendWeldedRingCap, ensureTriangleRangeWinding } from '../../core/caps';
import type { FigureMaterials } from '../../core/materials';
import {
  clamp,
  finalizeSkinnedGeometry,
  gauss,
  lerp,
  pushSkinWeight4,
  skinTint,
  smoothstep,
} from '../../core/math';
import type { BuildContext, FingerName, HandSide } from '../../core/types';
import {
  evaluatePalmPoint,
  HAND_FINGER_ANATOMY,
  HAND_METRICS,
  mapPalmUV,
} from './handAnatomy';

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpVecC = new THREE.Vector3();
const _tmpVecD = new THREE.Vector3();

/**
 * Builds a seamless sloped interdigital skin web bridge between two adjacent finger bases
 * (or the broad fleshy first dorsal interosseous web between thumb and index).
 * Weighted across wrist + both adjacent proximal phalanges so spreading fingers stretches
 * the skin fold organically like a real human hand.
 */
function buildInterdigitalWeb(
  ctx: BuildContext,
  materials: FigureMaterials,
  side: HandSide,
  fingerA: FingerName,
  fingerB: FingerName,
  isThumbWeb: boolean
): void {
  const sign = side === 'left' ? 1 : -1;
  ctx.root.updateMatrixWorld(true);

  const wristBone = ctx.bones[`${side}Wrist`];
  const bA1 = ctx.bones[`${side}_${fingerA}_1`];
  const bB1 = ctx.bones[`${side}_${fingerB}_1`];
  const wristWorld = new THREE.Vector3();
  wristBone.getWorldPosition(wristWorld);

  const specA = HAND_FINGER_ANATOMY[fingerA];
  const specB = HAND_FINGER_ANATOMY[fingerB];

  // World-space anchor lines along the facing sides of fingerA and fingerB
  const aBaseMat = bA1.matrixWorld;
  const bBaseMat = bB1.matrixWorld;

  const segU = isThumbWeb ? 16 : 12; // across from finger A to finger B
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  // Clean closed pillow manifold looping around the web cross-section (theta in [0..2PI])
  // u = 0 at fingerA root -> u = 1 at fingerB root; theta wraps dorsal -> distal saddle -> palmar -> proximal palm
  const segSpan = segU;
  const segWrap = 20;
  const spanCenters: Array<[number, number, number]> = [];
  for (let iu = 0; iu <= segSpan; iu++) {
    const u = iu / segSpan; // 0 = fingerA, 1 = fingerB
    const uDip = Math.sin(u * Math.PI);
    const dEndA = isThumbWeb ? specA.lengths[0] * 0.42 : specA.lengths[0] * (specA.webHeight - 0.03);
    const dEndB = isThumbWeb ? specB.lengths[0] * 0.11 : specB.lengths[0] * (specB.webHeight - 0.03);
    const dBaseA = isThumbWeb ? -0.011 : -0.014;
    const dBaseB = isThumbWeb ? -0.032 : -0.014;

    // Gentle U-shaped saddle pullback between adjacent fingers
    const distDip = uDip * (isThumbWeb ? 0.0040 : 0.0032);

    const aProx = _tmpVecA.set(0, -dBaseA, 0).applyMatrix4(aBaseMat).clone();
    const bProx = _tmpVecB.set(0, -dBaseB, 0).applyMatrix4(bBaseMat).clone();
    const aDist = _tmpVecC.set(0, -dEndA, 0).applyMatrix4(aBaseMat).clone();
    const bDist = _tmpVecD.set(0, -dEndB, 0).applyMatrix4(bBaseMat).clone();

    const pProxX = lerp(aProx.x, bProx.x, u);
    const pProxY = lerp(aProx.y, bProx.y, u);
    const pProxZ = lerp(aProx.z, bProx.z, u);

    const pDistX = lerp(aDist.x, bDist.x, u);
    const pDistY = lerp(aDist.y, bDist.y, u) + distDip;
    const pDistZ = lerp(aDist.z, bDist.z, u);

    // Center & half-vector along distal-proximal axis
    const midX = (pProxX + pDistX) * 0.5;
    const midY = (pProxY + pDistY) * 0.5;
    const midZ = (pProxZ + pDistZ) * 0.5;
    spanCenters.push([midX, midY, midZ]);
    const dirX = (pDistX - pProxX) * 0.5;
    const dirY = (pDistY - pProxY) * 0.5;
    const dirZ = (pDistZ - pProxZ) * 0.5;

    // Taper smoothly deep inside both finger shafts so zero lip or tab ever protrudes on wide spread
    const endFade = 0.28 + 0.72 * Math.min(smoothstep(0.0, 0.28, u), smoothstep(0.0, 0.28, 1.0 - u));
    const maxThick = isThumbWeb
      ? lerp(0.0074, 0.0062, u) * (0.78 + 0.22 * uDip) * endFade
      : lerp(specA.depths[0], specB.depths[0], u) * 0.74 * (0.82 + 0.18 * uDip) * endFade;

    for (let it = 0; it <= segWrap; it++) {
      const w = it / segWrap;
      const theta = w * Math.PI * 2;
      const along = Math.cos(theta); // +1 = distal free edge, -1 = proximal buried in palm
      const thicknessSin = Math.sin(theta); // +1 = dorsal, -1 = palmar

      // Plush rolled skin margin tapering gently toward distal saddle; slightly recessed palmarly
      const edgeTaper = lerp(1.0, 0.40, smoothstep(-0.28, 1.0, along));
      const palmarTrim = thicknessSin < 0 ? 0.86 : 1.0;
      const slopeShift = smoothstep(-0.2, 1.0, along) * (isThumbWeb ? -0.0012 : -0.0018) * uDip;
      const thickOffset = sign * (thicknessSin * maxThick * edgeTaper * palmarTrim + slopeShift);

      // Soft dorsal first interosseous fullness across thumb-index purlicue
      const musclePuff = isThumbWeb ? Math.max(0, thicknessSin) * gauss(u, 0.50, 0.38) * 0.0028 * (1 - Math.max(0, along) * 0.62) : 0;

      const px = midX + dirX * along + thickOffset + sign * musclePuff;
      const py = midY + dirY * along;
      const pz = midZ + dirZ * along;

      pos.push(px, py, pz);
      // Use crease-free mid-dorsal/mid-palmar zone of palm atlas so webs never pick up sharp palm lines
      const [uu, vv] = mapPalmUV(lerp(-0.18, 0.18, u), lerp(0.18, 0.40, w), thicknessSin);
      uv.push(uu, vv);

      const saddleAO = 1.0 - 0.11 * smoothstep(0.12, 1.0, along) * uDip - 0.06 * (1 - Math.abs(thicknessSin));
      const warmEdge = smoothstep(0.28, 1.0, along) * 0.036;
      const [cr, cg, cb] = skinTint(warmEdge, -warmEdge * 0.32, -warmEdge * 0.38, saddleAO);
      col.push(cr, cg, cb);

      const wDist = smoothstep(-0.7, 0.85, along);
      const wWrist = 1.0 - wDist * (isThumbWeb ? 0.82 : 0.72);
      const wA = (1.0 - wWrist) * (1.0 - u);
      const wB = (1.0 - wWrist) * u;
      pushSkinWeight4(sIdx, sWgt, [
        [ctx.boneIdx[`${side}Wrist`], wWrist],
        [ctx.boneIdx[bA1.name], wA],
        [ctx.boneIdx[bB1.name], wB],
      ]);
    }
  }

  const row = segWrap + 1;
  for (let iu = 0; iu < segSpan; iu++) {
    for (let it = 0; it < segWrap; it++) {
      const a = iu * row + it;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, d, b, a, c, d);
    }
  }

  // Ensure pillow wall normals face outward away from the web centerline BEFORE adding caps
  const midC = spanCenters[Math.floor(segSpan / 2)];
  ensureTriangleRangeWinding(pos, idx, 0, idx.length, (ax, ay, az, nx, ny, nz) => {
    return (ax - midC[0]) * nx + (ay - midC[1]) * ny + (az - midC[2]) * nz;
  });

  // Seal both span ends solidly so no hollow opening exists even inside finger junctions
  const c0 = spanCenters[0];
  const c1 = spanCenters[1];
  const cN = spanCenters[segSpan];
  const cPm = spanCenters[segSpan - 1];
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: 0,
    segCount: segWrap,
    outwardDir: [c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]],
    domeHeight: 0.0004,
    radialRings: 1,
    colorTint: [0.94, 0.84, 0.80],
    fixedUV: [0.5, 0.5],
  });
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: segSpan * row,
    segCount: segWrap,
    outwardDir: [cN[0] - cPm[0], cN[1] - cPm[1], cN[2] - cPm[2]],
    domeHeight: 0.0004,
    radialRings: 1,
    colorTint: [0.94, 0.84, 0.80],
    fixedUV: [0.5, 0.5],
  });

  const geo = finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segSpan, segT: segWrap });

  ctx.attachSkinned(`${side}Web_${fingerA}_${fingerB}`, geo, materials.handPalmSkin, {
    kind: 'hand',
    side,
  });
}

export function buildPalmMesh(ctx: BuildContext, materials: FigureMaterials, side: HandSide): void {
  const wristBone = ctx.bones[`${side}Wrist`];
  const wristPos = new THREE.Vector3();
  wristBone.getWorldPosition(wristPos);

  const segY = 48;
  const segT = 64;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  const knuckleBoneZones: Array<{ name: FingerName; centerS: number; sigma: number }> = [
    { name: 'index', centerS: 0.70, sigma: 0.24 },
    { name: 'middle', centerS: 0.22, sigma: 0.24 },
    { name: 'ring', centerS: -0.26, sigma: 0.24 },
    { name: 'pinky', centerS: -0.71, sigma: 0.24 },
  ];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2;
      const sinT = Math.sin(theta);

      const sample = evaluatePalmPoint(v, theta, side);
      const tDist = clamp(-sample.y / HAND_METRICS.palmLength, 0, 1);
      pos.push(wristPos.x + sample.x, wristPos.y + sample.y, wristPos.z + sample.z);
      const [uu, vv] = mapPalmUV(sinT, tDist, sample.cosTheta);
      uv.push(uu, vv);

      const [cr, cg, cb] = skinTint(sample.rBoost, sample.gShift, sample.bShift, sample.ao);
      col.push(cr, cg, cb);
      const weights: Array<[number, number]> = [];
      const knuckleBlend = smoothstep(0.66, 1.00, tDist) * 0.62;
      const thumbBlend =
        gauss(tDist, 0.34, 0.20) * Math.max(0, sinT) * smoothstep(0.35, 0.92, sinT) * 0.32;

      const remainingWrist = Math.max(0.14, 1.0 - knuckleBlend - thumbBlend);
      weights.push([ctx.boneIdx[`${side}Wrist`], remainingWrist]);

      if (knuckleBlend > 0.002) {
        let zSum = 0;
        const zVals = knuckleBoneZones.map((kz) => {
          const val = gauss(sinT, kz.centerS, kz.sigma);
          zSum += val;
          return val;
        });
        const norm = zSum || 1;
        for (let k = 0; k < knuckleBoneZones.length; k++) {
          const w = (zVals[k] / norm) * knuckleBlend;
          if (w > 0.005) {
            weights.push([ctx.boneIdx[`${side}_${knuckleBoneZones[k].name}_1`], w]);
          }
        }
      }

      if (thumbBlend > 0.002) {
        weights.push([ctx.boneIdx[`${side}_thumb_1`], thumbBlend]);
      }

      pushSkinWeight4(sIdx, sWgt, weights);
    }
  }

  const row = segT + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let it = 0; it < segT; it++) {
      const a = iy * row + it;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }

  // Ensure palm wall normals point outward away from palm centerline BEFORE adding caps
  ensureTriangleRangeWinding(pos, idx, 0, idx.length, (ax, _ay, az, nx, _ny, nz) => {
    return (ax - wristPos.x) * nx + (az - wristPos.z) * nz;
  });

  // Watertight solid wrist cross-section cap sealing the EXACT animated wrist ellipse
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: 0,
    segCount: segT,
    outwardDir: [0, 1, 0],
    domeHeight: 0.0024,
    radialRings: 2,
    colorTint: [0.88, 0.72, 0.66],
    replaceColor: true,
    fixedUV: [0.5, 0.5],
  });

  // Watertight solid distal knuckle cap closing the base behind all 4 fingers seamlessly
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: segY * row,
    segCount: segT,
    outwardDir: [0, -1, 0],
    domeHeight: 0.0008,
    radialRings: 2,
    colorTint: [0.96, 0.88, 0.84],
    fixedUV: [0.5, 0.5],
  });

  const geo = finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segY, segT });
  ctx.attachSkinned(`${side}Palm`, geo, materials.handPalmSkin, { kind: 'hand', side });

  buildInterdigitalWeb(ctx, materials, side, 'thumb', 'index', true);
  buildInterdigitalWeb(ctx, materials, side, 'index', 'middle', false);
  buildInterdigitalWeb(ctx, materials, side, 'middle', 'ring', false);
  buildInterdigitalWeb(ctx, materials, side, 'ring', 'pinky', false);
}
