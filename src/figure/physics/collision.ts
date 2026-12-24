import { ANATOMY, FINGER_NAMES, FINGER_SPECS } from '../core/dimensions';
import { JOINT_LIMITS } from '../core/kinematics';
import { clamp } from '../core/math';
import type { CharacterPose, FingerName, FingerPose, HandSide } from '../core/types';
import { HAND_FINGER_ANATOMY } from '../hands/shared/handAnatomy';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface FingerChainPoints {
  readonly name: FingerName;
  /** [CMC/MCP base, PIP/MCP, DIP/IP, fingertip] */
  readonly pts: readonly [Vec3, Vec3, Vec3, Vec3];
  /** Effective soft-tissue collision radii for segments [p0-p1, p1-p2, p2-p3] */
  readonly radii: readonly [number, number, number];
}

export interface HandCollisionAudit {
  minFingerPairGap: number;
  minThumbFingerGap: number;
  minHandToHandGap: number;
  maxPalmBackDepth: number;
}

interface EllipsoidVolume {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
}

function vAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function vDist(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Exact squared minimum distance between two 3D line segments [a1, a2] and [b1, b2]
 * (Ericson, Real-Time Collision Detection §5.1.9). Handles parallel and degenerate segments.
 */
export function segmentSegmentDistSq(a1: Vec3, a2: Vec3, b1: Vec3, b2: Vec3): number {
  const d1x = a2.x - a1.x;
  const d1y = a2.y - a1.y;
  const d1z = a2.z - a1.z;
  const d2x = b2.x - b1.x;
  const d2y = b2.y - b1.y;
  const d2z = b2.z - b1.z;
  const rx = a1.x - b1.x;
  const ry = a1.y - b1.y;
  const rz = a1.z - b1.z;

  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;

  const EPS = 1e-10;
  let s = 0;
  let t = 0;

  if (a <= EPS && e <= EPS) {
    return rx * rx + ry * ry + rz * rz;
  }
  if (a <= EPS) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > EPS ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  const c1x = a1.x + d1x * s;
  const c1y = a1.y + d1y * s;
  const c1z = a1.z + d1z * s;
  const c2x = b1.x + d2x * t;
  const c2y = b1.y + d2y * t;
  const c2z = b1.z + d2z * t;
  const dx = c1x - c2x;
  const dy = c1y - c2y;
  const dz = c1z - c2z;
  return dx * dx + dy * dy + dz * dz;
}

/** Rotate vector v by Euler angles (YXZ order: R = Ry * Rx * Rz, matching Three.js skeleton). */
function rotYXZ(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const x1 = v.x * cz - v.y * sz;
  const y1 = v.x * sz + v.y * cz;
  const z1 = v.z;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const x2 = x1;
  const y2 = y1 * cx - z1 * sx;
  const z2 = y1 * sx + z1 * cx;
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  return {
    x: x2 * cy + z2 * sy,
    y: y2,
    z: -x2 * sy + z2 * cy,
  };
}

/** Rotate vector v by Euler angles (XZY order: R = Rx * Rz * Ry, matching thumb rest orientation). */
function rotXZY(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x1 = v.x * cy + v.z * sy;
  const y1 = v.y;
  const z1 = -v.x * sy + v.z * cy;
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const x2 = x1 * cz - y1 * sz;
  const y2 = x1 * sz + y1 * cz;
  const z2 = z1;
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  return {
    x: x2,
    y: y2 * cx - z2 * sx,
    z: y2 * sx + z2 * cx,
  };
}

/** Rotate vector v by Euler angles (ZYX order: R = Rz * Ry * Rx, matching shoulder/hip joints). */
function rotZYX(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const x1 = v.x;
  const y1 = v.y * cx - v.z * sx;
  const z1 = v.y * sx + v.z * cx;
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = x1 * cy + z1 * sy;
  const y2 = y1;
  const z2 = -x1 * sy + z1 * cy;
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return {
    x: x2 * cz - y2 * sz,
    y: x2 * sz + y2 * cz,
    z: z2,
  };
}

function rotZ(v: Vec3, rz: number): Vec3 {
  const c = Math.cos(rz);
  const s = Math.sin(rz);
  return {
    x: v.x * c - v.y * s,
    y: v.x * s + v.y * c,
    z: v.z,
  };
}

/** Soft-tissue capsule radii calibrated tightly to actual rendered finger half-widths/depths. */
const FINGER_COLLISION_RADII: Record<FingerName, readonly [number, number, number]> = {
  thumb: [0.0098, 0.0088, 0.0074],
  index: [0.0078, 0.0070, 0.0058],
  middle: [0.0082, 0.0073, 0.0060],
  ring: [0.0076, 0.0068, 0.0056],
  pinky: [0.0066, 0.0059, 0.0049],
};

function getRestFanX(fName: FingerName): number {
  if (fName === 'index') return -0.105;
  if (fName === 'middle') return -0.014;
  if (fName === 'ring') return 0.062;
  return 0.148;
}

/**
 * Computes exact 3D finger joint positions [CMC/MCP, PIP/MCP, DIP/IP, tip] in wrist local space,
 * matching `skeleton.ts` rest transforms and `buildFigure.ts` `applyFingerChain` rotations 1:1.
 */
export function computeHandFingerCapsules(
  fingers: FingerPose,
  side: HandSide
): Record<FingerName, FingerChainPoints> {
  const sign = side === 'left' ? 1 : -1;
  const spread = fingers.spread;
  const result = {} as Record<FingerName, FingerChainPoints>;

  for (const fName of FINGER_NAMES) {
    const spec = FINGER_SPECS[fName];
    const anat = HAND_FINGER_ANATOMY[fName];
    const curl = fingers[fName];
    const p0: Vec3 = { x: spec.baseZ * sign, y: spec.baseY, z: spec.baseX };

    let r1: (v: Vec3) => Vec3;
    let c2: number;
    let c3: number;

    if (fName === 'thumb') {
      const abduct = -spread * 0.28 + curl * 0.24;
      const oppYaw = sign * curl * 0.22;
      const flex1 = -sign * curl * 0.42;
      // q = restQuat * qTmp -> apply qTmp first, then restQuat
      r1 = (v: Vec3) =>
        rotXZY(rotYXZ(v, abduct, oppYaw, flex1), -0.48, -sign * 1.04, -sign * 0.28);
      c2 = -sign * curl * 0.68;
      c3 = -sign * curl * 0.88;
    } else {
      const fanX = getRestFanX(fName);
      const splayX = spread * anat.spreadFactor * (1 - curl * 0.62);
      const convergeX = curl * anat.convergenceFactor;
      const flex1 = -sign * curl * 1.42;
      r1 = (v: Vec3) =>
        rotYXZ(rotYXZ(v, splayX + convergeX, 0, flex1), fanX, 0, -sign * 0.02);
      c2 = -sign * curl * 1.66;
      c3 = -sign * curl * 1.18;
    }

    const r2 = (v: Vec3) => r1(rotZ(v, c2));
    const r3 = (v: Vec3) => r2(rotZ(v, c3));

    const p1 = vAdd(p0, r1({ x: 0, y: -spec.lengths[0], z: 0 }));
    const p2 = vAdd(p1, r2({ x: 0, y: -spec.lengths[1], z: 0 }));
    const p3 = vAdd(p2, r3({ x: 0, y: -spec.lengths[2], z: 0 }));

    result[fName] = {
      name: fName,
      pts: [p0, p1, p2, p3],
      radii: FINGER_COLLISION_RADII[fName],
    };
  }

  return result;
}

interface LimbFK {
  shoulder: Vec3;
  elbow: Vec3;
  wrist: Vec3;
  wristRot: (v: Vec3) => Vec3;
  palm: Vec3;
  palmDist: Vec3;
  tip: Vec3;
  hip: Vec3;
  knee: Vec3;
  ankle: Vec3;
  foot: Vec3;
}

function computeBodyFK(pose: CharacterPose): {
  pelvis: Vec3;
  spine: Vec3;
  chest: Vec3;
  left: LimbFK;
  right: LimbFK;
} {
  const pelvis: Vec3 = {
    x: pose.pelvisX,
    y: ANATOMY.hipJointY + pose.pelvisY,
    z: pose.pelvisZ,
  };
  const pelvisRot = (v: Vec3) => rotYXZ(v, pose.pelvisPitch, pose.pelvisYaw, pose.pelvisRoll);

  const spineLocal = { x: 0, y: 0.99 - ANATOMY.hipJointY, z: 0 };
  const spine = vAdd(pelvis, pelvisRot(spineLocal));
  const spineRot = (v: Vec3) =>
    pelvisRot(rotYXZ(v, pose.spinePitch, pose.spineYaw, pose.spineRoll));

  const chestLocal = { x: 0, y: 1.15 - 0.99, z: 0 };
  const chest = vAdd(spine, spineRot(chestLocal));
  const chestRot = (v: Vec3) =>
    spineRot(rotYXZ(v, pose.chestPitch, pose.chestYaw, pose.chestRoll));

  const buildSide = (side: HandSide): LimbFK => {
    const sign = side === 'left' ? 1 : -1;
    const arm = side === 'left' ? pose.leftArm : pose.rightArm;
    const leg = side === 'left' ? pose.leftLeg : pose.rightLeg;

    const clavPivot = vAdd(
      chest,
      chestRot({ x: sign * ANATOMY.claviclePivotX, y: ANATOMY.claviclePivotY - 1.15, z: -0.008 })
    );
    const autoClavicle = Math.max(0, arm.shoulderLift - 0.28) * 0.22;
    const clavAngle = Math.min(0.28, arm.clavicleLift + autoClavicle);
    const clavRot = (v: Vec3) => chestRot(rotYXZ(v, 0, 0, sign * clavAngle));

    const shldLocal = {
      x: sign * (ANATOMY.shoulderJointX - ANATOMY.claviclePivotX),
      y: ANATOMY.shoulderY - ANATOMY.claviclePivotY,
      z: ANATOMY.shoulderJointZ + 0.008,
    };
    const shoulder = vAdd(clavPivot, clavRot(shldLocal));
    const shldRot = (v: Vec3) =>
      clavRot(rotZYX(v, -arm.shoulderSwing, sign * arm.shoulderTwist, sign * arm.shoulderLift));

    const elbow = vAdd(shoulder, shldRot({ x: 0, y: -ANATOMY.upperArmLen, z: 0 }));
    const elbowRot = (v: Vec3) => shldRot(rotYXZ(v, -arm.elbowBend, 0, 0));

    const wrist = vAdd(elbow, elbowRot({ x: 0, y: -ANATOMY.forearmLen, z: 0 }));
    const wristRot = (v: Vec3) =>
      elbowRot(rotYXZ(v, arm.hand.wristTilt, sign * arm.hand.wristTwist, -sign * arm.hand.wristFlex));

    const palm = vAdd(wrist, wristRot({ x: 0, y: -0.044, z: 0 }));
    const palmDist = vAdd(wrist, wristRot({ x: 0, y: -0.080, z: 0 }));
    const tip = vAdd(wrist, wristRot({ x: 0, y: -0.145, z: 0 }));

    const hip = vAdd(pelvis, pelvisRot({ x: sign * ANATOMY.hipJointX, y: 0, z: 0 }));
    const hipRot = (v: Vec3) =>
      pelvisRot(rotZYX(v, -leg.hipSwing, sign * leg.hipTwist, sign * leg.hipAbduct));

    const knee = vAdd(hip, hipRot({ x: 0, y: ANATOMY.kneeY - ANATOMY.hipJointY, z: 0 }));
    const kneeRot = (v: Vec3) => hipRot(rotYXZ(v, leg.kneeBend, 0, 0));

    const ankle = vAdd(knee, kneeRot({ x: 0, y: ANATOMY.ankleY - ANATOMY.kneeY, z: 0 }));
    const foot = vAdd(ankle, kneeRot({ x: 0, y: -0.045, z: 0.085 }));

    return { shoulder, elbow, wrist, wristRot, palm, palmDist, tip, hip, knee, ankle, foot };
  };

  return {
    pelvis,
    spine,
    chest,
    left: buildSide('left'),
    right: buildSide('right'),
  };
}

/** Transforms a hand's 5 exact finger chains into world space using the full arm FK. */
export function computeHandWorldCapsules(
  pose: CharacterPose,
  side: HandSide
): Record<FingerName, FingerChainPoints> {
  const fk = computeBodyFK(pose);
  const limb = side === 'left' ? fk.left : fk.right;
  const fingers = side === 'left' ? pose.leftArm.hand.fingers : pose.rightArm.hand.fingers;
  const local = computeHandFingerCapsules(fingers, side);
  const out = {} as Record<FingerName, FingerChainPoints>;

  for (const fName of FINGER_NAMES) {
    const ch = local[fName];
    out[fName] = {
      name: fName,
      pts: [
        vAdd(limb.wrist, limb.wristRot(ch.pts[0])),
        vAdd(limb.wrist, limb.wristRot(ch.pts[1])),
        vAdd(limb.wrist, limb.wristRot(ch.pts[2])),
        vAdd(limb.wrist, limb.wristRot(ch.pts[3])),
      ],
      radii: ch.radii,
    };
  }
  return out;
}

/** Minimum surface gap across adjacent fingers, thumb vs fingers, fingertips vs dorsal palm, and left vs right hand. */
export function auditHandCollisions(pose: CharacterPose): HandCollisionAudit {
  const fk = computeBodyFK(pose);
  let minFingerPairGap = Infinity;
  let minThumbFingerGap = Infinity;
  let maxPalmBackDepth = 0;

  const nonThumb: readonly FingerName[] = ['index', 'middle', 'ring', 'pinky'];

  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    const fPose = side === 'left' ? pose.leftArm.hand.fingers : pose.rightArm.hand.fingers;
    const ch = computeHandFingerCapsules(fPose, side);

    // Non-thumb finger pairs (mid and distal phalanges)
    for (let i = 0; i < nonThumb.length; i++) {
      for (let j = i + 1; j < nonThumb.length; j++) {
        const A = ch[nonThumb[i]];
        const B = ch[nonThumb[j]];
        for (const sa of [1, 2] as const) {
          for (const sb of [1, 2] as const) {
            const d = Math.sqrt(
              segmentSegmentDistSq(A.pts[sa], A.pts[sa + 1], B.pts[sb], B.pts[sb + 1])
            );
            const gap = d - (A.radii[sa] + B.radii[sb]);
            if (gap < minFingerPairGap) minFingerPairGap = gap;
          }
        }
      }
    }

    // Thumb mid/distal vs all other fingers
    const T = ch.thumb;
    for (const fn of nonThumb) {
      const F = ch[fn];
      for (const st of [1, 2] as const) {
        for (const sf of [0, 1, 2] as const) {
          const d = Math.sqrt(
            segmentSegmentDistSq(T.pts[st], T.pts[st + 1], F.pts[sf], F.pts[sf + 1])
          );
          const gap = d - (T.radii[st] + F.radii[sf]);
          if (gap < minThumbFingerGap) minThumbFingerGap = gap;
        }
      }
    }

    // Fingertip passing through palmar face into dorsal palm core
    for (const fn of nonThumb) {
      const tip = ch[fn].pts[3];
      if (tip.y > -0.080 && tip.y < -0.012 && Math.abs(tip.z) < 0.030) {
        const dorsalDepth = tip.x * sign + 0.010;
        if (dorsalDepth > maxPalmBackDepth) maxPalmBackDepth = dorsalDepth;
      }
    }
  }

  // Full world-space left hand vs right hand finger & palm capsule gap
  const leftWorld = computeHandWorldCapsules(pose, 'left');
  const rightWorld = computeHandWorldCapsules(pose, 'right');
  let minHandToHandGap = Infinity;

  for (const fnL of FINGER_NAMES) {
    const cL = leftWorld[fnL];
    for (const fnR of FINGER_NAMES) {
      const cR = rightWorld[fnR];
      for (const sl of [1, 2] as const) {
        for (const sr of [1, 2] as const) {
          const d = Math.sqrt(
            segmentSegmentDistSq(cL.pts[sl], cL.pts[sl + 1], cR.pts[sr], cR.pts[sr + 1])
          );
          const gap = d - (cL.radii[sl] + cR.radii[sr]);
          if (gap < minHandToHandGap) minHandToHandGap = gap;
        }
      }
    }
    // Left finger vs right palm core
    for (const sl of [1, 2] as const) {
      const d = Math.sqrt(
        segmentSegmentDistSq(cL.pts[sl], cL.pts[sl + 1], fk.right.wrist, fk.right.palmDist)
      );
      const gap = d - (cL.radii[sl] + 0.024);
      if (gap < minHandToHandGap) minHandToHandGap = gap;
    }
  }
  for (const fnR of FINGER_NAMES) {
    const cR = rightWorld[fnR];
    for (const sr of [1, 2] as const) {
      const d = Math.sqrt(
        segmentSegmentDistSq(cR.pts[sr], cR.pts[sr + 1], fk.left.wrist, fk.left.palmDist)
      );
      const gap = d - (cR.radii[sr] + 0.024);
      if (gap < minHandToHandGap) minHandToHandGap = gap;
    }
  }

  return {
    minFingerPairGap,
    minThumbFingerGap,
    minHandToHandGap,
    maxPalmBackDepth,
  };
}

