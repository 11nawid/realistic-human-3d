import type { BodyPartView, FingerName, GrabKind, HandSide } from '../../core/types';
import { clamp, gauss, lerp, smoothstep } from '../../core/math';

export interface FingerAnatomicalSpec {
  readonly baseX: number; // radial (+thumb) to ulnar (-pinky) in wrist space -> mapped to +Z
  readonly baseY: number; // distal offset along -Y from wrist crease
  readonly baseZ: number; // dorsal (+1) to palmar (-1) offset -> mapped to sign * X
  readonly lengths: readonly [number, number, number]; // [proximal, middle, distal]
  readonly widths: readonly [number, number, number, number]; // half-width (Z) at [MCP, PIP, DIP, tip]
  readonly depths: readonly [number, number, number, number]; // half-depth (X) at [MCP, PIP, DIP, tip]
  readonly restCurl: readonly [number, number, number];
  readonly spreadFactor: number; // sign-correct X rotation per unit spread (negative = toward +Z)
  readonly convergenceFactor: number; // slight Z-shift / roll inward as fingers curl into a fist
  readonly webHeight: number; // fractional distal distance from MCP where skin web terminates
  readonly nailLengthRatio: number;
  readonly nailWidthRatio: number;
  readonly nailStartRatio: number;
}

export const HAND_METRICS = {
  wristHalfWidth: 0.024, // radial-ulnar (Z) matching ARM_PROFILE last stop rx=0.024 after pronation
  wristHalfDepth: 0.017, // dorsal-palmar (X) matching ARM_PROFILE last stop rz=0.017 after pronation
  wristOverlapTop: 0.014, // tucked rounded carpal collar inside forearm cuff to eliminate bend gaps
  palmLength: 0.083, // wrist crease to middle MCP knuckle center
  palmMaxWidth: 0.0348, // graceful female hand breadth (~7.0 cm across MCP arcade)
  thumbBasePos: { x: -0.0072, y: -0.0255, z: 0.0215 },
  thumbRestEulerXZY: { x: -0.48, y: -1.04, z: -0.28 },
} as const;

export const HAND_FINGER_ANATOMY: Record<FingerName, FingerAnatomicalSpec> = {
  thumb: {
    baseX: 0.0215,
    baseY: -0.0255,
    baseZ: -0.0072,
    lengths: [0.0335, 0.0285, 0.0235],
    widths: [0.0112, 0.0099, 0.0091, 0.0082],
    depths: [0.0098, 0.0084, 0.0076, 0.0064],
    restCurl: [0.08, 0.10, 0.06],
    spreadFactor: 0.28,
    convergenceFactor: 0.0,
    webHeight: 0.34,
    nailLengthRatio: 0.56,
    nailWidthRatio: 0.72,
    nailStartRatio: 0.34,
  },
  index: {
    baseX: 0.0246,
    baseY: -0.0798,
    baseZ: 0.0014,
    lengths: [0.0400, 0.0238, 0.0198],
    widths: [0.0087, 0.0077, 0.0071, 0.0063],
    depths: [0.0083, 0.0071, 0.0064, 0.0053],
    restCurl: [0.04, 0.05, 0.04],
    spreadFactor: -0.28,
    convergenceFactor: -0.075,
    webHeight: 0.30,
    nailLengthRatio: 0.57,
    nailWidthRatio: 0.72,
    nailStartRatio: 0.33,
  },
  middle: {
    baseX: 0.0078,
    baseY: -0.0835,
    baseZ: 0.0028,
    lengths: [0.0445, 0.0275, 0.0210],
    widths: [0.0090, 0.0080, 0.0073, 0.0065],
    depths: [0.0086, 0.0074, 0.0066, 0.0055],
    restCurl: [0.05, 0.06, 0.04],
    spreadFactor: -0.05,
    convergenceFactor: -0.012,
    webHeight: 0.29,
    nailLengthRatio: 0.57,
    nailWidthRatio: 0.72,
    nailStartRatio: 0.33,
  },
  ring: {
    baseX: -0.0098,
    baseY: -0.0798,
    baseZ: 0.0012,
    lengths: [0.0410, 0.0255, 0.0200],
    widths: [0.0085, 0.0075, 0.0068, 0.0061],
    depths: [0.0081, 0.0069, 0.0062, 0.0051],
    restCurl: [0.07, 0.08, 0.05],
    spreadFactor: 0.16,
    convergenceFactor: 0.055,
    webHeight: 0.30,
    nailLengthRatio: 0.57,
    nailWidthRatio: 0.71,
    nailStartRatio: 0.33,
  },
  pinky: {
    baseX: -0.0258,
    baseY: -0.0718,
    baseZ: -0.0020,
    lengths: [0.0315, 0.0195, 0.0175],
    widths: [0.0074, 0.0065, 0.0059, 0.0052],
    depths: [0.0070, 0.0060, 0.0054, 0.0044],
    restCurl: [0.09, 0.10, 0.06],
    spreadFactor: 0.34,
    convergenceFactor: 0.115,
    webHeight: 0.29,
    nailLengthRatio: 0.56,
    nailWidthRatio: 0.70,
    nailStartRatio: 0.34,
  },
};

