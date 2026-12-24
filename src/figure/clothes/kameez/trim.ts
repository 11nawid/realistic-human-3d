import * as THREE from 'three';
import type { FigureMaterials } from '../../core/materials';
import {
  finalizeSkinnedGeometry,
  pushSkinWeight4,
  smoothstep,
} from '../../core/math';
import type { BuildContext } from '../../core/types';
import { evaluateKameezPoint, kameezNecklineY } from './bodice';

/**
 * Adds a delicate stitched binding trim along the scoop neckline and crisp front V-notch slit.
 */
export function buildKameezTrim(ctx: BuildContext, materials: FigureMaterials): void {
  const pts: THREE.Vector3[] = [];
  const segs = 128;
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * Math.PI * 2;
    const y = kameezNecklineY(theta);
    const p = evaluateKameezPoint(y, theta);
    const rLen = Math.hypot(p.x, p.z) || 1;
    pts.push(new THREE.Vector3(p.x + (p.x / rLen) * 0.0022, p.y, p.z + (p.z / rLen) * 0.0022));
  }

  const curve = new THREE.CatmullRomCurve3(pts, true);
  const raw = new THREE.TubeGeometry(curve, 160, 0.0032, 8, true);
  const posAttr = raw.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    pos.push(x, y, z);
    uv.push(i * 0.01, 0);
    col.push(1, 1, 1);
    const wNeck = smoothstep(1.36, 1.40, y) * 0.25;
    pushSkinWeight4(sIdx, sWgt, [
      [ctx.boneIdx.chest, 1 - wNeck],
      [ctx.boneIdx.neck, wNeck],
    ]);
  }
  const idx = Array.from((raw.index as THREE.BufferAttribute).array);
  raw.dispose();

  ctx.attachSkinned(
    'KameezNeckTrim',
    finalizeSkinnedGeometry(pos, uv, col, sIdx, sWgt, idx),
    materials.kameezTrim,
    { kind: 'kameez' }
  );
}
