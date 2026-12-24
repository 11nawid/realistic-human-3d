// Portrait-length camera lens; small perspective differences across
// the face restore the spatial relationship a real photograph has.
// Values are in the same ~20 mm units as the head rig.
export const PORTRAIT_DISTANCE=38;
export const PORTRAIT_FOCUS=3;
export function portraitW(depth:number){return (PORTRAIT_DISTANCE-depth)/(PORTRAIT_DISTANCE-PORTRAIT_FOCUS);}
export function portraitScale(depth:number){return 1/Math.max(.35,portraitW(depth));}
export const portraitLensGLSL="float portraitW(float depth){return max(0.35,(38.0-depth)/35.0);}";
