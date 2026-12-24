import {CROP_FIBERS,CROP_SAMPLES,CROP_STRIDE} from './crop.ts';
import {FULL_FIBERS,GUIDE_COUNT,type Vec} from './groom.ts';
import {plantScalpFollicles,scalpPart,type ScalpSurface,type Follicle} from './follicles.ts';
import {scalpClearance} from './clearance.ts';
const TAU=Math.PI*2;
const smooth=(a:number,b:number,x:number)=>{const q=Math.max(0,Math.min(1,(x-a)/(b-a)));return q*q*(3-2*q);};
const unit=(p:Vec):Vec=>{const m=Math.hypot(...p)||1;return [p[0]/m,p[1]/m,p[2]/m];};
const hash=(i:number,n:number)=>{let x=Math.imul(i+17,0x85ebca6b)^Math.imul(n+1,0x9e3779b1);x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);return ((x^(x>>>16))>>>0)/4294967296;};
const mix=(a:Vec,b:Vec,t:number):Vec=>a.map((v,k)=>v+(b[k]-v)*t) as Vec;
const bez=(p:Vec,a:Vec,b:Vec,q:Vec,t:number):Vec=>p.map((x,k)=>x*(1-t)**3+3*a[k]*t*(1-t)**2+3*b[k]*t*t*(1-t)+q[k]*t**3) as Vec;
// Continuous cubic guide with matched tangents at each curl knot.
const curlSpline=(path:Vec[],t:number):Vec=>{
 const u=t*(path.length-1),i=Math.min(path.length-2,Math.floor(u)),f=u-i;
 const P=path[i],Q=path[i+1],A=path[Math.max(0,i-1)],B=path[Math.min(path.length-1,i+2)];
 return P.map((x,k)=>x+.5*f*(Q[k]-A[k]+f*(2*A[k]-5*x+4*Q[k]-B[k]+f*(3*x-A[k]-3*Q[k]+B[k])))) as Vec;
};
export type HairRegion='gathered'|'fringe'|'tendril'|'bun'|'baby'|'undercoat'|'nape';
export const BUNS=[{center:[-4.26,-3.03,-.14] as Vec,radius:[1.43,1.58,1.36] as Vec},
 {center:[4.25,-2.91,-.25] as Vec,radius:[1.40,1.51,1.32] as Vec}];
