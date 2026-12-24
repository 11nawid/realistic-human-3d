import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPbdClothState,
  FABRIC_PARAMS,
  projectPointOutsideCapsule,
  recomputeClothGridNormals,
  stepPbdClothMesh,
} from './clothSolver';

function makeHangingGrid(rows = 10, cols = 6, width = 0.25, height = 0.45, wrapCols = false) {
  const count = rows * cols;
  const base = new Float32Array(count * 3);
  const offsets = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const hemWeights = new Float32Array(count);

  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1); // 0 = bottom free hem, 1 = top pinned shoulder row
    const y = 0.20 + v * height;
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const i3 = idx * 3;
      if (wrapCols) {
        const theta = (c / (cols - 1)) * Math.PI * 2;
        base[i3] = Math.sin(theta) * (width * 0.5);
        base[i3 + 1] = y;
        base[i3 + 2] = Math.cos(theta) * (width * 0.5);
      } else {
        base[i3] = (c / (cols - 1) - 0.5) * width;
        base[i3 + 1] = y;
        base[i3 + 2] = 0;
      }
      hemWeights[idx] = r === rows - 1 ? 0 : Math.pow(1 - v, 1.25);
    }
  }
  return { base, offsets, velocities, hemWeights, rows, cols };
}

test('PBD cloth settles calmly under gravity with zero fake idle floating drift', () => {
  const g = makeHangingGrid(10, 6, 0.24, 0.42, false);
  const state = buildPbdClothState(g.base, g.hemWeights, g.rows, g.cols, false);
  const params = FABRIC_PARAMS.chiffon;

  for (let f = 0; f < 180; f++) {
    stepPbdClothMesh(
      state,
      g.base,
      g.offsets,
      g.velocities,
      params,
      1 / 60,
      () => [0, 0, 0],
      (_i, x, y, z) => [x, Math.max(0.01, y), z]
    );
  }

  // Top pinned row stays locked strictly at base
  const topStart = (g.rows - 1) * g.cols * 3;
  for (let c = 0; c < g.cols; c++) {
    const i3 = topStart + c * 3;
    assert.equal(g.offsets[i3], 0);
    assert.equal(g.offsets[i3 + 1], 0);
    assert.equal(g.offsets[i3 + 2], 0);
  }

  // Bottom hem sags slightly downward (<= 0, grounded by gravity!) and has ZERO sideways floating drift
  assert.ok(g.offsets[1] <= 0.0001, `expected downward gravity sag, got dy=${g.offsets[1]}`);
  assert.ok(Math.abs(g.offsets[0]) < 1e-4, `expected zero sideways idle float, got dx=${g.offsets[0]}`);
  assert.ok(Math.abs(g.offsets[2]) < 1e-4, `expected zero depth idle float, got dz=${g.offsets[2]}`);

  // Velocities fully damped to stillness
  assert.ok(Math.abs(g.velocities[1]) < 0.01, `expected hem settled, got vy=${g.velocities[1]}`);
});

test('PBD structural constraints preserve edge lengths without rubber explosion', () => {
  const g = makeHangingGrid(8, 5, 0.20, 0.36, false);
  const state = buildPbdClothState(g.base, g.hemWeights, g.rows, g.cols, false);
  const params = FABRIC_PARAMS.silk;

  // Give strong forward acceleration impulse then let constraints hold fabric integrity
  for (let f = 0; f < 45; f++) {
    stepPbdClothMesh(
      state,
      g.base,
      g.offsets,
      g.velocities,
      params,
      1 / 60,
      (i) => [0, 0, g.hemWeights[i] * -12],
      (_i, x, y, z) => [x, Math.max(0.01, y), z]
    );
  }

  // Bottom hem trails backward (-Z) smoothly under inertia
  assert.ok(g.offsets[2] < -0.005, `expected inertial lag in -Z, got dz=${g.offsets[2]}`);

  // All structural edge lengths stay within 20% of rest length
  for (let i = 0; i < state.structA.length; i++) {
    const a = state.structA[i];
    const b = state.structB[i];
    const r0 = state.structRest[i];
    const r1 = Math.hypot(
      state.curX[b] - state.curX[a],
      state.curY[b] - state.curY[a],
      state.curZ[b] - state.curZ[a]
    );
    assert.ok(
      Number.isFinite(r1) && r1 > r0 * 0.8 && r1 < r0 * 1.2,
      `edge ${i} stretched abnormally: rest=${r0}, cur=${r1}`
    );
  }
});

test('PBD wrapped cylindrical seam stays glued together and clamps to floor with damping', () => {
  const g = makeHangingGrid(8, 9, 0.18, 0.28, true);
  // Shift base close to floor to verify floor contact
  for (let i = 0; i < g.base.length; i += 3) {
    g.base[i + 1] -= 0.22;
  }
  const state = buildPbdClothState(g.base, g.hemWeights, g.rows, g.cols, true);
  const params = FABRIC_PARAMS.georgette;

  for (let f = 0; f < 30; f++) {
    stepPbdClothMesh(
      state,
      g.base,
      g.offsets,
      g.velocities,
      params,
      1 / 60,
      (i) => [g.hemWeights[i] * 8, -2, 0],
      (_i, x, y, z) => [x, Math.max(0.01, y), z]
    );
  }

  for (let r = 0; r < g.rows; r++) {
    const i0 = r * g.cols;
    const iL = r * g.cols + (g.cols - 1);
    assert.ok(Math.abs(state.curX[i0] - state.curX[iL]) < 1e-6);
    assert.ok(Math.abs(state.curY[i0] - state.curY[iL]) < 1e-6);
    assert.ok(Math.abs(state.curZ[i0] - state.curZ[iL]) < 1e-6);
  }

  for (let i = 0; i < g.rows * g.cols; i++) {
    assert.ok(state.curY[i] >= 0.01 - 1e-6, `vertex ${i} sank below floor: y=${state.curY[i]}`);
  }
});

test('projectPointOutsideCapsule and recomputeClothGridNormals produce valid unit output', () => {
  const [px, py, pz, hit] = projectPointOutsideCapsule(
    0.01,
    1.0,
    0.0,
    { ax: 0, ay: 1.2, az: 0, bx: 0, by: 0.8, bz: 0, rA: 0.05, rB: 0.05 },
    0.006
  );
  assert.equal(hit, true);
  assert.ok(Math.hypot(px, py - 1.0, pz) >= 0.056 - 1e-5);

  const g = makeHangingGrid(5, 5, 0.2, 0.2, false);
  const state = buildPbdClothState(g.base, g.hemWeights, g.rows, g.cols, false);
  const normals = new Float32Array(g.base.length);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  // Slightly bulge center vertex forward
  g.base[(2 * 5 + 2) * 3 + 2] = 0.04;
  recomputeClothGridNormals(g.base, normals, state);

  for (let i = 0; i < g.rows * g.cols; i++) {
    const i3 = i * 3;
    const len = Math.hypot(normals[i3], normals[i3 + 1], normals[i3 + 2]);
    assert.ok(Math.abs(len - 1) < 1e-4, `expected unit normal at ${i}, got len=${len}`);
  }
});
