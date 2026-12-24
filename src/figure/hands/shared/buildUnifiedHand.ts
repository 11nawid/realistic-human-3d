import * as THREE from 'three';
import type { FigureMaterials } from '../../core/materials';
import { clamp, lerp, pushSkinWeight4, smoothstep } from '../../core/math';
import type { BuildContext, FingerName, HandSide } from '../../core/types';
import { HAND_FINGER_ANATOMY } from './handAnatomy';
import {
  computeUnifiedHandWeights,
  evaluateUnifiedHandColor,
  evaluateUnifiedHandSdf,
  type HandBoneChainData,
  type HandSdfRig,
  measureRingFingerRadii,
} from './handSdf';
import { extractSurfaceNets } from './surfaceNets';

const FINGER_LIST: readonly FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** Builds a HandSdfRig directly from the live skeleton rest pose in wrist-local space. */
export function createHandSdfRigFromBones(
  ctx: BuildContext,
  side: HandSide
): { rig: HandSdfRig; wristWorldMat: THREE.Matrix4 } {
  const sign = side === 'left' ? 1 : -1;
  ctx.root.updateMatrixWorld(true);

  const wristBone = ctx.bones[`${side}Wrist`];
  const wristWorldMat = wristBone.matrixWorld.clone();
  const invWrist = wristWorldMat.clone().invert();

  const toWristPos = (obj: THREE.Object3D, localY = 0): [number, number, number] => {
    const v = new THREE.Vector3(0, localY, 0).applyMatrix4(obj.matrixWorld).applyMatrix4(invWrist);
    return [v.x, v.y, v.z];
  };
  const toWristDir = (obj: THREE.Object3D, dx: number, dy: number, dz: number): [number, number, number] => {
    const qWorld = obj.getWorldQuaternion(new THREE.Quaternion());
    const qInvWrist = wristBone.getWorldQuaternion(new THREE.Quaternion()).invert();
    const v = new THREE.Vector3(dx, dy, dz).applyQuaternion(qWorld).applyQuaternion(qInvWrist).normalize();
    return [v.x, v.y, v.z];
  };

  const fingers = {} as Record<FingerName, HandBoneChainData>;
  for (const fName of FINGER_LIST) {
    const b1 = ctx.bones[`${side}_${fName}_1`];
    const b2 = ctx.bones[`${side}_${fName}_2`];
    const b3 = ctx.bones[`${side}_${fName}_3`];
    const spec = HAND_FINGER_ANATOMY[fName];

    fingers[fName] = {
      name: fName,
      p0: toWristPos(b1, 0),
      p1: toWristPos(b2, 0),
      p2: toWristPos(b3, 0),
      p3: toWristPos(b3, -spec.lengths[2]),
      dorsal1: toWristDir(b1, sign, 0, 0),
      dorsal2: toWristDir(b2, sign, 0, 0),
      dorsal3: toWristDir(b3, sign, 0, 0),
      lat1: toWristDir(b1, 0, 0, 1),
      lat2: toWristDir(b2, 0, 0, 1),
      lat3: toWristDir(b3, 0, 0, 1),
      idx1: ctx.boneIdx[b1.name],
      idx2: ctx.boneIdx[b2.name],
      idx3: ctx.boneIdx[b3.name],
    };
  }

  return {
    rig: {
      side,
      sign,
      wristIdx: ctx.boneIdx[`${side}Wrist`],
      fingers,
    },
    wristWorldMat,
  };
}

/**
 * Projects a point radially onto the exact SDF nail bed surface along the
 * distal phalanx dorsal direction so every fingernail hugs flush with zero gap.
 */
