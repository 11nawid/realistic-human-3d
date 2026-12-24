import * as THREE from 'three';
import { appendWeldedRingCap, ensureTriangleRangeWinding } from '../../core/caps';
import type { FigureMaterials } from '../../core/materials';
import {
  clamp,
  finalizeSkinnedGeometry,
  pushSkinWeight4,
  skinTint,
} from '../../core/math';
import type { BuildContext, FingerName, HandSide } from '../../core/types';
import {
  evaluateFingerPoint,
  evaluateFingerWeights,
  evaluateNailPoint,
  HAND_FINGER_ANATOMY,
  mapFingerUV,
} from './handAnatomy';

const _tmpVec = new THREE.Vector3();

/**
 * Builds a closed, bevel-rimmed sculpted almond-oval fingernail plate directly
 * in the distal phalanx (b3) local coordinate frame, hugging the recessed dorsal nail bed.
 */
function buildSculptedNailGeometry(fName: FingerName, side: HandSide): THREE.BufferGeometry {
  const segU = 16;
  const segV = 14;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  // Top glossy dorsal plate
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const pt = evaluateNailPoint(fName, u, v, side, 'top');
      pos.push(pt.x, pt.y, pt.z);
      uv.push(pt.u, pt.v);
    }
  }

  const row = segU + 1;
  const topCount = (segV + 1) * row;

  // Underside plate (gives subtle realistic nail thickness & translucent free-edge depth)
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const pt = evaluateNailPoint(fName, u, v, side, 'bottom');
      pos.push(pt.x, pt.y, pt.z);
      uv.push(pt.u, pt.v);
    }
  }

  const sign = side === 'left' ? 1 : -1;
  // Top face triangles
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
  // Underside face triangles (opposite winding)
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
  // Stitch perimeter rim so free edge has clean solid bevelled thickness
  for (let iu = 0; iu < segU; iu++) {
    // Distal free edge (iv = segV)
    const t0 = segV * row + iu;
    const t1 = t0 + 1;
    const b0 = topCount + t0;
    const b1 = topCount + t1;
    idx.push(t0, b0, b1, t0, b1, t1);
    // Proximal cuticle edge (iv = 0)
    const pt0 = iu;
    const pt1 = iu + 1;
    const pb0 = topCount + pt0;
    const pb1 = topCount + pt1;
    idx.push(pt0, pt1, pb1, pt0, pb1, pb0);
  }
  for (let iv = 0; iv < segV; iv++) {
    // Radial side (iu = 0)
    const t0 = iv * row;
    const t1 = t0 + row;
    const b0 = topCount + t0;
    const b1 = topCount + t1;
    idx.push(t0, t1, b1, t0, b1, b0);
    // Ulnar side (iu = segU)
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

  // Guarantee top dorsal surface normal points outward (+sign * X)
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

export function buildFingerMesh(
  ctx: BuildContext,
  materials: FigureMaterials,
  side: HandSide,
  fName: FingerName
): void {
  const sign = side === 'left' ? 1 : -1;
  const spec = HAND_FINGER_ANATOMY[fName];
  const b1 = ctx.bones[`${side}_${fName}_1`];
  const b2 = ctx.bones[`${side}_${fName}_2`];
  const b3 = ctx.bones[`${side}_${fName}_3`];

  const totalLen = spec.lengths[0] + spec.lengths[1] + spec.lengths[2];
  const p1Y = spec.lengths[0];
  const p2Y = spec.lengths[0] + spec.lengths[1];
  const rootBack = fName === 'thumb' ? 0.016 : 0.015;

  ctx.root.updateMatrixWorld(true);
  const worldMat1 = b1.matrixWorld.clone();

  const segS = 44;
  const segT = 32;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  for (let is = 0; is <= segS; is++) {
    const v = is / segS;
    const d = -rootBack + v * (totalLen + rootBack);
    const vJoint = clamp(d / totalLen, 0.0, 1.0);

    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2;
      const sample = evaluateFingerPoint(fName, d, theta, side, rootBack);

      _tmpVec.set(sample.lx, sample.ly, sample.lz).applyMatrix4(worldMat1);
      pos.push(_tmpVec.x, _tmpVec.y, _tmpVec.z);
      const [uu, vv] = mapFingerUV(vJoint, sample.cosTheta);
      uv.push(uu, vv);

      const [cr, cg, cb] = skinTint(sample.rBoost, sample.gShift, sample.bShift, sample.ao);
      col.push(cr, cg, cb);

      const [w1, w2, w3] = evaluateFingerWeights(d, p1Y, p2Y, Math.cos(theta));
      pushSkinWeight4(sIdx, sWgt, [
        [ctx.boneIdx[b1.name], w1],
        [ctx.boneIdx[b2.name], w2],
        [ctx.boneIdx[b3.name], w3],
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
      idx.push(a, b, d, a, d, c);
    }
  }

  // Ensure finger wall normals point outward away from bone centerline BEFORE adding caps
  const sampleCenterA = new THREE.Vector3(0, rootBack, 0).applyMatrix4(worldMat1);
  const sampleCenterB = new THREE.Vector3(0, -totalLen, 0).applyMatrix4(worldMat1);
  const axisX = sampleCenterB.x - sampleCenterA.x;
  const axisY = sampleCenterB.y - sampleCenterA.y;
  const axisZ = sampleCenterB.z - sampleCenterA.z;
  const axisLenSq = axisX * axisX + axisY * axisY + axisZ * axisZ || 1;
  ensureTriangleRangeWinding(pos, idx, 0, idx.length, (ax, ay, az, nx, ny, nz) => {
    const t = ((ax - sampleCenterA.x) * axisX + (ay - sampleCenterA.y) * axisY + (az - sampleCenterA.z) * axisZ) / axisLenSq;
    const cx = sampleCenterA.x + axisX * t;
    const cy = sampleCenterA.y + axisY * t;
    const cz = sampleCenterA.z + axisZ * t;
    return (ax - cx) * nx + (ay - cy) * ny + (az - cz) * nz;
  });

  // Solid root cap closing the proximal base inside the palm
  const rootDir = new THREE.Vector3(0, 1, 0).transformDirection(worldMat1);
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: 0,
    segCount: segT,
    outwardDir: [rootDir.x, rootDir.y, rootDir.z],
    domeHeight: 0.0008,
    radialRings: 1,
    colorTint: [0.90, 0.76, 0.70],
    fixedUV: [0.5, 0.5],
  });

  // Solid fingertip apex cap sealing any distal pinhole seamlessly without poking past pad
  const tipDir = new THREE.Vector3(0, -1, 0).transformDirection(worldMat1);
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: segS * row,
    segCount: segT,
    outwardDir: [tipDir.x, tipDir.y, tipDir.z],
    domeHeight: 0.0003,
    radialRings: 1,
    colorTint: [1.0, 0.98, 0.97],
    fixedUV: [0.5, 0.5],
  });

  const geo = finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segS, segT });

  ctx.attachSkinned(`${side}_${fName}`, geo, materials.handFingerSkin, {
    kind: 'finger',
    side,
    finger: fName,
  });

  // Sculpted closed-edge almond-oval keratin fingernail plate hugging the recessed dorsal nail bed
  const nailGeo = buildSculptedNailGeometry(fName, side);
  ctx.geometries.push(nailGeo);
  const nailMesh = new THREE.Mesh(nailGeo, materials.nail);
  nailMesh.name = `${side}_${fName}_nail`;
  nailMesh.castShadow = false;
  nailMesh.receiveShadow = true;
  nailMesh.userData.grab = { kind: 'finger', side, finger: fName };
  b3.add(nailMesh);
  void sign;
}
