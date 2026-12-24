import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { appendWeldedRingCap } from '../core/caps';
import { FINGER_NAMES } from '../core/dimensions';
import {
  createRestPose,
  sampleHandInspectionPose,
  samplePresetPose,
} from '../core/kinematics';
import { createFigureSkeleton } from '../core/skeleton';
import type { HandGesture, MotionPreset } from '../core/types';
import { HAND_FINGER_ANATOMY } from '../hands/shared/handAnatomy';
import {
  auditHandCollisions,
  computeHandFingerCapsules,
  resolvePoseCollisions,
  segmentSegmentDistSq,
} from './collision';

test('segmentSegmentDistSq handles skew, parallel, intersecting, and degenerate segments', () => {
  assert.ok(Math.abs(segmentSegmentDistSq({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 2, z: 0 }, { x: 1, y: 2, z: 0 }) - 4) < 1e-6);
  assert.ok(segmentSegmentDistSq({ x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 0, y: 1, z: 0 }) < 1e-6);
  assert.ok(Math.abs(segmentSegmentDistSq({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0.5, y: 0, z: 3 }, { x: 0.5, y: 0, z: 5 }) - 9) < 1e-6);
  assert.ok(Math.abs(segmentSegmentDistSq({ x: 2, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }) - 4) < 1e-6);
});

test('computeHandFingerCapsules matches Three.js skeleton finger bone positions to sub-millimeter', () => {
  const root = new THREE.Group();
  const { bones, restQuats } = createFigureSkeleton(root);
  const fingers = { thumb: 0.48, index: 0.62, middle: 0.35, ring: 0.80, pinky: 0.25, spread: 0.42 };
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();

  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    for (const fName of FINGER_NAMES) {
      const b1 = bones[`${side}_${fName}_1`];
      const b2 = bones[`${side}_${fName}_2`];
      const b3 = bones[`${side}_${fName}_3`];
      const curl = fingers[fName];
      b1.quaternion.copy(restQuats[b1.name]);
      if (fName === 'thumb') {
        eTmp.set(-fingers.spread * 0.28 + curl * 0.24, sign * curl * 0.22, -sign * curl * 0.42, 'YXZ');
        qTmp.setFromEuler(eTmp);
        b1.quaternion.multiply(qTmp);
        b2.rotation.set(0, 0, -sign * curl * 0.68);
        b3.rotation.set(0, 0, -sign * curl * 0.88);
      } else {
        const anat = HAND_FINGER_ANATOMY[fName];
        eTmp.set(
          fingers.spread * anat.spreadFactor * (1 - curl * 0.62) + curl * anat.convergenceFactor,
          0,
          -sign * curl * 1.42,
          'YXZ'
        );
        qTmp.setFromEuler(eTmp);
        b1.quaternion.multiply(qTmp);
        b2.rotation.set(0, 0, -sign * curl * 1.66);
        b3.rotation.set(0, 0, -sign * curl * 1.18);
      }
    }
    root.updateMatrixWorld(true);

    const wristWorld = new THREE.Vector3();
    bones[`${side}Wrist`].getWorldPosition(wristWorld);
    const caps = computeHandFingerCapsules(fingers, side);

    for (const fName of FINGER_NAMES) {
      const b1Pos = bones[`${side}_${fName}_1`].getWorldPosition(new THREE.Vector3()).sub(wristWorld);
      const b2Pos = bones[`${side}_${fName}_2`].getWorldPosition(new THREE.Vector3()).sub(wristWorld);
      const b3Pos = bones[`${side}_${fName}_3`].getWorldPosition(new THREE.Vector3()).sub(wristWorld);
      const ch = caps[fName];
      const d1 = Math.hypot(ch.pts[0].x - b1Pos.x, ch.pts[0].y - b1Pos.y, ch.pts[0].z - b1Pos.z);
      const d2 = Math.hypot(ch.pts[1].x - b2Pos.x, ch.pts[1].y - b2Pos.y, ch.pts[1].z - b2Pos.z);
      const d3 = Math.hypot(ch.pts[2].x - b3Pos.x, ch.pts[2].y - b3Pos.y, ch.pts[2].z - b3Pos.z);
      assert.ok(d1 < 1e-4 && d2 < 1e-4 && d3 < 1e-4, `${side} ${fName} FK mismatch: d1=${d1} d2=${d2} d3=${d3}`);
    }
  }
});

