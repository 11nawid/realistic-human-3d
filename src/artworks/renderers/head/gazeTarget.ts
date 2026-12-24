import { headPivot } from './geometry.ts';
import { centerZ, radius } from './openings.ts';
import {portraitScale} from './portraitLens.ts';

type GazeView = {
  centerX: number;
  centerY: number;
  fit: number;
  yawCos: number;
  yawSin: number;
  pitchCos: number;
  pitchSin: number;
  perspective?:boolean;
};

// Work in the same canvas coordinates as the rendered head. No triangle
// intersection is needed, so crossing the silhouette cannot reset gaze.
export function gazeTarget(
  pointer: Readonly<{ x: number; y: number; active: boolean }>,
  view: GazeView,
) {
  if (!pointer.active || !Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)) return undefined;
  const { centerX, centerY, fit, yawCos, yawSin, pitchCos, pitchSin } = view;
  const eyeDepth = centerZ + radius - headPivot.z;
  const lens=view.perspective?portraitScale(pitchCos*yawCos*eyeDepth-pitchSin*headPivot.y):1;
  const eyeCenterX = centerX + fit * yawSin * eyeDepth*lens;
  const eyeCenterY = centerY + fit * (-pitchCos * headPivot.y - pitchSin * yawCos * eyeDepth)*lens;
  const dx = pointer.x - eyeCenterX;
  const dy = pointer.y - eyeCenterY;
  // Taper smoothly at full excursion rather than locking at the first
  // pixel past the edge. Large motions still respect the ocular rig.
  return {
    x: dx / Math.hypot(4.65 * fit, dx),
    y: dy / Math.hypot(3.62 * fit, dy),
  };
}
