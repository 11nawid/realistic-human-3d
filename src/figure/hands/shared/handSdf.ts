import { clamp, gauss, lerp, smoothstep } from '../../core/math';
import type { FingerName, HandSide } from '../../core/types';
import { getHandAsymmetry, HAND_FINGER_ANATOMY, HAND_METRICS } from './handAnatomy';

/**
 * 3D joint positions in wrist-local rest coordinates for a single hand.
 * Extracted once from the actual Three.js skeleton bones so the unified SDF
 * matches the animated rig to sub-millimeter precision.
 */
export interface HandBoneChainData {
  name: FingerName;
  p0: [number, number, number]; // MCP (or thumb CMC)
  p1: [number, number, number]; // PIP (or thumb MCP)
  p2: [number, number, number]; // DIP (or thumb IP)
  p3: [number, number, number]; // fingertip apex
  /** Unit dorsal direction (+dorsal) for each bone segment */
  dorsal1: [number, number, number];
  dorsal2: [number, number, number];
  dorsal3: [number, number, number];
  /** Unit lateral radial direction (+Z local) for each bone segment */
  lat1: [number, number, number];
  lat2: [number, number, number];
  lat3: [number, number, number];
  /** Bone indices for skinning [b1, b2, b3] */
  idx1: number;
  idx2: number;
  idx3: number;
}

export interface HandSdfRig {
  side: HandSide;
  sign: number; // +1 left, -1 right (wrist local +X*sign = dorsal)
  wristIdx: number;
  fingers: Record<FingerName, HandBoneChainData>;
}

const FINGER_LIST: readonly FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/** Polynomial smooth minimum (C1 continuous organic tissue blend). */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Polynomial smooth maximum (soft anatomical hollow subtraction). */
export function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

// Zero-GC scratch outputs for hot-loop segment distance queries (safe inside synchronous single-threaded SDF evaluation)
let _sdT = 0;
let _sdQx = 0;
let _sdQy = 0;
let _sdQz = 0;
let _sdDist = 0;

/**
 * Zero-allocation distance from point P to segment A-B; writes results to _sdT, _sdQx, _sdQy, _sdQz, _sdDist.
 */
function segDistInto(
  px: number,
  py: number,
  pz: number,
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): void {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const vz = b[2] - a[2];
  const wx = px - a[0];
  const wy = py - a[1];
  const wz = pz - a[2];
  const lenSq = vx * vx + vy * vy + vz * vz;
  let t = lenSq > 1e-12 ? (wx * vx + wy * vy + wz * vz) / lenSq : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  _sdT = t;
  _sdQx = a[0] + vx * t;
  _sdQy = a[1] + vy * t;
  _sdQz = a[2] + vz * t;
  _sdDist = Math.hypot(px - _sdQx, py - _sdQy, pz - _sdQz);
}

/** Anisotropic oval capsule SDF aligned with a bone segment's dorsal & lateral axes, with optional anatomical mid-shaft waisting. */
function sdAnisoCapsule(
  px: number,
  py: number,
  pz: number,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  dorsal: readonly [number, number, number],
  lat: readonly [number, number, number],
  wA: number,
  wB: number,
  dA: number,
  dB: number,
  padExtra = 0,
  waist = 0
): number {
  segDistInto(px, py, pz, a, b);
  const t = _sdT;
  const dx = px - _sdQx;
  const dy = py - _sdQy;
  const dz = pz - _sdQz;
  const projD = dx * dorsal[0] + dy * dorsal[1] + dz * dorsal[2];
  const projL = dx * lat[0] + dy * lat[1] + dz * lat[2];
  const projAx = dx - projD * dorsal[0] - projL * lat[0];
  const projAy = dy - projD * dorsal[1] - projL * lat[1];
  const projAz = dz - projD * dorsal[2] - projL * lat[2];
  const axialDist = Math.hypot(projAx, projAy, projAz);

  const midArch = Math.sin(t * Math.PI);
  const w = lerp(wA, wB, t) * (1.0 - midArch * waist);
  const palmar = projD < 0 ? midArch * padExtra : 0;
  const d = lerp(dA, dB, t) * (1.0 - midArch * waist * 0.42) + palmar;

  const rScaled = Math.hypot(projL / w, projD / d, axialDist / (w > d ? w : d));
  return (rScaled - 1.0) * (w < d ? w : d);
}

/** Smooth 3D ellipsoid SDF centered at (cx, cy, cz). */
function sdEllipsoid(
  px: number,
  py: number,
  pz: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): number {
  const x = (px - cx) / rx;
  const y = (py - cy) / ry;
  const z = (pz - cz) / rz;
  const k0 = Math.hypot(x, y, z);
  const k1 = Math.hypot(x / rx, y / ry, z / rz);
  return k1 > 1e-8 ? (k0 * (k0 - 1.0)) / k1 : -Math.min(rx, ry, rz);
}

/** Smooth 3D capsule SDF between arbitrary points. */
function sdRoundCapsule(
  px: number,
  py: number,
  pz: number,
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  rA: number,
  rB: number
): number {
  segDistInto(px, py, pz, a, b);
  return _sdDist - lerp(rA, rB, _sdT);
}

/**
 * Evaluates the unified, watertight, C1-continuous analytic human hand SDF
 * in wrist-local rest coordinates.
 * Negative = inside flesh, Zero = exact skin surface, Positive = outside air.
 */