test('resolvePoseCollisions pushes arm outward instead of letting hand pass through torso or thigh', () => {
  const pose = createRestPose();
  pose.leftArm.shoulderLift = -0.08;
  pose.leftArm.shoulderSwing = 0.0;
  pose.leftArm.elbowBend = 0.15;

  const before = pose.leftArm.shoulderLift;
  resolvePoseCollisions(pose);
  assert.ok(
    pose.leftArm.shoulderLift > before + 0.05,
    `expected arm to deflect outward away from torso/thigh, got ${pose.leftArm.shoulderLift}`
  );
});

test('resolvePoseCollisions pushes knees and legs apart if dragged across each other', () => {
  const pose = createRestPose();
  pose.leftLeg.hipAbduct = -0.26;
  pose.rightLeg.hipAbduct = -0.26;

  resolvePoseCollisions(pose);
  assert.ok(pose.leftLeg.hipAbduct > -0.15, `expected left leg abduction recovery, got ${pose.leftLeg.hipAbduct}`);
  assert.ok(pose.rightLeg.hipAbduct > -0.15, `expected right leg abduction recovery, got ${pose.rightLeg.hipAbduct}`);
});

test('resolvePoseCollisions separates hands and extended thumbs that try to occupy the same space', () => {
  const pose = createRestPose();
  pose.leftArm.shoulderSwing = 0.65;
  pose.leftArm.shoulderLift = 0.05;
  pose.leftArm.shoulderTwist = -0.85;
  pose.leftArm.elbowBend = 1.25;
  pose.leftArm.hand.fingers = { thumb: 0.0, index: 0.0, middle: 0.0, ring: 0.0, pinky: 0.0, spread: 0.85 };
  pose.rightArm.shoulderSwing = 0.65;
  pose.rightArm.shoulderLift = 0.05;
  pose.rightArm.shoulderTwist = -0.85;
  pose.rightArm.elbowBend = 1.25;
  pose.rightArm.hand.fingers = { thumb: 0.0, index: 0.0, middle: 0.0, ring: 0.0, pinky: 0.0, spread: 0.85 };

  const beforeL = pose.leftArm.shoulderLift;
  const beforeR = pose.rightArm.shoulderLift;
  resolvePoseCollisions(pose);
  assert.ok(
    pose.leftArm.shoulderLift > beforeL + 0.01 && pose.rightArm.shoulderLift > beforeR + 0.01,
    `expected both arms to clear each other, got L=${pose.leftArm.shoulderLift} R=${pose.rightArm.shoulderLift}`
  );
  const audit = auditHandCollisions(pose);
  assert.ok(audit.minHandToHandGap > -0.008, `expected hands/thumbs separated, got gap=${audit.minHandToHandGap}`);
});

test('resolvePoseCollisions leaves relaxed standing pose clean and finite', () => {
  const pose = createRestPose();
  const baseLift = pose.leftArm.shoulderLift;
  resolvePoseCollisions(pose);
  assert.ok(Number.isFinite(pose.leftArm.shoulderLift));
  assert.ok(Math.abs(pose.leftArm.shoulderLift - baseLift) < 0.12);
});

test('resolvePoseCollisions prevents thumb slicing through curled fist and opens overlapping fingers', () => {
  const pose = createRestPose();
  pose.leftArm.hand.fingers = {
    thumb: 1.0,
    index: 0.98,
    middle: 0.98,
    ring: 0.15,
    pinky: 0.96,
    spread: -0.14,
  };
  resolvePoseCollisions(pose);
  assert.ok(pose.leftArm.hand.fingers.thumb < 0.92, 'expected thumb kept outside tightly curled index/middle');
  assert.ok(pose.leftArm.hand.fingers.spread >= -0.06, 'expected extreme negative spread corrected');
  const audit = auditHandCollisions(pose);
  assert.ok(audit.minThumbFingerGap > -0.0055, `thumb still clips finger, gap=${audit.minThumbFingerGap}`);
  assert.ok(audit.minFingerPairGap > -0.0055, `fingers still clip each other, gap=${audit.minFingerPairGap}`);
});

