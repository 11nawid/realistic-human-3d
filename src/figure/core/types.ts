import type * as THREE from 'three';

export type MotionPreset = 'stand' | 'walk' | 'wave' | 'hands' | 'pose';
export type BodyPartView = 'full' | 'hands' | 'arms' | 'torso' | 'legs' | 'feet';
export type LightingPreset = 'studio' | 'daylight' | 'warm' | 'low';
export type HandSide = 'left' | 'right';
export type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
export type HandGesture = 'rest' | 'open' | 'fist' | 'point' | 'pinch' | 'grip' | 'peace';
export type OutfitId =
  | 'butter'
  | 'magenta_kurti'
  | 'rose_chikankari'
  | 'white_floral'
  | 'yellow_hoodie';

export interface FingerPose {
  thumb: number;
  index: number;
  middle: number;
  ring: number;
  pinky: number;
  spread: number;
}

export interface HandJointPose {
  wristFlex: number;
  wristTilt: number;
  wristTwist: number;
  fingers: FingerPose;
}

export interface ArmPose {
  clavicleLift: number;
  shoulderLift: number;
  shoulderSwing: number;
  shoulderTwist: number;
  elbowBend: number;
  hand: HandJointPose;
}

export interface LegPose {
  hipSwing: number;
  hipAbduct: number;
  hipTwist: number;
  kneeBend: number;
  anklePitch: number;
  ankleRoll: number;
  toeCurl: number;
}

export interface CharacterPose {
  pelvisY: number;
  pelvisX: number;
  pelvisZ: number;
  pelvisPitch: number;
  pelvisYaw: number;
  pelvisRoll: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  chestPitch: number;
  chestYaw: number;
  chestRoll: number;
  neckPitch: number;
  neckYaw: number;
  neckRoll: number;
  leftArm: ArmPose;
  rightArm: ArmPose;
  leftLeg: LegPose;
  rightLeg: LegPose;
}

export type GrabKind =
  | 'neck'
  | 'chest'
  | 'belly'
  | 'pelvis'
  | 'shoulder'
  | 'upperArm'
  | 'forearm'
  | 'hand'
  | 'finger'
  | 'thigh'
  | 'knee'
  | 'calf'
  | 'foot'
  | 'toe'
  | 'tankTop'
  | 'shorts'
  | 'kameez'
  | 'palazzo'
  | 'dupatta';

export type GrabMode = 'body' | 'clothes';

export interface GrabMeta {
  kind: GrabKind;
  side?: HandSide;
  finger?: FingerName;
  outfitId?: OutfitId;
}

export type ClothFabricKind =
  | 'collar'
  | 'chiffon'
  | 'georgette'
  | 'silk'
  | 'cotton'
  | 'denim'
  | 'fleece';

export interface ClothMeshEntry {
  name: string;
  kind: 'tankTop' | 'shorts' | 'kameez' | 'palazzo' | 'dupatta';
  outfitId?: OutfitId;
  mesh: THREE.SkinnedMesh;
  basePositions: Float32Array;
  offsets: Float32Array;
  velocities: Float32Array;
  hemWeights: Float32Array;
  fabric?: ClothFabricKind;
  gridRows?: number;
  gridCols?: number;
  wrapCols?: boolean;
}

export interface BuildContext {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  bones: Record<string, THREE.Bone>;
  boneIdx: Record<string, number>;
  restQuats: Record<string, THREE.Quaternion>;
  geometries: THREE.BufferGeometry[];
  meshes: THREE.SkinnedMesh[];
  clothEntries: ClothMeshEntry[];
  attachSkinned: (
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    grabMeta: GrabMeta,
    castShadow?: boolean
  ) => THREE.SkinnedMesh;
}

export interface SoftTissueState {
  breathPhase: number;
  bustOffsetY: number;
  bustVelY: number;
  bustOffsetX: number;
  bustVelX: number;
  bellyOffsetY: number;
  bellyVelY: number;
  hipOffsetX: number;
  hipVelX: number;
  gluteOffsetY?: number;
  gluteVelY?: number;
  thighJiggle?: number;
  thighVel?: number;
  shoulderBounceY?: number;
  shoulderVelY?: number;
}

export interface FigureRig {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  bones: Record<string, THREE.Bone>;
  contactMarkers: THREE.Object3D[];
  interactiveMeshes: THREE.Object3D[];
  clothEntries: ClothMeshEntry[];
  clothesMeshes: THREE.Object3D[];
  setClothesVisible: (visible: boolean) => void;
  setOutfit: (outfitId: OutfitId) => void;
  setGravityScale: (scale: number) => void;
  triggerClothGust: (fx?: number, fy?: number, fz?: number) => void;
  setBodyPartView: (part: BodyPartView, showClothes: boolean) => void;
  applyPose: (pose: CharacterPose, groundLock?: boolean, activeMotion?: boolean) => void;
  updatePhysics: (dt: number, timeSec: number, pose: CharacterPose, speed: number) => void;
  pullCloth: (
    mesh: THREE.SkinnedMesh,
    localPoint: THREE.Vector3,
    localDelta: THREE.Vector3,
    radius?: number
  ) => void;
  resetCloth: () => void;
  setWalkOffset: (z: number) => void;
  dispose: () => void;
}
