import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createFigureSkeleton } from '../core/skeleton';
import {
  applyHandGestureOverride,
  HAND_GESTURES,
  sampleHandInspectionPose,
} from '../core/kinematics';
import {
  computeFingerRestFanX,
  computeFingerSpreadAngleX,
  computeHandSoftTissueActivations,
  evaluateFingerPoint,
  evaluateFingerWeights,
  evaluateNailPoint,
  evaluatePalmPoint,
  getHandAsymmetry,
  HAND_FINGER_ANATOMY,
  HAND_METRICS,
  isMeshVisibleForBodyPart,
  mapFingerUV,
  mapHandSurfaceUV,
  mapPalmUV,
} from './shared/handAnatomy';
import type { BodyPartView, FingerName, HandSide } from '../core/types';

const FINGERS: readonly FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const SIDES: readonly HandSide[] = ['left', 'right'];

test('finger spread rotates index outward (+Z) and pinky outward (-Z) on both hands', () => {
  const down = new THREE.Vector3(0, -1, 0);
  const idxRot = new THREE.Euler(computeFingerSpreadAngleX('index', 1.0), 0, 0, 'YXZ');
  const midRot = new THREE.Euler(computeFingerSpreadAngleX('middle', 1.0), 0, 0, 'YXZ');
  const ringRot = new THREE.Euler(computeFingerSpreadAngleX('ring', 1.0), 0, 0, 'YXZ');
  const pinkyRot = new THREE.Euler(computeFingerSpreadAngleX('pinky', 1.0), 0, 0, 'YXZ');

  const idxTip = down.clone().applyEuler(idxRot);
  const midTip = down.clone().applyEuler(midRot);
  const ringTip = down.clone().applyEuler(ringRot);
  const pinkyTip = down.clone().applyEuler(pinkyRot);

  assert.ok(idxTip.z > midTip.z, `index (${idxTip.z}) must fan radially outward past middle (${midTip.z})`);
  assert.ok(midTip.z > ringTip.z, `middle (${midTip.z}) must fan past ring (${ringTip.z})`);
  assert.ok(ringTip.z > pinkyTip.z, `ring (${ringTip.z}) must fan past pinky (${pinkyTip.z})`);
  assert.ok(idxTip.z > 0.2, `index should visibly abduct toward +Z, got ${idxTip.z}`);
  assert.ok(pinkyTip.z < -0.25, `pinky should visibly abduct toward -Z, got ${pinkyTip.z}`);

  // Verify rest fan matches the same outward order
  assert.ok(computeFingerRestFanX('index') < computeFingerRestFanX('middle'));
  assert.ok(computeFingerRestFanX('middle') < computeFingerRestFanX('ring'));
  assert.ok(computeFingerRestFanX('ring') < computeFingerRestFanX('pinky'));
});

test('thumb rest pose angles outward radially and opposes palm on left and right hands', () => {
  const root = new THREE.Group();
  const { bones } = createFigureSkeleton(root);
  root.updateMatrixWorld(true);

  for (const side of SIDES) {
    const sign = side === 'left' ? 1 : -1;
    const wrist = bones[`${side}Wrist`];
    const t1 = bones[`${side}_thumb_1`];
    const t3 = bones[`${side}_thumb_3`];

    const wristWorld = new THREE.Vector3();
    const baseWorld = new THREE.Vector3();
    const tipWorld = new THREE.Vector3();
    wrist.getWorldPosition(wristWorld);
    t1.getWorldPosition(baseWorld);
    t3.getWorldPosition(tipWorld);

    // Thumb distal tip should sit further forward (+Z, radial) than its CMC base
    assert.ok(
      tipWorld.z > baseWorld.z + 0.015,
      `${side} thumb tip z=${tipWorld.z} should point radially forward past base z=${baseWorld.z}`
    );

    // Thumbnail dorsal direction (+sign * local X on t1) should point dorsolaterally (+sign*X and +Z)
    const dorsalLocal = new THREE.Vector3(sign, 0, 0);
    const dorsalWorld = dorsalLocal.applyQuaternion(t1.getWorldQuaternion(new THREE.Quaternion()));
    assert.ok(
      dorsalWorld.x * sign > 0.2,
      `${side} thumbnail should face outward (+sign*X), got x=${dorsalWorld.x}`
    );
    assert.ok(
      dorsalWorld.z > 0.4,
      `${side} thumbnail should turn forward (+Z) in pronation, got z=${dorsalWorld.z}`
    );
  }
});