function ellipsoidPenetration(pt: Vec3, radius: number, e: EllipsoidVolume): number {
  const rx = e.rx + radius;
  const ry = e.ry + radius;
  const rz = e.rz + radius;
  const nx = (pt.x - e.cx) / rx;
  const ny = (pt.y - e.cy) / ry;
  const nz = (pt.z - e.cz) / rz;
  const d = Math.hypot(nx, ny, nz);
  return d < 1 ? 1 - d : 0;
}

/**
 * Pure per-hand 3D capsule solver preventing:
 *  - finger-to-finger lateral interpenetration (all 6 non-thumb pairs),
 *  - thumb slicing straight through curled fingers (all 4 thumb pairs),
 *  - fingertips piercing through the solid palm core.
 */
function resolveSingleHandCollisions(f: FingerPose, side: HandSide): void {
  const sign = side === 'left' ? 1 : -1;
  const nonThumb: readonly ('index' | 'middle' | 'ring' | 'pinky')[] = [
    'index',
    'middle',
    'ring',
    'pinky',
  ];

  for (let sub = 0; sub < 8; sub++) {
    const ch = computeHandFingerCapsules(f, side);

    // 1. Finger-to-finger 3D capsule clearance (allow soft skin contact up to ~12% radius compression)
    let maxLateralPen = 0;
    let worstAdjPair: [FingerName, FingerName] | null = null;
    for (let i = 0; i < nonThumb.length; i++) {
      for (let j = i + 1; j < nonThumb.length; j++) {
        const nameA = nonThumb[i];
        const nameB = nonThumb[j];
        const A = ch[nameA];
        const B = ch[nameB];
        for (const sa of [1, 2] as const) {
          for (const sb of [1, 2] as const) {
            const minDist = (A.radii[sa] + B.radii[sb]) * 0.88;
            const dSq = segmentSegmentDistSq(A.pts[sa], A.pts[sa + 1], B.pts[sb], B.pts[sb + 1]);
            if (dSq < minDist * minDist) {
              const pen = minDist - Math.sqrt(dSq);
              if (pen > maxLateralPen) {
                maxLateralPen = pen;
                worstAdjPair = [nameA, nameB];
              }
            }
          }
        }
      }
    }
    if (maxLateralPen > 0.0002) {
      const spreadStep = Math.min(0.24, maxLateralPen * 28);
      f.spread = clamp(
        f.spread + spreadStep,
        JOINT_LIMITS.fingerSpread[0],
        JOINT_LIMITS.fingerSpread[1]
      );
      if (worstAdjPair && f.spread > 0.82 && maxLateralPen > 0.0020) {
        const [a, b] = worstAdjPair;
        const avg = (f[a] + f[b]) * 0.5;
        f[a] = clamp(f[a] + (avg - f[a]) * 0.15, JOINT_LIMITS.fingerCurl[0], JOINT_LIMITS.fingerCurl[1]);
        f[b] = clamp(f[b] + (avg - f[b]) * 0.15, JOINT_LIMITS.fingerCurl[0], JOINT_LIMITS.fingerCurl[1]);
      }
    }

    // 2. Thumb vs index/middle/ring/pinky 3D capsule clearance
    // Allow natural light pad contact (pinch/fist rest) without allowing hard bone interpenetration.
    const T = ch.thumb;
    let maxThumbPen = 0;
    for (const fn of nonThumb) {
      const F = ch[fn];
      for (const st of [1, 2] as const) {
        for (const sf of [0, 1, 2] as const) {
          const minDist = (T.radii[st] + F.radii[sf]) * 0.90;
          const dSq = segmentSegmentDistSq(T.pts[st], T.pts[st + 1], F.pts[sf], F.pts[sf + 1]);
          if (dSq < minDist * minDist) {
            const pen = minDist - Math.sqrt(dSq);
            if (pen > maxThumbPen) maxThumbPen = pen;
          }
        }
      }
    }
    if (maxThumbPen > 0.0002) {
      f.thumb = clamp(
        f.thumb - Math.min(0.16, maxThumbPen * 18),
        JOINT_LIMITS.fingerCurl[0],
        JOINT_LIMITS.fingerCurl[1]
      );
      if (f.spread < 0.08) {
        f.spread = clamp(f.spread + 0.04, JOINT_LIMITS.fingerSpread[0], JOINT_LIMITS.fingerSpread[1]);
      }
    }

    // 3. Fingertip vs solid palm core (never pierce through palmar pad to dorsal side)
    for (const fn of nonThumb) {
      const tip = ch[fn].pts[3];
      if (tip.y > -0.080 && tip.y < -0.012 && Math.abs(tip.z) < 0.030) {
        const palmarCoord = tip.x * sign; // negative = palmar side, positive = dorsal
        const limit = -0.010;
        if (palmarCoord > limit) {
          const pen = palmarCoord - limit;
          f[fn] = clamp(
            f[fn] - Math.min(0.12, pen * 10),
            JOINT_LIMITS.fingerCurl[0],
            JOINT_LIMITS.fingerCurl[1]
          );
        }
      }
    }

    // Guard extreme negative spread that collapses knuckles into each other
    if (f.spread < -0.06) {
      f.spread = -0.06;
    }
  }
}