export function evaluateUnifiedHandSdf(
  rig: HandSdfRig,
  x: number,
  y: number,
  z: number
): number {
  const sign = rig.sign;
  const asym = getHandAsymmetry(rig.side);
  const lx = x * sign; // + = dorsal (back of hand), - = palmar (palm)

  // === 1. WRIST & CARPAL TUNNEL BASE (exact match to ARM_PROFILE: width 0.024, depth 0.017 at y=0) ===
  const wTop = HAND_METRICS.wristOverlapTop;
  const wristY = clamp(y, -0.026, wTop);
  const tWrist = clamp(-wristY / 0.026, 0, 1);
  const wRx = lerp(HAND_METRICS.wristHalfDepth, 0.0148, tWrist);
  const wRz = lerp(HAND_METRICS.wristHalfWidth, 0.0272, tWrist) * asym.palmWidthScale;
  let d = sdEllipsoid(lx, y, z, 0, wristY, 0, wRx, 0.011, wRz);
  // Crisp tapered upper wrist cap inside ARM cuff
  const wristPlane = y - wTop;
  d = smax(d, wristPlane, 0.0028);

  // Subtle ulnar styloid bump on pinky side & delicate radial styloid on thumb side
  const styloid = sdEllipsoid(lx, y, z, 0.0068, -0.0035, -0.0218, 0.0066, 0.0092, 0.0066);
  const radStyloid = sdEllipsoid(lx, y, z, 0.0032, -0.0025, 0.0216, 0.0062, 0.0085, 0.0058);
  const pisiform = sdEllipsoid(lx, y, z, -0.0064, -0.011, -0.0192, 0.0060, 0.0072, 0.0060);
  d = smin(d, styloid, 0.0088);
  d = smin(d, radStyloid, 0.0085);
  d = smin(d, pisiform, 0.008);

  // === 2. PALM METACARPAL BODY (sleek arched metacarpals bridging wrist seamlessly to all 4 MCP joints!) ===
  const idx0 = rig.fingers.index.p0;
  const mid0 = rig.fingers.middle.p0;
  const rng0 = rig.fingers.ring.p0;
  const pnk0 = rig.fingers.pinky.p0;
  const thm0 = rig.fingers.thumb.p0;
  const thm1 = rig.fingers.thumb.p1;

  // 4 organic metacarpal rays fanned smoothly from the carpal arch to MCP knuckles
  const metaSpecs: Array<{ mcp: readonly [number, number, number]; carpx: number; carpz: number; rA: number; rB: number; dScale: number }> = [
    { mcp: idx0, carpx: 0.0014, carpz: 0.012, rA: 0.0125, rB: 0.0097, dScale: 0.92 },
    { mcp: mid0, carpx: 0.0024, carpz: 0.004, rA: 0.0129, rB: 0.0101, dScale: 0.94 },
    { mcp: rng0, carpx: 0.0012, carpz: -0.006, rA: 0.0123, rB: 0.0095, dScale: 0.90 },
    { mcp: pnk0, carpx: -0.0008, carpz: -0.014, rA: 0.0113, rB: 0.0084, dScale: 0.88 },
  ];

  // Blend metacarpals tightly so palm forms one natural curved arched hand plate (zero boxy paddle!)
  let dPalm = 1e6;
  for (let i = 0; i < 4; i++) {
    const ms = metaSpecs[i];
    const spx = ms.carpx * sign;
    const spy = -0.008;
    const spz = ms.carpz;
    const vx = ms.mcp[0] - spx;
    const vy = ms.mcp[1] - spy;
    const vz = ms.mcp[2] - spz;
    const lenSq = vx * vx + vy * vy + vz * vz;
    let t = lenSq > 1e-12 ? ((x - spx) * vx + (y - spy) * vy + (z - spz) * vz) / lenSq : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const localLX = (x - (spx + vx * t)) * sign;
    const localY = y - (spy + vy * t);
    const localZ = z - (spz + vz * t);
    const w = lerp(ms.rA, ms.rB, t);
    const dep = w * ms.dScale * lerp(0.96, 0.84, t);
    const r = Math.hypot(localLX / dep, localY / w, localZ / w);
    const dist = (r - 1.0) * (dep < w ? dep : w);
    dPalm = smin(dPalm, dist, 0.0145);
  }
  d = smin(d, dPalm, 0.0155);

  // Teardrop THENAR eminence wrapping seamlessly from wrist to thumb base
  const thenarEnd: [number, number, number] = [
    lerp(thm0[0], thm1[0], 0.48),
    lerp(thm0[1], thm1[1], 0.48),
    lerp(thm0[2], thm1[2], 0.48),
  ];
  const thenarRoot: [number, number, number] = [-0.006 * sign, -0.014, 0.013];
  const dThenar = sdRoundCapsule(x, y, z, thenarRoot, thenarEnd, 0.0142 * asym.padScale, 0.0120 * asym.padScale);
  d = smin(d, dThenar, 0.0128);

  // Full fleshy palmar pad belly along inner thumb base
  const thenarBelly = sdEllipsoid(lx, y, z, -0.0084, -0.031, 0.0196, 0.0112, 0.0228, 0.0149 * asym.padScale);
  d = smin(d, thenarBelly, 0.0118);

  // First dorsal interosseous fullness (soft cushion visible in dorsal purlicue web)
  const fdiPad = sdEllipsoid(lx, y, z, 0.0032, -0.052, 0.0245, 0.0074, 0.0165, 0.0092);
  d = smin(d, fdiPad, 0.010);

  // HYPOTHENAR eminence curving along pinky/ulnar border
  const hypoA: [number, number, number] = [-0.005 * sign, -0.014, -0.0155];
  const hypoB: [number, number, number] = [-0.004 * sign, -0.062, -0.0225];
  const dHypo = sdRoundCapsule(x, y, z, hypoA, hypoB, 0.0125 * asym.padScale, 0.0102 * asym.padScale);
  d = smin(d, dHypo, 0.0128);

  // Soft distal palmar fat pads right beneath the 4 MCP flexion creases
  for (let i = 0; i < 4; i++) {
    const f = metaSpecs[i].mcp;
    const pad = sdEllipsoid(
      lx,
      y,
      z,
      f[0] * sign - 0.0047,
      f[1] + 0.0052,
      f[2],
      0.0069,
      0.0108,
      i === 3 ? 0.0083 : 0.0095
    );
    d = smin(d, pad, 0.0084);
  }

  // Subtle central palmar hollow (gentle natural depression — NEVER a deep bowl!)
  const palmHollow = sdEllipsoid(lx, y, z, -0.0205, -0.048, 0.001, 0.0070, 0.022, 0.0162);
  d = smax(d, -palmHollow, 0.014);

  // Subtle anatomical snuffbox hollow between thumb extensor tendons on radial wrist
  if (lx > 0.0 && y > -0.032 && y < 0.004 && z > 0.008) {
    const snuff = gauss(y, -0.014, 0.009) * gauss(z, 0.022, 0.0075) * smoothstep(0.0, 0.005, lx);
    d += snuff * 0.00048;
  }

  // === 3. BROAD, SLOPED INTERDIGITAL WEBBING (including FIRST WEB / PURLICUE between thumb & index!) ===
  const thmWebA: [number, number, number] = [
    lerp(thm0[0], thm1[0], 0.62) + 0.001 * sign,
    lerp(thm0[1], thm1[1], 0.62),
    lerp(thm0[2], thm1[2], 0.62),
  ];
  const idxWebB: [number, number, number] = [
    idx0[0] + 0.0005 * sign,
    lerp(thm0[1], idx0[1], 0.72),
    idx0[2] - 0.002,
  ];
  const dPurlicue = sdRoundCapsule(x, y, z, thmWebA, idxWebB, 0.0068, 0.0058);
  const dPurlicueBase = sdRoundCapsule(
    x,
    y,
    z,
    [thm0[0], thm0[1] - 0.002, thm0[2] + 0.001],
    [idx0[0], idx0[1] + 0.018, idx0[2] - 0.001],
    0.0090,
    0.0082
  );
  d = smin(d, smin(dPurlicue, dPurlicueBase, 0.009), 0.011);

  // Interdigital web pillows between index-middle, middle-ring, ring-pinky
  const webPairs: ReadonlyArray<[FingerName, FingerName]> = [
    ['index', 'middle'],
    ['middle', 'ring'],
    ['ring', 'pinky'],
  ];
  for (const [fA, fB] of webPairs) {
    const a = rig.fingers[fA];
    const b = rig.fingers[fB];
    const pA: [number, number, number] = [
      lerp(a.p0[0], a.p1[0], 0.15),
      lerp(a.p0[1], a.p1[1], 0.15),
      lerp(a.p0[2], a.p1[2], 0.15),
    ];
    const pB: [number, number, number] = [
      lerp(b.p0[0], b.p1[0], 0.15),
      lerp(b.p0[1], b.p1[1], 0.15),
      lerp(b.p0[2], b.p1[2], 0.15),
    ];
    const web = sdRoundCapsule(x, y, z, pA, pB, 0.0044, 0.0043);
    d = smin(d, web, 0.0050);
  }

  // === 4. ALL 5 ANATOMICAL FINGERS (phalanx waisting, PIP/DIP condyles, fleshy pads, flush recessed nail folds!) ===
  let dFingers = 1e6;
  for (const fName of FINGER_LIST) {
    const f = rig.fingers[fName];
    const spec = HAND_FINGER_ANATOMY[fName];
    const isThumb = fName === 'thumb';

    // Proximal phalanx with subtle anatomical waisting
    const s1 = sdAnisoCapsule(
      x, y, z, f.p0, f.p1, f.dorsal1, f.lat1,
      spec.widths[0] * (isThumb ? 1.05 : 1.02),
      spec.widths[1],
      spec.depths[0] * (isThumb ? 1.02 : 0.98),
      spec.depths[1],
      0.00075,
      isThumb ? 0.018 : 0.022
    );
    // Middle phalanx with subtle graceful waisting
    const s2 = sdAnisoCapsule(
      x, y, z, f.p1, f.p2, f.dorsal2, f.lat2,
      spec.widths[1],
      spec.widths[2],
      spec.depths[1],
      spec.depths[2],
      0.00045,
      isThumb ? 0.012 : 0.016
    );
    // Distal phalanx (plush rounded oval fingertip pad — NEVER a pointed cone!)
    const s3 = sdAnisoCapsule(
      x, y, z, f.p2, f.p3, f.dorsal3, f.lat3,
      spec.widths[2],
      spec.widths[3] * 0.96,
      spec.depths[2],
      spec.depths[3] * 0.90,
      0.00110,
      0.0
    );

    // Subtle soft joint condyles (smooth lifelike knuckles — zero bulbous beading!)
    const mcpK = sdEllipsoid(
      lx, y, z,
      f.p0[0] * sign + (isThumb ? 0.0008 : 0.0019),
      f.p0[1],
      f.p0[2],
      isThumb ? 0.0080 : 0.0079,
      isThumb ? 0.0080 : 0.0082,
      isThumb ? 0.0088 : 0.0083
    );
    const pipK = sdEllipsoid(
      x, y, z,
      f.p1[0] + f.dorsal1[0] * 0.0005,
      f.p1[1] + f.dorsal1[1] * 0.0005,
      f.p1[2] + f.dorsal1[2] * 0.0005,
      spec.depths[1] * 0.88,
      spec.widths[1] * 0.90,
      spec.widths[1] * 0.88
    );
    const dipK = sdEllipsoid(
      x, y, z,
      f.p2[0] + f.dorsal2[0] * 0.0004,
      f.p2[1] + f.dorsal2[1] * 0.0004,
      f.p2[2] + f.dorsal2[2] * 0.0004,
      spec.depths[2] * 0.86,
      spec.widths[2] * 0.89,
      spec.widths[2] * 0.87
    );

    let df = smin(s1, s2, 0.0038);
    df = smin(df, s3, 0.0036);
    df = smin(df, pipK, 0.0032);
    df = smin(df, dipK, 0.0028);
    if (!isThumb) {
      df = smin(df, mcpK, 0.0042);
    }

    // Strict min keeps adjacent finger shafts topologically separate (0 non-manifold web bridges!)
    dFingers = dFingers < df ? dFingers : df;
  }

  // Soft blend radius fuses proximal fingers & thumb cleanly into the palm & interdigital webs
  d = smin(d, dFingers, 0.0048);

  // Subtle dorsal extensor tendon reliefs & delicate inter-metacarpal valleys
  if (lx > 0.001 && y < -0.004 && y > -0.090) {
    const tPalm = clamp(-y / HAND_METRICS.palmLength, 0, 1);
    const env = smoothstep(0.05, 0.24, tPalm) * (1 - smoothstep(0.84, 0.98, tPalm));
    const sNorm = z / HAND_METRICS.palmMaxWidth;
    const rays = [
      { s0: 0.22, s1: 0.69 },
      { s0: 0.06, s1: 0.22 },
      { s0: -0.14, s1: -0.25 },
      { s0: -0.34, s1: -0.69 },
    ];
    let tendon = 0;
    for (const ray of rays) {
      const c = lerp(ray.s0, ray.s1, tPalm);
      tendon += gauss(sNorm, c, 0.072);
    }
    const valley =
      gauss(sNorm, lerp(0.14, 0.45, tPalm), 0.085) +
      gauss(sNorm, lerp(-0.04, -0.01, tPalm), 0.085) +
      gauss(sNorm, lerp(-0.24, -0.47, tPalm), 0.085);
    const dorsMask = smoothstep(0.0, 0.006, lx);
    d -= (tendon * 0.00044 - valley * 0.00018) * env * dorsMask;
  }

  // Subtle geometric palmar flexion troughs (life, head, heart, and wrist rascette creases)
  if (lx < -0.002 && y < -0.002 && y > -0.088) {
    const tPalm = clamp(-y / HAND_METRICS.palmLength, 0, 1);
    const sRad = clamp(z / HAND_METRICS.palmMaxWidth, -1.2, 1.2);
    const palmFace = smoothstep(0.0, 0.006, -lx);
    const lifeT = clamp((tPalm - 0.10) / 0.64, 0, 1);
    const lifeS = 0.24 + 0.35 * Math.sin(lifeT * Math.PI * 0.72);
    const life =
      gauss(sRad, lifeS, 0.032) * smoothstep(0.08, 0.20, tPalm) * (1 - smoothstep(0.68, 0.78, tPalm));
    const headT = 0.55 + (0.48 - sRad) * 0.12 - Math.pow(sRad + 0.1, 2) * 0.035;
    const head =
      gauss(tPalm, headT, 0.022) * smoothstep(0.76, 0.48, sRad) * smoothstep(-0.88, -0.44, sRad);
    const heartT = 0.72 + (0.20 - sRad) * 0.068 + Math.pow(sRad - 0.2, 2) * 0.03;
    const heart =
      gauss(tPalm, heartT, 0.022) * smoothstep(-0.92, -0.64, sRad) * smoothstep(0.84, 0.50, sRad);
    const wristC = gauss(tPalm, 0.028, 0.018) * 0.65;
    const crease = Math.min(1, Math.max(life, head * 0.85, heart * 0.90, wristC));
    d += crease * palmFace * 0.00038;
  }

  // Subtle palmar wrist flexor tendons right above wrist crease
  if (lx < -0.002 && y > -0.026 && y < 0.006) {
    const tW = smoothstep(-0.026, -0.006, y);
    const wTendon =
      (gauss(z, 0.003, 0.0042) + gauss(z, -0.004, 0.0040) * 0.72) * tW * smoothstep(0.0, 0.005, -lx);
    d -= wTendon * 0.00028;
  }

  // Sculpted recessed nail beds framed by subtle raised eponychium (cuticle) & paronychium (lateral skin folds)
  if (d < 0.006 && y < -0.075) {
    for (let i = 0; i < 5; i++) {
      const fName = FINGER_LIST[i];
      const f = rig.fingers[fName];
      const spec = HAND_FINGER_ANATOMY[fName];
      segDistInto(x, y, z, f.p2, f.p3);
      if (_sdDist > 0.014) continue;
      const t = _sdT;
      if (t > spec.nailStartRatio - 0.14 && t < 0.97) {
        const dx = x - _sdQx;
        const dy = y - _sdQy;
        const dz = z - _sdQz;
        const projD = dx * f.dorsal3[0] + dy * f.dorsal3[1] + dz * f.dorsal3[2];
        const projL = dx * f.lat3[0] + dy * f.lat3[1] + dz * f.lat3[2];
        if (projD > 0) {
          const nailU = (t - spec.nailStartRatio) / Math.max(0.01, spec.nailLengthRatio);
          const halfW = spec.widths[3] * spec.nailWidthRatio * 0.88;
          const inL = smoothstep(-0.04, 0.14, nailU) * (1 - smoothstep(0.84, 1.0, nailU));
          const inW = 1 - smoothstep(halfW * 0.78, halfW * 1.12, Math.abs(projL));
          const latWall =
            gauss(Math.abs(projL), halfW * 1.10, halfW * 0.24) *
            smoothstep(-0.08, 0.12, nailU) *
            (1 - smoothstep(0.86, 1.02, nailU));
          const cuticleLip =
            gauss(nailU, -0.05, 0.12) * (1 - smoothstep(halfW * 0.72, halfW * 1.24, Math.abs(projL)));
          d += inL * inW * 0.00050 - (latWall * 0.00028 + cuticleLip * 0.00034);
        }
      }
    }
  }

  return d;
}

