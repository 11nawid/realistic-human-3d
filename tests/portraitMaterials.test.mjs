import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bakeComplexion, pigmentSize } from '../src/artworks/renderers/head/complexion.ts';
import { headStrides, headSurface } from '../src/artworks/renderers/head/geometry.ts';
import { openings } from '../src/artworks/renderers/head/openings.ts';
import { nostrilAxis } from '../src/artworks/renderers/nasalProbe.ts';

test('Pigment stays identical across renderer changes and varies across the cheekbones', () => {
  const atlas = bakeComplexion();
  assert.equal(atlas.length, pigmentSize ** 2 * 4);
  assert(atlas.every((value, i) => i % 4 !== 3 || value === 255));
  const other = bakeComplexion();
  assert(atlas.every((value, i) => value === other[i]));
  const sample = (x, y) => {
    const row = Math.floor((y + 2.5) * pigmentSize / 8);
    const col = Math.floor((x + 4) * pigmentSize / 8);
    const start = 4 * (row * pigmentSize + col);
    return atlas.slice(start, start + 3);
  };
  const [r, g, b] = sample(2, 1.3);
  assert(r > g && g > b);
  assert(g < sample(0, -1.9)[1]);
  assert(Array.from({ length: 100 }, (_, i) => sample(1 + i / 100, 1)[0])
    .some((value, i) => value !== sample(-1 - i / 100, 1)[0]));
});

test('The reshaped nostrils still map to the interactive aperture on both sides', () => {
  const skin = headSurface();
  const pockets = openings(skin);
  const vertices = new Float32Array(pockets.count * headStrides);
  vertices.set(skin.vertices);
  const eye = { cx: 2.01, cy: 0, half: 0.97, gazeX: 0, gazeY: 0, brow: 0,
    upper: t => -0.3 * (1 - t * t), lower: t => 0.25 * (1 - t * t) };
  pockets.update(vertices, { eyes: [eye, eye], mouth: { open: 0 }, cheek: { depth: 0 } });
  for (const { rays, step } of pockets.nares) {
    for (const { first } of rays) {
      const rim = first + 11 * step;
      const axis = nostrilAxis(vertices[rim + 10] / 1.31);
      const height = (vertices[rim + 11] - axis.center) / axis.radius;
      assert(Math.abs(Math.hypot(axis.u, height) - 1) < 0.00001);
    }
  }
});
