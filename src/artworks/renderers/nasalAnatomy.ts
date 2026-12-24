import { clamp, smoothstep } from '../math.ts';

type Strip = readonly [number, number, number, number, number, number, number];
type Field = { index: number; x: number; y: number; z: number };

// x/y centers and radii, then displacement at full activation.
// Spans are in portrait coordinates (positive y is down, positive z is forward).
const muscles: readonly (readonly Strip[])[] = [
  [[0, 0.03, 0.45, 0.48, 0, 0.023, 0.008]], // procerus, across the midline
  [[0.44, 1.21, 0.54, 0.73, -0.028, 0.008, -0.019],
   [0.49, 1.90, 0.40, 0.28, -0.039, 0.008, -0.012]], // transverse nasalis
  [[0.75, 1.98, 0.43, 0.33, 0.035, 0.012, 0.021]], // alar nasalis / posterior dilator
  [[0, 2.00, 0.34, 0.50, 0, 0.045, -0.010],
   [0.36, 2.13, 0.27, 0.28, 0.015, 0.015, 0.008]], // depressor septi
  [[0.67, 1.68, 0.39, 0.65, 0.010, -0.020, 0.011],
   [0.77, 2.05, 0.37, 0.47, 0.012, -0.043, 0.019]], // LLSAN
  [[0.48, 1.93, 0.32, 0.23, 0.018, -0.018, 0.019]], // anterior dilator
  [[0.36, 2.02, 0.29, 0.24, -0.016, -0.008, -0.008]], // minor compressor
  [[0.47, 0.53, 0.34, 0.61, -0.010, -0.009, -0.004]], // anomalus nasi, optional
];
const falloff = (r: number) => r >= 1 ? 0 : (1 - r) ** 3;
const gain = (n: number) => clamp(n, 0, 1);

export function nasalActivation(
  breath: number, jaw: number, brow: number, rootContact: number,
  scrape: number, leftPinch: number, rightPinch: number, cheeks: number[], probe: number,
) {
  const inhale = gain(0.20 + 1.25 * breath) * (1 - 0.65 * probe);
  return [-1, 1].flatMap((side, i) => {
    const pinch = i ? rightPinch : leftPinch;
    const cheek = gain(5 * Math.abs(cheeks[1 - i]));
    return [
      gain(0.76 * rootContact + 4 * Math.max(0, -brow) + 0.24 * (leftPinch + rightPinch)),
      gain(1.18 * pinch + 0.36 * scrape),
      gain(inhale * (i ? 0.91 : 1.06) + 0.17 * cheek),
      gain(0.61 * jaw + 0.06 * inhale),
      gain(0.84 * cheek + 0.34 * pinch),
      gain(0.69 * inhale + 0.20 * cheek),
      gain(0.82 * pinch + 0.15 * scrape),
      gain((side === -1 ? 0.44 : 0.22) * (rootContact + 0.34 * scrape)),
    ];
  });
}

// Cached once for each grid node, rather than evaluating every muscle per pixel/frame.
export function nasalInfluence(x: number, y: number): Field[] {
  if (Math.abs(x) > 1.33 || y < -0.61 || y > 2.58) return [];
  const boundary = smoothstep(-0.61, -0.31, y) * smoothstep(2.61, 2.26, y) *
    smoothstep(1.32, 0.96, Math.abs(x));
  const fields: Field[] = [];
  [-1, 1].forEach((side, half) => {
    muscles.forEach((strips, muscle) => {
      let dx = 0, dy = 0, dz = 0;
      for (const [cx, cy, rx, ry, hx, hy, hz] of strips) {
        const m = boundary * falloff(((x - cx * side) / rx) ** 2 + ((y - cy) / ry) ** 2);
        dx += m * hx * side; dy += m * hy; dz += m * hz;
      }
      if (muscle === 0) {
        // The skin gathers into a shallow break, not a ridge moving the bone.
        const wrinkle = Math.exp(-((x / 0.36) ** 2)) * Math.exp(-(((y - 0.17) / 0.14) ** 2)) *
          (0.009 * Math.sin(53 * (y - 0.10 + x * x * 0.11)) - 0.003);
        dz = (dz + wrinkle) * 0.5; dy *= 0.5;
      }
      if (dx || dy || dz) fields.push({index: half * muscles.length + muscle, x: dx, y: dy, z: dz});
    });
  });
  return fields;
}

export function upperLipTension(activation: number[]): [number, number] {
  return [activation[4] - 0.24 * activation[3], activation[12] - 0.24 * activation[11]];
}
