import { ramp } from '../skin/anatomy.ts';

const bell = (x: number) => Math.exp(-x * x);

// The current eye, nostril, and lip pockets are not part of the sculpt.
// Blend in their neighboring tissue instead of moving attachment points.
export function tissueOutsideFeatures(u: number, v: number) {
  const a = Math.abs(u);
  const orbital = ramp(0.89, 1.53, Math.hypot((a - 2.01) / 1.15, (v + 0.32) / 0.96));
  const nose = 1 - ramp(1.92, 0.99, a) * ramp(-1.11, -0.45, v) * ramp(3.13, 2.37, v);
  const mouth = ramp(0.87, 1.40, Math.hypot(a / 1.68, (v - 3.57) / 0.62));
  return orbital * nose * mouth;
}

export function cheekCompartments(u: number, v: number) {
  const a = Math.abs(u), side = Math.tanh(1.4 * u);
  const pad = v - 0.057 * side;
  const zygoma = bell((a - 2.66) / 0.83) * bell((v - 1.27 + 0.38 * (a - 2.65)) / 0.59);
  const malar = bell((a - 2.07 + 0.09 * side) / 1.16) * bell((pad - 1.54 + 0.20 * (a - 2.07)) / 0.93);
  const tearTrough = bell((a - 1.31) / 0.66) * bell((v - 0.93 + 0.14 * (a - 1.75)) / 0.33);
  const buccal = bell((a - 2.25) / 0.96) * bell((pad - 2.93 - 0.19 * (a - 2.25)) / 1.15);
  const masseter = bell((a - 3.16 + 0.25 * (v - 2.75)) / 0.61) * bell((v - 3.20) / 0.98);
  const tether = bell((a - 2.74) / 0.55) * bell((v - 2.37 + 0.21 * (a - 2.74)) / 0.72);
  const modiolus = bell((a - 1.67) / 0.56) * bell((v - 3.57) / 0.46);
  const chin = bell(a / 0.86) * bell((v - 4.98) / 0.51);
  const fold = bell(a / 0.92) * bell((v - 4.34 + 0.08 * a * a) / 0.28);
  return { zygoma, malar, tearTrough, buccal, masseter, tether, modiolus, chin, fold, side };
}

// A low-amplitude layer correction over the existing control cage.
// Bone, muscle, and fat contribute at different locations and depths.
export function facialTissueRelief(u: number, v: number, rail: number) {
  const c = cheekCompartments(u, v);
  const a = Math.abs(u);
  const reserve = tissueOutsideFeatures(u, v);
  const support = ramp(4.74, 2.8, rail);
  const lower = ramp(3.53, 4.30, v) * ramp(5.62, 5.02, v);
  // Paired frontal eminences overlap smoothly at the sagittal plane;
  // a single abs(u) lobe would put a crease down the forehead.
  const frontal = (0.53 * bell((u - 0.91) / 1.28) + 0.47 * bell((u + 0.87) / 1.31)) *
    bell((v + 3.16 + 0.045 * c.side) / 1.19);
  const foreheadTurn = bell((a - 2.78) / 0.83) * bell((v + 2.63) / 0.99);
  const temple = bell((rail - 3.62) / 0.79) * bell((v + 1.04 + 0.18 * (rail - 3.55)) / 1.14);
  const fat = Math.min(1, 0.52 * c.malar + 0.64 * c.buccal);
  // Carry the front of the buccal pad into the upper-lip plane.
  // The steep mouth-attachment mask otherwise cuts a ledge into
  // the full cheek relief on each side of the philtrum.
  const upperShoulder = bell((a - 1.54) / 0.69) * bell((v - 3.07) / 0.71);
  const cheekRelief = 0.118 * c.buccal * (1 - 0.70 * upperShoulder);
  const mouthNode = 0.037 * c.modiolus * (1 - 0.63 * upperShoulder);
  const envelope = ramp(-5.95, -4.72, v) * ramp(6.02, 5.40, v) * ramp(5.39, 4.70, rail);
  const dx = reserve * envelope * c.side * (
    0.023 * c.zygoma + 0.019 * c.malar - 0.111 * temple +
    0.044 * c.masseter - 0.082 * lower * ramp(1.18, 2.42, a)
  );
  const dz = reserve * envelope * (
    support * (0.059 * c.zygoma + (0.133 + 0.015 * c.side) * c.malar - 0.019 * c.tearTrough -
    0.019 * c.tether + cheekRelief + 0.084 * c.chin - 0.035 * c.fold + mouthNode) +
    0.074 * c.masseter + 0.101 * frontal - 0.076 * foreheadTurn - 0.076 * temple
  );
  return { dx, dz, fat, reserve, temple, thickness: envelope * reserve * support *
    (0.09 + 0.15 * fat + 0.10 * c.malar - 0.045 * c.zygoma + 0.035 * c.chin) };
}
