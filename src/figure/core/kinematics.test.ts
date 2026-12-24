import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addPoseOffset,
  clampPose,
  createRestPose,
  createZeroPose,
  dampPose,
  FINGER_NAMES,
  HAND_GESTURES,
  JOINT_LIMITS,
  mirrorPoseFromSide,
  sampleHandsShowcasePose,
  samplePresetPose,
  sampleWalkPose,
} from './kinematics';
import type { CharacterPose } from './types';

function assertPoseFiniteAndClamped(pose: CharacterPose) {
  const numKeys = [
    'pelvisY', 'pelvisX', 'pelvisZ', 'pelvisPitch', 'pelvisYaw', 'pelvisRoll',
    'spinePitch', 'spineYaw', 'spineRoll',
    'chestPitch', 'chestYaw', 'chestRoll',
    'neckPitch', 'neckYaw', 'neckRoll',
  ] as const;
  for (const key of numKeys) {
    assert.ok(Number.isFinite(pose[key]), `${key} should be finite`);
    const [min, max] = JOINT_LIMITS[key];
    assert.ok(pose[key] >= min - 1e-9 && pose[key] <= max + 1e-9, `${key}=${pose[key]} out of [${min}, ${max}]`);
  }
  for (const arm of [pose.leftArm, pose.rightArm]) {
    for (const f of FINGER_NAMES) {
      const val = arm.hand.fingers[f];
      assert.ok(Number.isFinite(val) && val >= 0 && val <= 1, `finger ${f}=${val} out of [0,1]`);
    }
    assert.ok(arm.elbowBend >= JOINT_LIMITS.elbowBend[0] && arm.elbowBend <= JOINT_LIMITS.elbowBend[1]);
  }
  for (const leg of [pose.leftLeg, pose.rightLeg]) {
    assert.ok(leg.kneeBend >= JOINT_LIMITS.kneeBend[0] && leg.kneeBend <= JOINT_LIMITS.kneeBend[1]);
    assert.ok(leg.hipSwing >= JOINT_LIMITS.hipSwing[0] && leg.hipSwing <= JOINT_LIMITS.hipSwing[1]);
  }
}

test('walk cycle is periodic and alternating between left and right limbs', () => {
  const p0 = sampleWalkPose(0);
  const p1 = sampleWalkPose(1);
  assert.ok(Math.abs(p0.leftLeg.hipSwing - p1.leftLeg.hipSwing) < 1e-6);
  assert.ok(Math.abs(p0.pelvisY - p1.pelvisY) < 1e-6);

  const mid = sampleWalkPose(0.5);
  assert.ok(
    Math.sign(p0.leftLeg.hipSwing) !== Math.sign(mid.leftLeg.hipSwing),
    'leg swing should reverse half-cycle later'
  );
  assert.ok(
    Math.abs(p0.leftLeg.hipSwing - mid.rightLeg.hipSwing) < 1e-6,
    'right leg at 0.5 should mirror left leg at 0.0'
  );
  for (let i = 0; i <= 20; i++) {
    assertPoseFiniteAndClamped(sampleWalkPose(i / 20));
  }
});

test('all presets stay strictly within anatomical limits and remain finite', () => {
  const presets = ['stand', 'walk', 'wave', 'hands', 'pose'] as const;
  for (const preset of presets) {
    for (let t = 0; t <= 4; t += 0.25) {
      assertPoseFiniteAndClamped(samplePresetPose(preset, t));
    }
  }
});

test('clampPose enforces anatomical joint bounds and rejects NaN', () => {
  const pose = createRestPose();
  pose.leftArm.elbowBend = 99;
  pose.rightArm.hand.fingers.index = -5;
  pose.leftLeg.kneeBend = Number.NaN;
  const clamped = clampPose(pose);
  assert.equal(clamped.leftArm.elbowBend, JOINT_LIMITS.elbowBend[1]);
  assert.equal(clamped.rightArm.hand.fingers.index, 0);
  assert.ok(Number.isFinite(clamped.leftLeg.kneeBend));
  assertPoseFiniteAndClamped(clamped);
});

test('addPoseOffset adds deltas and clamps safely to joint limits', () => {
  const base = createRestPose();
  const offset = createZeroPose();
  offset.leftArm.shoulderLift = 1.2;
  offset.leftArm.hand.fingers.index = 2.0;
  const combined = addPoseOffset(base, offset);
  assert.ok(combined.leftArm.shoulderLift > base.leftArm.shoulderLift);
  assert.equal(combined.leftArm.hand.fingers.index, 1.0);
  assertPoseFiniteAndClamped(combined);
});

test('mirrorPoseFromSide copies articulated arm, hand, and leg pose cleanly', () => {
  const pose = createRestPose();
  pose.leftArm.elbowBend = 1.25;
  pose.leftArm.hand.fingers = { ...HAND_GESTURES.peace };
  pose.leftLeg.kneeBend = 0.72;

  const mirrored = mirrorPoseFromSide(pose, 'left');
  assert.equal(mirrored.rightArm.elbowBend, 1.25);
  assert.deepEqual(mirrored.rightArm.hand.fingers, HAND_GESTURES.peace);
  assert.equal(mirrored.rightLeg.kneeBend, 0.72);
});

test('hands showcase moves all 5 fingers independently over time', () => {
  const a = sampleHandsShowcasePose(0.0);
  const b = sampleHandsShowcasePose(1.1);
  const diffs = FINGER_NAMES.map(
    (f) => Math.abs(a.leftArm.hand.fingers[f] - b.leftArm.hand.fingers[f])
  );
  assert.ok(diffs.every((d) => d > 0.01), `expected all fingers to animate, got ${diffs}`);
});

test('dampPose converges smoothly toward target pose', () => {
  let current = createRestPose();
  const target = createRestPose();
  target.rightArm.shoulderLift = 1.4;
  target.rightArm.elbowBend = 1.1;

  for (let i = 0; i < 60; i++) {
    current = dampPose(current, target, 10, 1 / 60);
  }
  assert.ok(Math.abs(current.rightArm.shoulderLift - 1.4) < 0.002);
  assert.ok(Math.abs(current.rightArm.elbowBend - 1.1) < 0.002);
});
