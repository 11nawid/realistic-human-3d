import * as THREE from 'three';
import { ANATOMY, FINGER_NAMES, FINGER_SPECS } from './dimensions';
import type { HandSide } from './types';

export interface SkeletonBundle {
  boneList: THREE.Bone[];
  bones: Record<string, THREE.Bone>;
  boneIdx: Record<string, number>;
  restQuats: Record<string, THREE.Quaternion>;
  contactMarkers: THREE.Object3D[];
  skeleton: THREE.Skeleton;
}

export function createFigureSkeleton(root: THREE.Group): SkeletonBundle {
  const boneList: THREE.Bone[] = [];
  const bones: Record<string, THREE.Bone> = {};
  const boneIdx: Record<string, number> = {};

  function addBone(name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Bone {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    boneIdx[name] = boneList.length;
    boneList.push(b);
    bones[name] = b;
    return b;
  }

  const bRoot = addBone('root', root, 0, 0, 0);
  const bHips = addBone('hips', bRoot, 0, ANATOMY.hipJointY, 0);
  const bSpine = addBone('spine', bHips, 0, 0.99 - ANATOMY.hipJointY, 0);
  const bChest = addBone('chest', bSpine, 0, 1.15 - 0.99, 0);
  addBone('neck', bChest, 0, 1.41 - 1.15, -0.005);

  for (const side of ['left', 'right'] as HandSide[]) {
    const sign = side === 'left' ? 1 : -1;
    const bClav = addBone(
      `${side}Clavicle`,
      bChest,
      sign * ANATOMY.claviclePivotX,
      ANATOMY.claviclePivotY - 1.15,
      -0.008
    );
    const bShld = addBone(
      `${side}Shoulder`,
      bClav,
      sign * (ANATOMY.shoulderJointX - ANATOMY.claviclePivotX),
      ANATOMY.shoulderY - ANATOMY.claviclePivotY,
      ANATOMY.shoulderJointZ + 0.008
    );
    const bElbow = addBone(`${side}Elbow`, bShld, 0, -ANATOMY.upperArmLen, 0);
    const bWrist = addBone(`${side}Wrist`, bElbow, 0, -ANATOMY.forearmLen, 0);

    for (const fName of FINGER_NAMES) {
      const spec = FINGER_SPECS[fName];
      const f1 = addBone(
        `${side}_${fName}_1`,
        bWrist,
        spec.baseZ * sign,
        spec.baseY,
        spec.baseX
      );
      if (fName === 'thumb') {
        // XZY order (R = R_x * R_z * R_y): first pronate around Y so nail faces dorsolaterally (+sign*X, +Z)
        // and pad faces index/middle fingers; then angle palmarly (-sign*Z) and abduct radially forward (-X).
        f1.rotation.set(-0.48, -sign * 1.04, -sign * 0.28, 'XZY');
      } else {
        // Negative X rotation spreads index outward (+Z); positive X spreads pinky outward (-Z).
        const fan =
          fName === 'index'
            ? -0.105
            : fName === 'middle'
              ? -0.014
              : fName === 'ring'
                ? 0.062
                : 0.148;
        f1.rotation.set(fan, 0, -sign * 0.02, 'YXZ');
      }
      const f2 = addBone(`${side}_${fName}_2`, f1, 0, -spec.lengths[0], 0);
      addBone(`${side}_${fName}_3`, f2, 0, -spec.lengths[1], 0);
    }
  }

  const contactMarkers: THREE.Object3D[] = [];
  for (const side of ['left', 'right'] as HandSide[]) {
    const sign = side === 'left' ? 1 : -1;
    const bHip = addBone(`${side}Hip`, bHips, sign * ANATOMY.hipJointX, 0, 0);
    const bKnee = addBone(`${side}Knee`, bHip, 0, ANATOMY.kneeY - ANATOMY.hipJointY, 0);
    const bAnkle = addBone(`${side}Ankle`, bKnee, 0, ANATOMY.ankleY - ANATOMY.kneeY, 0);
    const bToes = addBone(`${side}Toes`, bAnkle, 0, -0.056, 0.125);

    const heelMarker = new THREE.Object3D();
    heelMarker.position.set(0, -ANATOMY.ankleY, ANATOMY.heelZ);
    bAnkle.add(heelMarker);
    contactMarkers.push(heelMarker);

    const ballMarker = new THREE.Object3D();
    ballMarker.position.set(0, -ANATOMY.ankleY, 0.122);
    bAnkle.add(ballMarker);
    contactMarkers.push(ballMarker);

    const toeTipMarker = new THREE.Object3D();
    toeTipMarker.position.set(0, -0.016, 0.048);
    bToes.add(toeTipMarker);
    contactMarkers.push(toeTipMarker);
  }

  const restQuats: Record<string, THREE.Quaternion> = {};
  for (const b of boneList) {
    restQuats[b.name] = b.quaternion.clone();
  }

  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);

  return {
    boneList,
    bones,
    boneIdx,
    restQuats,
    contactMarkers,
    skeleton,
  };
}