test('anatomical hand proportions match real human ratios and ARM_PROFILE wrist seam', () => {
  const totalLen = (f: FingerName) => {
    const s = HAND_FINGER_ANATOMY[f];
    return s.baseY - (s.lengths[0] + s.lengths[1] + s.lengths[2]);
  };
  const midTip = Math.abs(totalLen('middle'));
  const ringTip = Math.abs(totalLen('ring'));
  const idxTip = Math.abs(totalLen('index'));
  const pinkyTip = Math.abs(totalLen('pinky'));

  // Classic natural human finger lengths relative to wrist crease:
  assert.ok(midTip > ringTip && midTip > idxTip && midTip > pinkyTip);
  assert.ok(midTip >= 0.165 && midTip <= 0.190, `middle tip=${midTip} outside female anatomical range`);
  assert.ok(ringTip >= idxTip - 0.002 && ringTip <= idxTip + 0.008);
  assert.ok(pinkyTip < ringTip - 0.020 && pinkyTip > ringTip - 0.040);

  // Palm cross-section at y=0 (wrist crease) matches ARM_PROFILE last stop (0.017 dorsal/palmar, 0.024 radial/ulnar)
  const vWrist = HAND_METRICS.wristOverlapTop / (HAND_METRICS.wristOverlapTop + 0.088);
  const dorsal = evaluatePalmPoint(vWrist, 0, 'left');
  const radial = evaluatePalmPoint(vWrist, Math.PI * 0.5, 'left');
  assert.ok(Math.abs(dorsal.x - HAND_METRICS.wristHalfDepth) < 0.0025, `dorsal wrist x=${dorsal.x}`);
  assert.ok(Math.abs(radial.z - HAND_METRICS.wristHalfWidth) < 0.0025, `radial wrist z=${radial.z}`);
});

test('palm, finger, and nail geometry samplers produce finite coordinates and flush nail fit', () => {
  for (const side of SIDES) {
    const sign = side === 'left' ? 1 : -1;

    // Sample palm across full grid
    for (let iv = 0; iv <= 10; iv++) {
      for (let it = 0; it <= 12; it++) {
        const p = evaluatePalmPoint(iv / 10, (it / 12) * Math.PI * 2, side);
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
        assert.ok(p.ao >= 0.65 && p.ao <= 1.0);
      }
    }

    // Sample every finger & verify weights sum to 1.0 and nail hugs dorsal distal phalanx
    for (const fName of FINGERS) {
      const spec = HAND_FINGER_ANATOMY[fName];
      const p1Y = spec.lengths[0];
      const p2Y = spec.lengths[0] + spec.lengths[1];
      const L3 = spec.lengths[2];

      for (let is = 0; is <= 10; is++) {
        const d = -0.01 + (is / 10) * (p2Y + L3 + 0.01);
        for (let it = 0; it <= 8; it++) {
          const theta = (it / 8) * Math.PI * 2;
          const s = evaluateFingerPoint(fName, d, theta, side, 0.012);
          assert.ok(Number.isFinite(s.lx) && Number.isFinite(s.ly) && Number.isFinite(s.lz));
          const [w1, w2, w3] = evaluateFingerWeights(d, p1Y, p2Y, Math.cos(theta));
          assert.ok(Math.abs(w1 + w2 + w3 - 1.0) < 1e-6, `weights sum=${w1 + w2 + w3}`);
        }
      }

      // Check nail plate center hugs the recessed dorsal skin cleanly (within 0.2–2.2 mm proud of bed)
      const midNailTop = evaluateNailPoint(fName, 0.5, 0.5, side, 'top');
      const midFingerD = p2Y + L3 * (spec.nailStartRatio + 0.5 * spec.nailLengthRatio);
      const skinUnderNail = evaluateFingerPoint(fName, midFingerD, 0, side, 0.012);
      const gap = (midNailTop.x - skinUnderNail.lx) * sign;
      assert.ok(
        gap > 0.0002 && gap < 0.0022,
        `${side} ${fName} nail should hug dorsal bed snugly, got gap=${gap}m`
      );
    }
  }
});

