import type * as THREE from 'three';
import { gauss, smoothstep } from '../core/math';
import { ANATOMY } from '../core/dimensions';
import type { CharacterPose, HandSide, SoftTissueState } from '../core/types';

export interface MuscleTarget {
  mesh: THREE.SkinnedMesh;
  basePositions: Float32Array;
  kind: 'torso' | 'arm' | 'leg';
  side?: HandSide;
  /** Per-vertex scalar weight vectors packed for zero-GC updates */
  wA: Float32Array;
  wB: Float32Array;
  wC: Float32Array;
  wD: Float32Array;
  dirX: Float32Array;
  dirY: Float32Array;
  dirZ: Float32Array;
  lastKey: string;
}

export interface MuscleActivations {
  breath: number;
  leftBicep: number;
  rightBicep: number;
  leftTricep: number;
  rightTricep: number;
  leftDeltoid: number;
  rightDeltoid: number;
  leftForearm: number;
  rightForearm: number;
  leftQuad: number;
  rightQuad: number;
  leftCalf: number;
  rightCalf: number;
}

/**
 * Pure computation of anatomical muscle activations for upper and lower body
 * from live joint pose and breathing phase.
 */
export function computeMuscleActivations(pose: CharacterPose, breathPhase: number): MuscleActivations {
  const fingerMean = (side: HandSide) => {
    const f = side === 'left' ? pose.leftArm.hand.fingers : pose.rightArm.hand.fingers;
    const mean=(f.thumb + f.index + f.middle + f.ring + f.pinky) / 5;
    // Individual extrinsic flexor compartments contract when even one finger
    // flexes. A pure mean incorrectly suppresses an isolated index grip;
    // combine the ensemble load with its strongest active compartment.
    const peak=Math.max(f.thumb,f.index,f.middle,f.ring,f.pinky);
    return .75*mean+.25*peak;
  };
  return {
    breath: Math.sin(breathPhase),
    leftBicep: Math.max(0, Math.min(1, pose.leftArm.elbowBend / 1.8)),
    rightBicep: Math.max(0, Math.min(1, pose.rightArm.elbowBend / 1.8)),
    leftTricep: Math.max(0, Math.min(1, 1 - pose.leftArm.elbowBend / 0.85)) * 0.45,
    rightTricep: Math.max(0, Math.min(1, 1 - pose.rightArm.elbowBend / 0.85)) * 0.45,
    leftDeltoid: Math.max(0, Math.min(1, pose.leftArm.shoulderLift / 1.5)),
    rightDeltoid: Math.max(0, Math.min(1, pose.rightArm.shoulderLift / 1.5)),
    leftForearm: Math.max(0, Math.min(1, fingerMean('left'))),
    rightForearm: Math.max(0, Math.min(1, fingerMean('right'))),
    leftQuad: Math.max(0, Math.min(1, pose.leftLeg.kneeBend / 1.4)),
    rightQuad: Math.max(0, Math.min(1, pose.rightLeg.kneeBend / 1.4)),
    leftCalf: Math.max(0, Math.min(1, (pose.leftLeg.anklePitch + 0.15) / 0.75 + pose.leftLeg.kneeBend * 0.25)),
    rightCalf: Math.max(0, Math.min(1, (pose.rightLeg.anklePitch + 0.15) / 0.75 + pose.rightLeg.kneeBend * 0.25)),
  };
}

/**
 * Builds precomputed muscle & soft-tissue deformation buffers for torso (bust, ribcage,
 * belly, glutes), arms (bicep, tricep, deltoid, forearm), and legs (quad, calf, hamstring, thigh jiggle).
 * Zero allocations happen inside updateMuscleDeformations during animation.
 */
