import * as THREE from 'three';
import { buildAnatomicBody, configureHumanFingerRig } from '../human/anatomicBody';
import { createGarmentShellPhysics } from '../human/garmentShellPhysics';
import { attachAnatomicNails } from '../human/anatomicNails';
import { createLiveDrape } from '../human/nedoCloth';
import { buildReferenceOutfit } from '../clothes/outfits/buildOutfits';
import {
  HAND_FINGER_ANATOMY,
  isMeshVisibleForBodyPart,
} from '../hands/shared/handAnatomy';
import {
  buildHandSoftTissueTargets,
  updateHandSoftTissue,
} from '../hands/shared/handSoftTissue';
import {
  applyClothImpulse,
  pullClothVertices,
  resetClothState,
  updateClothPhysics,
} from '../physics/clothPhysics';
import {
  createZeroMotionContext,
  type ClothBoneCapsule,
  type ClothMotionContext,
} from '../physics/clothSolver';
import { isClothGrabKind } from '../physics/dragSolver';
import { buildMuscleTargets, updateMuscleDeformations } from '../physics/muscles';
import { createSoftTissueState, updateSoftTissue } from '../physics/softTissue';
import { ANATOMY, FINGER_NAMES } from './dimensions';
import type { FigureMaterials } from './materials';
import { createFigureSkeleton } from './skeleton';
import type {
  BodyPartView,
  BuildContext,
  CharacterPose,
  ClothMeshEntry,
  FigureRig,
  FingerName,
  GrabMeta,
  HandSide,
  OutfitId,
} from './types';

const _tmpVec = new THREE.Vector3();
const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _clampAccel = (v: number, lim = 14) => Math.max(-lim, Math.min(lim, Number.isFinite(v) ? v : 0));