test('mapHandSurfaceUV continuously separates dorsal, side, and palmar texture zones', () => {
  const [, vDorsal] = mapHandSurfaceUV(0, 0.5, 1.0);
  const [, vSide] = mapHandSurfaceUV(0.25, 0.5, 0.0);
  const [, vPalmar] = mapHandSurfaceUV(0.5, 0.5, -1.0);
  assert.ok(Math.abs(vDorsal - 0.20) < 1e-6);
  assert.ok(Math.abs(vSide - 0.50) < 1e-6);
  assert.ok(Math.abs(vPalmar - 0.80) < 1e-6);

  // Verify continuity across cosTheta = 0 boundary
  const [, vJustDorsal] = mapHandSurfaceUV(0.2, 0.5, 0.001);
  const [, vJustPalmar] = mapHandSurfaceUV(0.2, 0.5, -0.001);
  assert.ok(Math.abs(vJustDorsal - vJustPalmar) < 0.001);
});

test('mapPalmUV and mapFingerUV are non-mirrored, bounded, and keep nails inside fingertip apex', () => {
  // Palm UV: ulnar (-1) < center (0) < radial (+1) without mirroring
  const [uUlnar, vPalmWrist] = mapPalmUV(-1.0, 0.0, -1.0);
  const [uMid, vPalmMid] = mapPalmUV(0.0, 0.5, -1.0);
  const [uRadial, vPalmTip] = mapPalmUV(1.0, 1.0, -1.0);
  assert.ok(uUlnar < uMid && uMid < uRadial);
  assert.ok(vPalmWrist < vPalmMid && vPalmMid < vPalmTip);
  assert.ok(vPalmWrist > 0.5 && vPalmTip <= 0.96);

  // Dorsal palm stays strictly in lower half (< 0.5)
  const [, vDorsWrist] = mapPalmUV(0.0, 0.0, 1.0);
  const [, vDorsTip] = mapPalmUV(0.0, 1.0, 1.0);
  assert.ok(vDorsWrist >= 0.04 && vDorsTip < 0.5);

  // Finger UV separates dorsal (< 0.5) and palmar (> 0.5) continuously
  const [fu0, fvDors] = mapFingerUV(0.0, 1.0);
  const [fu1, fvPalm] = mapFingerUV(1.0, -1.0);
  assert.ok(fu0 < fu1);
  assert.ok(fvDors < 0.2 && fvPalm > 0.8);
  const [, fvJustD] = mapFingerUV(0.5, 0.001);
  const [, fvJustP] = mapFingerUV(0.5, -0.001);
  assert.ok(Math.abs(fvJustD - fvJustP) < 0.002);

  // Every fingernail tip must terminate inside the rounded fingertip pad (never claw-overhanging)
  for (const side of SIDES) {
    for (const fName of FINGERS) {
      const L3 = HAND_FINGER_ANATOMY[fName].lengths[2];
      for (let iu = 0; iu <= 6; iu++) {
        const tipPt = evaluateNailPoint(fName, iu / 6, 1.0, side, 'top');
        const sDist = -tipPt.y;
        assert.ok(
          sDist <= L3 * 0.955,
          `${side} ${fName} nail tip sDist=${sDist} overhangs L3=${L3}`
        );
      }

      // Every finger root must be C0-continuous across d=0 (no stepped mannequin collar on bent knuckles)
      for (let it = 0; it < 8; it++) {
        const theta = (it / 8) * Math.PI * 2;
        const pNeg = evaluateFingerPoint(fName, -0.0001, theta, side, 0.015);
        const pPos = evaluateFingerPoint(fName, 0.0001, theta, side, 0.015);
        const dist = Math.hypot(pPos.lx - pNeg.lx, pPos.ly - pNeg.ly, pPos.lz - pNeg.lz);
        assert.ok(
          dist < 0.00035,
          `${side} ${fName} root collar discontinuity at d=0 theta=${theta}: dist=${dist}`
        );
      }
    }
  }
});

