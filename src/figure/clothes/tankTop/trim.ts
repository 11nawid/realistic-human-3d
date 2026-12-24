import * as THREE from 'three';
import type { FigureMaterials } from '../../core/materials';
import type { BuildContext } from '../../core/types';
import { evaluateTorsoPoint, torsoSkinWeights } from '../../torso';
import { TANK_SEG_T, tankTopY } from './bodice';

export function buildTankTrim(ctx: BuildContext, materials: FigureMaterials): void {
  const rimPoints: THREE.Vector3[] = [];
  for (let it = 0; it <= TANK_SEG_T; it++) {
    const theta = (it / TANK_SEG_T) * Math.PI * 2;
    const y = tankTopY(theta);
    const p = evaluateTorsoPoint(y, theta, 0.0136, { includeClavicles: true, clothFolds: false });
    rimPoints.push(new THREE.Vector3(p.x, p.y, p.z));
  }

  const rimCurve = new THREE.CatmullRomCurve3(rimPoints, true);
  const rimGeo = new THREE.TubeGeometry(rimCurve, 96, 0.0026, 8, true);
  const rPos = rimGeo.attributes.position;
  const rUv = rimGeo.attributes.uv;
  const rCol = new Float32Array(rPos.count * 3);
  const rSIdx = new Uint16Array(rPos.count * 4);
  const rSWgt = new Float32Array(rPos.count * 4);

  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    rCol[i * 3] = 0.92;
    rCol[i * 3 + 1] = 0.92;
    rCol[i * 3 + 2] = 0.92;
    const ws = torsoSkinWeights(ctx.boneIdx, vy, vx);
    const trimmed = ws.filter(([, w]) => w > 0.0005).slice(0, 4);
    const sum = trimmed.reduce((acc, [, w]) => acc + w, 0) || 1;
    for (let k = 0; k < 4; k++) {
      if (k < trimmed.length) {
        rSIdx[i * 4 + k] = trimmed[k][0];
        rSWgt[i * 4 + k] = trimmed[k][1] / sum;
      }
    }
  }

  rimGeo.setAttribute('uv', rUv);
  rimGeo.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
  rimGeo.setAttribute('skinIndex', new THREE.BufferAttribute(rSIdx, 4));
  rimGeo.setAttribute('skinWeight', new THREE.BufferAttribute(rSWgt, 4));
  ctx.attachSkinned('TankNeckArmTrim', rimGeo, materials.tankTrim, { kind: 'tankTop' });
}
