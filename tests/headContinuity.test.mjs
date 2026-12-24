import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headSurface, headStrides as S, rings, sides } from '../src/artworks/renderers/head/geometry.ts';
import { openings } from '../src/artworks/renderers/head/openings.ts';

const shell = headSurface();
const pockets = openings(shell);
const vertices = new Float32Array(pockets.count * S);
vertices.set(shell.vertices);
pockets.auricles(vertices);

test('Transverse sections do not dip inside either mandibular edge', () => {
  // Cut through the actual surface at fixed depths. Comparing cage rows
  // directly mixes points on the face with points far behind the jaw.
  const sample = (col, depth) => {
    const v = shell.vertices;
    for (let row = 106; row < rings - 1; row++) {
      const a = (1 + (row - 1) * sides + col) * S;
      const b = a + sides * S;
      if (v[a + 2] > depth || v[b + 2] <= depth) continue;
      const t = (depth - v[a + 2]) / (v[b + 2] - v[a + 2]);
      return v[a + 1] + t * (v[b + 1] - v[a + 1]);
    }
    assert.fail('Missing section at ' + depth);
  };
  for (const sign of [-1, 1]) {
    for (const depth of [-1, -0.5, 0, 0.5, 1, 1.5]) {
      let minimum = Infinity;
      for (let c = 0; c <= 36; c++) {
        const y = sample(sides / 2 + sign * c, depth);
        minimum = Math.min(minimum, y);
        assert(y - minimum < 0.085, 'Interior shelf at depth ' + depth);
      }
    }
  }
});

test('The upper and lower helix turn around a thick, rounded edge', () => {
  for (const { rays, step } of pockets.ears) {
    for (const sign of [-1, 1]) {
      const crest = rays.reduce((a, b) =>
        sign * vertices[a.first + 10 * step + 1] > sign * vertices[b.first + 10 * step + 1] ? a : b);
      const mid = crest.first + 10 * step;
      const x = j => Math.abs(vertices[mid + j * step]);
      assert(x(1) - x(-1) > 0.10);
      assert(x(-1) < x(0) && x(0) < x(1));
      for (const j of [-1, 1]) {
        assert(sign * (vertices[mid + 1] - vertices[mid + 1 + j * step]) > 0.01);
      }
    }
  }
});

test('The cheek carries the neighboring mouth corner and releases without drift', () => {
  const pose = { eyes: [], mouth: { open: 0 }, cheekLift: [0, 0], cheek: { depth: 0 } };
  const { rays, step } = pockets.lips;
  function corners() {
    pockets.update(vertices, pose);
    return [0, rays.length / 2].map(i => vertices[rays[i].first + 25 * step + 1]);
  }
  const rest = corners();
  pose.cheekLift[0] = 0.08;
  const raised = corners();
  assert(raised[0] < rest[0] - 0.025);
  assert.equal(raised[1], rest[1]);
  pose.cheekLift[0] = 0;
  pose.cheek = { x: -1.8, y: 3.4, depth: 0.09, pinch: 0, sx: 0.02, sy: 0.10 };
  const pulled = corners();
  assert(pulled[1] > rest[1] + 0.02);
  assert(Math.abs(pulled[0] - rest[0]) < 0.001);
  pose.cheek.depth = 0;
  assert.deepEqual(corners(), rest);
});
