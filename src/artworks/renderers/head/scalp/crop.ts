
import { FULL_FIBERS, GUIDE_COUNT, GUIDE_LINKS, type Vec } from './groom.ts';
import { plantScalpFollicles, type Follicle, type ScalpSurface } from './follicles.ts';
import { scalpClearance } from './clearance.ts';

export const CROP_SAMPLES = 17;
export const CROP_FIBERS = 29_000;
export const CROP_STRIDE = 15;
const TAU = 2*Math.PI;
const unit = (v:Vec):Vec => {const d=Math.hypot(...v)||1;return v.map(x=>x/d) as Vec;};
const smooth = (v:number) => { const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t); };
const dot = (a:Vec,b:Vec) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const side = (a:Vec,b:Vec):Vec => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const hash = (i:number,n:number) => {
 let x=Math.imul(i+17,0x85ebca6b)^Math.imul(n+1,0x9e3779b1);
 x=Math.imul(x^(x>>>16),0x7feb352d); x=Math.imul(x^(x>>>15),0x846ca68b);
 return ((x^(x>>>16))>>>0)/4294967296;
};
const groupOf = (a:number) => (a+Math.PI)*GUIDE_COUNT/TAU;
// Rooted geodesic-style comb field: use one crown origin for the whole head.
// A continuous tangent-space rotation gives it a natural sweep without
// blending opposing directions at the old front/rear boundary.
const crownOrigin:Vec=[-.25,-5.36,-1.55];
export function croppedFlow(f:Follicle):Vec {
 const {root,normal}=f;
 const v=root.map((x,k)=>x-crownOrigin[k]) as Vec;
 const n=dot(v,normal);
 let radial=v.map((x,k)=>x-n*normal[k]) as Vec;
 const radius=Math.hypot(...radial);
 if(radius<1e-6) radial=side(normal,[0,0,1]);
 radial=unit(radial);
 const circum=unit(side(normal,radial));
 const upper=1-smooth((root[1]+4.72)/2.5);
 const front=smooth((root[2]+.70)/2.5);
 const temple=smooth((Math.abs(root[0])-1.8)/1.1);
 // The frontal sweep gradually relaxes into the temples and nape.
 // There is no plane cut, section switch, or separate cap.
 const turn=-(.20+.76*upper+.42*front*(1-.50*temple))
    +.065*Math.sin(root[0]*2.1+root[2]*1.5)+.035*Math.sin(root[0]*4.1-root[2]*2.0);
 return unit(radial.map((v,k)=>v*Math.cos(turn)+circum[k]*Math.sin(turn)) as Vec);
}

