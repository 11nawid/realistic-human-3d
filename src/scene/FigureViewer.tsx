import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { buildFigure } from '../figure/core/buildFigure';
import { attachIntegratedHead } from '../figure/core/integratedHead';
import {
  addPoseOffset,
  applyHandGestureOverride,
  clonePose,
  createZeroPose,
  dampPose,
  sampleHandInspectionPose,
  samplePresetPose,
} from '../figure/core/kinematics';
import { createFigureMaterials } from '../figure/core/materials';
import { createProceduralTextureSet } from '../figure/core/textures';
import type {
  BodyPartView,
  CharacterPose,
  FigureRig,
  FingerName,
  GrabMeta,
  GrabMode,
  HandGesture,
  LightingPreset,
  MotionPreset,
  OutfitId,
} from '../figure/core/types';
import { resolvePoseCollisions } from '../figure/physics/collision';
import {
  applyBodyDragDelta,
  isClothGrabKind,
  resolveEffectiveGrabMode,
} from '../figure/physics/dragSolver';

export interface ViewerStateRef {
  preset: MotionPreset;
  presetSeq: number;
  bodyPart: BodyPartView;
  bodyPartSeq: number;
  handGesture: HandGesture | null;
  lighting: LightingPreset;
  speed: number;
  showClothes: boolean;
  grabMode: GrabMode;
  outfit: OutfitId;
  gravityScale: number;
  gustSeq: number;
  syncViewState?: () => void;
}

interface FigureViewerProps {
  active?: boolean;
  stateRef: React.MutableRefObject<ViewerStateRef>;
  onContextLost?: () => void;
}

const DEFAULT_CAMERA_POS: [number, number, number] = [0, 0.87, 3.42];
const DEFAULT_CAMERA_TARGET: [number, number, number] = [0, 0.85, 0];

interface LightingConfig {
  bg: number;
  fog: number;
  fogDensity: number;
  envIntensity: number;
  exposure: number;
  hemiSky: number;
  hemiGround: number;
  hemiInt: number;
  keyColor: number;
  keyInt: number;
  keyPos: [number, number, number];
  fillColor: number;
  fillInt: number;
  rimLColor: number;
  rimLInt: number;
  rimRColor: number;
  rimRInt: number;
  softLInt: number;
  softRInt: number;
}

const LIGHTING_PRESETS: Record<LightingPreset, LightingConfig> = {
  studio: {
    bg: 0x050506,
    fog: 0x050506,
    fogDensity: 0.13,
    envIntensity: 0.30,
    exposure: 0.94,
    hemiSky: 0xb2bfd0,
    hemiGround: 0x201214,
    hemiInt: 0.30,
    keyColor: 0xfff4e8,
    keyInt: 1.85,
    keyPos: [-1.3, 2.28, 2.18],
    fillColor: 0xc2d1e4,
    fillInt: 0.48,
    rimLColor: 0xfff4e8,
    rimLInt: 1.10,
    rimRColor: 0xd9e6f8,
    rimRInt: 1.16,
    softLInt: 0.78,
    softRInt: 0.56,
  },
  daylight: {
    bg: 0x1a1f26,
    fog: 0x1a1f26,
    fogDensity: 0.08,
    envIntensity: 0.58,
    exposure: 1.04,
    hemiSky: 0xe6f0ff,
    hemiGround: 0x3b3532,
    hemiInt: 0.72,
    keyColor: 0xfffaf2,
    keyInt: 2.45,
    keyPos: [-1.1, 2.65, 2.4],
    fillColor: 0xd6e6fa,
    fillInt: 0.92,
    rimLColor: 0xf4f8ff,
    rimLInt: 0.95,
    rimRColor: 0xe2eeff,
    rimRInt: 1.05,
    softLInt: 0.95,
    softRInt: 0.78,
  },
  warm: {
    bg: 0x0e0a08,
    fog: 0x0e0a08,
    fogDensity: 0.12,
    envIntensity: 0.38,
    exposure: 1.02,
    hemiSky: 0xffdec2,
    hemiGround: 0x24120c,
    hemiInt: 0.38,
    keyColor: 0xffdcb0,
    keyInt: 2.55,
    keyPos: [-1.75, 1.95, 1.85],
    fillColor: 0x9ab0cf,
    fillInt: 0.42,
    rimLColor: 0xffca8a,
    rimLInt: 1.65,
    rimRColor: 0xffe0be,
    rimRInt: 1.35,
    softLInt: 0.88,
    softRInt: 0.52,
  },
  low: {
    bg: 0x030304,
    fog: 0x030304,
    fogDensity: 0.16,
    envIntensity: 0.16,
    exposure: 0.98,
    hemiSky: 0x6f7f98,
    hemiGround: 0x10080a,
    hemiInt: 0.18,
    keyColor: 0xfff2e2,
    keyInt: 2.65,
    keyPos: [-1.85, 1.68, 1.42],
    fillColor: 0x7b92b5,
    fillInt: 0.22,
    rimLColor: 0xffffff,
    rimLInt: 1.85,
    rimRColor: 0xbdd6f5,
    rimRInt: 1.62,
    softLInt: 0.46,
    softRInt: 0.28,
  },
};

