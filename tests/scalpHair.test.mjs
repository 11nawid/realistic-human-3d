import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIBERS, FULL_FIBERS, GUIDE_COUNT, GUIDE_LINKS, createGroom, createStubble, STUBBLE_SAMPLES, groomCurve } from '../src/artworks/renderers/head/scalp/groom.ts';
import { plantScalpFollicles, scalpBoundary, scalpMargin } from '../src/artworks/renderers/head/scalp/follicles.ts';
import { headSurface, headStrides as S } from '../src/artworks/renderers/head/geometry.ts';
import { createHairPhysics } from '../src/artworks/renderers/head/scalp/physics.ts';

test('The haircut follows separate tapered fibers from the full scalp to the bangs, shoulders and nape', () => {
  const { data, indices, stride } = createGroom();
  assert.equal(indices.length, FIBERS * 19 * 6);
  assert(indices.every(i => i < data.length / stride));
  assert(data.every(Number.isFinite));
  const at = (i, j) => (i * 20 + j) * (2 * stride);
  let fringe = 0, rear = 0, left = 0, right = 0;
  for (let i = 0; i < FIBERS; i++) {
    const root = at(i, 0), middle = at(i, 9), tip = at(i, 19);
    assert(data[root + 1] < 3.08 && data[root + 1] > -5.40);
    assert(data[tip + 7] < data[middle + 7] * 0.08);
    assert(Math.abs(Math.hypot(...data.subarray(middle + 3,middle + 6)) - 1) < 0.002);
    const [x,y,z] = data.subarray(tip,tip+3);
    if (y < -0.6 && z > 3) fringe++;
    if (y > 7.5 && z < -2.4) rear++;
    if (y > 7.35 && z > 2.35 && x < -2.2) left++;
    if (y > 7.35 && z > 2.35 && x > 2.2) right++;
  }
  assert(fringe > 550 && rear > 550 && left > 470 && right > 470, String([fringe,rear,left,right]));
  assert(groomCurve(Math.PI)[4][2] < -4.4);
});

test('Hair guides pin roots, retain lengths, and respond smoothly to head turns', () => {
 const rig=createHairPhysics(), dt=1/60;
 let peak=0;
 for(let i=0;i<270;i++){
   const turn=i<110?.82*Math.sin(i*.065):0, tilt=i<110?.46*Math.sin(i*.048):0;
   const offsets=rig.pose(turn,tilt,dt,i*dt);
   assert.equal(offsets.length,GUIDE_COUNT*GUIDE_LINKS*3);
   assert(offsets.every(Number.isFinite));
   if(i<110) peak=Math.max(peak,...offsets.map(Math.abs));
   for(let g=0;g<GUIDE_COUNT;g++){
     const p=rig.positions[g];
     assert.deepEqual(p[0],rig.rest[g][0]);
     for(let j=1;j<=GUIDE_LINKS;j++){
       const sep=Math.hypot(...p[j].map((v,d)=>v-p[j-1][d]));
       assert(Math.abs(sep-rig.lengths[g][j-1])<.16);
     }
   }
 }
 assert(peak>.08 && peak<.45);
 const settled=rig.pose(0,0,dt,4.6);
 assert(Math.max(...settled.map(Math.abs))<peak*.64);
 assert(rig.pose(0,0,dt,4.63,true).every(x=>x===0));
});

test('The full-density mode builds exactly 100,000 independent, thinner scalp fibers', () => {
  const { data, indices, stride } = createGroom(FULL_FIBERS,9);
  assert.equal(data.length/(stride*18),100_000);
  assert.equal(indices.length,100_000*8*6);
  assert(data.every(Number.isFinite));
  assert(indices.every(index=>index<data.length/stride));
  for(const i of [21, 872, 7815, 93249]) {
    const a=i*18*stride,b=a+18*stride;
    assert.notDeepEqual(data.slice(a,a+3),data.slice(b,b+3));
    assert(data[a+8*stride+7] < .005);
  }
});

