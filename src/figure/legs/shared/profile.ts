import { ANATOMY } from '../../core/dimensions';
import { catmullRom1D, gauss, sampleStopCatmullRom, smoothstep } from '../../core/math';

interface LegStop {
  y: number;
  rx: number;
  rzFront: number;
  rzBack: number;
  xShift: number;
  zShift: number;
}

const LEG_PROFILE: LegStop[] = [
  { y: 0.014, rx: 0.029, rzFront: 0.044, rzBack: 0.056, xShift: 0.0, zShift: -0.004 },
  { y: 0.038, rx: 0.032, rzFront: 0.043, rzBack: 0.052, xShift: 0.0, zShift: -0.005 },
  { y: 0.068, rx: 0.033, rzFront: 0.037, rzBack: 0.045, xShift: 0.0, zShift: -0.006 },
  { y: 0.125, rx: 0.033, rzFront: 0.035, rzBack: 0.041, xShift: -0.001, zShift: -0.008 },
  { y: 0.215, rx: 0.043, rzFront: 0.042, rzBack: 0.053, xShift: 0.000, zShift: -0.009 },
  { y: 0.305, rx: 0.053, rzFront: 0.049, rzBack: 0.063, xShift: 0.002, zShift: -0.009 },
  { y: 0.382, rx: 0.050, rzFront: 0.049, rzBack: 0.055, xShift: 0.001, zShift: -0.005 },
  { y: 0.455, rx: 0.052, rzFront: 0.054, rzBack: 0.052, xShift: 0.000, zShift: 0.002 },
  { y: 0.545, rx: 0.061, rzFront: 0.063, rzBack: 0.062, xShift: 0.002, zShift: 0.004 },
  { y: 0.655, rx: 0.072, rzFront: 0.075, rzBack: 0.076, xShift: 0.005, zShift: 0.003 },
  { y: 0.748, rx: 0.078, rzFront: 0.081, rzBack: 0.086, xShift: 0.004, zShift: 0.000 },
  { y: 0.815, rx: 0.079, rzFront: 0.081, rzBack: 0.094, xShift: 0.002, zShift: -0.003 },
  { y: 0.855, rx: 0.075, rzFront: 0.076, rzBack: 0.088, xShift: -0.002, zShift: -0.005 },
  { y: 0.880, rx: 0.064, rzFront: 0.068, rzBack: 0.078, xShift: -0.006, zShift: -0.006 },
];

export function evaluateLegPoint(
  y: number,
  theta: number,
  side: 1 | -1,
  extraOffset = 0
): { x: number; y: number; z: number } {
  const { p0, p1, p2, p3, t } = sampleStopCatmullRom(LEG_PROFILE, y);
  const rx = catmullRom1D(p0.rx, p1.rx, p2.rx, p3.rx, t) + extraOffset;
  const rzF = catmullRom1D(p0.rzFront, p1.rzFront, p2.rzFront, p3.rzFront, t) + extraOffset;
  const rzB = catmullRom1D(p0.rzBack, p1.rzBack, p2.rzBack, p3.rzBack, t) + extraOffset;
  const xShift = catmullRom1D(p0.xShift, p1.xShift, p2.xShift, p3.xShift, t) * side;
  const zShift = catmullRom1D(p0.zShift, p1.zShift, p2.zShift, p3.zShift, t);

  const legAxisX =
    side *
    (0.094 +
      smoothstep(0.45, 0.78, y) * 0.006 -
      smoothstep(0.78, 0.88, y) * 0.008 -
      (1 - smoothstep(0.08, 0.45, y)) * 0.002);

  const s = Math.sin(theta) * side;
  const c = Math.cos(theta);
  const frontMask = Math.max(0, c);
  const backMask = Math.max(0, -c);

  const rz = c >= 0 ? rzF : rzB;
  let lx = Math.sin(theta) * rx;
  let lz = c * rz;

  // Knee: smooth natural patella, soft infrapatellar hollows & popliteal fossa
  const patella =
    gauss(y, ANATOMY.kneeY + 0.008, 0.032) *
    gauss(s, -0.05, 0.42) *
    Math.pow(frontMask, 1.35);
  lz += 0.0078 * patella;
  const infraHollow =
    gauss(y, ANATOMY.kneeY - 0.025, 0.020) *
    gauss(Math.abs(s), 0.56, 0.26) *
    frontMask;
  lz -= 0.0038 * infraHollow;
  const popliteal =
    gauss(y, ANATOMY.kneeY - 0.005, 0.034) *
    Math.pow(backMask, 1.45) *
    (1 - Math.abs(s) * 0.5);
  lz += 0.0068 * popliteal;

  // Calf: smoothly flowing medial/lateral gastrocnemius & Achilles tendon
  const medialCalf =
    gauss(y, 0.295, 0.078) * gauss(s, -0.45, 0.48) * Math.pow(backMask, 0.85);
  const lateralCalf =
    gauss(y, 0.322, 0.074) * gauss(s, 0.48, 0.46) * Math.pow(backMask, 0.85);
  lz -= 0.0078 * medialCalf + 0.0058 * lateralCalf;
  lx -= side * 0.0048 * medialCalf;
  lx += side * 0.0038 * lateralCalf;

  const shinMask = smoothstep(0.10, 0.16, y) * (1 - smoothstep(0.36, 0.43, y));
  const shinCrest = gauss(s, -0.08, 0.34) * shinMask * Math.pow(frontMask, 1.5);
  lz += 0.0036 * shinCrest;

  // Thigh: smooth quadriceps sweep, vastus medialis (VMO teardrop) & vastus lateralis contour
  const quadSweep = gauss(y, 0.64, 0.115) * frontMask * (1 - Math.abs(s) * 0.35);
  lz += 0.0045 * quadSweep;
  const vmo = gauss(y, 0.535, 0.062) * gauss(s, -0.46, 0.44) * frontMask;
  lz += 0.0058 * vmo;
  lx -= side * 0.0044 * vmo;
  const vlat = gauss(y, 0.61, 0.085) * gauss(s, 0.68, 0.42) * (0.4 + 0.6 * frontMask);
  lx += side * 0.0040 * vlat;

  const achilles =
    smoothstep(0.03, 0.07, y) *
    (1 - smoothstep(0.18, 0.25, y)) *
    gauss(s, 0, 0.24) *
    Math.pow(backMask, 1.5);
  lz -= 0.0050 * achilles;

  // Medial & lateral malleoli (subtle ankle bones)
  const medialAnkle = gauss(y, 0.078, 0.016) * gauss(s, -1.0, 0.36);
  const lateralAnkle = gauss(y, 0.065, 0.016) * gauss(s, 1.0, 0.36);
  lx -= side * 0.0052 * medialAnkle;
  lx += side * 0.0048 * lateralAnkle;

  return { x: legAxisX + xShift + lx, y, z: zShift + lz };
}
