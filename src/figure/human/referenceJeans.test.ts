import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFigureSkeleton } from '../core/skeleton';
import { configureHumanFingerRig } from './anatomicBody';
import { buildReferenceJeans } from './referenceJeans';
import { buildReferenceKurtiUpper } from './referenceKurti';
import {coarsenCloth} from './coarseCloth';
import { createWorld, createClothGrid, ClothPresets } from 'nedo-web-sim';
import { readFileSync } from 'node:fs';

function context(){
 const root=new THREE.Group(),r=createFigureSkeleton(root);configureHumanFingerRig({...r,root});
 return {...r,root,attachSkinned:(name:string,g:THREE.BufferGeometry,m:THREE.Material)=>{const mesh=new THREE.SkinnedMesh(g,m);mesh.name=name;mesh.bind(r.skeleton);root.add(mesh);return mesh;}} as any;
}
function inspect(g:THREE.BufferGeometry){
 const p=g.getAttribute('position'),idx=Array.from(g.index!.array),edges=new Map<string,{a:number;b:number;n:number;direction:number}>(),all=new Map<number,Set<number>>();
 for(let k=0;k<idx.length;k+=3){
  const tri=idx.slice(k,k+3);assert.equal(new Set(tri).size,3);
  const [a,b,c]=tri.map(i=>new THREE.Vector3().fromBufferAttribute(p,i));
  assert(b.sub(a).cross(c.sub(a)).lengthSq()>1e-14,'degenerate triangle');
  for(const [i,j] of [[tri[0],tri[1]],[tri[1],tri[2]],[tri[2],tri[0]]]){
   const lo=Math.min(i,j),hi=Math.max(i,j),key=lo+':'+hi,n=edges.get(key)??{a:lo,b:hi,n:0,direction:0};
   n.n++;n.direction+=i<j?1:-1;edges.set(key,n);
   if(!all.has(i))all.set(i,new Set());if(!all.has(j))all.set(j,new Set());all.get(i)!.add(j);all.get(j)!.add(i);
  }
 }
 const boundary=new Map<number,Set<number>>();
 for(const e of edges.values()){
  assert(e.n<=2,'non-manifold edge');if(e.n===2)assert.equal(e.direction,0,'inconsistent winding');
  if(e.n===1){if(!boundary.has(e.a))boundary.set(e.a,new Set());if(!boundary.has(e.b))boundary.set(e.b,new Set());boundary.get(e.a)!.add(e.b);boundary.get(e.b)!.add(e.a);}
 }
 const components=(adj:Map<number,Set<number>>)=>{let groups=0;const seen=new Set<number>();for(const start of adj.keys()){if(seen.has(start))continue;groups++;const pending=[start];seen.add(start);while(pending.length){for(const v of adj.get(pending.pop()!)??[])if(!seen.has(v)){seen.add(v);pending.push(v);}}}return groups;};
 for(const adjacent of boundary.values())assert.equal(adjacent.size,2,'open boundary chain');
 assert.equal(components(all),1,'detached fabric piece');
 return {openings:components(boundary),p};
}
test('connected denim has one manifold cloth surface and three closed openings',()=>{
 const mat=new THREE.MeshPhysicalMaterial(),mesh=buildReferenceJeans(context(),mat),g=mesh.geometry;
 const {openings,p}=inspect(g);assert.equal(openings,3);
 const sw=g.getAttribute('skinWeight');for(let i=0;i<p.count;i++)assert(Math.abs(sw.getX(i)+sw.getY(i)+sw.getZ(i)+sw.getW(i)-1)<.0001);
 assert(p.count===1451);assert(Math.min(...Array.from(p.array).filter((_,i)=>i%3===1))>=.02);
 g.dispose();mat.dispose();
});
test('relaxed kurti keeps the same connected panel and four original openings',()=>{
 const mat=new THREE.MeshPhysicalMaterial(),{mesh}=buildReferenceKurtiUpper(context(),mat);const {openings}=inspect(mesh.geometry);assert.equal(openings,4);
 assert.equal(mesh.geometry.userData.waistBoundary.length,91);mesh.geometry.dispose();mat.dispose();
});
test('NeDO CPU supports separate cotton and denim bodies, self contact and a moving collider',async()=>{
 const bytes=readFileSync(new URL('../../../node_modules/nedo-web-sim/assets/weights/nedo-2026-12-05.fp32.nedw',import.meta.url));
 const world=await createWorld({backend:'cpu-ref',weights:new Uint8Array(bytes),fixedDt:1/40,solverIterations:2,contact:{analyticSurfaceContact:true,clothContactRadius:.004}});
 try{
  const small=createClothGrid({width:.16,height:.16,segmentsX:2,segmentsY:2,center:[0,.8,0]}),other=createClothGrid({width:.16,height:.16,segmentsX:2,segmentsY:2,center:[0,.86,0]});
  const a=world.addCloth({positions:small.positions,triangles:small.triangles,pinnedVertices:[0,1,2],material:ClothPresets.cotton,selfContact:true,solverGroup:0});
  const b=world.addCloth({positions:other.positions,triangles:other.triangles,pinnedVertices:[0,1,2],material:ClothPresets.denim,selfContact:true,solverGroup:0});
  const sphere=world.addCollider({type:'sphere',center:[0,.67,0],radius:.035});
  for(let i=0;i<4;i++){sphere.setTransform([0,.67+i*.005,0]);world.step(1);for(const body of [a,b]){const p=await body.readPositions();assert(p.every(Number.isFinite));assert(p.every(v=>Math.abs(v)<2));}}
 }finally{world.dispose();}
});

