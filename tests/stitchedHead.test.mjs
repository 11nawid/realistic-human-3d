import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headSurface, headStrides as S } from '../src/artworks/renderers/head/geometry.ts';
import { bindExpression } from '../src/artworks/renderers/head/expression.ts';
import { irisRadius } from '../src/artworks/renderers/head/openings.ts';
import {
  nasalProbeRig,
  nasalProbeLimit,
  nasalProbeClearance,
  vestibularPoint,
  vestibularSection,
} from '../src/artworks/renderers/nasalProbe.ts';

const eye = () => ({
  cx: 2.01,
  cy: 0,
  half: 0.97,
  gazeX: 0,
  gazeY: 0,
  pupil: 0.34,
  brow: 0,
  upper: (t) => -0.33 * (1 - t * t),
  lower: (t) => 0.29 * (1 - t * t),
  lashes: [],
  sway: [],
});
function neutral() {
  const field = (n) => new Float32Array(576).fill(n);
  return {
    eyes: [eye(), eye()],
    aperture: () => 2,
    lids: [0, 0],
    wings: [0, 0],
    cheek: { depth: 0 },
    mouth: {
      lift: field(0),
      drop: field(0),
      top: field(3.5),
      bottom: field(3.62),
      arches: [],
      open: 0,
      jaw: 0,
      turn: 0,
      curl: 0,
      reach: 0,
    },
  };
}
const p = neutral();
const rig = bindExpression(headSurface(), p);
const { mesh, pockets } = rig;
const v = mesh.vertices;
const xyz = (i) => v.slice(i, i + 3);
const dist = (a, b) => Math.hypot(...a.map((x, k) => x - b[k]));

test('All five return surfaces share skin edges and close inside the head', () => {
  rig.apply(neutral());
  const edges = new Map(),
    used = new Set();
  for (let i = 0; i < mesh.skinIndices; i += 3) {
    const ids = mesh.indices.subarray(i, i + 3);
    const [a, b, c] = Array.from(ids, (n) => xyz(n * S));
    const u = b.map((x, j) => x - a[j]),
      w = c.map((x, j) => x - a[j]);
    const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
    assert(area > 1e-10, 'collapsed skin face ' + i / 3);
    for (let j = 0; j < 3; j++) {
      const l = ids[j],
        r = ids[(j + 1) % 3];
      used.add(l);
      const key = Math.min(l, r) * mesh.skinCount + Math.max(l, r);
      const mask = edges.get(key) ?? 0,
        bit = l < r ? 1 : 2;
      assert.equal(mask & bit, 0, 'duplicate directed edge');
      edges.set(key, mask | bit);
    }
  }
  assert([...edges.values()].every((mask) => mask === 3));
  assert.equal(used.size - edges.size + mesh.skinIndices / 3, 2);
  for (const region of [...pockets.eyes, ...pockets.nares, pockets.lips]) {
    assert(used.has(region.end / S));
    for (const { first } of region.rays) assert(used.has(first / S));
  }
});

test('The annular iris is behind the cornea and has no triangles across the pupil', () => {
  const pose = neutral();
  function measure() {
    rig.apply(pose);
    let cornea = -Infinity,
      iris = -Infinity,
      near = Infinity;
    for (let i = mesh.skinCount * S; i < v.length; i += S) {
      if (v[i] < 0) continue;
      const pitch = -0.062 * 1.48;
      const depth = Math.sin(pitch) * v[i + 1] + Math.cos(pitch) * (v[i + 2] - 2.513);
      if (v[i + 7] === -2) cornea = Math.max(cornea, depth);
      if (v[i + 7] === -5) {
        iris = Math.max(iris, depth);
        near = Math.min(
          near,
          Math.hypot(v[i] - 1.61403, Math.cos(pitch) * v[i + 1] - Math.sin(pitch) * (v[i + 2] - 2.513)),
        );
      }
    }
    assert(cornea - iris > 0.085);
    return near;
  }
  const first = measure();
  pose.eyes[0].pupil = 0.53;
  assert(Math.abs(first - 0.34 * irisRadius) < 1e-5);
  assert(Math.abs(measure() - 0.53 * irisRadius) < 1e-5);
  pose.eyes[0].upper = pose.eyes[0].lower = () => 0;
  pose.lids[0] = 1;
  rig.apply(pose);
  const { rays, step } = pockets.eyes[0];
  for (let j = 1; j < rays.length / 2; j++) {
    const a = rays[j].first + 16 * step,
      b = rays[rays.length - j].first + 16 * step;
    assert(Math.abs(v[a + 1] - v[b + 1]) < 1e-5);
    if (Math.abs(v[a] - 1.61403) < 0.09) assert(v[a + 2] > 3.22 && v[b + 2] > 3.22);
  }
});

