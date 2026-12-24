import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { ANATOMY } from './dimensions';
import { buildTorso } from '../torso';
import { evaluateTorsoPoint } from '../torso/profile';
import { sampleStandPose } from './kinematics';

test('upper body uses an open 104-segment neck rim shared by the portrait collar',()=>{
 const bones=Object.fromEntries(['hips','spine','chest','neck','leftHip','rightHip','leftClavicle','rightClavicle'].map((n,i)=>[n,i]));
 let geo:THREE.BufferGeometry|undefined;
 const ctx={boneIdx:bones,attachSkinned:(_n:string,g:THREE.BufferGeometry)=>{geo=g;}} as any;
 buildTorso(ctx,{skin:new THREE.MeshStandardMaterial()} as any);
 assert(geo);
 const positions=geo.getAttribute('position'), skin=geo.getAttribute('skinIndex'), weights=geo.getAttribute('skinWeight');
 const row=76*105;
 for(let slot=0;slot<104;slot++){
   const i=row+slot, angle=slot/104*Math.PI*2+Math.PI;
   const p=evaluateTorsoPoint(ANATOMY.neckCutY,angle,0,{includeClavicles:true});
   assert(Math.hypot(positions.getX(i)-p.x,positions.getY(i)-p.y,positions.getZ(i)-p.z)<1e-6);
   assert.equal(skin.getX(i),bones.neck);assert(Math.abs(weights.getX(i)-1)<1e-6);
   const normal=geo.getAttribute('normal');
   assert(normal.getX(i)*p.x+normal.getZ(i)*(p.z+.002)>0);
 }
 // No disk cap may protrude beyond the shared open ring.
 for(let i=0;i<positions.count;i++)assert(positions.getY(i)<=ANATOMY.neckCutY+1e-6);
 geo.dispose();
});
test('standing body retains subtle human left-right posture variation',()=>{
 const p=sampleStandPose(1.2);
 assert(Math.abs(p.leftArm.shoulderLift-p.rightArm.shoulderLift)>0.001);
 assert(Math.abs(p.neckRoll)<.03);
});

import { partitionPortraitDrawStages } from './integratedHead';
test('facial skin, eye globes and mouth anatomy write opaque depth; only collar and microfibers blend',()=>{
  const vertices=new Float32Array(15*16);
  // skin, cervical fade, eyeball, mouth interior, fine facial hairs
  for(const [start,kind,y] of [[0,0,2],[3,1.4,5],[6,-4.8,0],[9,-3.6,3.5],[12,-1.6,2]]){
    for(let i=start;i<start+3;i++){vertices[i*16+7]=kind;vertices[i*16+1]=y;}
  }
  const indices=Array.from({length:15},(_,i)=>i);
  const stages=partitionPortraitDrawStages(vertices,indices,6,12);
  assert.deepEqual(stages.opaqueIndices,[0,2,1,6,8,7,9,11,10]);
  assert.deepEqual(stages.collarIndices,[3,5,4]);
  assert.deepEqual(stages.detailIndices,[12,14,13]);
});