/**
 * Subtle organic asymmetry between left and right human hands (sub-millimeter differences
 * in vein phase, crease curve, finger taper, and palm pad fullness so they never look cloned).
 */
export function getHandAsymmetry(side: HandSide) {
  if (side === 'right') {
    return {
      veinPhase: 0.0,
      creaseTilt: 0.0,
      padScale: 1.015,
      palmWidthScale: 1.008,
      nailCurveBias: 0.0,
    };
  }
  return {
    veinPhase: 1.15,
    creaseTilt: 0.018,
    padScale: 0.992,
    palmWidthScale: 0.995,
    nailCurveBias: 0.0002,
  };
}

/**
 * Seamless C-infinity continuous dual-zone dorsal/palmar UV mapper:
 * - u runs along distal length (wraps cleanly with RepeatWrapping)
 * - v = 0.50 - 0.30 * cosTheta maps dorsal center -> 0.20 (pores, veins, fine hairs),
 *   radial/ulnar sides -> 0.50 (smooth hairless blend), palmar center -> 0.80
 *   (matte thicker epidermis, dermatoglyphic ridges, fingerprint whorls, zero hair).
 */
export function mapHandSurfaceUV(_uCirc: number, vAlong: number, cosTheta: number): [number, number] {
  const u = clamp(vAlong, 0.0, 1.0);
  const v = clamp(0.50 - 0.30 * cosTheta, 0.04, 0.96);
  return [u, v];
}

/**
 * Non-mirrored anatomical planar projection for the palm atlas (1024×1024):
 *  - Lower half of atlas (v ∈ [0.02..0.48]) = dorsal back of hand (veins, subtle pores, fine hairs)
 *  - Upper half of atlas (v ∈ [0.52..0.98]) = palmar surface (real curved thenar/head/heart creases,
 *    wrist creases, microscopic friction ridges, hairless matte pads)
 *  - u maps directly ulnar (-1) → radial (+1) so creases never mirror or stretch!
 */
export function mapPalmUV(sinTheta: number, tAlong: number, cosTheta: number): [number, number] {
  // Smooth continuous wrap using sinTheta ∈ [-1, 1] → u ∈ [0.06, 0.94]
  const u = clamp(0.5 + 0.44 * sinTheta, 0.04, 0.96);
  const t = clamp(tAlong, 0.0, 1.0);
  // Blend seamlessly across cosTheta = 0 between dorsal (v ∈ [0.04..0.46]) and palmar (v ∈ [0.54..0.96])
  const sideBlend = smoothstep(-0.22, 0.22, -cosTheta); // 0 = dorsal, 1 = palmar
  const vDorsal = lerp(0.04, 0.46, t);
  const vPalmar = lerp(0.54, 0.96, t);
  return [u, lerp(vDorsal, vPalmar, sideBlend)];
}

/**
 * Anatomical finger UV mapper placing MCP/PIP/DIP flexion creases and fingertip whorl
 * at exact phalanx coordinates with zero mirroring distortion.
 */
export function mapFingerUV(vAlong: number, cosTheta: number): [number, number] {
  const u = clamp(vAlong, 0.02, 0.98);
  const v = clamp(0.50 - 0.42 * cosTheta, 0.04, 0.96);
  return [u, v];
}

/**
 * Pure body-part isolation filter determining whether each mesh should be visible
 * for a given BodyPartView and clothes toggle (works seamlessly with or without clothes).
 */
