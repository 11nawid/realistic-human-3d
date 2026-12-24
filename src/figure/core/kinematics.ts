import { clamp, damp } from './math';
import type {
  ArmPose,
  CharacterPose,
  FingerName,
  FingerPose,
  HandGesture,
  HandJointPose,
  HandSide,
  LegPose,
  MotionPreset,
} from './types';

export const FINGER_NAMES: readonly FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

export const JOINT_LIMITS = {
  pelvisY: [-0.14, 0.08] as const,
  pelvisX: [-0.12, 0.12] as const,
  pelvisZ: [-0.12, 0.12] as const,
  pelvisPitch: [-0.35, 0.45] as const,
  pelvisYaw: [-0.55, 0.55] as const,
  pelvisRoll: [-0.28, 0.28] as const,
  spinePitch: [-0.35, 0.5] as const,
  spineYaw: [-0.45, 0.45] as const,
  spineRoll: [-0.28, 0.28] as const,
  chestPitch: [-0.3, 0.42] as const,
  chestYaw: [-0.45, 0.45] as const,
  chestRoll: [-0.25, 0.25] as const,
  neckPitch: [-0.35, 0.4] as const,
  neckYaw: [-0.55, 0.55] as const,
  neckRoll: [-0.3, 0.3] as const,
  clavicleLift: [-0.12, 0.28] as const,
  shoulderLift: [-0.08, 2.35] as const,
  shoulderSwing: [-0.85, 2.4] as const,
  shoulderTwist: [-1.1, 1.1] as const,
  elbowBend: [0, 2.45] as const,
  wristFlex: [-0.95, 0.95] as const,
  wristTilt: [-0.45, 0.45] as const,
  wristTwist: [-1.15, 1.15] as const,
  fingerCurl: [0, 1] as const,
  fingerSpread: [-0.15, 1] as const,
  hipSwing: [-0.85, 1.45] as const,
  hipAbduct: [-0.28, 0.9] as const,
  hipTwist: [-0.7, 0.7] as const,
  kneeBend: [0, 2.3] as const,
  anklePitch: [-0.55, 0.75] as const,
  ankleRoll: [-0.35, 0.35] as const,
  toeCurl: [-0.35, 0.75] as const,
};

export const HAND_GESTURES: Record<HandGesture, FingerPose> = {
  rest: { thumb: 0.06, index: 0.09, middle: 0.12, ring: 0.15, pinky: 0.18, spread: 0.10 },
  open: { thumb: 0.02, index: 0.02, middle: 0.02, ring: 0.03, pinky: 0.05, spread: 0.72 },
  fist: { thumb: 0.66, index: 0.94, middle: 0.96, ring: 0.97, pinky: 0.97, spread: -0.02 },
  point: { thumb: 0.64, index: 0.03, middle: 0.92, ring: 0.95, pinky: 0.95, spread: 0.08 },
  pinch: { thumb: 0.52, index: 0.62, middle: 0.22, ring: 0.28, pinky: 0.35, spread: 0.20 },
  grip: { thumb: 0.58, index: 0.72, middle: 0.78, ring: 0.82, pinky: 0.85, spread: 0.08 },
  peace: { thumb: 0.68, index: 0.03, middle: 0.03, ring: 0.94, pinky: 0.96, spread: 0.62 },
};

export function cloneFingerPose(p: FingerPose): FingerPose {
  return {
    thumb: p.thumb,
    index: p.index,
    middle: p.middle,
    ring: p.ring,
    pinky: p.pinky,
    spread: p.spread,
  };
}

export function createZeroPose(): CharacterPose {
  const zeroFingers = (): FingerPose => ({
    thumb: 0,
    index: 0,
    middle: 0,
    ring: 0,
    pinky: 0,
    spread: 0,
  });
  const zeroArm = (): ArmPose => ({
    clavicleLift: 0,
    shoulderLift: 0,
    shoulderSwing: 0,
    shoulderTwist: 0,
    elbowBend: 0,
    hand: { wristFlex: 0, wristTilt: 0, wristTwist: 0, fingers: zeroFingers() },
  });
  const zeroLeg = (): LegPose => ({
    hipSwing: 0,
    hipAbduct: 0,
    hipTwist: 0,
    kneeBend: 0,
    anklePitch: 0,
    ankleRoll: 0,
    toeCurl: 0,
  });
  return {
    pelvisY: 0,
    pelvisX: 0,
    pelvisZ: 0,
    pelvisPitch: 0,
    pelvisYaw: 0,
    pelvisRoll: 0,
    spinePitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    chestPitch: 0,
    chestYaw: 0,
    chestRoll: 0,
    neckPitch: 0,
    neckYaw: 0,
    neckRoll: 0,
    leftArm: zeroArm(),
    rightArm: zeroArm(),
    leftLeg: zeroLeg(),
    rightLeg: zeroLeg(),
  };
}