const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _dragPlane = new THREE.Plane();
const _planeNormal = new THREE.Vector3();
const _hitPrev = new THREE.Vector3();
const _hitCurr = new THREE.Vector3();
const _worldDelta = new THREE.Vector3();
const _localPoint = new THREE.Vector3();
const _localDelta = new THREE.Vector3();
const _invMat = new THREE.Matrix4();
const _normalMat = new THREE.Matrix3();
const _leftWristPos = new THREE.Vector3();
const _rightWristPos = new THREE.Vector3();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _tmpBgColor = new THREE.Color();

function refineGrabMeta(meta: GrabMeta, meshName: string, worldPoint: THREE.Vector3, rootY: number): GrabMeta {
  const y = worldPoint.y - rootY;
  if (meshName === 'BodyTorsoNeck') {
    if (y >= 1.40) return { kind: 'neck' };
    if (y >= 1.13) return { kind: 'chest' };
    if (y >= 0.94) return { kind: 'belly' };
    return { kind: 'pelvis' };
  }
  if (meshName === 'leftArm' || meshName === 'rightArm') {
    const side = meshName === 'leftArm' ? 'left' : 'right';
    if (y >= 1.29) return { kind: 'shoulder', side };
    if (y >= 1.07) return { kind: 'upperArm', side };
    return { kind: 'forearm', side };
  }
  if (meshName === 'leftLeg' || meshName === 'rightLeg') {
    const side = meshName === 'leftLeg' ? 'left' : 'right';
    if (y >= 0.56) return { kind: 'thigh', side };
    if (y >= 0.39) return { kind: 'knee', side };
    if (y >= 0.14) return { kind: 'calf', side };
    return { kind: 'foot', side };
  }
  return meta;
}