export function isMeshVisibleForBodyPart(
  meshName: string,
  grabKind: GrabKind | undefined,
  isAccessory: boolean,
  part: BodyPartView,
  showClothes: boolean,
  meshOutfitId?: import('../../core/types').OutfitId,
  activeOutfit: import('../../core/types').OutfitId = 'butter'
): boolean {
  const isOuterCloth =
    isAccessory ||
    grabKind === 'kameez' ||
    grabKind === 'palazzo' ||
    grabKind === 'dupatta';

  if (isOuterCloth && !showClothes) return false;
  if (isOuterCloth && meshOutfitId && meshOutfitId !== activeOutfit) return false;
  // Base-layer tank top & shorts remain worn continuously under outfits in the scene state,
  // and render whenever outer clothes are hidden — skipping occluded inner draw eliminates any strap/cuff poke-through.
  if (showClothes && (grabKind === 'tankTop' || grabKind === 'shorts')) return false;
  if (part === 'full') return true;

  const isHandOrFinger =
    grabKind === 'hand' ||
    grabKind === 'finger' ||
    meshName.startsWith('GoldRing_') ||
    meshName.includes('Palm') ||
    meshName.includes('Web_') ||
    meshName.includes('_nail') ||
    meshName.includes('WristCap');

  const isArm =
    grabKind === 'forearm' ||
    grabKind === 'upperArm' ||
    grabKind === 'shoulder' ||
    meshName === 'leftArm' ||
    meshName === 'rightArm' ||
    meshName.startsWith('KameezBellSleeve_');

  const isTorso =
    grabKind === 'neck' ||
    grabKind === 'chest' ||
    grabKind === 'belly' ||
    grabKind === 'pelvis' ||
    meshName === 'BodyTorsoNeck' ||
    meshName.startsWith('NeckCap') ||
    meshName.startsWith('GoldNecklace') ||
    (grabKind === 'kameez' && !meshName.startsWith('KameezBellSleeve_')) ||
    grabKind === 'dupatta' ||
    grabKind === 'tankTop' ||
    grabKind === 'shorts';

  const isLegOrFoot =
    grabKind === 'thigh' ||
    grabKind === 'knee' ||
    grabKind === 'calf' ||
    grabKind === 'foot' ||
    grabKind === 'toe' ||
    meshName === 'leftLeg' ||
    meshName === 'rightLeg' ||
    meshName.startsWith('Jutti_') ||
    grabKind === 'palazzo' ||
    grabKind === 'shorts';

  const isFoot =
    grabKind === 'foot' ||
    grabKind === 'toe' ||
    meshName.startsWith('Jutti_') ||
    meshName.includes('_foot') ||
    meshName.includes('_toes') ||
    meshName.includes('_toenail');

  switch (part) {
    case 'hands':
      return isHandOrFinger;
    case 'arms':
      return isArm || isHandOrFinger;
    case 'torso':
      return isTorso;
    case 'legs':
      return isLegOrFoot;
    case 'feet':
      return isFoot;
  }
}

export function computeFingerSpreadAngleX(fName: FingerName, spread: number): number {
  return spread * HAND_FINGER_ANATOMY[fName].spreadFactor;
}

export function computeFingerRestFanX(fName: FingerName): number {
  switch (fName) {
    case 'index':
      return -0.105;
    case 'middle':
      return -0.014;
    case 'ring':
      return 0.062;
    case 'pinky':
      return 0.148;
    case 'thumb':
      return HAND_METRICS.thumbRestEulerXZY.x;
  }
}

export interface AnatomicalSample {
  x: number;
  y: number;
  z: number;
  rBoost: number;
  gShift: number;
  bShift: number;
  ao: number;
  cosTheta: number;
}