export function createRestPose(): CharacterPose {
  return {
    pelvisY: 0,
    pelvisX: 0,
    pelvisZ: 0,
    pelvisPitch: 0.02,
    pelvisYaw: 0,
    pelvisRoll: 0,
    spinePitch: -0.015,
    spineYaw: 0,
    spineRoll: 0,
    chestPitch: -0.01,
    chestYaw: 0,
    chestRoll: 0,
    neckPitch: 0,
    neckYaw: 0,
    neckRoll: 0,
    leftArm: {
      clavicleLift: 0,
      shoulderLift: 0.19,
      shoulderSwing: 0.02,
      shoulderTwist: 0.08,
      elbowBend: 0.16,
      hand: {
        wristFlex: 0.05,
        wristTilt: -0.02,
        wristTwist: -0.1,
        fingers: cloneFingerPose(HAND_GESTURES.rest),
      },
    },
    rightArm: {
      clavicleLift: 0,
      shoulderLift: 0.19,
      shoulderSwing: 0.02,
      shoulderTwist: 0.08,
      elbowBend: 0.16,
      hand: {
        wristFlex: 0.05,
        wristTilt: -0.02,
        wristTwist: -0.1,
        fingers: cloneFingerPose(HAND_GESTURES.rest),
      },
    },
    leftLeg: {
      hipSwing: 0.0,
      hipAbduct: 0.025,
      hipTwist: 0.08,
      kneeBend: 0.03,
      anklePitch: -0.01,
      ankleRoll: 0,
      toeCurl: 0.02,
    },
    rightLeg: {
      hipSwing: 0.0,
      hipAbduct: 0.025,
      hipTwist: 0.08,
      kneeBend: 0.03,
      anklePitch: -0.01,
      ankleRoll: 0,
      toeCurl: 0.02,
    },
  };
}

export function clonePose(pose: CharacterPose): CharacterPose {
  return {
    pelvisY: pose.pelvisY,
    pelvisX: pose.pelvisX,
    pelvisZ: pose.pelvisZ,
    pelvisPitch: pose.pelvisPitch,
    pelvisYaw: pose.pelvisYaw,
    pelvisRoll: pose.pelvisRoll,
    spinePitch: pose.spinePitch,
    spineYaw: pose.spineYaw,
    spineRoll: pose.spineRoll,
    chestPitch: pose.chestPitch,
    chestYaw: pose.chestYaw,
    chestRoll: pose.chestRoll,
    neckPitch: pose.neckPitch,
    neckYaw: pose.neckYaw,
    neckRoll: pose.neckRoll,
    leftArm: {
      ...pose.leftArm,
      hand: { ...pose.leftArm.hand, fingers: cloneFingerPose(pose.leftArm.hand.fingers) },
    },
    rightArm: {
      ...pose.rightArm,
      hand: { ...pose.rightArm.hand, fingers: cloneFingerPose(pose.rightArm.hand.fingers) },
    },
    leftLeg: { ...pose.leftLeg },
    rightLeg: { ...pose.rightLeg },
  };
}

export function addPoseOffset(base: CharacterPose, offset: CharacterPose): CharacterPose {
  const addArm = (a: ArmPose, b: ArmPose): ArmPose => ({
    clavicleLift: a.clavicleLift + b.clavicleLift,
    shoulderLift: a.shoulderLift + b.shoulderLift,
    shoulderSwing: a.shoulderSwing + b.shoulderSwing,
    shoulderTwist: a.shoulderTwist + b.shoulderTwist,
    elbowBend: a.elbowBend + b.elbowBend,
    hand: {
      wristFlex: a.hand.wristFlex + b.hand.wristFlex,
      wristTilt: a.hand.wristTilt + b.hand.wristTilt,
      wristTwist: a.hand.wristTwist + b.hand.wristTwist,
      fingers: {
        thumb: a.hand.fingers.thumb + b.hand.fingers.thumb,
        index: a.hand.fingers.index + b.hand.fingers.index,
        middle: a.hand.fingers.middle + b.hand.fingers.middle,
        ring: a.hand.fingers.ring + b.hand.fingers.ring,
        pinky: a.hand.fingers.pinky + b.hand.fingers.pinky,
        spread: a.hand.fingers.spread + b.hand.fingers.spread,
      },
    },
  });
  const addLeg = (a: LegPose, b: LegPose): LegPose => ({
    hipSwing: a.hipSwing + b.hipSwing,
    hipAbduct: a.hipAbduct + b.hipAbduct,
    hipTwist: a.hipTwist + b.hipTwist,
    kneeBend: a.kneeBend + b.kneeBend,
    anklePitch: a.anklePitch + b.anklePitch,
    ankleRoll: a.ankleRoll + b.ankleRoll,
    toeCurl: a.toeCurl + b.toeCurl,
  });
  return clampPose({
    pelvisY: base.pelvisY + offset.pelvisY,
    pelvisX: base.pelvisX + offset.pelvisX,
    pelvisZ: base.pelvisZ + offset.pelvisZ,
    pelvisPitch: base.pelvisPitch + offset.pelvisPitch,
    pelvisYaw: base.pelvisYaw + offset.pelvisYaw,
    pelvisRoll: base.pelvisRoll + offset.pelvisRoll,
    spinePitch: base.spinePitch + offset.spinePitch,
    spineYaw: base.spineYaw + offset.spineYaw,
    spineRoll: base.spineRoll + offset.spineRoll,
    chestPitch: base.chestPitch + offset.chestPitch,
    chestYaw: base.chestYaw + offset.chestYaw,
    chestRoll: base.chestRoll + offset.chestRoll,
    neckPitch: base.neckPitch + offset.neckPitch,
    neckYaw: base.neckYaw + offset.neckYaw,
    neckRoll: base.neckRoll + offset.neckRoll,
    leftArm: addArm(base.leftArm, offset.leftArm),
    rightArm: addArm(base.rightArm, offset.rightArm),
    leftLeg: addLeg(base.leftLeg, offset.leftLeg),
    rightLeg: addLeg(base.rightLeg, offset.rightLeg),
  });
}

