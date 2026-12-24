import { headSurface } from '../geometry.ts';
import { scalpClearance } from './clearance.ts';
import { plantScalpFollicles, type ScalpSurface } from './follicles.ts';
export type Vec = [number, number, number];
export const GUIDE_COUNT = 20, GUIDE_LINKS = 4, FIBERS = 9300, FULL_FIBERS = 100_000, STUBBLE_SAMPLES = 6;
const PI = Math.PI;
const grid: [number, Vec[]][] = [
 [0, [[0.035,-5.30,-.35],[.11,-5.43,1.47],[.18,-4.77,3.04],[.23,-3.52,3.75],[.29,-2.24,3.91],[.35,-1.39,3.76]]],
 [.31,[[.16,-5.33,-.38],[.48,-5.45,1.55],[.72,-4.67,3.04],[.96,-3.43,3.77],[1.10,-2.18,3.87],[1.23,-1.39,3.73]]],
 [.62,[[.26,-5.34,-.48],[.90,-5.36,1.18],[1.49,-4.70,2.81],[1.89,-3.36,3.68],[2.04,-2.14,3.76],[2.14,-1.33,3.59]]],
 [.88,[[.34,-5.35,-.59],[1.43,-5.2,.83],[2.31,-4.38,2.47],[2.80,-3.12,3.19],[2.98,-1.80,3.34],[3.04,-.51,3.13]]],
 [1.04,[[.43,-5.32,-.73],[1.85,-5.04,.61],[2.87,-3.98,2.08],[3.40,-2.12,2.94],[3.47,-.57,2.84],[3.46,1.92,2.68]]],
 [1.22,[[.49,-5.29,-.90],[2.23,-4.83,.37],[3.41,-3.45,1.83],[3.83,-.98,2.30],[3.60,3.77,2.29],[2.78,7.62,3.04]]],
 [1.48,[[.58,-5.27,-1.13],[2.53,-4.61,-.21],[3.70,-2.91,.72],[4.11,.37,1.06],[3.94,4.55,1.26],[4.65,7.87,2.26]]],
 [1.78,[[.59,-5.24,-1.36],[2.77,-4.34,-.97],[3.73,-2.64,-.60],[4.13,.54,-.58],[3.90,4.38,-.39],[4.74,7.47,-.05]]],
 [2.14,[[.51,-5.28,-1.62],[2.56,-4.22,-2.04],[3.38,-2.29,-2.55],[3.62,.91,-2.51],[3.20,4.59,-2.52],[3.90,7.63,-2.17]]],
 [2.57,[[.31,-5.31,-1.86],[1.75,-4.26,-3.04],[2.25,-2.19,-4.25],[2.39,.87,-4.20],[2.23,4.48,-4.14],[2.84,8.18,-3.79]]],
 [PI, [[0,-5.30,-1.98],[0,-4.43,-3.58],[0,-2.16,-5.18],[0,1.22,-5.49],[0,4.83,-4.95],[0,8.03,-4.11]]]
];
export const mix = (a:number,b:number,t:number) => a+(b-a)*t;
const clamp = (x:number) => Math.max(0,Math.min(1,x));
const ease = (x:number) => { const t=clamp(x); return t*t*(3-2*t); };
const rnd=(i:number,s:number)=> {const n=Math.sin((i+1)*37.59+s*519.039)*43758.55; return n-Math.floor(n);};

