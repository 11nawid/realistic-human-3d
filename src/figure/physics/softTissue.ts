import type { CharacterPose, SoftTissueState } from '../core/types';
import { stepSpring1D } from './spring';

export function createSoftTissueState(): SoftTissueState {
  return {
    breathPhase: 0,
    bustOffsetY: 0,
    bustVelY: 0,
    bustOffsetX: 0,
    bustVelX: 0,
    bellyOffsetY: 0,
    bellyVelY: 0,
    hipOffsetX: 0,
    hipVelX: 0,
    gluteOffsetY: 0,
    gluteVelY: 0,
    thighJiggle: 0,
    thighVel: 0,
    shoulderBounceY: 0,
    shoulderVelY: 0,
  };
}

export interface SoftTissueInput {
  dt: number;
  timeSec: number;
  pose: CharacterPose;
  prevPelvisY: number;
  prevPelvisX: number;
  speed: number;
}

/**
 * Updates anatomically grounded breathing and secondary soft-tissue spring
 * dynamics for BOTH upper body (bust, ribcage, shoulders) and lower body
 * (belly, hips, glutes, thighs) driven by live pelvis acceleration & walk sway.
 */
export function updateSoftTissue(state: SoftTissueState, input: SoftTissueInput): void {
  const dt = Math.max(0.001, Math.min(input.dt, 0.05));
  const accY = Math.max(-0.7, Math.min(0.7, (input.pose.pelvisY - input.prevPelvisY) / dt));
  const accX = Math.max(-0.7, Math.min(0.7, (input.pose.pelvisX - input.prevPelvisX) / dt));
  const strideDelta = Math.abs(input.pose.leftLeg.hipSwing - input.pose.rightLeg.hipSwing);

  state.breathPhase = input.timeSec * (1.35 + input.speed * 0.12);
  const breath = Math.sin(state.breathPhase);

  // Upper body: bust bounce, lateral sway, and gentle shoulder breath settle
  const bustTargetY = -accY * 0.013 + breath * 0.0014;
  const bustY = stepSpring1D({ value: state.bustOffsetY, velocity: state.bustVelY }, bustTargetY, 88, 9.0, dt);
  state.bustOffsetY = bustY.value;
  state.bustVelY = bustY.velocity;

  const bustTargetX = -accX * 0.009 - input.pose.pelvisRoll * 0.014;
  const bustX = stepSpring1D({ value: state.bustOffsetX, velocity: state.bustVelX }, bustTargetX, 74, 8.4, dt);
  state.bustOffsetX = bustX.value;
  state.bustVelX = bustX.velocity;

  const shldTargetY = -accY * 0.005 + Math.max(0, breath) * 0.0016;
  const shldY = stepSpring1D(
    { value: state.shoulderBounceY ?? 0, velocity: state.shoulderVelY ?? 0 },
    shldTargetY,
    96,
    11.0,
    dt
  );
  state.shoulderBounceY = shldY.value;
  state.shoulderVelY = shldY.velocity;

  // Core & lower body: belly breath/bounce, hip lateral inertia, glute & thigh secondary springs
  const bellyTargetY = -accY * 0.0085 + breath * 0.0011;
  const bellyY = stepSpring1D({ value: state.bellyOffsetY, velocity: state.bellyVelY }, bellyTargetY, 102, 10.6, dt);
  state.bellyOffsetY = bellyY.value;
  state.bellyVelY = bellyY.velocity;

  const hipTargetX = -accX * 0.0095;
  const hipX = stepSpring1D({ value: state.hipOffsetX, velocity: state.hipVelX }, hipTargetX, 82, 9.6, dt);
  state.hipOffsetX = hipX.value;
  state.hipVelX = hipX.velocity;

  const gluteTargetY = -accY * 0.011;
  const gluteY = stepSpring1D(
    { value: state.gluteOffsetY ?? 0, velocity: state.gluteVelY ?? 0 },
    gluteTargetY,
    84,
    9.2,
    dt
  );
  state.gluteOffsetY = gluteY.value;
  state.gluteVelY = gluteY.velocity;

  const thighTarget = -accY * 0.009 + strideDelta * 0.003;
  const thighJ = stepSpring1D(
    { value: state.thighJiggle ?? 0, velocity: state.thighVel ?? 0 },
    thighTarget,
    92,
    10.4,
    dt
  );
  state.thighJiggle = thighJ.value;
  state.thighVel = thighJ.velocity;
}
