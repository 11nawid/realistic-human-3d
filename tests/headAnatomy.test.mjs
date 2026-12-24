import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headSurface, headStrides, headTop, headBottom } from '../src/artworks/renderers/head/geometry.ts';

const { vertices } = headSurface();
const count = vertices.length / headStrides;
const points = Array.from({ length: count }, (_, i) => vertices.subarray(i * headStrides, (i + 1) * headStrides));

const extent = (axis, slice, center, tolerance, max = true) => {
  let edge = max ? -Infinity : Infinity;
  for (const p of points) if (Math.abs(p[slice] - center) <= tolerance) {
    edge = max ? Math.max(edge,p[axis]) : Math.min(edge,p[axis]);
  }
  return edge;
};

test('The orbital, cranial, and mandibular silhouettes vary by region, not as a sphere', () => {
  const eyeLine = extent(0, 1, 0, 0.12);
  const malar = extent(0, 1, 0.85, 0.12);
  const crown = extent(0, 1, -4.45, 0.12);
  const jawAngle = extent(0, 1, 3.84, 0.12);
  const chin = extent(0, 1, 5.18, 0.12);
  assert(headTop < -5 && headBottom > 5.5);
  assert(crown < eyeLine * 0.84 && malar > eyeLine);
  assert(jawAngle > chin * 1.4 && jawAngle < malar * 0.90);
  const base = (z) => extent(1, 2, z, 0.10);
  assert(base(-1) - base(-3) > 1.12);
  assert(base(2) - base(-1) > 1.45);
  assert(base(-4) < 2.0);
});
