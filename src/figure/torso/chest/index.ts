import { gauss, smoothstep } from '../../core/math';

/**
 * Anatomical sculpting for the chest, softly rounded natural teardrop bust,
 * sternum valley, upper spine furrow, and subtle scapulae (shoulder blades).
 */
export function applyChestSculpt(
  y: number,
  absS: number,
  frontMask: number,
  backMask: number,
  underCloth: boolean
): number {
  let dz = 0;

  // Rounded natural teardrop bust (fuller lower pole, smooth upper slope — zero pointy cone!)
  const upperSlope = gauss(y, 1.224, 0.068);
  const lowerPole = gauss(y, 1.178, 0.044);
  const latSpread = Math.exp(-Math.pow((absS - 0.43) / 0.31, 2));
  const fSoft = Math.pow(frontMask, 0.92);
  const bustProfile = (upperSlope * 0.029 + lowerPole * 0.020) * latSpread * fSoft;
  // Soft rounded dome flattening very slightly right at the apex so side profile reads naturally curved
  dz += bustProfile * (1.0 - Math.pow(Math.min(1, bustProfile / 0.055), 2) * 0.16);

  // Delicate gentle inframammary crease right beneath each breast
  if (!underCloth) {
    const infra =
      gauss(y, 1.140, 0.014) *
      gauss(absS, 0.42, 0.25) *
      frontMask;
    dz -= 0.0036 * infra;
  }

  const sternumValley = gauss(absS, 0, 0.20) * gauss(y, 1.218, 0.088) * frontMask;
  dz -= (underCloth ? 0.003 : 0.0078) * sternumValley;

  // Smooth central spine furrow and gentle scapula relief on upper back
  const spineFurrow =
    gauss(absS, 0, 0.13) *
    smoothstep(0.95, 1.06, y) *
    (1 - smoothstep(1.32, 1.40, y)) *
    Math.pow(backMask, 1.3);
  dz += 0.009 * spineFurrow;

  const scapula = gauss(y, 1.280, 0.072) * gauss(absS, 0.46, 0.28) * backMask;
  dz -= 0.009 * scapula;

  return dz;
}

export function chestSkinWarmth(y: number, front: number): number {
  return gauss(y, 1.384, 0.022) * front * 0.045 + gauss(y, 1.305, 0.060) * front * 0.030;
}
