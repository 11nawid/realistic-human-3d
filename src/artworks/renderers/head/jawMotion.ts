// Mandibular rotation and symmetric condylar translation in head units.
// y is down, z is forward. Dental arches and skin use the same transform.
export type JawKinematics={cos:number;sin:number;slideY:number;slideZ:number};
export const CONDYLE_Y=1.16, CONDYLE_Z=-.66;
export function jawKinematics(open:number):JawKinematics{
 const q=Math.max(0,Math.min(1.15,open));
 const angle=.20*q+.025*q*q;
 const glide=q*q*(3-2*Math.min(1,q));
 return {cos:Math.cos(angle),sin:Math.sin(angle),slideY:.042*q+.026*glide,slideZ:.065*q+.095*glide};
}
export function jawPoint(y:number,z:number,k:JawKinematics):[number,number]{
 const ry=y-CONDYLE_Y,rz=z-CONDYLE_Z;
 return [CONDYLE_Y+k.cos*ry+k.sin*rz+k.slideY,CONDYLE_Z+k.cos*rz-k.sin*ry+k.slideZ];
}