test('coarse solver topology preserves the actual jeans and kurti manifold openings',()=>{
 const mat=new THREE.MeshPhysicalMaterial(),ctx=context();
 for(const mesh of [buildReferenceKurtiUpper(ctx,mat).mesh,buildReferenceJeans(ctx,mat)]){
  const upper=mesh.name.includes('Kurti'),g=mesh.geometry,p=g.getAttribute('position');
  const pinned=(i:number)=>upper?(p.getY(i)<1.055||p.getY(i)>1.315):p.getY(i)>.93;
  const coarse=coarsenCloth(g,p.count,pinned,upper?.048:.065);
  const detached=new THREE.BufferGeometry(),verts:number[]=[];
  for(const i of coarse.representatives)verts.push(p.getX(i),p.getY(i),p.getZ(i));
  detached.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));detached.setIndex(Array.from(coarse.triangles));
  assert.equal(inspect(detached).openings,upper?4:3);
  assert(coarse.representatives.length<p.count*.55,'coarse surface does not reduce work');
  for(let i=0;i<p.count;i++)assert.equal(pinned(i),pinned(coarse.representatives[coarse.map[i]]),'attachment changed during collapse');
  detached.dispose();g.dispose();
 }
 mat.dispose();
});

test('actual coarse cotton and denim topology runs through NeDO in a shared world',async()=>{
 const mat=new THREE.MeshPhysicalMaterial(),ctx=context(),bytes=readFileSync(new URL('../../../node_modules/nedo-web-sim/assets/weights/nedo-2026-12-05.fp32.nedw',import.meta.url));
 const world=await createWorld({backend:'cpu-ref',weights:new Uint8Array(bytes),fixedDt:1/40,solverIterations:2,contact:{analyticSurfaceContact:true,clothContactRadius:.004}});
 try{
  const pieces=[buildReferenceKurtiUpper(ctx,mat).mesh,buildReferenceJeans(ctx,mat)],simulations=[];
  const start=performance.now();
  for(const mesh of pieces){
   const upper=mesh.name.includes('Kurti'),g=mesh.geometry,p=g.getAttribute('position');
   const pinned=(i:number)=>upper?(p.getY(i)<1.055||p.getY(i)>1.315):p.getY(i)>.93;
   const c=coarsenCloth(g,p.count,pinned,upper?.048:.065),positions=Float32Array.from(c.representatives.flatMap(i=>[p.getX(i),p.getY(i),p.getZ(i)]));
   const pins=Uint32Array.from(c.representatives.map((id,i)=>pinned(id)?i:-1).filter(i=>i>=0));
   const body=world.addCloth({positions,triangles:c.triangles,pinnedVertices:pins,material:upper?ClothPresets.cotton:ClothPresets.denim,selfContact:true,preserveRestCurvature:true,solverGroup:0});
   simulations.push({body,positions,pins});g.dispose();
  }
  const sphere=world.addCollider({type:'sphere',center:[0,.875,-.016],radius:.06});
  const begin=performance.now();
  for(let step=0;step<3;step++){
   sphere.setTransform([step*.004,.875,-.016]);
   for(const sim of simulations){const targets=Float32Array.from(Array.from(sim.pins).flatMap(i=>[sim.positions[i*3]+step*.002,sim.positions[i*3+1],sim.positions[i*3+2]]));sim.body.setPinTargets(sim.pins,targets);}
   world.step(1);
   for(const sim of simulations){const positions=await sim.body.readPositions();assert(positions.every(Number.isFinite));let displacement=0;for(let i=0;i<positions.length;i+=3)displacement=Math.max(displacement,Math.hypot(positions[i]-sim.positions[i],positions[i+1]-sim.positions[i+1],positions[i+2]-sim.positions[i+2]));assert(displacement<.16,'unstable garment displacement '+displacement);}
  }
  console.info('Actual coarse garment mesh vertices and CPU timing:',simulations.map(s=>s.positions.length/3),{setupMs:Math.round(begin-start),stepMs:Math.round((performance.now()-begin)/3)});
 }finally{world.dispose();mat.dispose();}
});
