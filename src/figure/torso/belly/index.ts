import { gauss, smoothstep } from '../../core/math';

/**
 * Anatomical sculpting for the abdomen, waist, delicate navel hollow, iliac crest,
 * lumbar curve, rounded glutes, central cleft, and natural subgluteal transition.
 */
export function applyBellySculpt(
  y: number,
  absS: number,
  frontMask: number,
  backMask: number,
  includeNavel: boolean
): number {
  let dz = 0;

  // Soft natural lower abdominal fullness
  const tummy = gauss(y, 0.958, 0.072) * Math.pow(frontMask, 1.35) * (1 - absS * 0.48);
  dz += 0.0075 * tummy;

  // Delicate linea alba & navel hollow (subtle when under clothing)
  if (includeNavel) {
    const navel = gauss(y, 0.988, 0.013) * gauss(absS, 0, 0.048) * frontMask;
    const lineaAlba =
      gauss(absS, 0, 0.034) *
      smoothstep(0.99, 1.04, y) *
      (1 - smoothstep(1.10, 1.16, y)) *
      frontMask;
    dz -= 0.0052 * navel + 0.0014 * lineaAlba;
  }

  // Natural gentle lumbar lordosis curve above the sacrum
  const lumbar = gauss(y, 1.025, 0.072) * backMask * (1 - absS * 0.36);
  dz += 0.0085 * lumbar;

  // Subtle rounded pelvic symphysis taper cleanly meeting inner thighs
  const pubicCurve = gauss(y, 0.806, 0.040) * frontMask * (1 - absS * 0.55);
  dz += 0.006 * pubicCurve;

  // Full sculpted rounded glutes & smooth central cleft extending down into upper thighs
  const gluteY = gauss(y, 0.856, 0.068);
  const gluteCheeks = gauss(absS, 0.42, 0.30) * Math.pow(backMask, 1.05);
  const glutealCleft = gauss(absS, 0, 0.115) * gauss(y, 0.854, 0.082) * Math.pow(backMask, 1.45);
  const subGluteFold = gauss(y, 0.790, 0.018) * gauss(absS, 0.44, 0.28) * Math.pow(backMask, 1.2);
  dz -= 0.032 * gluteY * gluteCheeks;
  dz += 0.020 * glutealCleft + 0.006 * subGluteFold;

  return dz;
}