type Clearance = ReturnType<typeof scalpClearance>;
export function cropFiberTraits(f:Follicle,id:number){
 const top=1-smooth((f.root[1]+4.75)/2.3);
 const edge=1-smooth(f.margin/.82);
 const temple=smooth((Math.abs(f.angle)-.65)/.40)*(1-smooth((Math.abs(f.angle)-1.65)/.65));
 // Fine vellus/transitional fibers occur in a graduated band, not a hard
 // drawn line; neighboring terminal hairs vary in length and curvature.
 const baby=hash(id,18)<edge*(.35+.32*temple);
 const stray=!baby && hash(id,17)>.969;
 const whorl=1-smooth(Math.hypot(f.root[0]-crownOrigin[0],f.root[2]-crownOrigin[2])/.62);
 const layer=.5+.5*Math.sin(f.root[0]*2.25+f.root[2]*1.1+.60*Math.sin(f.root[2]*3.7));
 const length=baby ? .18+.54*hash(id,8) :
   (1.66+.46*hash(id,8)+.20*layer+.12*top)*(.72+.28*smooth(f.margin/.58))*(stray?1.045:1);
 const lift=baby ? .06+.15*hash(id,9) :
   .24+.31*top+.30*hash(id,9)+.24*layer+(stray?.43:0)-.13*whorl;
 const wave=(.12+.09*layer)*Math.sin(f.root[0]*3.4+f.root[2]*2.2)
   +.34*(hash(id,13)-.5)+(stray?.22*(hash(id,20)-.5):0);
 const bend=.29+.22*top+.25*hash(id,11)+.10*(1-layer);
 return {baby,stray,length,lift,wave,bend,top,layer};
}
function profile(f:Follicle, samples:number, id:number, outside:Clearance, traits=cropFiberTraits(f,id)):Vec[] {
 const n=f.normal, flow=croppedFlow(f), cross=side(n,flow);
 const {baby,stray,length,lift,wave,bend,top,layer}=traits;
 const yaw=(hash(id,14)-.5)*(baby?1.10:stray?.56:.28);
 const d=unit(flow.map((v,k)=>v*Math.cos(yaw)+cross[k]*Math.sin(yaw)) as Vec), m=side(n,d);
 const p=f.root.map((v,k)=>v-.001*n[k]) as Vec;
 const points:Vec[]=[[...p]], arc=[0], steps=16;
 for(let j=1;j<=steps;j++){
   const t=(j-.5)/steps;
   const curl=wave*t+(.10+.095*layer)*Math.sin(t*4.2+hash(id,19)*.75)*top;
   const fall=(baby?.18:.37)*t*t;
   // Smooth arcing shafts spring up at the root then fall with gravity.
   // Sparse flyaways have a slightly higher lift but still curve softly.
   const normalFlow=lift*(1-t)-bend*t+(stray?.15*Math.sin(Math.PI*t):0);
   const tangent=unit(d.map((v,k)=>v*(1-.18*t)+n[k]*normalFlow+m[k]*curl+(k===1?fall:0)) as Vec);
   for(let k=0;k<3;k++)p[k]+=tangent[k]*length/steps;
   outside(p,j/steps,baby?.009:.023);
   const prev=points[points.length-1];
   arc.push(arc[j-1]+Math.hypot(p[0]-prev[0],p[1]-prev[1],p[2]-prev[2]));
   points.push([...p]);
 }
 // Cut each filament by arc length after head clearance, not by projection.
 let k=1;
 return Array.from({length:samples},(_,i)=>{
   const d=Math.min(arc[steps],length)*i/(samples-1);
   while(k<steps && arc[k]<d)k++;
   const a=points[k-1],b=points[k],q=(d-arc[k-1])/Math.max(1e-8,arc[k]-arc[k-1]);
   return a.map((v,n)=>v+(b[n]-v)*q) as Vec;
 });
}
export function createCrop(surface:ScalpSurface|undefined,total=CROP_FIBERS){
 const plant=plantScalpFollicles(surface), outside=scalpClearance(surface);
 const data=new Float32Array(total*CROP_SAMPLES*2*CROP_STRIDE),indices=new Uint32Array(total*(CROP_SAMPLES-1)*6);
 let p=0,k=0;
 for(let i=0;i<total;i++){
   const f=plant((i+hash(i,1))/total,hash(i,2),hash(i,3),hash(i,4)-.5);
   const traits=cropFiberTraits(f,i);
   const curve=profile(f,CROP_SAMPLES,i,outside,traits);
   const width=(total>=FULL_FIBERS?.00138+.00142*hash(i,5):.00230+.00210*hash(i,5))
      *(.80+.20*smooth(f.margin/.4))*(traits.baby?.48:traits.stray?.70:1);
   const pigment=.39+.72*hash(i,6)+.08*traits.layer+(traits.baby?.06:0);
   const tone=hash(i,7);
   for(let j=0;j<CROP_SAMPLES;j++){
     const t=j/(CROP_SAMPLES-1), a=curve[Math.max(0,j-1)],b=curve[Math.min(CROP_SAMPLES-1,j+1)];
     const tangent=unit(b.map((x,k)=>x-a[k]) as Vec);
     // A short cut has a solid shaft almost to the end, not a long fade.
     const tipStart=traits.baby?.44+.20*hash(i,10):.67+.22*hash(i,10);
     const radius=width*(1-.955*smooth((t-tipStart)/(1-tipStart)));
     for(const sign of [-1,1]){
       data.set([...curve[j],...tangent,sign,radius,t,groupOf(f.angle),pigment,tone,...f.normal],p);p+=CROP_STRIDE;
     }
     if(j<CROP_SAMPLES-1){
       const v=(i*CROP_SAMPLES+j)*2;
       indices.set([v,v+1,v+2,v+1,v+3,v+2],k);k+=6;
     }
   }
 }
 return {data,indices,stride:CROP_STRIDE};
}
export function cropGuides(surface?:ScalpSurface){
 const plant=plantScalpFollicles(surface), outside=scalpClearance(surface);
 return Array.from({length:GUIDE_COUNT},(_,i)=>{
   const angle=-Math.PI+(i+.12)*TAU/GUIDE_COUNT;
   const picked=Array.from({length:13},(_,k)=>plant((k+.5)/13,.59,.38,0,angle));
   // Pick an upper scalp guide, not a root on the last row of the hairline.
   const f=picked.sort((a,b)=>Math.abs(a.root[1]+3.5)-Math.abs(b.root[1]+3.5))[0];
   const traits=cropFiberTraits(f,i);
   return { points:profile(f,GUIDE_LINKS+1,i,outside,{...traits,baby:false,stray:false,length:Math.max(1.72,traits.length)}), normal:f.normal };
 });
}