test('Both actual nasal linings match the solver and relax after loaded contact', () => {
  for (const [index, side] of [1, -1].entries()) {
    const pose = neutral(),
      probe = nasalProbeRig(side, 0.4, -0.52);
    const travel = nasalProbeLimit(probe);
    const { rays, step, end } = pockets.nares[index];
    pose.probe = { rig: probe, travel, load: 0, touch: nasalProbeClearance(probe, travel) };
    rig.apply(pose);
    const rim = rays.map((ray) => xyz(ray.first + 11 * step));
    const { rx, ry } = vestibularSection(side, 0);
    rays.forEach(({ x, y }, k) => assert(dist(rim[k], vestibularPoint(side, rx * x * side, ry * y, 0)) < 1e-5));
    assert(v[end + 2] < 3.66);
    const row = Math.max(0, Math.round(20 * (pose.probe.touch.depth / probe.back) ** (1 / 1.42)));
    const sample = () => rays.map((ray) => xyz(ray.first + (11 + row) * step));
    const before = sample();
    pose.probe.load = 0.9;
    rig.apply(pose);
    assert(sample().some((pt, j) => dist(pt, before[j]) > 0.001));
    pose.probe = undefined;
    rig.apply(pose);
    assert.deepEqual(sample(), before);
  }
});

test('Opening separates the stitched lip margins while preserving a continuous inner vault', () => {
  const pose = neutral();
  const { rays, step, end } = pockets.lips;
  const gap = () =>
    v[rays[rays.length / 4].first + 25 * step + 1] - v[rays[(3 * rays.length) / 4].first + 25 * step + 1];
  rig.apply(pose);
  assert(gap() > 0 && gap() < 0.13);
  pose.mouth.top.fill(3.13);
  pose.mouth.bottom.fill(4.62);
  pose.mouth.jaw = pose.mouth.open = 1;
  rig.apply(pose);
  assert(gap() > 1.1);
  for (const { first } of rays) assert(v[first + 25 * step + 2] > v[end + 2] + 1.95);
  assert(v.every(Number.isFinite));
});

test('Lash and brow tips flex independently while the roots follow the posed surface', () => {
  const pose = neutral();
  const right = pose.eyes[0];
  right.lashes = [{ nx: 0.12, lenScale: 0.24, curl: 0.93, seed2: 0.39, baseSpread: 0.03 }];
  right.lowerLashes = [{ nx: 0.24, lenScale: 0.14, curl: 0.81, seed2: 0.34, spread: 0.12, clumpBias: 0 }];
  right.sway = new Float32Array(1);
  right.lowerSway = new Float32Array(1);
  right.browSway = new Float32Array(420);
  const moving = bindExpression(headSurface(), pose);
  const data = moving.mesh.vertices;
  const snapshot = () => {
    moving.apply(pose);
    const roots = [],
      tips = [];
    for (let i = moving.mesh.pickVertices * S; i < data.length; i += S) {
      if (Math.abs(data[i + 7] + 1.15) > 0.0001 || data[i] < 0) continue;
      if (data[i + 10] === 0) roots.push(data.slice(i, i + 3));
      if (data[i + 10] === 1) tips.push(data.slice(i, i + 3));
    }
    return { roots, tips };
  };
  const base = snapshot();
  right.sway[0] = 0.14;
  right.lowerSway[0] = -0.11;
  right.browSway.fill(-0.036);
  const bent = snapshot();
  assert(bent.tips.length > 600);
  assert.deepEqual(bent.roots, base.roots);
  assert(bent.tips.every((tip, i) => dist(tip, base.tips[i]) > 0.005));
  right.brow = -0.08;
  right.upper = () => -0.095;
  right.lower = () => 0.08;
  const moved = snapshot();
  assert(moved.roots.slice(0, 8).every((root, i) => dist(root, base.roots[i]) > 0.1));
  assert(moved.roots.slice(8).some((root, i) => dist(root, base.roots[i + 8]) > 0.02));
});

test('Resting lip rolls have soft borders and a relaxed, almost level line', () => {
  const pose = neutral();
  rig.apply(pose);
  const { rays, step } = pockets.lips;
  const axis = rays.filter(r => Math.abs(r.x) < 0.1);
  const above = axis.find(r => r.y < -0.95);
  const below = axis.find(r => r.y > 0.95);
  assert(above && below);
  const lip = (ray, row, channel) => v[ray.first + row * step + channel];
  // Compare the two real shape rails, not painted color boundaries.
  const upperHeight = lip(above, 25, 1) - lip(above, 11, 1);
  const lowerHeight = lip(below, 11, 1) - lip(below, 25, 1);
  assert(lowerHeight > 1.20 * upperHeight);
  // The end of the skin roll and start of lip pigment must follow
  // almost the same slope rather than producing a raised white rim.
  for (const ray of rays.filter(r => r.y < -0.92)) {
    const slope = (a, b) => Math.atan2(lip(ray, b, 2) - lip(ray, a, 2),
      Math.hypot(lip(ray, b, 1) - lip(ray, a, 1), lip(ray, b, 0) - lip(ray, a, 0)));
    assert(Math.abs(slope(10, 11) - slope(11, 12)) < 0.42);
  }
  const centralSeam = (lip(above, 25, 1) + lip(below, 25, 1)) * 0.5;
  for (const ray of rays.filter(r => Math.abs(r.x) > 0.995)) {
    assert(Math.abs(lip(ray, 25, 1) - centralSeam) < 0.06);
  }
  for (const ray of [above, below]) {
    assert(lip(ray, 11, 13) === 0);
    assert(lip(ray, 12, 13) < 0.13);
    assert(lip(ray, 21, 13) > 0.9);
  }
});
