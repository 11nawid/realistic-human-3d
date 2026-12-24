
import { GUIDE_COUNT, GUIDE_LINKS } from './groom.ts';
import { CROP_SAMPLES } from './crop.ts';
import { makeStrandContacts } from './strandContacts.ts';
type WorkMessage = { geometry:Float32Array } | { pose:Float32Array };

let geometry:Float32Array, target:Float32Array, normals:Float32Array, radii:Float32Array;
let total=0, warm:Float32Array|undefined, solver:ReturnType<typeof makeStrandContacts>;
const samples=CROP_SAMPLES;
self.onmessage=(event:MessageEvent<WorkMessage>)=>{
 const job=event.data;
 if('geometry' in job){
   geometry=job.geometry; total=geometry.length/(samples*8);
   target=new Float32Array(total*samples*3); radii=new Float32Array(total*samples);normals=new Float32Array(total*3);
   for(let f=0;f<total;f++){
     const h=f*samples*8;
     normals.set(geometry.subarray(h+4,h+7),f*3);
     for(let j=0;j<samples;j++)radii[f*samples+j]=geometry[h+j*8+3];
   }
   solver=makeStrandContacts(total,samples);warm=undefined;
   return;
 }
 if(!solver)return;
 const guide=job.pose;
 for(let f=0;f<total;f++){
   const head=f*samples*8,q=geometry[head+7],ga=Math.floor(q)%GUIDE_COUNT,gb=(ga+1)%GUIDE_COUNT,u=q-Math.floor(q);
   const nx=geometry[head+4],ny=geometry[head+5],nz=geometry[head+6];
   const mobility=[1,.28,.12,.055][Math.floor(q/GUIDE_COUNT)]??1;
   for(let j=0;j<samples;j++){
     const i=f*samples+j,p=i*8,k=i*3,t=j/(samples-1), link=t*GUIDE_LINKS;
     const l=Math.floor(link),v=link-l;
     const a0=3*(ga*GUIDE_LINKS+l-1), b0=3*(gb*GUIDE_LINKS+l-1),a1=a0+3,b1=b0+3;
     let x=0,y=0,z=0;
     for(let axis=0;axis<3;axis++){
       const a=l>0?guide[a0+axis]:0,b=l>0?guide[b0+axis]:0;
       const nextA=l<GUIDE_LINKS?guide[a1+axis]:a,nextB=l<GUIDE_LINKS?guide[b1+axis]:b;
       const left=a+(nextA-a)*v,right=b+(nextB-b)*v,val=left+(right-left)*u;
       if(axis===0)x=val;else if(axis===1)y=val;else z=val;
     }
     x*=mobility;y*=mobility;z*=mobility;
     const push=Math.max(0,-(x*nx+y*ny+z*nz)-.026*t);
     target[k]=geometry[p]+x+nx*push;target[k+1]=geometry[p+1]+y+ny*push;target[k+2]=geometry[p+2]+z+nz*push;
   }
 }
 const result=solver.solve(target,radii,normals,total>=100_000?1:2,warm);
 warm=result.correction;
 const duplicated=new Float32Array(warm.length*2);
 for(let k=0,p=0;k<warm.length;k+=3,p+=6){
   duplicated[p]=duplicated[p+3]=warm[k];duplicated[p+1]=duplicated[p+4]=warm[k+1];duplicated[p+2]=duplicated[p+5]=warm[k+2];
 }
 self.postMessage({correction:duplicated,contacts:result.contacts},{transfer:[duplicated.buffer]});
};