type Planter = ReturnType<typeof plantScalpFollicles>;
function place(i:number,total:number,plant:Planter){
  const order=(i+rnd(i,3))*FIBERS/total;
  const faceLock=order>=6400 && order<8200, backLock=order>=8200;
  const raw=faceLock?(i%2?1:-1)*(1.125+.59*(order-6400)/1800):
    backLock?(i%2?1:-1)*(1.87+(PI-1.87)*(order-8200)/(FIBERS-8200)):
    -PI+2*PI*order/6400;
  return {faceLock,backLock,follicle:plant(faceLock||backLock?rnd(i,23):Math.min(.999999,order/6400),rnd(i,24),rnd(i,25),rnd(i,26)-.5,faceLock||backLock?raw:undefined)};
}
const spline=(a:number,b:number,c:number,d:number,t:number)=> b+0.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*b-3*c+d-a)));
const sample=(points:Vec[],t:number):Vec=>{
  const x=clamp(t)*(points.length-1), j=Math.min(points.length-2,Math.floor(x)), f=x-j;
  const p=points[Math.max(0,j-1)], q=points[j], r=points[j+1], s=points[Math.min(j+2,points.length-1)];
  return [0,1,2].map(k=>spline(p[k],q[k],r[k],s[k],f)) as Vec;
};
export function groomCurve(angle:number):Vec[]{
  const a=Math.min(Math.PI,Math.abs(angle)), side=Math.sign(angle)||1;
  const j=Math.max(1,grid.findIndex(([k])=>k>=a));
  const [lo,A]=grid[j-1],[hi,B]=grid[j],f=clamp((a-lo)/(hi-lo));
  return A.map((p,i)=>[side*mix(p[0],B[i][0],f),mix(p[1],B[i][1],f),mix(p[2],B[i][2],f)] as Vec);
}
export function guideRest(group:number){
 const a=-PI+2*PI*group/GUIDE_COUNT;
 const p=groomCurve(a);
 return Array.from({length:GUIDE_LINKS+1},(_,i)=>sample(p,i/GUIDE_LINKS));
}
export function createGroom(total=FIBERS,samples=20){
 const surface = headSurface();
 const outside = scalpClearance(surface);
 const plant = plantScalpFollicles(surface);
 const full=total>FIBERS;
 const stride=12, rings=total*samples*2, data=new Float32Array(rings*stride), indices=new Uint32Array(total*(samples-1)*6);
 let p=0,k=0;
 for(let i=0;i<total;i++){
  // Staggered follicles across five layers; narrow clumps are blended into
  // the continuous angular groom rather than modeled as opaque hair cards.
  const {faceLock,backLock,follicle}=place(i,total,plant);
  const bearing=follicle.angle;
  const a=Math.max(-PI,Math.min(PI,bearing+.030*Math.sin(bearing*22)*(.36+.64*(1-ease((Math.abs(bearing)-.78)/.3)))));
  const side=Math.sign(a)||1, frontal=Math.abs(a);
  const group = ((a+PI)*GUIDE_COUNT/(2*PI)) % GUIDE_COUNT;
  const layer=rnd(i,7), feather=rnd(i,9), stray=feather>.971;
  const tuft=Math.sin(a*79+Math.sin(a*27)*1.8), small=Math.sin(a*159+1.1);
  const curve=groomCurve(a+0.011*tuft+0.004*small);
  const wisp=.5+.5*Math.sin(a*25+1.1);
  const style=.55*Math.sin(a*11+.3)+.26*Math.sin(a*21+2);
  const fringe=1-ease((frontal-.92)/.34);
  const radialX=Math.sin(a),radialZ=Math.cos(a);
  const span=.945+.106*rnd(i,2)-(.032+.140*wisp)*fringe*rnd(i,6);
  const tone=.47+.54*rnd(i,4)**1.7+.10*tuft+(stray?.11:0);
  const width=(full ? .00114+.00213*rnd(i,8)**1.35 : .0068+.0125*rnd(i,8)**1.5)*(stray?.49:1)*(1+.19*ease((frontal-.89)/.49));
  const sampled:Vec[]=[];
  const {root,normal,direction}=follicle;
  let begin=0;
  for(let j=1;j<curve.length;j++) if(root[1]>curve[j][1])begin=j/(curve.length-1);
  if(begin<1){const j=Math.round(begin*(curve.length-1));
   begin+=(1/(curve.length-1))*clamp((root[1]-curve[j][1])/Math.max(.09,curve[j+1][1]-curve[j][1]));}
  begin=Math.min(begin,.83);
  const remaining=Math.max(.40,curve.at(-1)![1]-root[1]);
  const rootBlend=Math.min(.68,Math.max(.17,2.05/(remaining+1.4)));
  for(let j=0;j<samples;j++){
   const local=j/(samples-1), t=mix(begin,1,local), v=sample(curve,mix(begin,span,local));
   const dangle=(frontal-1.12)/.59;
   const belly=Math.sin(Math.PI*.76*t);
   const layerVolume=(layer-.35)*(.09+.38*belly);
   const rag=(.12*(rnd(i,10)-.5)+.086*tuft+.038*small)*belly;
   const shape=ease((t-.53)/.47);
   const curl=shape*(.27*tuft+.16*small+.29*(rnd(i,12)-.5)+(stray?.53:0));
   const crownSpread=(1-ease(t/.23))*(rnd(i,13)-.5);
   v[0]+=radialX*(layerVolume+rag)+side*(curl*(1-.77*fringe)+.18*crownSpread);
   v[1]+=(.61*(rnd(i,14)-.5)+.23*tuft)*shape-.18*layer*belly+.12*crownSpread;
   v[2]+=radialZ*(layerVolume+rag)+curl*(.49+.31*fringe)+.15*crownSpread;
   const long = 1-fringe;
   const sway=Math.sin(t*10.4+style+side*.6)*ease((t-.39)/.61)*long;
   v[1]+=(.42*style+.28*small)*shape*long;
   const central=1-ease(frontal/.47);
   const crown=1-ease((t-.17)/.34);
   const sideFlow=ease((frontal-1.03)/.28)*(1-ease((frontal-1.67)/.52));
   v[0]+=.63*sway + central*(-side*.31*ease((t-.35)/.52)+.38*(rnd(i,17)-.5)+.10*Math.sin(a*22+1.1)*shape);
   v[1]-=(.20+.17*layer)*crown;
   v[2]+=.34*sway+.32*style*shape*long+sideFlow*shape*(.83+.63*layer);
   v[0]+=side*sideFlow*shape*(.26+.22*layer)*Math.sin(t*8.1+style);
   v[1]+=.26*sideFlow*shape*Math.sin(17*a+side*.55);
   if(faceLock){
     const flow=ease((t-.59)/.41), curl=ease((t-.82)/.18);
     v[0]=mix(v[0],side*(2.64+1.37*dangle+0.83*curl+.24*style+.45*(layer-.5)),flow*.75);
     v[1]=mix(v[1],7.43+1.23*layer+.47*style+.29*tuft+.27*Math.sin(t*5+a*13)+.56*(rnd(i,19)-.5),flow*.96);
     v[2]=mix(v[2],2.44+.65*layer+.48*curl+.25*tuft,flow*.96);
   } else if(frontal>1.64){
     const curl=ease((t-.78)/.22);
     v[0]+=side*curl*(.44+.56*layer+.21*style) * ease((Math.PI-frontal)/.92);
     v[2]-=curl*(.72+.49*layer) * ease((frontal-1.66)/.86);
     v[1]+=curl*(.31+.23*style-.25*tuft);
   }
   if(backLock){
     const weight=ease((t-.52)/.48), turn=ease((t-.81)/.19);
     v[0]+=side*weight*(.37+.26*tuft)*ease((PI-frontal)/.7)+.32*Math.sin(8.5*t+style)*weight;
     v[1]+=(.49+.56*layer+.49*tuft)*weight-.23*turn;
     v[2]-=weight*(.43+.76*layer)+.49*turn;
   }
   // Each shaft begins at its own barycentric follicle, grows out at
   // the regional exit angle, then joins the outer hairstyle envelope.
   const r=local/rootBlend;
   if(r<1){
    const envelope=ease(r), reach=(.55+.30*layer)*r, emergence=.105*r+.13*r*r;
    for(let d=0;d<3;d++){
     const planted=root[d]+direction[d]*reach+normal[d]*(emergence-.0007);
     v[d]=mix(planted,v[d],envelope);
    }
   }
   outside(v,local,.105+.26*layer + (stray?.18:0));
   sampled.push(v);
  }
  for(let j=0;j<samples;j++){
   const t=j/(samples-1),pos=sampled[j],a0=sampled[Math.max(0,j-1)],a1=sampled[Math.min(samples-1,j+1)];
   const tx=a1[0]-a0[0],ty=a1[1]-a0[1],tz=a1[2]-a0[2], d=Math.hypot(tx,ty,tz)||1;
   const radius=width*(.66+.34*ease(t/.12))*(1-.96*ease((t-.69)/.31));
   for(const s of [-1,1]){
     data.set([pos[0],pos[1],pos[2], tx/d,ty/d,tz/d,s,radius,t,group,tone,layer],p);
     p+=stride;
   }
   if(j<samples-1){const b=(i*samples+j)*2;indices[k++]=b;indices[k++]=b+1;indices[k++]=b+2;
     indices[k++]=b+1;indices[k++]=b+3;indices[k++]=b+2;}
  }
 }
 return { data, indices, stride };
}

