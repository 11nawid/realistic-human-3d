import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bustPoint, createBust } from '../src/artworks/renderers/head/bust.ts';
import { headStrides as S } from '../src/artworks/renderers/head/geometry.ts';

test('The neck inserts behind the chin and progresses continuously into broad shoulders', () => {
  const jaw = bustPoint(0, 0);
  assert(jaw.y < 4.4 && jaw.z < 2.3);
  const throat = bustPoint(0.35, 0);
  assert(throat.y > 5.8 && throat.z < jaw.z);
  const nape = bustPoint(0, Math.PI);
  assert(nape.y < jaw.y - 1.75 && nape.z < -2.2);
  const neck = bustPoint(0.35, Math.PI / 2);
  const shoulder = bustPoint(0.83, Math.PI / 2);
  assert(neck.x > 1.50 && neck.x < 2.05 && shoulder.x > 6.50 && shoulder.x < 7.2);
  assert(Math.abs(shoulder.x + bustPoint(0.83, -Math.PI / 2).x) > 0.02);
  for (let angle = 0; angle < 6.28; angle += 0.2) {
    let prior = bustPoint(0, angle);
    for (let t = 0.01; t <= 1; t += 0.01) {
      const p = bustPoint(t, angle);
      assert(p.y > prior.y);
      assert(Math.hypot(p.x - prior.x, p.y - prior.y, p.z - prior.z) < 0.36);
      prior = p;
    }
  }
});

test('Bust triangles form a closed, nondegenerate skin surface', () => {
  const { vertices, indices } = createBust();
  const edges = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    assert(a !== b && b !== c && c !== a);
    for (const [j, k] of [[a, b], [b, c], [c, a]]) {
      const key = Math.min(j, k) * (vertices.length / S) + Math.max(j, k);
      edges.set(key, (edges.get(key) || 0) + 1);
    }
    const p = [0, 1, 2].map(k => vertices[b * S + k] - vertices[a * S + k]);
    const q = [0, 1, 2].map(k => vertices[c * S + k] - vertices[a * S + k]);
    assert(Math.hypot(p[1]*q[2]-p[2]*q[1], p[2]*q[0]-p[0]*q[2], p[0]*q[1]-p[1]*q[0]) > 1e-7);
  }
  assert([...edges.values()].every(n => n === 2));
});

test('Neck pose preserves the skull insertion and keeps full-turn and swallow deformation bounded', () => {
  const { vertices, pose } = createBust();
  const rest = vertices.slice();
  let movedThroat = 0, movedShoulder = 0;
  pose(0.63, -0.43, 0.4, 0.85, 0.58);
  assert(vertices.every(Number.isFinite));
  for (let i = 0; i < vertices.length; i += S) {
    const d = Math.hypot(vertices[i]-rest[i], vertices[i+1]-rest[i+1], vertices[i+2]-rest[i+2]);
    if (rest[i+1] < 4.70) assert(d < 0.001);
    if (rest[i+1] > 6.0 && rest[i+1] < 7.35 && rest[i+2] > 1 && Math.abs(rest[i]) < 0.45) movedThroat = Math.max(d, movedThroat);
    if (rest[i+1] > 9.50 && Math.abs(rest[i]) > 5) movedShoulder = Math.max(d, movedShoulder);
    assert(d < 1.50);
    assert(Math.abs(Math.hypot(vertices[i+3], vertices[i+4], vertices[i+5]) - 1) < 1e-5);
  }
  assert(movedThroat > 0.06 && movedShoulder > 0.09);
  pose(Math.PI, 0, 1, 0, 0);
  assert.deepEqual(vertices, rest);
});

test('The upper thorax has a recessed central notch and paired scapular planes', () => {
  const notch = bustPoint(0.60, 0);
  const leftClavicle = bustPoint(0.60, 0.20);
  const rightClavicle = bustPoint(0.60, -0.20);
  assert(leftClavicle.z - notch.z > 0.095);
  assert(rightClavicle.z - notch.z > 0.095);
  const spine = bustPoint(0.82, Math.PI);
  const blade = bustPoint(0.82, 2.8);
  const upperArmBack = bustPoint(0.82, 2.25);
  assert(spine.z - blade.z > 0.15);
  assert(upperArmBack.z - blade.z > 0.50);
});

test('The thorax projects forward of the throat and the shoulder rolls down at the outside', () => {
  const throat = bustPoint(0.38, 0);
  const sternum = bustPoint(0.78, 0);
  assert(sternum.z - throat.z > 1.14);
  const clavicleHeight = bustPoint(0.63, 0).y;
  const shoulderHeight = bustPoint(0.68, Math.PI / 2).y;
  assert(shoulderHeight - clavicleHeight < 0.91);
  const shoulder = bustPoint(0.84, Math.PI / 2);
  const hem = bustPoint(1, Math.PI / 2);
  assert(shoulder.x - hem.x > 0.34);
});

test('Jaw opening recruits the suprahyoid region without pulling the shoulders',()=>{
 const {vertices,pose}=createBust(),rest=vertices.slice();
 pose(0,0,0,0,0,1);let throat=0;
 for(let i=0;i<vertices.length;i+=S){
   const d=Math.hypot(vertices[i]-rest[i],vertices[i+1]-rest[i+1],vertices[i+2]-rest[i+2]);
   if(rest[i+1]>5.25&&rest[i+1]<6.75&&rest[i+2]>.65&&Math.abs(rest[i])<.75)throat=Math.max(throat,d);
   if(rest[i+1]>9.40||rest[i+1]<4.70)assert(d<.001);
 }
 assert(throat>.015);pose(0,0,0,0,0,0);assert.deepEqual(vertices,rest);
});
