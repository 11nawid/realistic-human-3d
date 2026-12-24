import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeComplexion, pigmentSize, baseSkin } from '../src/artworks/renderers/head/complexion.ts';
import { headSurface, headStrides, rings, sides } from '../src/artworks/renderers/head/geometry.ts';

test('Refined complexion remains warm and varied, with asymmetric localized pigment', () => {
  const atlas = bakeComplexion();
  const sample = (x, y) => {
    const i = Math.floor((x + 4) * pigmentSize / 8);
    const j = Math.floor((y + 2.5) * pigmentSize / 8);
    return atlas.subarray((j * pigmentSize + i) * 4, (j * pigmentSize + i) * 4 + 3);
  };
  let average = [0, 0, 0], count = 0, asymmetry = 0;
  const values = new Set();
  for (let y = 0.65; y < 1.75; y += 0.02) {
    for (let x = 0.6; x < 2.6; x += 0.02) {
      const p = sample(x,y), q = sample(-x,y);
      for (let d = 0; d < 3; d++) average[d] += p[d] + q[d];
      asymmetry += Math.abs(p[0]-q[0]);
      values.add(p[0]); values.add(q[0]);
      count++;
    }
  }
  average = average.map(v => v / (2 * count));
  assert(average[0] > average[1] && average[1] > average[2]);
  assert(average.every((v, i) => Math.abs(v - baseSkin[i]) < 22));
  assert(asymmetry / count > 1 && asymmetry / count < 20);
  assert(values.size > 20);
});

test('Cheek relief is measurably non-mirrored without large landmark distortion', () => {
  const { vertices } = headSurface();
  let count = 0, visibleAsymmetry = 0;
  const at = (row, side) => (1 + (row - 1) * sides + side) * headStrides;
  for (let row = 1; row < rings; row++) for (let side = 1; side < sides / 2; side++) {
    const i = at(row, side), j = at(row, sides - side);
    const x = vertices[i], y = vertices[i+1];
    if (x < 1.15 || x > 2.45 || y < 0.9 || y > 3.2 || vertices[i+6] < 0.65) continue;
    const depthDifference = Math.abs(vertices[i+2] - vertices[j+2]);
    assert(depthDifference < 0.12);
    if (depthDifference > 0.009) visibleAsymmetry++;
    count++;
  }
  assert(count > 100 && visibleAsymmetry / count > 0.25);
});
