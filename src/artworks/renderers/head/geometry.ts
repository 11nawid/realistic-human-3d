import { ramp } from '../skin/anatomy.ts';
import { facialTissueRelief } from './softTissue.ts';

type Point = [number, number, number];

// A control cage in head space (one unit ~20 mm). Each course has separate
// trajectories down the face, over the temporal plane and down the occiput.
// d1..d3 are setbacks at the inner, malar and outer facial rails. The last
// courses turn under the jaw, so these are not horizontal slices of a solid.
type Course = [
  frontY: number,
  frontZ: number,
  width: number,
  d1: number,
  d2: number,
  d3: number,
  sideY: number,
  sideZ: number,
  backY: number,
  backZ: number,
];
// prettier-ignore
const cage: Course[] = [
  [-5.37,-1.41,0,    0,    0,    0,   -5.37,-1.41,-5.37,-1.41],
  [-5.31,-0.18,1.00, 0.10, 0.38, 0.74,-5.30,-1.42,-5.29,-2.48],
  [-5.12, 0.97,1.98, 0.17, 0.66, 1.33,-5.03,-1.46,-5.06,-3.55],
  [-4.78, 2.02,2.72, 0.22, 0.85, 1.81,-4.59,-1.54,-4.54,-4.34],
  [-4.17, 2.84,3.17, 0.26, 1.04, 2.16,-3.94,-1.60,-3.77,-4.78],
  [-3.42, 3.29,3.52, 0.26, 1.05, 2.24,-3.24,-1.64,-3.00,-5.01],
  [-2.52, 3.57,3.68, 0.23, 1.00, 2.16,-2.44,-1.66,-2.28,-5.15],
  [-1.72, 3.71,3.67, 0.20, 0.94, 2.12,-1.72,-1.58,-1.65,-5.27],
  [-1.15, 3.72,3.61, 0.20, 0.94, 2.14,-1.12,-1.50,-1.08,-5.35],
  [-0.76, 3.67,3.54, 0.18, 0.92, 2.14,-0.73,-1.44,-0.64,-5.37],
  [-0.34, 3.51,3.51, 0.24, 0.96, 2.08,-0.30,-1.37,-0.14,-5.34],
  [ 0.00, 3.37,3.51, 0.26, 1.00, 1.97, 0.04,-1.29, 0.28,-5.23],
  [ 0.39, 3.33,3.53, 0.24, 0.91, 1.88, 0.44,-1.20, 0.69,-5.06],
  [ 0.85, 3.35,3.52, 0.21, 0.82, 1.75, 0.89,-1.11, 1.09,-4.83],
  [ 1.32, 3.40,3.51, 0.23, 0.83, 1.73, 1.36,-1.03, 1.46,-4.56],
  [ 1.78, 3.47,3.47, 0.28, 0.91, 1.79, 1.79,-0.98, 1.81,-4.22],
  [ 2.19, 3.54,3.39, 0.34, 0.98, 1.82, 2.18,-0.97, 2.10,-3.79],
  [ 2.53, 3.60,3.29, 0.38, 1.09, 1.92, 2.53,-0.98, 2.33,-3.31],
  [ 2.91, 3.67,3.18, 0.39, 1.13, 1.98, 2.87,-1.01, 2.54,-2.86],
  [ 3.30, 3.64,3.05, 0.38, 1.11, 1.98, 3.21,-1.00, 2.74,-2.47],
  [ 3.67, 3.52,3.01, 0.32, 0.98, 1.81, 3.64,-0.90, 2.95,-2.12],
  [ 4.05, 3.49,2.91, 0.29, 0.91, 1.68, 4.03,-0.70, 3.21,-1.79],
  [ 4.36, 3.48,2.77, 0.27, 0.84, 1.51, 4.38,-0.33, 3.56,-1.46],
  [ 4.70, 3.53,2.46, 0.24, 0.77, 1.33, 4.69, 0.14, 3.94,-1.02],
  [ 5.00, 3.52,2.08, 0.20, 0.66, 1.14, 4.99, 0.68, 4.33,-0.45],
  [ 5.29, 3.38,1.64, 0.17, 0.51, 0.91, 5.23, 1.22, 4.69, 0.18],
  [ 5.48, 3.16,1.18, 0.12, 0.36, 0.65, 5.36, 1.85, 5.00, 1.03],
  [ 5.55, 2.92,0.69, 0.06, 0.18, 0.34, 5.45, 2.35, 5.35, 1.88],
  [ 5.58, 2.54,0,    0,    0,    0,    5.58, 2.54, 5.58, 2.54],
];
export const headTop = cage[0][0];
export const headBottom = cage.at(-1)![0];
export const headPivot = { y: 0.05, z: -0.38 };
export const headStrides = 16;
export const rings = 196,
  sides = 240;
