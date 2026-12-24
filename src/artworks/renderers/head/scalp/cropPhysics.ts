
import { cropGuides } from './crop.ts';
import { GUIDE_COUNT, GUIDE_LINKS, type Vec } from './groom.ts';
import type { ScalpSurface } from './follicles.ts';
import { scalpClearance } from './clearance.ts';

const lim=(x:number,max:number)=>Math.min(max,Math.max(-max,x));
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const arc=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
const distance=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export function createCropPhysics(surface?:ScalpSurface){
 const bind=cropGuides(surface), clear=scalpClearance(surface);
 const current=bind.map(g=>g.points.map(v=>[...v] as Vec));
 const previous=bind.map(g=>g.points.map(v=>[...v] as Vec));
 const lengths=bind.map(g=>g.points.slice(1).map((v,j)=>distance(v,g.points[j])));
 const clearAtRest=bind.map(g=>g.points.map((b,i)=>{
   const p=[...b] as Vec;clear(p,i/GUIDE_LINKS,.017);return distance(p,b);
 }));
 const offsets=new Float32Array(GUIDE_COUNT*GUIDE_LINKS*3);
 const h=1/120;
 let initialized=false, elapsed=0, y0=0,p0=0,vy=0,vp=0,ay=0,ap=0;
 function pose(yaw:number,pitch:number,dt:number,reduced=false){
   if(reduced || !initialized) {
     bind.forEach((g,i)=>g.points.forEach((b,j)=>{
       for(let k=0;k<3;k++)current[i][j][k]=previous[i][j][k]=b[k];
     }));
     y0=yaw;p0=pitch;vy=vp=ay=ap=elapsed=0;offsets.fill(0);
     initialized=!reduced;return offsets;
   }
   const frame=Math.max(.001,Math.min(.05,dt));
   const yRate=lim(arc(yaw-y0)/frame,6), pRate=lim(arc(pitch-p0)/frame,6), smoothing=1-Math.exp(-frame*16);
   ay+=(lim((yRate-vy)/frame,20)-ay)*smoothing;
   ap+=(lim((pRate-vp)/frame,20)-ap)*smoothing;
   y0=yaw;p0=pitch;vy=yRate;vp=pRate;
   const g:Vec=[Math.sin(yaw)*Math.sin(pitch)*14,(Math.cos(pitch)-1)*14,-Math.cos(yaw)*Math.sin(pitch)*14];
   elapsed+=frame;
   while(elapsed>=h){
     elapsed-=h;
     for(let i=0;i<current.length;i++){
       const {points:rest,normal}=bind[i], points=current[i], last=previous[i], root=rest[0];
       for(let j=1;j<=GUIDE_LINKS;j++){
         const t=j/GUIDE_LINKS, p=points[j], b=rest[j], q=last[j];
         const [x,y,z]=b;
         // In the rotating head frame, angular acceleration makes the
         // free lengths lag. Gravity changes with tilt, never with time alone.
         const inertial:Vec=[-ay*(z+1.1)*.58-.27*vy*vy*x,
           ap*(z+1.1)*.57,
           ay*x*.58-ap*(y+.8)*.51-.27*vy*vy*(z+1.1)];
         for(let k=0;k<3;k++){
           const v=p[k];
           p[k]+= (v-q[k])*(.925+.041*t)+h*h*((g[k]+inertial[k])*t-(v-b[k])*(81-32*t));
           q[k]=v;
         }
       }
       for(let pass=0;pass<6;pass++){
         for(let j=1;j<=GUIDE_LINKS;j++){
           const p=points[j], a=points[j-1], b=rest[j], t=j/GUIDE_LINKS;
           const d=distance(a,p)||1, correction=(d-lengths[i][j-1])/d, share=j===1?0:.47;
           for(let k=0;k<3;k++){
             const impulse=(p[k]-a[k])*correction;
             a[k]+=impulse*share;p[k]-=impulse*(1-share);
             p[k]=b[k]+lim(p[k]-b[k],.29*t);
           }
           const prior=[...p] as Vec;
           clear(p,t,.017);
           const shift=distance(p,prior);
           const weight=shift>1e-8?Math.min(1,clearAtRest[i][j]/shift):1;
           for(let k=0;k<3;k++)p[k]+=(prior[k]-p[k])*weight;
           // At the crown the radial collider has a pole; also guard the
           // relative lift above each guide's own surface plane.
           const lift=dot(p.map((v,k)=>v-root[k]) as Vec,normal);
           const keep=Math.min(.026,dot(b.map((v,k)=>v-root[k]) as Vec,normal));
           if(lift<keep)for(let k=0;k<3;k++)p[k]+=normal[k]*(keep-lift);
         }
       }
     }
   }
   for(let i=0,k=0;i<current.length;i++)for(let j=1;j<=GUIDE_LINKS;j++)for(let axis=0;axis<3;axis++)
     offsets[k++]=current[i][j][axis]-bind[i].points[j][axis];
   return offsets;
 }
 return {pose,current,bind,lengths};
}

