import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browClearance, browRings, browSides, browStrands, poseBrow } from '../src/artworks/renderers/head/brows.ts';
import { bakeBrowContact, readBrowContact } from '../src/artworks/renderers/head/browContact.ts';
import { headStrides as S, headSurface } from '../src/artworks/renderers/head/geometry.ts';
const skin = headSurface();
const brows = [0,1].map(side => browStrands(skin.vertices, skin.indices, side));
const delta = (a,b) => a.map((x,i) => x-b[i]);
const dot = (a,b) => a.reduce((s,x,i) => s+x*b[i],0);
const avg = values => values.reduce((a,b) => a+b,0)/values.length;

test('Brow shafts taper with radial normals and emerge above their planted roots', () => {
  const start = skin.vertices.length, v = new Float32Array(start + S*browSides*browRings);
  v.set(skin.vertices);
  for (const group of brows) for (const hair of group.filter((_,i) => i%13 === 1)) {
    const ring = j => Array.from({length:browSides}, (_,k) => Array.from(v.slice(start + (j*browSides+k)*S,start+(j*browSides+k)*S+3)));
    const center = j => ring(j)[0].map((_,d) => avg(ring(j).map(p => p[d])));
    poseBrow(v,start,hair,0);
    const root = ring(0), tip = ring(browRings-1), sample = hair.samples[0];
    assert(root.every(p => dot(delta(p,sample.point),sample.normal) < 0.0004));
    assert(dot(delta(center(1),hair.samples[1].point),hair.samples[1].normal) > 0.003);
    assert(Math.hypot(...delta(tip[0],tip[2])) < Math.hypot(...delta(root[0],root[2])) * 0.05);
    const n=k=>Array.from(v.slice(start+k*S+3,start+k*S+6));
    assert(dot(n(0),n(2)) < -0.7);
    poseBrow(v,start,hair,0.039);
    assert.deepEqual(ring(0),root);
    assert(Math.hypot(...delta(tip[0],ring(browRings-1)[0]))>0.008);
  }
});

test('Both brows have more upright inner growth, shorter tails, and secondary hairs', () => {
  for (const group of brows) {
    assert(group.length > 350);
    assert(group.filter(h=>h.kind===2).length>22);
    const rootX = h => Math.abs(h.samples[0].point[0]);
    const inner = group.filter(h => rootX(h) < 0.78 && h.kind===0);
    const body = group.filter(h => rootX(h) > 1.4 && rootX(h) < 2.4 && h.kind===0);
    const tail = group.filter(h => rootX(h) > 2.66 && h.kind===0);
    const len = h => Math.hypot(...delta(h.samples.at(-1).point,h.samples[0].point));
    assert(inner.filter(h => delta(h.samples.at(-1).point,h.samples[0].point)[1] < -0.055).length >= inner.length*0.75);
    assert(avg(tail.map(len)) < 0.78*avg(body.map(len)));
    assert(avg(tail.map(h => h.thickness)) < avg(inner.map(h => h.thickness)));
  }
  assert.notEqual(brows[0].length,brows[1].length);
});

test('The root field is local and strand shadows respond to studio light direction', () => {
  const map=bakeBrowContact(brows);
  const rootPoints=brows.flat().filter(h=>h.kind===0).map(h=>h.samples[0].point);
  assert(rootPoints.filter(([x,y])=>readBrowContact(map,x,y,false)>0.035).length > rootPoints.length*0.78);
  assert.equal(readBrowContact(map,0,-0.9,false),0);
  assert.equal(readBrowContact(map,1.6,0.1,false),0);
  assert(map.some((value,i)=>i%4===1 && value > 30 && map[i+1] !== value));
});

test('The brow arch seats its root and tapers back toward the skin at its tip', () => {
  for (const hairs of brows) for (const h of hairs) {
    const loft = 0.10 + h.coarse * 0.30;
    const height = f => browClearance(f, h.thickness, h.lift, loft);
    assert(height(0) < -h.thickness);
    assert(height(0.15) > h.thickness);
    assert(height(1) > 0 && height(1) < 0.62 * height(0.48));
    assert(h.thickness * 40 < 0.15, 'the widest modeled hair is thinner than 0.15 mm');
  }
});