function clampArm(arm: ArmPose): ArmPose {
  return {
    clavicleLift: clamp(arm.clavicleLift, JOINT_LIMITS.clavicleLift[0], JOINT_LIMITS.clavicleLift[1]),
    shoulderLift: clamp(arm.shoulderLift, JOINT_LIMITS.shoulderLift[0], JOINT_LIMITS.shoulderLift[1]),
    shoulderSwing: clamp(arm.shoulderSwing, JOINT_LIMITS.shoulderSwing[0], JOINT_LIMITS.shoulderSwing[1]),
    shoulderTwist: clamp(arm.shoulderTwist, JOINT_LIMITS.shoulderTwist[0], JOINT_LIMITS.shoulderTwist[1]),
    elbowBend: clamp(arm.elbowBend, JOINT_LIMITS.elbowBend[0], JOINT_LIMITS.elbowBend[1]),
    hand: {
      wristFlex: clamp(arm.hand.wristFlex, JOINT_LIMITS.wristFlex[0], JOINT_LIMITS.wristFlex[1]),
      wristTilt: clamp(arm.hand.wristTilt, JOINT_LIMITS.wristTilt[0], JOINT_LIMITS.wristTilt[1]),
      wristTwist: clamp(arm.hand.wristTwist, JOINT_LIMITS.wristTwist[0], JOINT_LIMITS.wristTwist[1]),
      fingers: {
        thumb: clamp(arm.hand.fingers.thumb, JOINT_LIMITS.fingerCurl[0], JOINT_LIMITS.fingerCurl[1]),
        index: clamp(arm.hand.fingers.index, JOINT_LIMITS.fingerCurl[0], JOINT_LIMITS.fingerCurl[1]),
        middle: clamp(arm.hand.fingers.middle, JOINT_LIMITS.fingerCurl[0], JOINT_LIMITS.fingerCurl[1]),
        ring: clamp(arm.hand.fingers.ring, JOINT_LIMITS.fingerCurl[0], JOINT_LIMITS.fingerCurl[1]),
        pinky: clamp(arm.hand.fingers.pinky, JOINT_LIMITS.fingerCurl[0], JOINT_LIMITS.fingerCurl[1]),
        spread: clamp(arm.hand.fingers.spread, JOINT_LIMITS.fingerSpread[0], JOINT_LIMITS.fingerSpread[1]),
      },
    },
  };
}

function clampLeg(leg: LegPose): LegPose {
  return {
    hipSwing: clamp(leg.hipSwing, JOINT_LIMITS.hipSwing[0], JOINT_LIMITS.hipSwing[1]),
    hipAbduct: clamp(leg.hipAbduct, JOINT_LIMITS.hipAbduct[0], JOINT_LIMITS.hipAbduct[1]),
    hipTwist: clamp(leg.hipTwist, JOINT_LIMITS.hipTwist[0], JOINT_LIMITS.hipTwist[1]),
    kneeBend: clamp(leg.kneeBend, JOINT_LIMITS.kneeBend[0], JOINT_LIMITS.kneeBend[1]),
    anklePitch: clamp(leg.anklePitch, JOINT_LIMITS.anklePitch[0], JOINT_LIMITS.anklePitch[1]),
    ankleRoll: clamp(leg.ankleRoll, JOINT_LIMITS.ankleRoll[0], JOINT_LIMITS.ankleRoll[1]),
    toeCurl: clamp(leg.toeCurl, JOINT_LIMITS.toeCurl[0], JOINT_LIMITS.toeCurl[1]),
  };
}

