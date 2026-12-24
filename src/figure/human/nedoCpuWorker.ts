import {createWorld,ClothPresets,type World,type ClothBody,type Collider} from 'nedo-web-sim';
type Fabric='cotton'|'denim';
type Region={start:number;count:number;triangles:Uint32Array;pins:Uint32Array;fabric:Fabric};
type Sphere={center:[number,number,number];radius:number};
type Init={kind:'init';weights:string;preferGpu?:boolean;positions:Float32Array;initialPositions?:Float32Array;triangles:Uint32Array;cols:number;spheres:Sphere[];regions?:Region[];selfContact?:boolean};
type Step={kind:'step';pins:Float32Array;centers:[number,number,number][];gravity:number;forces:Float32Array};
type Msg=Init|Step|{kind:'dispose'};
const port=self as unknown as {onmessage:((e:MessageEvent<Msg>)=>void)|null;postMessage:(m:unknown,t?:Transferable[])=>void};
let backend:"nedo-webgpu-worker"|"nedo-cpu-worker"="nedo-cpu-worker";
let world:World|undefined,colliders:Collider[]=[],regions:{body:ClothBody;start:number;count:number;pins:Uint32Array}[]=[],total=0;
function dispose(){world?.dispose();world=undefined;regions=[];colliders=[];}
async function read(kind:'ready'|'positions'){
 const result=new Float32Array(total*3);
 for(const region of regions){const positions=await region.body.readPositions();if(!positions.every(Number.isFinite))throw Error('Invalid NeDO CPU result');result.set(positions,region.start*3);}
 port.postMessage({kind,positions:result,backend},[result.buffer]);
}
port.onmessage=async(e)=>{
 const m=e.data;
 try{
  if(m.kind==='dispose'){dispose();return;}
  if(m.kind==='init'){
   dispose();total=m.positions.length/3;const response=await fetch(m.weights);if(!response.ok)throw Error('NeDO weight asset unavailable');
   const weights=new Uint8Array(await response.arrayBuffer());
   const options={weights,fixedDt:1/40,maxSubsteps:1,solverIterations:2,gravity:[0,-9.81,0] as [number,number,number],contact:{analyticSurfaceContact:true,clothContactRadius:.004}};
   backend='nedo-cpu-worker';
   // Compilation and dispatch stay off the UI thread. GPU initialization
   // can time out without leaving the worker (or a stale GPU world) alive.
   if(m.preferGpu!==false&&typeof navigator!=='undefined'&&'gpu' in navigator){
     let abandoned=false,timer:ReturnType<typeof setTimeout>|undefined;
     try{
       const pending=createWorld({...options,backend:'webgpu',preloadPipelines:['cloth','selfContact','analyticSurface']});
       pending.then(w=>{if(abandoned)w.dispose();}).catch(()=>{});
       world=await Promise.race([pending,new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abandoned=true;reject(Error('NeDO worker GPU startup timeout'));},7000);})]);
       backend='nedo-webgpu-worker';
     }catch{abandoned=true;world=undefined;}finally{if(timer)clearTimeout(timer);}
   }
   if(!world)world=await createWorld({...options,backend:'cpu-ref',solverIterations:1});
   const descriptors=m.regions??[{start:0,count:total,triangles:m.triangles,pins:Uint32Array.from({length:m.cols},(_,i)=>i),fabric:'cotton' as const}];
   for(const region of descriptors){
     const body=world.addCloth({positions:m.positions.slice(region.start*3,(region.start+region.count)*3),initialPositions:m.initialPositions?.slice(region.start*3,(region.start+region.count)*3),triangles:region.triangles,pinnedVertices:region.pins,material:{...ClothPresets[region.fabric],strainDamping:.002},preserveRestCurvature:true,selfContact:m.selfContact??true,solverGroup:0});
     if(m.initialPositions){const targets=new Float32Array(region.pins.length*3);region.pins.forEach((i,k)=>targets.set(m.initialPositions!.subarray((region.start+i)*3,(region.start+i)*3+3),k*3));body.setPinTargets(region.pins,targets,{teleport:true});}
     regions.push({body,start:region.start,count:region.count,pins:region.pins});
   }
   colliders=m.spheres.map(s=>world!.addCollider({type:'sphere',center:s.center,radius:s.radius,friction:.45}));
   world.addCollider({type:'plane',normal:[0,1,0],offset:0});
   world.step(1);await read('ready');return;
  }
  if(m.kind==='step'&&world&&regions.length){
   world.setGravity([0,-9.81*m.gravity,0]);for(let i=0;i<colliders.length;i++)if(m.centers[i])colliders[i].setTransform(m.centers[i]);
   let cursor=0;
   for(const {body,start,count,pins} of regions){const length=pins.length*3;body.setPinTargets(pins,m.pins.subarray(cursor,cursor+length));cursor+=length;body.setExternalForces(m.forces.subarray(start*3,(start+count)*3));}
   world.step(1);await read('positions');
  }
 }catch(err){port.postMessage({kind:'error',message:String(err)});dispose();}
};
