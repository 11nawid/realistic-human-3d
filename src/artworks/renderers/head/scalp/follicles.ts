import { headSurface, headStrides as S } from '../geometry.ts';
import { earPlacement } from '../ears.ts';
import type { Vec } from './groom.ts';

const TAU=2*Math.PI, BINS=64, Z0=-.91;
const clamp=(t:number)=>Math.max(0,Math.min(1,t));
const ramp=(a:number,b:number,t:number)=>{const q=clamp((t-a)/(b-a));return q*q*(3-2*q);};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const unit=(p:Vec):Vec=>{const d=Math.hypot(...p)||1;return [p[0]/d,p[1]/d,p[2]/d];};
const angleAt=(x:number,z:number)=>Math.atan2(x,z-Z0);
const bucket=(a:number)=>Math.min(BINS-1,Math.max(0,Math.floor((a+Math.PI)*BINS/TAU)));
const ears=[earPlacement(0),earPlacement(1)];

// Measured female frontal midpoint (~5.5 cm above mid-brow), lateral
// mounds and frontotemporal recess: PMID 19397668. Temporal point,
// infratemporal area and fine sideburn: PMCID PMC4727698, PMID 29543618.
// These are reference landmarks, not a universal hairline.
const landmarks = [[0,-3.58],[.18,-3.72],[.45,-3.56],[.64,-3.68],[.81,-3.78],[.98,-3.24],
  [1.14,-1.82],[1.27,-1.19],[1.38,-.67],[1.49,-.43],[1.67,-.49],
  [1.87,.03],[2.07,1.25],[2.34,2.33],[2.58,2.70],[2.86,2.91],[Math.PI,2.84]];
function slope(i:number){
 if(i===0||i===landmarks.length-1)return 0;
 const [a,x]=landmarks[i-1],[b,y]=landmarks[i],[c,z]=landmarks[i+1];
 const l=(y-x)/(b-a),r=(z-y)/(c-b);
 return l*r<=0?0:2*l*r/(l+r);
}
const slopes=landmarks.map((_,i)=>slope(i));
export function scalpBoundary(a:number){
 const x=Math.min(Math.PI,Math.abs(a));
 const j=Math.max(1,landmarks.findIndex(([u])=>u>=x));
 const [lo,A]=landmarks[j-1], [hi,B]=landmarks[j];
 const h=hi-lo,t=clamp((x-lo)/h),t2=t*t,t3=t2*t;
 const asym=.085*Math.sin(a*3.15)*Math.sin(a*.61+.71);
 return (2*t3-3*t2+1)*A+(t3-2*t2+t)*h*slopes[j-1]+(-2*t3+3*t2)*B+(t3-t2)*h*slopes[j]+asym;
}
const lateralOutline = [[-3.16,2.68],[-2.65,2.40],[-2.17,1.56],[-1.88,.18],[-1.62,-.45],
  [-1.31,-.45],[-1.02,-.34],[-.82,.05],[-.62,.83],[-.47,1.00],[-.20,.62],[.06,.04],
  [.52,-1.11],[1.03,-1.93],[1.61,-2.62],[2.13,-3.06],[2.57,-3.41]];