const g = (x: number) => Math.exp(-x * x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function spline(a: number, b: number, c: number, d: number, t: number) {
  const u = 1 - t;
  return (
    (u * u * u * a + (4 - 6 * t * t + 3 * t * t * t) * b + (4 - 6 * u * u + 3 * u * u * u) * c + t * t * t * d) / 6
  );
}

// Cubic B-splines in both directions. Reflect the opposite meridian across
// the poles so the cap tangents are horizontal and all rails end together.
function rails(row: number): Point[] {
  const v = (row * (cage.length - 1)) / rings;
  const k = Math.floor(v);
  const [y, f, w, d1, d2, d3, sy, s, by, b] = cage[k].map((_, j) => {
    const height = j === 0 || j === 6 || j === 8;
    const last = cage.length - 1;
    function control(i: number) {
      if (i < 0) return height ? cage[1][j] : 2 * cage[0][j] - cage[1][j];
      if (i > last) return height ? cage[last - 1][j] : 2 * cage[last][j] - cage[last - 1][j];
      if (height && i === 0) return 1.5 * headTop - 0.5 * cage[1][j];
      if (height && i === last) return 1.5 * headBottom - 0.5 * cage[last - 1][j];
      return cage[i][j];
    }
    return spline(control(k - 1), control(k), control(k + 1), control(k + 2), v - k);
  });
  return [
    [0, y, f + d1 * 0.5],
    [w * 0.414, y, f - d1],
    [w * 0.731, y, f - d2],
    [w * 0.917, mix(y, sy, 0.22), f - d3],
    [w * 0.996, mix(y, sy, 0.68), mix(f - d3, s, 0.47)],
    [w * 1.012, sy, s],
    [w * 0.947, mix(sy, by, 0.48), mix(s, b, 0.46)],
    [w * 0.735, mix(sy, by, 0.85), mix(s, b, 0.79)],
    [w * 0.405, by, mix(s, b, 0.961)],
    [0, by, b + 0.0195 * (b - s)],
  ];
}

function sample(rail: Point[], t: number): Point {
  const k = Math.min(8, Math.floor(t));
  function coord(i: number, j: number) {
    return i < 0 || i > 9 ? rail[i < 0 ? 1 : 8][j] * (j === 0 ? -1 : 1) : rail[i][j];
  }
  const get = (j: number) => spline(coord(k - 1, j), coord(k, j), coord(k + 1, j), coord(k + 2, j), t - k);
  return [get(0), get(1), get(2)];
}

// Keep material landmarks in the original animation rig's coordinate system.
// The same UVs are interpolated by both renderers and the pointer picker.
export function faceCoordinates(x: number, y: number) {
  const u = x / (0.803 + 0.049 * ramp(0.45, 1.75, y) - 0.028 * ramp(2.32, 3.1, y));
  const v = y / (0.862 + 0.111 * ramp(0.18, 1.91, y) - 0.034 * ramp(2.38, 3.3, y) + 0.053 * ramp(4.08, 5.54, y));
  return [u, v] as const;
}

// Dorsum, supratip, lobule and columella in sagittal section. Width controls
// the turn into the medial orbit and the widening of the tip cartilages.
// prettier-ignore
const nose = [
  [-0.94,0,0.63],[-0.50,0.065,0.55],[-0.18,0.14,0.49],[0.16,0.26,0.47],
  [0.69,0.532,0.505],[1.06,0.721,0.52],[1.31,0.871,0.563],[1.52,1.015,0.613],
  [1.68,1.091,0.646],[1.79,1.109,0.639],[1.93,1.049,0.581],[2.07,0.866,0.441],
  [2.19,0.598,0.333],[2.32,0.276,0.29],[2.47,0.081,0.35],[2.82,0.026,0.49],[3.13,0,0.51],
];
function nasalProfile(y: number, column: number) {
  let i = 1;
  while (i < nose.length - 1 && nose[i][0] < y) i++;
  const p = nose[i - 1],
    q = nose[i],
    l = nose[i - 2] ?? p,
    r = nose[i + 1] ?? q;
  const span = q[0] - p[0],
    t = (y - p[0]) / span;
  return (
    mix(p[column], q[column], t * t * (3 - 2 * t)) +
    span *
      t *
      (1 - t) *
      (((1 - t) * (q[column] - l[column])) / (q[0] - l[0]) - (t * (r[column] - p[column])) / (r[0] - p[0]))
  );
}

export function lipDepth(u: number, v: number, lift = 0, drop = 0) {
  const q = u / 1.59,
    span = Math.max(0, 1 - q * q),
    a = Math.abs(u);
  const upper = v - lift,
    lower = v - drop;
  return (
    span *
      (0.198 * g(a / 1.78) * g((upper - 3.26 - 0.34 * q * q) / 0.284) +
        0.051 * g((a - 0.34) / 0.218) * g((upper - 3.21) / 0.19) -
        0.036 *
          g(a / 1.23) *
          g((v - 3.555 - 0.036 * q - (lift + drop) * 0.5) / (0.099 + 0.37 * Math.max(0, drop - lift))) +
        0.238 * g(a / 1.58) * g((lower - 3.876 + 0.25 * q * q) / 0.311)) -
    0.04 * g((a - 1.48) / 0.25) * g((v - 3.68) / 0.19)
  );
}

function faceDepth(u: number, v: number, y: number) {
  const a = Math.abs(u),
    dx = a - 2.01,
    eyeY = v + 0.015 * Math.tanh(u);
  const hill = (cx: number, cy: number, rx: number, ry: number) => g((a - cx) / rx) * g((v - cy) / ry);
  const forehead = 0.044 * (hill(1.39, -2.63 + 0.035 * u, 1.27, 1.2) + hill(-1.39, -2.63, 1.27, 1.2));
  const side = Math.tanh(u * 1.7);
  const arch = -1.02 + 0.145 * dx * dx + 0.029 * side * g(dx / 0.87);
  const brow = 0.081 * hill(0, -0.94, 0.66, 0.58) +
    0.092 * hill(1.91, arch, 1.28, 0.59) + 0.026 * hill(1.28, arch + 0.24, 0.61, 0.43);
  // Layer the brow pad and orbital rim into the shell rather than cutting
  // a horizontal groove into it. The globe anchors stay where they were.
  const socket = -0.229 * hill(1.96, -0.11, 1.29, 0.86);
  const globe = 0.254 * g(dx / 1.12) * g(eyeY / 0.62);
  const lid = 0.025 * hill(1.66, 0.48 + 0.14 * dx, 0.89, 0.34);
  const rim = 0.092 * hill(2.98, -0.04, 0.56, 0.81) + 0.056 * hill(1.96, 0.77 - 0.11 * dx * dx, 1.23, 0.62);
  const malar =
    (0.061 + 0.013 * side) * hill(2.43, 1.57 - 0.18 * dx + 0.022 * side, 1.54, 1.24) + (0.085 - 0.009 * side) * hill(1.42, 1.64, 1.07, 1.26);
  const buccal = (0.124 + 0.011 * side) * hill(2.27, 2.44, 1.47, 1.63) - 0.019 * hill(1.04 + 0.46 * (v - 2.22), 2.61, 0.285, 0.62) + 0.022 * hill(2.78, 3.34 + 0.06 * side, 0.66, 0.97);
  let bridge = 0;
  if (y > nose[0][0] && y < nose.at(-1)![0]) {
    const width = nasalProfile(y, 2) * (1 + 0.032 * g((v - 1.15) / 0.72));
    const center = 0.018 * Math.sin(2.65 * v) + 0.012 * g((v - 1.58) / 0.48);
    bridge = nasalProfile(y, 1) * Math.exp(-(Math.abs((u - center) / width) ** 2.16));
    bridge += 0.021 * g((a - 0.46) / 0.34) * g((v - 0.99) / 0.79);
  }
  const wing =
    (0.392 + 0.015 * side) * hill(0.738, 1.988 + 0.012 * side, 0.324, 0.312) +
    0.049 * (hill(0.224, 1.809, 0.28, 0.271) + hill(-0.224, 1.809, 0.28, 0.271)) -
    0.058 * hill(1.069 - 0.85 * (v - 2.00) ** 2, 2.015, 0.126, 0.335) -
    0.029 * hill(0.864, 2.315, 0.291, 0.115);
  const philtrum =
    (0.023 + 0.002 * side) * hill(0.183 + 0.29 * (v - 2.57) + 0.018 * side, 2.81, 0.234, 0.36) -
    0.015 * hill(0.017, 2.77, 0.225, 0.32);
  // Orbicularis pad rolls into both cheeks; the outer volume is
  // wide and centers below the commissure rather than ridging its upper edge.
  const oralPad = 0.044 * hill(0, 3.33, 1.72, 0.81) +
    (0.036 + 0.003 * side) * hill(1.42, 3.58, 0.76, 0.70) -
    0.012 * hill(0, 4.32, 0.79, 0.24);
  const lips = lipDepth(u, v) + oralPad;

  const chin =
    0.017 * hill(0, 4.37, 1.12, 0.39) + (0.041 + 0.006 * side) * (hill(0.29, 4.97, 0.62, 0.49) + hill(-0.29, 4.97, 0.62, 0.49));
  return forehead + brow + socket + globe + lid + rim + malar + buccal + bridge + wing + philtrum + lips + chin;
}

// Use the actual incident triangles for shading, including both pole fans.
// Area weighting lets the tiny triangles near the axis contribute proportionally.
export function updateNormals(
  vertices: Float32Array,
  indices: Uint16Array | Uint32Array,
  start = 0,
  end = vertices.length,
) {
  const stride = headStrides;
  for (let i = start; i < end; i += stride) vertices[i + 3] = vertices[i + 4] = vertices[i + 5] = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * stride,
      b = indices[i + 1] * stride,
      c = indices[i + 2] * stride;
    const x = vertices[b] - vertices[a],
      y = vertices[b + 1] - vertices[a + 1],
      z = vertices[b + 2] - vertices[a + 2];
    const dx = vertices[c] - vertices[a],
      dy = vertices[c + 1] - vertices[a + 1],
      dz = vertices[c + 2] - vertices[a + 2];
    const nx = y * dz - z * dy,
      ny = z * dx - x * dz,
      nz = x * dy - y * dx;
    vertices[a + 3] += nx;
    vertices[a + 4] += ny;
    vertices[a + 5] += nz;
    vertices[b + 3] += nx;
    vertices[b + 4] += ny;
    vertices[b + 5] += nz;
    vertices[c + 3] += nx;
    vertices[c + 4] += ny;
    vertices[c + 5] += nz;
  }
  for (let i = start + 3; i < end; i += stride) {
    const x = vertices[i],
      y = vertices[i + 1],
      z = vertices[i + 2];
    const length = Math.sqrt(x * x + y * y + z * z);
    if (length < 1e-12) {
      vertices[i] = 0;
      vertices[i + 1] = 0;
      vertices[i + 2] = 1;
      continue;
    }
    vertices[i] /= length;
    vertices[i + 1] /= length;
    vertices[i + 2] /= length;
  }
}

