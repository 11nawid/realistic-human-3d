import assert from 'node:assert/strict';
import test from 'node:test';
import { createRestPose, createZeroPose, JOINT_LIMITS } from '../core/kinematics';
import { evaluateKameezPoint } from '../clothes/kameez/bodice';
import { clampClothToBody, enforceDupattaOutsideGarments } from './clothPhysics';
import {
  applyBodyDragDelta,
  isClothGrabKind,
  resolveEffectiveGrabMode,
} from './dragSolver';
import { createSoftTissueState, updateSoftTissue } from './softTissue';
import { stepClothVertex, stepSpring1D } from './spring';

test('stepSpring1D converges smoothly and remains finite on NaN input', () => {
  let s = { value: 0, velocity: 0 };
  for (let i = 0; i < 120; i++) {
    s = stepSpring1D(s, 0.04, 100, 12, 1 / 60);
  }
  assert.ok(Math.abs(s.value - 0.04) < 0.001, `expected convergence near 0.04, got ${s.value}`);

  const recovered = stepSpring1D({ value: Number.NaN, velocity: Number.POSITIVE_INFINITY }, 0.02, 80, 10, 0.016);
  assert.equal(recovered.value, 0.02);
  assert.equal(recovered.velocity, 0);
});

test('stepClothVertex clamps max displacement and rebounds cleanly', () => {
  const [off, vel] = stepClothVertex(0.079, 2.0, 0.08, 120, 4, 0.08, 0.02);
  assert.ok(Math.abs(off) <= 0.08, `offset exceeded clamp: ${off}`);
  assert.ok(vel < 0, `expected damped rebound velocity, got ${vel}`);
});

test('updateSoftTissue stays bounded and responsive to breathing and pelvis motion', () => {
  const state = createSoftTissueState();
  const pose = createRestPose();
  for (let i = 0; i < 90; i++) {
    const prevY = pose.pelvisY;
    const prevX = pose.pelvisX;
    pose.pelvisY = Math.sin(i * 0.25) * 0.025;
    pose.pelvisX = Math.cos(i * 0.12) * 0.02;
    updateSoftTissue(state, {
      dt: 1 / 60,
      timeSec: i / 60,
      pose,
      prevPelvisY: prevY,
      prevPelvisX: prevX,
      speed: 1.0,
    });
  }
  assert.ok(Number.isFinite(state.bustOffsetY) && Math.abs(state.bustOffsetY) < 0.05);
  assert.ok(Number.isFinite(state.bellyOffsetY) && Math.abs(state.bellyOffsetY) < 0.05);
  assert.ok(Number.isFinite(state.hipOffsetX) && Math.abs(state.hipOffsetX) < 0.05);
});

test('applyBodyDragDelta steers limbs, fingers, knees, belly, and neck within bounds', () => {
  const offset = createZeroPose();

  applyBodyDragDelta(offset, { kind: 'upperArm', side: 'left' }, 0.2, 0.2, 0.1);
  assert.ok(offset.leftArm.shoulderLift > 0.5);
  assert.ok(offset.leftArm.shoulderSwing > 0.2);

  applyBodyDragDelta(offset, { kind: 'finger', side: 'right', finger: 'index' }, 0.15, 0.05, 0);
  assert.ok(offset.rightArm.hand.fingers.index >= 0.05);

  applyBodyDragDelta(offset, { kind: 'knee', side: 'left' }, 0, 0.2, 0);
  assert.ok(offset.leftLeg.kneeBend > 0.5);

  applyBodyDragDelta(offset, { kind: 'belly' }, 10, -10, 0);
  assert.equal(offset.spineYaw, JOINT_LIMITS.spineYaw[1]);
  assert.equal(offset.spinePitch, JOINT_LIMITS.spinePitch[1]);

  applyBodyDragDelta(offset, { kind: 'neck' }, -10, 10, 0);
  assert.equal(offset.neckYaw, JOINT_LIMITS.neckYaw[0]);
  assert.equal(offset.neckPitch, JOINT_LIMITS.neckPitch[0]);
});

test('clampClothToBody pushes garments outside torso/neck and keeps palazzo off the floor', () => {
  const [dx, dy, dz] = clampClothToBody('dupatta', 0, 1.445, 0.02);
  assert.ok(Math.hypot(dx / (0.053 + 0.0045), (dy - 1.445) / (0.060 + 0.0045), (dz + 0.004) / (0.055 + 0.0045)) >= 0.99);

  const [kx, ky, kz] = clampClothToBody('kameez', 0, 1.215, 0.04);
  assert.ok(Math.hypot(kx / (0.146 + 0.0038), (ky - 1.215) / (0.095 + 0.0038), (kz - 0.012) / (0.120 + 0.0038)) >= 0.99);

  // Bell sleeves pass skipTorsoClamp=true so the torso collider never pushes the sleeve off the arm skin
  const [sx, sy, sz] = clampClothToBody('kameez', 0.14, 1.215, 0.01, true);
  assert.equal(sx, 0.14);
  assert.equal(sy, 1.215);
  assert.equal(sz, 0.01);

  // Dynamic bone capsule keeps bell sleeve strictly outside forearm
  const [cx, cy, cz] = clampClothToBody(
    'kameez',
    0.20,
    1.10,
    0.0,
    true,
    false,
    0,
    [{ ax: 0.20, ay: 1.25, az: 0.0, bx: 0.20, by: 0.95, bz: 0.0, rA: 0.036, rB: 0.026, side: 'left' }]
  );
  assert.ok(Math.hypot(cx - 0.20, cy - 1.10, cz) >= 0.031 + 0.0035, 'expected capsule push outside forearm');

  const [, py] = clampClothToBody('palazzo', 0.12, -0.05, 0.04);
  assert.ok(py >= 0.010, `expected palazzo hem above floor, got ${py}`);
});

test('enforceDupattaOutsideGarments keeps trailing scarf snugly behind kameez and palazzo without floating gap', () => {
  for (const y of [1.34, 1.24, 1.12, 0.95, 0.80]) {
    const [, , zOut] = enforceDupattaOutsideGarments(0.11, y, -0.04, true, 0);
    const kp = evaluateKameezPoint(y, Math.atan2(0.11, zOut));
    assert.ok(zOut <= kp.z - 0.004, `expected scarf strictly behind kameez at y=${y}: z=${zOut}, kp.z=${kp.z}`);
  }
  const [, , zPalazzo] = enforceDupattaOutsideGarments(0.18, 0.45, -0.05, true, 0);
  assert.ok(zPalazzo <= -0.160, `expected scarf strictly behind palazzo at y=0.45, got ${zPalazzo}`);
});

test('grab mode helpers classify cloth meshes and fall back to body when clothes are hidden', () => {
  assert.equal(isClothGrabKind('kameez'), true);
  assert.equal(isClothGrabKind('palazzo'), true);
  assert.equal(isClothGrabKind('dupatta'), true);
  assert.equal(isClothGrabKind('hand'), false);
  assert.equal(isClothGrabKind('finger'), false);
  assert.equal(isClothGrabKind('forearm'), false);
  assert.equal(resolveEffectiveGrabMode(true, 'clothes'), 'clothes');
  assert.equal(resolveEffectiveGrabMode(true, 'body'), 'body');
  assert.equal(resolveEffectiveGrabMode(false, 'clothes'), 'body');
});
