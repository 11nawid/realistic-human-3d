import { ANATOMY } from '../core/dimensions';
import { catmullRom1D, gauss, sampleStopCatmullRom, smoothstep } from '../core/math';
import { applyBellySculpt } from './belly';
import { applyChestSculpt } from './chest';
import { applyNeckSculpt } from './neck';

interface ProfileStop {
  y: number;
  rx: number;
  rzFront: number;
  rzBack: number;
  zShift: number;
}

const TORSO_PROFILE: ProfileStop[] = [
  { y: 0.768, rx: 0.052, rzFront: 0.050, rzBack: 0.068, zShift: -0.008 },
  { y: 0.788, rx: 0.108, rzFront: 0.066, rzBack: 0.088, zShift: -0.008 },
  { y: 0.815, rx: 0.156, rzFront: 0.090, rzBack: 0.114, zShift: -0.007 },
  { y: 0.855, rx: 0.174, rzFront: 0.104, rzBack: 0.128, zShift: -0.006 },
  { y: 0.910, rx: 0.164, rzFront: 0.105, rzBack: 0.120, zShift: -0.002 },
  { y: 0.968, rx: 0.145, rzFront: 0.101, rzBack: 0.102, zShift: 0.005 },
  { y: 1.022, rx: 0.127, rzFront: 0.093, rzBack: 0.090, zShift: 0.010 },
  { y: 1.072, rx: 0.123, rzFront: 0.093, rzBack: 0.089, zShift: 0.006 },
  { y: 1.132, rx: 0.133, rzFront: 0.100, rzBack: 0.099, zShift: -0.001 },
  { y: 1.200, rx: 0.144, rzFront: 0.110, rzBack: 0.109, zShift: -0.006 },
  { y: 1.258, rx: 0.150, rzFront: 0.107, rzBack: 0.110, zShift: -0.009 },
  { y: 1.312, rx: 0.160, rzFront: 0.096, rzBack: 0.102, zShift: -0.010 },
  { y: 1.352, rx: 0.164, rzFront: 0.088, rzBack: 0.094, zShift: -0.010 },
  { y: 1.384, rx: 0.130, rzFront: 0.075, rzBack: 0.080, zShift: -0.009 },
  { y: 1.408, rx: 0.082, rzFront: 0.062, rzBack: 0.065, zShift: -0.007 },
  { y: 1.430, rx: 0.055, rzFront: 0.055, rzBack: 0.059, zShift: -0.005 },
  { y: 1.468, rx: 0.0475, rzFront: 0.049, rzBack: 0.052, zShift: -0.002 },
];

export function evaluateTorsoPoint(
  y: number,
  theta: number,
  extraOffset = 0,
  options: { includeClavicles?: boolean; clothFolds?: boolean } = {}
): { x: number; y: number; z: number } {
  const { p0, p1, p2, p3, t } = sampleStopCatmullRom(TORSO_PROFILE, y);
  const rx = catmullRom1D(p0.rx, p1.rx, p2.rx, p3.rx, t);
  const rzF = catmullRom1D(p0.rzFront, p1.rzFront, p2.rzFront, p3.rzFront, t);
  const rzB = catmullRom1D(p0.rzBack, p1.rzBack, p2.rzBack, p3.rzBack, t);
  const zShift = catmullRom1D(p0.zShift, p1.zShift, p2.zShift, p3.zShift, t);

  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const absS = Math.abs(s);

  const squareFactor =
    1.0 +
    0.052 *
      Math.pow(Math.sin(2 * theta), 2) *
      smoothstep(0.82, 1.04, y) *
      (1 - smoothstep(1.36, 1.43, y));

  const rz = c >= 0 ? rzF : rzB;
  let x = s * (rx * squareFactor + extraOffset);
  let z = zShift + c * (rz * squareFactor + extraOffset);
  const asym = Math.sin(theta) * gauss(y, 1.22, .27);
  x += .0021 * asym * Math.sin(y * 16.0);
  z += .0020 * asym * Math.cos(y * 11.0);

  const frontMask = Math.max(0, c);
  const backMask = Math.max(0, -c);

  // Chest/bust/sternum/scapulae sculpting
  z += applyChestSculpt(y, absS, frontMask, backMask, Boolean(options.clothFolds));

  // Belly/abdomen/lumbar/hips/glutes sculpting
  z += applyBellySculpt(y, absS, frontMask, backMask, !options.clothFolds);

  // Clavicles, suprasternal notch & neck SCM tendons
  if (options.includeClavicles !== false) {
    const neckDelta = applyNeckSculpt(y, s, absS, frontMask);
    x += neckDelta.dx;
    z += neckDelta.dz;
  }

  // Smooth trapezius-to-deltoid slope blending naturally into upper arms
  const shoulderShelf = gauss(y, 1.338, 0.058) * Math.pow(absS, 1.65);
  x += Math.sign(s) * 0.011 * shoulderShelf;

  // Subtle rounded lateral hip fullness / iliac crest transition
  const hipCurve = gauss(y, 0.875, 0.062) * Math.pow(absS, 1.5);
  x += Math.sign(s) * 0.007 * hipCurve;

  // Natural horizontal cotton tension creases across waist/stomach for ribbed tank top
  if (options.clothFolds) {
    const w1 =
      Math.sin(y * 125 + Math.sin(theta * 2) * 0.9) *
      0.0026 *
      gauss(y, 1.06, 0.055) *
      (0.4 + 0.6 * frontMask);
    const w2 =
      Math.sin(y * 185 - Math.cos(theta) * 1.1) *
      0.0018 *
      gauss(y, 1.095, 0.045) *
      (0.3 + 0.7 * frontMask);
    const w3 =
      Math.sin(y * 140 + theta * 2) *
      0.0016 *
      gauss(y, 0.985, 0.032) *
      Math.pow(frontMask, 1.1);
    const bridge = gauss(y, 1.21, 0.055) * gauss(absS, 0, 0.24) * frontMask * 0.0075;
    const underbustDrape = gauss(y, 1.145, 0.032) * frontMask * 0.0045;
    const hemFlare = Math.exp(-Math.pow((y - ANATOMY.tankHemY) / 0.012, 2)) * 0.0022;
    const radPush = w1 + w2 + w3 + hemFlare;
    const rLen = Math.hypot(x, z - zShift) || 1;
    x += (x / rLen) * radPush;
    z += ((z - zShift) / rLen) * radPush + bridge + underbustDrape;
  }

  return { x, y, z };
}
