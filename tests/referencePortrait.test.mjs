import {test} from 'node:test';
import assert from 'node:assert/strict';
import {headSurface,headStrides as S} from '../src/artworks/renderers/head/geometry.ts';
import {bindExpression} from '../src/artworks/renderers/head/expression.ts';
import {referencePoint,fitReference,createReferenceField} from '../src/artworks/renderers/head/referenceFit.ts';
import {createReferenceGroom} from '../src/artworks/renderers/head/scalp/referenceGroom.ts';
import {CROP_SAMPLES,CROP_STRIDE} from '../src/artworks/renderers/head/scalp/crop.ts';
const field=n=>new Float32Array(576).fill(n);
const eye=()=>({cx:2.01,cy:0,half:.97,gazeX:0,gazeY:0,pupil:.34,brow:0,
 upper:t=>-.33*(1-t*t),lower:t=>.29*(1-t*t),lashes:[],sway:[]});
function pose(){return {eyes:[eye(),eye()],aperture:()=>2,lids:[0,0],wings:[0,0],
 cheek:{depth:0},mouth:{lift:field(0),drop:field(0),top:field(3.5),bottom:field(3.62),arches:[],open:0,jaw:0,turn:0,curl:0,reach:0}};}

test('Reference fit shortens the midface and chin, opens the eye area and has no centerline tear',()=>{
 const chin=referencePoint(0,5.58,2.54),nose=referencePoint(0,2.19,4.09);
 assert(chin[1]<5.0 && chin[1]>4.6);
 assert(nose[1]<1.86 && nose[1]>1.65);
 assert(referencePoint(1.61,0,3.03)[0]<1.61);
 assert(referencePoint(1.3,3.32,3.4)[0]<1.12);
 for(let y=-5;y<6;y+=.08){
   const l=referencePoint(-.00001,y,3.5),r=referencePoint(.00001,y,3.5);
   assert(Math.hypot(...r.map((x,k)=>x-l[k]))<.0001,'No split centerline at '+y);
 }
});
test('Reference fitted face retains indices and normals during a real blink and jaw movement',()=>{
 const p=pose(), rig=bindExpression(headSurface(),p);rig.apply(p);
 const ref=fitReference(rig.mesh), before=ref.mesh.vertices.slice();
 const {mesh}=ref;
 assert.equal(mesh.indices,rig.mesh.indices);
 assert.equal(mesh.vertices.length,rig.mesh.vertices.length);
 const q=pose();q.eyes[0].upper=t=>.11*(1-t*t);q.eyes[0].lower=t=>.12*(1-t*t);
 q.lids[0]=.95;q.mouth.open=.45;q.mouth.jaw=.45;
 rig.apply(q);ref.update();
 assert(mesh.vertices.every(Number.isFinite));
 assert(mesh.vertices.some((x,i)=>i%S<3&&Math.abs(x-before[i])>.025));
 for(let i=0;i<mesh.vertices.length;i+=S){
   assert(Math.abs(Math.hypot(...mesh.vertices.subarray(i+3,i+6))-1)<.003 || Math.hypot(...mesh.vertices.subarray(i+3,i+6))===0);
   assert.equal(mesh.vertices[i+10],rig.mesh.vertices[i+10]);
   assert.equal(mesh.vertices[i+11],rig.mesh.vertices[i+11]);
 }
});
test('Reference groom contains distinct scalp-rooted dense bangs, twin buns and loose curls',()=>{
 const total=4200, surface=headSurface(), {data,indices,counts,stride}=createReferenceGroom(surface,total);
 assert.equal(stride,CROP_STRIDE);
 assert.equal(indices.length,total*(CROP_SAMPLES-1)*6);
 assert(data.every(Number.isFinite));
 assert(counts.bun>total*.20 && counts.fringe>total*.18 && counts.gathered>total*.10 && counts.undercoat>total*.15);
 assert(counts.tendril>10 && counts.baby>10);
 let left=0,right=0,long=0;
 for(let i=0;i<total;i++){
   const start=i*CROP_SAMPLES*2*stride, end=start+(CROP_SAMPLES-1)*2*stride;
   assert(data[end+7]<data[start+7]*.1);
   for(let j=0;j<CROP_SAMPLES;j++){
     const k=start+j*2*stride;
     if(data[k]<-4.7&&data[k+1]<-1.1)left++;
     if(data[k]>4.7&&data[k+1]<-1.1)right++;
   }
   if(data[end+1]>3.1 && Math.abs(data[end])>3.15)long++;
 }
 assert(left>200&&right>200&&long>=8,JSON.stringify({left,right,long,counts}));
});

