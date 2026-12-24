import {createWorld,ClothPresets,type World,type ClothBody,type Collider} from 'nedo-web-sim';
type Init={kind:'init';weights:string;positions:Float32Array;triangles:Uint32Array;cols:number;spheres:{center:[number,number,number];radius:number}[]};
type Step={kind:'step';pins:Float32Array;centers:[number,number,number][];gravity:number;forces:Float32Array};
type Msg=Init|Step|{kind:'dispose'};
const port=self as unknown as {onmessage:((e:MessageEvent<Msg>)=>void)|null;postMessage:(m:unknown,t?:Transferable[])=>void};
let world:World|undefined,body:ClothBody|undefined,colliders:Collider[]=[],cols=0;
port.onmessage=async(e)=>{
 const m=e.data;
 try{
  if(m.kind==='dispose'){world?.dispose();world=undefined;body=undefined;return;}
  if(m.kind==='init'){
   cols=m.cols;const response=await fetch(m.weights);if(!response.ok)throw Error('NeDO weight asset unavailable');
   const weights=new Uint8Array(await response.arrayBuffer());
   world=await createWorld({backend:'cpu-ref',weights,fixedDt:1/40,maxSubsteps:1,solverIterations:1,gravity:[0,-9.81,0]});
   body=world.addCloth({positions:m.positions,triangles:m.triangles,pinnedVertices:Array.from({length:cols},(_,i)=>i),material:{...ClothPresets.cotton,strainDamping:.002},preserveRestCurvature:true,selfContact:false});
   colliders=m.spheres.map(s=>world!.addCollider({type:'sphere',center:s.center,radius:s.radius,friction:.4}));
   world.addCollider({type:'plane',normal:[0,1,0],offset:0});
   world.step(1);const p=await body.readPositions();if(!p.every(Number.isFinite))throw Error('Invalid NeDO CPU result');
   const copy=p.slice();port.postMessage({kind:'ready',positions:copy},[copy.buffer]);return;
  }
  if(m.kind==='step'&&world&&body){
   world.setGravity([0,-9.81*m.gravity,0]);for(let i=0;i<colliders.length;i++)colliders[i].setTransform(m.centers[i]);
   body.setPinTargets(Array.from({length:cols},(_,i)=>i),m.pins);body.setExternalForces(m.forces);world.step(1);
   const p=await body.readPositions();if(!p.every(Number.isFinite))throw Error('Invalid NeDO CPU result');
   const copy=p.slice();port.postMessage({kind:'positions',positions:copy},[copy.buffer]);
  }
 }catch(err){port.postMessage({kind:'error',message:String(err)});world?.dispose();world=undefined;body=undefined;}
};
