import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contactPatch } from '../src/artworks/renderers/skin/contact.ts';
import { createCheekField } from '../src/artworks/renderers/skin/cheekField.ts';
import { skinMask, skinProfile } from '../src/artworks/renderers/skin/anatomy.ts';

function settle(patch, x, y, count = 80, dt = 1 / 60) {
  for (let i = 0; i < count; i++) patch.step(dt, x, y, true);
  return { ...patch.pose };
}

test('Hover has no pressure; a held cheek responds more than a bone-supported forehead', () => {
  const patch = contactPatch();
  assert.equal(settle(patch, 2.15, 2.90).depth, 0);
  patch.start(2.15, 2.9);
  const cheek = settle(patch, 2.15, 2.90).depth;
  patch.start(0, -1.65);
  const forehead = settle(patch, 0, -1.65).depth;
  assert(cheek > 0.11 && cheek < 0.22);
  assert(forehead > 0 && forehead < cheek * 0.47);
});

test('Dragging strains the local patch and release relaxes without overshoot', () => {
  const patch = contactPatch();
  patch.start(-2.15, 2.90);
  const grip = settle(patch, -2.02, 2.80);
  assert(grip.sx > 0.05 && grip.sy < -0.025);
  patch.end();
  let lastDepth = grip.depth;
  for (let i = 0; i < 60; i++) {
    const pose = patch.step(1 / 60, -2.02, 2.80, true);
    assert(pose.depth >= 0 && pose.depth - lastDepth < 0.002);
    lastDepth = pose.depth;
  }
  assert(lastDepth < 0.007);
  assert(Math.abs(patch.pose.sx) + Math.abs(patch.pose.sy) < 0.002);
});

test('The mask anchors the features and outline while the cheeks remain mobile', () => {
  for (const [x, y] of [[0.60, 2.10], [2.01, 0], [0, 3.65], [4, 1.2], [0.05, 5.61]]) {
    assert(skinMask(x, y, true) < 0.03, `Unpinned feature at ${x}, ${y}`);
  }
  for (const x of [-2.24, 2.24]) assert(skinMask(x, 2.75, true) > 0.90);
  assert.notEqual(skinProfile(-2.24, 1.80).relief, skinProfile(2.24, 1.80).relief);
});

test('Leaving the contact region does not drag the pad through the nose or destabilize the spring', () => {
  const patch = contactPatch();
  patch.start(2.12, 2.1);
  const loaded = settle(patch, 2.12, 2.1);
  assert(loaded.depth > 0.08);
  const drift = settle(patch, 0.65, 2.1, 30, 0.05);
  assert.equal(drift.x, loaded.x);
  assert(drift.depth < loaded.depth * 0.05);
  assert(Math.abs(drift.sx) < 0.001);
});

test('Pen pressure and two-finger pinching remain bounded on both cheeks', () => {
  for (const side of [-1, 1]) {
    const x = side * 2.23, y = 2.93;
    const patch = contactPatch();
    patch.start(x, y);
    for (let i = 0; i < 90; i++) patch.step(1 / 60, x, y, true, 0.25);
    const light = patch.pose.depth;
    for (let i = 0; i < 90; i++) patch.step(1 / 60, x, y, true, 0.90);
    assert(light > 0.02 && patch.pose.depth > light * 2.7 && patch.pose.depth < 0.22);
    for (let i = 0; i < 45; i++) {
      patch.step(1 / 60, x, y, true, 0.90, false, { x: x + side * 0.42, y: y - 0.12 });
    }
    assert(patch.pose.pinch > 0.95);
    assert(Math.abs(patch.pose.span - Math.hypot(0.42, 0.12) / 2) < 0.012);
    for (let i = 0; i < 60; i++) {
      patch.step(1 / 60, x, y, true, 0.90, false, { x: -x, y });
    }
    assert(patch.pose.pinch < 0.01);
    assert.equal(Math.sign(patch.pose.x), side);
    patch.end();
    assert(settle(patch, x, y, 145).depth < 0.001);
  }
});

test('The rendered contact field moves and relights one cheek while pinning facial features', () => {
  const columns = 96, rows = 105, density = 144, top = -2.75;
  const height = new Float32Array(columns * rows);
  const gain = new Float32Array(columns * rows).fill(0.85);
  const field = createCheekField(1152, 1260, density, top, true, { height, gain });
  const patch = contactPatch();
  const zeroLife = [0, 0, 0, 0], zeroTone = [0, 0];
  const read = (x, y) => {
    const i = Math.floor((x + 4) * 12), j = Math.floor((y - top) * 12);
    return [...field.rgba.slice((j * columns + i) * 4, (j * columns + i + 1) * 4)];
  };
  field.update(patch.pose, zeroLife, zeroTone);
  assert.deepEqual(read(2.2, 2.9).slice(0, 3), [128, 128, 128]);

  for (const side of [-1, 1]) {
    patch.start(side * 2.2, 2.9);
    for (let i = 0; i < 90; i++) patch.step(1 / 60, side * 2.34, 2.82, true, 1, true);
    field.update(patch.pose, zeroLife, zeroTone);
    assert.notEqual(read(side * 2.27, 2.85)[0], 128);
    assert.notEqual(read(side * 2.27, 2.85)[2], 128);
    assert.deepEqual(read(-side * 2.2, 2.9).slice(0, 3), [128, 128, 128]);
    for (const [x, y] of [[0.55, 1.8], [side * 2, 0.24], [0.7, 3.7]]) {
      assert.deepEqual(read(x, y), [128, 128, 128, 0]);
    }
    patch.end();
    for (let i = 0; i < 175; i++) patch.step(1 / 60, side * 2.34, 2.82, true);
    field.update(patch.pose, zeroLife, zeroTone);
    assert.deepEqual(read(side * 2.27, 2.85).slice(0, 3), [128, 128, 128]);
  }
});