test('isMeshVisibleForBodyPart isolates each region with and without clothes', () => {
  const parts: readonly BodyPartView[] = ['full', 'hands', 'arms', 'torso', 'legs', 'feet'];
  for (const part of parts) {
    assert.equal(isMeshVisibleForBodyPart('KameezBody', 'kameez', false, part, false), false);
    assert.equal(isMeshVisibleForBodyPart('GoldRing_left', 'finger', true, part, false), false);
  }

  // Hands-only shows palms, fingers, webs, nails, and rings (only with clothes visible)
  assert.equal(isMeshVisibleForBodyPart('leftPalm', 'hand', false, 'hands', false), true);
  assert.equal(isMeshVisibleForBodyPart('left_index', 'finger', false, 'hands', false), true);
  assert.equal(isMeshVisibleForBodyPart('left_index_nail', 'finger', false, 'hands', true), true);
  assert.equal(isMeshVisibleForBodyPart('GoldRing_left', 'finger', true, 'hands', true), true);
  assert.equal(isMeshVisibleForBodyPart('leftArm', 'forearm', false, 'hands', true), false);
  assert.equal(isMeshVisibleForBodyPart('BodyTorsoNeck', 'chest', false, 'hands', true), false);

  // Arms shows forearms + bell sleeves (with clothes) + hands, not torso or legs
  assert.equal(isMeshVisibleForBodyPart('leftArm', 'forearm', false, 'arms', false), true);
  assert.equal(isMeshVisibleForBodyPart('KameezBellSleeve_left', 'kameez', false, 'arms', true), true);
  assert.equal(isMeshVisibleForBodyPart('KameezBellSleeve_left', 'kameez', false, 'arms', false), false);
  assert.equal(isMeshVisibleForBodyPart('leftPalm', 'hand', false, 'arms', true), true);
  assert.equal(isMeshVisibleForBodyPart('leftLeg', 'thigh', false, 'arms', true), false);

  // Torso shows torso + bodice + necklace + dupatta, not sleeves or legs
  assert.equal(isMeshVisibleForBodyPart('BodyTorsoNeck', 'chest', false, 'torso', false), true);
  assert.equal(isMeshVisibleForBodyPart('KameezBody', 'kameez', false, 'torso', true), true);
  assert.equal(isMeshVisibleForBodyPart('KameezBellSleeve_left', 'kameez', false, 'torso', true), false);
  assert.equal(isMeshVisibleForBodyPart('GoldNecklace', undefined, true, 'torso', true), true);
  assert.equal(isMeshVisibleForBodyPart('leftPalm', 'hand', false, 'torso', true), false);

  // Legs shows legs + palazzo + juttis (with clothes)
  assert.equal(isMeshVisibleForBodyPart('leftLeg', 'thigh', false, 'legs', false), true);
  assert.equal(isMeshVisibleForBodyPart('PalazzoMesh', 'palazzo', false, 'legs', true), true);
  assert.equal(isMeshVisibleForBodyPart('Jutti_left', undefined, true, 'legs', true), true);
  assert.equal(isMeshVisibleForBodyPart('BodyTorsoNeck', 'chest', false, 'legs', true), false);

  // Base-layer top & underwear stay worn ALL the time (even when outer clothes are hidden)
  assert.equal(isMeshVisibleForBodyPart('RibbedTankTop', 'tankTop', false, 'full', false), true);
  assert.equal(isMeshVisibleForBodyPart('leftTankStrap', 'tankTop', false, 'full', false), true);
  assert.equal(isMeshVisibleForBodyPart('ShortsPelvis', 'shorts', false, 'full', false), true);
  assert.equal(isMeshVisibleForBodyPart('leftShortsCuff', 'shorts', false, 'full', false), true);
  assert.equal(isMeshVisibleForBodyPart('RibbedTankTop', 'tankTop', false, 'torso', false), true);
  assert.equal(isMeshVisibleForBodyPart('ShortsPelvis', 'shorts', false, 'torso', false), true);
  assert.equal(isMeshVisibleForBodyPart('leftShortsCuff', 'shorts', false, 'legs', false), true);
  assert.equal(isMeshVisibleForBodyPart('RibbedTankTop', 'tankTop', false, 'hands', false), false);
  assert.equal(isMeshVisibleForBodyPart('ShortsPelvis', 'shorts', false, 'feet', false), false);

  // Feet shows foot/toes/toenails/juttis only
  assert.equal(isMeshVisibleForBodyPart('left_foot', 'foot', false, 'feet', false), true);
  assert.equal(isMeshVisibleForBodyPart('Jutti_left', undefined, true, 'feet', true), true);
  assert.equal(isMeshVisibleForBodyPart('PalazzoMesh', 'palazzo', false, 'feet', true), false);
  assert.equal(isMeshVisibleForBodyPart('leftPalm', 'hand', false, 'feet', true), false);
});

