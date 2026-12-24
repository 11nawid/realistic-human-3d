
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStrandContacts, segmentContact } from '../src/artworks/renderers/head/scalp/strandContacts.ts';
import { createCrop, CROP_SAMPLES, CROP_STRIDE } from '../src/artworks/renderers/head/scalp/crop.ts';

test('Capsules detect crossing at the middle of long links with no endpoint contact',()=>{
 const p=new Float32Array([-1,0,0,1,0,0,0,-1,0,0,1,0]);
 const hit=segmentContact(p,0,6,.02);
 assert(hit);assert.equal(hit.s,.5);assert.equal(hit.t,.5);
 assert(Math.abs(Math.hypot(hit.nx,hit.ny,hit.nz)-1)<1e-8);
 p[8]=p[11]=.022;
 assert.equal(segmentContact(p,0,6,.02),null);
});

test('Crossing fibers are pushed apart without moving their follicles',()=>{
 const p=new Float32Array([-.16,0,0,.06,0,0,.22,0,0, 0,-.16,0,0,.06,0,0,.22,0]);
 const normals=new Float32Array(6), radii=new Float32Array(6).fill(.012);
 const solved=makeStrandContacts(2,3).solve(p,radii,normals,14);
 const f=p.map((x,i)=>x+solved.correction[i]);
 assert(solved.contacts>0);assert.equal(segmentContact(f,0,9,.0225),null);
 assert.deepEqual([...solved.correction.slice(0,3),...solved.correction.slice(9,12)],[0,0,0,0,0,0]);
 assert(solved.correction.some(x=>Math.abs(x)>.009));
});

test('The spatial solver checks actual crop hair, caps displacement, and pins every root',()=>{
 const count=2500, {data}=createCrop(undefined,count);
 const target=new Float32Array(count*CROP_SAMPLES*3),normals=new Float32Array(count*3),width=new Float32Array(count*CROP_SAMPLES);
 for(let i=0;i<count;i++){
   const root=i*CROP_SAMPLES*2*CROP_STRIDE;
   normals.set(data.subarray(root+12,root+15),i*3);
   for(let j=0;j<CROP_SAMPLES;j++){
     const k=root+j*2*CROP_STRIDE, sample=i*CROP_SAMPLES+j;
     target.set(data.subarray(k,k+3),sample*3);width[sample]=data[k+7];
   }
 }
 const {correction,contacts}=makeStrandContacts(count,CROP_SAMPLES).solve(target,width,normals,2);
 assert(contacts>50);
 for(let i=0;i<count;i++){
   const root=i*CROP_SAMPLES*3;
   assert.equal(Math.hypot(...correction.subarray(root,root+3)),0);
   for(let j=1;j<CROP_SAMPLES;j++)assert(Math.hypot(...correction.subarray(root+j*3,root+j*3+3))<.063);
 }
});