export function clampPose(pose: CharacterPose): CharacterPose {
  return {
    pelvisY: clamp(pose.pelvisY, JOINT_LIMITS.pelvisY[0], JOINT_LIMITS.pelvisY[1]),
    pelvisX: clamp(pose.pelvisX, JOINT_LIMITS.pelvisX[0], JOINT_LIMITS.pelvisX[1]),
    pelvisZ: clamp(pose.pelvisZ, JOINT_LIMITS.pelvisZ[0], JOINT_LIMITS.pelvisZ[1]),
    pelvisPitch: clamp(pose.pelvisPitch, JOINT_LIMITS.pelvisPitch[0], JOINT_LIMITS.pelvisPitch[1]),
    pelvisYaw: clamp(pose.pelvisYaw, JOINT_LIMITS.pelvisYaw[0], JOINT_LIMITS.pelvisYaw[1]),
    pelvisRoll: clamp(pose.pelvisRoll, JOINT_LIMITS.pelvisRoll[0], JOINT_LIMITS.pelvisRoll[1]),
    spinePitch: clamp(pose.spinePitch, JOINT_LIMITS.spinePitch[0], JOINT_LIMITS.spinePitch[1]),
    spineYaw: clamp(pose.spineYaw, JOINT_LIMITS.spineYaw[0], JOINT_LIMITS.spineYaw[1]),
    spineRoll: clamp(pose.spineRoll, JOINT_LIMITS.spineRoll[0], JOINT_LIMITS.spineRoll[1]),
    chestPitch: clamp(pose.chestPitch, JOINT_LIMITS.chestPitch[0], JOINT_LIMITS.chestPitch[1]),
    chestYaw: clamp(pose.chestYaw, JOINT_LIMITS.chestYaw[0], JOINT_LIMITS.chestYaw[1]),
    chestRoll: clamp(pose.chestRoll, JOINT_LIMITS.chestRoll[0], JOINT_LIMITS.chestRoll[1]),
    neckPitch: clamp(pose.neckPitch, JOINT_LIMITS.neckPitch[0], JOINT_LIMITS.neckPitch[1]),
    neckYaw: clamp(pose.neckYaw, JOINT_LIMITS.neckYaw[0], JOINT_LIMITS.neckYaw[1]),
    neckRoll: clamp(pose.neckRoll, JOINT_LIMITS.neckRoll[0], JOINT_LIMITS.neckRoll[1]),
    leftArm: clampArm(pose.leftArm),
    rightArm: clampArm(pose.rightArm),
    leftLeg: clampLeg(pose.leftLeg),
    rightLeg: clampLeg(pose.rightLeg),
  };
}

export function mirrorPoseFromSide(pose: CharacterPose, source: HandSide): CharacterPose {
  const next = clonePose(pose);
  if (source === 'left') {
    next.rightArm = {
      ...next.leftArm,
      hand: { ...next.leftArm.hand, fingers: cloneFingerPose(next.leftArm.hand.fingers) },
    };
    next.rightLeg = { ...next.leftLeg };
  } else {
    next.leftArm = {
      ...next.rightArm,
      hand: { ...next.rightArm.hand, fingers: cloneFingerPose(next.rightArm.hand.fingers) },
    };
    next.leftLeg = { ...next.rightLeg };
  }
  return next;
}

function sampleWalkLeg(phase: number): LegPose {
  const theta = (((phase % 1) + 1) % 1) * Math.PI * 2;
  const hipSwing = Math.cos(theta) * 0.42 - 0.03;
  const swingKnee = Math.max(0, -Math.sin(theta - 0.25));
  const loadingKnee = Math.exp(-Math.pow((((phase % 1) + 1) % 1 - 0.14) / 0.11, 2)) * 0.24;
  const kneeBend = 0.05 + Math.pow(swingKnee, 1.35) * 0.92 + loadingKnee;
  const anklePitch =
    -Math.cos(theta - 0.18) * 0.18 +
    Math.exp(-Math.pow((((phase % 1) + 1) % 1 - 0.50) / 0.11, 2)) * 0.34;
  const toeCurl = Math.exp(-Math.pow((((phase % 1) + 1) % 1 - 0.48) / 0.12, 2)) * -0.26 + 0.06;

  return {
    hipSwing,
    hipAbduct: 0.015 + Math.sin(theta) * 0.02,
    hipTwist: 0.06 + Math.cos(theta) * 0.04,
    kneeBend,
    anklePitch,
    ankleRoll: Math.sin(theta) * 0.03,
    toeCurl,
  };
}