function profile(z:number){
 const j=Math.max(1,lateralOutline.findIndex(([u])=>u>=Math.max(-3.16,Math.min(2.57,z))));
 const [lo,A]=lateralOutline[j-1],[hi,B]=lateralOutline[j];
 return mix(A,B,ramp(lo,hi,z));
}
export function scalpMargin(x:number,y:number,z:number){
 const a=angleAt(x,z), ear=ears[x<0?1:0], base=scalpBoundary(a);
 const around=Math.abs(a), side=ramp(2.32,3.02,Math.abs(x));
 // Fit the preauricular point and the shallow ear arch to this mesh's
 // actual tragus/helix placement, independently of the top-view curve.
 const localZ=z-(ear.z+1.285);
 const localY=ear.y-.907;
 const profileWeight=side*ramp(.74,1.12,around)*ramp(2.77,2.33,around);
 const boundary=mix(base,profile(localZ)+localY,profileWeight);
 const ed=Math.hypot((z-ear.z-.055)/(ear.width*1.095),(y-ear.y+.035)/(ear.height*1.04));
 const clearance=side*ramp(1.18,1.49,around);
 // Low-frequency recession is unchanged; small nonuniform peaks break up
 // the boundary at strand scale and avoid an identical mirrored edge.
 // The rear hairline is a soft rounded nape with imperfect peaks,
 // rather than a straight horizontal barber's edge.
 const nape=ramp(1.67,2.65,around);
 const crownBreak=nape*(.084*Math.sin(13.8*a+.8)+.066*Math.sin(6.3*a-.27));
 const line=boundary+crownBreak+.047*Math.sin(9.2*a)+.029*Math.sin(24*a+.45)
   +.016*Math.sin(47*a+1.9*Math.sin(13*a))+.009*Math.sin(91*a+.7);
 return Math.min(line-y,(ed-1.012)*1.30+(1-clearance)*3.1);
}
// A living center part traces a gently irregular line across the crown.
export function scalpPart(y:number,z:number){
 return .067*Math.sin(z*1.09+y*.73)+.039*Math.sin(z*2.33-y*.83+.8)+.016*Math.sin(z*5.1+y*2.4);
}
export type ScalpSurface = { vertices:Float32Array; indices:ArrayLike<number>; skinIndices?:number; earVertexStart?:number; skinCount?:number };
// Follow the actual visible stitched skin triangles. The relocated
// neck ring must contribute to the scalp just like the skull; never
// plant roots on discarded head-base triangles or the free pinna.
export function scalpSkinVertex(surface:ScalpSurface,i:number){
 const ear=surface.earVertexStart!==undefined&&surface.skinCount!==undefined&&i>=surface.earVertexStart&&i<surface.skinCount;
 return !ear && surface.vertices[i*S+7]>=0;
}
export function scalpRootField(surface:ScalpSurface){
 const v=surface.vertices,roots=new Float32Array(2*v.length/S),seen=new Uint8Array(v.length/S);
 const end=surface.skinIndices??surface.indices.length;
 for(let j=0;j<end;j++){
   const i=surface.indices[j];if(seen[i])continue;seen[i]=1;
   if(!scalpSkinVertex(surface,i))continue;
   const k=i*S,x=v[k],y=v[k+1],z=v[k+2],margin=scalpMargin(x,y,z);
   if(margin<=0)continue;
   const rear=ramp(1.79,2.65,Math.abs(angleAt(x,z))),nape=rear*ramp(-.85,1.25,y);
   const part=Math.abs(x-scalpPart(y,z));
   const partShade=mix(.39+.61*ramp(.013,.126,part),.88+.12*ramp(0,.23,part),nape);
   // Same optical root bed on the welded collar and the head. A graded
   // transition is darkest within the hair mass, not on exposed neck.
   roots[i*2]=mix(ramp(.095,.58,margin),ramp(.012,.63,margin),nape)*partShade;
 }
 for(let i=surface.earVertexStart??0;i<(surface.skinCount??0);i++)roots[i*2+1]=1;
 return roots;
}
type Patch={ indices:[number,number,number]; bary:[Vec,Vec,Vec]; end:number };
export type Follicle={root:Vec;normal:Vec; direction:Vec; angle:number; triangle:[number,number,number]; yLimit:number; margin:number };

