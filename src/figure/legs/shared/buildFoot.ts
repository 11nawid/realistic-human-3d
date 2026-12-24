import * as THREE from 'three';
import { appendWeldedRingCap, ensureTriangleRangeWinding } from '../../core/caps';
import { ANATOMY, TOE_SPECS } from '../../core/dimensions';
import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  gauss,
  pushSkinWeight4,
  skinTint,
  smoothstep,
} from '../../core/math';
import type { BuildContext, HandSide } from '../../core/types';

export function buildFootMesh(ctx: BuildContext, materials: FigureMaterials, side: HandSide): void {
  const sign = side === 'left' ? 1 : -1;
  const anklePos = new THREE.Vector3();
  ctx.bones[`${side}Ankle`].getWorldPosition(anklePos);
  const footAxisX = sign * 0.092;

  const segZ = 28;
  const segT = 30;
  const zMin = ANATOMY.heelZ - 0.008;
  const zMax = 0.148;

  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ;
    const z = zMin + (zMax - zMin) * v;

    const heelRound = Math.sqrt(Math.max(0.0, Math.min(1.0, v / 0.18)));
    const tipRound = Math.sqrt(Math.max(0.0, Math.min(1.0, (1.0 - v) / 0.14)));
    const topY =
      (0.084 * gauss(v, 0.25, 0.28) +
        0.052 * (1 - v) * smoothstep(0.0, 0.16, v) +
        0.025 * smoothstep(0.28, 0.85, v)) *
        (0.54 + 0.46 * heelRound) *
        (0.18 + 0.82 * tipRound) +
      0.004;
    const baseY = 0.0005 + (1 - heelRound) * 0.012 + (1 - tipRound) * 0.004;
    const midY = (topY + baseY) * 0.5;
    const halfH = Math.max(0.002, (topY - baseY) * 0.5);

    const halfW =
      (0.027 + smoothstep(0.18, 0.72, v) * 0.019 - smoothstep(0.86, 1.0, v) * 0.012) *
      Math.max(0.45, Math.min(1, heelRound * 1.15));
    const xShift = sign * (smoothstep(0.35, 0.9, v) * 0.005);

    for (let it = 0; it <= segT; it++) {
      const u = it / segT;
      const theta = u * Math.PI * 2;
      const s = Math.sin(theta);
      const c = Math.cos(theta);

      let ly = c >= 0 ? midY + c * halfH : Math.max(0.0005, midY + c * halfH * 1.12);
      const medialMask = Math.max(0, -s * sign);
      const lateralMask = Math.max(0, s * sign);
      const archLift = gauss(v, 0.42, 0.16) * medialMask * Math.max(0, -c) * 0.017;
      // Subtle cushioned heel fat pad + slight transverse arch contour along ball of foot
      const heelPad = gauss(v, 0.11, 0.09) * Math.max(0, -c) * 0.0028;
      const forefootSlope = smoothstep(0.50, 0.94, v) * (-s * sign) * Math.max(0, c) * 0.0072;
      const dorsTendon =
        smoothstep(0.28, 0.76, v) *
        Math.max(0, c) *
        (gauss(s, -0.35 * sign, 0.18) + gauss(s, 0.08 * sign, 0.18)) *
        0.0012;
      ly += archLift - heelPad + forefootSlope + dorsTendon - lateralMask * gauss(v, 0.82, 0.12) * Math.max(0, c) * 0.002;

      const lx = s * halfW + xShift;
      pos.push(footAxisX + lx, Math.max(0.0005, ly), z);
      uv.push(u, v * 0.65);

      const ankleMatchWarm = gauss(v, 0.22, 0.20) * Math.max(0, c) * 0.032;
      const footWarm =
        gauss(v, 0.86, 0.22) * 0.060 +
        gauss(v, 0.09, 0.11) * 0.044 +
        ankleMatchWarm +
        gauss(v, 0.42, 0.16) * medialMask * Math.max(0, -c) * 0.028;
      const soleAO = c < -0.45 ? 0.80 : 1.0;
      const [cr, cg, cb] = skinTint(footWarm, -footWarm * 0.38, -footWarm * 0.44, soleAO);
      col.push(cr, cg, cb);

      const wToe = smoothstep(0.76, 0.96, v);
      pushSkinWeight4(sIdx, sWgt, [
        [ctx.boneIdx[`${side}Ankle`], 1 - wToe],
        [ctx.boneIdx[`${side}Toes`], wToe],
      ]);
    }
  }

  const row = segT + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let it = 0; it < segT; it++) {
      const a = iz * row + it;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, d, b, a, c, d);
    }
  }

  ensureTriangleRangeWinding(pos, idx, 0, idx.length, (ax, ay, _az, nx, ny, _nz) => {
    return (ax - footAxisX) * nx + (ay - 0.03) * ny;
  });

  // Solid rounded heel back cap
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: 0,
    segCount: segT,
    outwardDir: [0, 0, -1],
    domeHeight: 0.0005,
    radialRings: 1,
    colorTint: [0.98, 0.90, 0.88],
    fixedUV: [0.5, 0.5],
  });

  // Solid rounded forefoot front cap
  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: segZ * row,
    segCount: segT,
    outwardDir: [0, 0, 1],
    domeHeight: 0.0005,
    radialRings: 1,
    colorTint: [0.96, 0.88, 0.86],
    fixedUV: [0.5, 0.5],
  });

  ctx.attachSkinned(
    `${side}Foot`,
    finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx, { segV: segZ, segT }),
    materials.skin,
    { kind: 'foot', side }
  );

  // 5 sculpted toes + glossy toenails
  for (const toe of TOE_SPECS) {
    const toeGeo = new THREE.SphereGeometry(1, 16, 12);
    toeGeo.scale(toe.rx, toe.ry, toe.len * 0.66);
    const tPos = toeGeo.attributes.position;
    const tCol = new Float32Array(tPos.count * 3);
    const tSIdx = new Uint16Array(tPos.count * 4);
    const tSWgt = new Float32Array(tPos.count * 4);

    for (let i = 0; i < tPos.count; i++) {
      let tx = tPos.getX(i);
      let ty = tPos.getY(i);
      let tz = tPos.getZ(i);
      if (ty < -toe.ry * 0.55) ty = -toe.ry * 0.55;
      tx += footAxisX + toe.offsetX * sign;
      ty += toe.ry * 0.72 + 0.001;
      tz += toe.baseZ + toe.len * 0.16 - 0.010;
      tPos.setXYZ(i, tx, ty, tz);

      const tipWarm = smoothstep(toe.baseZ, toe.baseZ + toe.len * 0.9, tz) * 0.075;
      const [cr, cg, cb] = skinTint(tipWarm, -tipWarm * 0.38, -tipWarm * 0.45, 1.0);
      tCol[i * 3] = cr;
      tCol[i * 3 + 1] = cg;
      tCol[i * 3 + 2] = cb;

      tSIdx[i * 4] = ctx.boneIdx[`${side}Toes`];
      tSWgt[i * 4] = 1.0;
    }
    toeGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
    toeGeo.setAttribute('skinIndex', new THREE.BufferAttribute(tSIdx, 4));
    toeGeo.setAttribute('skinWeight', new THREE.BufferAttribute(tSWgt, 4));
    toeGeo.computeVertexNormals();
    ctx.attachSkinned(`${side}_toe_${toe.name}`, toeGeo, materials.skin, { kind: 'toe', side });

    const tnGeo = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.45);
    tnGeo.scale(toe.rx * 0.72, toe.ry * 0.45, toe.len * 0.24);
    tnGeo.translate(
      toe.offsetX * sign + (footAxisX - anklePos.x),
      toe.ry * 1.15 - (ctx.bones[`${side}Toes`].position.y + anklePos.y) + 0.001,
      toe.baseZ + toe.len * 0.48 - (ctx.bones[`${side}Toes`].position.z + anklePos.z) - 0.002
    );
    ctx.geometries.push(tnGeo);
    const tnMesh = new THREE.Mesh(tnGeo, materials.nail);
    tnMesh.name = `${side}_toenail_${toe.name}`;
    tnMesh.userData.grab = { kind: 'toe', side };
    ctx.bones[`${side}Toes`].add(tnMesh);
  }
}