function buildFittedNailGeometry(
  rig: HandSdfRig,
  fName: FingerName,
  side: HandSide
): THREE.BufferGeometry {
  const sign = side === 'left' ? 1 : -1;
  const spec = HAND_FINGER_ANATOMY[fName];
  const f = rig.fingers[fName];
  const L3 = spec.lengths[2];

  // Express distal axis in b3-local space by converting SDF surface hit back to b3 local frame
  const segU = 16;
  const segV = 14;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const nailStart = L3 * spec.nailStartRatio;
  const nailLen = L3 * spec.nailLengthRatio;
  const maxHalfW = spec.widths[3] * spec.nailWidthRatio * 0.90;

  // Orthonormal basis of b3 in wrist-local space
  const ax = f.dorsal3;
  const az = f.lat3;
  const ay: [number, number, number] = [
    f.p3[0] - f.p2[0],
    f.p3[1] - f.p2[1],
    f.p3[2] - f.p2[2],
  ];
  const ayLen = Math.hypot(ay[0], ay[1], ay[2]) || 1;
  ay[0] /= ayLen;
  ay[1] /= ayLen;
  ay[2] /= ayLen;

  const findSurfaceHeight = (sAlong: number, latOff: number): number => {
    const bx = f.p2[0] + ay[0] * sAlong + az[0] * latOff;
    const by = f.p2[1] + ay[1] * sAlong + az[1] * latOff;
    const bz = f.p2[2] + ay[2] * sAlong + az[2] * latOff;
    let lo = 0.0;
    let hi = spec.depths[2] * 1.45;
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) * 0.5;
      const val = evaluateUnifiedHandSdf(
        rig,
        bx + ax[0] * mid,
        by + ax[1] * mid,
        bz + ax[2] * mid
      );
      if (val < 0) lo = mid;
      else hi = mid;
    }
    return (lo + hi) * 0.5;
  };

  for (const layer of ['top', 'bottom'] as const) {
    for (let iv = 0; iv <= segV; iv++) {
      const vRaw = iv / segV;
      const baseRound = Math.max(
        0.48,
        Math.pow(Math.max(0, Math.sin(clamp(vRaw / 0.25, 0, 1) * Math.PI * 0.5)), 0.42)
      );
      const tipRound = Math.max(
        0.44,
        Math.pow(Math.max(0, Math.cos(clamp((vRaw - 0.72) / 0.28, 0, 1) * Math.PI * 0.5)), 0.44)
      );
      const widthScale = Math.min(baseRound, tipRound);

      for (let iu = 0; iu <= segU; iu++) {
        const uRaw = iu / segU;
        const uSym = uRaw * 2 - 1;

        const cuticleCurve = -0.0005 * (1 - uSym * uSym);
        const tipCurve = (fName === 'thumb' ? 0.0006 : 0.0008) * (1 - uSym * uSym);
        const sAlong = Math.min(
          L3 * 0.945,
          nailStart + vRaw * nailLen + lerp(cuticleCurve, tipCurve, vRaw)
        );
        const latOff = uSym * maxHalfW * (0.76 + 0.24 * widthScale);

        const hBed = findSurfaceHeight(sAlong, latOff);
        const edgeFade = 1 - Math.pow(Math.abs(uSym), 2.4);
        const rootFade = smoothstep(0.0, 0.18, vRaw);
        const tipFade = 1 - smoothstep(0.90, 1.0, vRaw) * 0.35;
        // Seat underside slightly tucked inside sculpted nail bed recess with subtle keratin plate crown
        const thick =
          layer === 'top'
            ? (0.00014 + 0.00028 * edgeFade * rootFade) * tipFade + 0.00009
            : -0.00006 * (1 - rootFade * 0.5);

        // Convert to b3 local frame: local X = sign * h, local Y = -sAlong, local Z = latOff
        pos.push(sign * (hBed + thick), -sAlong, latOff);
        uv.push(uRaw, vRaw);
      }
    }
  }

  const row = segU + 1;
  const topCount = (segV + 1) * row;

  // Top face
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      if (sign === 1) {
        idx.push(a, c, d, a, d, b);
      } else {
        idx.push(a, b, d, a, d, c);
      }
    }
  }
  // Underside face
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = topCount + iv * row + iu;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      if (sign === 1) {
        idx.push(a, b, d, a, d, c);
      } else {
        idx.push(a, c, d, a, d, b);
      }
    }
  }
  // Stitch perimeter cleanly
  for (let iu = 0; iu < segU; iu++) {
    const t0 = segV * row + iu;
    const t1 = t0 + 1;
    const b0 = topCount + t0;
    const b1 = topCount + t1;
    idx.push(t0, b0, b1, t0, b1, t1);
    const pt0 = iu;
    const pt1 = iu + 1;
    const pb0 = topCount + pt0;
    const pb1 = topCount + pt1;
    idx.push(pt0, pt1, pb1, pt0, pb1, pb0);
  }
  for (let iv = 0; iv < segV; iv++) {
    const t0 = iv * row;
    const t1 = t0 + row;
    const b0 = topCount + t0;
    const b1 = topCount + t1;
    idx.push(t0, t1, b1, t0, b1, b0);
    const ut0 = iv * row + segU;
    const ut1 = ut0 + row;
    const ub0 = topCount + ut0;
    const ub1 = topCount + ut1;
    idx.push(ut0, ub0, ub1, ut0, ub1, ut1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  // Guarantee top dorsal normal points outward (+sign * X)
  const nAttr = geo.attributes.normal as THREE.BufferAttribute;
  const midIdx = Math.floor(segV * 0.5) * row + Math.floor(segU * 0.5);
  if (nAttr.getX(midIdx) * sign < 0) {
    const idxAttr = geo.getIndex();
    if (idxAttr) {
      const arr = idxAttr.array as Uint16Array | Uint32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const tmp = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = tmp;
      }
      idxAttr.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }
  return geo;
}

/**
 * Builds ONE single, watertight, seamless, anatomically sculpted human hand SkinnedMesh
 * (fusing wrist, palm, thenar/hypothenar pads, purlicue thumb web, all 3 interdigital webs,
 * knuckles, all 5 fingers, and recessed nail beds into ONE continuous skin manifold!),
 * plus 5 SDF-fitted squoval keratin fingernail plates and exact ring-fit metadata.
 */
export function buildUnifiedHandMesh(
  ctx: BuildContext,
  materials: FigureMaterials,
  side: HandSide
): void {
  const { rig, wristWorldMat } = createHandSdfRigFromBones(ctx, side);

  // Measure tight dynamic bounds around all bone tips + generous margin
  let minX = -0.044;
  let maxX = 0.044;
  let minY = -0.188;
  let maxY = 0.020;
  let minZ = -0.056;
  let maxZ = 0.088;

  for (const fName of FINGER_LIST) {
    const f = rig.fingers[fName];
    for (const p of [f.p0, f.p1, f.p2, f.p3]) {
      minX = Math.min(minX, p[0] - 0.020);
      maxX = Math.max(maxX, p[0] + 0.020);
      minY = Math.min(minY, p[1] - 0.016);
      maxY = Math.max(maxY, p[1] + 0.016);
      minZ = Math.min(minZ, p[2] - 0.020);
      maxZ = Math.max(maxZ, p[2] + 0.020);
    }
  }

  const sdf = (x: number, y: number, z: number) => evaluateUnifiedHandSdf(rig, x, y, z);

  // 2.4 mm isotropic surface nets + 8 silky Taubin passes (~4x faster load, zero stair-stepping!)
  const extracted = extractSurfaceNets({
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    step: 0.0024,
    sdf,
    smoothIterations: 8,
    projectIterations: 0,
  });

  const vCount = extracted.positions.length / 3;
  const worldPos = new Float32Array(vCount * 3);
  const worldNorm = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const colors = new Float32Array(vCount * 3);
  const palmarAttr = new Float32Array(vCount);
  const anatomyAttr = new Float32Array(vCount * 4);
  const restPosAttr = new Float32Array(vCount * 3);
  const restNormAttr = new Float32Array(vCount * 3);
  const sIdx: number[] = [];
  const sWgt: number[] = [];

  const nMat = new THREE.Matrix3().getNormalMatrix(wristWorldMat);
  const _p = new THREE.Vector3();
  const _n = new THREE.Vector3();
  const _c = new THREE.Color();

  for (let i = 0; i < vCount; i++) {
    const i3 = i * 3;
    const lx = extracted.positions[i3];
    const ly = extracted.positions[i3 + 1];
    const lz = extracted.positions[i3 + 2];
    const lnx = extracted.normals[i3];
    const lny = extracted.normals[i3 + 1];
    const lnz = extracted.normals[i3 + 2];

    restPosAttr[i3] = lx;
    restPosAttr[i3 + 1] = ly;
    restPosAttr[i3 + 2] = lz;
    restNormAttr[i3] = lnx;
    restNormAttr[i3 + 1] = lny;
    restNormAttr[i3 + 2] = lnz;

    // Vertex color & anatomical shading zones computed in exact rest wrist space
    const tone = evaluateUnifiedHandColor(rig, lx, ly, lz, lnx, lny, lnz);
    _c.setRGB(tone.r, tone.g, tone.b);
    _c.convertSRGBToLinear();
    colors[i3] = _c.r;
    colors[i3 + 1] = _c.g;
    colors[i3 + 2] = _c.b;
    palmarAttr[i] = tone.palmarFactor;
    const i4 = i * 4;
    anatomyAttr[i4] = tone.palmarFactor;
    anatomyAttr[i4 + 1] = tone.creaseDepth;
    anatomyAttr[i4 + 2] = tone.tipWarmth;
    anatomyAttr[i4 + 3] = tone.veinStrength;

    // Continuous micro-skin normal-map UVs (albedo/roughness/height use triplanar aRestPos/aRestNorm!)
    uvs[i * 2] = lz * 12.0 + lx * 3.0 + 0.5;
    uvs[i * 2 + 1] = -ly * 12.0 + lx * 2.5 + 0.5;

    // Transform vertex position & normal from wrist-local rest frame to figure root world frame
    _p.set(lx, ly, lz).applyMatrix4(wristWorldMat);
    worldPos[i3] = _p.x;
    worldPos[i3 + 1] = _p.y;
    worldPos[i3 + 2] = _p.z;

    _n.set(lnx, lny, lnz).applyMatrix3(nMat).normalize();
    worldNorm[i3] = _n.x;
    worldNorm[i3 + 1] = _n.y;
    worldNorm[i3 + 2] = _n.z;

    const weights = computeUnifiedHandWeights(rig, lx, ly, lz);
    pushSkinWeight4(sIdx, sWgt, weights);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(worldPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(worldNorm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aPalmar', new THREE.BufferAttribute(palmarAttr, 1));
  geo.setAttribute('aAnatomy', new THREE.BufferAttribute(anatomyAttr, 4));
  geo.setAttribute('aRestPos', new THREE.BufferAttribute(restPosAttr, 3));
  geo.setAttribute('aRestNorm', new THREE.BufferAttribute(restNormAttr, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sWgt, 4));
  geo.setIndex(new THREE.BufferAttribute(extracted.indices, 1));
  geo.computeBoundingSphere();

  // Named ${side}Palm so existing body-part isolation, soft-tissue updates & tests work cleanly
  ctx.attachSkinned(`${side}Palm`, geo, materials.handUnifiedSkin, { kind: 'hand', side });

  // Measure exact ring finger outer surface radius & stash on bone so buildRings hugs flush!
  const ringBone = ctx.bones[`${side}_ring_1`];
  if (ringBone) {
    ringBone.userData.ringFit = measureRingFingerRadii(rig, 0.45);
  }

  // Build 5 SDF-fitted squoval keratin fingernail plates attached directly to distal phalanges (b3)
  for (const fName of FINGER_LIST) {
    const b3 = ctx.bones[`${side}_${fName}_3`];
    const nailGeo = buildFittedNailGeometry(rig, fName, side);
    ctx.geometries.push(nailGeo);
    const nailMesh = new THREE.Mesh(nailGeo, materials.nail);
    nailMesh.name = `${side}_${fName}_nail`;
    nailMesh.castShadow = false;
    nailMesh.receiveShadow = true;
    nailMesh.userData.grab = { kind: 'finger', side, finger: fName };
    b3.add(nailMesh);
  }
}