export function buildMuscleTargets(meshes: THREE.SkinnedMesh[]): MuscleTarget[] {
  const targets: MuscleTarget[] = [];

  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const base = new Float32Array(pos.array as Float32Array);
    const count = base.length / 3;

    if (mesh.name === 'BodyTorsoNeck') {
      const wA = new Float32Array(count); // ribcage/bust breathing & bounce
      const wB = new Float32Array(count); // diaphragm/belly expansion & bounce
      const wC = new Float32Array(count); // clavicle rise
      const wD = new Float32Array(count); // glutes lower-body secondary bounce
      const dirX = new Float32Array(count);
      const dirY = new Float32Array(count);
      const dirZ = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const x = base[i3];
        const y = base[i3 + 1];
        const z = base[i3 + 2];
        const len = Math.hypot(x, z) || 1;
        dirX[i] = x / len;
        dirZ[i] = z / len;
        dirY[i] = y > 1.33 ? 1 : 0;
        const front = z > 0 ? Math.min(1, z * 10) : 0.22;
        const back = z < 0 ? Math.min(1, -z * 10) : 0;
        wA[i] = gauss(y, 1.225, 0.088) * front;
        wB[i] = gauss(y, 1.065, 0.078) * front;
        wC[i] = gauss(y, 1.385, 0.025) * front;
        wD[i] = gauss(y, 0.855, 0.075) * back;
      }
      targets.push({ mesh, basePositions: base, kind: 'torso', wA, wB, wC, wD, dirX, dirY, dirZ, lastKey: '' });
    } else if (mesh.name === 'leftArm' || mesh.name === 'rightArm') {
      const side: HandSide = mesh.name === 'leftArm' ? 'left' : 'right';
      const sign = side === 'left' ? 1 : -1;
      const shldX = sign * 0.168;
      const shldY = 1.345;
      const wA = new Float32Array(count); // bicep bulge
      const wB = new Float32Array(count); // deltoid lateral tension
      const wC = new Float32Array(count); // forearm flexor tension
      const wD = new Float32Array(count); // tricep tension on extension
      const dirX = new Float32Array(count);
      const dirY = new Float32Array(count);
      const dirZ = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const x = base[i3] - shldX;
        const y = base[i3 + 1];
        const z = base[i3 + 2];
        const s = shldY - y;
        const len = Math.hypot(x, z) || 1;
        dirX[i] = x / len;
        dirZ[i] = z / len;
        dirY[i] = 0;
        const front = z > 0 ? Math.min(1, z * 22) : 0;
        const back = z < 0 ? Math.min(1, -z * 22) : 0;
        const outer = x * sign > 0 ? Math.min(1, Math.abs(x) * 20) : 0;
        wA[i] = gauss(s, 0.145, 0.055) * front;
        wB[i] = gauss(s, 0.032, 0.045) * outer;
        wC[i] = gauss(s, 0.345, 0.065) * (0.45 + 0.55 * front);
        wD[i] = gauss(s, 0.155, 0.058) * back;
      }
      targets.push({ mesh, basePositions: base, kind: 'arm', side, wA, wB, wC, wD, dirX, dirY, dirZ, lastKey: '' });
    } else if (mesh.name === 'leftLeg' || mesh.name === 'rightLeg') {
      const side: HandSide = mesh.name === 'leftLeg' ? 'left' : 'right';
      const sign = side === 'left' ? 1 : -1;
      const legX = sign * 0.094;
      const wA = new Float32Array(count); // quadriceps flex
      const wB = new Float32Array(count); // calf gastrocnemius flex
      const wC = new Float32Array(count); // hamstring tension
      const wD = new Float32Array(count); // upper thigh secondary bounce
      const dirX = new Float32Array(count);
      const dirY = new Float32Array(count);
      const dirZ = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const x = base[i3] - legX;
        const y = base[i3 + 1];
        const z = base[i3 + 2];
        const len = Math.hypot(x, z) || 1;
        dirX[i] = x / len;
        dirZ[i] = z / len;
        dirY[i] = 0;
        const front = z > 0 ? Math.min(1, z * 16) : 0;
        const back = z < 0 ? Math.min(1, -z * 16) : 0;
        wA[i] = gauss(y, 0.62, 0.095) * front;
        wB[i] = gauss(y, 0.305, 0.072) * back;
        wC[i] = gauss(y, 0.60, 0.085) * back;
        wD[i] = gauss(y, 0.70, 0.085) * (0.45 + 0.55 * back);
      }
      targets.push({ mesh, basePositions: base, kind: 'leg', side, wA, wB, wC, wD, dirX, dirY, dirZ, lastKey: '' });
    }
  }

  return targets;
}