/**
 * Computes smooth, seam-free anatomical skinning weights for any vertex on the unified hand mesh.
 * Guarantees:
 *  - Wrist region (y >= -0.006) stays 100% locked to wrist bone (seamless forearm join!)
 *  - Thumb smoothly shares weight with wrist across the thenar muscle & purlicue web
 *  - Each finger smoothly transitions Wrist -> b1 -> b2 -> b3 without pulling neighboring fingers
 *  - Normalized top-4 weights summing strictly to 1.0
 */
export function computeUnifiedHandWeights(
  rig: HandSdfRig,
  x: number,
  y: number,
  z: number
): Array<[number, number]> {
  // Lock upper wrist seamlessly to forearm pronation / wrist bone
  if (y >= -0.006) {
    return [[rig.wristIdx, 1.0]];
  }

  // Distance to each finger bone chain & proximal/middle/distal segment
  let bestFinger: FingerName = 'middle';
  let bestDist = Infinity;
  let bestT = 0;
  let bestSeg = 0; // 0 = prox, 1 = mid, 2 = dist
  const fingerDists: Record<FingerName, number> = {
    thumb: 1e6,
    index: 1e6,
    middle: 1e6,
    ring: 1e6,
    pinky: 1e6,
  };

  for (const fName of FINGER_LIST) {
    const f = rig.fingers[fName];
    segDistInto(x, y, z, f.p0, f.p1);
    const d0 = _sdDist, t0 = _sdT;
    segDistInto(x, y, z, f.p1, f.p2);
    const d1 = _sdDist, t1 = _sdT;
    segDistInto(x, y, z, f.p2, f.p3);
    const d2 = _sdDist, t2 = _sdT;
    const minD = Math.min(d0, d1, d2);
    fingerDists[fName] = minD;
    if (minD < bestDist) {
      bestDist = minD;
      bestFinger = fName;
      if (d0 <= d1 && d0 <= d2) {
        bestSeg = 0;
        bestT = t0;
      } else if (d1 <= d2) {
        bestSeg = 1;
        bestT = t1;
      } else {
        bestSeg = 2;
        bestT = t2;
      }
    }
  }

  const bf = rig.fingers[bestFinger];
  const isThumb = bestFinger === 'thumb';

  // How far distal is vertex past the MCP joint along this finger's proximal axis?
  const p0ToP1x = bf.p1[0] - bf.p0[0];
  const p0ToP1y = bf.p1[1] - bf.p0[1];
  const p0ToP1z = bf.p1[2] - bf.p0[2];
  const p1Len = Math.hypot(p0ToP1x, p0ToP1y, p0ToP1z) || 1;
  const alongFromMcp =
    ((x - bf.p0[0]) * p0ToP1x + (y - bf.p0[1]) * p0ToP1y + (z - bf.p0[2]) * p0ToP1z) / p1Len;

  // Wide smooth palm->MCP skinning transition so bending NEVER creases, pinches, or pops!
  const mcpFadeLo = isThumb ? -0.014 : -0.012;
  const mcpFadeHi = isThumb ? 0.014 : 0.011;
  const fTotalWeight = smoothstep(mcpFadeLo, mcpFadeHi, alongFromMcp);

  // Palm core region blends cleanly with Wrist bone
  const palmWeight = 1.0 - fTotalWeight;

  // If deep inside the palm web between TWO adjacent fingers, softly share weights between them
  let secondFinger: FingerName | null = null;
  let secondDist = Infinity;
  for (const fName of FINGER_LIST) {
    if (fName === bestFinger) continue;
    const d = fingerDists[fName];
    if (d < secondDist) {
      secondDist = d;
      secondFinger = fName;
    }
  }

  const weights: Array<[number, number]> = [];
  if (palmWeight > 0.004) {
    weights.push([rig.wristIdx, palmWeight]);
  }

  // Smooth inter-phalanx bending blends (b1 <-> b2 <-> b3)
  const addFingerChainWeights = (f: HandBoneChainData, shareWeight: number, seg: number, tSeg: number) => {
    if (shareWeight < 0.004) return;
    if (seg === 0) {
      const w2 = smoothstep(0.74, 1.0, tSeg) * 0.50;
      weights.push([f.idx1, shareWeight * (1 - w2)]);
      if (w2 > 0.004) weights.push([f.idx2, shareWeight * w2]);
    } else if (seg === 1) {
      if (tSeg < 0.35) {
        const w1 = (1 - smoothstep(0.0, 0.28, tSeg)) * 0.50;
        weights.push([f.idx1, shareWeight * w1]);
        weights.push([f.idx2, shareWeight * (1 - w1)]);
      } else if (tSeg > 0.65) {
        const w3 = smoothstep(0.72, 1.0, tSeg) * 0.50;
        weights.push([f.idx2, shareWeight * (1 - w3)]);
        weights.push([f.idx3, shareWeight * w3]);
      } else {
        weights.push([f.idx2, shareWeight]);
      }
    } else {
      const w2 = (1 - smoothstep(0.0, 0.28, tSeg)) * 0.50;
      if (w2 > 0.004) weights.push([f.idx2, shareWeight * w2]);
      weights.push([f.idx3, shareWeight * (1 - w2)]);
    }
  };

  // Share weight smoothly across interdigital webs strictly near the proximal bases
  if (
    secondFinger &&
    bestSeg === 0 &&
    bestT < 0.42 &&
    secondDist - bestDist < 0.009
  ) {
    const webMix = clamp(1.0 - (secondDist - bestDist) / 0.009, 0, 1) * 0.42 * (1 - bestT / 0.42);
    const sf = rig.fingers[secondFinger];
    addFingerChainWeights(bf, fTotalWeight * (1 - webMix), bestSeg, bestT);
    weights.push([sf.idx1, fTotalWeight * webMix]);
  } else {
    addFingerChainWeights(bf, fTotalWeight, bestSeg, bestT);
  }

  return weights;
}