export function sampleStandPose(timeSec: number): CharacterPose {
  const pose = createRestPose();
  const breath = Math.sin(timeSec * 1.45);
  const micro = Math.sin(timeSec * 0.55);

  pose.pelvisX = micro * 0.004;
  pose.pelvisRoll = -micro * 0.008;
  pose.chestPitch = -0.01 + breath * 0.014;
  pose.spinePitch = -0.015 - breath * 0.007;
  pose.neckPitch = -breath * 0.008;

  pose.leftArm.clavicleLift = Math.max(0, breath) * 0.014;
  pose.rightArm.clavicleLift = Math.max(0, breath) * 0.014;
  pose.leftArm.shoulderLift = 0.145 + breath * 0.008 + micro * .006;
  pose.rightArm.shoulderLift = 0.161 + breath * 0.007 - micro * .004;
  pose.neckRoll = micro * .012;
  pose.neckYaw = Math.sin(timeSec * .32) * .013;
  // Relaxed digital cascade: little finger flexes slightly more than the
  // index and the fingers rest close together. Gesture controls retain their
  // original full ranges.
  for(const arm of [pose.leftArm,pose.rightArm]){
    arm.hand.fingers={thumb:.10,index:.14+breath*.009,middle:.18+breath*.01,ring:.22,pinky:.26,spread:-.055};
  }
  return clampPose(pose);
}

export function sampleWalkPose(phase: number): CharacterPose {
  const p = ((phase % 1) + 1) % 1;
  const theta = p * Math.PI * 2;
  const pose = createRestPose();

  pose.pelvisY = -Math.cos(theta * 2) * 0.026 - 0.016;
  pose.pelvisX = Math.sin(theta) * 0.024;
  pose.pelvisYaw = Math.cos(theta) * 0.13;
  pose.pelvisRoll = -Math.sin(theta) * 0.07;
  pose.pelvisPitch = 0.055 + Math.cos(theta * 2) * 0.018;

  pose.spineYaw = -pose.pelvisYaw * 0.55;
  pose.chestYaw = -pose.pelvisYaw * 0.65;
  pose.spineRoll = -pose.pelvisRoll * 0.5;
  pose.chestRoll = -pose.pelvisRoll * 0.45;
  pose.spinePitch = 0.02;
  pose.chestPitch = 0.015;
  pose.neckYaw = pose.pelvisYaw * 0.25;
  pose.neckPitch = -0.02;

  pose.leftLeg = sampleWalkLeg(p);
  pose.rightLeg = sampleWalkLeg(p + 0.5);

  const leftArmSwing = -Math.cos(theta) * 0.38 + 0.05;
  const rightArmSwing = Math.cos(theta) * 0.38 + 0.05;

  pose.leftArm.shoulderLift = 0.15 + Math.max(0, -Math.cos(theta)) * 0.03;
  pose.leftArm.shoulderSwing = leftArmSwing;
  pose.leftArm.shoulderTwist = 0.06 - Math.cos(theta) * 0.05;
  pose.leftArm.elbowBend = 0.28 + Math.max(0, leftArmSwing) * 0.65;
  pose.leftArm.hand.wristFlex = 0.04 + Math.cos(theta - 0.3) * 0.06;
  pose.leftArm.hand.fingers = {
    thumb: 0.28,
    index: 0.36 + Math.sin(theta) * 0.04,
    middle: 0.42 + Math.sin(theta) * 0.04,
    ring: 0.48 + Math.sin(theta) * 0.04,
    pinky: 0.54 + Math.sin(theta) * 0.04,
    spread: 0.05,
  };

  pose.rightArm.shoulderLift = 0.15 + Math.max(0, Math.cos(theta)) * 0.03;
  pose.rightArm.shoulderSwing = rightArmSwing;
  pose.rightArm.shoulderTwist = 0.06 + Math.cos(theta) * 0.05;
  pose.rightArm.elbowBend = 0.28 + Math.max(0, rightArmSwing) * 0.65;
  pose.rightArm.hand.wristFlex = 0.04 - Math.cos(theta - 0.3) * 0.06;
  pose.rightArm.hand.fingers = {
    thumb: 0.28,
    index: 0.36 - Math.sin(theta) * 0.04,
    middle: 0.42 - Math.sin(theta) * 0.04,
    ring: 0.48 - Math.sin(theta) * 0.04,
    pinky: 0.54 - Math.sin(theta) * 0.04,
    spread: 0.05,
  };

  return clampPose(pose);
}

export function sampleWavePose(timeSec: number): CharacterPose {
  const pose = sampleStandPose(timeSec);
  const wave = Math.sin(timeSec * 3.8);
  const ripple = (offset: number) => 0.04 + 0.08 * (0.5 + 0.5 * Math.sin(timeSec * 3.8 + offset));

  pose.spineRoll = -0.05;
  pose.chestRoll = -0.04;
  pose.chestYaw = 0.08;
  pose.neckRoll = 0.05;

  pose.rightArm.clavicleLift = 0.16;
  pose.rightArm.shoulderLift = 1.62 + wave * 0.06;
  pose.rightArm.shoulderSwing = 0.42;
  pose.rightArm.shoulderTwist = -0.25;
  pose.rightArm.elbowBend = 1.25 + wave * 0.28;
  pose.rightArm.hand.wristTwist = -0.65;
  pose.rightArm.hand.wristTilt = wave * 0.26;
  pose.rightArm.hand.wristFlex = -0.08;
  pose.rightArm.hand.fingers = {
    thumb: 0.08,
    index: ripple(0.0),
    middle: ripple(0.35),
    ring: ripple(0.7),
    pinky: ripple(1.05),
    spread: 0.58 + 0.1 * wave,
  };

  pose.leftArm.shoulderLift = 0.18;
  pose.leftArm.elbowBend = 0.22;
  return clampPose(pose);
}

