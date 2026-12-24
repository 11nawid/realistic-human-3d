export interface PulseEvent {
  x: number;
  y: number;
  time: number;
  strength: number;
}

export interface PointerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
  down: boolean;
  cancelInteraction?: boolean;
  skinPressure?: number;
  eyeLight?: number;
  gazeTarget?: { x: number; y: number };
  skinPinch?: boolean;
  skinPartner?: { x: number; y: number };
  pulses: PulseEvent[];
}

export interface EyePose {
  cx: number;
  cy: number;
  half: number;
  gazeX: number;
  gazeY: number;
  pupil: number;
  brow: number;
  upper: (t: number) => number;
  lower: (t: number) => number;
  lashes: { nx: number; lenScale: number; curl: number; baseSpread: number; clumpBias?: number; seed2: number }[];
  sway: Float32Array;
  lowerLashes?: { nx: number; lenScale: number; curl: number; spread: number; clumpBias: number; seed2: number }[];
  lowerSway?: Float32Array;
  browSway?: Float32Array;
  closure?: number;
  tearFilm?: number;
  contact?: { x: number; y: number; depth: number; sx: number; sy: number };
  iris: HTMLCanvasElement;
  reflection: HTMLCanvasElement | null;
}

export type HairMotion = { u: number; bend: number };

export interface FacialPose {
  hairMotion?: readonly HairMotion[];
  eyes: EyePose[];
  aperture: (x: number, y: number) => number;
  probe?: {
    u: number;
    v: number;
    dx: number;
    dy: number;
    travel: number;
    rig: { side: number; x: number; y: number; slopeX: number; slopeY: number };
    load: number;
    touch?: { nx: number; ny: number; depth: number; rear: boolean };
  };
  mouth: {
    lift: Float32Array;
    drop: Float32Array;
    top: Float32Array;
    bottom: Float32Array;
    open: number;
    reach: number;
    turn: number;
    curl: number;
    jaw: number;
    arches: { vertices: { x: number; y: number; z: number; light: number }[]; stride: number; lower: boolean }[];
  };
  cheek: {
    x: number;
    y: number;
    depth: number;
    width: number;
    height: number;
    pinch: number;
    sx: number;
    sy: number;
    angle: number;
    span: number;
  };
  lids: number[];
  wings: number[];
  nasalDrive?: number[];
  cheekLift?: number[];
}

export interface ArtworkRenderer {
  init(width: number, height: number, dpr: number): Promise<void> | void;
  resize(width: number, height: number, dpr: number): void;
  render(
    ctx: CanvasRenderingContext2D,
    time: number,
    dt: number,
    pointer: PointerState,
    width: number,
    height: number,
    reducedMotion: boolean,
    headCapture?: boolean,
  ): void;
  dispose(): void;
  headMotion?(): [number, number, number];
  facialPose?(): FacialPose | undefined;
  beginSkinContact?(x: number, y: number): boolean;
  endSkinContact?(): void;
  interactionHint?(): string;
  interactionDepth?(): number | null;
  setFaceParts?(eyes: boolean, both: boolean, nose: boolean, mouth: boolean): void;
  setCameraReflection?(enabled: boolean, onUnavailable?: () => void): void;
}