export function FigureViewer({ stateRef, onContextLost, active=true }: FigureViewerProps) {
  const activeRef=useRef(active); activeRef.current=active;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onContextLostRef = useRef(onContextLost);
  onContextLostRef.current = onContextLost;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const diagnostic = new URLSearchParams(location.search).get("bodyInspect");
    const still = !!diagnostic;
    const renderer = new THREE.WebGLRenderer({
      preserveDrawingBuffer: still,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    let targetPixels=isSoftwareGl?480000:1000000;
    const pixelRatio=()=>Math.max(.5,Math.min(window.devicePixelRatio,1.5,Math.sqrt(targetPixels/Math.max(1,container.clientWidth*container.clientHeight))));
    renderer.setPixelRatio(still?Math.min(window.devicePixelRatio,1.5):pixelRatio());
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('data-testid', 'figure-canvas');
    canvas.dataset.softwareGl=String(isSoftwareGl);
    container.appendChild(canvas);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      onContextLostRef.current?.();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    // Seamless studio scene
    const scene = new THREE.Scene();
    const bgColor = new THREE.Color(LIGHTING_PRESETS.studio.bg);
    scene.background = bgColor;
    const fog = new THREE.FogExp2(LIGHTING_PRESETS.studio.fog, LIGHTING_PRESETS.studio.fogDensity);
    scene.fog = fog;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.045);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = LIGHTING_PRESETS.studio.envIntensity;
    pmremGenerator.dispose();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.02, 40);
    camera.position.set(...DEFAULT_CAMERA_POS);

    if(diagnostic==="side")camera.position.set(3.42,.87,0);
    if(diagnostic==="left")camera.position.set(-3.42,.87,0);
    if(diagnostic==="threequarter")camera.position.set(2.42,.87,2.42);
    if(diagnostic==="rear")camera.position.set(0,.87,-3.42);
    if(diagnostic==="neck")camera.position.set(0,1.51,.75);
    if(diagnostic==="neck-side")camera.position.set(.74,1.51,.08);
    if(diagnostic==="hips")camera.position.set(0,.85,.92);
    if(diagnostic==="feet")camera.position.set(.30,.23,.56);
    if(diagnostic==="hands")camera.position.set(0,.72,.78);
    const controls = new OrbitControls(camera, canvas);
    controls.target.set(...DEFAULT_CAMERA_TARGET);
    if(diagnostic==="neck"||diagnostic==="neck-side")controls.target.set(0,1.50,0);
    if(diagnostic==="hips")controls.target.set(0,.85,0);
    if(diagnostic==="feet")controls.target.set(0,.07,.07);
    if(diagnostic==="hands")controls.target.set(0,.72,0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.panSpeed = 0.9;
    controls.zoomSpeed = 1.05;
    controls.minDistance = 0.16;
    controls.maxDistance = 6.5;
    controls.maxPolarAngle = Math.PI * 0.68;
    controls.minPolarAngle = 0.08;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.update();

    // Seamless floor shadow receiver
    const floorGeo = new THREE.CircleGeometry(4.8, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.58 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    scene.add(floor);

    // Sculpted 3-point + dual-rim photoreal studio lighting
    const hemiLight = new THREE.HemisphereLight(0xb2bfd0, 0x201214, 0.34);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e8, 2.28);
    keyLight.position.set(-1.3, 2.28, 2.18);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 8;
      const d = 1.25;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = 1.9;
      keyLight.shadow.camera.bottom = -0.2;
      keyLight.shadow.bias = -0.00045;
      keyLight.shadow.normalBias = 0.0065;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc2d1e4, 0.48);
    fillLight.position.set(2.2, 1.35, 1.85);
    scene.add(fillLight);

    const rimLeft = new THREE.DirectionalLight(0xfff4e8, 1.35);
    rimLeft.position.set(-1.88, 2.12, -2.02);
    scene.add(rimLeft);

    const rimRight = new THREE.DirectionalLight(0xd9e6f8, 1.48);
    rimRight.position.set(1.88, 1.88, -1.92);
    scene.add(rimRight);

    let softboxLeft: THREE.RectAreaLight | null = null;
    let softboxRight: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      softboxLeft = new THREE.RectAreaLight(0xfff4ea, 0.78, 1.15, 2.25);
      softboxLeft.position.set(-1.62, 1.48, 1.36);
      softboxLeft.lookAt(0, 0.92, 0);
      scene.add(softboxLeft);

      softboxRight = new THREE.RectAreaLight(0xedf4ff, 0.56, 1.05, 2.05);
      softboxRight.position.set(1.68, 1.52, 1.28);
      softboxRight.lookAt(0, 0.92, 0);
      scene.add(softboxRight);
    }

    const applyLightingPreset = (preset: LightingPreset, instant = false) => {
      const cfg = LIGHTING_PRESETS[preset];
      const lerpAmt = instant ? 1.0 : 0.14;
      _tmpBgColor.setHex(cfg.bg);
      bgColor.lerp(_tmpBgColor, lerpAmt);
      fog.color.copy(bgColor);
      fog.density += (cfg.fogDensity - fog.density) * lerpAmt;
      scene.environmentIntensity += (cfg.envIntensity - scene.environmentIntensity) * lerpAmt;
      renderer.toneMappingExposure += (cfg.exposure - renderer.toneMappingExposure) * lerpAmt;

      hemiLight.color.lerp(_tmpBgColor.setHex(cfg.hemiSky), lerpAmt);
      hemiLight.groundColor.lerp(_tmpBgColor.setHex(cfg.hemiGround), lerpAmt);
      hemiLight.intensity += (cfg.hemiInt - hemiLight.intensity) * lerpAmt;

      keyLight.color.lerp(_tmpBgColor.setHex(cfg.keyColor), lerpAmt);
      keyLight.intensity += (cfg.keyInt - keyLight.intensity) * lerpAmt;
      keyLight.position.x += (cfg.keyPos[0] - keyLight.position.x) * lerpAmt;
      keyLight.position.y += (cfg.keyPos[1] - keyLight.position.y) * lerpAmt;
      keyLight.position.z += (cfg.keyPos[2] - keyLight.position.z) * lerpAmt;

      fillLight.color.lerp(_tmpBgColor.setHex(cfg.fillColor), lerpAmt);
      fillLight.intensity += (cfg.fillInt - fillLight.intensity) * lerpAmt;

      rimLeft.color.lerp(_tmpBgColor.setHex(cfg.rimLColor), lerpAmt);
      rimLeft.intensity += (cfg.rimLInt - rimLeft.intensity) * lerpAmt;

      rimRight.color.lerp(_tmpBgColor.setHex(cfg.rimRColor), lerpAmt);
      rimRight.intensity += (cfg.rimRInt - rimRight.intensity) * lerpAmt;

      if (softboxLeft) softboxLeft.intensity += (cfg.softLInt - softboxLeft.intensity) * lerpAmt;
      if (softboxRight) softboxRight.intensity += (cfg.softRInt - softboxRight.intensity) * lerpAmt;
    };

    // Build textures, materials & modular articulated figure
    const textures = createProceduralTextureSet(renderer.capabilities.getMaxAnisotropy(), isSoftwareGl, true);
    const materials = createFigureMaterials(textures);
    const figure: FigureRig = buildFigure(materials, textures.shadowDisc);
    scene.add(figure.root);
    const portraitHead=attachIntegratedHead(figure,materials,isSoftwareGl);

    let currentPose: CharacterPose = clonePose(samplePresetPose(stateRef.current.preset, 0));
    let dragOffsetPose: CharacterPose = createZeroPose();
    let lastPresetSeq = stateRef.current.presetSeq;
    let lastBodyPartSeq = stateRef.current.bodyPartSeq;
    let activeCameraGlide: { active: boolean; settleFrames: number } = { active: false, settleFrames: 0 };

    const computeCameraTargetForPart = (part: BodyPartView) => {
      if (part === 'hands') {
        figure.root.updateMatrixWorld(true);
        figure.bones.leftWrist.getWorldPosition(_leftWristPos);
        figure.bones.rightWrist.getWorldPosition(_rightWristPos);
        figure.bones.left_middle_2.getWorldPosition(_hitPrev);
        figure.bones.right_middle_2.getWorldPosition(_hitCurr);
        const mx = (_leftWristPos.x + _rightWristPos.x + _hitPrev.x + _hitCurr.x) * 0.25;
        const my = (_leftWristPos.y + _rightWristPos.y + _hitPrev.y + _hitCurr.y) * 0.25;
        const mz = (_leftWristPos.z + _rightWristPos.z + _hitPrev.z + _hitCurr.z) * 0.25;
        const span = Math.abs(_leftWristPos.x - _rightWristPos.x);
        const dist = Math.max(0.58, Math.min(0.95, 0.36 + span * 0.85));
        _camGoalTarget.set(mx, my, mz);
        _camGoalPos.set(mx, my + 0.02, mz + dist);
        return;
      }
      if (part === 'arms') {
        _camGoalTarget.set(0, 1.06, 0.04);
        _camGoalPos.set(0, 1.10, 1.50);
        return;
      }
      if (part === 'torso') {
        _camGoalTarget.set(0, 1.08, 0.0);
        _camGoalPos.set(0, 1.13, 1.28);
        return;
      }
      if (part === 'legs') {
        _camGoalTarget.set(0, 0.45, 0.0);
        _camGoalPos.set(0, 0.49, 1.90);
        return;
      }
      if (part === 'feet') {
        _camGoalTarget.set(0, 0.06, 0.05);
        _camGoalPos.set(0.08, 0.17, 0.66);
        return;
      }
      _camGoalTarget.set(...DEFAULT_CAMERA_TARGET);
      _camGoalPos.set(...DEFAULT_CAMERA_POS);
    };

    const onControlsStart = () => {
      activeCameraGlide.active = false;
    };
    controls.addEventListener('start', onControlsStart);

    applyLightingPreset(stateRef.current.lighting, true);
    figure.setBodyPartView(stateRef.current.bodyPart, stateRef.current.showClothes);
    figure.applyPose(currentPose, true);

    // Shader compilation is scheduled asynchronously below so switching
    // editors doesn't immediately block React on synchronous GPU linking.

    // Keyboard & pointer interaction state:
    // - Scroll wheel: zoom in/out
    // - Hold Space + drag: pan around
    // - Hold C + drag on any body part / finger / cloth: pose limb or pull fabric with physics
    const _boneWorldPos = new THREE.Vector3();
    const _boneProj = new THREE.Vector3();
    const _pickTargets: ReadonlyArray<{ bone: string; meta: GrabMeta; priority: number }> = (() => {
      const list: Array<{ bone: string; meta: GrabMeta; priority: number }> = [];
      for (const side of ['left', 'right'] as const) {
        for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky'] as const) {
          list.push({ bone: `${side}_${finger}_3`, meta: { kind: 'finger', side, finger }, priority: 0.72 });
          list.push({ bone: `${side}_${finger}_2`, meta: { kind: 'finger', side, finger }, priority: 0.76 });
          list.push({ bone: `${side}_${finger}_1`, meta: { kind: 'finger', side, finger }, priority: 0.80 });
        }
        list.push({ bone: `${side}Wrist`, meta: { kind: 'hand', side }, priority: 0.88 });
        list.push({ bone: `${side}Elbow`, meta: { kind: 'forearm', side }, priority: 1.0 });
        list.push({ bone: `${side}Shoulder`, meta: { kind: 'upperArm', side }, priority: 1.0 });
        list.push({ bone: `${side}Toes`, meta: { kind: 'toe', side }, priority: 0.82 });
        list.push({ bone: `${side}Ankle`, meta: { kind: 'foot', side }, priority: 0.92 });
        list.push({ bone: `${side}Knee`, meta: { kind: 'knee', side }, priority: 1.0 });
        list.push({ bone: `${side}Hip`, meta: { kind: 'thigh', side }, priority: 1.05 });
      }
      list.push({ bone: 'neck', meta: { kind: 'neck' }, priority: 1.0 });
      list.push({ bone: 'chest', meta: { kind: 'chest' }, priority: 1.1 });
      list.push({ bone: 'spine', meta: { kind: 'belly' }, priority: 1.1 });
      list.push({ bone: 'hips', meta: { kind: 'pelvis' }, priority: 1.1 });
      return list;
    })();

    let spaceHeld = false;
    let cHeld = false;
    let activeGrab: {
      meta: GrabMeta;
      mesh: THREE.SkinnedMesh | null;
      pointerId: number;
    } | null = null;

    const syncCursorAndDataset = () => {
      document.body.dataset.spacePan = spaceHeld ? 'true' : 'false';
      document.body.dataset.cDrag = cHeld ? 'true' : 'false';
      document.body.dataset.grab = activeGrab ? activeGrab.meta.kind : '';
      if (activeGrab) {
        canvas.style.cursor = 'grabbing';
      } else if (spaceHeld || cHeld) {
        canvas.style.cursor = 'grab';
      } else {
        canvas.style.cursor = 'default';
      }
    };

    const syncControlsMode = () => {
      if (activeGrab) {
        controls.enabled = false;
        return;
      }
      if (spaceHeld) {
        controls.enabled = true;
        controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
        return;
      }
      if (cHeld) {
        // Never allow camera orbit/rotation while holding C to manipulate parts
        controls.enabled = false;
        return;
      }
      controls.enabled = true;
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    };

    const releaseGrab = () => {
      if (!activeGrab) return;
      activeGrab = null;
      syncControlsMode();
      syncCursorAndDataset();
    };

    const isCKey = (e: KeyboardEvent) =>
      e.code === 'KeyC' || e.key === 'c' || e.key === 'C';

    const onKeyDown = (e: KeyboardEvent) => {
      if(!activeRef.current)return;
      if (e.code === 'Space') {
        if (!spaceHeld) {
          spaceHeld = true;
          syncControlsMode();
          syncCursorAndDataset();
        }
        e.preventDefault();
      } else if (isCKey(e)) {
        if (!cHeld) {
          cHeld = true;
          syncControlsMode();
          syncCursorAndDataset();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if(!activeRef.current)return;
      if (e.code === 'Space') {
        spaceHeld = false;
        syncControlsMode();
        syncCursorAndDataset();
      } else if (isCKey(e)) {
        cHeld = false;
        releaseGrab();
        syncControlsMode();
        syncCursorAndDataset();
      }
    };

    const onWindowBlur = () => {
      portraitHead.clearPointer();
      if(!activeRef.current)return;
      spaceHeld = false;
      cHeld = false;
      releaseGrab();
      syncControlsMode();
      syncCursorAndDataset();
    };

    const updatePointerNdc = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const findNearestJointMeta = (
      e: PointerEvent
    ): { meta: GrabMeta; worldPoint: THREE.Vector3 } | null => {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const maxRadiusPx = 32;
      let bestScore = Infinity;
      let bestMeta: GrabMeta | null = null;
      let bestWorld: THREE.Vector3 | null = null;

      for (const entry of _pickTargets) {
        const bone = figure.bones[entry.bone];
        if (!bone) continue;
        bone.getWorldPosition(_boneWorldPos);
        _boneProj.copy(_boneWorldPos).project(camera);
        if (_boneProj.z < -1 || _boneProj.z > 1) continue;
        const sx = (_boneProj.x * 0.5 + 0.5) * rect.width;
        const sy = (-_boneProj.y * 0.5 + 0.5) * rect.height;
        const dist = Math.hypot(sx - px, sy - py);
        if (dist <= maxRadiusPx) {
          const score = dist * entry.priority;
          if (score < bestScore) {
            bestScore = score;
            bestMeta = entry.meta;
            bestWorld = _boneWorldPos.clone();
          }
        }
      }

      if (bestMeta && bestWorld) {
        return { meta: bestMeta, worldPoint: bestWorld };
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if(!activeRef.current)return;
      if(!cHeld&&!spaceHeld&&e.button===0&&stateRef.current.bodyPart==='full'){
        updatePointerNdc(e);
        if(portraitHead.beginFace(_pointerNdc.x,_pointerNdc.y,camera,e.pressure||.5)){
          e.preventDefault();e.stopImmediatePropagation();controls.enabled=false;canvas.setPointerCapture?.(e.pointerId);return;
        }
      }
      if (!cHeld || spaceHeld || e.button !== 0) return;

      // Always consume left-drag while C is held so the camera never rotates
      e.stopPropagation();
      e.preventDefault();

      const st = stateRef.current;
      const effectiveGrabMode = resolveEffectiveGrabMode(st.showClothes, st.grabMode);
      const wantClothes = effectiveGrabMode === 'clothes';

      // Filter picking candidates strictly by active mode so clothes never block posing body parts
      const pickCandidates = figure.interactiveMeshes.filter((obj) => {
        if (!obj.visible&&!obj.userData.nativeSkinVisible) return false;
        const rawMeta = obj.userData.grab as GrabMeta | undefined;
        if (!rawMeta) return false;
        const isCloth = isClothGrabKind(rawMeta.kind);
        return wantClothes ? isCloth : !isCloth;
      });

      // Update posed bounding spheres so animated hands, fingers, toes & arms always raycast accurately
      figure.root.updateMatrixWorld(true);
      for (const obj of pickCandidates) {
        if (obj instanceof THREE.SkinnedMesh) {
          obj.computeBoundingSphere();
        }
      }

      updatePointerNdc(e);
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(pickCandidates, false);

      let meta: GrabMeta | null = null;
      let mesh: THREE.SkinnedMesh | null = null;
      let hitPoint: THREE.Vector3 | null = null;

      if (hits.length > 0) {
        const hit = hits[0];
        const hitObj = hit.object as THREE.Mesh;
        const rawMeta = hitObj.userData.grab as GrabMeta | undefined;
        if (rawMeta) {
          meta = refineGrabMeta(rawMeta, hitObj.name, hit.point, figure.root.position.y);
          if(!wantClothes&&hit.face&&hitObj instanceof THREE.SkinnedMesh&&(hitObj.name==='BodyTorsoNeck'||hitObj.name.startsWith('Anatomic_'))){
            const ids=hitObj.geometry.getAttribute('skinIndex'),weights=hitObj.geometry.getAttribute('skinWeight'),scores=new Map<number,number>();
            for(const i of [hit.face.a,hit.face.b,hit.face.c])for(let k=0;k<4;k++){
              const id=ids.getComponent(i,k),w=weights.getComponent(i,k);scores.set(id,(scores.get(id)??0)+w);
            }
            const best=[...scores.entries()].sort((a,b)=>b[1]-a[1])[0];
            const name=figure.skeleton.bones[best?.[0]??0]?.name??'',side=name.startsWith('left')?'left':name.startsWith('right')?'right':undefined;
            const digit=name.match(/^(left|right)_(thumb|index|middle|ring|pinky)_/);
            if(digit)meta={kind:'finger',side:digit[1] as 'left'|'right',finger:digit[2] as FingerName};
            else if(side){if(name.endsWith('Wrist'))meta={kind:'hand',side};else if(name.endsWith('Elbow'))meta={kind:'forearm',side};else if(name.endsWith('Shoulder')||name.endsWith('Clavicle'))meta={kind:'upperArm',side};else if(name.endsWith('Hip'))meta={kind:'thigh',side};else if(name.endsWith('Knee'))meta={kind:'calf',side};else if(name.endsWith('Ankle')||name.endsWith('Toes'))meta={kind:'foot',side};}
          }
          // Unified single-piece hand mesh: map hits near any finger bone segment to that finger
          if (meta.kind === 'hand') {
            const side = meta.side;
            const fingers: readonly FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];
            const pA = new THREE.Vector3();
            const pB = new THREE.Vector3();
            const ab = new THREE.Vector3();
            const ap = new THREE.Vector3();
            const closest = new THREE.Vector3();
            let bestFinger: FingerName | null = null;
            let bestDist = 0.016;
            for (const fName of fingers) {
              const b1 = figure.bones[`${side}_${fName}_1`];
              const b2 = figure.bones[`${side}_${fName}_2`];
              const b3 = figure.bones[`${side}_${fName}_3`];
              if (!b1 || !b2 || !b3) continue;
              const segPairs: Array<[THREE.Object3D, THREE.Object3D | null]> = [
                [b1, b2],
                [b2, b3],
                [b3, null],
              ];
              for (let si = 0; si < segPairs.length; si++) {
                const [ba, bb] = segPairs[si];
                ba.getWorldPosition(pA);
                if (bb) {
                  bb.getWorldPosition(pB);
                } else {
                  pB.set(0, -0.022, 0).applyMatrix4(ba.matrixWorld);
                }
                ab.subVectors(pB, pA);
                const lenSq = ab.lengthSq();
                ap.subVectors(hit.point, pA);
                const t = lenSq > 1e-10 ? Math.max(0, Math.min(1, ap.dot(ab) / lenSq)) : 0;
                // Only classify as finger grab once past the MCP knuckle into the digit
                if (si === 0 && t < 0.08) continue;
                closest.copy(pA).addScaledVector(ab, t);
                const d = closest.distanceTo(hit.point);
                if (d < bestDist) {
                  bestDist = d;
                  bestFinger = fName;
                }
              }
            }
            if (bestFinger) {
              meta = { kind: 'finger', side, finger: bestFinger };
            }
          }
          mesh = hitObj instanceof THREE.SkinnedMesh ? hitObj : null;
          hitPoint = hit.point.clone();
        }
      }

      // If cursor landed just beside a thin finger, toe, wrist, or limb, snap to nearest joint (body mode only)
      if (!wantClothes && (!meta || !hitPoint)) {
        const near = findNearestJointMeta(e);
        if (near) {
          meta = near.meta;
          mesh = null;
          hitPoint = near.worldPoint;
        }
      }

      if (!meta || !hitPoint) return;

      camera.getWorldDirection(_planeNormal).negate();
      _dragPlane.setFromNormalAndCoplanarPoint(_planeNormal, hitPoint);
      _hitPrev.copy(hitPoint);

      activeGrab = { meta, mesh, pointerId: e.pointerId };
      syncControlsMode();
      canvas.setPointerCapture?.(e.pointerId);
      syncCursorAndDataset();
    };

    const onPointerMove = (e: PointerEvent) => {
      if(!activeRef.current)return;
      updatePointerNdc(e);
      portraitHead.setPointer(_pointerNdc.x,_pointerNdc.y,camera);
      if (!activeGrab || e.pointerId !== activeGrab.pointerId) return;
      _raycaster.setFromCamera(_pointerNdc, camera);
      if (!_raycaster.ray.intersectPlane(_dragPlane, _hitCurr)) return;

      _worldDelta.subVectors(_hitCurr, _hitPrev);
      _hitPrev.copy(_hitCurr);

      if (activeGrab.mesh && isClothGrabKind(activeGrab.meta.kind)) {
        _invMat.copy(activeGrab.mesh.matrixWorld).invert();
        _localPoint.copy(_hitCurr).applyMatrix4(_invMat);
        _normalMat.setFromMatrix4(_invMat);
        _localDelta.copy(_worldDelta).applyMatrix3(_normalMat);
        const pullRadius =
          activeGrab.meta.kind === 'dupatta' || activeGrab.meta.kind === 'palazzo' ? 0.165 : 0.125;
        figure.pullCloth(activeGrab.mesh, _localPoint, _localDelta, pullRadius);
      } else {
        applyBodyDragDelta(
          dragOffsetPose,
          activeGrab.meta,
          _worldDelta.x,
          _worldDelta.y,
          _worldDelta.z
        );
      }
      e.stopPropagation();
    };

    const onPointerUp = (e: PointerEvent) => {
      if(!activeRef.current)return;
      updatePointerNdc(e);if(portraitHead.endFace(_pointerNdc.x,_pointerNdc.y,e.type==='pointercancel')){
        canvas.releasePointerCapture?.(e.pointerId);syncControlsMode();return;
      }
      if (!activeGrab || e.pointerId !== activeGrab.pointerId) return;
      canvas.releasePointerCapture?.(e.pointerId);
      releaseGrab();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    canvas.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);
    syncControlsMode();
    syncCursorAndDataset();

    let animTime = 0;
    let lastNow = performance.now();
    let frameId = 0;
    let disposed = false;
    let lastRender=-Infinity,lastPhysics=-Infinity,lastShadow=-Infinity,lastPose=-Infinity;
    let frameCount=0,statsStart=performance.now(),timing=[0,0,0,0],slowWindows=0,fastWindows=0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 0);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.clientWaitSync(sync,0,0);
        if (status === gl.TIMEOUT_EXPIRED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 0);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    let lastGustSeq = stateRef.current.gustSeq;

    const syncViewState = () => {
      if (disposed) return;
      const st = stateRef.current;
      figure.setOutfit(st.outfit);
      figure.setGravityScale(st.gravityScale);
      if (st.gustSeq !== lastGustSeq) {
        lastGustSeq = st.gustSeq;
        figure.triggerClothGust(0.75, -0.14, 0.62);
      }
      figure.setBodyPartView(st.bodyPart, st.showClothes);
      portraitHead.group.visible = st.bodyPart === "full";
      if (st.bodyPartSeq !== lastBodyPartSeq) {
        lastBodyPartSeq = st.bodyPartSeq;
        activeCameraGlide = { active: true, settleFrames: 0 };
        if (st.bodyPart === 'hands' && (st.preset === 'stand' || st.preset === 'hands')) {
          currentPose = clonePose(sampleHandInspectionPose(animTime, st.handGesture));
          figure.applyPose(currentPose, true);
        }
        computeCameraTargetForPart(st.bodyPart);
      }
      applyLightingPreset(st.lighting, false);
      const effectiveGrabMode = resolveEffectiveGrabMode(st.showClothes, st.grabMode);
      if (
        activeGrab &&
        isClothGrabKind(activeGrab.meta.kind) !== (effectiveGrabMode === 'clothes')
      ) {
        releaseGrab();
      }
      document.body.dataset.preset = st.preset;
      document.body.dataset.bodyPart = st.bodyPart;
      document.body.dataset.handGesture = st.handGesture ?? 'auto';
      document.body.dataset.lighting = st.lighting;
      document.body.dataset.speed = st.speed.toFixed(2);
      document.body.dataset.clothes = st.showClothes ? 'visible' : 'hidden';
      document.body.dataset.outfit = st.outfit;
      document.body.dataset.grabMode = effectiveGrabMode;
      lastRender=-Infinity;
    };
    stateRef.current.syncViewState = syncViewState;

    const tick = () => {
      if (disposed) return;
      if((document.hidden&&!still)||!activeRef.current){frameId=window.setTimeout(tick,180);lastNow=performance.now();return;}

      const now = performance.now();
      const moving=stateRef.current.preset!=="stand"||!!activeGrab||activeCameraGlide.active;
      const interval=moving?1000/40:1000/24;
      if(!isSoftwareGl&&now-lastRender<interval-1){frameId=requestAnimationFrame(tick);return;}
      lastRender=now;
      const dt = Math.min(0.075, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      const st = stateRef.current;

      // Reset C+drag offsets cleanly when the user selects an emote button
      if (st.presetSeq !== lastPresetSeq) {
        lastPresetSeq = st.presetSeq;
        dragOffsetPose = createZeroPose();
        figure.resetCloth();
      }

      if (st.bodyPartSeq !== lastBodyPartSeq) {
        lastBodyPartSeq = st.bodyPartSeq;
        activeCameraGlide = { active: true, settleFrames: 0 };
      }

      figure.setOutfit(st.outfit);
      figure.setGravityScale(st.gravityScale);
      if (st.gustSeq !== lastGustSeq) {
        lastGustSeq = st.gustSeq;
        figure.triggerClothGust(0.75, -0.14, 0.62);
      }

      // Sync body-part visibility + clothes toggle and release mismatched grabs immediately
      figure.setBodyPartView(st.bodyPart, st.showClothes);
      portraitHead.group.visible = st.bodyPart === "full";
      const effectiveGrabMode = resolveEffectiveGrabMode(st.showClothes, st.grabMode);
      if (
        activeGrab &&
        isClothGrabKind(activeGrab.meta.kind) !== (effectiveGrabMode === 'clothes')
      ) {
        releaseGrab();
      }

      document.body.dataset.preset = st.preset;
      document.body.dataset.bodyPart = st.bodyPart;
      document.body.dataset.handGesture = st.handGesture ?? 'auto';
      document.body.dataset.lighting = st.lighting;
      document.body.dataset.speed = st.speed.toFixed(2);
      document.body.dataset.clothes = st.showClothes ? 'visible' : 'hidden';
      document.body.dataset.outfit = st.outfit;
      document.body.dataset.grabMode = effectiveGrabMode;

      applyLightingPreset(st.lighting, isSoftwareGl);

      animTime += dt * st.speed;
      const tPhys=performance.now();
      if(now-lastPose>=(moving?45:110)){
        lastPose=now;
      let basePose: CharacterPose;
      if (st.bodyPart === 'hands' && (st.preset === 'stand' || st.preset === 'hands')) {
        // Side-by-side macro inspection framing: left palmar-3/4, right dorsal-3/4
        basePose = sampleHandInspectionPose(animTime, st.handGesture);
      } else {
        basePose = samplePresetPose(st.preset, animTime);
        if (st.handGesture) {
          basePose = applyHandGestureOverride(basePose, st.handGesture, animTime);
        }
      }

      const requested=addPoseOffset(basePose,dragOffsetPose);const targetPose=resolvePoseCollisions(requested);
      currentPose = dampPose(currentPose, targetPose, activeGrab ? 18.0 : 11.0, dt);


      if(now-lastPhysics>=(activeGrab?45:moving?55:150)){
        const physicsDt=Math.min(.07,Math.max(.001,(now-lastPhysics)/1000));
        lastPhysics=now;figure.updatePhysics(physicsDt,animTime,currentPose,st.speed);
      }
      figure.applyPose(currentPose, true,moving);
      }
      timing[0]+=performance.now()-tPhys;const tHead=performance.now();
      portraitHead.update(animTime, dt, st.bodyPart === "full", camera.position.distanceTo(controls.target)<2.1,st.lighting);
      figure.setWalkOffset(0);timing[1]+=performance.now()-tHead;

      if (activeCameraGlide.active) {
        computeCameraTargetForPart(st.bodyPart);
        const glideAlpha = isSoftwareGl ? 1.0 : 1 - Math.exp(-8.5 * dt);
        camera.position.lerp(_camGoalPos, glideAlpha);
        controls.target.lerp(_camGoalTarget, glideAlpha);
        activeCameraGlide.settleFrames += 1;
        const posDist = camera.position.distanceTo(_camGoalPos);
        const tgtDist = controls.target.distanceTo(_camGoalTarget);
        if ((posDist < 0.004 && tgtDist < 0.004 && activeCameraGlide.settleFrames > 3) || activeCameraGlide.settleFrames > 45) {
          activeCameraGlide.active = false;
        }
      }

      controls.update();
      if(now-lastShadow>(moving?130:500)){renderer.shadowMap.needsUpdate=true;lastShadow=now;}
      const tDraw=performance.now();renderer.render(scene, camera);timing[2]+=performance.now()-tDraw;
      const tNative=performance.now();portraitHead.draw(renderer,camera,animTime);timing[3]+=performance.now()-tNative;
      frameCount++;const statsNow=performance.now();if(statsNow-statsStart>=1500){
        const fps=frameCount*1000/(statsNow-statsStart);canvas.dataset.bodyFps=fps.toFixed(1);
        canvas.dataset.frameCpu=timing.map(t=>(t/frameCount).toFixed(1)).join(',');
        statsStart=statsNow;frameCount=0;timing=[0,0,0,0];
        // Adapt only the raster workload; the actual anatomical mesh, maps,
        // and fit-scale details remain unchanged. Recover when GPU headroom returns.
        slowWindows=fps<17?slowWindows+1:0;fastWindows=fps>29?fastWindows+1:0;
        if(!still&&slowWindows>=2&&targetPixels>340000){targetPixels=Math.max(340000,targetPixels*.76);renderer.setPixelRatio(pixelRatio());renderer.setSize(container.clientWidth,container.clientHeight);slowWindows=0;}
        else if(!still&&fastWindows>=4&&targetPixels<(isSoftwareGl?650000:1450000)){targetPixels=Math.min(isSoftwareGl?650000:1450000,targetPixels*1.12);renderer.setPixelRatio(pixelRatio());renderer.setSize(container.clientWidth,container.clientHeight);fastWindows=0;}
      }
      canvas.dataset.bodyReady='true';

      if(still){
        // Inspect the exact finished framebuffer rather than a potentially
        // discarded GPU compositor layer in hidden browser diagnostics.
        renderer.getContext().finish();
        const preview=document.createElement('img');preview.src=canvas.toDataURL('image/png');preview.alt='Rendered character diagnostic';
        preview.dataset.testid='body-diagnostic-image';preview.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
        container.appendChild(preview);canvas.style.visibility='hidden';
        if(new URLSearchParams(location.search).get('capturePreview')==='body'){
          const link=document.createElement('a');link.href=preview.src;link.download='realistic-human-'+diagnostic+'.png';link.click();
        }
        return;
      }
      if (!still) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if(still)tick();
    else {
      // Paint the loading state before starting the actual portrait shader.
      canvas.dataset.bodyReady='false';
      void renderer.compileAsync(scene,camera).catch(()=>undefined).then(()=>portraitHead.prepare(renderer)).catch(()=>undefined).then(()=>{
         if(!disposed){lastNow=performance.now();frameId=requestAnimationFrame(tick);}
      });
    }

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if(!still)renderer.setPixelRatio(pixelRatio());renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      stateRef.current.syncViewState = undefined;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      canvas.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerUp, true);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      portraitHead.dispose();
      figure.dispose();
      materials.dispose();
      textures.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      envTarget.dispose();
      if (softboxLeft) softboxLeft.dispose();
      if (softboxRight) softboxRight.dispose();
      renderer.dispose();
      container.querySelectorAll("[data-testid=body-diagnostic-image]").forEach(e=>e.remove());
      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
    };
  }, [stateRef]);

  return <div ref={mountRef} className="absolute inset-0 h-full w-full" />;
}
