import * as THREE from 'three';
import type { FigureMaterials } from '../core/materials';
import { finalizeSkinnedGeometry, pushSkinWeight4 } from '../core/math';
import type { BuildContext } from '../core/types';

/**
 * Delicate 22k gold collarbone chain with a tiny sculpted drop pendant
 * resting right above the kameez front V-notch slit.
 */
export function buildNecklace(ctx: BuildContext, materials: FigureMaterials): void {
  const chainPts: THREE.Vector3[] = [];
  const segs = 36;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 = left side behind dupatta, 1 = right side behind dupatta
    const ang = -0.68 + t * 1.36;
    const x = Math.sin(ang) * 0.068;
    const dip = Math.pow(Math.cos((t - 0.5) * Math.PI), 1.35);
    const y = 1.392 - dip * 0.044;
    const z = Math.cos(ang) * 0.072 + dip * 0.012;
    chainPts.push(new THREE.Vector3(x, y, z));
  }

  const curve = new THREE.CatmullRomCurve3(chainPts);
  const raw = new THREE.TubeGeometry(curve, 64, 0.0011, 8, false);
  const posAttr = raw.attributes.position as THREE.BufferAttribute;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  for (let i = 0; i < posAttr.count; i++) {
    pos.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    uv.push(i * 0.02, 0);
    col.push(1, 1, 1);
    pushSkinWeight4(sIdx, sWgt, [
      [ctx.boneIdx.chest, 0.72],
      [ctx.boneIdx.neck, 0.28],
    ]);
  }
  const idx = Array.from((raw.index as THREE.BufferAttribute).array);
  raw.dispose();

  ctx.attachSkinned(
    'GoldNecklaceChain',
    finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx),
    materials.gold,
    { kind: 'neck' },
    false
  );

  // Tiny delicate gold drop / heart pendant attached directly at front center of chest bone
  const pendantGeo = new THREE.OctahedronGeometry(0.0056, 2);
  pendantGeo.scale(0.85, 1.15, 0.42);
  const pendant = new THREE.Mesh(pendantGeo, materials.gold);
  pendant.name = 'GoldNecklacePendant';
  pendant.position.set(0, 1.345 - 1.15, 0.084);
  pendant.userData.grab = { kind: 'neck' };
  ctx.bones.chest.add(pendant);
  ctx.geometries.push(pendantGeo);
}