export function sampleHandsShowcasePose(timeSec: number): CharacterPose {
  const pose = sampleStandPose(timeSec);
  const cycle = timeSec * 1.25;
  const fCurl = (phaseShift: number) =>
    clamp(0.10 + 0.78 * Math.pow(0.5 + 0.5 * Math.sin(cycle + phaseShift), 1.38), 0.02, 0.96);

  // Subtle organic left/right timing and angle asymmetry so hands never move like mirrored clones
  pose.leftArm.shoulderLift = 0.10;
  pose.leftArm.shoulderSwing = 0.58;
  pose.leftArm.shoulderTwist = -0.44;
  pose.leftArm.elbowBend = 1.24;
  pose.leftArm.hand.wristTwist = -0.92 + Math.sin(cycle * 0.55) * 0.34;
  pose.leftArm.hand.wristFlex = -0.16 + Math.cos(cycle * 0.65) * 0.11;
  pose.leftArm.hand.wristTilt = 0.04 + Math.sin(cycle * 0.42) * 0.06;
  pose.leftArm.hand.fingers = {
    thumb: clamp(0.14 + 0.46 * (0.5 + 0.5 * Math.sin(cycle * 0.78)), 0, 1),
    index: fCurl(0.0),
    middle: fCurl(0.52),
    ring: fCurl(1.06),
    pinky: fCurl(1.60),
    spread: 0.28 + 0.24 * Math.sin(cycle * 0.48),
  };

  pose.rightArm.shoulderLift = 0.12;
  pose.rightArm.shoulderSwing = 0.54;
  pose.rightArm.shoulderTwist = -0.40;
  pose.rightArm.elbowBend = 1.19;
  pose.rightArm.hand.wristTwist = 0.72 - Math.sin(cycle * 0.58 + 0.35) * 0.34;
  pose.rightArm.hand.wristFlex = -0.12 + Math.sin(cycle * 0.68 + 0.2) * 0.11;
  pose.rightArm.hand.wristTilt = -0.05 + Math.cos(cycle * 0.46) * 0.06;
  pose.rightArm.hand.fingers = {
    thumb: clamp(0.16 + 0.44 * (0.5 + 0.5 * Math.sin(cycle * 0.82 + 0.7)), 0, 1),
    index: fCurl(1.75),
    middle: fCurl(1.18),
    ring: fCurl(0.60),
    pinky: fCurl(0.05),
    spread: 0.26 + 0.22 * Math.cos(cycle * 0.52 + 0.3),
  };

  return clampPose(pose);
}

/**
 * Pure macro inspection pose bringing both hands close together at chest height:
 * left hand presented palmar-3/4 toward the camera and right hand dorsal-3/4 so both
 * palmar creases/fingerprints and dorsal veins/knuckles/nails read clearly side-by-side.
 */
export function sampleHandInspectionPose(timeSec: number, gesture: HandGesture | null): CharacterPose {
  const pose = sampleStandPose(timeSec);
  const breathe = Math.sin(timeSec * 0.9);
  const sway = gesture ? Math.sin(timeSec * 0.7) * 0.025 : Math.sin(timeSec * 0.95) * 0.08;

  // Upright graceful presentation facing the camera so full silhouettes, webs, nails & palms read crisply
  pose.leftArm.clavicleLift = 0.02;
  pose.leftArm.shoulderLift = 0.25;
  pose.leftArm.shoulderSwing = 0.34;
  pose.leftArm.shoulderTwist = -0.35;
  pose.leftArm.elbowBend = 1.66 + breathe * 0.012;
  // Palmar view facing camera (+Z) with thumb gently outward
  pose.leftArm.hand.wristTwist = -1.28 + sway;
  pose.leftArm.hand.wristFlex = -0.06 + breathe * 0.02;
  pose.leftArm.hand.wristTilt = 0.02;

  pose.rightArm.clavicleLift = 0.015;
  pose.rightArm.shoulderLift = 0.26;
  pose.rightArm.shoulderSwing = 0.33;
  pose.rightArm.shoulderTwist = -0.33;
  pose.rightArm.elbowBend = 1.64 - breathe * 0.012;
  // Dorsal view facing camera (+Z) so tendons, veins, knuckles & sculpted nails shine
  pose.rightArm.hand.wristTwist = 1.24 - sway * 0.85;
  pose.rightArm.hand.wristFlex = -0.04 - breathe * 0.018;
  pose.rightArm.hand.wristTilt = -0.02;

  if (gesture) {
    return applyHandGestureOverride(pose, gesture, timeSec);
  }

  // Soft natural rest asymmetry when inspecting without a locked gesture
  pose.leftArm.hand.fingers = {
    thumb: 0.14 + breathe * 0.02,
    index: 0.16 + breathe * 0.025,
    middle: 0.22 + breathe * 0.025,
    ring: 0.29 + breathe * 0.022,
    pinky: 0.36 + breathe * 0.02,
    spread: 0.28 + Math.sin(timeSec * 0.55) * 0.06,
  };
  pose.rightArm.hand.fingers = {
    thumb: 0.12 - breathe * 0.015,
    index: 0.14 - breathe * 0.02,
    middle: 0.19 - breathe * 0.02,
    ring: 0.25 - breathe * 0.018,
    pinky: 0.32 - breathe * 0.016,
    spread: 0.30 + Math.cos(timeSec * 0.52) * 0.05,
  };

  return clampPose(pose);
}