export function plantScalpFollicles(surface:ScalpSurface = headSurface()){
 const v=surface.vertices, groups=Array.from({length:BINS},()=>({ weight:0, tris:[] as Patch[] }));
 const end=surface.skinIndices??surface.indices.length;
 const basis:Vec[]=[[1,0,0],[0,1,0],[0,0,1]];
 for(let i=0;i<end;i+=3){
  const va=surface.indices[i],vb=surface.indices[i+1],vc=surface.indices[i+2];
  const a=va*S,b=vb*S,c=vc*S;
  if(!scalpSkinVertex(surface,va)||!scalpSkinVertex(surface,vb)||!scalpSkinVertex(surface,vc))continue;
  const margin=[a,b,c].map(j=>scalpMargin(v[j],v[j+1],v[j+2])-.018);
  if(margin.every(x=>x<0))continue;
  // Clip border triangles in their barycentric coordinates rather than
  // deleting a full triangle; hairline remains continuous through seams.
  const poly:Vec[]=[];
  for(let k=0;k<3;k++){
   const j=(k+1)%3,left=margin[k],right=margin[j];
   if(left>=0)poly.push(basis[k]);
   if((left>=0)!==(right>=0)){
    const f=left/(left-right);const q:Vec=[0,0,0];q[k]=1-f;q[j]=f;poly.push(q);
   }
  }
  const ux=v[b]-v[a],uy=v[b+1]-v[a+1],uz=v[b+2]-v[a+2], wx=v[c]-v[a],wy=v[c+1]-v[a+1],wz=v[c+2]-v[a+2];
  const area=.5*Math.hypot(uy*wz-uz*wy,uz*wx-ux*wz,ux*wy-uy*wx);
  for(let j=1;j+1<poly.length;j++){
   const A=poly[0],B=poly[j],C=poly[j+1];
   const f=Math.abs((B[1]-A[1])*(C[2]-A[2])-(B[2]-A[2])*(C[1]-A[1]));
   if(f*area<1e-10)continue;
   const k=(A[0]+B[0]+C[0])/3,l=(A[1]+B[1]+C[1])/3,m=1-k-l;
   const x=v[a]*k+v[b]*l+v[c]*m,y=v[a+1]*k+v[b+1]*l+v[c+1]*m,z=v[a+2]*k+v[b+2]*l+v[c+2]*m;
   const angle=angleAt(x,z), temple=ramp(.62,1.32,Math.abs(angle))*(1-ramp(1.54,2.20,Math.abs(angle)))*ramp(-4.85,-1.72,y);
   const border=ramp(.018,.48,scalpMargin(x,y,z));
   const g=groups[bucket(angle)];
   g.weight+=f*area*(1-.27*temple)*(.22+.78*border);
   g.tris.push({indices:[a,b,c],bary:[A,B,C],end:g.weight});
  }
 }
 let weight=0;
 const distribution=groups.map(g=>(weight+=g.weight));
 function pick(p:number, sums:number[]){
  let lo=0,hi=sums.length-1;
  while(lo<hi){const j=(lo+hi)>>1;if(sums[j]<p)lo=j+1;else hi=j;}
  return lo;
 }
 return (p:number,u:number,w:number,swirl:number,nearAngle?:number):Follicle=>{
   const index=nearAngle===undefined?pick(p*weight,distribution):bucket(nearAngle);
   const g=groups[index], x=nearAngle===undefined?p*weight-(distribution[index-1]??0):p*g.weight;
   let lo=0,hi=g.tris.length-1;
   while(lo<hi){const j=(lo+hi)>>1;if(g.tris[j].end<x)lo=j+1;else hi=j;}
   const {indices:[a,b,c],bary:[A,B,C]}=g.tris[lo];
   const q=Math.sqrt(u), k=q*(1-w), l=q*w;
   const aw=A[0]*(1-q)+B[0]*k+C[0]*l,bw=A[1]*(1-q)+B[1]*k+C[1]*l,cw=1-aw-bw;
   const v3=(d:number):Vec=>[0,1,2].map(i=>v[a+d+i]*aw+v[b+d+i]*bw+v[c+d+i]*cw) as Vec;
   const root=v3(0), normal=unit(v3(3)), alpha=angleAt(root[0],root[2]);
   const crown=1-ramp(-4.94,-3.63,root[1]);
   const back=ramp(1.57,2.82,Math.abs(alpha)), northern=ramp(.52,1.78,root[1])*back;
   // Soft off-center whorl, swept temples, and a shallower exit at nape.
   const a0=Math.atan2(root[0]-.18,root[2]+1.46), twirl=.24+swirl*.20;
   const flow:Vec=[.30*Math.sin(alpha)*(1-crown)*(1-.76*back)+crown*.75*Math.sin(a0+twirl)+.065*swirl,
     1-.32*crown-.19*back-.15*northern,-.29*(1-crown)*(1-back)+crown*.68*Math.cos(a0+twirl)+.065*swirl];
   const n=flow[0]*normal[0]+flow[1]*normal[1]+flow[2]*normal[2];
   const direction=unit([flow[0]-n*normal[0],flow[1]-n*normal[1],flow[2]-n*normal[2]]);
   return {root,normal,direction,angle:alpha,triangle:[a/S,b/S,c/S],yLimit:scalpBoundary(alpha),margin:scalpMargin(...root)};
 };
}