import {portraitScale,portraitW,PORTRAIT_FOCUS} from '../src/artworks/renderers/head/portraitLens.ts';
test('Portrait perspective maintains scale at focus, with subtle foreshortening and finite projection',()=>{
 assert.equal(portraitScale(PORTRAIT_FOCUS),1);
 assert(portraitScale(5)>portraitScale(3));
 assert(portraitScale(-5)<portraitScale(3));
 for(let z=-15;z<=15;z+=.1) assert(Math.abs(portraitScale(z)*portraitW(z)-1)<1e-9);
 assert(Number.isFinite(portraitScale(50)));
});

// Manual proportions from the front-facing portrait reference. Normalize by
// binocular spacing to make this independent of the viewport or fit scale.
test('Reference portrait retains matched vertical landmark ratios',()=>{
 const project=(p)=>{const q=referencePoint(...p),s=portraitScale(q[2]+.38);return [q[0]*s,(q[1]-.05)*s];};
 const l=project([-1.614,0,3.14]),r=project([1.614,0,3.14]);
 const eyeY=(l[1]+r[1])/2,spacing=r[0]-l[0];
 const landmarks=[[[0,1.79,4.65],.46],[[0,3.278,3.71],1.05],[[0,5.58,2.54],1.60]];
 for(const [p,target] of landmarks){
   const ratio=(project(p)[1]-eyeY)/spacing;
   assert(Math.abs(ratio-target)<.075,JSON.stringify({p,ratio,target}));
 }
});
test('The fitted facial field stays orientation-preserving across the eyes, mouth and nose',()=>{
 const h=.002;
 for(let z=.2;z<5;z+=.42)for(let y=-4.8;y<5.6;y+=.22)for(let x=-3.6;x<3.6;x+=.22){
   const B=referencePoint(x,y,z);
   const D=[referencePoint(x+h,y,z),referencePoint(x,y+h,z),referencePoint(x,y,z+h)].map(p=>p.map((v,i)=>(v-B[i])/h));
   const [[a,d,g],[b,e,k],[c,f,j]]=D;
   const determinant=a*(e*j-f*k)-b*(d*j-f*g)+c*(d*k-e*g);
   assert(determinant>.30,'No folded topology near '+[x,y,z]);
 }
});

test('Reference eye aperture and mouth widths stay proportional to binocular spacing',()=>{
 const project=(p)=>{const q=referencePoint(...p),s=portraitScale(q[2]+.38);return q[0]*s;};
 const spacing=project([1.614,0,3.14])-project([-1.614,0,3.14]);
 const width=(project([2.393,-.04,2.65])-project([.835,.03,2.96]))/spacing;
 const mouth=2*project([1.30,3.32,3.40])/spacing;
 assert(width>.485&&width<.54,'Reference eye aperture '+width);
 assert(mouth>.64&&mouth<.70,'Reference mouth width '+mouth);
});