/**
 * Applies a chosen hand gesture to both hands with delicate organic micro-asymmetry
 * and breathing drift so poses never feel frozen or robotically mirrored.
 */
export function applyHandGestureOverride(
  pose: CharacterPose,
  gesture: HandGesture,
  timeSec: number
): CharacterPose {
  const g = HAND_GESTURES[gesture];
  const drift = Math.sin(timeSec * 1.15) * 0.018;
  const micro = Math.cos(timeSec * 0.85) * 0.014;

  pose.leftArm.hand.fingers = {
    thumb: clamp(g.thumb + drift * 0.5, 0, 1),
    index: clamp(g.index + drift, 0, 1),
    middle: clamp(g.middle + micro, 0, 1),
    ring: clamp(g.ring - drift * 0.4, 0, 1),
    pinky: clamp(g.pinky + micro * 0.6, 0, 1),
    spread: clamp(g.spread + drift * 0.4, -0.15, 1),
  };

  // Slight organic offset on the right hand (~2–4%) so fingers read as naturally human
  pose.rightArm.hand.fingers = {
    thumb: clamp(g.thumb - micro * 0.5 + 0.012, 0, 1),
    index: clamp(g.index - drift * 0.7 + 0.015, 0, 1),
    middle: clamp(g.middle + drift * 0.5 - 0.010, 0, 1),
    ring: clamp(g.ring + micro * 0.6 + 0.018, 0, 1),
    pinky: clamp(g.pinky - micro * 0.4 + 0.014, 0, 1),
    spread: clamp(g.spread - micro * 0.4 - 0.015, -0.15, 1),
  };

  return clampPose(pose);
}

export function sampleContrappostoPose(timeSec: number): CharacterPose {
  const pose = sampleStandPose(timeSec);
  const breath = Math.sin(timeSec * 1.2);

  pose.pelvisY = -0.025;
  pose.pelvisX = 0.048;
  pose.pelvisRoll = -0.095;
  pose.pelvisYaw = -0.16;
  pose.spineRoll = 0.055;
  pose.chestRoll = 0.065;
  pose.chestYaw = 0.14;
  pose.chestPitch = -0.02 + breath * 0.012;
  pose.neckYaw = 0.06;
  pose.neckRoll = -0.04;

  pose.rightLeg.hipAbduct = 0.02;
  pose.rightLeg.hipSwing = -0.02;
  pose.rightLeg.kneeBend = 0.02;
  pose.rightLeg.hipTwist = 0.08;
  pose.rightLeg.ankleRoll = 0.02;

  pose.leftLeg.hipAbduct = 0.09;
  pose.leftLeg.hipSwing = 0.14;
  pose.leftLeg.hipTwist = 0.14;
  pose.leftLeg.kneeBend = 0.22;
  pose.leftLeg.anklePitch = 0.08;
  pose.leftLeg.toeCurl = -0.04;

  // Viewer's left (model's right arm) hangs relaxed with soft graceful fingers
  pose.rightArm.shoulderLift = 0.22;
  pose.rightArm.shoulderSwing = 0.04;
  pose.rightArm.shoulderTwist = 0.06;
  pose.rightArm.elbowBend = 0.22;
  pose.rightArm.hand.wristFlex = 0.06;
  pose.rightArm.hand.fingers = { thumb: 0.20, index: 0.28, middle: 0.36, ring: 0.44, pinky: 0.50, spread: 0.12 };

  // Viewer's right (model's left arm) bent gracefully with hand resting near waist/hip
  pose.leftArm.shoulderLift = 0.62;
  pose.leftArm.shoulderSwing = -0.06;
  pose.leftArm.shoulderTwist = -0.82;
  pose.leftArm.elbowBend = 1.48;
  pose.leftArm.hand.wristFlex = 0.24;
  pose.leftArm.hand.wristTilt = 0.14;
  pose.leftArm.hand.fingers = { thumb: 0.10, index: 0.28, middle: 0.36, ring: 0.44, pinky: 0.52, spread: 0.24 };

  return clampPose(pose);
}