export function buildFigure(
  materials: FigureMaterials,
  shadowDiscTex: THREE.CanvasTexture
): FigureRig {
  const root = new THREE.Group();
  root.name = 'FigureRoot';

  const { bones, boneIdx, restQuats, contactMarkers, skeleton } = createFigureSkeleton(root);

  const geometries: THREE.BufferGeometry[] = [];
  const meshes: THREE.SkinnedMesh[] = [];
  const clothEntries: ClothMeshEntry[] = [];
  const interactiveMeshes: THREE.Object3D[] = [];

  const attachSkinned = (
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    grabMeta: GrabMeta,
    castShadow = true
  ): THREE.SkinnedMesh => {
    geometries.push(geo);
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.userData.grab = grabMeta;
    mesh.bind(skeleton);
    root.add(mesh);
    meshes.push(mesh);
    interactiveMeshes.push(mesh);
    return mesh;
  };

  const ctx: BuildContext = {
    root,
    skeleton,
    bones,
    boneIdx,
    restQuats,
    geometries,
    meshes,
    clothEntries,
    attachSkinned,
  };

  // The old segmented procedural mannequin is no longer constructed.
  configureHumanFingerRig(ctx);
  const anatomical = buildAnatomicBody(ctx,materials);
  const nails=attachAnatomicNails(ctx,materials);
  const drape=createLiveDrape(ctx,materials.dupatta);
  const referenceOutfit=buildReferenceOutfit(ctx);
  const referenceHem=createLiveDrape(ctx,referenceOutfit.kurtiMaterial,referenceOutfit.sampleWaist,referenceOutfit.upperMesh,referenceOutfit.meshes.filter(m=>m.name.startsWith("ReferenceWideLeg")));
  const shellPhysics=createGarmentShellPhysics(ctx,referenceOutfit.meshes.filter(m=>m===referenceOutfit.upperMesh||m.name.startsWith('ReferenceWideLeg')),referenceOutfit.upperMesh);
  // Include rigid nail/toenail/ring/bag/shoe/button meshes in raycast & isolation targets
  root.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh &&
      obj.userData.grab &&
      !interactiveMeshes.includes(obj)
    ) {
      interactiveMeshes.push(obj);
    }
  });

  // Collect all outfit & accessory meshes and body-part isolation targets
  const clothesMeshes: THREE.Object3D[] = [];
  const isolationMeshes: Array<{
    obj: THREE.Object3D;
    isAccessory: boolean;
    grab?: GrabMeta;
    outfitId?: OutfitId;
  }> = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry.type === 'PlaneGeometry') return; // floor shadow disc handled below
    const grab = obj.userData.grab as GrabMeta | undefined;
    const isExtraOutfitMesh = Boolean(grab?.outfitId);
    const isButterAccessory =
      !isExtraOutfitMesh &&
      (obj.name.startsWith('Jutti_') ||
        obj.name.startsWith('GoldNecklace') ||
        obj.name.startsWith('GoldRing_'));
    const isAccessory =
      isButterAccessory ||
      (isExtraOutfitMesh && (grab?.kind === 'foot' || obj.name.includes('Necklace') || obj.name.includes('Cross')));
    const isOuterCloth =
      grab && isClothGrabKind(grab.kind) && grab.kind !== 'tankTop' && grab.kind !== 'shorts';
    const outfitId: OutfitId | undefined =
      grab?.outfitId ?? (isOuterCloth || isButterAccessory ? 'butter' : undefined);
    if (outfitId && grab && !grab.outfitId) {
      grab.outfitId = outfitId;
    }
    if (isOuterCloth || isAccessory) {
      clothesMeshes.push(obj);
    }
    isolationMeshes.push({ obj, isAccessory, grab, outfitId });
  });

  // Tag butter cloth entries explicitly so reset/gust/physics can filter cleanly
  for (const ce of clothEntries) {
    if (!ce.outfitId && ce.kind !== 'tankTop' && ce.kind !== 'shorts') {
      ce.outfitId = 'butter';
    }
  }

  let currentShowClothes = true;
  let currentBodyPart: BodyPartView = 'full';
  let currentOutfit: OutfitId = 'magenta_kurti';

  const applyVisibility = (): void => {
    for (const entry of isolationMeshes) {
      if(entry.obj.name==="NeckTruncationCap"&&currentBodyPart==="full"){entry.obj.visible=false;continue;}
      entry.obj.visible = isMeshVisibleForBodyPart(
        entry.obj.name,
        entry.grab?.kind,
        entry.isAccessory,
        currentBodyPart,
        currentShowClothes,
        entry.outfitId,
        currentOutfit
      );
    }
    nails.setView(currentBodyPart);
    anatomical.setView(currentBodyPart,currentShowClothes&&currentOutfit==='magenta_kurti');
    drape.mesh.visible=currentShowClothes&&currentOutfit==='butter'&&(currentBodyPart==='full'||currentBodyPart==='legs'||currentBodyPart==='torso');
    referenceHem.mesh.visible=currentShowClothes&&currentOutfit==='magenta_kurti'&&(currentBodyPart==='full'||currentBodyPart==='legs'||currentBodyPart==='torso');
    shadowDisc.visible = currentBodyPart === 'full' || currentBodyPart === 'legs' || currentBodyPart === 'feet';
  };

  const setClothesVisible = (visible: boolean): void => {
    if (currentShowClothes === visible) return;
    currentShowClothes = visible;
    applyVisibility();
  };

  const setOutfit = (outfitId: OutfitId): void => {
    if (currentOutfit === outfitId) return;
    currentOutfit = outfitId; anatomical.setOutfit(outfitId);
    applyVisibility();
    resetClothState(clothEntries);drape.reset();referenceHem.reset();
  };

  const setBodyPartView = (part: BodyPartView, showClothes: boolean): void => {
    if (currentBodyPart === part && currentShowClothes === showClothes) return;
    currentBodyPart = part;
    currentShowClothes = showClothes;
    applyVisibility();
  };

  // Subtle radial contact shadow disc directly on studio floor (y = 0.001)
  const shadowGeo = new THREE.PlaneGeometry(0.68, 0.62);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowDiscTex,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.001;
  root.add(shadowDisc);
  applyVisibility();

  const softTissue = createSoftTissueState();
  let prevPelvisY = 0;
  let prevPelvisX = 0;

  // Capture bind-pose arm/leg tapered capsules in figure root space for sleeve & palazzo collision
  root.updateMatrixWorld(true);
  const makeCapsule = (
    boneA: string,
    boneB: string,
    rA: number,
    rB: number,
    side: HandSide
  ): ClothBoneCapsule => {
    bones[boneA].getWorldPosition(_tmpVecA);
    bones[boneB].getWorldPosition(_tmpVecB);
    return {
      ax: _tmpVecA.x,
      ay: _tmpVecA.y,
      az: _tmpVecA.z,
      bx: _tmpVecB.x,
      by: _tmpVecB.y,
      bz: _tmpVecB.z,
      rA,
      rB,
      side,
    };
  };
  // Capture bind-pose arm/leg tapered capsules in figure root space for pre-skinning sleeve & pants PBD collision.
  // (Live limb swing drives inertial lag via clothMotion velocities — keeping capsules in rest space prevents sideways wing distortion!)
  const armCapsules: ClothBoneCapsule[] = [
    makeCapsule('leftShoulder', 'leftElbow', 0.044, 0.036, 'left'),
    makeCapsule('leftElbow', 'leftWrist', 0.035, 0.025, 'left'),
    makeCapsule('rightShoulder', 'rightElbow', 0.044, 0.036, 'right'),
    makeCapsule('rightElbow', 'rightWrist', 0.035, 0.025, 'right'),
  ];
  const legCapsules: ClothBoneCapsule[] = [
    makeCapsule('leftHip', 'leftKnee', 0.072, 0.052, 'left'),
    makeCapsule('leftKnee', 'leftAnkle', 0.050, 0.034, 'left'),
    makeCapsule('rightHip', 'rightKnee', 0.072, 0.052, 'right'),
    makeCapsule('rightKnee', 'rightAnkle', 0.050, 0.034, 'right'),
  ];

  // Zero-GC motion tracking state for skeleton-driven cloth inertia
  const clothMotion: ClothMotionContext = createZeroMotionContext();
  clothMotion.armCapsules = armCapsules;
  clothMotion.legCapsules = legCapsules;
  clothMotion.gravityScale = 1.0;
  let motionInit = false;
  let prevHipsX = 0;
  let prevHipsY = 0;
  let prevHipsZ = 0;
  let prevHipsVx = 0;
  let prevHipsVy = 0;
  let prevHipsVz = 0;
  let prevChestX = 0;
  let prevChestY = 0;
  let prevChestZ = 0;
  let prevChestVx = 0;
  let prevChestVy = 0;
  let prevChestVz = 0;
  let prevLKneeX = 0;
  let prevLKneeZ = 0;
  let prevRKneeX = 0;
  let prevRKneeZ = 0;
  let prevLWristX = 0;
  let prevLWristY = 0;
  let prevLWristZ = 0;
  let prevRWristX = 0;
  let prevRWristY = 0;
  let prevRWristZ = 0;

  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();

  function applyFingerChain(
    prefix: HandSide,
    fName: FingerName,
    curl: number,
    spread: number
  ): void {
    const sign = prefix === 'left' ? 1 : -1;
    const b1 = bones[`${prefix}_${fName}_1`];
    const b2 = bones[`${prefix}_${fName}_2`];
    const b3 = bones[`${prefix}_${fName}_3`];

    b1.quaternion.copy(restQuats[b1.name]);

    if (fName === 'thumb') {
      // Negative X opens thumb outward radially (+Z); positive Y rotates into palmar opposition toward index/middle pads.
      // As curl increases, thumb sweeps smoothly across palm in natural opposition.
      const abduct = -spread * 0.28 + curl * 0.24;
      const oppYaw = sign * curl * 0.22;
      const flex1 = -sign * curl * 0.42;
      eTmp.set(abduct, oppYaw, flex1, 'YXZ');
      qTmp.setFromEuler(eTmp);
      b1.quaternion.multiply(qTmp);
      b2.quaternion.copy(restQuats[b2.name]).multiply(qTmp.setFromEuler(eTmp.set(0,0,-sign*curl*.68)));
      b3.quaternion.copy(restQuats[b3.name]).multiply(qTmp.setFromEuler(eTmp.set(0,0,-sign*curl*.88)));
    } else {
      // Sign-correct X splay: negative moves index toward +Z (outward), positive moves pinky toward -Z (outward).
      // Subtle convergence pulls fingertips gently toward scaphoid/palm center when curled tightly.
      const spec = HAND_FINGER_ANATOMY[fName];
      const splayX = spread * spec.spreadFactor * (1 - curl * 0.62);
      const convergeX = curl * spec.convergenceFactor;
      const c1 = curl * 1.42;
      const c2 = curl * 1.66;
      const c3 = curl * 1.18;
      eTmp.set(splayX + convergeX, 0, -sign * c1, 'YXZ');
      qTmp.setFromEuler(eTmp);
      b1.quaternion.multiply(qTmp);
      b2.quaternion.copy(restQuats[b2.name]).multiply(qTmp.setFromEuler(eTmp.set(0,0,-sign*c2)));
      b3.quaternion.copy(restQuats[b3.name]).multiply(qTmp.setFromEuler(eTmp.set(0,0,-sign*c3)));
    }
  }

  function applyPose(pose: CharacterPose, groundLock = true, activeMotion = false): void {
    root.userData.poseRevision=(root.userData.poseRevision??0)+1;
    const breathMicro = Math.sin(softTissue.breathPhase) * 0.008;
    const hips = bones.hips;
    hips.position.set(
      pose.pelvisX + softTissue.hipOffsetX * 0.22,
      ANATOMY.hipJointY + pose.pelvisY + softTissue.bellyOffsetY * 0.16,
      pose.pelvisZ
    );
    hips.rotation.set(pose.pelvisPitch, pose.pelvisYaw, pose.pelvisRoll, 'YXZ');

    bones.spine.rotation.set(pose.spinePitch + breathMicro * 0.4, pose.spineYaw, pose.spineRoll, 'YXZ');
    bones.chest.rotation.set(
      pose.chestPitch - breathMicro * 0.95 + softTissue.bustOffsetY * 1.35,
      pose.chestYaw,
      pose.chestRoll + softTissue.bustOffsetX * 0.9,
      'YXZ'
    );
    bones.neck.rotation.set(pose.neckPitch + breathMicro * 0.35, pose.neckYaw, pose.neckRoll, 'YXZ');

    for (const side of ['left', 'right'] as HandSide[]) {
      const sign = side === 'left' ? 1 : -1;
      const arm = side === 'left' ? pose.leftArm : pose.rightArm;

      const autoClavicle = Math.max(0, arm.shoulderLift - 0.28) * 0.22;
      bones[`${side}Clavicle`].rotation.set(
        0,
        0,
        sign * Math.min(0.28, arm.clavicleLift + autoClavicle + Math.max(0, breathMicro) * 0.8),
        'YXZ'
      );
      bones[`${side}Shoulder`].rotation.set(
        -arm.shoulderSwing,
        sign * arm.shoulderTwist,
        sign * arm.shoulderLift,
        'ZYX'
      );
      bones[`${side}Elbow`].rotation.set(-arm.elbowBend, 0, 0, 'YXZ');
      bones[`${side}Wrist`].rotation.set(
        arm.hand.wristTilt,
        sign * arm.hand.wristTwist,
        -sign * arm.hand.wristFlex,
        'YXZ'
      );

      for (const fName of FINGER_NAMES) {
        applyFingerChain(side, fName, arm.hand.fingers[fName], arm.hand.fingers.spread);
      }

      const leg = side === 'left' ? pose.leftLeg : pose.rightLeg;
      bones[`${side}Hip`].rotation.set(
        -leg.hipSwing,
        sign * leg.hipTwist,
        sign * leg.hipAbduct,
        'ZYX'
      );
      bones[`${side}Knee`].rotation.set(leg.kneeBend, 0, 0, 'YXZ');
      bones[`${side}Ankle`].rotation.set(leg.anklePitch, 0, sign * leg.ankleRoll, 'YXZ');
      bones[`${side}Toes`].rotation.set(leg.toeCurl, 0, 0, 'YXZ');
    }

    if (groundLock) {
      root.position.y = 0;
      root.updateMatrixWorld(true);
      let minY = Infinity;
      for (const m of contactMarkers) {
        m.getWorldPosition(_tmpVec);
        if (_tmpVec.y < minY) minY = _tmpVec.y;
      }
      if (Number.isFinite(minY)) {
        root.position.y = -minY;
      }
    }
    shadowDisc.position.set(pose.pelvisX * 0.65, -root.position.y + 0.001, pose.pelvisZ * 0.65);
    shellPhysics.update(currentShowClothes&&currentOutfit==='magenta_kurti',activeMotion);
    referenceHem.resolveLayers(activeMotion);
  }

  function updatePhysics(
    dt: number,
    timeSec: number,
    pose: CharacterPose,
    speed: number
  ): void {
    const safeDt = Math.max(0.004, Math.min(0.033, Number.isFinite(dt) ? dt : 0.016));
    const invDt = 1 / safeDt;
    const rx = root.position.x;
    const ry = root.position.y;
    const rz = root.position.z;

    bones.hips.getWorldPosition(_tmpVec);
    const hx = _tmpVec.x - rx;
    const hy = _tmpVec.y - ry;
    const hz = _tmpVec.z - rz;

    bones.chest.getWorldPosition(_tmpVec);
    const cx = _tmpVec.x - rx;
    const cy = _tmpVec.y - ry;
    const cz = _tmpVec.z - rz;

    bones.leftKnee.getWorldPosition(_tmpVec);
    const lkx = _tmpVec.x - rx;
    const lkz = _tmpVec.z - rz;

    bones.rightKnee.getWorldPosition(_tmpVec);
    const rkx = _tmpVec.x - rx;
    const rkz = _tmpVec.z - rz;

    bones.leftWrist.getWorldPosition(_tmpVec);
    const lwx = _tmpVec.x - rx;
    const lwy = _tmpVec.y - ry;
    const lwz = _tmpVec.z - rz;

    bones.rightWrist.getWorldPosition(_tmpVec);
    const rwx = _tmpVec.x - rx;
    const rwy = _tmpVec.y - ry;
    const rwz = _tmpVec.z - rz;

    if (!motionInit) {
      prevHipsX = hx;
      prevHipsY = hy;
      prevHipsZ = hz;
      prevChestX = cx;
      prevChestY = cy;
      prevChestZ = cz;
      prevLKneeX = lkx;
      prevLKneeZ = lkz;
      prevRKneeX = rkx;
      prevRKneeZ = rkz;
      prevLWristX = lwx;
      prevLWristY = lwy;
      prevLWristZ = lwz;
      prevRWristX = rwx;
      prevRWristY = rwy;
      prevRWristZ = rwz;
      motionInit = true;
    } else {
      const hvx = Math.max(-2.5, Math.min(2.5, (hx - prevHipsX) * invDt));
      const hvy = Math.max(-2.5, Math.min(2.5, (hy - prevHipsY) * invDt));
      const hvz = Math.max(-2.5, Math.min(2.5, (hz - prevHipsZ) * invDt));

      const cvx = Math.max(-2.5, Math.min(2.5, (cx - prevChestX) * invDt));
      const cvy = Math.max(-2.5, Math.min(2.5, (cy - prevChestY) * invDt));
      const cvz = Math.max(-2.5, Math.min(2.5, (cz - prevChestZ) * invDt));

      clothMotion.pelvisVelX = hvx;
      clothMotion.pelvisVelY = hvy;
      clothMotion.pelvisVelZ = hvz;
      clothMotion.pelvisAccelX = _clampAccel((hvx - prevHipsVx) * invDt);
      clothMotion.pelvisAccelY = _clampAccel((hvy - prevHipsVy) * invDt);
      clothMotion.pelvisAccelZ = _clampAccel((hvz - prevHipsVz) * invDt);

      clothMotion.chestAccelX = _clampAccel((cvx - prevChestVx) * invDt);
      clothMotion.chestAccelY = _clampAccel((cvy - prevChestVy) * invDt);
      clothMotion.chestAccelZ = _clampAccel((cvz - prevChestVz) * invDt);

      // Include knee/wrist velocity relative to pelvis so walking leg swing & arm waves ripple naturally
      clothMotion.leftLegVelX = Math.max(-2.5, Math.min(2.5, (lkx - prevLKneeX) * invDt - hvx));
      clothMotion.leftLegVelZ = Math.max(-2.5, Math.min(2.5, (lkz - prevLKneeZ) * invDt - hvz));
      clothMotion.rightLegVelX = Math.max(-2.5, Math.min(2.5, (rkx - prevRKneeX) * invDt - hvx));
      clothMotion.rightLegVelZ = Math.max(-2.5, Math.min(2.5, (rkz - prevRKneeZ) * invDt - hvz));

      clothMotion.leftArmVelX = Math.max(-2.5, Math.min(2.5, (lwx - prevLWristX) * invDt - cvx));
      clothMotion.leftArmVelY = Math.max(-2.5, Math.min(2.5, (lwy - prevLWristY) * invDt - cvy));
      clothMotion.leftArmVelZ = Math.max(-2.5, Math.min(2.5, (lwz - prevLWristZ) * invDt - cvz));
      clothMotion.rightArmVelX = Math.max(-2.5, Math.min(2.5, (rwx - prevRWristX) * invDt - cvx));
      clothMotion.rightArmVelY = Math.max(-2.5, Math.min(2.5, (rwy - prevRWristY) * invDt - cvy));
      clothMotion.rightArmVelZ = Math.max(-2.5, Math.min(2.5, (rwz - prevRWristZ) * invDt - cvz));

      const motionMag =
        Math.hypot(hvx, hvy, hvz) +
        Math.hypot(clothMotion.leftLegVelX, clothMotion.leftLegVelZ) +
        Math.hypot(clothMotion.rightLegVelX, clothMotion.rightLegVelZ);
      clothMotion.isMoving = motionMag > 0.03;
      clothMotion.speed = speed;

      prevHipsVx = hvx;
      prevHipsVy = hvy;
      prevHipsVz = hvz;
      prevChestVx = cvx;
      prevChestVy = cvy;
      prevChestVz = cvz;
      prevHipsX = hx;
      prevHipsY = hy;
      prevHipsZ = hz;
      prevChestX = cx;
      prevChestY = cy;
      prevChestZ = cz;
      prevLKneeX = lkx;
      prevLKneeZ = lkz;
      prevRKneeX = rkx;
      prevRKneeZ = rkz;
      prevLWristX = lwx;
      prevLWristY = lwy;
      prevLWristZ = lwz;
      prevRWristX = rwx;
      prevRWristY = rwy;
      prevRWristZ = rwz;
    }

    updateSoftTissue(softTissue, {
      dt: safeDt,
      timeSec,
      pose,
      prevPelvisY,
      prevPelvisX,
      speed,
    });
    prevPelvisY = pose.pelvisY;
    prevPelvisX = pose.pelvisX;
    anatomical.update(pose,softTissue);
    drape.update(dt,currentShowClothes&&currentOutfit==='butter'&&(currentBodyPart==='full'||currentBodyPart==='legs'||currentBodyPart==='torso'));
    referenceHem.update(dt,currentShowClothes&&currentOutfit==='magenta_kurti'&&(currentBodyPart==='full'||currentBodyPart==='legs'||currentBodyPart==='torso'));
    if (
      currentShowClothes &&
      (currentBodyPart === 'full' ||
        currentBodyPart === 'torso' ||
        currentBodyPart === 'arms' ||
        currentBodyPart === 'legs')
    ) {
      updateClothPhysics(clothEntries, softTissue, safeDt, timeSec, speed, clothMotion);
    }
  }

  function pullCloth(
    mesh: THREE.SkinnedMesh,
    localPoint: THREE.Vector3,
    localDelta: THREE.Vector3,
    radius = 0.095
  ): void {
    if(mesh===drape.mesh){drape.pull(localPoint,localDelta,radius);return;}if(mesh===referenceHem.mesh){referenceHem.pull(localPoint,localDelta,radius);shellPhysics.pull(mesh,localPoint,localDelta,radius);return;}if(shellPhysics.owns(mesh)){shellPhysics.pull(mesh,localPoint,localDelta,radius);return;}
    const entry = clothEntries.find((c) => c.mesh === mesh);
    if (!entry) return;
    pullClothVertices(entry, localPoint, localDelta, radius);
  }

  function resetCloth(): void {
    resetClothState(clothEntries);drape.reset();referenceHem.reset();
  }

  function setWalkOffset(z: number): void {
    root.position.z = z;
  }

  function setGravityScale(scale: number): void {
    drape.setGravity(scale);referenceHem.setGravity(scale);shellPhysics.setGravity(scale);
    clothMotion.gravityScale = Math.max(0.1, Math.min(2.5, Number.isFinite(scale) ? scale : 1.0));
  }

  function triggerClothGust(fx = 2.6, fy = -0.32, fz = 1.9): void {
    drape.gust(fx,fy,fz);referenceHem.gust(fx,fy,fz);shellPhysics.gust(fx,fy,fz);
  }

  root.updateMatrixWorld(true);

  return {
    root,
    skeleton,
    bones,
    contactMarkers,
    interactiveMeshes,
    clothEntries,
    clothesMeshes,
    setClothesVisible,
    setOutfit,
    setGravityScale,
    triggerClothGust,
    setBodyPartView,
    applyPose,
    updatePhysics,
    pullCloth,
    resetCloth,
    setWalkOffset,
    dispose: () => {
      for (const g of geometries) g.dispose();
      shellPhysics.dispose();nails.dispose();anatomical.dispose();drape.dispose();referenceHem.dispose();referenceOutfit.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
    },
  };
}
