import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nasalProbeClearance, nasalProbeLimit, nasalProbeRig, nasalProbeStep } from '../src/artworks/renderers/nasalProbe.ts';

test('Axial sweep stops at the first wall for both nostrils', () => {
  for (const side of [-1, 1]) {
    for (const aim of [-0.65, -0.3, 0, 0.3, 0.65]) {
      for (const height of [-0.70, -0.45, 0, 0.45, 0.70]) {
        const rig = nasalProbeRig(side, aim, height);
        const limit = nasalProbeLimit(rig);
        assert(limit > 0 && limit < rig.back);
        for (let i = 0; i <= 28; i++) {
          const { gap } = nasalProbeClearance(rig, limit * i / 28);
          assert(gap >= -1e-7, `unsafe pose ${side},${aim},${height},${i}: ${gap}`);
        }
        assert(nasalProbeClearance(rig, Math.min(rig.back, limit + 0.001)).gap < 0);
      }
    }
  }
});

test('Floor and roof contact push in opposite directions, and the two sides are not mirrored', () => {
  const floorRig = nasalProbeRig(-1, 0, 0.62);
  const roofRig = nasalProbeRig(-1, 0, -0.62);
  const floor = nasalProbeClearance(floorRig, nasalProbeLimit(floorRig));
  const roof = nasalProbeClearance(roofRig, nasalProbeLimit(roofRig));
  assert(floor.ny > 0.4);
  assert(roof.ny < -0.4);
  const left = nasalProbeLimit(nasalProbeRig(-1, 0, 0));
  const right = nasalProbeLimit(nasalProbeRig(1, 0, 0));
  assert(Math.abs(left - right) > 0.01);
});

test('Sudden full insertion, held contact and withdrawal remain bounded', () => {
  for (const side of [-1, 1]) {
    const rig = nasalProbeRig(side, 0, 0);
    const limit = nasalProbeLimit(rig);
    let position = 0, pressure = 0;
    for (let i = 0; i < 120; i++) {
      const step = nasalProbeStep(rig, limit, position, 1.22, i % 3 ? 1 / 60 : 0.05);
      assert(step.next >= position && step.next <= limit && step.touch.gap >= -1e-7);
      position = step.next;
      pressure = step.pressure;
    }
    assert.equal(position, limit);
    assert(pressure > 0.25 && pressure <= 1);
    for (let i = 0; i < 75; i++) {
      const step = nasalProbeStep(rig, limit, position, 0, 1 / 60);
      assert(step.next <= position && step.touch.gap >= -1e-7);
      position = step.next;
      pressure = step.pressure;
    }
    assert.equal(position, 0);
    assert.equal(pressure, 0);
  }
});