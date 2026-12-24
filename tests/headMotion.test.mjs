import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headSurface, headStrides, faceCoordinates } from '../src/artworks/renderers/head/geometry.ts';
import { bindExpression } from '../src/artworks/renderers/head/expression.ts';

const skin = headSurface();
const at = (v, u, y) => {
  let index = -1,
    best = Infinity;
  for (let i = 0; i < v.length; i += headStrides) {
    if (v[i + 6] < 0.5 || v[i + 7] < 0) continue;
    const d = (v[i + 10] - u) ** 2 + (v[i + 11] - y) ** 2;
    if (d < best) {
      best = d;
      index = i;
    }
  }
  assert(index >= 0);
  return index;
};
const eye = () => ({
  cx: 2.01,
  cy: 0,
  half: 0.98,
  gazeX: 0,
  gazeY: 0,
  pupil: 0.34,
  brow: 0,
  upper: (t) => -0.32 * (1 - t * t),
  lower: (t) => 0.27 * (1 - t * t),
  lashes: [],
});
const row = (value) => new Float32Array(576).fill(value);
const pose = () => ({
  eyes: [eye(), eye()],
  aperture: () => 2,
  mouth: {
    lift: row(0),
    drop: row(0),
    top: row(3.5),
    bottom: row(3.66),
    open: 0,
    reach: 0,
    jaw: 0,
    turn: 0,
    curl: 0,
    arches: [],
  },
  lids: [0, 0],
  wings: [0, 0],
  cheek: { depth: 0 },
});

test('Landmarks separate the brow, radix, tip, lips, chin and posterior base in depth', () => {
  const v = skin.vertices;
  const z = (y) => v[at(v, 0, y) + 2];
  assert(z(-0.95) > z(0) && z(1.93) - z(0) > 0.8);
  assert(z(1.93) > z(3.3) + 0.45 && z(3.3) > z(3.9) && z(3.9) > z(5));
  assert(z(5) > z(4.43) + 0.08);
  const orbital = at(v, 2.01, 0);
  assert(v[orbital] > 1.5 && v[orbital] < 1.7);
  assert(v[orbital + 2] < z(0) - 0.22);
  assert(Math.abs(faceCoordinates(v[orbital], v[orbital + 1])[0] - v[orbital + 10]) < 0.001);
  let back = -Infinity,
    base = -Infinity;
  for (let i = 0; i < v.length; i += headStrides) {
    if (v[i + 2] < -5) back = Math.max(back, v[i + 1]);
    if (v[i + 2] < -1.5) base = Math.max(base, v[i + 1]);
  }
  assert(base > back + 1.5 && base < 4.4);
});

test('The two eyeballs rotate independently and lids cover their corneas during a blink', () => {
  const p = pose(),
    rig = bindExpression(skin, p);
  rig.apply(p);
  const { vertices: v, indices } = rig.mesh;
  const center = at(skin.vertices, 2.01, 0);
  const pupils = [1, -1].map((sign) => {
    for (let i = skin.vertices.length; i < v.length; i += headStrides) {
      if (v[i + 7] === -2 && Math.sign(v[i]) === sign) return i;
    }
    assert.fail('missing corneal surface');
  });
  const [a, b] = pupils;
  const x = v[a],
    other = v[b];
  assert(v[a + 2] > v[center + 2]);
  p.eyes[0].gazeX = 0.8;
  p.eyes[0].upper = p.eyes[0].lower = () => 0;
  p.lids[0] = 1;
  rig.apply(p);
  assert(v[a] > x + 0.1 && v[b] === other);
  assert(v[center + 2] > v[a + 2]);
  assert(v.every(Number.isFinite));
  assert(indices.some((id) => id > 65535) && indices.every((id) => id < v.length / headStrides));
});

test('Opening the mouth retracts the lip margins, drops the jaw and leaves the cranial vault still', () => {
  const p = pose(),
    rig = bindExpression(skin, p);
  rig.apply(p);
  const v = rig.mesh.vertices,
    old = v.slice();
  const lip = at(skin.vertices, 0, 3.83),
    forehead = at(skin.vertices, 0, -2);
  const chin = skin.vertices.length - headStrides;
  p.mouth.open = p.mouth.jaw = 1;
  p.mouth.top.fill(3.12);
  p.mouth.bottom.fill(4.58);
  p.mouth.drop.fill(0.92);
  rig.apply(p);
  assert(v[lip + 2] < old[lip + 2] - 0.75);
  assert(v[chin + 1] > old[chin + 1] + 0.1);
  assert.deepEqual(v.subarray(forehead, forehead + 3), old.subarray(forehead, forehead + 3));
  rig.apply(pose());
  assert.deepEqual(v, old);
});
