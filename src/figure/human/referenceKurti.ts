import * as THREE from 'three';
import source from './bodyAsset.json';
import { GarmentEnvelope } from './garmentContact';
import type { BuildContext } from '../core/types';
const P=source.positions,N=source.normals,TAU=Math.PI*2;
const smooth=(a:number,b:number,x:number)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export function kurtiNeckline(x:number,z:number){
 const s=Math.abs(x),front=smooth(-.015,.045,z);
 return 1.403-.022*front+.058*smooth(.052,.108,s)-.035*front*Math.exp(-((x/.018)**2));
}
const WAIST=.975;
type GarmentVertex={p:THREE.Vector3;n:THREE.Vector3;weights:Map<number,number>;key:string;field:number};
// A topology-aware clothing cut. The new garment is a single actual fabric
// surface across both shoulders, chest, armholes and sleeves. No disconnected
// shoulder caps, overlapping armpit shells or triangular neck edges.
export function buildReferenceKurtiUpper(ctx:BuildContext,mat:THREE.MeshPhysicalMaterial){
 const tris=Object.values(source.parts).flat(),pos:number[]=[],nor:number[]=[],uv:number[]=[],col:number[]=[],si:number[]=[],sw:number[]=[],indices:number[]=[];
 const map=new Map<string,number>(),waist=new Set<number>();
 const cachedVertices=new Map<number,GarmentVertex>();
 // Cotton is held up by the shoulders and bridges concave body regions.
 // Fit the fabric against measured horizontal contours of the existing torso
 // instead of reproducing each anatomical depression as painted-on fabric.
 const torsoContact=new GarmentEnvelope(),sample=new THREE.Vector3();
 torsoContact.clear(0,-.005);
 for(const id of new Set(source.parts.torso)){
    sample.fromArray(P,id*3);
    if(sample.y>=.94&&sample.y<=1.25)torsoContact.add(sample);
 }
 const bridgePoint=new THREE.Vector3(),chestPoint=new THREE.Vector3();

 function vertex(i:number):GarmentVertex{const old=cachedVertices.get(i);if(old)return old;
   const k=i*3,p=new THREE.Vector3(P[k],P[k+1],P[k+2]),n=new THREE.Vector3(N[k],N[k+1],N[k+2]),weights=new Map<number,number>();
   for(let j=0;j<4;j++){const id=ctx.boneIdx[source.boneNames[source.skinIndex[i*4+j]]]??ctx.boneIdx.chest;weights.set(id,(weights.get(id)??0)+source.skinWeight[i*4+j]);}
   const v={p,n,weights,key:'v'+i,field:Math.min(p.y-WAIST,kurtiNeckline(p.x,p.z)-p.y)};cachedVertices.set(i,v);return v;
 }
 function intersect(a:GarmentVertex,b:GarmentVertex):GarmentVertex{
   const t=a.field/(a.field-b.field),weights=new Map<number,number>();
   for(const [id,w] of a.weights)weights.set(id,w*(1-t));for(const [id,w] of b.weights)weights.set(id,(weights.get(id)??0)+w*t);
   return {p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize(),weights,key:[a.key,b.key].sort().join(':'),field:0};
 }
 function push(v:GarmentVertex){
  const old=map.get(v.key);if(old!==undefined)return old;
  const id=pos.length/3;map.set(v.key,id);
  const p=v.p.clone(),n=v.n;
  // Cotton has tailored ease, not an embossed copy of muscles. Increase
  // clearance through the upper arms; retain firm round neckline/cuff seams.
  const torsoWeight=(v.weights.get(ctx.boneIdx.hips)??0)+(v.weights.get(ctx.boneIdx.spine)??0)+(v.weights.get(ctx.boneIdx.chest)??0);const armWeight=1-torsoWeight-(v.weights.get(ctx.boneIdx.neck)??0);const sleeve=smooth(.125,.185,Math.abs(p.x)),ease=.012+.002*sleeve;
  p.addScaledVector(n,ease);
  const torsoBlend=smooth(.48,.80,torsoWeight);
  if(p.y<1.255&&p.y>.965&&torsoBlend>0){
    bridgePoint.copy(p);if(torsoContact.project(bridgePoint,.016))p.lerp(bridgePoint,torsoBlend);
    // A hanging tunic relaxes from the ribcage toward the waist, rather
    // than tightly sculpting the abdomen. The chest cross-section is
    // derived from the actual model, not an invented ellipse.
    chestPoint.copy(p);chestPoint.y=1.19;
    if(torsoContact.project(chestPoint,.012)){
      chestPoint.y=p.y;p.lerp(chestPoint,torsoBlend*.68*(1-smooth(1.13,1.22,p.y)));
    }
  }
  if(Math.abs(v.p.y-WAIST)<.002)p.y=WAIST;
  if(Math.abs(v.p.y-WAIST)<.002&&torsoWeight>.60)waist.add(id);
  pos.push(p.x,p.y,p.z);nor.push(n.x,n.y,n.z);const uBody=Math.atan2(p.x,p.z+.015)/TAU+.5,uSleeve=Math.atan2(p.x-Math.sign(p.x)*.168,p.z+.01)/TAU+.5;const blend=smooth(.35,.78,armWeight)*smooth(.12,.19,Math.abs(p.x));uv.push(uBody+(uSleeve-uBody)*blend,(p.y-.69)/.70);col.push(.99,.99,.99);
  const waistLock=(1-smooth(WAIST,WAIST+.065,v.p.y))*smooth(.45,.75,torsoWeight);const ww=new Map(v.weights);for(const [id,weight] of ww)ww.set(id,weight*(1-waistLock));ww.set(ctx.boneIdx.hips,(ww.get(ctx.boneIdx.hips)??0)+waistLock);const w=[...ww].sort((a,b)=>b[1]-a[1]).slice(0,4);while(w.length<4)w.push([0,0]);
  const sum=w.reduce((a,b)=>a+b[1],0)||1;for(const [bone,weight] of w){si.push(bone);sw.push(weight/sum);}
  return id;
 }
 for(let i=0;i<tris.length;i+=3){
  const tri=[vertex(tris[i]),vertex(tris[i+1]),vertex(tris[i+2])],poly:GarmentVertex[]=[];
  for(let j=0;j<3;j++){const a=tri[j],b=tri[(j+1)%3];if(a.field>=0)poly.push(a);if((a.field>=0)!==(b.field>=0))poly.push(intersect(a,b));}
  const ids=[...new Set(poly.map(push))];for(let j=1;j<ids.length-1;j++)indices.push(ids[0],ids[j],ids[j+1]);
 }
 const border=new Map<string,{a:number;b:number;count:number}>();
 for(let i=0;i<indices.length;i+=3)for(const [a,b] of [[indices[i],indices[i+1]],[indices[i+1],indices[i+2]],[indices[i+2],indices[i]]]){
    const key=a<b?a+':'+b:b+':'+a,old=border.get(key);if(old)old.count++;else border.set(key,{a,b,count:1});
 }
 const near=new Map<number,number[]>();
 for(const {a,b,count} of border.values())if(count===1){if(!near.has(a))near.set(a,[]);if(!near.has(b))near.set(b,[]);near.get(a)!.push(b);near.get(b)!.push(a);}
 for(let pass=0;pass<4;pass++){
   const prev=pos.slice();
   for(const [i,n] of near){const k=i*3;if(n.length!==2||pos[k+1]<1.30)continue;
     for(let a=0;a<3;a++)pos[k+a]=prev[k+a]*.58+(prev[n[0]*3+a]+prev[n[1]*3+a])*.21;
     // Folded thread edge, not a floating geometric outline.
     col[k]=col[k+1]=col[k+2]=.92;
   }
 } const adjacency=new Map<number,Set<number>>();
 for(let k=0;k<indices.length;k+=3)for(const [a,b] of [[indices[k],indices[k+1]],[indices[k+1],indices[k+2]],[indices[k+2],indices[k]]]){
  if(!adjacency.has(a))adjacency.set(a,new Set());if(!adjacency.has(b))adjacency.set(b,new Set());adjacency.get(a)!.add(b);adjacency.get(b)!.add(a);
 }
 for(let pass=0;pass<4;pass++){const before=pos.slice();for(const [i,nb] of adjacency){const k=i*3,x=pos[k],y=pos[k+1],z=pos[k+2];if(near.has(i)||Math.abs(x)>.14||y<1.08||y>1.32||z<.035)continue;let avg=0;for(const n of nb)avg+=before[n*3+2];avg/=Math.max(1,nb.size);pos[k+2]=Math.max(before[k+2]-.001,before[k+2]*.58+avg*.42);}}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(si,4));g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(sw,4));g.setIndex(indices);g.computeVertexNormals();
 const mesh=ctx.attachSkinned('ReferenceKurti_ContinuousCottonUpper',g,mat,{kind:'kameez',outfitId:'magenta_kurti'});
 // Uniformly sample the exact clipped waist contour. NeDO's upper pin ring
 // attaches to the actual skinned seam; no gap or independent floating layer.
 const centerZ=(Math.min(...[...waist].map(i=>pos[i*3+2]))+Math.max(...[...waist].map(i=>pos[i*3+2])))*.5;
 const angle=(i:number)=>(Math.atan2(pos[i*3],pos[i*3+2]-centerZ)+TAU)%TAU;
 const ordered=[...waist].sort((a,b)=>angle(a)-angle(b));g.userData.waistBoundary=ordered;
 function sampleWaist(a:number){
   if(ordered.length<4)return new THREE.Vector3(.13*Math.sin(a),WAIST,.11*Math.cos(a));
   let j=ordered.findIndex(i=>angle(i)>a);if(j<0)j=0;
   const a0=ordered[(j+ordered.length-1)%ordered.length],b0=ordered[j];let lo=angle(a0),hi=angle(b0);
   if(hi<=lo)hi+=TAU;if(a<lo)a+=TAU;const t=Math.max(0,Math.min(1,(a-lo)/Math.max(1e-5,hi-lo)));
   return new THREE.Vector3(pos[a0*3],WAIST,pos[a0*3+2]).lerp(new THREE.Vector3(pos[b0*3],WAIST,pos[b0*3+2]),t);
 }
 return {mesh,sampleWaist};
}
