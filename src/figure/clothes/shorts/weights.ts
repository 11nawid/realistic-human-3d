import { smoothstep } from '../../core/math';
import type { HandSide } from '../../core/types';

/**
 * Unified smooth hip -> thigh skin weight function shared by ShortsPelvis and cuffs.
 * Full leg ownership up to y=0.83 keeps thighs completely covered during stride.
 */
export function shortsSkinWeights(
  boneIdx: Record<string, number>,
  y: number,
  x: number,
  forceSide?: HandSide
): Array<[number, number]> {
  const legBlend = 1 - smoothstep(0.83, 0.92, y);
  if (forceSide) {
    return [
      [boneIdx.hips, 1 - legBlend],
      [boneIdx[`${forceSide}Hip`], legBlend],
    ];
  }
  const sideBlend = smoothstep(-0.045, 0.045, x);
  return [
    [boneIdx.hips, 1 - legBlend],
    [boneIdx.leftHip, legBlend * sideBlend],
    [boneIdx.rightHip, legBlend * (1 - sideBlend)],
  ];
}