/**
 * Pure self-collision solver that prevents hands, individual fingers, thumbs, arms, legs,
 * knees, and feet from passing through the torso, hips, thighs, palms, or each other.
 */
export function resolvePoseCollisions(pose: CharacterPose): CharacterPose {
  // First solve exact intra-hand 3D capsule collisions so world-space finger checks use solid poses
  resolveSingleHandCollisions(pose.leftArm.hand.fingers, 'left');
  resolveSingleHandCollisions(pose.rightArm.hand.fingers, 'right');

  for (let iter = 0; iter < 4; iter++) {
    const fk = computeBodyFK(pose);

    // Core body collision volumes following animated pelvis/spine/chest
    const torsoVolumes: EllipsoidVolume[] = [
      { cx: fk.pelvis.x, cy: fk.pelvis.y - 0.015, cz: fk.pelvis.z - 0.008, rx: 0.168, ry: 0.095, rz: 0.118 },
      { cx: fk.spine.x, cy: fk.spine.y + 0.035, cz: fk.spine.z + 0.006, rx: 0.130, ry: 0.088, rz: 0.098 },
      { cx: fk.chest.x, cy: fk.chest.y + 0.068, cz: fk.chest.z + 0.016, rx: 0.146, ry: 0.105, rz: 0.125 },
      { cx: fk.chest.x, cy: fk.chest.y + 0.175, cz: fk.chest.z - 0.006, rx: 0.142, ry: 0.068, rz: 0.098 },
      { cx: fk.chest.x, cy: fk.chest.y + 0.295, cz: fk.chest.z - 0.004, rx: 0.056, ry: 0.065, rz: 0.058 },
    ];

    // 1. Arms & hands vs torso and leg capsules
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? 1 : -1;
      const arm = side === 'left' ? pose.leftArm : pose.rightArm;
      const limb = side === 'left' ? fk.left : fk.right;
      const otherLimb = side === 'left' ? fk.right : fk.left;

      const armSamples: Array<{ pt: Vec3; r: number; weight: number }> = [
        { pt: limb.elbow, r: 0.038, weight: 1.0 },
        {
          pt: {
            x: (limb.elbow.x + limb.wrist.x) * 0.5,
            y: (limb.elbow.y + limb.wrist.y) * 0.5,
            z: (limb.elbow.z + limb.wrist.z) * 0.5,
          },
          r: 0.032,
          weight: 0.95,
        },
        { pt: limb.wrist, r: 0.028, weight: 0.9 },
        { pt: limb.palm, r: 0.030, weight: 0.95 },
        { pt: limb.tip, r: 0.022, weight: 0.8 },
      ];

      for (const sample of armSamples) {
        for (const vol of torsoVolumes) {
          const pen = ellipsoidPenetration(sample.pt, sample.r, vol);
          if (pen > 0.001) {
            const dx = (sample.pt.x - vol.cx) * sign;
            const dz = sample.pt.z - vol.cz;
            if (Math.abs(dz) > 0.072 && dx < 0.095) {
              const dirZ = dz >= 0 ? 1 : -1;
              arm.shoulderSwing = clamp(
                arm.shoulderSwing + dirZ * pen * 0.48 * sample.weight,
                JOINT_LIMITS.shoulderSwing[0],
                JOINT_LIMITS.shoulderSwing[1]
              );
            } else {
              arm.shoulderLift = clamp(
                arm.shoulderLift + pen * 0.58 * sample.weight,
                JOINT_LIMITS.shoulderLift[0],
                JOINT_LIMITS.shoulderLift[1]
              );
            }
          }
        }

        const legCapsules: Array<{ a: Vec3; b: Vec3; r: number }> = [
          { a: limb.hip, b: limb.knee, r: 0.082 },
          { a: limb.knee, b: limb.ankle, r: 0.056 },
          { a: otherLimb.hip, b: otherLimb.knee, r: 0.082 },
          { a: otherLimb.knee, b: otherLimb.ankle, r: 0.056 },
        ];
        for (const seg of legCapsules) {
          const minY = Math.min(seg.a.y, seg.b.y) - 0.04;
          const maxY = Math.max(seg.a.y, seg.b.y) + 0.04;
          if (sample.pt.y < minY || sample.pt.y > maxY) continue;
          const t = clamp((sample.pt.y - seg.a.y) / (seg.b.y - seg.a.y || -1), 0, 1);
          const cx = seg.a.x + (seg.b.x - seg.a.x) * t;
          const cz = seg.a.z + (seg.b.z - seg.a.z) * t;
          const dist = Math.hypot(sample.pt.x - cx, sample.pt.z - cz);
          const minDist = seg.r + sample.r;
          if (dist < minDist) {
            const pen = (minDist - dist) / minDist;
            arm.shoulderLift = clamp(
              arm.shoulderLift + pen * 0.52 * sample.weight,
              JOINT_LIMITS.shoulderLift[0],
              JOINT_LIMITS.shoulderLift[1]
            );
          }
        }
      }
    }

    // 2. Full world-space Left hand vs Right hand capsule clearance (forearms, palms, ALL 25 finger pairs)
    const leftForeDist = Math.sqrt(
      segmentSegmentDistSq(fk.left.elbow, fk.left.wrist, fk.right.elbow, fk.right.wrist)
    );
    const palmDist = Math.sqrt(
      segmentSegmentDistSq(fk.left.wrist, fk.left.palmDist, fk.right.wrist, fk.right.palmDist)
    );
    let armCrossPush = 0;
    if (leftForeDist < 0.072) {
      armCrossPush = Math.max(armCrossPush, (0.072 - leftForeDist) * 1.8);
    }
    if (palmDist < 0.068) {
      armCrossPush = Math.max(armCrossPush, (0.068 - palmDist) * 2.0);
    }

    // Transform all 5 fingers on each hand into world space and test every pair + finger-vs-palm
    const leftF = computeHandFingerCapsules(pose.leftArm.hand.fingers, 'left');
    const rightF = computeHandFingerCapsules(pose.rightArm.hand.fingers, 'right');
    const leftW: Record<FingerName, FingerChainPoints> = {} as Record<FingerName, FingerChainPoints>;
    const rightW: Record<FingerName, FingerChainPoints> = {} as Record<FingerName, FingerChainPoints>;
    for (const fn of FINGER_NAMES) {
      leftW[fn] = {
        name: fn,
        pts: [
          vAdd(fk.left.wrist, fk.left.wristRot(leftF[fn].pts[0])),
          vAdd(fk.left.wrist, fk.left.wristRot(leftF[fn].pts[1])),
          vAdd(fk.left.wrist, fk.left.wristRot(leftF[fn].pts[2])),
          vAdd(fk.left.wrist, fk.left.wristRot(leftF[fn].pts[3])),
        ],
        radii: leftF[fn].radii,
      };
      rightW[fn] = {
        name: fn,
        pts: [
          vAdd(fk.right.wrist, fk.right.wristRot(rightF[fn].pts[0])),
          vAdd(fk.right.wrist, fk.right.wristRot(rightF[fn].pts[1])),
          vAdd(fk.right.wrist, fk.right.wristRot(rightF[fn].pts[2])),
          vAdd(fk.right.wrist, fk.right.wristRot(rightF[fn].pts[3])),
        ],
        radii: rightF[fn].radii,
      };
    }

    for (const fnL of FINGER_NAMES) {
      const cL = leftW[fnL];
      for (const fnR of FINGER_NAMES) {
        const cR = rightW[fnR];
        for (const sl of [1, 2] as const) {
          for (const sr of [1, 2] as const) {
            const minD = cL.radii[sl] + cR.radii[sr] + 0.008;
            const dSq = segmentSegmentDistSq(cL.pts[sl], cL.pts[sl + 1], cR.pts[sr], cR.pts[sr + 1]);
            if (dSq < minD * minD) {
              armCrossPush = Math.max(armCrossPush, (minD - Math.sqrt(dSq)) * 2.4);
            }
          }
        }
      }
      // Left fingers vs right palm
      for (const sl of [1, 2] as const) {
        const minD = cL.radii[sl] + 0.028;
        const dSq = segmentSegmentDistSq(
          cL.pts[sl],
          cL.pts[sl + 1],
          fk.right.wrist,
          fk.right.palmDist
        );
        if (dSq < minD * minD) {
          armCrossPush = Math.max(armCrossPush, (minD - Math.sqrt(dSq)) * 2.2);
        }
      }
    }
    for (const fnR of FINGER_NAMES) {
      const cR = rightW[fnR];
      // Right fingers vs left palm
      for (const sr of [1, 2] as const) {
        const minD = cR.radii[sr] + 0.028;
        const dSq = segmentSegmentDistSq(
          cR.pts[sr],
          cR.pts[sr + 1],
          fk.left.wrist,
          fk.left.palmDist
        );
        if (dSq < minD * minD) {
          armCrossPush = Math.max(armCrossPush, (minD - Math.sqrt(dSq)) * 2.2);
        }
      }
    }

    // Legacy centerline backup so palms can never cross midline at chest height
    if (
      Math.abs(fk.left.palm.y - fk.right.palm.y) < 0.105 &&
      Math.abs(fk.left.palm.z - fk.right.palm.z) < 0.095 &&
      fk.left.palm.x < fk.right.palm.x + 0.072
    ) {
      armCrossPush = Math.max(
        armCrossPush,
        (fk.right.palm.x + 0.072 - fk.left.palm.x) * 1.5
      );
    }

    // Extra sanity check using palm tip proximity
    const tipDist = vDist(fk.left.tip, fk.right.tip);
    if (tipDist < 0.055) {
      armCrossPush = Math.max(armCrossPush, (0.055 - tipDist) * 1.8);
    }

    if (armCrossPush > 0) {
      pose.leftArm.shoulderLift = clamp(
        pose.leftArm.shoulderLift + armCrossPush * 0.78,
        JOINT_LIMITS.shoulderLift[0],
        JOINT_LIMITS.shoulderLift[1]
      );
      pose.rightArm.shoulderLift = clamp(
        pose.rightArm.shoulderLift + armCrossPush * 0.78,
        JOINT_LIMITS.shoulderLift[0],
        JOINT_LIMITS.shoulderLift[1]
      );
      pose.leftArm.shoulderTwist = clamp(
        pose.leftArm.shoulderTwist + armCrossPush * 1.25,
        JOINT_LIMITS.shoulderTwist[0],
        JOINT_LIMITS.shoulderTwist[1]
      );
      pose.rightArm.shoulderTwist = clamp(
        pose.rightArm.shoulderTwist + armCrossPush * 1.25,
        JOINT_LIMITS.shoulderTwist[0],
        JOINT_LIMITS.shoulderTwist[1]
      );
    }

    // 3. Full left leg vs right leg separation
    const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    });
    const legChecks: Array<{ l: Vec3; r: Vec3; minDist: number }> = [
      { l: lerpV(fk.left.hip, fk.left.knee, 0.30), r: lerpV(fk.right.hip, fk.right.knee, 0.30), minDist: 0.162 },
      { l: lerpV(fk.left.hip, fk.left.knee, 0.62), r: lerpV(fk.right.hip, fk.right.knee, 0.62), minDist: 0.144 },
      { l: fk.left.knee, r: fk.right.knee, minDist: 0.118 },
      { l: lerpV(fk.left.knee, fk.left.ankle, 0.35), r: lerpV(fk.right.knee, fk.right.ankle, 0.35), minDist: 0.118 },
      { l: lerpV(fk.left.knee, fk.left.ankle, 0.72), r: lerpV(fk.right.knee, fk.right.ankle, 0.72), minDist: 0.098 },
      { l: fk.left.ankle, r: fk.right.ankle, minDist: 0.098 },
      { l: fk.left.foot, r: fk.right.foot, minDist: 0.106 },
    ];

    for (const chk of legChecks) {
      const dx = chk.l.x - chk.r.x;
      const dz = Math.abs(chk.l.z - chk.r.z);
      const dy = Math.abs(chk.l.y - chk.r.y);
      if (dy < 0.16 && dz < 0.14 && dx < chk.minDist) {
        const push = (chk.minDist - dx) * 0.95;
        pose.leftLeg.hipAbduct = clamp(
          pose.leftLeg.hipAbduct + push,
          JOINT_LIMITS.hipAbduct[0],
          JOINT_LIMITS.hipAbduct[1]
        );
        pose.rightLeg.hipAbduct = clamp(
          pose.rightLeg.hipAbduct + push,
          JOINT_LIMITS.hipAbduct[0],
          JOINT_LIMITS.hipAbduct[1]
        );
      }
    }
  }

  return pose;
}
