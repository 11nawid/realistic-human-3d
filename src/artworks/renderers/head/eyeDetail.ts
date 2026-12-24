import { ramp } from '../skin/anatomy.ts';

const bell = (x: number) => Math.exp(-x * x);

// Local relief around the current lid opening, in head units. Neither
// fold displaces either canthus or contributes to the closure rail.
export function lidRelief(t: number, d: number, lower: boolean, side: number, open: number, closure: number, brow: number) {
  const roll = Math.sqrt(Math.max(0, 1 - t * t));
  const medial = ramp(-0.99, -0.73, t);
  const lateral = ramp(1, 0.77, t);
  const span = medial * lateral * roll;
  const phase = t * 5.1 + side * 1.6;
  const crease = (lower ? 0.116 : 0.154) + (lower ? 0.031 : 0.078) * roll + 0.027 * t +
    0.013 * Math.sin(phase) + (side ? 0.011 : -0.005) - 0.24 * brow;
  const offset = crease + (lower ? -0.019 : 0.052) * closure;
  const primary = bell((d - offset) / ((lower ? 0.034 : 0.040) + 0.008 * Math.cos(phase)));
  const secondary = bell((d - offset - 0.052 - 0.014 * Math.sin(phase)) / 0.024);
  const upperOil = (0.84 + 0.16 * Math.sin(phase * 0.81)) * (1 - 0.88 * closure);
  const lowerGather = (0.53 + 0.47 * open + 0.24 * closure);
  return span * (lower
    ? (0.008 * primary + 0.0038 * secondary * ramp(0.12, 0.77, t)) * lowerGather
    : ((0.033 + 0.005 * Math.sin(phase + 0.8)) * primary + 0.0067 * secondary * ramp(-0.52, 0.82, t)) * upperOil);
}

// The plica and caruncle emerge together, but only within the visible
// aperture, and never ride ahead of the optical axis.
export function canthusRelief(t: number, f: number, gap: number, side: number) {
  const drop = side ? 0.025 : -0.012;
  const cut = ramp(0, 0.21, Math.min(f, 1 - f)) * ramp(-1, -0.95, t) * ramp(0, 0.087, gap);
  const caruncle = bell((t + 0.888 + drop + 0.012 * (f - 0.48)) / 0.104) * bell((f - 0.52 - drop) / 0.37);
  const plica = bell((t + 0.79 + drop - 0.029 * Math.sin(Math.PI * f)) / 0.039) * bell((f - 0.57) / 0.43);
  const pad = bell((t - 0.94) / 0.069) * bell((f - 0.51) / 0.35);
  return { caruncle, plica, lift: cut * ((0.067 + 0.006 * Math.sin(f * 17 + side)) * caruncle + 0.030 * plica + 0.011 * pad) };
}

export function tearFilmAfterBlink(elapsed: number) {
  return 0.87 + 0.13 * Math.exp(-Math.max(0, elapsed) / 2.9);
}
