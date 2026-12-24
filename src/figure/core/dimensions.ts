/**
 * Calibrated anatomical dimensions (in meters) matching the reference image.
 * Headless figure from bare feet (y = 0.000) to mid-neck truncation (y = 1.468).
 */
export const ANATOMY = {
  floorY: 0.0,
  ankleY: 0.072,
  calfY: 0.315,
  kneeY: 0.455,
  shortsHemY: 0.748,
  crotchY: 0.798,
  hipsY: 0.865,
  hipJointY: 0.875,
  tankHemY: 0.928,
  shortsWaistY: 0.972,
  waistY: 1.055,
  underbustY: 1.135,
  bustY: 1.215,
  armpitY: 1.265,
  shoulderY: 1.345,
  clavicleY: 1.388,
  neckBaseY: 1.418,
  neckCutY: 1.468,

  hipJointX: 0.088,
  claviclePivotX: 0.042,
  claviclePivotY: 1.362,
  shoulderJointX: 0.168,
  shoulderJointZ: -0.010,

  upperArmLen: 0.278,
  forearmLen: 0.242,
  palmLen: 0.084,

  heelZ: -0.056,
  ballZ: 0.120,
  footLength: 0.228,
} as const;

export const FINGER_SPECS = {
  thumb: {
    baseX: 0.0215,
    baseY: -0.0255,
    baseZ: -0.0072,
    lengths: [0.0335, 0.0285, 0.0235] as const,
    radii: [0.0108, 0.0095, 0.0086] as const,
  },
  index: {
    baseX: 0.0246,
    baseY: -0.0798,
    baseZ: 0.0014,
    lengths: [0.0400, 0.0238, 0.0198] as const,
    radii: [0.0086, 0.0076, 0.0069] as const,
  },
  middle: {
    baseX: 0.0078,
    baseY: -0.0835,
    baseZ: 0.0028,
    lengths: [0.0445, 0.0275, 0.0210] as const,
    radii: [0.0089, 0.0079, 0.0071] as const,
  },
  ring: {
    baseX: -0.0098,
    baseY: -0.0798,
    baseZ: 0.0012,
    lengths: [0.0410, 0.0255, 0.0200] as const,
    radii: [0.0084, 0.0074, 0.0066] as const,
  },
  pinky: {
    baseX: -0.0258,
    baseY: -0.0718,
    baseZ: -0.0020,
    lengths: [0.0315, 0.0195, 0.0175] as const,
    radii: [0.0073, 0.0064, 0.0058] as const,
  },
} as const;

export const TOE_SPECS = [
  { name: 'hallux', offsetX: -0.026, baseZ: 0.140, len: 0.043, rx: 0.0138, ry: 0.0108 },
  { name: 'second', offsetX: -0.003, baseZ: 0.145, len: 0.040, rx: 0.0094, ry: 0.0088 },
  { name: 'third', offsetX: 0.015, baseZ: 0.140, len: 0.035, rx: 0.0086, ry: 0.0082 },
  { name: 'fourth', offsetX: 0.030, baseZ: 0.132, len: 0.030, rx: 0.0078, ry: 0.0074 },
  { name: 'fifth', offsetX: 0.042, baseZ: 0.121, len: 0.024, rx: 0.0070, ry: 0.0066 },
] as const;

export const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