test('getHandAsymmetry introduces subtle left-right organic variation', () => {
  const left = getHandAsymmetry('left');
  const right = getHandAsymmetry('right');
  assert.notEqual(left.veinPhase, right.veinPhase);
  assert.notEqual(left.padScale, right.padScale);
  assert.ok(Math.abs(left.padScale - right.padScale) < 0.05);
  assert.ok(Math.abs(left.palmWidthScale - right.palmWidthScale) < 0.03);
});

test('computeHandSoftTissueActivations reacts correctly to open, fist, and wrist flexion', () => {
  const open = computeHandSoftTissueActivations(HAND_GESTURES.open, 0);
  const fist = computeHandSoftTissueActivations(HAND_GESTURES.fist, 0.7);

  assert.ok(open.tendonBowstring > fist.tendonBowstring);
  assert.ok(fist.knuckleTighten > open.knuckleTighten);
  assert.ok(fist.palmCompress > open.palmCompress);
  assert.ok(fist.thenarPuff > open.thenarPuff);
  assert.ok(fist.wristFlexBulge > open.wristFlexBulge);
});

test('hand inspection pose and gestures apply subtle organic asymmetry', () => {
  const insp = sampleHandInspectionPose(1.0, null);
  assert.ok(insp.leftArm.elbowBend > 1.2 && insp.rightArm.elbowBend > 1.2);
  // Left presented palmar-3/4 (negative wristTwist), right dorsal-3/4 (positive wristTwist)
  assert.ok(insp.leftArm.hand.wristTwist < -0.5);
  assert.ok(insp.rightArm.hand.wristTwist > 0.5);

  const peacePose = applyHandGestureOverride(sampleHandInspectionPose(0.5, null), 'peace', 0.5);
  assert.ok(peacePose.leftArm.hand.fingers.index < 0.1);
  assert.ok(peacePose.leftArm.hand.fingers.middle < 0.1);
  assert.ok(peacePose.leftArm.hand.fingers.ring > 0.85);
  assert.ok(peacePose.leftArm.hand.fingers.pinky > 0.85);
  assert.notEqual(
    peacePose.leftArm.hand.fingers.index,
    peacePose.rightArm.hand.fingers.index
  );
});
