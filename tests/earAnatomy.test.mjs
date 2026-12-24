import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headSurface, headStrides as S, updateNormals } from '../src/artworks/renderers/head/geometry.ts';
import { openings } from '../src/artworks/renderers/head/openings.ts';
import { earCartilage, earRows, earPlacement, earVertex, earCanalEnd } from '../src/artworks/renderers/head/ears.ts';

test('Cartilage ridges project, and the lobe is softer than the tragus', () => {
  const ridge = earCartilage(-0.42, -0.19, 0.49);
  const scapha = earCartilage(-0.66, -0.22, 0.73);
  assert(ridge.height > scapha.height + 0.10);
  const lobe = earCartilage(0.06, 0.79, 0.79);
  const tragus = earCartilage(0.66, 0.145, 0.68);
  assert(lobe.compliance > tragus.compliance * 3);
  assert(earCartilage(0.06, 0.17, 0.19).occlusion > tragus.occlusion);
});

test('Both canals narrow, change direction and close behind the conchal opening', () => {
  for (const side of [0,1]) {
    const a=earPlacement(side);
    const outer=[a.sign*3.48,a.y+0.1,a.z+0.86];
    const entry=earVertex(outer,side,30,()=>3.48);
    const middle=earVertex(outer,side,34,()=>3.48);
    const deep=earVertex(outer,side,earRows-1,()=>3.48);
    const end=earCanalEnd(side);
    assert(Math.abs(entry.p[0])-Math.abs(deep.p[0]) > 0.25);
    assert(Math.abs(end[0]) < Math.abs(deep.p[0]));
    assert(deep.occlusion > middle.occlusion && middle.occlusion > entry.occlusion);
    assert.notEqual(entry.p[2], middle.p[2]);
  }
  assert.notEqual(earPlacement(0).height,earPlacement(1).height);
});

test('Auricles share the original skull boundaries in a closed mesh', () => {
  const shell=headSurface(), pockets=openings(shell);
  const v=new Float32Array(pockets.count*S);v.set(shell.vertices);
  pockets.auricles(v);
  updateNormals(v,pockets.indices);
  assert(v.every(Number.isFinite));
  const degree=new Map();
  const base=pockets.ears[0].start;
  for(let k=0;k<pockets.indices.length;k+=3){
    const tri=Array.from(pockets.indices.slice(k,k+3));
    for(let j=0;j<3;j++){
      const a=tri[j], b=tri[(j+1)%3], key=Math.min(a,b)*65536+Math.max(a,b);
      degree.set(key,(degree.get(key)??0)+1);
    }
    if(tri.some(i=>i>=base)) {
      const [a,b,c]=tri.map(i=>i*S);
      const x=[0,1,2].map(d=>v[b+d]-v[a+d]);
      const y=[0,1,2].map(d=>v[c+d]-v[a+d]);
      assert(Math.hypot(x[1]*y[2]-x[2]*y[1], x[2]*y[0]-x[0]*y[2], x[0]*y[1]-x[1]*y[0]) > 1e-7);
    }
  }
  assert([...degree.values()].every(count=>count===2));
  for (const { rays, step, end } of pockets.ears) {
    assert(rays.every(ray=>ray.i<shell.vertices.length));
    const maxX=Math.max(...rays.map(ray=>Math.abs(v[ray.first+10*step])));
    assert(maxX > 3.82 && maxX < 3.96, 'The front-facing rim hugs the head without being flattened');
    const pinna = rays.flatMap(({ first }) => Array.from({ length: 22 }, (_, j) => first + (j + 8) * step));
    const outer = Math.max(...pinna.map(i => Math.abs(v[i])));
    assert(outer > 3.94 && outer < 4.12, 'Rolled helix retains volume but no longer dominates the silhouette');
    assert(Math.min(...pinna.map(i => v[i + 1])) > -0.48, 'Helix does not rise as a sharp protrusion');
    assert(Math.max(...pinna.map(i => v[i + 1])) < 2.23, 'Lobule stays close to the attachment');
    assert(v[end+12]>0.95);
  }
});
