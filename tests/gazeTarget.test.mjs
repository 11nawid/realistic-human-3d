import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gazeTarget } from '../src/artworks/renderers/head/gazeTarget.ts';
import { headPivot } from '../src/artworks/renderers/head/geometry.ts';
import { centerZ, radius } from '../src/artworks/renderers/head/openings.ts';

const front = { centerX: 640, centerY: 360, fit: 60, yawCos: 1, yawSin: 0, pitchCos: 1, pitchSin: 0 };
test('Off-face points still produce smooth, bounded binocular targets', () => {
  const neutralY = front.centerY - front.fit * headPivot.y;
  const at = (x, y = neutralY) => gazeTarget({ x, y, active: true }, front);
  assert.deepEqual(at(640), { x: 0, y: 0 });
  assert(at(1240).x > at(1050).x && at(1050).x > at(860).x);
  assert(at(50).x < at(230).x && at(50).x > -1);
  assert(at(1060, 20).y < at(1060, 120).y);
  assert(at(1060, 710).y > 0.5);
  assert(undefined === gazeTarget({ x: 1200, y: 620, active: false }, front));
});
test('The gaze origin follows the eyes as the portrait orbits and rescales', () => {
  const view = { ...front, yawCos: Math.cos(0.78), yawSin: Math.sin(0.78),
    pitchCos: Math.cos(0.32), pitchSin: Math.sin(0.32), fit: 84, centerX: 430 };
  const z = centerZ + radius - headPivot.z;
  const x = view.centerX + view.fit * view.yawSin * z;
  const y = view.centerY - view.fit * (view.pitchCos * headPivot.y + view.pitchSin * view.yawCos * z);
  const neutral = gazeTarget({ x, y, active: true }, view);
  assert(Math.abs(neutral.x) < 1e-10 && Math.abs(neutral.y) < 1e-10);
  const rightAbove = gazeTarget({ x: x + 350, y: y - 150, active: true }, view);
  assert(rightAbove.x > 0.5 && rightAbove.y < -0.4);
});