import {jawKinematics,jawPoint,CONDYLE_Y,CONDYLE_Z} from '../src/artworks/renderers/head/jawMotion.ts';
test('The lower arch uses a rigid biological hinge and gliding condyles',()=>{
 const rest=jawKinematics(0),wide=jawKinematics(1);
 const a=[3.46,3.28],b=[4.85,2.55];
 const A=jawPoint(...a,wide),B=jawPoint(...b,wide);
 assert.deepEqual(jawPoint(...a,rest),a);
 assert(Math.abs(Math.hypot(A[0]-B[0],A[1]-B[1])-Math.hypot(a[0]-b[0],a[1]-b[1]))<1e-8);
 assert(A[0]>a[0]+.66&&A[1]<a[1]-.25);
 const c=jawPoint(CONDYLE_Y,CONDYLE_Z,wide);
 assert(c[0]>CONDYLE_Y&&c[1]>CONDYLE_Z);
});
test('A fully opened fitted lower lip remains unfolded across the real surface rows',()=>{
 const p=pose(),skin=headSurface(),rig=bindExpression(skin,p);rig.apply(p);const fit=fitReference(rig.mesh);
 const q=pose();q.mouth.open=q.mouth.jaw=1;
 for(let i=0;i<q.mouth.top.length;i++){
   const x=i/q.mouth.top.length*4-2,span=Math.max(0,1-(x/1.346)**2),cy=3.65+.043*x+.023*Math.sin(4*x+.5);
   q.mouth.top[i]=cy-.58*span**.59;q.mouth.bottom[i]=cy+1.028*span**.67;
   q.mouth.lift[i]=q.mouth.top[i]-3.5;q.mouth.drop[i]=q.mouth.bottom[i]-3.62;
 }
 rig.apply(q);fit.update();
 const {rays,step}=rig.pockets.lips, v=fit.mesh.vertices;
 for(const ray of rays.filter(r=>r.y>.96)){
   let prev=v[ray.i+1];
   for(let row=0;row<=25;row++){
     const y=v[ray.first+row*step+1];
     assert(y<=prev+.008,'Folded lower lip at '+JSON.stringify({row,y,prev}));prev=y;
   }
 }
 // Compare actual outside-cage faces with the first perioral annulus,
 // not only the averaged vertex normal. A sharp patch seam fails here.
 const map=new Map(rays.map((r,j)=>[r.i/S,j])),adj=rays.map(()=>[]),ind=rig.mesh.indices;
 for(let k=0;k<rig.mesh.skinIndices;k+=3){
   const ids=[ind[k],ind[k+1],ind[k+2]];
   if(ids.every(x=>x<skin.vertices.length/S))for(const x of ids)if(map.has(x))adj[map.get(x)].push(ids.map(x=>x*S));
 }
 const cross=(a,b,c)=>{
   const U=[v[b]-v[a],v[b+1]-v[a+1],v[b+2]-v[a+2]],W=[v[c]-v[a],v[c+1]-v[a+1],v[c+2]-v[a+2]];
   return [U[1]*W[2]-U[2]*W[1],U[2]*W[0]-U[0]*W[2],U[0]*W[1]-U[1]*W[0]];
 };
 const norm=p=>{const l=Math.hypot(...p)||1;return p.map(x=>x/l);};
 for(const [j,r] of rays.entries()){
   const n=norm(adj[j].reduce((sum,p)=>{const a=cross(...p);return sum.map((x,i)=>x+a[i]);},[0,0,0]));
   const next=rays[(j+1)%rays.length],prev=rays[(j+rays.length-1)%rays.length];
   const ni=norm([cross(r.i,next.i,r.first),cross(prev.i,r.i,prev.first),cross(r.i,r.first,prev.first)].reduce((sum,p)=>sum.map((x,i)=>x+p[i]),[0,0,0]));
   const angle=Math.acos(Math.min(1,Math.max(-1,n.reduce((sum,x,i)=>sum+x*ni[i],0))))*180/Math.PI;
   assert(angle<23,'Excessive mouth-cage crease '+angle);
 }
 assert(v.every(Number.isFinite));
});

test('Cached oral fit remains within a fraction of a millimeter of the nonlinear field',()=>{
 const field=createReferenceField(),out=new Float32Array(6);
 for(let j=0;j<4500;j++){
   const x=3.85*Math.sin(j*12.31),y=4.22+2.32*Math.sin(j*3.19),z=1.66+3.26*Math.cos(j*7.93);
   if(!field.contains(x,y,z))continue;
   field.sample(x,y,z,0,0,1,out,0);const target=referencePoint(x,y,z);
   assert(Math.hypot(out[0]-target[0],out[1]-target[1],out[2]-target[2])<.007);
   assert(Math.abs(Math.hypot(out[3],out[4],out[5])-1)<1e-5);
 }
});