/** Cropped inspection groom. Uses precisely the same follicle placement
 * as the longer style so trim length never changes where hair grows. */
export function createStubble(total=FIBERS,surface?:ScalpSurface){
 const plant=plantScalpFollicles(surface);
 const samples=STUBBLE_SAMPLES,stride=12,full=total>FIBERS;
 const data=new Float32Array(total*samples*2*stride), indices=new Uint32Array(total*(samples-1)*6);
 let p=0,k=0;
 for(let i=0;i<total;i++){
   const {follicle:{root,normal,direction,angle,margin}}=place(i,total,plant);
   const group=((angle+PI)*GUIDE_COUNT/(2*PI))%GUIDE_COUNT;
   const edge=ease(Math.max(0,margin)/.39);
   const length=(.069+.108*rnd(i,31)**1.66)*(.75+.25*edge);
   const radius=(full?.00122+.00084*rnd(i,32):.00253+.00124*rnd(i,32))*(.75+.25*edge);
   const tone=.53+.48*rnd(i,33), layer=.53+.45*rnd(i,34);
   const loft=.45+.33*rnd(i,35), lean=.75+.38*rnd(i,36);
   for(let j=0;j<samples;j++){
     const t=j/(samples-1), h=length*(loft*t-.18*t*t)-.00055, slip=length*lean*(.70*t+.18*t*t);
     const x=root[0]+normal[0]*h+direction[0]*slip;
     const y=root[1]+normal[1]*h+direction[1]*slip;
     const z=root[2]+normal[2]*h+direction[2]*slip;
     const u=length*(loft-.36*t), v=length*lean*(.70+.36*t);
     const tx=normal[0]*u+direction[0]*v,ty=normal[1]*u+direction[1]*v,tz=normal[2]*u+direction[2]*v;
     const m=Math.hypot(tx,ty,tz)||1, r=radius*(1-.96*ease((t-.48)/.52));
     for(const sign of [-1,1]){
       data.set([x,y,z,tx/m,ty/m,tz/m,sign,r,t,group,tone,layer],p);p+=stride;
     }
     if(j<samples-1){
      const b=(i*samples+j)*2;indices[k++]=b;indices[k++]=b+1;indices[k++]=b+2;
      indices[k++]=b+1;indices[k++]=b+3;indices[k++]=b+2;
     }
   }
 }
 return {data,indices,stride};
}