test('Short inspection hairs remain rooted across brow hairline, temples, sides and low nape', () => {
  const {data,stride,indices}=createStubble();
  assert.equal(indices.length,FIBERS*(STUBBLE_SAMPLES-1)*6);
  const regions={crown:0,front:0,left:0,right:0,rear:0,nape:0};
  for(let i=0;i<FIBERS;i++){
    const a=i*STUBBLE_SAMPLES*2*stride,b=a+(STUBBLE_SAMPLES-1)*2*stride;
    const [x,y,z]=data.subarray(a,a+3);
    const d=Math.hypot(...data.subarray(b,b+3).map((v,j)=>v-data[a+j]));
    assert(d>.033 && d<.215);
    const angle=Math.atan2(x,z+.91);
    if(y<-4.45)regions.crown++;
    if(y>-4.24 && z>1.7 && Math.abs(angle)<.78)regions.front++;
    if(y>-3.68 && x>2.62 && Math.abs(angle)>.94 && Math.abs(angle)<2.32)regions.right++;
    if(y>-3.68 && x<-2.62 && Math.abs(angle)>.94 && Math.abs(angle)<2.32)regions.left++;
    if(y>-.7 && z<-2.8 && Math.abs(angle)>2.21)regions.rear++;
    if(y>.72 && z<-2.65 && Math.abs(angle)>2.54)regions.nape++;
  }
  assert(regions.crown>600 && regions.front>120 && regions.left>700 && regions.right>700 && regions.rear>650 && regions.nape>350,JSON.stringify(regions));
});

test('Hairline landmarks form a frontal peak, recessed temple, sideburn, ear arch and lower nape', () => {
  assert(scalpBoundary(0)>scalpBoundary(.17));
  assert(scalpBoundary(.43)>scalpBoundary(.80));
  assert(scalpBoundary(1.13)>scalpBoundary(.80));
  assert(scalpMargin(3.42,0.14,-0.24)>scalpMargin(3.42,0.14,-1.32));
  assert(scalpBoundary(Math.PI)>scalpBoundary(2.12));
  assert.notEqual(scalpBoundary(1.07),scalpBoundary(-1.07));
  const model=headSurface(), plant=plantScalpFollicles(model);
  for(let i=0;i<400;i++){
    const {root,triangle,normal,direction,angle}=plant((i+.5)/400,.31+(i%7)*.075,(i%11)/11,.23);
    const [a,b,c]=triangle.map(j=>model.vertices.slice(j*S,j*S+3));
    const u=b.map((v,i)=>v-a[i]),v=c.map((p,i)=>p-a[i]);
    const face=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const dist=root.reduce((sum,p,i)=>sum+(p-a[i])*face[i],0)/Math.hypot(...face);
    assert(Math.abs(dist)<1.0e-6,'Root lies on an actual scalp mesh triangle');
    assert(scalpMargin(...root)>-.022);
    assert(Math.abs(normal.reduce((sum,x,j)=>sum+x*direction[j],0))<.00001);
  }
});

import { createCrop, croppedFlow, CROP_SAMPLES } from '../src/artworks/renderers/head/scalp/crop.ts';
import { createCropPhysics } from '../src/artworks/renderers/head/scalp/cropPhysics.ts';

test('Grown crop has curved terminal strands and fine transitional baby hairs without changing scalp coverage', () => {
 const {data,stride,indices}=createCrop(headSurface(),1800), lengths=[];
 assert.equal(indices.length,1800*(CROP_SAMPLES-1)*6);
 let left=0,right=0,crown=0,nape=0,babies=0,terminal=0;
 for(let i=0;i<1800;i++){
   const start=i*CROP_SAMPLES*2*stride;
   const [x,y,z]=data.subarray(start,start+3);
   const end=start+(CROP_SAMPLES-1)*2*stride;
   const chord=Math.hypot(...data.subarray(end,end+3).map((v,k)=>v-data[start+k]));
   let arc=0;
   for(let j=1;j<CROP_SAMPLES;j++){
     const p=start+j*2*stride,q=p-2*stride;
     arc+=Math.hypot(...data.subarray(p,p+3).map((v,k)=>v-data[q+k]));
   }
   lengths.push(arc);
   assert(arc>.14 && arc<2.51, 'arc '+arc);
   if (arc<.86) {
     babies++;
     assert(scalpMargin(x,y,z)<.85, 'Baby hairs stay at the scalp transition');
     assert(data[start+7]<.0024,'Baby hairs have a finer diameter');
   } else {
     terminal++;
     assert(arc>1.02, 'Terminal hair maintains the short cropped style');
   }
   assert(arc+1e-6>=chord,'continuous strand');
   assert(data[end+7]<data[start+7]*.09);
   assert(scalpMargin(x,y,z)>-.028);
   if(x<-2.5)left++;
   if(x>2.5)right++;
   if(y<-4.15)crown++;
   if(y>.75 && z<-2.6)nape++;
 }
 lengths.sort((a,b)=>a-b);
 assert(lengths[900]>1.78 && lengths[900]<2.18);
 assert(babies>=12 && babies<140 && terminal>1660, JSON.stringify({babies,terminal}));
 assert(Math.min(crown,left,right,nape)>62);
});