export function evaluatePalmPoint(
  vRaw: number,
  theta: number,
  side: HandSide
): AnatomicalSample {
  const sign = side === 'left' ? 1 : -1;
  const asym = getHandAsymmetry(side);

  const topY = HAND_METRICS.wristOverlapTop;
  const botY = -0.0845;
  const y = lerp(topY, botY, vRaw);

  const t = Math.max(0, -y / HAND_METRICS.palmLength);
  const insideWrist = y > 0 ? y / topY : 0;

  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const dorsalMask = Math.max(0, cosT);
  const palmarMask = Math.max(0, -cosT);
  const radialMask = Math.max(0, sinT);
  const ulnarMask = Math.max(0, -sinT);

  const sRad = sinT;
  // Natural curved MCP knuckle arcade: middle furthest distal, index/ring slightly behind, pinky sloping proximally
  const knuckleEndT =
    0.965 +
    gauss(sRad, 0.22, 0.46) * 0.042 -
    smoothstep(-0.18, -0.96, sRad) * 0.145 -
    smoothstep(0.66, 1.0, sRad) * 0.042;

  // Sleek tapered female palm profile (avoids bulky rectangular paddle)
  const baseWidth =
    (HAND_METRICS.wristHalfWidth +
      smoothstep(0.08, 0.72, t) * (HAND_METRICS.palmMaxWidth - HAND_METRICS.wristHalfWidth) -
      smoothstep(0.82, 1.04, t) * 0.0028) *
    asym.palmWidthScale;

  const wristTuck = 1.0 - insideWrist * insideWrist * 0.16;
  const thumbShoulder = gauss(t, 0.28, 0.22) * radialMask * 0.0038;
  const ulnarCurve = gauss(t, 0.50, 0.30) * ulnarMask * 0.0016;
  const pinkySlope = smoothstep(0.62, 1.0, t) * smoothstep(-0.22, -1.0, sRad) * 0.0044;
  const widthZ = (baseWidth + thumbShoulder + ulnarCurve - pinkySlope) * wristTuck;

  // Slimmer, living-tissue dorsopalmar depth tapering gently from carpal arch to knuckles
  const baseDepth =
    (HAND_METRICS.wristHalfDepth -
      smoothstep(0.02, 0.90, t) * 0.0062 +
      gauss(t, 0.24, 0.24) * 0.0009) *
    wristTuck;

  // Gentle organic oval superellipse (eliminates harsh rectangular corners!)
  const superSign = (val: number, exp: number) => Math.sign(val) * Math.pow(Math.abs(val), exp);
  const sqExp = lerp(0.98, 0.89, smoothstep(0.18, 0.84, t) * (1 - smoothstep(0.90, 1.04, t)));

  let pz = superSign(sinT, sqExp) * widthZ + smoothstep(0.16, 0.84, t) * 0.0008;
  let pd = superSign(cosT, lerp(0.98, 0.92, smoothstep(0.18, 0.86, t))) * baseDepth;

  // Graceful transverse metacarpal arch (soft cupping curve across palm width)
  const arch = smoothstep(0.24, 0.94, t) * (1 - sRad * sRad * 1.12) * 0.0028;
  pd += arch;
  // Subtle natural longitudinal palmar curve toward distal tips
  pd += Math.sin(clamp(t, 0, 1) * Math.PI) * 0.0012;

  // Soft anatomical palmar eminences (teardrop thenar, gentle hypothenar, subtle pisiform)
  const thenar =
    gauss(t, 0.34, 0.22) * Math.pow(radialMask, 0.78) * Math.pow(palmarMask, 0.68) * 0.0064 * asym.padScale;
  const thumbWebMuscle =
    gauss(t, 0.42, 0.18) * Math.pow(radialMask, 1.35) * (0.42 + 0.58 * dorsalMask) * 0.0032;
  const hypo =
    gauss(t, 0.44, 0.27) * Math.pow(ulnarMask, 0.86) * Math.pow(palmarMask, 0.76) * 0.0040 * asym.padScale;
  const pisiform = gauss(t, 0.09, 0.08) * ulnarMask * palmarMask * 0.0016;
  const wristFlexTendon =
    (gauss(sRad, 0.16, 0.09) + gauss(sRad, -0.06, 0.085)) * gauss(t, 0.03, 0.13) * palmarMask * 0.00075;

  // Soft digital fat pads beneath MCP flexion line + smooth central palmar concavity
  const padCenters = [0.69, 0.22, -0.25, -0.69];
  let mcpPads = 0;
  for (let i = 0; i < 4; i++) {
    mcpPads += gauss(sRad, padCenters[i], 0.23) * (i === 3 ? 0.80 : 1.0);
  }
  const distalPads = gauss(t, 0.86, 0.115) * palmarMask * mcpPads * 0.0020 * asym.padScale;
  const palmHollow =
    gauss(t, 0.56, 0.22) * Math.pow(palmarMask, 1.15) * (1 - Math.abs(sRad) * 0.64) * 0.0034;

  // Subtle geometric palmar flexion troughs (fine crisp visual lines live in planar palm texture!)
  const lifeLineZ =
    0.26 + 0.34 * Math.sin(clamp((t - 0.14) / 0.62, 0, 1) * Math.PI * 0.72) + asym.creaseTilt;
  const lifeCrease =
    gauss(sRad, lifeLineZ, 0.048) *
    smoothstep(0.14, 0.26, t) *
    (1 - smoothstep(0.68, 0.84, t)) *
    palmarMask;
  const headLineT = 0.55 + (0.48 - sRad) * 0.12 + asym.creaseTilt * 0.4;
  const headCrease =
    gauss(t, headLineT, 0.026) *
    smoothstep(0.75, 0.45, sRad) *
    smoothstep(-0.85, -0.35, sRad) *
    palmarMask;
  const heartLineT = 0.72 + (0.2 - sRad) * 0.065 - asym.creaseTilt * 0.3;
  const heartCrease =
    gauss(t, heartLineT, 0.025) *
    smoothstep(-0.92, -0.60, sRad) *
    smoothstep(0.88, 0.50, sRad) *
    palmarMask;
  const wristCrease =
    (gauss(t, 0.015, 0.016) + gauss(t, 0.055, 0.014) * 0.55) * palmarMask;

  const totalPalmarCrease = clamp(
    lifeCrease * 0.80 + headCrease * 0.65 + heartCrease * 0.68 + wristCrease * 0.45,
    0,
    1.0
  );

  // Subtle dorsal anatomy: delicate metacarpal contours, soft knuckle domes, gentle tendons & styloids
  const ulnarHead = gauss(t, 0.01, 0.07) * Math.pow(ulnarMask, 1.3) * (0.4 + 0.6 * dorsalMask) * 0.0017;
  const radialStyloid = gauss(t, 0.012, 0.065) * Math.pow(radialMask, 1.35) * (0.4 + 0.6 * dorsalMask) * 0.0011;
  const kCenters = [
    { s: 0.69, t: 0.94, amp: 0.0016 },
    { s: 0.22, t: 0.975, amp: 0.0019 },
    { s: -0.25, t: 0.935, amp: 0.0016 },
    { s: -0.69, t: 0.855, amp: 0.0013 },
  ];
  let knuckleDome = 0;
  let tendonRidge = 0;
  let knuckleWarm = 0;
  for (const kc of kCenters) {
    const ks = gauss(sRad, kc.s, 0.175);
    const kt = gauss(t, kc.t, 0.12);
    knuckleDome += ks * kt * kc.amp;
    knuckleWarm += ks * gauss(t, kc.t, 0.13);
    const tendonCenter = lerp(kc.s * 0.42, kc.s, clamp(t / kc.t, 0, 1));
    tendonRidge +=
      gauss(sRad, tendonCenter, 0.056) *
      smoothstep(0.08, 0.28, t) *
      (1 - smoothstep(kc.t - 0.06, kc.t + 0.08, t)) *
      0.00068;
  }
  const interKnuckleValley =
    (gauss(sRad, 0.45, 0.085) + gauss(sRad, -0.01, 0.085) + gauss(sRad, -0.47, 0.085)) *
    gauss(t, 0.92, 0.14) *
    dorsalMask *
    0.00075;
  const snuffbox = gauss(t, 0.14, 0.085) * gauss(sRad, 0.78, 0.21) * dorsalMask * 0.00085;

  pd -= thenar + hypo + pisiform + wristFlexTendon + distalPads - palmHollow;
  pd += thumbWebMuscle * 0.42 * dorsalMask;
  pz += thumbWebMuscle * 0.76 * radialMask;
  pd -= totalPalmarCrease * 0.00048;
  pd += (knuckleDome + tendonRidge - interKnuckleValley - snuffbox) * dorsalMask;
  pd += (ulnarHead + radialStyloid) * 0.50 * dorsalMask;
  pz -= ulnarHead * 0.40 * ulnarMask;
  pz += radialStyloid * 0.30 * radialMask;

  // Smooth rounded ellipsoidal metacarpal bridge cap tucking cleanly inside finger bases (zero flat shelf!)
  const capStart = knuckleEndT - 0.22;
  const capEnd = knuckleEndT + 0.05;
  const cap = smoothstep(capStart, capEnd, t);
  const rimTuck = smoothstep(0.86, 1.0, vRaw);
  const distalDome = Math.sqrt(Math.max(0.08, 1.0 - cap * cap * 0.78)) * lerp(1.0, 0.62, rimTuck);
  const distalYAdjust = y - (knuckleEndT - 0.96) * HAND_METRICS.palmLength * smoothstep(0.66, 1.0, t) * 0.72;
  const finalZ = pz * lerp(1.0, 0.90, cap) * lerp(1.0, 0.88, rimTuck);
  const finalD = pd * distalDome;

  // Delicate subcutaneous dorsal color variation (no harsh painted blue stripes)
  const veinMask =
    (gauss(sRad, 0.10 + Math.sin(t * 7.2 + asym.veinPhase) * 0.10, 0.042) +
      gauss(sRad, -0.32 - Math.sin(t * 6.0 + asym.veinPhase) * 0.08, 0.036) +
      gauss(sRad, 0.45 + Math.cos(t * 5.4 - asym.veinPhase) * 0.07, 0.030) * 0.65) *
    smoothstep(0.14, 0.30, t) *
    (1 - smoothstep(0.70, 0.85, t)) *
    dorsalMask;

  // Slightly paler rose-beige palmar skin fading naturally around ulnar/radial margins
  const palmarShift = palmarMask * smoothstep(0.06, 0.32, t);
  const padWarm = (thenar * 42 + hypo * 48 + distalPads * 85) * palmarMask;
  const rBoost =
    clamp(knuckleWarm * 0.055, 0, 0.072) * dorsalMask +
    padWarm * 0.046 +
    palmarShift * 0.018 -
    tendonRidge * 9.0 * dorsalMask -
    veinMask * 0.030;
  const gShift =
    -clamp(knuckleWarm * 0.030, 0, 0.040) * dorsalMask -
    padWarm * 0.012 +
    palmarShift * 0.015 -
    veinMask * 0.010;
  const bShift =
    -clamp(knuckleWarm * 0.035, 0, 0.045) * dorsalMask -
    padWarm * 0.016 +
    palmarShift * 0.014 +
    veinMask * 0.020;

  const webValleyAO =
    (gauss(sRad, 0.45, 0.095) + gauss(sRad, -0.01, 0.095) + gauss(sRad, -0.47, 0.095)) *
    smoothstep(0.76, 1.0, t) *
    0.095;
  const creaseAO = totalPalmarCrease * 0.065;
  const hollowAO = palmHollow * 12.0 * palmarMask;
  const wristAO = insideWrist * 0.04;
  const ao = clamp(1.0 - webValleyAO - creaseAO - hollowAO - wristAO, 0.78, 1.0);

  return {
    x: sign * finalD,
    y: distalYAdjust,
    z: finalZ,
    rBoost,
    gShift,
    bShift,
    ao,
    cosTheta: cosT,
  };
}