export function headSurface() {
  const count = (rings - 1) * sides + 2;
  const vertices = new Float32Array(count * headStrides);
  const indices = new Uint16Array((count - 2) * 6);
  const at = (row: number, side: number) =>
    row === 0 ? 0 : row === rings ? count - 1 : 1 + (row - 1) * sides + (side % sides);
  for (let row = 1; row < rings; row++) {
    const rail = rails(row);
    for (let side = 0; side < sides; side++) {
      const sign = side > sides / 2 ? -1 : 1;
      const f = (2 * Math.min(side, sides - side)) / sides;
      // Allocate half the samples to the first three rails (lids, nares and lips).
      const t = 3.65 * f + 5.35 * f * f;
      let [x, y, z] = sample(rail, t);
      const facing = Math.cos((t * Math.PI) / 9);
      const temple = g((y + 0.47 + 0.13 * (t - 3.5)) / 1.05) * g((t - 3.62) / 0.91);
      const arch = g((y - 1.02 + 0.16 * (t - 3)) / 0.57) * g((t - 3.39) / 0.92);
      const masseter = g((y - 3.03) / 1.08) * g((t - 4.13) / 0.94);
      const mastoid = g((y - 2.06) / 0.53) * g((t - 5.81) / 0.59);
      const envelope = ramp(0, 1.52, x);
      x += envelope * (0.052 * arch - 0.074 * temple + 0.059 * masseter + 0.042 * mastoid);
      y += envelope * (0.2 * mastoid + 0.052 * masseter);
      // The jaw angle belongs to the side wall. Carrying this ridge onto
      // the floor of the mouth previously left two sharp inside corners.
      const gonion = g((y - 3.53) / 0.83) * g((t - 4.88) / 1.13);
      x += envelope * 0.045 * gonion;
      z += 0.22 * ramp(6.3, 8.7, t) * g((y + 0.72) / 2.05);
      // Parietal eminence behind the temples, narrowing anterior to the
      // coronal suture. The forehead recedes independently of the occiput.
      const vault = ramp(-0.38, -3.95, y);
      const occiput = ramp(4.35, 8.7, t);
      const base = ramp(1.64, 3.16, y) * ramp(5.5, 4.05, y);
      const ramus = g((t - 4.87) / 0.76) * g((y - 2.91) / 1.22);
      const jaw = ramp(1.02, 4.14, y) * ramp(5.57, 5.04, y);
      x *=
        1 -
        0.067 * vault -
        0.04 * g((t - 3) / 1.45) * g((y + 1.12) / 1.72) +
        0.066 * g((t - 5.76) / 1.54) * g((y + 2.16 + 0.09 * sign) / 1.35) -
        0.059 * jaw -
        0.057 * base * ramp(5.1, 8.1, t) +
        0.006 * sign * g((y - 1.46) / 2.82);
      z +=
        -0.115 * vault * ramp(4.78, 1.41, t) * ramp(headTop, -4.37, y) -
        0.076 * occiput * g((y - 0.16 + 0.09 * sign * envelope) / 1.29) +
        0.16 * g((y - 2.17) / 0.88) * occiput -
        0.125 * ramus -
        0.056 * ramp(3.55, 4.55, y) * ramp(headBottom, 4.90, y);
      y += 0.012 * sign * envelope * g((y - 2.84) / 1.73);
      // Fit the submental surface in physical transverse sections instead
      // of adding height by meridian. A single section spans both rami,
      // narrowing toward the symphysis and flattening at the chin pole.
      if (t > 4 && y > 1.5) {
        const join = ramp(3.93, 6.62, t) * ramp(1.35, 3.17, y);
        const span = 2.52 - 0.54 * z;
        const q = x / span;
        // The chin rests on a short, almost level submental plane.
        // Behind the angle the surface turns up under the mastoid.
        const floor = headBottom - 1.09 * (Math.hypot(1, (2.54 - z) / 1.39) - 1)
          + 0.36 * g((z - 0.65) / 1.72) * ramp(2.54, 1.08, z)
          - 0.418 * g((z + 2.16) / 1.12);
        const sling = 0.048 * g((x - 0.58 + 0.14 * z) / 0.54) * g((z - 0.54) / 1.33) * envelope;
        const pad = 0.073 * g((z + 0.73) / 1.17) * g((x - 1.41) / 0.81) * envelope;
        const edge = (0.179 * q * q + 0.161 * q ** 4) * ramp(2.66, 0.95, z);
        y = mix(y, floor + sling + pad - edge - 0.130 * x * x * ramp(0.58, 2.23, z), join);
      }
      // Carry the narrowing of the mandibular body through the bottom of
      // the chin. Apply it to physical sections after fitting the jaw floor
      // so the front and rear meridians share one continuous silhouette.
      const taper = ramp(1.74, 5.17, y);
      x *= 1 - 0.186 * taper * (0.81 + 0.19 * ramp(0.42, 2.39, x));
      // Carry one rounded mandibular arc from the chin to the angle in
      // front of the ear. Cheek tissue transitions over it into an
      // inset floor, instead of tapering into the neck as a single plane.
      const jawHeight = 3.52 + 0.40 * z - 0.105 * g((z + 1.15) / 0.77);
      const jawWall = ramp(0.90, 1.89, x) * ramp(-2.63, -1.70, z) * ramp(3.26, 2.54, z);
      const aboveAngle = y - jawHeight;
      const bodyRidge = g((aboveAngle + 0.17) / 0.82);
      const jawFloor = g((aboveAngle - 0.68) / 0.86);
      const ramusSupport = g((z + 0.58) / 1.28);
      // The mandibular margin has tissue thickness. The previous deeply
      // subtracted floor carved a continuous trench beneath the bone and
      // produced the dark chin-to-ear band even in untextured lighting.
      x += jawWall * ((0.125 + 0.055 * ramusSupport) * bodyRidge -
        0.038 * jawFloor);
      const chinTurn = ramp(4.20, 4.67, y) * ramp(5.57, 5.35, y) *
        g(x / 1.19) * ramp(0.88, 0.50, x) * ramp(2.48, 3.04, z);

      z -= 0.036 * chinTurn * g((y - 4.97) / 0.78);
      x *= sign;
      const [u, v] = faceCoordinates(x, y);
      const frontal = ramp(3.65, 2.19, t) * ramp(-4.65, -3.35, y) * ramp(5.52, 5.04, y);
      if (frontal > 0) {
        z += frontal * faceDepth(u, v, y);
      }
      const anatomy = t < 5.4 ? facialTissueRelief(u, v, t) : undefined;
      if (anatomy) {
        x += anatomy.dx;
        z += anatomy.dz;
      }
      const cheek = g((y - 2.62) / 1.09) * g((t - 2.77) / 1.43);
      const scalp = Math.min(1, ramp(-1.0, -3.2, y) + ramp(0.41, -0.69, facing) * ramp(3.5, 1.2, y));
      const softness = 0.18 + 0.24 * temple + 0.46 * cheek - 0.105 * scalp +
        (anatomy ? 0.14 * anatomy.fat * anatomy.reserve : 0);
      vertices.set([x, y, z, 0, 0, 0, facing, scalp, softness, temple, u, v], at(row, side) * headStrides);
    }
  }
  vertices.set([0, headTop, cage[0][1], 0, 0, 0, 0, 1, 0.075, 0, 0, -6], 0);
  vertices.set([0, headBottom, cage.at(-1)![1], 0, 0, 0, 0, 0, 0.22, 0, 0, 6], (count - 1) * headStrides);
  let j = 0;
  for (let side = 0; side < sides; side++) {
    indices.set([0, at(1, side + 1), at(1, side)], j);
    j += 3;
    for (let row = 1; row < rings - 1; row++) {
      const a = at(row, side),
        b = at(row, side + 1),
        c = at(row + 1, side),
        d = at(row + 1, side + 1);
      indices.set([a, b, c, b, d, c], j);
      j += 6;
    }
    indices.set([at(rings - 1, side), at(rings - 1, side + 1), count - 1], j);
    j += 3;
  }
  updateNormals(vertices, indices);
  return { vertices, indices };
}

export function faceCoverage(u: number, v: number, facing: number) {
  return ramp(-1.71, -1.36, v) * ramp(4.0, 3.18, Math.abs(u)) * ramp(5.45, 4.86, v) * ramp(0.26, 0.61, facing);
}
