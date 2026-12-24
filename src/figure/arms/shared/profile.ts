import { ANATOMY } from '../../core/dimensions';
import { catmullRom1D, gauss, sampleStopCatmullRom } from '../../core/math';

interface ArmStop {
  y: number; // distance s down arm (stored as y to reuse sampleStopCatmullRom)
  rx: number;
  rz: number;
  xBias: number;
  zBias: number;
}

const ARM_PROFILE: ArmStop[] = [
  { y: -0.052, rx: 0.008, rz: 0.010, xBias: -0.064, zBias: -0.006 },
  { y: -0.038, rx: 0.022, rz: 0.024, xBias: -0.044, zBias: -0.004 },
  { y: -0.022, rx: 0.034, rz: 0.035, xBias: -0.026, zBias: -0.002 },
  { y: -0.006, rx: 0.043, rz: 0.045, xBias: -0.007, zBias: 0.000 },
  { y: 0.018, rx: 0.046, rz: 0.046, xBias: -0.003, zBias: 0.000 },
  { y: 0.056, rx: 0.044, rz: 0.045, xBias: -0.001, zBias: 0.001 },
  { y: 0.142, rx: 0.039, rz: 0.041, xBias: 0.001, zBias: 0.002 },
  { y: 0.242, rx: 0.035, rz: 0.036, xBias: 0.000, zBias: 0.000 },
  { y: 0.278, rx: 0.034, rz: 0.034, xBias: 0.000, zBias: -0.002 },
  { y: 0.335, rx: 0.036, rz: 0.036, xBias: 0.002, zBias: 0.002 },
  { y: 0.425, rx: 0.029, rz: 0.027, xBias: 0.000, zBias: 0.001 },
  { y: 0.495, rx: 0.0235, rz: 0.0185, xBias: 0.000, zBias: 0.000 },
  { y: 0.520, rx: 0.024, rz: 0.017, xBias: 0.000, zBias: 0.000 },
  { y: 0.532, rx: 0.0232, rz: 0.0162, xBias: 0.000, zBias: 0.000 },
];

export function evaluateArmPoint(
  s: number,
  theta: number,
  side: 1 | -1
): { x: number; y: number; z: number } {
  const { p0, p1, p2, p3, t } = sampleStopCatmullRom(ARM_PROFILE, s);
  const rx = catmullRom1D(p0.rx, p1.rx, p2.rx, p3.rx, t);
  const rz = catmullRom1D(p0.rz, p1.rz, p2.rz, p3.rz, t);
  const xBias = catmullRom1D(p0.xBias, p1.xBias, p2.xBias, p3.xBias, t) * side;
  const zBias = catmullRom1D(p0.zBias, p1.zBias, p2.zBias, p3.zBias, t);

  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);

  let lx = sinT * rx + xBias;
  let lz = cosT * rz + zBias;

  const backMask = Math.max(0, -cosT);
  const frontMask = Math.max(0, cosT);
  const elbowBack = gauss(s, ANATOMY.upperArmLen, 0.024) * Math.pow(backMask, 1.45);
  lz -= 0.0055 * elbowBack;
  const elbowFront = gauss(s, ANATOMY.upperArmLen + 0.008, 0.020) * frontMask;
  lz -= 0.0028 * elbowFront;

  const outerMask = Math.max(0, sinT * side);
  const deltoid = gauss(s, 0.026, 0.052) * outerMask;
  lx += side * 0.0038 * deltoid;

  // Bicep, tricep & brachioradialis micro contour
  const bicep = gauss(s, 0.148, 0.058) * frontMask;
  lz += 0.0028 * bicep;
  const tricep = gauss(s, 0.142, 0.054) * backMask;
  lz -= 0.0026 * tricep;
  const brachio = gauss(s, 0.315, 0.050) * outerMask * (0.4 + 0.6 * frontMask);
  lx += side * 0.0024 * brachio;

  const styloid = gauss(s, 0.502, 0.012) * Math.max(0, -sinT * side);
  lx -= side * 0.0024 * styloid;

  return { x: lx, y: -s, z: lz };
}
