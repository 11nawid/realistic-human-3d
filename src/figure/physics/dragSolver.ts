import { clamp } from '../core/math';
import { JOINT_LIMITS } from '../core/kinematics';
import type { CharacterPose, GrabKind, GrabMeta, GrabMode } from '../core/types';

export function isClothGrabKind(kind: GrabKind): boolean {
  return (
    kind === 'tankTop' ||
    kind === 'shorts' ||
    kind === 'kameez' ||
    kind === 'palazzo' ||
    kind === 'dupatta'
  );
}

export function resolveEffectiveGrabMode(showClothes: boolean, grabMode: GrabMode): GrabMode {
  return showClothes ? grabMode : 'body';
}

/**
 * Pure joint-offset solver for holding C and dragging any body part in 3D space.
 * Converts camera-aligned world drag deltas (dx, dy, dz) into anatomically clamped
 * joint angle adjustments.
 */
export function applyBodyDragDelta(
  offset: CharacterPose,
  meta: GrabMeta,
  dx: number,
  dy: number,
  dz: number
): CharacterPose {
  const next = offset;

  switch (meta.kind) {
    case 'neck':
      next.neckYaw = clamp(next.neckYaw + dx * 3.8, JOINT_LIMITS.neckYaw[0], JOINT_LIMITS.neckYaw[1]);
      next.neckPitch = clamp(next.neckPitch - dy * 3.5, JOINT_LIMITS.neckPitch[0], JOINT_LIMITS.neckPitch[1]);
      break;
    case 'chest':
      next.chestYaw = clamp(next.chestYaw + dx * 2.8, JOINT_LIMITS.chestYaw[0], JOINT_LIMITS.chestYaw[1]);
      next.chestPitch = clamp(next.chestPitch - dy * 2.6, JOINT_LIMITS.chestPitch[0], JOINT_LIMITS.chestPitch[1]);
      next.chestRoll = clamp(next.chestRoll - dx * 1.1, JOINT_LIMITS.chestRoll[0], JOINT_LIMITS.chestRoll[1]);
      break;
    case 'belly':
      next.spineYaw = clamp(next.spineYaw + dx * 2.8, JOINT_LIMITS.spineYaw[0], JOINT_LIMITS.spineYaw[1]);
      next.spinePitch = clamp(next.spinePitch - dy * 2.6, JOINT_LIMITS.spinePitch[0], JOINT_LIMITS.spinePitch[1]);
      next.spineRoll = clamp(next.spineRoll - dx * 1.1, JOINT_LIMITS.spineRoll[0], JOINT_LIMITS.spineRoll[1]);
      break;
    case 'pelvis':
      next.pelvisX = clamp(next.pelvisX + dx * 0.45, JOINT_LIMITS.pelvisX[0], JOINT_LIMITS.pelvisX[1]);
      next.pelvisY = clamp(next.pelvisY + dy * 0.45, JOINT_LIMITS.pelvisY[0], JOINT_LIMITS.pelvisY[1]);
      next.pelvisYaw = clamp(next.pelvisYaw + dx * 1.4, JOINT_LIMITS.pelvisYaw[0], JOINT_LIMITS.pelvisYaw[1]);
      break;
    case 'shoulder':
    case 'upperArm': {
      const side = meta.side ?? 'left';
      const sign = side === 'left' ? 1 : -1;
      const arm = side === 'left' ? next.leftArm : next.rightArm;
      arm.shoulderLift = clamp(arm.shoulderLift + dx * sign * 4.2 + dy * 2.8, -0.25, 2.15);
      arm.shoulderSwing = clamp(arm.shoulderSwing + dy * 2.4 + dz * 2.8, -0.85, 2.2);
      break;
    }
    case 'forearm': {
      const side = meta.side ?? 'left';
      const sign = side === 'left' ? 1 : -1;
      const arm = side === 'left' ? next.leftArm : next.rightArm;
      arm.elbowBend = clamp(arm.elbowBend + dy * 4.6, -0.25, 2.2);
      arm.shoulderLift = clamp(arm.shoulderLift + dx * sign * 2.8, -0.25, 2.15);
      arm.shoulderSwing = clamp(arm.shoulderSwing + dz * 2.6, -0.85, 2.2);
      break;
    }
    case 'hand': {
      const side = meta.side ?? 'left';
      const sign = side === 'left' ? 1 : -1;
      const arm = side === 'left' ? next.leftArm : next.rightArm;
      arm.hand.wristFlex = clamp(arm.hand.wristFlex - dx * sign * 5.2, JOINT_LIMITS.wristFlex[0], JOINT_LIMITS.wristFlex[1]);
      arm.hand.wristTilt = clamp(arm.hand.wristTilt - dy * 5.2, JOINT_LIMITS.wristTilt[0], JOINT_LIMITS.wristTilt[1]);
      arm.elbowBend = clamp(arm.elbowBend + dy * 1.1, -0.25, 2.2);
      arm.shoulderLift = clamp(arm.shoulderLift + dx * sign * 0.9, -0.25, 2.15);
      break;
    }
    case 'finger': {
      const side = meta.side ?? 'left';
      const sign = side === 'left' ? 1 : -1;
      const finger = meta.finger ?? 'index';
      const arm = side === 'left' ? next.leftArm : next.rightArm;
      arm.hand.fingers[finger] = clamp(
        arm.hand.fingers[finger] - dx * sign * 7.5 - dy * 4.8,
        JOINT_LIMITS.fingerCurl[0],
        JOINT_LIMITS.fingerCurl[1]
      );
      arm.hand.fingers.spread = clamp(
        arm.hand.fingers.spread + dx * sign * 2.2 + dy * 1.4,
        JOINT_LIMITS.fingerSpread[0],
        JOINT_LIMITS.fingerSpread[1]
      );
      break;
    }
    case 'thigh': {
      const side = meta.side ?? 'left';
      const sign = side === 'left' ? 1 : -1;
      const leg = side === 'left' ? next.leftLeg : next.rightLeg;
      leg.hipAbduct = clamp(leg.hipAbduct + dx * sign * 3.4, -0.32, 0.9);
      leg.hipSwing = clamp(leg.hipSwing + dy * 3.6 + dz * 2.5, -0.85, 1.4);
      break;
    }
    case 'knee':
    case 'calf': {
      const side = meta.side ?? 'left';
      const sign = side === 'left' ? 1 : -1;
      const leg = side === 'left' ? next.leftLeg : next.rightLeg;
      leg.kneeBend = clamp(leg.kneeBend + dy * 4.4, -0.05, 2.2);
      leg.hipSwing = clamp(leg.hipSwing + dy * 1.8, -0.85, 1.4);
      leg.hipAbduct = clamp(leg.hipAbduct + dx * sign * 2.2, -0.32, 0.9);
      break;
    }
    case 'foot': {
      const side = meta.side ?? 'left';
      const sign = side === 'left' ? 1 : -1;
      const leg = side === 'left' ? next.leftLeg : next.rightLeg;
      leg.anklePitch = clamp(leg.anklePitch - dy * 4.4, JOINT_LIMITS.anklePitch[0], JOINT_LIMITS.anklePitch[1]);
      leg.ankleRoll = clamp(leg.ankleRoll + dx * sign * 3.2, JOINT_LIMITS.ankleRoll[0], JOINT_LIMITS.ankleRoll[1]);
      break;
    }
    case 'toe': {
      const side = meta.side ?? 'left';
      const leg = side === 'left' ? next.leftLeg : next.rightLeg;
      leg.toeCurl = clamp(leg.toeCurl - dy * 5.6, JOINT_LIMITS.toeCurl[0], JOINT_LIMITS.toeCurl[1]);
      break;
    }
    default:
      break;
  }

  return next;
}
