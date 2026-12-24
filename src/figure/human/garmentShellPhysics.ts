import * as THREE from 'three';
import weightsUrl from 'nedo-web-sim/assets/weights/nedo-2026-12-05.fp32.nedw?url';
import type {BuildContext} from '../core/types';
import source from './bodyAsset.json';
import {coarsenCloth} from './coarseCloth';

type Node={mesh:THREE.SkinnedMesh,vertex:number,pinned:boolean,position:THREE.Vector3};
type Region={mesh:THREE.SkinnedMesh,rest:Float32Array,map:Int32Array,count:number,start:number,nodeCount:number,pins:Uint32Array,triangles:Uint32Array,fabric:'cotton'|'denim'};

/** One simulation owner for fitted cotton and connected denim. The worker
 * maintains separate materials but resolves their contacts in one NeDO World.
 * Hem vertices are owned only by the sewn drape solver, with no overlapping
 * writers. All predicted displacements are root-space and converted back
 * through the actual blended skin linear transform before updating the mesh.
 */
export function createGarmentShellPhysics(ctx:BuildContext,meshes:THREE.SkinnedMesh[],upper:THREE.SkinnedMesh){
 const nodes:Node[]=[],regions:Region[]=[];
 const pt=new THREE.Vector3(),mat=new THREE.Matrix4(),inv=new THREE.Matrix4(),delta=new THREE.Vector3();
 for(const mesh of meshes){
   const a=mesh.geometry.getAttribute('position'),count=mesh===upper?Number(mesh.geometry.userData.upperVertexCount??a.count):a.count;
   const rest=new Float32Array(a.array as ArrayLike<number>),start=nodes.length;
   const isPinned=(i:number)=>{const x=a.getX(i),y=a.getY(i);return mesh===upper?(y<1.055||y>1.315):y>.93;};
   const coarse=coarsenCloth(mesh.geometry,count,isPinned,mesh===upper?.048:.065);
   for(const vertex of coarse.representatives)nodes.push({mesh,vertex,pinned:isPinned(vertex),position:new THREE.Vector3().fromBufferAttribute(a,vertex)});
   const nodeCount=coarse.representatives.length,pins=Uint32Array.from(coarse.representatives.map((id,i)=>isPinned(id)?i:-1).filter(i=>i>=0));
   const map=Int32Array.from(coarse.map,i=>i+start);
   regions.push({mesh,rest,map,count,start,nodeCount,pins,triangles:coarse.triangles,fabric:mesh===upper?'cotton':'denim'});
 }
 const rest=new Float32Array(nodes.length*3),pose=new Float32Array(rest.length),result=new Float32Array(rest.length),smoothed=new Float32Array(rest.length),localOffsets=new Float32Array(rest.length),brush=new Float32Array(rest.length);
 nodes.forEach((n,i)=>n.position.toArray(rest,i*3));
 const pinCount=regions.reduce((s,r)=>s+r.pins.length,0);
 const pinTargets=new Float32Array(pinCount*3);
 const force=new Float32Array(rest.length);
 // Small sphere chain follows actual anatomical joint poses. Radii are
 // deliberately interior to the measured body surface; conservative outer
 // garment contact is added by the dedicated silhouette envelope.
 const proxies:{bone:string;local:THREE.Vector3;radius:number;center:THREE.Vector3}[]=[];
 function add(bone:string,local:THREE.Vector3,radius:number){
  if(ctx.bones[bone])proxies.push({bone,local,radius,center:new THREE.Vector3()});
 }
 add('hips',new THREE.Vector3(0,.035,0),.084);
 add('spine',new THREE.Vector3(0,.035,0),.083);
 add('chest',new THREE.Vector3(0,.02,0),.080);
 for(const side of ['left','right']){
   for(const [joint,offsets,radii] of [
     ['Hip',[.04,.13,.23,.32],[.075,.070,.058,.049]],
     ['Knee',[.035,.15,.27],[.044,.043,.036]],
     ['Shoulder',[.035,.12,.21],[.047,.041,.033]],
     ['Elbow',[.035,.12],[.033,.028]],
   ] as [string,number[],number[]][]) offsets.forEach((v,i)=>add(side+joint,new THREE.Vector3(0,-v,0),radii[i]));
 }
 ctx.root.updateMatrixWorld(true);inv.copy(ctx.root.matrixWorld).invert();
 for(const proxy of proxies){
   proxy.center.copy(proxy.local).applyMatrix4(ctx.bones[proxy.bone].matrixWorld).applyMatrix4(inv);
   let nearest=Infinity;
   for(let i=0;i<source.positions.length/3;i++){
     let influence=0;for(let j=0;j<4;j++)if(source.boneNames[source.skinIndex[i*4+j]]===proxy.bone)influence+=source.skinWeight[i*4+j];
     if(influence<.30)continue;
     pt.fromArray(source.positions,i*3);nearest=Math.min(nearest,pt.distanceTo(proxy.center));
   }
   if(Number.isFinite(nearest))proxy.radius=Math.max(.012,Math.min(proxy.radius,nearest*.83));
 }
 // Bounds check: all physics nodes originate on actual garment triangles,
 // every region owns its own vertex range and all attachments are explicit.
 let worker:Worker|undefined,ready=false,busy=false,failed=false,disposed=false,lastStep=0,lastVisual=0,gravity=1,firstVisible=0,lastMotion=-Infinity;
 const skinMatrix=new THREE.Matrix4(),weighted=new THREE.Matrix4(),boneMatrix=new THREE.Matrix4(),linear=new THREE.Matrix3();
 function extractPose(){
    ctx.root.updateMatrixWorld(true);ctx.skeleton.update();inv.copy(ctx.root.matrixWorld).invert();
    for(let i=0;i<nodes.length;i++){
      const n=nodes[i];mat.multiplyMatrices(inv,n.mesh.matrixWorld);
      n.mesh.getVertexPosition(n.vertex,pt).applyMatrix4(mat);pt.toArray(pose,i*3);
    }
    for(const s of proxies)s.center.copy(s.local).applyMatrix4(ctx.bones[s.bone].matrixWorld).applyMatrix4(inv);
 }
 function inverseSkinDirection(n:Node,d:THREE.Vector3){
   const g=n.mesh.geometry,si=g.getAttribute('skinIndex'),sw=g.getAttribute('skinWeight');
   weighted.elements.fill(0);
   for(let j=0;j<4;j++){const w=sw.getComponent(n.vertex,j);if(w<1e-6)continue;
     boneMatrix.fromArray(ctx.skeleton.boneMatrices!,si.getComponent(n.vertex,j)*16);
     for(let k=0;k<16;k++)weighted.elements[k]+=boneMatrix.elements[k]*w;
   }
   skinMatrix.multiplyMatrices(n.mesh.bindMatrixInverse,weighted).multiply(n.mesh.bindMatrix);
   mat.multiplyMatrices(inv,n.mesh.matrixWorld).multiply(skinMatrix);
   linear.setFromMatrix4(mat);
   if(Math.abs(linear.determinant())<1e-6)return d.set(0,0,0);
   return d.applyMatrix3(linear.invert());
 }
 function diagnosticBackend(){const params=new URLSearchParams(location.search);return params.get('bodyInspect')!=='physics'&&params.get('clothBackend')!=='cpu';}
 function start(){
   if(worker||failed||disposed||!regions.every(r=>r.triangles.length>0))return;
   try{
     extractPose();worker=new Worker(new URL('./nedoCpuWorker.ts',import.meta.url),{type:'module'});busy=true;
     worker.onmessage=e=>{
       busy=false;const m=e.data;if(m.kind==='error'){failed=true;worker?.terminate();worker=undefined;document.body.dataset.garmentShellPhysics='error';console.warn('NeDO garment shell',m.message);return;}
       if(m.kind==='ready'||m.kind==='positions'){if(m.positions.length===result.length&&m.positions.every(Number.isFinite)){result.set(m.positions);ready=true;document.body.dataset.garmentShellPhysics=m.backend??'nedo-cpu-worker';}}
     };
     worker.onerror=()=>{failed=true;busy=false;worker?.terminate();worker=undefined;document.body.dataset.garmentShellPhysics='error';};
     worker.postMessage({kind:'init',weights:new URL(weightsUrl,location.origin).href,preferGpu:diagnosticBackend(),positions:rest,initialPositions:pose,triangles:new Uint32Array(),cols:0,selfContact:true,
       regions:regions.map(r=>({start:r.start,count:r.nodeCount,triangles:r.triangles,pins:r.pins,fabric:r.fabric})),
       spheres:proxies.map(s=>({center:s.center.toArray(),radius:s.radius}))});
   }catch{failed=true;}
 }
 function update(visible:boolean,motion=false){
   if(disposed||!visible)return;
   const clock=performance.now();if(motion)lastMotion=clock;
   if(clock-lastMotion>2500)return;
   const diagnostic=new URLSearchParams(location.search).get('bodyInspect');if(diagnostic&&diagnostic!=='physics')return;
   if(!firstVisible)firstVisible=clock;if(clock-firstVisible<1200)return;start();if(!worker||!ready)return;
   if(clock-lastVisual<125)return;lastVisual=clock;
   // Always sample skeletal targets from the conserved bind-space positions.
   for(const r of regions){const a=r.mesh.geometry.getAttribute('position');(a.array as Float32Array).set(r.rest.subarray(0,r.count*3));}
   extractPose();
   if(!busy&&clock-lastStep>220){
     lastStep=clock;busy=true;let cursor=0;
     for(const r of regions)for(const i of r.pins){pinTargets.set(pose.subarray((r.start+i)*3,(r.start+i)*3+3),cursor);cursor+=3;}
     for(let i=0;i<force.length;i++){force[i]=Math.max(-6,Math.min(6,(pose[i]-result[i])*45+brush[i]));brush[i]*=.35;}
     worker.postMessage({kind:'step',pins:pinTargets,centers:proxies.map(s=>s.center.toArray()),forces:force,gravity});
   }
   for(let i=0;i<nodes.length;i++){
     const k=i*3,n=nodes[i];
     if(n.pinned){localOffsets.fill(0,k,k+3);continue;}
     // Bounded deformation (not an erroneous raw world-space offset).
     delta.set(result[k]-pose[k],result[k+1]-pose[k+1],result[k+2]-pose[k+2]).multiplyScalar(.35).clampLength(0,n.mesh===upper?.012:.018);
     smoothed[k]+=(delta.x-smoothed[k])*.30;smoothed[k+1]+=(delta.y-smoothed[k+1])*.30;smoothed[k+2]+=(delta.z-smoothed[k+2])*.30;
     delta.fromArray(smoothed,k);inverseSkinDirection(n,delta).toArray(localOffsets,k);
   }
   for(const r of regions){
     const a=r.mesh.geometry.getAttribute('position');
     for(let i=0;i<r.count;i++){const k=r.map[i]*3,base=i*3;a.setXYZ(i,r.rest[base]+localOffsets[k],r.rest[base+1]+localOffsets[k+1],r.rest[base+2]+localOffsets[k+2]);}
     a.needsUpdate=true;r.mesh.geometry.computeVertexNormals();
   }
 }
 function pull(mesh:THREE.SkinnedMesh,point:THREE.Vector3,direction:THREE.Vector3,radius:number){
   lastMotion=performance.now();extractPose();
   for(let i=0;i<nodes.length;i++){if(nodes[i].mesh!==mesh||nodes[i].pinned)continue;pt.fromArray(pose,i*3);const distance=pt.distanceTo(point);
     if(distance<radius){const strength=(1-distance/radius)*150;for(let j=0;j<3;j++)brush[i*3+j]+=direction.getComponent(j)*strength;}}
 }
 return {update,pull,owns(mesh:THREE.SkinnedMesh){return meshes.includes(mesh);},setGravity(g:number){if(Math.abs(g-gravity)>.001)lastMotion=performance.now();gravity=g;},gust(x:number,y:number,z:number){lastMotion=performance.now();for(let i=0;i<nodes.length;i++)if(!nodes[i].pinned){brush[i*3]+=x;brush[i*3+1]+=y;brush[i*3+2]+=z;}},dispose(){disposed=true;worker?.terminate();}};
}
