import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headSurface, headStrides as S } from '../src/artworks/renderers/head/geometry.ts';
import { sewBust } from '../src/artworks/renderers/head/sewBust.ts';
import { createBust } from '../src/artworks/renderers/head/bust.ts';
import { joinPortrait } from '../src/artworks/renderers/head/joinPortrait.ts';

test('Adding the animated bust preserves the original head mesh and facial hit ranges', () => {
  const surface = headSurface(), bust = createBust();
  const count = surface.vertices.length / S;
  const head = {
    vertices: surface.vertices, indices: Uint32Array.from(surface.indices), pickVertices: count,
    skinCount: count, earVertexStart: count, skinIndices: surface.indices.length,
    browStart: surface.indices.length, pickEnd: surface.indices.length,
    detailStart: surface.indices.length, toolStart: surface.indices.length,
    glassStart: surface.indices.length, probeActive: false,
  };
  const original = head.vertices.slice();
  const joined = joinPortrait(head, bust);
  const neutral = joined.mesh.vertices.slice(head.vertices.length);
  bust.pose(0.71, 0.25, 1, 1, 0.61);
  head.probeActive = true;
  joined.update();
  assert.deepEqual(head.vertices, original);
  assert.equal(head.pickEnd, surface.indices.length);
  assert.equal(joined.mesh.glassStart, joined.mesh.indices.length);
  assert.equal(joined.mesh.probeActive, true);
  const edges = new Map(), vertices = joined.mesh.vertices, indices = joined.mesh.indices;
  for (let i = 0; i < joined.mesh.skinIndices; i += 3) {
    const triangle = [indices[i], indices[i + 1], indices[i + 2]];
    for (let j = 0; j < 3; j++) {
      const u = triangle[j], v = triangle[(j + 1) % 3];
      assert.notEqual(u, v);
      assert(u < vertices.length / S && v < vertices.length / S);
      const key = Math.min(u, v) * (vertices.length / S) + Math.max(u, v);
      const [times, direction] = edges.get(key) ?? [0, 0];
      edges.set(key, [times + 1, direction + (u < v ? 1 : -1)]);
    }
  }
  assert([...edges.values()].every(([count, order]) => count === 2 && order === 0));
  for (let i = 0; i < original.length; i += S) {
    // The retromandibular skin below the ear is part of the correction;
    // the anterior face and upper skull retain their exact coordinates.
    const unchanged = original[i + 2] > 0.35 || original[i + 1] < 0.0;
    for (const k of [6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
      assert.equal(joined.mesh.vertices[i + k], original[i + k]);
    assert(Math.abs(joined.mesh.vertices[i + 1] - original[i + 1]) < 0.035);
    if (unchanged) {
      assert.equal(joined.mesh.vertices[i], original[i]);
      assert.equal(joined.mesh.vertices[i + 1], original[i + 1]);
      assert.equal(joined.mesh.vertices[i + 2], original[i + 2]);
    }
    if (original[i + 1] < 0.0 || (original[i + 2] > 2.66 && original[i + 1] < 5.15)) {
      for (const k of [3, 4, 5]) assert.equal(joined.mesh.vertices[i + k], original[i + k], `facial normal at ${original.subarray(i, i + 3)}`);
    }
  }
  assert(joined.mesh.vertices.subarray(head.vertices.length).some((x, i) => Math.abs(x - neutral[i]) > 0.02));
});

test('The nape and postauricular weld stay outward-facing during breathing and swallowing', () => {
  const surface = headSurface(), bust = createBust();
  const seam = sewBust({ ...surface, indices: Uint32Array.from(surface.indices), skinIndices: surface.indices.length }, bust);
  const vertices = new Float32Array(seam.vertexCount * S);
  for (const pose of [null, [0.71, 0.25, 1, 1, 0.61], [-0.71, -0.25, 1, 1, 0.19]]) {
    if (pose) bust.pose(...pose);
    vertices.set(surface.vertices);
    vertices.set(bust.vertices, surface.vertices.length);
    seam.update(vertices);
    let covered = 0;
    for (const indices of [seam.retained, seam.seam]) {
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.slice(i, i + 3).map(index => index * S);
        if (vertices[a + 2] > -0.82 || vertices[a + 1] < 0.6 || vertices[a + 1] > 4.9) continue;
        const ux = vertices[b] - vertices[a], uy = vertices[b + 1] - vertices[a + 1], uz = vertices[b + 2] - vertices[a + 2];
        const vx = vertices[c] - vertices[a], vy = vertices[c + 1] - vertices[a + 1], vz = vertices[c + 2] - vertices[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const area = Math.hypot(nx, ny, nz);
        assert(area > 1e-7, 'A triangle collapsed on the back of the head');
        for (const k of [a, b, c]) {
          const alignment = (nx * vertices[k + 3] + ny * vertices[k + 4] + nz * vertices[k + 5]) / area;
          assert(alignment > 0.05, `The nape folds near ${vertices.slice(k, k + 3)}`);
        }
        covered++;
      }
    }
    assert(covered > 5000);
  }
});

test('Vellus hairs add non-pickable detail to the neck, shoulders, and upper back', () => {
  const surface = headSurface(), bust = createBust(), count=surface.vertices.length/S;
  const joined=joinPortrait({
    vertices:surface.vertices,indices:Uint32Array.from(surface.indices),pickVertices:count,skinCount:count,
    earVertexStart:count, skinIndices:surface.indices.length,browStart:surface.indices.length,
    pickEnd:surface.indices.length,detailStart:surface.indices.length,toolStart:surface.indices.length,
    glassStart:surface.indices.length,probeActive:false,
  },bust);
  const {mesh}=joined, v=mesh.vertices, added=mesh.indices.slice(mesh.detailStart,mesh.toolStart);
  assert(added.length>5000);
  const fibers=[...new Set(added)];
  let shoulder=0, back=0, neck=0;
  for(const i of fibers) {
    assert.equal(v[i*S+7],Math.fround(-1.6));
    if(Math.abs(v[i*S])>3.2&&v[i*S+1]>7.5)shoulder++;
    if(v[i*S+2]<-1.6&&v[i*S+1]>7.0)back++;
    if(v[i*S+1]<7.0)neck++;
  }
  assert(shoulder>150 && back>150 && neck>100);
  const sample=fibers.filter((_,j)=>j%22===0).map(i=>v.slice(i*S,i*S+3));
  bust.pose(.24,-.13,2.22,.47,.8);joined.update(2.22);
  assert(sample.some((p,j)=>Math.hypot(...p.map((x,k)=>x-v[fibers[j*22]*S+k]))>.014));
});

test('The neck weld inherits the original head material coordinates across the fractional cut',()=>{
 const surface=headSurface(),bust=createBust(),head={...surface,indices:Uint32Array.from(surface.indices),skinIndices:surface.indices.length};
 const s=sewBust(head,bust),v=new Float32Array(s.vertexCount*S),bind=new Float32Array(s.vertexCount*3);
 v.set(surface.vertices);v.set(bust.vertices,surface.vertices.length);s.update(v);
 const first=surface.vertices.length/S+bust.vertices.length/S,collar=s.vertexCount-192*22;
 for(let i=0;i<s.vertexCount;i++){bind[i*3]=v[i*S];bind[i*3+1]=v[i*S+1]+(i<surface.vertices.length/S?.5:0);bind[i*3+2]=v[i*S+2];}
 s.bindCoordinates(bind);
 for(let i=first;i<collar;i++)assert(Math.abs(bind[i*3+1]-v[i*S+1]-.5)<.045);
 let average=0;for(let i=collar;i<collar+192;i++)average+=bind[i*3+1]-v[i*S+1];
 assert(average/192>.36,'The first ring must retain the skin material frame');
});

import { fitReference } from '../src/artworks/renderers/head/referenceFit.ts';
test('The lateral jaw curvature does not concentrate in the first collar course',()=>{
 const surface=headSurface(),n=surface.vertices.length/S;
 const head=fitReference({...surface,indices:Uint32Array.from(surface.indices),skinIndices:surface.indices.length,skinCount:n,earVertexStart:n}).mesh;
 const bust=createBust(),s=sewBust(head,bust),v=new Float32Array(s.vertexCount*S);
 const collar=s.vertexCount-192*22;
 const check=()=>{
   v.set(head.vertices);v.set(bust.vertices,head.vertices.length);s.update(v);
   const angles=[];
   for(let r=0;r<10;r++)for(let c=17;c<=49;c++){
     for(const side of [c,192-c]){
       const a=(collar+r*192+side)*S,b=a+192*S;
       const dot=v[a+3]*v[b+3]+v[a+4]*v[b+4]+v[a+5]*v[b+5];
       angles.push(Math.acos(Math.max(-1,Math.min(1,dot)))*180/Math.PI);
       assert(Math.abs(Math.hypot(v[a+3],v[a+4],v[a+5])-1)<.002);
     }
   }
   return angles.sort((a,b)=>b-a);
 };
 const neutral=check();
 assert(neutral[0]<6.5, 'sharp lateral jaw normal turn: '+neutral[0]);
 assert(neutral[Math.floor(neutral.length*.05)]<4.6);
 bust.pose(.35,-.12,1.1,.5,.35);
 assert(check()[0]<12,'the transition remains bounded when swallowing');
});