export interface FingerSample {
  lx: number;
  ly: number;
  lz: number;
  rBoost: number;
  gShift: number;
  bShift: number;
  ao: number;
  cosTheta: number;
}

export function evaluateFingerPoint(
  fName: FingerName,
  d: number,
  theta: number,
  side: HandSide,
  rootBack: number
): FingerSample {
  const sign = side === 'left' ? 1 : -1;
  const asym = getHandAsymmetry(side);
  const spec = HAND_FINGER_ANATOMY[fName];
  const isThumb = fName === 'thumb';

  const p1Y = spec.lengths[0];
  const p2Y = spec.lengths[0] + spec.lengths[1];
  const totalLen = p2Y + spec.lengths[2];

  // Sleek organic anatomical finger profile (NO pointed cones, NO bamboo-pinched joints!)
  let halfW: number;
  let halfD: number;
  if (d < 0) {
    // Perfectly C0/C1-continuous spherical knuckle ball tucked inside palm — eliminates mannequin-peg collar at EVERY bend angle!
    const uNeg = clamp(Math.abs(d) / rootBack, 0, 1);
    const sphere = Math.sqrt(Math.max(0.04, 1.0 - Math.pow(uNeg, 1.85) * 0.92));
    halfW = spec.widths[0] * sphere;
    halfD = spec.depths[0] * sphere;
  } else if (d < p1Y) {
    const u = d / p1Y;
    const waist = Math.sin(u * Math.PI) * 0.024;
    halfW = lerp(spec.widths[0], spec.widths[1], u) * (1 - waist);
    halfD = lerp(spec.depths[0], spec.depths[1], u) * (1 - waist * 0.5);
  } else if (d < p2Y) {
    const u = (d - p1Y) / spec.lengths[1];
    const waist = Math.sin(u * Math.PI) * 0.022;
    halfW = lerp(spec.widths[1], spec.widths[2], u) * (1 - waist);
    halfD = lerp(spec.depths[1], spec.depths[2], u) * (1 - waist * 0.45);
  } else {
    // Broad rounded human fingertip dome: stays nearly full width to u=0.60, then curves gently to a plush oval tip
    const u = clamp((d - p2Y) / spec.lengths[2], 0, 1);
    const tipT = clamp((u - 0.54) / 0.46, 0, 1);
    const tipCap = Math.sqrt(Math.max(0.015, 1.0 - Math.pow(tipT, 2.05) * 0.985));
    const pulpSwell = gauss(u, 0.50, 0.30) * 0.068 * asym.padScale;
    halfW = lerp(spec.widths[2], spec.widths[3], smoothstep(0.0, 0.65, u)) * (1 + pulpSwell * 0.42) * tipCap;
    halfD = lerp(spec.depths[2], spec.depths[3], smoothstep(0.0, 0.68, u)) * (1 + pulpSwell * 0.55) * tipCap;
  }

  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const dorsalMask = Math.max(0, cosT);
  const palmarMask = Math.max(0, -cosT);
  const sideMask = Math.abs(sinT);

  // Very subtle anatomical joint condyles & dorsal knuckle crowns (not swollen bulbs!)
  const pipFlare = gauss(d, p1Y, 0.0062);
  const dipFlare = gauss(d, p2Y, 0.0052);
  const mcpFlare = gauss(d, 0.0, 0.0075);
  const lateralFlare =
    (pipFlare * 0.00038 + dipFlare * 0.00028 + mcpFlare * 0.00035) * (isThumb ? 1.1 : 1.0);
  halfW += lateralFlare;

  const dorsalKnuckle = (pipFlare * 0.00080 + dipFlare * 0.00050 + mcpFlare * 0.00088) * dorsalMask;
  const dorsalWrinkle =
    (Math.cos(((d - p1Y) / 0.0018) * Math.PI * 2) * pipFlare * 0.00011 +
      Math.cos(((d - p2Y) / 0.0015) * Math.PI * 2) * dipFlare * 0.00008) *
    Math.pow(dorsalMask, 1.3);

  // Soft palmar digital fat pads
  const proxPad = gauss(d, p1Y * 0.48, p1Y * 0.30) * Math.pow(palmarMask, 0.85) * 0.00095 * asym.padScale;
  const midPad =
    gauss(d, p1Y + spec.lengths[1] * 0.50, spec.lengths[1] * 0.32) *
    Math.pow(palmarMask, 0.85) *
    0.00082 *
    asym.padScale;
  const tipPadU = (d - p2Y) / spec.lengths[2];
  const tipPad =
    gauss(tipPadU, 0.56, 0.30) *
    Math.pow(palmarMask, 0.68) *
    (1 - smoothstep(0.92, 1.0, tipPadU)) *
    (isThumb ? 0.00155 : 0.00118) *
    asym.padScale;

  // Gentle palmar flexion creases at joint pivots
  const baseCrease = gauss(d, 0.002, 0.0016) * palmarMask;
  const pipCrease =
    (gauss(d, p1Y - 0.0013, 0.0011) + gauss(d, p1Y + 0.0016, 0.0011) * 0.82) * palmarMask;
  const dipCrease = gauss(d, p2Y, 0.0012) * palmarMask;
  const creaseIndent = baseCrease * 0.00032 + pipCrease * 0.00044 + dipCrease * 0.00036;

  // Clean recessed dorsal nail bed framed by soft cuticle & lateral skin folds
  const nailStart = p2Y + spec.lengths[2] * spec.nailStartRatio;
  const nailEnd = nailStart + spec.lengths[2] * spec.nailLengthRatio;
  const nailV = clamp((d - nailStart) / Math.max(0.0001, nailEnd - nailStart), 0, 1);
  const inNailLen =
    smoothstep(nailStart - 0.0010, nailStart + 0.0010, d) *
    (1 - smoothstep(nailEnd - 0.0014, nailEnd + 0.0005, d));
  const nailEdgeProfile = Math.sin(nailV * Math.PI);
  const nailHalfAng = 0.86 * (0.76 + 0.24 * Math.pow(nailEdgeProfile, 0.38));
  const angFromDorsal = Math.abs(Math.atan2(sinT, cosT));
  const inNailBed = inNailLen * (1 - smoothstep(nailHalfAng - 0.12, nailHalfAng + 0.05, angFromDorsal));
  const nailBedRecess = inNailBed * 0.00052;
  const nailBorder =
    (gauss(angFromDorsal, nailHalfAng + 0.06, 0.085) * inNailLen +
      gauss(d, nailStart - 0.0006, 0.0010) *
        (1 - smoothstep(nailHalfAng - 0.05, nailHalfAng + 0.14, angFromDorsal))) *
    0.00028;

  // Slightly flatter dorsal surface, plush fuller palmar cross-section
  const zShape = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.98);
  const xShape = Math.sign(cosT) * Math.pow(Math.abs(cosT), dorsalMask > 0 ? 0.94 : 0.99);

  const lz = zShape * halfW;
  const rawD =
    xShape * halfD +
    dorsalKnuckle +
    dorsalWrinkle -
    nailBedRecess +
    nailBorder -
    (proxPad + midPad + tipPad) +
    creaseIndent;

  // Gentle natural palmar slope toward fingertip apex so nail never points upward
  const distalDrop = smoothstep(p2Y + spec.lengths[2] * 0.45, totalLen, d) * 0.0006 * (0.35 + 0.65 * dorsalMask);

  const knkWarm = (pipFlare * 0.048 + dipFlare * 0.040 + mcpFlare * 0.032) * dorsalMask;
  const tipWarm = smoothstep(p2Y - 0.004, totalLen, d) * (0.068 + 0.032 * palmarMask);
  const palmarLight = palmarMask * 0.022;
  const nailFoldWarm = (nailBorder > 0.00004 ? 0.045 : 0) + inNailLen * sideMask * 0.015;
  const creaseAO = clamp((baseCrease * 0.075 + pipCrease * 0.095 + dipCrease * 0.080) * palmarMask, 0, 0.14);
  const baseAO = clamp(d < 0 ? 1.0 - (Math.abs(d) / rootBack) * 0.09 : 1.0, 0.88, 1.0);
  const ao = clamp(baseAO * (1 - creaseAO - inNailBed * 0.055), 0.78, 1.0);

  return {
    lx: sign * (rawD - distalDrop),
    ly: -d,
    lz,
    rBoost: knkWarm + tipWarm + nailFoldWarm + palmarLight,
    gShift: -(knkWarm * 0.34 + tipWarm * 0.32 + nailFoldWarm * 0.28) + palmarLight * 0.42,
    bShift: -(knkWarm * 0.42 + tipWarm * 0.40 + nailFoldWarm * 0.34) + palmarLight * 0.36,
    ao,
    cosTheta: cosT,
  };
}