test('all presets and hand inspection gestures stay free of severe interpenetration after collision resolution', () => {
  const presets: readonly MotionPreset[] = ['stand', 'walk', 'wave', 'hands', 'pose'];
  for (const preset of presets) {
    const pose = resolvePoseCollisions(samplePresetPose(preset, 0.7));
    const audit = auditHandCollisions(pose);
    assert.ok(audit.minFingerPairGap > -0.0065, `${preset} finger pair clip: ${audit.minFingerPairGap}`);
    assert.ok(audit.minThumbFingerGap > -0.0065, `${preset} thumb clip: ${audit.minThumbFingerGap}`);
    assert.ok(audit.minHandToHandGap > -0.008, `${preset} hand-to-hand clip: ${audit.minHandToHandGap}`);
    assert.ok(audit.maxPalmBackDepth < 0.003, `${preset} fingertip pierced palm back: ${audit.maxPalmBackDepth}`);
  }

  const gestures: readonly HandGesture[] = ['rest', 'open', 'fist', 'point', 'pinch', 'grip', 'peace'];
  for (const gesture of gestures) {
    const pose = resolvePoseCollisions(sampleHandInspectionPose(0.4, gesture));
    const audit = auditHandCollisions(pose);
    assert.ok(audit.minFingerPairGap > -0.0065, `gesture ${gesture} finger clip: ${audit.minFingerPairGap}`);
    assert.ok(audit.minThumbFingerGap > -0.0065, `gesture ${gesture} thumb clip: ${audit.minThumbFingerGap}`);
    assert.ok(audit.minHandToHandGap > -0.004, `gesture ${gesture} hand overlap: ${audit.minHandToHandGap}`);
    assert.ok(audit.maxPalmBackDepth < 0.003, `gesture ${gesture} palm pierce: ${audit.maxPalmBackDepth}`);
  }
});

test('appendWeldedRingCap seals open rings with outward-facing triangles and zero boundary gaps', () => {
  const seg = 16;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sIdx: number[] = [];
  const sWgt: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pos.push(Math.cos(a) * 0.02, 0.05, Math.sin(a) * 0.03);
    uv.push(i / seg, 0);
    col.push(1, 1, 1);
    sIdx.push(3, 0, 0, 0);
    sWgt.push(1, 0, 0, 0);
  }

  appendWeldedRingCap({
    pos,
    uv,
    col,
    sIdx,
    sWgt,
    idx,
    ringStart: 0,
    segCount: seg,
    outwardDir: [0, 1, 0],
    domeHeight: 0.004,
    radialRings: 2,
    colorTint: [0.8, 0.6, 0.5],
    replaceColor: true,
  });

  // Verify every triangle faces +Y (outward) and has finite positions
  assert.ok(idx.length >= seg * 3 * 3);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const e1x = pos[b] - pos[a];
    const e1y = pos[b + 1] - pos[a + 1];
    const e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a];
    const e2y = pos[c + 1] - pos[a + 1];
    const e2z = pos[c + 2] - pos[a + 2];
    const ny = e1z * e2x - e1x * e2z;
    assert.ok(Number.isFinite(ny) && ny > 0, `expected outward (+Y) cap normal, got ny=${ny}`);
  }

  // Verify duplicated rim vertices match original ring 1:1 (zero crack)
  const dupStart = seg + 1;
  for (let i = 0; i < seg; i++) {
    assert.equal(pos[(dupStart + i) * 3], pos[i * 3]);
    assert.equal(pos[(dupStart + i) * 3 + 1], pos[i * 3 + 1]);
    assert.equal(pos[(dupStart + i) * 3 + 2], pos[i * 3 + 2]);
    assert.equal(sIdx[(dupStart + i) * 4], sIdx[i * 4]);
    assert.equal(sWgt[(dupStart + i) * 4], sWgt[i * 4]);
  }
});

test('computeMuscleActivations responds to elbow bend, knee bend, ankle pitch, and finger curl', async () => {
  const { computeMuscleActivations } = await import('./muscles');
  const pose = createRestPose();
  pose.leftArm.elbowBend = 1.6;
  pose.rightLeg.kneeBend = 1.1;
  pose.rightLeg.anklePitch = 0.45;
  pose.leftArm.hand.fingers.index = 0.95;
  const act = computeMuscleActivations(pose, Math.PI * 0.5);
  assert.ok(act.breath > 0.9);
  assert.ok(act.leftBicep > 0.8);
  assert.ok(act.rightQuad > 0.7);
  assert.ok(act.rightCalf > 0.8);
  assert.ok(act.leftForearm > 0.35);
});