test('Crop simulation pins follicles, follows head acceleration and settles without idle motion', () => {
 const rig=createCropPhysics(headSurface()), dt=1/60;
 for(let i=0;i<30;i++) assert(rig.pose(0,0,dt).every(v=>Math.abs(v)<1e-6));
 let peak=0;
 for(let i=0;i<270;i++){
   const yaw=i<100?.7*Math.sin(i*.074):0, pitch=i<100?.41*Math.sin(i*.057):0;
   const offsets=rig.pose(yaw,pitch,dt);
   assert(offsets.every(Number.isFinite));
   if(i<100)peak=Math.max(peak,...offsets.map(Math.abs));
   for(let k=0;k<GUIDE_COUNT;k++){
     const g=rig.current[k];assert.deepEqual(g[0],rig.bind[k].points[0]);
     for(let j=1;j<=GUIDE_LINKS;j++){
       const dist=Math.hypot(...g[j].map((v,d)=>v-g[j-1][d]));
       assert(Math.abs(dist-rig.lengths[k][j-1])<.090,'guide length '+dist);
     }
   }
 }
 assert(peak>.045 && peak<.60,String(peak));
 assert(Math.max(...rig.pose(0,0,dt).map(Math.abs))<.006);
 assert(rig.pose(0,0,dt,true).every(v=>v===0));
});


test('The scalp comb direction is continuous across crown-to-rear and side transitions', () => {
 const model=headSurface(),plant=plantScalpFollicles(model);
 const follicles=Array.from({length:4200},(_,i)=>plant((i+.37)/4200,((i*37)%997)/997,((i*71)%991)/991,0));
 const field=follicles.map(f=>croppedFlow(f));
 let checked=0,bad=0;
 for(let i=0;i<follicles.length;i++){
   const a=follicles[i], d=field[i];
   assert(Math.abs(Math.hypot(...d)-1)<1e-6);
   assert(Math.abs(d.reduce((s,x,k)=>s+x*a.normal[k],0))<1e-6);
   if(Math.hypot(a.root[0]+.25,a.root[2]+1.55)<.65 && a.root[1]<-4.7) continue;
   for(let j=i+1;j<follicles.length;j++){
     const b=follicles[j];
     if(Math.abs(a.root[0]-b.root[0])>.15 || Math.abs(a.root[1]-b.root[1])>.15 || Math.abs(a.root[2]-b.root[2])>.15) continue;
     if(Math.hypot(...b.root.map((x,k)=>x-a.root[k]))>.15) continue;
     const agreement=d.reduce((s,x,k)=>s+x*field[j][k],0);
     checked++; if(agreement<.75) bad++;
   }
 }
 assert(checked>200, 'Enough adjacent roots sampled');
 assert(bad/checked<.008, 'Abruptly opposed scalp directions: '+bad+'/'+checked);
});

import { makeHairDepthOrder } from '../src/artworks/renderers/head/scalp/depthOrder.ts';
test('Subpixel hair ribbons sort all links far-to-near instead of scalp sections', () => {
 const {data,stride,indices:original}=createCrop(undefined,800);
 const d=makeHairDepthOrder(data);
 for(const axis of [[0,0,1],[.55,.4,-.73],[-.91,.41,0]]){
   const order=d.order(...axis);
   assert.equal(order.length,original.length);
   const seen=new Set(); let last=-Infinity;
   for(let i=0;i<order.length;i+=6){
     const v=order[i]; assert(!seen.has(v));seen.add(v);
     assert.deepEqual([...order.slice(i,i+6)],[v,v+1,v+2,v+1,v+3,v+2]);
     const depth=axis.reduce((r,x,k)=>r+x*(data[v*stride+k]+data[(v+2)*stride+k])*.5,0);
     assert(depth>=last-.038, 'Depth order cannot jump between scalp panels');
     last=depth;
   }
   assert.equal(seen.size,original.length/6);
 }
 assert(d.update(0,1,0,1,0,false));
 assert.equal(d.update(.1,1,0,1,0,false),null);
 assert(d.update(.2,0,1,1,0,false));
});