export function updateMuscleDeformations(
  targets: MuscleTarget[],
  pose: CharacterPose,
  breathPhase: number,
  tissue?: SoftTissueState
): void {
  const act = computeMuscleActivations(pose, breathPhase);
  const bustY = tissue?.bustOffsetY ?? 0;
  const bellyY = tissue?.bellyOffsetY ?? 0;
  const gluteY = tissue?.gluteOffsetY ?? 0;
  const thighJ = tissue?.thighJiggle ?? 0;

  for (const t of targets) {
    // Skip hidden meshes for potato-PC performance
    if (!t.mesh.visible) continue;

    let gA = 0;
    let gB = 0;
    let gC = 0;
    let gD = 0;
    let shiftY = 0;

    if (t.kind === 'torso') {
      gA = act.breath * 0.0046;
      gB = act.breath * 0.0032;
      gC = Math.max(0, act.breath) * 0.0024 + (tissue?.shoulderBounceY ?? 0) * 0.65;
      gD = gluteY * 0.55;
      shiftY = bustY * 0.85 + bellyY * 0.45;
    } else if (t.kind === 'arm') {
      const isL = t.side === 'left';
      gA = (isL ? act.leftBicep : act.rightBicep) * 0.0056;
      gB = (isL ? act.leftDeltoid : act.rightDeltoid) * 0.0040;
      gC = (isL ? act.leftForearm : act.rightForearm) * 0.0030;
      gD = (isL ? act.leftTricep : act.rightTricep) * 0.0028;
    } else {
      const isL = t.side === 'left';
      gA = (isL ? act.leftQuad : act.rightQuad) * 0.0058;
      gB = (isL ? act.leftCalf : act.rightCalf) * 0.0062;
      gC = (isL ? act.leftQuad : act.rightQuad) * 0.0042;
      gD = thighJ * 0.85;
    }

    // Skip buffer upload when deformation hasn't changed meaningfully (huge FPS boost!)
    const key = `${Math.round(gA * 4000)}_${Math.round(gB * 4000)}_${Math.round(gC * 4000)}_${Math.round(gD * 4000)}_${Math.round(shiftY * 4000)}`;
    if (key === t.lastKey) continue;
    t.lastKey = key;

    const pos = t.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const base = t.basePositions;
    const count = base.length / 3;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const radial =
        t.wA[i] * gA +
        t.wB[i] * gB +
        (t.kind === 'torso' ? t.wD[i] * gD : t.wC[i] * gC + t.wD[i] * gD);
      const liftY =
        t.kind === 'torso'
          ? t.wC[i] * gC + t.wA[i] * shiftY + t.wD[i] * gluteY * 0.9
          : t.kind === 'leg'
            ? t.wD[i] * thighJ * 0.65
            : 0;
      // The shared neck ring must stay fixed to its cervical bone. Fade
      // muscle movement toward it, so motion cannot split the attachment.
      const fixed=t.kind==='torso' ? 1-smoothstep(ANATOMY.neckCutY-.032,ANATOMY.neckCutY,base[i3+1]) : 1;
      arr[i3] = base[i3] + t.dirX[i] * radial*fixed;
      arr[i3 + 1] = base[i3 + 1] + liftY*fixed;
      arr[i3 + 2] = base[i3 + 2] + t.dirZ[i] * radial*fixed;
    }
    pos.needsUpdate = true;
  }
}
