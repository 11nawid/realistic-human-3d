import * as THREE from 'three';
import type { ClothBody, Collider, World } from 'nedo-web-sim';
import { GarmentEnvelope } from './garmentContact';
import type { BuildContext } from '../core/types';
import modelWeightsUrl from 'nedo-web-sim/assets/weights/nedo-2026-12-05.fp32.nedw?url';

// A tailored, real triangulated garment. The seam shares vertex IDs; waist is
// attached to the pelvis, the hem remains freely deformable. SI units.
const COLS=36, ROWS=14, count=COLS*ROWS, TAU=Math.PI*2;
const vec=new THREE.Vector3(), tmp=new THREE.Vector3();
const pinIds=Uint32Array.from({length:COLS},(_,i)=>i);
const WORLD_DOWN=[0,-9.81,0] as [number,number,number];
const smoothstep=(x:number)=>x*x*(3-2*x);
export function createDrapeTopology(waist?:(angle:number)=>THREE.Vector3){
 const positions=new Float32Array(count*3),uvs=new Float32Array(count*2),tri:number[]=[];
 for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
  const u=c/COLS,t=r/(ROWS-1),a=u*TAU,i=r*COLS+c;
  const wave=.008*t*Math.cos(a*9)+.003*t*Math.sin(a*13+.5);
  positions.set([( .133+.086*Math.sin(t*Math.PI*.5)+wave)*Math.sin(a),.982-.52*t,(.108+.079*Math.sin(t*Math.PI*.5)+wave)*Math.cos(a)],i*3);
  if(waist){
    const w=waist(a),flare=Math.sin(t*Math.PI*.5);
    // Drop the fabric from its measured waist contour. Modest garment
    // ease grows toward the hem, while the posed denim envelope supplies
    // any additional clearance actually needed at the hips. An oversized
    // hand-authored back ellipse used to create the floating rear bulge.
    const fold=.24*wave;
    positions.set([w.x+(.030*flare+fold)*Math.sin(a),
      w.y-.28*t,w.z+(.018*flare+fold)*Math.cos(a)],i*3);
  }
  uvs.set([waist?(u+.5)%1:u,waist?(positions[i*3+1]-.69)/.70:t],i*2);
  if(r<ROWS-1){const j=r*COLS+(c+1)%COLS;tri.push(i,i+COLS,j,j,i+COLS,j+COLS);}
 }
 return {positions,triangles:new Uint32Array(tri),uvs,pinIds};
}
export function createLiveDrape(ctx:BuildContext,material:THREE.MeshPhysicalMaterial,waist?:(angle:number)=>THREE.Vector3,upper?:THREE.SkinnedMesh,inner:THREE.SkinnedMesh[]=[]){
 const data=createDrapeTopology(waist),rest=data.positions,positions=rest.slice(),prev=rest.slice(),target=new Float32Array(COLS*3),forces=new Float32Array(rest.length);
 const geometry=new THREE.BufferGeometry(),uv=new Float32Array(data.uvs),colors=new Float32Array(count*3).fill(1);
 geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
 geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
 const skinIndex=new Uint16Array(count*4),skinWeight=new Float32Array(count*4);
 for(let i=0;i<count;i++){skinIndex[i*4]=ctx.boneIdx.root;skinWeight[i*4]=1;}
 geometry.setAttribute('skinIndex',new THREE.BufferAttribute(skinIndex,4));geometry.setAttribute('skinWeight',new THREE.BufferAttribute(skinWeight,4));geometry.setIndex(new THREE.BufferAttribute(data.triangles,1));geometry.computeVertexNormals();
 const mat=upper?material:material.clone();if(!upper){if(!waist)mat.color.set('#725963');mat.side=THREE.DoubleSide;mat.roughness=.77;mat.normalScale.set(.35,.35);}
 const mesh=upper??ctx.attachSkinned(waist?'ReferenceKurti_NeDOHem':'NeDO_DrapedSkirt',geometry,mat,{kind:waist?'kameez':'dupatta',outfitId:waist?'magenta_kurti':'butter'});mesh.visible=false;
 // The reference shirt and simulated hem are one material and ONE connected
 // fabric surface. Only the lower grid is simulated; its pin row is sewn to
 // the original upper garment's exact waist boundary instead of overlaid.
 let visualStart=0;
 const envelope=new GarmentEnvelope(),contactPoint=new THREE.Vector3(),hipsWorld=new THREE.Vector3(),innerToRoot=new THREE.Matrix4(),rootInverse=new THREE.Matrix4();
 function sampleInner(){
   if(!inner.length)return;
   ctx.root.updateMatrixWorld(true);rootInverse.copy(ctx.root.matrixWorld).invert();
   hipsWorld.setFromMatrixPosition(ctx.bones.hips.matrixWorld).applyMatrix4(rootInverse);
   envelope.clear(hipsWorld.x,hipsWorld.z);
   for(const garment of inner){
     innerToRoot.multiplyMatrices(rootInverse,garment.matrixWorld);
     const a=garment.geometry.getAttribute('position');
     for(let i=0;i<a.count;i++){garment.getVertexPosition(i,contactPoint).applyMatrix4(innerToRoot);if(contactPoint.y>.40&&contactPoint.y<1.26)envelope.add(contactPoint);}
   }
 }
 function constrainArray(a:Float32Array,start=0,velocity=false){
   if(!inner.length)return;
   for(let i=start;i<a.length;i+=3){contactPoint.fromArray(a,i);if(envelope.project(contactPoint)){
     contactPoint.toArray(a,i);if(velocity)contactPoint.toArray(prev,i);
   }}
 }
 sampleInner();
 constrainArray(rest);positions.set(rest);prev.set(rest);
 geometry.computeVertexNormals();
 geometry.setAttribute('fabricRestPosition',geometry.getAttribute('position').clone());
 geometry.setAttribute('fabricRestNormal',geometry.getAttribute('normal').clone());
 let upperBase:Float32Array|undefined;

 if(upper){
   const g=upper.geometry;visualStart=g.getAttribute('position').count;g.userData.upperVertexCount=visualStart;
   const a=g.getAttribute('position');for(let i=0;i<a.count;i++){contactPoint.fromBufferAttribute(a,i);if(contactPoint.y<1.055&&Math.abs(contactPoint.x)<.23&&envelope.project(contactPoint))a.setXYZ(i,contactPoint.x,contactPoint.y,contactPoint.z);}
   upperBase=new Float32Array(a.array as ArrayLike<number>);g.computeVertexNormals();
   g.setAttribute('fabricRestPosition',a.clone());g.setAttribute('fabricRestNormal',g.getAttribute('normal').clone());
   const history=Array.from(g.index!.array as ArrayLike<number>);
   const waistBorder=g.userData.waistBoundary as number[],uvAttr=g.getAttribute('uv');
   for(const name of ['position','normal','uv','color','skinIndex','skinWeight','fabricRestPosition','fabricRestNormal']){
     const a=g.getAttribute(name),b=geometry.getAttribute(name),dim=a.itemSize,vals=Array.from(a.array as ArrayLike<number>);
     for(let i=COLS;i<count;i++)for(let j=0;j<dim;j++)vals.push(b.getComponent(i,j));
     g.setAttribute(name,name==='skinIndex'?new THREE.Uint16BufferAttribute(vals,dim):new THREE.Float32BufferAttribute(vals,dim));
   }
   const map=(i:number)=>visualStart+i-COLS;
   // Existing upper boundary to the first freely moving lower row: direct
   // zipper seam, no overlapping duplicate waist bands.
   const upperIds=waistBorder.slice(),centerZ=(Math.min(...upperIds.map(i=>g.attributes.position.getZ(i)))+Math.max(...upperIds.map(i=>g.attributes.position.getZ(i))))*.5;
   const angle=(i:number)=>(Math.atan2(g.attributes.position.getX(i),g.attributes.position.getZ(i)-centerZ)+TAU)%TAU;
   upperIds.sort((a,b)=>angle(a)-angle(b));let i=0,j=0;
   while(i<upperIds.length||j<COLS){
     const a=i<upperIds.length?(i+1<upperIds.length?angle(upperIds[i+1]):TAU):Infinity,b=j<COLS?(j+1)/COLS*TAU:Infinity;
     if(a<=b){history.push(upperIds[i%upperIds.length],map(COLS+j%COLS),upperIds[(i+1)%upperIds.length]);i++;}
     else{history.push(upperIds[i%upperIds.length],map(COLS+j%COLS),map(COLS+(j+1)%COLS));j++;}
   }
   for(let k=0;k<data.triangles.length;k+=3){const a=data.triangles[k],b=data.triangles[k+1],c=data.triangles[k+2];if(a>=COLS&&b>=COLS&&c>=COLS)history.push(map(a),map(b),map(c));}
   g.setIndex(history);g.computeVertexNormals();geometry.dispose();
 }
 function refreshVisual(){
   constrainArray(positions,COLS*3,true);
   if(upper){const a=upper.geometry.getAttribute('position');(a.array as Float32Array).set(positions.subarray(COLS*3),visualStart*3);a.needsUpdate=true;upper.geometry.computeVertexNormals();}
   else{geometry.attributes.position.needsUpdate=true;geometry.computeVertexNormals();}
 }

 const edges:Array<[number,number,number,number]>=[];
 function add(a:number,b:number,k:number){edges.push([a,b,Math.hypot(rest[a*3]-rest[b*3],rest[a*3+1]-rest[b*3+1],rest[a*3+2]-rest[b*3+2]),k]);}
 for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){const a=r*COLS+c,b=r*COLS+(c+1)%COLS;add(a,b,.89);if(r<ROWS-1){add(a,a+COLS,.95);add(a,b+COLS,.65);add(b,a+COLS,.65);}if(r<ROWS-2)add(a,a+2*COLS,.22);}
 // Captured sphere centers follow individual femurs; a full pelvis and moving
 // legs are represented by overlapping smooth contact fields.
 const spheres:Array<{bone:string;local:THREE.Vector3;radius:number;center:THREE.Vector3}>=[
  ...(waist?[-1,1].map(s=>({bone:'hips',local:new THREE.Vector3(s*.065,-.03,0),radius:.107,center:new THREE.Vector3()})):[{bone:'hips',local:new THREE.Vector3(0,.035,0),radius:.147,center:new THREE.Vector3()}]),
  ...['left','right'].flatMap(side=>[0,.105,.215,.32].map((off,i)=>({bone:side+'Hip',local:new THREE.Vector3(0,-off,0),radius:[.090,.080,.069,.057][i],center:new THREE.Vector3()})))
 ];
 const inv=new THREE.Matrix4(),rootMatrix=new THREE.Matrix4();let gravity=1,disposed=false,started=false,scheduled=false,loading=false,readBusy=false,world:World|undefined,cloth:ClothBody|undefined,colliders:Collider[]=[];
 let cpuWorker:Worker|undefined,cpuBusy=false,cpuReady=false,lastCpu=0;let cpuTarget:Float32Array|undefined;let simEnabled=true;let backend:'xpbd'|'nedo-webgpu'|'nedo-cpu-worker'|'nedo-webgpu-worker'='xpbd',lastGood=rest.slice(),impulse=new THREE.Vector3();
 function posePins(){
    ctx.root.updateMatrixWorld(true);inv.copy(ctx.root.matrixWorld).invert();
    rootMatrix.multiplyMatrices(inv,ctx.bones.hips.matrixWorld);
    for(let i=0;i<COLS;i++){vec.fromArray(rest,i*3);vec.y-=.875;vec.applyMatrix4(rootMatrix);if(inner.length)envelope.project(vec);target.set(vec.toArray(),i*3);}
    for(const s of spheres)s.center.copy(s.local).applyMatrix4(ctx.bones[s.bone].matrixWorld).applyMatrix4(inv);
 }
 function reset(){sampleInner();posePins();positions.set(rest);prev.set(rest);lastGood.set(rest);for(let i=0;i<COLS*3;i++)positions[i]=prev[i]=target[i];if(cloth)cloth.reset(positions);refreshVisual();}
 // The CPU reference implementation runs in a worker on a smaller,
 // physically equivalent cloth mesh. The production surface remains full
 // resolution; interpolation never blocks rendering or changes its seam.
 const CCPU=12,RCPU=6,cpuCount=CCPU*RCPU;
 const cpuRest=new Float32Array(cpuCount*3),cpuSample=new Int32Array(cpuCount),cpuTriangles:number[]=[];
 for(let r=0;r<RCPU;r++)for(let c=0;c<CCPU;c++){
   const i=r*CCPU+c,rr=Math.round(r/(RCPU-1)*(ROWS-1)),cc=Math.floor(c/CCPU*COLS),id=rr*COLS+cc;
   cpuSample[i]=id;cpuRest.set(rest.subarray(id*3,id*3+3),i*3);
   if(r<RCPU-1){const j=r*CCPU+(c+1)%CCPU;cpuTriangles.push(i,i+CCPU,j,j,i+CCPU,j+CCPU);}
 }
 function applyCpu(p:Float32Array){
   if(p.length!==cpuRest.length||!p.every(Number.isFinite))return;
   cpuTarget??=new Float32Array(rest.length);
   for(let r=0;r<ROWS;r++)for(let c=0;c<COLS;c++){
      const y=r/(ROWS-1)*(RCPU-1),x=c/COLS*CCPU,ya=Math.floor(y),yb=Math.min(RCPU-1,ya+1),xa=Math.floor(x)%CCPU,xb=(xa+1)%CCPU,u=x-Math.floor(x),v=y-ya,i=(r*COLS+c)*3;
      for(let k=0;k<3;k++){
         const d=(r:number,c:number)=>p[(r*CCPU+c)*3+k]-cpuRest[(r*CCPU+c)*3+k];
         const off=(d(ya,xa)*(1-u)+d(ya,xb)*u)*(1-v)+(d(yb,xa)*(1-u)+d(yb,xb)*u)*v;
         cpuTarget[i+k]=rest[i+k]+Math.max(-.25,Math.min(.25,off));
      }
   }
 }
 function startCpu(){
   if(disposed||cpuWorker)return;
   try{
     document.body.dataset.clothPhysics='nedo-cpu-loading';posePins();cpuWorker=new Worker(new URL('./nedoCpuWorker.ts',import.meta.url),{type:'module'});
     cpuWorker.onmessage=e=>{
       if(disposed)return;
       const m=e.data;cpuBusy=false;
       if(m.kind==='error'){console.warn('NeDO CPU worker unavailable',m.message);cpuWorker?.terminate();cpuWorker=undefined;cpuReady=false;backend='xpbd';document.body.dataset.clothPhysics='xpbd';return;}
       if(m.kind==='ready'||m.kind==='positions'){cpuReady=true;backend=m.backend==='nedo-webgpu-worker'?'nedo-webgpu-worker':'nedo-cpu-worker';mesh.userData.physicsBackend=backend;document.body.dataset.clothPhysics=backend;applyCpu(m.positions);}
     };
     cpuWorker.onerror=e=>{console.warn('NeDO CPU worker stopped',e.message);cpuWorker?.terminate();cpuWorker=undefined;cpuReady=false;backend='xpbd';};
     cpuBusy=true;
     cpuWorker.postMessage({kind:'init',weights:new URL(modelWeightsUrl,location.origin).href,preferGpu:new URLSearchParams(location.search).get('bodyInspect')!=='physics'&&new URLSearchParams(location.search).get('clothBackend')!=='cpu',positions:cpuRest.slice(),triangles:new Uint32Array(cpuTriangles),cols:CCPU,spheres:spheres.map(s=>({center:s.center.toArray(),radius:s.radius}))});
   }catch(e){console.warn('NeDO CPU worker setup failed',e);cpuReady=false;backend='xpbd';}
 }
 async function init(){
    if(started||loading||disposed)return;started=true;loading=true;
    // NeDO GPU optimizer, not a look-alike simulation. Keep the browser usable
    // if WebGPU is disabled or the adapter cannot compile the compute kernels.
    try{
      const diagnostic=new URLSearchParams(location.search).get('bodyInspect');if(diagnostic&&diagnostic!=='physics')return;if(diagnostic==='physics'||!('gpu' in navigator)||new URLSearchParams(location.search).get('clothBackend')!=='webgpu'){startCpu();return;}
      const nedo=await import('nedo-web-sim');
      let abandoned=false,timer:number|undefined;
      const pending=nedo.createWorld({weights:modelWeightsUrl,precision:'auto',fixedDt:1/120,maxSubsteps:4,solverIterations:4,kinematicInterpolation:true,
        gravity:[0,-9.81*gravity,0],contact:{analyticSurfaceContact:true},preloadPipelines:['cloth','selfContact','analyticSurface'],sleeping:{enabled:true}});
      pending.then(w=>{if(abandoned)w.dispose();}).catch(()=>{});
      const runtime=await Promise.race([pending,new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>{abandoned=true;reject(Error('WebGPU initialization timeout'));},6500);})]).finally(()=>{if(timer)clearTimeout(timer);});
      if(disposed){runtime.dispose();return;}
      posePins();world=runtime;
      cloth=runtime.addCloth({positions:rest,triangles:data.triangles,initialPositions:positions.slice(),pinnedVertices:pinIds,material:{...nedo.ClothPresets.cotton,strainDamping:.002},preserveRestCurvature:true,selfContact:true,label:waist?'Reference cotton kurti hem':'Tailored pleated skirt'});
      colliders=spheres.map(s=>runtime.addCollider({type:'sphere',center:s.center.toArray() as [number,number,number],radius:s.radius,friction:.4}));
      runtime.addCollider({type:'plane',normal:[0,1,0],offset:0});
      cloth.setPinTargets(pinIds,target,{teleport:true});
      runtime.step(1);const verified=await cloth.readPositions();if(!verified.every(Number.isFinite))throw Error('NeDO cloth readback contained invalid vertices');if(disposed){runtime.dispose();return;}positions.set(verified);lastGood.set(verified);refreshVisual();backend='nedo-webgpu';mesh.userData.physicsBackend=backend;document.body.dataset.clothPhysics=backend;
    }catch(e){world?.dispose();world=undefined;cloth=undefined;backend='xpbd';mesh.userData.physicsBackend=backend;document.body.dataset.clothPhysics=backend;document.body.dataset.clothPhysics='xpbd';console.warn('NeDO GPU unavailable, starting CPU optimizer',e);startCpu();}
    finally{loading=false;}
 }
 function fallback(dt:number){
    const h=Math.min(.033,dt);for(let i=COLS;i<count;i++){const k=i*3;for(let a=0;a<3;a++){const x=positions[k+a],v=(x-prev[k+a])*.93, ext=a===1?-9.81*gravity:0;prev[k+a]=x;positions[k+a]=x+v+(ext+forces[k+a]+impulse.getComponent(a))*h*h;}}
    for(let it=0;it<6;it++){
      positions.set(target,0);
      for(const [a,b,l,k] of edges){const ia=a*3,ib=b*3,dx=positions[ib]-positions[ia],dy=positions[ib+1]-positions[ia+1],dz=positions[ib+2]-positions[ia+2],n=Math.hypot(dx,dy,dz)||1;
        const wa=a<COLS?0:1,wb=b<COLS?0:1,q=(n-l)*k/n/Math.max(1,wa+wb);
        positions[ia]+=dx*q*wa;positions[ia+1]+=dy*q*wa;positions[ia+2]+=dz*q*wa;
        positions[ib]-=dx*q*wb;positions[ib+1]-=dy*q*wb;positions[ib+2]-=dz*q*wb;
      }
      for(let i=COLS;i<count;i++){vec.fromArray(positions,i*3);for(const s of spheres){tmp.copy(vec).sub(s.center);const l=tmp.length(),r=s.radius+.008;if(l<r&&l>1e-6)vec.copy(s.center).addScaledVector(tmp,r/l);}
        vec.y=Math.max(.015,vec.y);vec.toArray(positions,i*3);}
    }
 }
 function update(dt:number,visible:boolean){
    mesh.visible=visible;mesh.userData.physicsBackend=backend;if(visible)document.body.dataset.clothPhysics=cpuWorker&&!cpuReady?'nedo-cpu-loading':backend;
    if(!visible){if(cloth&&simEnabled){cloth.setEnabled(false);simEnabled=false;}return;}
    if(!started&&!scheduled){scheduled=true;window.setTimeout(()=>{scheduled=false;if(!disposed&&mesh.visible)void init();},1000);}posePins();const h=Math.min(.05,Math.max(.005,dt));
    if(world&&cloth&&!loading){
       try{
         if(!simEnabled){cloth.setEnabled(true);simEnabled=true;}cloth.setPinTargets(pinIds,target);
         for(let i=0;i<colliders.length;i++)colliders[i].setTransform(spheres[i].center.toArray() as [number,number,number]);
         for(let i=COLS;i<count;i++)for(let k=0;k<3;k++)forces[i*3+k]+=impulse.getComponent(k);
         cloth.setExternalForces(forces);world.advance(h);
         if(!readBusy){readBusy=true;void cloth.readPositions().then(p=>{if(!disposed&&p.length===positions.length&&p.every(Number.isFinite)){positions.set(p);lastGood.set(p);refreshVisual();}}).catch(()=>{positions.set(lastGood);world?.dispose();world=undefined;cloth=undefined;backend='xpbd';startCpu();}).finally(()=>{readBusy=false;});}
       }catch{world?.dispose();world=undefined;cloth=undefined;backend='xpbd';positions.set(lastGood);prev.set(lastGood);startCpu();}
    }else if(cpuReady&&cpuWorker){
      const now=performance.now();
      if(!cpuBusy&&now-lastCpu>95){
        lastCpu=now;cpuBusy=true;const pins=new Float32Array(CCPU*3),cf=new Float32Array(cpuCount*3);
        for(let i=0;i<CCPU;i++){const q=cpuSample[i]*3;pins.set(target.subarray(q,q+3),i*3);}
        for(let i=CCPU;i<cpuCount;i++){const k=cpuSample[i]*3;for(let a=0;a<3;a++)cf[i*3+a]=forces[k+a]+impulse.getComponent(a);}
        cpuWorker.postMessage({kind:'step',pins,centers:spheres.map(s=>s.center.toArray()),gravity,forces:cf});
      }
      if(cpuTarget){for(let i=COLS*3;i<positions.length;i++)positions[i]+=(cpuTarget[i]-positions[i])*.48;positions.set(target,0);refreshVisual();}
    }else{fallback(h);refreshVisual();}
    forces.fill(0);impulse.multiplyScalar(.64);
 }
 function pull(point:THREE.Vector3,delta:THREE.Vector3,radius:number){for(let i=COLS;i<count;i++){vec.fromArray(positions,i*3);const distance=vec.distanceTo(point);if(distance<radius){const w=(1-distance/radius)*110;for(let k=0;k<3;k++)forces[i*3+k]+=delta.getComponent(k)*w;}}}
 function setGravity(g:number){gravity=Math.max(.1,Math.min(2.5,g));world?.setGravity([0,-9.81*gravity,0]);}
 let lastSample=-Infinity,lastResolve=-Infinity;
 function resolveLayers(moving=false){
   if(!mesh.visible||!inner.length)return;
   const now=performance.now();if(now-lastResolve<(moving?34:80))return;lastResolve=now;if(now-lastSample>(moving?40:140)){sampleInner();lastSample=now;}
   posePins();positions.set(target,0);if(cpuTarget)constrainArray(cpuTarget,COLS*3);
   if(upper&&upperBase){
     const a=upper.geometry.getAttribute('position'),m=new THREE.Matrix4().multiplyMatrices(rootInverse,upper.matrixWorld);
     const invHip=new THREE.Matrix4().multiplyMatrices(rootInverse,ctx.bones.hips.matrixWorld).invert();
     const origin=new THREE.Vector3(),goal=new THREE.Vector3(),delta=new THREE.Vector3();
     for(let i=0;i<visualStart;i++){
       const k=i*3;if(upperBase[k+1]>1.055||Math.abs(upperBase[k])>.23)continue;
       a.setXYZ(i,upperBase[k],upperBase[k+1],upperBase[k+2]);
       upper.getVertexPosition(i,origin).applyMatrix4(m);goal.copy(origin);
       if(envelope.project(goal)){delta.copy(goal).applyMatrix4(invHip).sub(origin.applyMatrix4(invHip));a.setXYZ(i,upperBase[k]+delta.x,upperBase[k+1]+delta.y,upperBase[k+2]+delta.z);}
     }
   }
   refreshVisual();
 }
 return {mesh,update,reset,pull,setGravity,resolveLayers,gust:(x:number,y:number,z:number)=>impulse.add(new THREE.Vector3(x,y,z)),dispose(){disposed=true;cpuWorker?.terminate();world?.dispose();if(!upper)mat.dispose();}};
}
