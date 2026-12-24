import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faceCoverage, headStrides, headSurface } from '../src/artworks/renderers/head/geometry.ts';

test('The head has a closed, consistently wound surface with finite normals at both poles', () => {
  const { vertices, indices } = headSurface((x, y) => 0.28 * Math.exp(-x * x - (y - 1.5) ** 2));
  const edges = new Map();
  assert(vertices.every(Number.isFinite));
  for (let i = 0; i < vertices.length; i += headStrides) {
    assert(Math.abs(Math.hypot(vertices[i + 3], vertices[i + 4], vertices[i + 5]) - 1) < 0.002);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const face = [indices[i], indices[i + 1], indices[i + 2]];
    assert.equal(new Set(face).size, 3);
    const lengths = face.map(index => index * headStrides);
    const [a, b, c] = lengths.map(at => vertices.slice(at, at + 3));
    const u = b.map((x, n) => x - a[n]), v = c.map((x, n) => x - a[n]);
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    assert(area > 1e-7);
    for (let j = 0; j < 3; j++) {
      const x = face[j], y = face[(j + 1) % 3];
      const k = Math.min(x, y) * 65536 + Math.max(x, y);
      const state = edges.get(k) ?? [0, 0];
      state[0]++;
      state[1] += x < y ? 1 : -1;
      edges.set(k, state);
    }
  }
  assert([...edges.values()].every(([incidence, winding]) => incidence === 2 && winding === 0));
  assert.equal(vertices.length / headStrides - edges.size + indices.length / 3, 2);
});

test('The mesh has posterior depth and the scalp is firmer than the side of the face', () => {
  const { vertices } = headSurface();
  let xMin = Infinity, xMax = -Infinity, zMin = Infinity, zMax = -Infinity;
  let scalp = 0, scalpCount = 0, cheek = 0, cheekCount = 0;
  for (let i = 0; i < vertices.length; i += headStrides) {
    const [x, y, z, , , , facing, , softness] = vertices.subarray(i, i + headStrides);
    xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
    zMin = Math.min(zMin, z); zMax = Math.max(zMax, z);
    if (y < -3.6) { scalp += softness; scalpCount++; }
    if (y > 2.4 && y < 3 && facing > 0.35 && facing < 0.67) { cheek += softness; cheekCount++; }
  }
  const aspect = (zMax - zMin) / (xMax - xMin);
  assert(aspect > 0.95 && aspect < 1.35);
  assert(scalp / scalpCount < cheek / cheekCount * 0.34);
  assert(faceCoverage(0, 0, 1) > 0.99);
  assert.equal(faceCoverage(0, 0, -1), 0);
  assert.equal(faceCoverage(0, -4, 1), 0);
});