export function evaluateFingerWeights(
  d: number,
  p1Y: number,
  p2Y: number,
  cosTheta: number
): [number, number, number] {
  const dorsalBoost = Math.max(0, cosTheta) * 0.0036;
  const blend1 = 0.0056 + dorsalBoost;
  const blend2 = 0.0048 + dorsalBoost * 0.8;
  const w1 = 1 - smoothstep(p1Y - blend1, p1Y + blend1, d);
  const w2 =
    smoothstep(p1Y - blend1, p1Y + blend1, d) *
    (1 - smoothstep(p2Y - blend2, p2Y + blend2, d));
  const w3 = smoothstep(p2Y - blend2, p2Y + blend2, d);
  return [w1, w2, w3];
}

export function evaluateNailPoint(
  fName: FingerName,
  uRaw: number,
  vRaw: number,
  side: HandSide,
  thicknessLayer: 'top' | 'bottom'
): { x: number; y: number; z: number; u: number; v: number } {
  const sign = side === 'left' ? 1 : -1;
  const asym = getHandAsymmetry(side);
  const spec = HAND_FINGER_ANATOMY[fName];
  const p2Y = spec.lengths[0] + spec.lengths[1];
  const L3 = spec.lengths[2];

  const uSym = uRaw * 2 - 1;
  const nailStart = L3 * spec.nailStartRatio;
  const nailLen = L3 * spec.nailLengthRatio;

  // Natural squoval/soft-almond silhouette — NEVER protrudes as a pointed claw past the rounded fingertip!
  const baseRound = Math.max(0.42, Math.pow(Math.max(0.0, Math.sin(clamp(vRaw / 0.24, 0, 1) * Math.PI * 0.5)), 0.45));
  const tipRound = Math.max(0.40, Math.pow(Math.max(0.0, Math.cos(clamp((vRaw - 0.72) / 0.28, 0, 1) * Math.PI * 0.5)), 0.46));
  const widthFactor = Math.min(baseRound, tipRound);

  const cuticleCurve = -0.0005 * (1 - uSym * uSym);
  const tipCurve = (fName === 'thumb' ? 0.0006 : 0.0008 + asym.nailCurveBias * 0.5) * (1 - uSym * uSym);
  const sDist = Math.min(L3 * 0.945, nailStart + vRaw * nailLen + lerp(cuticleCurve, tipCurve, vRaw));

  const localWidthAng = uSym * (0.84 * (0.76 + 0.24 * widthFactor));
  const fingerD = Math.min(p2Y + L3 * 0.96, p2Y + sDist);
  const fSample = evaluateFingerPoint(fName, fingerD, localWidthAng, side, 0.01);

  const edgeTaper = 1 - Math.pow(Math.abs(uSym), 2.2);
  const rootSink = smoothstep(0.0, 0.18, vRaw);
  const tipPinch = 1.0 - smoothstep(0.88, 1.0, vRaw) * 0.55;
  const freeEdgeLift = smoothstep(0.82, 1.0, vRaw) * 0.00009;
  const cCurve = 0.00034 * edgeTaper * rootSink;
  const thickness =
    thicknessLayer === 'top'
      ? (0.00022 + 0.00018 * edgeTaper * rootSink + cCurve) * tipPinch + freeEdgeLift
      : 0.00003 * rootSink + freeEdgeLift * 0.65;

  const outwardX = Math.cos(localWidthAng) * thickness;
  const outwardZ = Math.sin(localWidthAng) * thickness * 0.30;
  // Gentle downward arch following natural fingertip curvature
  const tipArchX = -Math.pow(clamp(vRaw - 0.72, 0, 0.28) / 0.28, 2) * 0.0004;

  return {
    x: fSample.lx + sign * (outwardX + tipArchX),
    y: -sDist,
    z: fSample.lz + outwardZ,
    u: uRaw,
    v: vRaw,
  };
}

/**
 * Pure computation of pose-dependent hand soft tissue activations:
 * extensor tendon bowstringing on spread/extension, thenar puff on thumb opposition,
 * and palmar pad compression on fist/grip curl.
 */
export function computeHandSoftTissueActivations(
  fingers: { thumb: number; index: number; middle: number; ring: number; pinky: number; spread: number },
  wristFlex: number
) {
  const meanCurl = (fingers.index + fingers.middle + fingers.ring + fingers.pinky) * 0.25;
  const extensionTension = clamp((0.35 - meanCurl) * 1.4 + fingers.spread * 0.72, 0, 1);
  const fistCompression = clamp(meanCurl * 1.15 - 0.15, 0, 1);
  const thenarFlex = clamp(fingers.thumb * 1.15, 0, 1);
  const wristTension = clamp(Math.abs(wristFlex) / 0.85, 0, 1);
  return {
    tendonBowstring: extensionTension,
    knuckleTighten: clamp(meanCurl * 1.1, 0, 1),
    palmCompress: fistCompression,
    thenarPuff: thenarFlex,
    wristFlexBulge: wristTension,
  };
}