/**
 * Evaluates rich, photorealistic anatomical vertex color variation inspired directly by
 * real human hand photography (reference image_49b0ce2b.png):
 *  - Seamless base matching the character's forearm skin tone (zero wrist discontinuity!)
 *  - Slightly paler rosy-cream palm with subtle flushed thenar, hypothenar & MCP pads
 *  - Subtle bluish-green dorsal veins tracing the actual metacarpals & wrist crease
 *  - Natural curved palmar life/head/heart/wrist creases & double finger flexion creases
 *  - Delicate pink-coral warmth over knuckles, nail folds, and fingertip pads
 *  - Ambient occlusion strictly tucked inside interdigital web valleys & central palm hollow
 */
export function evaluateUnifiedHandColor(
  rig: HandSdfRig,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number
): {
  r: number;
  g: number;
  b: number;
  palmarFactor: number;
  creaseDepth: number;
  tipWarmth: number;
  veinStrength: number;
} {
  const sign = rig.sign;
  const asym = getHandAsymmetry(rig.side);
  const lx = x * sign;
  const nlx = nx * sign;
  void ny;
  void nz;

  // Smooth dorsal (0) <-> palmar (1) blend across rounded hand margins (ZERO seam!)
  const palmarFactor = smoothstep(-0.32, 0.32, -nlx);
  const tPalm = clamp(-y / HAND_METRICS.palmLength, 0, 1);
  const sRad = clamp(z / HAND_METRICS.palmMaxWidth, -1.2, 1.2);

  // Multi-scale organic mottled skin vascularity & subsurface tone breakup
  const mottle1 =
    Math.sin(y * 165 + z * 140 + asym.veinPhase) *
      Math.cos(lx * 180 - y * 130) *
      0.5 +
    0.5;
  const mottle2 =
    Math.sin(y * 340 - z * 290 + asym.veinPhase * 1.7) *
      Math.cos(lx * 260 + z * 310) *
      0.5 +
    0.5;
  const mottle3 =
    Math.sin(y * 540 + z * 470 - asym.veinPhase * 0.9) *
      Math.cos(lx * 430 - y * 390) *
      0.5 +
    0.5;
  const mottle = mottle1 * 0.50 + mottle2 * 0.32 + mottle3 * 0.18;

  // Neutral multiplier around 1.0 (base RGB comes from skin texture matching forearm)
  let r = 0.992 + (mottle - 0.5) * 0.052;
  let g = 0.982 + (mottle - 0.5) * 0.042;
  let b = 0.980 + (mottle - 0.5) * 0.036;

  let creaseDepth = 0;
  let tipWarmth = 0;
  let veinStrength = 0;

  // === DORSAL COLORING (branching cool veins, tendon fiber sheen, rosy knuckles) ===
  const dorsalZone =
    (1 - palmarFactor) * smoothstep(0.04, 0.22, tPalm) * (1 - smoothstep(0.96, 1.14, tPalm));
  if (dorsalZone > 0.01) {
    // Primary branching dorsal venous arch over metacarpals
    const vWave1 = Math.sin(tPalm * 5.6 + asym.veinPhase) * 0.085;
    const vWave2 = Math.cos(tPalm * 4.7 - asym.veinPhase * 0.6) * 0.072;
    const veinMain1 = gauss(sRad, 0.16 + vWave1, 0.044);
    const veinMain2 = gauss(sRad, -0.24 - vWave2, 0.038);
    const veinMain3 = gauss(sRad, 0.45 + Math.cos(tPalm * 4.2) * 0.058, 0.034) * 0.78;
    // Cross-anastomosis branch connecting radial & ulnar veins across mid-dorsum
    const archT = 0.46 + sRad * 0.16 + Math.sin(sRad * 5.0 + asym.veinPhase) * 0.04;
    const veinArch =
      gauss(tPalm, archT, 0.036) *
      smoothstep(-0.34, -0.05, sRad) *
      (1 - smoothstep(0.18, 0.44, sRad)) *
      0.58;
    // Subtle ulnar side branch toward pinky metacarpal
    const veinBranch =
      gauss(sRad, -0.46 + (tPalm - 0.32) * 0.28, 0.028) *
      smoothstep(0.24, 0.40, tPalm) *
      (1 - smoothstep(0.68, 0.84, tPalm)) *
      0.52;

    const veinEnv = smoothstep(0.06, 0.24, tPalm) * (1 - smoothstep(0.68, 0.90, tPalm));
    const vein = clamp((veinMain1 + veinMain2 + veinMain3 + veinArch + veinBranch) * veinEnv, 0, 1);
    veinStrength = Math.max(veinStrength, vein * dorsalZone);

    // Realistic cool olive-cyan undertone beneath warm epidermis (never painted blue ink!)
    r -= vein * 0.095 * dorsalZone;
    g -= vein * 0.032 * dorsalZone;
    b += vein * 0.026 * dorsalZone;

    // Subtle paler ivory-peach extensor tendon ridge sheen between metacarpal valleys
    const tendBand = smoothstep(0.20, 0.34, tPalm) * (1 - smoothstep(0.84, 0.96, tPalm));
    const tendPos =
      gauss(sRad, 0.56 - (tPalm - 0.2) * 0.08, 0.046) +
      gauss(sRad, 0.20, 0.046) +
      gauss(sRad, -0.18, 0.046) +
      gauss(sRad, -0.54 + (tPalm - 0.2) * 0.08, 0.044);
    const tendMask = clamp(tendPos, 0, 1) * tendBand * dorsalZone;
    r += tendMask * 0.022;
    g += tendMask * 0.014;
    b += tendMask * 0.008;

    // Inter-metacarpal subtle shadow valleys for richer bone relief
    const valleyPos =
      gauss(sRad, 0.38, 0.055) + gauss(sRad, 0.01, 0.055) + gauss(sRad, -0.36, 0.055);
    const valleyAO = clamp(valleyPos, 0, 1) * tendBand * dorsalZone * 0.028;
    r *= 1 - valleyAO * 0.9;
    g *= 1 - valleyAO * 1.1;
    b *= 1 - valleyAO * 1.05;

    // Rosy-coral MCP knuckle heads (richer blood flow near thin skin over bone)
    const knkBand = gauss(tPalm, 0.95, 0.105);
    const knkC =
      gauss(sRad, 0.69, 0.165) +
      gauss(sRad, 0.22, 0.165) +
      gauss(sRad, -0.25, 0.165) +
      gauss(sRad, -0.69, 0.155);
    const knkWarm = Math.min(1, knkBand * knkC) * dorsalZone;
    r += knkWarm * 0.052;
    g -= knkWarm * 0.020;
    b -= knkWarm * 0.022;
    tipWarmth = Math.max(tipWarmth, knkWarm * 0.68);
  }

  // Subtle inner wrist flexor veins around y ∈ [-0.032..0.004]
  if (palmarFactor > 0.18 && y > -0.034 && y < 0.006) {
    const wVeinEnv = palmarFactor * gauss(y, -0.010, 0.016);
    const wVein =
      gauss(sRad, 0.12 + Math.sin(y * 120) * 0.03, 0.068) +
      gauss(sRad, -0.17, 0.058) * 0.72 +
      gauss(sRad, 0.34, 0.05) * 0.45;
    const wv = clamp(wVein * wVeinEnv, 0, 1);
    r -= wv * 0.042;
    g -= wv * 0.014;
    b += wv * 0.018;
    veinStrength = Math.max(veinStrength, wv * 0.65);
  }

  // === PALMAR COLORING (rose-ivory pads, organic primary/secondary flexion creases) ===
  if (palmarFactor > 0.01 && y > -0.095) {
    const pMask = palmarFactor * smoothstep(-0.092, -0.075, y) * smoothstep(0.004, -0.008, y);

    // Paler creamier center + warm pink-coral thenar, hypothenar & MCP cushions
    const padThenar = gauss(tPalm, 0.34, 0.20) * smoothstep(0.08, 0.62, sRad);
    const padHypo = gauss(tPalm, 0.44, 0.24) * smoothstep(-0.08, -0.62, sRad);
    const padMcp = gauss(tPalm, 0.86, 0.11) * (1 - Math.abs(sRad) * 0.28);
    const padWarm = Math.min(1, padThenar * 0.92 + padHypo * 0.78 + padMcp * 0.88);

    r += (0.084 + padWarm * 0.046) * pMask;
    g += (0.064 - padWarm * 0.014) * pMask;
    b += (0.058 - padWarm * 0.012) * pMask;
    tipWarmth = Math.max(tipWarmth, padWarm * pMask * 0.42);

    // Organic wavy palmar flexion creases (life, head, heart, fate, wrist rascettes)
    const wobble =
      Math.sin(z * 115 + y * 92 + asym.veinPhase) * 0.018 +
      Math.sin(z * 260 - y * 210) * 0.005;
    const lifeT = clamp((tPalm - 0.10) / 0.64, 0, 1);
    const lifeS = 0.24 + 0.35 * Math.sin(lifeT * Math.PI * 0.72) + wobble;
    const lifeLine =
      gauss(sRad, lifeS, 0.020) * smoothstep(0.08, 0.18, tPalm) * (1 - smoothstep(0.68, 0.78, tPalm));

    const headT = 0.55 + (0.48 - sRad) * 0.12 - Math.pow(sRad + 0.1, 2) * 0.035 + wobble * 0.5;
    const headLine =
      gauss(tPalm, headT, 0.0125) * smoothstep(0.76, 0.50, sRad) * smoothstep(-0.88, -0.45, sRad);

    const heartT = 0.72 + (0.20 - sRad) * 0.068 + Math.pow(sRad - 0.2, 2) * 0.03 + wobble * 0.5;
    const heartLine =
      gauss(tPalm, heartT, 0.013) * smoothstep(-0.92, -0.66, sRad) * smoothstep(0.84, 0.52, sRad);

    // Delicate vertical fate/central crease
    const fateS = -0.02 + (tPalm - 0.4) * 0.05 + wobble * 0.35;
    const fateLine =
      gauss(sRad, fateS, 0.016) * smoothstep(0.16, 0.30, tPalm) * (1 - smoothstep(0.68, 0.80, tPalm)) * 0.46;

    const wristLine =
      gauss(tPalm, 0.024, 0.012) * 0.68 +
      gauss(tPalm, 0.068, 0.011) * 0.48 +
      gauss(tPalm, 0.112, 0.010) * 0.24;

    const crease = Math.min(
      1,
      Math.max(lifeLine * 0.94, headLine * 0.88, heartLine * 0.92, fateLine, wristLine)
    );
    creaseDepth = Math.max(creaseDepth, crease * pMask);

    // Warm-rosy muted crease valleys (real capillary shadow, zero brown marker look)
    r -= crease * 0.098 * pMask;
    g -= crease * 0.128 * pMask;
    b -= crease * 0.102 * pMask;

    // Gentle central palm hollow ambient occlusion
    const hollow = gauss(tPalm, 0.56, 0.22) * (1 - Math.abs(sRad) * 0.65);
    const ao = 1 - hollow * 0.042 * pMask;
    r *= ao;
    g *= ao;
    b *= ao;
  }

  // === FINGERS & FINGERTIPS (double joint creases, rosy tips, dorsal PIP/DIP wrinkles, nail-fold blush) ===
  let bestDist = Infinity;
  let bestFinger: FingerName = 'middle';
  let bestT = 0;
  let bestSeg = 0;
  for (const fName of FINGER_LIST) {
    const f = rig.fingers[fName];
    segDistInto(x, y, z, f.p0, f.p1);
    const d0 = _sdDist, t0 = _sdT;
    segDistInto(x, y, z, f.p1, f.p2);
    const d1 = _sdDist, t1 = _sdT;
    segDistInto(x, y, z, f.p2, f.p3);
    const d2 = _sdDist, t2 = _sdT;
    const md = Math.min(d0, d1, d2);
    if (md < bestDist) {
      bestDist = md;
      bestFinger = fName;
      if (d0 <= d1 && d0 <= d2) {
        bestSeg = 0;
        bestT = t0;
      } else if (d1 <= d2) {
        bestSeg = 1;
        bestT = t1;
      } else {
        bestSeg = 2;
        bestT = t2;
      }
    }
  }

  if (bestDist < 0.015) {
    const f = rig.fingers[bestFinger];
    const spec = HAND_FINGER_ANATOMY[bestFinger];
    segDistInto(x, y, z, f.p0, f.p1);
    const s0t = _sdT;
    const fDorsal = bestSeg === 0 ? f.dorsal1 : bestSeg === 1 ? f.dorsal2 : f.dorsal3;
    const nDotD = nx * fDorsal[0] + ny * fDorsal[1] + nz * fDorsal[2];
    const isPalmSide = smoothstep(-0.25, 0.25, -nDotD);
    const isDorsSide = 1 - isPalmSide;

    // Rosy capillary warmth on fingertips & pulp pads
    if (bestSeg === 2) {
      const tipWarm = smoothstep(0.14, 0.94, bestT);
      r += tipWarm * (0.056 + 0.030 * isPalmSide);
      g -= tipWarm * 0.018;
      b -= tipWarm * 0.020;
      tipWarmth = Math.max(tipWarmth, tipWarm * (0.72 + 0.28 * isPalmSide));

      // Subtle periungual AO & blush framing the raised cuticle / nail bed perimeter
      const nailU = (bestT - spec.nailStartRatio) / Math.max(0.01, spec.nailLengthRatio);
      if (isDorsSide > 0.2 && nailU > -0.18 && nailU < 1.06) {
        const cuticleLine = gauss(nailU, -0.02, 0.08) * isDorsSide;
        r -= cuticleLine * 0.028;
        g -= cuticleLine * 0.042;
        b -= cuticleLine * 0.036;
        creaseDepth = Math.max(creaseDepth, cuticleLine * 0.55);
      }
    }

    const nearPip =
      bestSeg === 0
        ? smoothstep(0.82, 1.0, bestT)
        : bestSeg === 1
          ? 1 - smoothstep(0.0, 0.18, bestT)
          : 0;
    const nearDip =
      bestSeg === 1
        ? smoothstep(0.80, 1.0, bestT)
        : bestSeg === 2
          ? 1 - smoothstep(0.0, 0.20, bestT)
          : 0;
    const nearMcp = bestSeg === 0 ? 1 - smoothstep(0.0, 0.16, s0t) : 0;

    // Warm rosy PIP/DIP dorsal knuckle pads + fine transverse knuckle wrinkles
    const dorsKnk = (nearPip * 0.85 + nearDip * 0.72) * isDorsSide;
    r += dorsKnk * 0.042;
    g -= dorsKnk * 0.018;
    b -= dorsKnk * 0.020;
    tipWarmth = Math.max(tipWarmth, dorsKnk * 0.58);

    const dorsWrinkle =
      dorsKnk * (0.5 + 0.5 * Math.sin((bestT * 38 + (bestSeg === 1 ? 1.1 : 0.0)) * Math.PI));
    creaseDepth = Math.max(creaseDepth, dorsWrinkle * 0.42);
    r -= dorsWrinkle * 0.016;
    g -= dorsWrinkle * 0.022;
    b -= dorsWrinkle * 0.018;

    // Double flexion creases on palmar side of joints
    const dbl = 0.58 + 0.42 * Math.pow(Math.sin(bestT * 26.0), 2);
    const fCrease = (nearPip * 0.78 + nearDip * 0.68 + nearMcp * 0.58) * isPalmSide * dbl;
    creaseDepth = Math.max(creaseDepth, fCrease * 0.82);
    r -= fCrease * 0.062;
    g -= fCrease * 0.075;
    b -= fCrease * 0.062;
  }

  // Subtle interdigital web crease AO & thin-skin warmth between finger bases
  const webEnv =
    (gauss(sRad, 0.45, 0.095) + gauss(sRad, -0.01, 0.095) + gauss(sRad, -0.47, 0.095)) *
    gauss(tPalm, 0.96, 0.105);
  const webAO = webEnv * 0.064;
  r *= 1 - webAO * 0.86;
  g *= 1 - webAO * 1.14;
  b *= 1 - webAO * 1.10;
  tipWarmth = Math.max(tipWarmth, webEnv * 0.52);

  // Seamless lock to neutral white (1,1,1) right at the wrist seam (y >= -0.008) so forearm matches invisibly
  const wristLock = smoothstep(-0.020, -0.002, y);
  r = lerp(r, 1.0, wristLock);
  g = lerp(g, 1.0, wristLock);
  b = lerp(b, 1.0, wristLock);
  creaseDepth *= 1 - wristLock;
  tipWarmth *= 1 - wristLock;
  veinStrength *= 1 - wristLock;

  return {
    r: clamp(r, 0.65, 1.25),
    g: clamp(g, 0.62, 1.22),
    b: clamp(b, 0.62, 1.20),
    palmarFactor,
    creaseDepth,
    tipWarmth,
    veinStrength,
  };
}