export function samplePresetPose(preset: MotionPreset, timeSec: number): CharacterPose {
  switch (preset) {
    case 'walk':
      return sampleWalkPose(timeSec * 0.85);
    case 'wave':
      return sampleWavePose(timeSec);
    case 'hands':
      return sampleHandsShowcasePose(timeSec);
    case 'pose':
      return sampleContrappostoPose(timeSec);
    case 'stand':
    default:
      return sampleStandPose(timeSec);
  }
}

export function dampPose(
  current: CharacterPose,
  target: CharacterPose,
  lambda: number,
  dt: number
): CharacterPose {
  const dampHand = (c: HandJointPose, t: HandJointPose): HandJointPose => ({
    wristFlex: damp(c.wristFlex, t.wristFlex, lambda, dt),
    wristTilt: damp(c.wristTilt, t.wristTilt, lambda, dt),
    wristTwist: damp(c.wristTwist, t.wristTwist, lambda, dt),
    fingers: {
      thumb: damp(c.fingers.thumb, t.fingers.thumb, lambda, dt),
      index: damp(c.fingers.index, t.fingers.index, lambda, dt),
      middle: damp(c.fingers.middle, t.fingers.middle, lambda, dt),
      ring: damp(c.fingers.ring, t.fingers.ring, lambda, dt),
      pinky: damp(c.fingers.pinky, t.fingers.pinky, lambda, dt),
      spread: damp(c.fingers.spread, t.fingers.spread, lambda, dt),
    },
  });

  const dampArm = (c: ArmPose, t: ArmPose): ArmPose => ({
    clavicleLift: damp(c.clavicleLift, t.clavicleLift, lambda, dt),
    shoulderLift: damp(c.shoulderLift, t.shoulderLift, lambda, dt),
    shoulderSwing: damp(c.shoulderSwing, t.shoulderSwing, lambda, dt),
    shoulderTwist: damp(c.shoulderTwist, t.shoulderTwist, lambda, dt),
    elbowBend: damp(c.elbowBend, t.elbowBend, lambda, dt),
    hand: dampHand(c.hand, t.hand),
  });

  const dampLeg = (c: LegPose, t: LegPose): LegPose => ({
    hipSwing: damp(c.hipSwing, t.hipSwing, lambda, dt),
    hipAbduct: damp(c.hipAbduct, t.hipAbduct, lambda, dt),
    hipTwist: damp(c.hipTwist, t.hipTwist, lambda, dt),
    kneeBend: damp(c.kneeBend, t.kneeBend, lambda, dt),
    anklePitch: damp(c.anklePitch, t.anklePitch, lambda, dt),
    ankleRoll: damp(c.ankleRoll, t.ankleRoll, lambda, dt),
    toeCurl: damp(c.toeCurl, t.toeCurl, lambda, dt),
  });

  return {
    pelvisY: damp(current.pelvisY, target.pelvisY, lambda, dt),
    pelvisX: damp(current.pelvisX, target.pelvisX, lambda, dt),
    pelvisZ: damp(current.pelvisZ, target.pelvisZ, lambda, dt),
    pelvisPitch: damp(current.pelvisPitch, target.pelvisPitch, lambda, dt),
    pelvisYaw: damp(current.pelvisYaw, target.pelvisYaw, lambda, dt),
    pelvisRoll: damp(current.pelvisRoll, target.pelvisRoll, lambda, dt),
    spinePitch: damp(current.spinePitch, target.spinePitch, lambda, dt),
    spineYaw: damp(current.spineYaw, target.spineYaw, lambda, dt),
    spineRoll: damp(current.spineRoll, target.spineRoll, lambda, dt),
    chestPitch: damp(current.chestPitch, target.chestPitch, lambda, dt),
    chestYaw: damp(current.chestYaw, target.chestYaw, lambda, dt),
    chestRoll: damp(current.chestRoll, target.chestRoll, lambda, dt),
    neckPitch: damp(current.neckPitch, target.neckPitch, lambda, dt),
    neckYaw: damp(current.neckYaw, target.neckYaw, lambda, dt),
    neckRoll: damp(current.neckRoll, target.neckRoll, lambda, dt),
    leftArm: dampArm(current.leftArm, target.leftArm),
    rightArm: dampArm(current.rightArm, target.rightArm),
    leftLeg: dampLeg(current.leftLeg, target.leftLeg),
    rightLeg: dampLeg(current.rightLeg, target.rightLeg),
  };
}
