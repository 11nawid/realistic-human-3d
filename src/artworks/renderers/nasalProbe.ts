// Orthographic, local-space vestibular contact proxy. Lengths are renderer
// units, not measurements of a real airway. The probe has a rigid axis and a
// rounded tip; compliance is reserved for shading and surface deformation.
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const unit = (x: number) => clamp(x, 0, 1);
function smooth(a: number, b: number, x: number) {
  const t = unit((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
// Shared portrait coordinates for the 2D aperture and 3D picking surface.
export const nostrilWidth = (side: number) => 0.194 - side * 0.011;
export const nostrilCenterX = (side: number) => 0.473 + side * 0.018;
export function nostrilAxis(x: number) {
  const sign = x < 0 ? -1 : 1;
  const u = (Math.abs(x) - nostrilCenterX(sign)) / nostrilWidth(sign);
  const t = clamp(u, -1.3, 1.3);
  const center = 2.029 + 0.012 * sign - (0.033 - 0.008 * sign) * t + (0.038 + 0.005 * sign) * t * t;
  const radius = 0.089 + 0.011 * Math.tanh(1.8 * t) + sign * 0.008;
  return { u, center, radius };
}

export function nasalProbeRadius(distanceFromTip: number) {
  return 0.039 + 0.016 * Math.exp(-(((distanceFromTip - 0.030) / 0.068) ** 2)) +
    0.034 * smooth(0.145, 0.30, distanceFromTip);
}
const normals = Array.from({length: 24}, (_, i) => {
  const theta = i * Math.PI / 12;
  return [Math.cos(theta), Math.sin(theta)] as const;
});
export function nasalProbeRig(side: number, aim: number, height: number) {
  const a = clamp(aim, -0.65, 0.65), b = clamp(height, -0.70, 0.70);
  return {
    side, aim: a, height: b,
    x: 0.073 * a, y: 0.034 * b,
    slopeX: -0.244 - 0.139 * a, slopeY: -0.72 - 0.071 * b,
    back: 0.484 + 0.012 * side,
  };
}
type Rig = ReturnType<typeof nasalProbeRig>;

// Cross sections shared by the contact solver and the rendered lumen.
export function vestibularSection(side: number, z: number) {
  const widening = smooth(0, 0.19, z);
  const narrowing = smooth(0.21, 0.48, z);
  return {
    rx: 0.208 + 0.028 * widening - 0.169 * narrowing - 0.006 * side,
    ry: 0.088 + 0.052 * widening - 0.066 * narrowing + 0.006 * side,
    cx: -0.209 * z - 0.085 * z * z + 0.010 * widening,
    cy: -0.64 * z - 0.053 * z * z + 0.010 * widening,
  };
}

// Oblique basis aligned with the alar sill. All three coordinates use
// the same mapping for the shaft, its swept cross section and lining.
export function vestibularPoint(side: number, x: number, y: number, depth: number) {
  // Taper the medial end and turn up under the lateral cartilage.
  // The same smooth warp carries both the tool and its clearance envelope.
  const lip = 1 - smooth(0, 0.17, Math.abs(depth));
  const sill = y * (1 + 0.68 * x * lip);
  return [side * (0.488 + 0.011 * side + 0.905 * x),
    2.051 + 0.007 * side + (0.606 + 0.364 * (1 - lip)) * sill - 0.152 * x + 0.78 * x * x,
    4.09 - 0.79 * x - 1.39 * sill - 1.95 * depth] as const;
}

export function nasalProbeClearance(rig: Rig, travel: number) {
  // Compare the shaft disk against half-space supports of each curved slice.
  // A rear stop ends the vestibule proxy before the nasal passage.
  let gap = rig.back - travel - 0.021, nx = 0, ny = 0, depth = travel;
  let rear = true;
  const samples = Math.max(1, Math.ceil(travel / 0.014));
  for (let s = 0; s <= samples; s++) {
    const z = travel * s / samples;
    const {rx, ry, cx, cy} = vestibularSection(rig.side, z);
    const x = rig.x + rig.slopeX * z - cx;
    const y = rig.y + rig.slopeY * z - cy;
    const body = nasalProbeRadius(travel - z);
    // Include a small margin for curvature between adjacent sampled slices.
    for (const [i, j] of normals) {
      const support = Math.hypot(rx * i, ry * j) - (i * x + j * y) - body - 0.003;
      if (support < gap) {
        gap = support; nx = i; ny = j; depth = z; rear = false;
      }
    }
  }
  return { gap, nx, ny, depth, rear };
}

export function nasalProbeLimit(rig: Rig) {
  let safe = 0;
  // Find the first obstruction, not merely a legal end position after it.
  for (let trial = 0.006; trial <= rig.back; trial += 0.006) {
    if (nasalProbeClearance(rig, trial).gap < 0) {
      let blocked = trial;
      for (let i = 0; i < 9; i++) {
        const cx = (safe + blocked) * 0.5;
        if (nasalProbeClearance(rig, cx).gap >= 0) safe = cx;
        else blocked = cx;
      }
      return safe;
    }
    safe = trial;
  }
  return safe;
}

export function nasalProbeStep(rig: Rig, limit: number, previous: number, demand: number, dt: number) {
  const wanted = unit(demand) * limit;
  const insert = wanted >= previous;
  const near = nasalProbeClearance(rig, previous);
  const resistance = smooth(0.035, 0.001, near.gap);
  const drag = insert ? 14 / (1 + 1.8 * resistance) : 19;
  let next = clamp(previous + (wanted - previous) * (1 - Math.exp(-dt * drag)), 0, limit);
  if (Math.abs(wanted - next) < 0.00065) next = wanted;
  const touch = nasalProbeClearance(rig, next);
  const preload = smooth(0.032, 0.0012, touch.gap);
  const pressure = smooth(0.015, 0.090, next) * preload *
    (0.54 + 0.34 * unit((wanted - next) / 0.055) + 0.12 * unit(demand - 1));
  return { next, touch, pressure };
}