import {dentalSurface} from '../src/artworks/renderers/dentition.ts';
test('The complete fitted lower dentition stays rigid while the surrounding jaw stretches',()=>{
 const p=pose();p.mouth.arches=dentalSurface(24,96,66).grids;
 const rig=bindExpression(headSurface(),p);rig.apply(p);const f=fitReference(rig.mesh);
 const ranges=rig.mesh.lowerDentalRanges;assert(ranges.length>20);
 const points=ranges.map(([a,b])=>Math.floor((a+b)/2/S)*S);
 const start=points.map(i=>Array.from(f.mesh.vertices.subarray(i,i+3)));
 p.mouth.open=p.mouth.jaw=1;rig.apply(p);f.update();
 const end=points.map(i=>Array.from(f.mesh.vertices.subarray(i,i+3)));
 const distance=(a,b)=>Math.hypot(...a.map((x,j)=>x-b[j]));
 assert(end.some((a,j)=>distance(a,start[j])>.35));
 for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)
   assert(Math.abs(distance(start[i],start[j])-distance(end[i],end[j]))<.00001);
});

import {mouthLayers} from '../src/artworks/renderers/mouth.ts';
test('Resting portrait breath releases the jaw subtly and click opening remains independent',()=>{
 const original=globalThis.ImageData;
 if(!original)globalThis.ImageData=class{constructor(w,h){this.data=new Uint8ClampedArray(w*h*4);}};
 let mouth;
 try{mouth=mouthLayers(24,0,()=>.5,true);}finally{if(!original)delete globalThis.ImageData;}
 mouth.top.fill(24*(3.50-2.75));mouth.bottom.fill(24*(3.64-2.75));
 const gaps=[],jaws=[];
 for(let t=0;t<15;t+=.25){mouth.draw(null,0,0,t,0,undefined,true);jaws.push(mouth.pose.jaw);gaps.push(mouth.pose.bottom[48]-mouth.pose.top[48]);}
 assert(Math.max(...jaws)-Math.min(...jaws)>.01);
 assert(Math.max(...jaws)<.04 && Math.min(...jaws)>=0);
 assert(Math.max(...gaps)-Math.min(...gaps)>.04);
 mouth.click(0,(mouth.pose.top[48]+mouth.pose.bottom[48])/2);mouth.update(0,3.57,.016,true);mouth.draw(null,0,0,1,0,undefined,true);
 assert(mouth.pose.open>.98&&mouth.pose.jaw>.98);
});

test('Fitted iris, pupil and cornea stay circular while the eyelid aperture is unchanged',()=>{
 const p=pose(),rig=bindExpression(headSurface(),p);rig.apply(p);const f=fitReference(rig.mesh);
 const measure=(v,i,j)=>Math.hypot(v[i]-v[j],v[i+1]-v[j+1],v[i+2]-v[j+2]);
 for(const eye of rig.mesh.eyeOptics){
   for(const row of [0,5,11]){
     const a=eye.iris[0]+row*80*S;
     const horizontal=measure(f.mesh.vertices,a,a+40*S),vertical=measure(f.mesh.vertices,a+20*S,a+60*S);
     assert(Math.abs(horizontal/vertical-1)<.025);
   }
   const irisOuter=eye.iris[0]+11*80*S;
   for(let c=0;c<80;c++)assert(measure(f.mesh.vertices,irisOuter+c*S,eye.sclera[0]+c*S)<.006);
 }
 const ray=rig.pockets.eyes[0].rays[10],i=ray.first+16*rig.pockets.eyes[0].step;
 const expected=referencePoint(...rig.mesh.vertices.subarray(i,i+3));
 assert(Math.hypot(...expected.map((x,j)=>x-f.mesh.vertices[i+j]))<.00001);
});

import { openings } from '../src/artworks/renderers/head/openings.ts';
test('Resting skin under the lower lip distributes curvature across the chin pad',()=>{
 const skin=headSurface(),{rays,step}=openings(skin).lips,p=pose();
 const rig=bindExpression(skin,p);rig.apply(p);const v=fitReference(rig.mesh).mesh.vertices;
 let maximum=0;
 for(const ray of rays)if(ray.y>.1)for(let row=0;row<10;row++){
   const a=row?ray.first+(row-1)*step:ray.i,b=ray.first+row*step;
   const dot=v[a+3]*v[b+3]+v[a+4]*v[b+4]+v[a+5]*v[b+5];
   maximum=Math.max(maximum,Math.acos(Math.max(-1,Math.min(1,dot)))*180/Math.PI);
 }
 assert(maximum<15,'a sharp synthetic crease beneath the lower lip: '+maximum);
});

