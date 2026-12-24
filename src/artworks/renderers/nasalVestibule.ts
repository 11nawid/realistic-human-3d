// A projected vestibule for the frontal height-field renderer. The surface,
// optical depth, and aperture mask derive from the same local coordinates.
const limit = (x: number) => Math.min(1, Math.max(0, x));
function smooth(a: number, b: number, x: number) {
  const t = limit((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
const gaussian = (x: number) => Math.exp(-x * x);

export function vestibule(u: number, v: number, radius: number, side: number, grain: number) {
  const lower = smooth(-0.4, 0.86, v);
  const roof = 1 - lower;
  const opening = smooth(1.09, 0.84, radius);
  const blend = smooth(1.09 + 0.13 * lower, 0.72 - 0.15 * lower, radius);
  const hollow = smooth(1.12, 0.20, radius);
  const inner = smooth(0.80, 0.07, radius);
  const anteriorDepth = (0.141 - 0.063 * lower) * hollow;
  const rearDepth = (0.108 - 0.034 * lower + 0.009 * side) * inner;
  const pleat = 0.006 * gaussian((u + 0.19 + 0.12 * v) / 0.33) *
    gaussian((v - 0.42 + 0.15 * side) / 0.24) * opening;
  const recess = Math.max(0, anteriorDepth + rearDepth - pleat);
  // The roof blocks the key light; indirect fill reaches the sill and side.
  // Deeper surfaces receive progressively less of that indirect light.
  const visibility = Math.exp(-7.2 * recess);
  const innerLight = 13 + 18 * visibility + 7 * gaussian((u - 0.58) / 0.43);
  const floorY = 0.58 + 0.11 * (u + 0.16) ** 2 - 0.19 * u + 0.026 * side;
  const floor = (62 + 6 * side) * lower * (0.38 + 0.62 * visibility) *
    gaussian((v - floorY) / 0.62);
  const sideLight = 17 * smooth(-0.12, 0.93, u) * smooth(0.38, 1.08, radius) * (0.44 + lower);
  const foldShade = 3.5 * gaussian((u + 0.08 + 0.28 * v) / 0.29) *
    gaussian((v - 0.53 + 0.17 * side) / 0.25);
  const lining = 5 * gaussian((v - floorY + 0.18) / 0.13) *
    gaussian((u - 0.28) / 0.48) * smooth(0.28, 0.75, radius);
  const light = innerLight + floor + sideLight + lining - 7 * roof * hollow - foldShade +
    4 * grain * (0.30 + 0.70 * visibility);
  return { recess, opening, blend, light };
}