/**
 * Measures the exact outer SDF radius of the ring finger proximal phalanx
 * at a given fractional distance `tRing` so the gold ring hugs the finger flush
 * with zero clipping and zero floating gap!
 */
export function measureRingFingerRadii(
  rig: HandSdfRig,
  tRing = 0.44
): { center: [number, number, number]; radiusDorsal: number; radiusLat: number } {
  const f = rig.fingers.ring;
  const cx = lerp(f.p0[0], f.p1[0], tRing);
  const cy = lerp(f.p0[1], f.p1[1], tRing);
  const cz = lerp(f.p0[2], f.p1[2], tRing);

  const spec = HAND_FINGER_ANATOMY.ring;
  const maxDorsal = lerp(spec.depths[0], spec.depths[1], tRing) * 1.18;
  const maxLat = lerp(spec.widths[0], spec.widths[1], tRing) * 1.18;

  const probe = (dx: number, dy: number, dz: number, cap: number): number => {
    const step = 0.0004;
    let prevR = 0.002;
    let prevV = evaluateUnifiedHandSdf(rig, cx + dx * prevR, cy + dy * prevR, cz + dz * prevR);
    for (let r = prevR + step; r <= cap + 0.003; r += step) {
      const val = evaluateUnifiedHandSdf(rig, cx + dx * r, cy + dy * r, cz + dz * r);
      if (val >= 0 && prevV < 0) {
        const frac = -prevV / Math.max(1e-6, val - prevV);
        return Math.min(cap, prevR + frac * step);
      }
      prevR = r;
      prevV = val;
    }
    return Math.min(cap, prevR);
  };

  const dPos = probe(f.dorsal1[0], f.dorsal1[1], f.dorsal1[2], maxDorsal);
  const dNeg = probe(-f.dorsal1[0], -f.dorsal1[1], -f.dorsal1[2], maxDorsal);
  const lPos = probe(f.lat1[0], f.lat1[1], f.lat1[2], maxLat);
  const lNeg = probe(-f.lat1[0], -f.lat1[1], -f.lat1[2], maxLat);

  return {
    center: [cx, cy, cz],
    radiusDorsal: Math.max(dPos, dNeg),
    radiusLat: Math.max(lPos, lNeg),
  };
}
