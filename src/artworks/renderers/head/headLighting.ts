export const daylightMode=13,indoorMode=14;
export function headKey(mode:number):[number,number,number]{
 return mode===daylightMode?[-.37,-.68,.85]:mode===indoorMode?[.66,-.58,.59]:[mode===2?.48:-.48,-.79,.67];
}
export function headTint(mode:number):[number,number,number]{
 return mode===daylightMode?[.985,1.015,1.045]:mode===indoorMode?[1.055,1.005,.927]:[1,1,1];
}
export const colorHeadMode=(mode:number)=>mode===0||mode===2||mode===daylightMode||mode===indoorMode;
export const headLightingGLSL=`
vec3 headKey(float mode){
 return normalize(mode==13.0?vec3(-.37,-.68,.85):mode==14.0?vec3(.66,-.58,.59):vec3(mode==2.0?.48:-.48,-.79,.67));
}
vec3 headTint(float mode){return mode==13.0?vec3(.985,1.015,1.045):mode==14.0?vec3(1.055,1.005,.927):vec3(1.0);}
`;