test('Upper outer lip pads do not form artificial bilateral grooves',()=>{
 const skin=headSurface(),{rays,step}=openings(skin).lips,p=pose();
 const rig=bindExpression(skin,p);rig.apply(p);const v=fitReference(rig.mesh).mesh.vertices;
 let maxDent=0,count=0;
 for(const ray of rays)if(ray.y<-.28&&ray.y>-.52&&Math.abs(ray.x)>.88&&Math.abs(ray.x)<.94){
   let crest=-Infinity;
   for(let row=2;row<10;row++){
     const z=v[ray.first+row*step+2];crest=Math.max(crest,z);maxDent=Math.max(maxDent,crest-z);
   }
   count++;
 }
 assert(count>6);
 assert(maxDent<.018,'upper lip surround has an artificially recessed trough: '+maxDent);
});

test('Cheek silhouette is less inflated and mandibular body is not pinched',()=>{
 const project=(p)=>{const q=referencePoint(...p),s=portraitScale(q[2]+.38);return [q[0]*s,(q[1]-.05)*s];};
 const l=project([-1.614,0,3.14]),r=project([1.614,0,3.14]),spacing=r[0]-l[0],ey=(r[1]+l[1])/2;
 const {vertices}=headSurface();
 const widths=[.46,.65,1.05,1.4].map(h=>{
   let left=Infinity,right=-Infinity;
   for(let i=0;i<vertices.length;i+=S){
     if(vertices[i+2]<-1.5)continue;
     const [x,y]=project([vertices[i],vertices[i+1],vertices[i+2]]);
     if(Math.abs((y-ey)/spacing-h)<.038){left=Math.min(left,x);right=Math.max(right,x);}
   }
   return (right-left)/spacing;
 });
 assert(widths[0]>2.10&&widths[0]<2.20,'nose-level cheeks '+widths[0]);
 assert(widths[1]>2.03&&widths[1]<2.16);
 assert(widths[2]>1.54&&widths[2]<1.67);
 assert(widths[3]>.96&&widths[3]<1.06);
});

test('The lateral malar plane has no abrupt transverse normal band',()=>{
 const surface=headSurface(),n=surface.vertices.length/S;
 const {vertices}=fitReference({...surface,skinCount:n,earVertexStart:n,skinIndices:surface.indices.length}).mesh;
 const angles=[];
 for(let c=45;c<=91;c++)for(let r=1;r<195;r++){
   const i=(1+(r-1)*240+c)*S,j=i+240*S,y=vertices[i+1],z=vertices[i+2];
   if(y<-.5||y>2||z< -4.3||z>1.5)continue;
   const dot=vertices[i+3]*vertices[j+3]+vertices[i+4]*vertices[j+4]+vertices[i+5]*vertices[j+5];
   angles.push(Math.acos(Math.min(1,Math.max(-1,dot)))*180/Math.PI);
 }
 angles.sort((a,b)=>b-a);
 assert(angles[0]<6.0,'The previous steep band reached 9.19 degrees per adjacent course: '+angles[0]);
 assert(angles[Math.floor(angles.length*.05)]<3.25);
});


test('Reference groom distinguishes tied hair from freely moving lengths',()=>{
 const count=3500,{data}=createReferenceGroom(headSurface(),count),classes=[0,0,0,0];
 for(let i=0;i<count;i++){
   const start=i*CROP_SAMPLES*2*CROP_STRIDE,q=data[start+9],c=Math.floor(q/20);
   assert(c>=0&&c<4);classes[c]++;
   for(let j=1;j<CROP_SAMPLES;j++)assert.equal(data[start+j*2*CROP_STRIDE+9],q);
 }
 assert(classes[0]>count*.18&&classes[1]>count*.10&&classes[2]>count*.20&&classes[3]>count*.15);
});
