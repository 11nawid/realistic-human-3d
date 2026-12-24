import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import source from './bodyAsset.json';
import {createFigureSkeleton} from '../core/skeleton';
import {configureHumanFingerRig} from './anatomicBody';
import {nativeShaderSource} from '../../artworks/renderers/head/gpuDialect';
import {fragment,vertex} from '../../artworks/renderers/head/lighting';
import {readFileSync} from 'node:fs';
import {createWorld,createClothGrid,ClothPresets} from 'nedo-web-sim';

test('adult continuous body has bounded anatomical geometry and normalized weights',()=>{
 const count=source.positions.length/3;
 assert(count>8500&&count<14000);assert(source.neckBoundary.length>40);
 assert(source.positions.every(Number.isFinite));
 assert(source.skinWeight.length===count*4);assert(source.normals.length===count*3);
 for(let i=0;i<count;i++){const sum=source.skinWeight.slice(i*4,i*4+4).reduce((a,b)=>a+b,0);assert(Math.abs(sum-1)<.00004);}
 for(const i of Object.values(source.parts).flat())assert(i>=0&&i<count);
 // The discarded face/chin cannot intrude into the remaining neck boundary.
 for(const i of source.neckBoundary){assert(Math.abs(source.positions[i*3+1]-1.425)<.0001);assert(Math.abs(source.positions[i*3+2])<.09);}
});
test('all 30 real phalanx joints exist at their anatomical landmarks',()=>{
 const root=new THREE.Group(),r=createFigureSkeleton(root);
 configureHumanFingerRig({...r,root});
 for(const [name,[start]] of Object.entries(source.fingerJoints)){const p=r.bones[name].getWorldPosition(new THREE.Vector3());assert(p.distanceTo(new THREE.Vector3(...start))<.00001,name);}
 assert.equal(Object.keys(source.fingerJoints).length,30);
});
test('native GLSL2 translation retains original optics and hair-compatible projection',()=>{
 const f=nativeShaderSource(fragment,true,true),v=nativeShaderSource(vertex,false,true);
 assert(f.startsWith('#version 300 es'));assert(!/\bpatch\b/.test(f));
 assert(f.includes('underGlass')&&f.includes('scleralVessels')&&f.includes('portraitColor'));
 assert(v.includes('bodyProjection')&&v.includes('bodyView'));
 assert.equal(nativeShaderSource(fragment,true,false),fragment);
});
test('actual NeDO weights load and step a pinned cotton cloth',async()=>{
 const bytes=readFileSync(new URL('../../../node_modules/nedo-web-sim/assets/weights/nedo-2026-12-05.fp32.nedw',import.meta.url));
 const world=await createWorld({backend:'cpu-ref',weights:new Uint8Array(bytes),fixedDt:1/120,solverIterations:1});
 try{const grid=createClothGrid({width:.16,height:.16,segmentsX:2,segmentsY:2,center:[0,.8,0]});const body=world.addCloth({positions:grid.positions,triangles:grid.triangles,pinnedVertices:[0,1,2],material:ClothPresets.cotton});world.step(1);const p=await body.readPositions();assert(p.every(Number.isFinite));assert(p.length===grid.positions.length);}
 finally{world.dispose();}
});

import {buildReferenceKurtiUpper,kurtiNeckline} from './referenceKurti';
test('reference cotton upper is one connected tailored fabric with a continuous waist boundary',()=>{
 const root=new THREE.Group(),r=createFigureSkeleton(root);
 configureHumanFingerRig({...r,root});const ctx:any={...r,root,meshes:[],geometries:[],clothEntries:[],
  attachSkinned:(n:string,g:THREE.BufferGeometry,m:THREE.Material)=>{const mesh=new THREE.SkinnedMesh(g,m);mesh.name=n;mesh.bind(r.skeleton);root.add(mesh);return mesh;}};
 const material=new THREE.MeshPhysicalMaterial(),{mesh,sampleWaist}=buildReferenceKurtiUpper(ctx,material);
 try{
   const g=mesh.geometry,idx=Array.from(g.index!.array),adj=new Map<number,Set<number>>();
   for(let i=0;i<idx.length;i+=3)for(const [a,b] of [[idx[i],idx[i+1]],[idx[i+1],idx[i+2]],[idx[i+2],idx[i]]]){if(!adj.has(a))adj.set(a,new Set());if(!adj.has(b))adj.set(b,new Set());adj.get(a)!.add(b);adj.get(b)!.add(a);}
   const seen=new Set<number>(),components:number[]=[];
   for(const i of adj.keys()){if(seen.has(i))continue;const pending=[i];seen.add(i);let count=0;
     while(pending.length){const a=pending.pop()!;count++;for(const b of adj.get(a)!)if(!seen.has(b)){seen.add(b);pending.push(b);}}components.push(count);}
   assert(components.sort((a,b)=>b-a)[0]/seen.size>.99,JSON.stringify(components));
   assert(g.userData.waistBoundary.length>=24);
   for(let c=0;c<36;c++){const p=sampleWaist(c/36*Math.PI*2);assert(p.toArray().every(Number.isFinite));assert(Math.abs(p.y-.975)<1e-6);}
   assert(kurtiNeckline(0,.07)<kurtiNeckline(.085,.07));
 }finally{mesh.geometry.dispose();material.dispose();}
});

import {weldNativeSkinIndices} from '../core/integratedHead';
test('native head and body triangles reuse exactly the same 104 cervical vertex IDs',()=>{
 const ring=Array.from({length:104},(_,i)=>1000+i),bodyOffset=3000,collarStart=2000;
 const generated:number[]=[];for(let i=0;i<104;i++)generated.push(ring[i],ring[(i+1)%104],i);
 const stitched=weldNativeSkinIndices(generated,ring,collarStart,bodyOffset);
 assert.equal(stitched.length,generated.length);
 for(let i=0;i<104;i++){assert.equal(stitched[i*3],collarStart+i);assert.equal(stitched[i*3+1],bodyOffset+i);assert.equal(stitched[i*3+2],collarStart+(i+1)%104);}
 assert(stitched.every(i=>i<4000)); // no duplicate body-ring IDs 4000–4103
});