type Clear=ReturnType<typeof scalpClearance>;
function generate(f:Follicle,id:number,region:HairRegion,clear:Clear){
 const p=f.root, n=f.normal, partX=scalpPart(p[1],p[2]), side=p[0]<partX?-1:1, a=Math.abs(p[0]-partX), r=hash(id,8), q=hash(id,12), h=hash(id,17);
 const bun=BUNS[side<0?0:1], c=bun.center;
 const tie:Vec=[side*3.49,-2.88,-.40];
 const fly=hash(id,19)>.953, longFly=fly&&hash(id,43)>.76;
 const points:Vec[]=[];
 const outerCurl=r>.56,wispy=hash(id,41)>.85;
 // Real hanging curls use a small set of smooth guide knots. Compact
 // locks follow the same broad curve while sparse fibers peel away.
 // Each side has an independent silhouette and extends below the chin.
 let curlPath:Vec[]|undefined;
 if(region==='tendril'){
   const wide=side<0?.20:-.05,tip=side<0?6.24:5.92;
   const main:Vec[]=outerCurl?[
     p,[side*(3.92+wide),-1.69,2.67],[side*(4.98+wide),-.28,2.92],
     [side*(5.08+wide),1.05,2.96],[side*(4.22+wide*.4),2.58,2.99],
     [side*3.62,3.86,2.76],[side*(3.89+wide),5.13,2.64],[side*(4.73+wide),tip,2.53]
   ]:[
     p,[side*3.53,-1.53,3.05],[side*3.29,-.03,3.45],[side*3.13,1.44,3.54],
     [side*3.29,2.64,3.36],[side*3.62,3.60,3.13],[side*3.38,4.65,2.96]
   ];
   curlPath=main.map((point,j)=>{
     if(j===0)return p;
     const g=j/(main.length-1),noise=.5+(wispy?.65:.21);
     const sway=(h-.5)*(wispy?.78:.12)*Math.sin(Math.PI*g)+.043*Math.sin(j*1.7+q*TAU)+(wispy?.19*Math.sin(g*TAU+q*TAU)*Math.sin(Math.PI*g):0);
     return [point[0]+side*sway,point[1]+(q-.5)*noise*g*(wispy?.84:.42),point[2]+(r-.5)*(wispy?.43:.13)*g] as Vec;
   });
 }
 // Curved free locks need a finely evaluated guide, but their GPU
 // ribbons keep the same 17 control points as the rest of the groom.
 const sampleCount=region==='tendril'?65:CROP_SAMPLES;
 const clearLoose=(pos:Vec,t:number,margin:number)=>{
   const corrected=[...pos] as Vec;
   clear(corrected,t,margin);
   const influence=1-smooth(.22,.47,t);
   for(let k=0;k<3;k++)pos[k]+=(corrected[k]-pos[k])*influence;
 };
 for(let j=0;j<sampleCount;j++){
  const t=j/(sampleCount-1);
  let pos:Vec;
  if(region==='bun'){
    // Individual strands emerge at the gathered tie and follow a curved
    // varying latitude over the coiled ellipsoid, not a solid bun mesh.
    const az=TAU*r, lat=(q-.5)*Math.PI*.90;
    const angle=az+side*(t-.26)*(3.05+1.12*h);
    const phi=lat+.26*Math.sin(t*4.7+az)+.10*Math.sin(t*9.8+h*7);
    // Several coherent folded bundles create the irregular volume
    // of a loosely tied bun, rather than a smooth spherical cap.
    const clump=.078*Math.sin(2*angle+2.3*phi+.6*side)+.042*Math.cos(4*angle-3*phi+.8*side);
    const depth=.93+.075*hash(id,15)+.071*Math.sin(3*angle+2*phi)*Math.cos(phi)+.039*Math.cos(5*phi-2*angle)+clump+(fly?.045:0);
    const waist=1-.065*Math.exp(-Math.pow(Math.sin(phi)/.29,2));
    const outer:Vec=[c[0]+bun.radius[0]*depth*waist*Math.cos(phi)*Math.cos(angle),
      c[1]+bun.radius[1]*depth*Math.sin(phi),
      c[2]+bun.radius[2]*depth*waist*Math.cos(phi)*Math.sin(angle)];
    if(t<.26){
      const startAngle=az;
      const startPhi=lat+.26*Math.sin(.26*4.7+az)+.10*Math.sin(.26*9.8+h*7);
      const entryDepth=.93+.075*hash(id,15)+.071*Math.sin(3*startAngle+2*startPhi)*Math.cos(startPhi)+.039*Math.cos(5*startPhi-2*startAngle)+.078*Math.sin(2*startAngle+2.3*startPhi+.6*side)+.042*Math.cos(4*startAngle-3*startPhi+.8*side)+(fly?.045:0);
      const entryWaist=1-.065*Math.exp(-Math.pow(Math.sin(startPhi)/.29,2));
      const start:Vec=[c[0]+bun.radius[0]*entryDepth*entryWaist*Math.cos(startPhi)*Math.cos(startAngle),
       c[1]+bun.radius[1]*entryDepth*Math.sin(startPhi),c[2]+bun.radius[2]*entryDepth*entryWaist*Math.cos(startPhi)*Math.sin(startAngle)];
      pos=bez(p,mix(p,tie,.64),tie,start,t/.26);
    } else {
      pos=outer;
      // Small broken-out curls peel from the gathered bun, producing
      // real tapered silhouette fibers rather than a smooth solid mass.
      if(fly){
        const loose=smooth(.53,.92,t)*(.12+.15*h+(longFly?.18:0));
        const radial=unit(pos.map((v,k)=>v-c[k]) as Vec);
        const curl=Math.sin(TAU*(t-.55)+az)*loose*.46;
        pos=pos.map((v,k)=>v+radial[k]*loose) as Vec;
        pos[0]+=side*curl;pos[1]-=.10*loose*Math.sin(phi+az);
        pos[2]+=.42*curl;
      }
    }
  } else if(region==='fringe'){
    // A soft center part, asymmetric curtain bangs and tapered tips.
    // Each strand originates in the true scalp and moves toward the same
    // local fringe target, but lengths and widths vary continuously.
    const lane=Math.max(.025,Math.min(1,a/3.1));
    // Roots stay independent, but neighboring fibers share a primary
    // sweep group. Secondary and tertiary strands peel off gradually.
    const family=Math.floor((f.angle+Math.PI)*7.1);
    const guideR=.67*hash(family,72)+.33*r;
    const guideQ=.61*hash(family,73)+.39*q;
    const lock=.74*Math.sin(f.angle*11.9+p[1]*1.43+side*.40)+.26*Math.sin(f.angle*29.3+p[1]*2.12);
    const wispy=hash(id,22)>.875;
    const feather=hash(id,23);
    const shortFly=fly&&lane<.42;
    const crossing=lane<.38&&hash(id,24)>(side>0?.967:.979);
    const endpoint:Vec=[side*((wispy?1.27:1.94)+1.61*lane+.60*(guideR-.5)+.20*lock), -1.88+1.81*lane**1.36+.90*(guideQ-.5)+(wispy?.32:0)+.32*(feather-.5)+.16*lock-(shortFly?.50:0)+(fly?.20:0)+(side<0?.24:-.24),
      3.96-.68*lane+(.24+.14*h)*(1-lane)];
    const A:Vec=[p[0]+side*(.12+.43*h+.16*lock),p[1]-.67-.29*h-.18*lock,p[2]+.70+.48*guideR+.22*lock];
    const B:Vec=[endpoint[0]*(wispy?.65:1.02)+side*(.23+.22*feather+.22*lock),endpoint[1]-1.13-.60*guideR,endpoint[2]+.24+.31*guideQ+.17*lock];
    if(crossing){
      // A light group peels away from the center part and sweeps diagonally
      // across the brow rather than forming two perfectly straight curtains.
      const end:Vec=[side>0?-.12-.42*r:-1.05-.39*r,side>0?-.53+.51*h:-.78+.49*h,3.76+.21*q];
      const a1:Vec=[p[0]+side*(.34+.37*q),p[1]-.45,p[2]+.95];
      const a2:Vec=[side>0?.58+.22*h:-1.26-.34*h,end[1]-.64,end[2]+.55];
      pos=bez(p,a1,a2,end,t);
    }else {
      pos=bez(p,A,B,endpoint,t);
      // Neighboring strands share soft sweep groups, not a uniformly
      // straight fan. Keep the part itself fixed at the planted roots.
      const bend=Math.sin(Math.PI*t)*(.16+.18*lane)*Math.sin(4.0*t+lock)
        +Math.sin(Math.PI*t)**2*(.021+.023*h)*Math.sin(t*11.7+q*TAU);
      pos[0]+=side*bend;pos[2]+=.085*Math.sin(Math.PI*t)*Math.sin(lock+3.9*t);
    }
    clear(pos,t,.035);
  } else if(region==='tendril'){
    pos=curlSpline(curlPath!,t);
    if(t<.47)clearLoose(pos,t,.04);
  } else if(region==='nape'){
    // At the lower back and behind the ear, follicles emerge tangentially
    // and sweep UP into the tied mass, not outward as isolated stubble.
    // Longer neighbors overlap the fine hairline roots in layers.
    const edge=smooth(.02,.84,f.margin);
    const length=(.15+.74*edge)*(.69+.62*r);
    const target:Vec=[side*(2.25+.65*q)-p[0],-3.08-p[1],-.88-p[2]];
    const dot=target.reduce((sum,x,k)=>sum+x*n[k],0);
    const d=unit(target.map((x,k)=>x-dot*n[k]) as Vec);
    const sideT=unit([n[1]*d[2]-n[2]*d[1],n[2]*d[0]-n[0]*d[2],n[0]*d[1]-n[1]*d[0]]);
    // Fine root hairs stay close to the real skin; the same surface
    // clearance used by the long groom carries them over the sewn nape.
    const rise=.008+(.022+.032*edge)*Math.sin(Math.PI*t);
    const sway=.025*(h-.5)*Math.sin(Math.PI*t)*t;
    pos=p.map((x,k)=>x+d[k]*length*t+n[k]*rise+sideT[k]*sway) as Vec;
    clear(pos,t,.012+.015*edge);
  } else if(region==='undercoat'){
    // Root-level coverage underneath the gathered hair. A short fine
    // comb flow follows the part and the temple instead of exposing an
    // angular strip of scalp between tied bundles.
    const part=a<.53;
    const crossPart=part && hash(id,64)>(p[1]<-4.45?.64:.87);
    const target:Vec=[(crossPart?-side*.42:tie[0])-p[0],tie[1]-p[1],tie[2]-p[2]];
    const normalDot=target.reduce((sum,x,k)=>sum+x*n[k],0);
    const d=unit(target.map((x,k)=>x-normalDot*n[k]) as Vec);
    // Root-level hairs follow a curved tangent to the scalp instead of
    // radiating as straight bristles. At the ear and temporal perimeter
    // the small terminal hairs have graduated, shorter lengths.
    const edge=smooth(.03,.58,f.margin);
    const length=(part?(crossPart?.66+.45*r:.32+.40*r):.76+.49*r)*(.49+.51*edge);
    const across=unit([n[1]*d[2]-n[2]*d[1],n[2]*d[0]-n[0]*d[2],n[0]*d[1]-n[1]*d[0]]);
    const wave=(.028+.044*h)*Math.sin(t*Math.PI)*Math.sin(5.2*t+q*TAU);
    const rise=(.055+.045*h)*Math.sin(t*Math.PI)-(.10+.043*r)*length*length*t*t;
    pos=p.map((x,k)=>x+d[k]*length*t+n[k]*rise+across[k]*wave) as Vec;
    clear(pos,t,.017);
  } else if(region==='baby'){
    const length=.095+.36*r;
    const steer=hash(id,21)>.38?1:-.62;
    const bend=Math.sin(Math.PI*t)*(.032+.064*h)*(q>.5?1:-1);
    pos=[p[0]+side*length*t*(.12+.45*q)+bend,p[1]+length*t*steer,p[2]+n[2]*length*.19*t+.036*Math.sin(Math.PI*t)];
    clear(pos,t,.012);
  } else {
    // Hair sweeps tightly over the skull, then converges into a tie.
    // Use the actual scalp clearance to keep every rooted shaft outside
    // the skin rather than laying an opaque helmet over the original head.
    const lift=.34+.22*r+.10*hash(Math.floor(f.angle*8+30),82)+.145*Math.sin(f.angle*12.9+p[1]*1.4)+(longFly?.47:fly?.19:0);
    const A:Vec=[p[0]+n[0]*lift+side*.38,p[1]+n[1]*lift-.18,p[2]+n[2]*lift];
    const B:Vec=[tie[0]+side*(.16+.31*h),tie[1]-.42+.30*q,tie[2]+(p[2]-tie[2])*.38];
    const end:Vec=[tie[0]+side*.35*(q-.5),tie[1]+.26*(r-.5),tie[2]+.31*(h-.5)];
    pos=bez(p,A,B,end,t);
    // Extra crown lift keeps the parted top smooth as it curves to the tie.
    const arch=Math.sin(Math.PI*t)*(.24+.23*r);
    // Fine independent differences in sweep and layered crown height.
    const deviation=Math.sin(Math.PI*t)**2*(.025+.042*h)*Math.sin(9.1*t+q*TAU);
    pos[0]+=side*deviation;pos[2]+=.55*deviation;
    pos[1]-=arch*smooth(-1,-4.7,p[1]);
    if(fly){
      const sw=Math.sin(Math.PI*t)*(.07+.10*q)*(longFly?1.8:1);
      pos[0]+=sw*Math.sin(TAU*t+h*TAU);
      pos[1]-=sw*(.62+.38*hash(id,42));
      pos[2]+=sw*Math.cos(TAU*t+h*TAU);
    }
    clear(pos,t,.11+.10*Math.sin(Math.PI*t));
  }
  if(j===0)pos=[...p];
  points.push(pos);
 }
 // Smooth local guide curvature after scalp clearance. Preserve the
 // planted root and tip; this eliminates the angular elbows that become
 // visible in extreme close-ups without making the groom a solid shell.
 const original=points.map(p=>[...p] as Vec);
 for(let j=1;j<points.length-1;j++){
   const t=j/(points.length-1);
   const strength=region==='tendril'?.32:region==='fringe'?.28:region==='undercoat'?.29:.23;
   points[j]=mix(original[j],mix(original[j-1],original[j+1],.5),strength);
   if(region==='tendril'&&t<.47)clearLoose(points[j],t,.018);
   else if(region==='gathered'||region==='undercoat'||region==='fringe'||region==='baby'||region==='nape')
     clear(points[j],t,region==='gathered'?.085:region==='fringe'?.025:.010);
 }
 if(region==='tendril'){
   // Distribute ribbon nodes by physical length plus curvature. Allocate
   // more segments to visible bends, rather than sampling a tight curl
   // with a long straight chord that looks like a broken hair card.
   const distance=[0];
   for(let j=1;j<points.length;j++){
     const a=points[j-1],b=points[j],c=points[Math.min(j+1,points.length-1)];
     const u=unit(b.map((v,k)=>v-a[k]) as Vec),w=unit(c.map((v,k)=>v-b[k]) as Vec);
     const turn=j===points.length-1?0:Math.acos(Math.max(-1,Math.min(1,u.reduce((sum,v,k)=>sum+v*w[k],0))));
     distance.push(distance[j-1]+Math.hypot(...b.map((v,k)=>v-a[k]))+.42*turn);
   }
   const result:Vec[]=[points[0]],total=distance.at(-1)!;
   for(let i=1,j=0;i<CROP_SAMPLES-1;i++){
     const d=total*i/(CROP_SAMPLES-1);
     while(distance[j+1]<d)j++;
     result.push(mix(points[j],points[j+1],(d-distance[j])/Math.max(1e-9,distance[j+1]-distance[j])));
   }
   result.push(points.at(-1)!);
   return result;
 }
 return points;
}
export function createReferenceGroom(surface:ScalpSurface|undefined,total=CROP_FIBERS){
 const plant=plantScalpFollicles(surface),clear=scalpClearance(surface);
 const data=new Float32Array(total*CROP_SAMPLES*2*CROP_STRIDE),indices=new Uint32Array(total*(CROP_SAMPLES-1)*6);
 const counts:Record<HairRegion,number>={gathered:0,fringe:0,tendril:0,bun:0,baby:0,undercoat:0,nape:0};
 const loose:number[]=[];
 let offset=0,k=0;
 for(let i=0;i<total;i++){
   const sample=hash(i,3), side=i%2?1:-1;
   let f:Follicle,region:HairRegion;
   // Around 1/3 of the actual hair mass forms the two coiled buns.
   // Buns plant at the live temporal scalp near the physical tie.
   if(sample<.25){
     f=plant(hash(i,1),hash(i,2),hash(i,4),hash(i,6)-.5,side*(1.57+.20*(hash(i,9)-.5)));
     region='bun';
   } else if(sample<.45){
     // Densely layer frontal strands from the anterior crown. Random
     // surface-area samples alone leave a stringy open fringe.
     const lane=hash(i,16), angle=side*(.05+1.10*lane);
     const rootY=-4.30+1.35*lane,rootZ=2.63-.85*lane;
     const candidates=Array.from({length:5},(_,j)=>plant(hash(i,25+j),hash(i,30+j),hash(i,35+j),0,angle));
     f=candidates.sort((a,b)=>Math.abs(a.root[1]-rootY)+.48*Math.abs(a.root[2]-rootZ)-Math.abs(b.root[1]-rootY)-.48*Math.abs(b.root[2]-rootZ))[0];
     region='fringe';
   } else if(sample<.487){
     // The vertex of the crown is a small, steeply sloping patch.
     // Choose true scalp samples along the meandering part rather than
     // leaving bare triangular gaps where the gathered bundles diverge.
     const angle=side*(hash(i,41)<.5?.12:Math.PI-.12);
     const candidates=Array.from({length:8},(_,j)=>plant(hash(i,70+j),hash(i,80+j),hash(i,90+j),0,angle));
     f=candidates.reduce((a,b)=>Math.abs(b.root[1]+5.02)+.82*Math.abs(b.root[0]-scalpPart(b.root[1],b.root[2]))<Math.abs(a.root[1]+5.02)+.82*Math.abs(a.root[0]-scalpPart(a.root[1],a.root[2]))?b:a);
     region='undercoat';
   } else if(sample<.52){
     // Fine short strands along the rear seam make the scalp part narrow,
     // rather than two angular bald panels joining at the middle.
     const angle=side*(Math.PI-.008-.075*hash(i,16));
     f=plant(hash(i,1),hash(i,2),hash(i,4),0,angle);
     region='undercoat';
   } else if(sample<.56){
     // Short living fibers follow the anterior part instead of revealing a wide strip.
     const angle=side*(.012+.115*hash(i,16));
     f=plant(hash(i,1),hash(i,2),hash(i,4),0,angle);
     region='undercoat';
   } else if(sample<.59){
     // Cover the anterior temporal root bed with short, closely planted fibers.
     const angle=side*(.70+.53*hash(i,16));
     const candidates=Array.from({length:3},(_,j)=>plant(hash(i,25+j),hash(i,30+j),hash(i,35+j),0,angle));
     f=candidates.reduce((a,b)=>Math.abs(b.root[1]+2.15)<Math.abs(a.root[1]+2.15)?b:a);
     region='undercoat';
   } else if(sample<.635){
     // Fill underneath the ear-side sweep without adding a solid mesh.
     const angle=side*(.90+1.03*hash(i,16));
     f=plant(hash(i,1),hash(i,2),hash(i,4),0,angle);
     region='undercoat';
   } else if(sample<.674){
     const angle=side*(.94+.45*hash(i,16));
     const candidates=Array.from({length:4},(_,j)=>plant(hash(i,25+j),hash(i,30+j),hash(i,35+j),0,angle));
     f=candidates.reduce((a,b)=>Math.abs(b.root[1]+2.3)<Math.abs(a.root[1]+2.3)?b:a);
     region='tendril';
   } else if(sample<.716){
     // Fill actual roots in the thin band below the gathered rear
     // bundles. The target margin varies continuously along the hairline.
     const angle=side*(1.87+(Math.PI-1.87)*hash(i,16));
     const margin=.12+.76*hash(i,20);
     const candidates=Array.from({length:9},(_,j)=>plant(hash(i,45+j),hash(i,55+j),hash(i,65+j),0,angle));
     f=candidates.reduce((a,b)=>Math.abs(b.margin-margin)+.34*Math.max(0,.18-b.root[1])<Math.abs(a.margin-margin)+.34*Math.max(0,.18-a.root[1])?b:a);
     region='nape';
   } else {
     f=plant(hash(i,1),hash(i,2),hash(i,4),hash(i,6)-.5);
     const [x,y,z]=f.root,a=Math.abs(x), sel=hash(i,13);
     const front=z>1.14&&y<-1.75&&a<3.13;
     const temple=a>2.43&&z>.65&&y>-3.7&&y<.65;
     if(f.margin<.50&&sel<.49 || f.margin<.67&&sel<.23) region='baby';
     else if(temple&&sel<.27&&y<-1.40&&y>-3.28&&z>1.16)region='tendril';
     else if(front&&sel<.75)region='fringe';
     else region='gathered';
   }
   // Transitional hairs around the living frontal/temporal edge are
   // finer and shorter. Do not end every full-diameter shaft at one line.
   if(f.margin<.22&&(region==='undercoat'||region==='gathered')&&hash(i,62)<.41*(1-smooth(.04,.24,f.margin)))region='baby';
   // The back-edge follicles are a graduated upward comb field.
   if(Math.abs(f.angle)>1.73&&f.root[1]>.12&&f.margin<.94&&region!=='bun'&&region!=='tendril'&&region!=='fringe')region='nape';
   counts[region]++;
   if(region==='fringe'||region==='tendril')loose.push(i);
   const pts=generate(f,i,region,clear);
   const wide=(total>=FULL_FIBERS?.0015+.0013*hash(i,5):.0032+.0028*hash(i,5));
   const edge=smooth(.02,.65,f.margin);
   const width=wide*(region==='nape'?.23+.71*smooth(.02,.88,f.margin):region==='baby'?.35+.12*edge:region==='undercoat'?.64+.25*edge:region==='tendril'?(hash(i,41)>.85?.40:.85):region==='bun'?1.12:region==='gathered'?1.06:.85);
   // Dark roots, midtone fibers, and a small number of naturally
   // lighter warm strands; vary the melanin across neighboring strands.
   const natural=hash(i,7),sunlit=hash(i,61)>.962;
   const pigment=(.35+.73*natural**1.25+(sunlit?.11:0))*(region==='nape'?.74+.25*edge:region==='undercoat'?.78:1),tone=hash(i,10);
   for(let j=0;j<CROP_SAMPLES;j++){
     const t=j/(CROP_SAMPLES-1), A=pts[Math.max(0,j-1)],B=pts[Math.min(CROP_SAMPLES-1,j+1)];
     const dir=unit(B.map((x,k)=>x-A[k]) as Vec);
     const tipStart=region==='nape'?.42+.28*edge:region==='baby'?.34:region==='undercoat'?.47:region==='bun'?.75:region==='fringe'?.58:.66;
     const emergence=(.23+.61*edge)+(.77-.61*edge)*smooth(0,.18,t);
     const tipRatio=.016+.014*edge;
     const radius=width*emergence*(1-(1-tipRatio)*smooth(tipStart,1,t));
     for(const sign of [-1,1]) {
       // The actual root fixes guide selection and material; use a local
       // hull normal in the bun instead of the distant temple orientation.
       let normal=f.normal;
       if(region==='bun'&&t>.26){const c=BUNS[f.root[0]<0?0:1].center;normal=unit(pts[j].map((x,k)=>x-c[k]) as Vec);}
       // Encoded mobility class: gathered hair, tied buns and the root
       // bed move far less than free fringe or curls. The worker decodes
       // the same class when predicting live contacts.
       const mobility=region==='bun'?2:region==='undercoat'||region==='baby'||region==='nape'?3:region==='gathered'?1:0;
       data.set([...pts[j],...dir,sign,radius,t,Math.min(GUIDE_COUNT-.0001,(f.angle+Math.PI)*GUIDE_COUNT/TAU)+mobility*GUIDE_COUNT,pigment,tone,...normal],offset);offset+=CROP_STRIDE;
     }
     if(j<CROP_SAMPLES-1){const v=(i*CROP_SAMPLES+j)*2;indices.set([v,v+1,v+2,v+1,v+3,v+2],k);k+=6;}
   }
 }
 return {data,indices,counts,loose,stride:CROP_STRIDE};
}
