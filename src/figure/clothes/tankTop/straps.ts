import * as THREE from 'three';
import type { FigureMaterials } from '../../core/materials';
import { finalizeSkinnedGeometry, pushSkinWeight4 } from '../../core/math';
import type { BuildContext, HandSide } from '../../core/types';
import { evaluateTorsoPoint } from '../../torso';
import { tankTopY } from './bodice';

function conformStrap(x:number,y:number,z:number,clearance:number) {
  let h=Math.max(1.20,Math.min(1.44,y)), a=Math.atan2(x,z+.006);
  function sample(H:number,A:number){return evaluateTorsoPoint(H,A,0,{includeClavicles:true,clothFolds:false});}
  function distance(H:number,A:number){const p=sample(H,A);return (p.x-x)**2+(p.y-y)**2+(p.z-z)**2;}
  let stepH=.023,stepA=.17;
  for(let pass=0;pass<7;pass++){
    let best=distance(h,a), bh=h,ba=a;
    for(const dh of [-stepH,0,stepH])for(const da of [-stepA,0,stepA]){
      const H=Math.max(1.20,Math.min(1.445,h+dh)),A=a+da,d=distance(H,A);
      if(d<best){best=d;bh=H;ba=A;}
    }
    h=bh;a=ba;stepH*=.58;stepA*=.58;
  }
  const p=sample(h,a), at=sample(h,a+.001), ay=sample(h+.001,a);
  const tangent=new THREE.Vector3(at.x-p.x,at.y-p.y,at.z-p.z);
  const towardUp=new THREE.Vector3(ay.x-p.x,ay.y-p.y,ay.z-p.z);
  const n=tangent.cross(towardUp).normalize();
  return new THREE.Vector3(p.x,p.y,p.z).addScaledVector(n,clearance);
}
export function buildTankStraps(ctx: BuildContext, materials: FigureMaterials): void {
  for (const side of ['left', 'right'] as HandSide[]) {
    const sign = side === 'left' ? 1 : -1;
    const strapSegL = 32;
    const strapSegW = 12;
    const sPos: number[] = [];
    const sUv: number[] = [];
    const sCol: number[] = [];
    const sSIdx: number[] = [];
    const sSWgt: number[] = [];
    const sIdxArr: number[] = [];

    const anchorAngleFront = 0.707 * sign;
    const anchorAngleBack = Math.PI - 0.707 * sign;
    const frontAnchorY = tankTopY(anchorAngleFront) - 0.018;
    const backAnchorY = tankTopY(anchorAngleBack) - 0.018;
    const frontPt = evaluateTorsoPoint(frontAnchorY, anchorAngleFront, 0.0130, {
      includeClavicles: true,
      clothFolds: false,
    });
    const backPt = evaluateTorsoPoint(backAnchorY, anchorAngleBack, 0.0130, {
      includeClavicles: true,
      clothFolds: false,
    });
    const topPt = new THREE.Vector3(sign * 0.102, 1.420, -0.008);

    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(frontPt.x, frontPt.y, frontPt.z),
      new THREE.Vector3(frontPt.x * 0.992, frontPt.y + 0.050, frontPt.z * 0.985 + 0.008),
      new THREE.Vector3(sign * 0.102, 1.410, 0.044),
      topPt,
      new THREE.Vector3(sign * 0.102, 1.410, -0.068),
      new THREE.Vector3(backPt.x * 0.992, backPt.y + 0.048, backPt.z * 0.985 - 0.008),
      new THREE.Vector3(backPt.x, backPt.y, backPt.z),
    ]);

    for (let il = 0; il <= strapSegL; il++) {
      const t = il / strapSegL;
      const center = strapCurve.getPoint(t);
      const arch = Math.sin(t * Math.PI);
      const strapHalfW = 0.0132 + arch * 0.0028;

      for (let iw = 0; iw <= strapSegW; iw++) {
        const wt = iw / strapSegW;
        const offsetW = (wt - 0.5) * 2 * strapHalfW;
        const px = center.x + offsetW;
        const edgeDrop = -Math.pow(Math.abs(wt - 0.5) * 2, 2) * 0.0024;
        const outerSlope = -Math.max(0, offsetW * sign) * 0.22 * arch;
        const py = center.y + edgeDrop + outerSlope;
        const pz = center.z;

        const fitted=conformStrap(px,py,pz,.0075+.0055*(1-arch));
        sPos.push(fitted.x,fitted.y,fitted.z);
        sUv.push(wt * 0.24, t * 0.65);

        const edgeAO = 0.88 + 0.12 * Math.sin(wt * Math.PI);
        const seamAO = 0.94 + 0.06 * arch;
        sCol.push(edgeAO * seamAO, edgeAO * seamAO, edgeAO * seamAO);

        const wClav = arch * 0.58;
        pushSkinWeight4(sSIdx, sSWgt, [
          [ctx.boneIdx.chest, 1 - wClav],
          [ctx.boneIdx[`${side}Clavicle`], wClav],
        ]);
      }
    }

    const sRow = strapSegW + 1;
    for (let il = 0; il < strapSegL; il++) {
      for (let iw = 0; iw < strapSegW; iw++) {
        const a = il * sRow + iw;
        const b = a + 1;
        const c = a + sRow;
        const d = c + 1;
        sIdxArr.push(a, b, d, a, d, c);
      }
    }

    ctx.attachSkinned(
      `${side}TankStrap`,
      finalizeSkinnedGeometry(sPos, sUv, sCol, sSIdx, sSWgt, sIdxArr),
      materials.tank,
      { kind: 'tankTop', side }
    );
  }
}
