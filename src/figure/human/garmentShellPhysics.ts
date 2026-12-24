import * as THREE from 'three';
import weightsUrl from 'nedo-web-sim/assets/weights/nedo-2026-12-05.fp32.nedw?url';
import type {BuildContext} from '../core/types';

// Coarse but topology-preserving simulation for the fitted cotton bodice,
// sleeves, waistband and both denim legs. Each region uses its real triangles,
// with attachment nodes driving the solver from the current skeleton.
export function createGarmentShellPhysics(ctx:BuildContext,meshes:THREE.SkinnedMesh[],upper:THREE.SkinnedMesh){
 type Node={mesh:THREE.SkinnedMesh,vertex:number,pinned:boolean,position:THREE.Vector3};
 type Region={mesh:THREE.SkinnedMesh,rest:Float32Array,map:Int32Array,count:number};
 const nodes:Node[]=[],triangles:number[]=[],regions:Region[]=[];
 const pt=new THREE.Vector3(),mat=new THREE.Matrix4(),inv=new THREE.Matrix4(),delta=new THREE.Vector3();
 for(const mesh of meshes){
   const a=mesh.geometry.getAttribute('position'),count=mesh===upper?Number(mesh.geometry.userData.upperVertexCount??a.count):a.count;
   const rest=new Float32Array(a.array as ArrayLike<number>),map=new Int32Array(count),cells=new Map<string,number>();
   const scale=mesh===upper?.041:.055;
   for(let i=0;i<count;i++){
      pt.fromBufferAttribute(a,i);
      const key=[Math.round(pt.x/scale),Math.round(pt.y/scale),Math.round(pt.z/scale)].join(':');
      const pinned=mesh===upper?(pt.y<1.065||pt.y>1.315||Math.abs(pt.x)<.065):(pt.y>.93||mesh.name.includes('Pelvis'));
      let k=cells.get(key);if(k===undefined){k=nodes.length;cells.set(key,k);nodes.push({mesh,vertex:i,pinned,position:pt.clone()});}
      map[i]=k;
   }
   const ix=mesh.geometry.index!.array,seen=new Set<string>();
   for(let i=0;i<ix.length;i+=3){
      if(ix[i]>=count||ix[i+1]>=count||ix[i+2]>=count)continue;
      const a=map[ix[i]],b=map[ix[i+1]],c=map[ix[i+2]];
      if(a===b||b===c||c===a)continue;const key=[a,b,c].sort((a,b)=>a-b).join(':');if(seen.has(key))continue;seen.add(key);
      triangles.push(a,b,c);
   }
   regions.push({mesh,rest,map,count});
 }
 const order=nodes.map((_,i)=>i).sort((a,b)=>Number(nodes[b].pinned)-Number(nodes[a].pinned)),remap=new Int32Array(nodes.length);
 order.forEach((id,i)=>remap[id]=i);
 const sorted=order.map(i=>nodes[i]),pins=sorted.filter(n=>n.pinned).length;
 const rest=new Float32Array(sorted.length*3),pose=new Float32Array(rest.length),result=new Float32Array(rest.length),smoothed=new Float32Array(rest.length);
 sorted.forEach((n,i)=>n.position.toArray(rest,i*3));
 const tris=new Uint32Array(triangles.map(i=>remap[i]));regions.forEach(r=>{for(let i=0;i<r.map.length;i++)r.map[i]=remap[r.map[i]];});
 let worker:Worker|undefined,ready=false,busy=false,failed=false,disposed=false,lastStep=0,lastVisual=0,gravity=1;
 function extractPose(){
    ctx.root.updateMatrixWorld(true);inv.copy(ctx.root.matrixWorld).invert();
    for(let i=0;i<sorted.length;i++){
      const n=sorted[i];mat.multiplyMatrices(inv,n.mesh.matrixWorld);
      n.mesh.getVertexPosition(n.vertex,pt).applyMatrix4(mat);pt.toArray(pose,i*3);
    }
 }
 function start(){
   if(worker||failed||disposed||!tris.length)return;
   try{
     worker=new Worker(new URL('./nedoCpuWorker.ts',import.meta.url),{type:'module'});busy=true;
     worker.onmessage=e=>{busy=false;const m=e.data;if(m.kind==='error'){failed=true;worker?.terminate();worker=undefined;return;}
       if(m.kind==='ready'||m.kind==='positions'){if(m.positions.length===result.length&&m.positions.every(Number.isFinite)){result.set(m.positions);ready=true;document.body.dataset.garmentShellPhysics='nedo-cpu-worker';}}};
     worker.onerror=()=>{failed=true;busy=false;worker?.terminate();worker=undefined;};
     worker.postMessage({kind:'init',weights:new URL(weightsUrl,location.origin).href,positions:rest,triangles:tris,cols:pins,spheres:[]});
   }catch{failed=true;}
 }
 function update(visible:boolean){
   if(disposed||!visible)return;
   const diagnostic=new URLSearchParams(location.search).get('bodyInspect');if(diagnostic&&diagnostic!=='physics')return;
   start();if(!worker||!ready)return;
   const frameTime=performance.now();if(frameTime-lastVisual<90)return;lastVisual=frameTime;
   // Restore the bind surface before reading the animated skeleton. Solver
   // displacements stay bounded by garment ease; no accumulation or drift.
   for(const r of regions){const a=r.mesh.geometry.getAttribute('position');(a.array as Float32Array).set(r.rest.subarray(0,r.count*3));}
   extractPose();
   const now=performance.now();
   if(ready&&!busy&&now-lastStep>180){
     lastStep=now;busy=true;const forces=new Float32Array(rest.length);
     for(let i=pins*3;i<forces.length;i++)forces[i]=Math.max(-4,Math.min(4,(pose[i]-result[i])*45));
     worker.postMessage({kind:'step',pins:pose.slice(0,pins*3),centers:[],forces,gravity});
   }
   if(!ready)return;
   for(let i=pins*3;i<result.length;i++){const offset=Math.max(-.006,Math.min(.006,(result[i]-pose[i])*.22));smoothed[i]+=(offset-smoothed[i])*.2;}
   for(const r of regions){
     const a=r.mesh.geometry.getAttribute('position');
     for(let i=0;i<r.count;i++){const k=r.map[i]*3,base=i*3;delta.fromArray(smoothed,k);a.setXYZ(i,r.rest[base]+delta.x,r.rest[base+1]+delta.y,r.rest[base+2]+delta.z);}
     a.needsUpdate=true;r.mesh.geometry.computeVertexNormals();
   }
 }
 return {update,setGravity(g:number){gravity=g;},dispose(){disposed=true;worker?.terminate();}};
}
