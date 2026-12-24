import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headSurface, headStrides } from '../src/artworks/renderers/head/geometry.ts';
import { bindExpression } from '../src/artworks/renderers/head/expression.ts';
import { attachFeatures } from '../src/artworks/renderers/head/features.ts';
import { browFiber, browStrands } from '../src/artworks/renderers/head/brows.ts';

import { makeHairBrush, localHairBend, pickHairBrush } from '../src/artworks/renderers/head/hairBrush.ts';

const skin = headSurface();
const eyelid = (opening, side = 0) => ({
  cx: 2.01, cy: side * 0.012, half: 0.96, gazeX: 0, gazeY: 0, pupil: 0.36,
  brow: 0, upper: t => -0.32 * (1 - t * t) * opening, lower: t => 0.27 * (1 - t * t) * opening,
  lashes: [], sway: new Float32Array(0)
});
const anatomy = (opening) => ({ eyes: [eyelid(opening), eyelid(opening, 1)], mouth: { open: 0, reach: 0, turn: 0, curl: 0, arches: [] } });

test('Brow hairs follow sampled triangles into the temples and respond to lift', () => {
  for (const side of [0,1]) {
    const hairs = browStrands(skin.vertices, skin.indices, side);
    assert(hairs.length > 60);
    const sign = side ? -1 : 1;
    assert(hairs.every(h => h.samples.every(s => sign * s.point[0] > 0.45)));
    const depths = hairs.flatMap(h => h.samples.map(s => s.point[2]));
    assert(Math.max(...depths) - Math.min(...depths) > 0.50);
    for (const hair of hairs) {
      const s = hair.samples[0];
      const rest = browFiber(s, 0, 0, hair.thickness, 0);
      const raise = browFiber(s, 0, 0, hair.thickness, -0.06);
      assert(raise[1] < rest[1] - 0.04);
      assert(Math.hypot(...rest.map((v, i) => v - s.point[i])) < 0.014);
    }
  }
});

test('Both lower waterlines fold into the closed blink without losing 3D topology', () => {
  const a = anatomy(1), {mesh, update} = attachFeatures(skin, a);
  update(a);
  const count = mesh.vertices.length / headStrides;
  assert(mesh.indices.every(i => i < count));
  const first = skin.vertices.length;
  // Front-facing thin curved surfaces appear in the shader's direct-material band.
  function lowerRim() {
    const points = [];
    const v = mesh.vertices;
    for (let i = first; i < v.length; i += headStrides) {
      if (v[i + 7] === -1 && v[i + 9] > 0.37 && v[i + 9] < 0.49 && v[i + 2] > 2.61 &&
        v[i + 1] > 0.08 && v[i + 1] < 0.25) points.push(v[i]);
    }
    return points;
  }
  const open = lowerRim();
  assert(open.some(x => x > 1) && open.some(x => x < -1));
  update(anatomy(0));
  assert(lowerRim().length < open.length * 0.3);
  assert(mesh.vertices.every(Number.isFinite));
});

test('The vestibular floor is recessed into the skull and the bridge and cheek stay pinned', () => {
  const blank = val => new Float32Array(576).fill(val);
  const a = anatomy(1);
  a.mouth = { ...a.mouth, top: blank(3.51), bottom: blank(3.65), lift: blank(0), drop: blank(0) };
  a.lids = [0,0]; a.wings = [0,0]; a.cheek = { depth: 0 };
  a.aperture = (u,v) => Math.hypot((Math.abs(u)-0.62)/0.247, (v-2.04)/0.10);
  const rig = bindExpression(skin, a); rig.apply(a);
  for (const side of [-1,1]) {
    let far = 0, deep = 0;
    for (let i=0; i<skin.vertices.length; i+=headStrides) {
      const u = skin.vertices[i+10], v = skin.vertices[i+11];
      if (Math.sign(u) !== side || skin.vertices[i+6] < 0.71 || v < 1.71 || v > 2.35) continue;
      const r = a.aperture(u,v), dz = skin.vertices[i+2] - rig.mesh.vertices[i+2];
      if (r > 2.1) far = Math.max(far, Math.abs(dz));
      if (r < 0.45) deep = Math.max(deep, dz);
    }
    assert(deep > 0.38);
    assert.equal(far, 0);
  }
});

test('The hair brush picks only exposed hairs and settles without changing the other side', () => {
  const S = headStrides, v = new Float32Array(25 * S);
  for (let k = 0; k < 7; k++) {
    v[4 * k * S] = 0.04 * k;
    v[4 * k * S + 2] = 1;
  }
  const f = [{ first: 0, last: 24 * S, u: 0.26, channel: 1 }];
  const ray = { x: 0.11, y: -0.05, depth: 1.36, radius: 0.05, cy: 1, sy: 0, cp: 1, sp: 0 };
  const hit = pickHairBrush(v, f, ray);
  assert(hit && hit.channel === 1 && hit.strength > 0.95);
  assert.equal(pickHairBrush(v, f, { ...ray, depth: 2.1 }), null);
  assert.equal(pickHairBrush(v, f, { ...ray, y: 0.6 }), null);
  const brush = makeHairBrush();
  let motion;
  for (let i = 0; i < 20; i++) motion = brush.step(hit, 1/60, 0);
  assert(Math.abs(localHairBend(0.26, motion[1], 0.17)) > 0.035);
  assert(Math.abs(localHairBend(0.83, motion[1], 0.17)) < 0.001);
  assert(motion.every((m, i) => i === 1 || m.bend === 0));
  for (let i = 0; i < 80; i++) motion = brush.step(null, 1/60, 0);
  assert(motion.every(m => Math.abs(m.bend) < 0.0001));
});

test('Hover bends upper lashes, lower lashes, and brow tips but never moves their roots or skin', () => {
  const blank = v => new Float32Array(576).fill(v);
  const pose = anatomy(1);
  pose.mouth = { ...pose.mouth, top: blank(3.51), bottom: blank(3.65), lift: blank(0), drop: blank(0) };
  pose.lids = [0, 0]; pose.wings = [0, 0]; pose.cheek = { depth: 0 };
  pose.aperture = () => 0;
  for (const eye of pose.eyes) {
    eye.lashes = [{ nx: 0.26, lenScale: 0.20, curl: 0.5, seed2: 0.4, baseSpread: 0 }];
    eye.sway = new Float32Array(1);
    eye.lowerLashes = [{ nx: 0.26, lenScale: 0.12, curl: 0.3, seed2: 0.4, spread: 0, clumpBias: 0 }];
  }
  const { mesh, apply } = bindExpression(skin, pose);
  apply(pose);
  const base = mesh.vertices.slice();
  pose.hairMotion = [1.91, 0.26, 0.26, 0, 0, 0].map((u, i) => ({ u, bend: i < 3 ? -0.067 : 0 }));
  apply(pose);
  const y = mesh.vertices;
  assert.deepEqual(y.slice(0, mesh.skinCount * headStrides), base.slice(0, mesh.skinCount * headStrides));
  const touched = new Set();
  for (const f of mesh.hairBrushFibers) {
    assert.deepEqual(y.slice(f.first, f.first + 3), base.slice(f.first, f.first + 3));
    if (Math.abs(y[f.last + 1] - base[f.last + 1]) > 0.025) touched.add(f.channel);
  }
  assert.deepEqual([...touched].sort(), [0, 1, 2]);
});
