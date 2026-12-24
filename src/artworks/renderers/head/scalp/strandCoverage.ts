// Each ribbon represents a physical strand in the 100k groom. The
// interactive groom contains fewer representative strands, so use the
// optical depth of the omitted fibers instead of widening them into
// obvious cards or letting the whole hairstyle become transparent.
export const interactiveFiberCoverage=1.60;
export function strandCoverage(physicalCoverage:number,highDensity:boolean){
 const raw=Math.max(0,Math.min(1,physicalCoverage));
 return highDensity?raw:1-Math.pow(1-raw,interactiveFiberCoverage);
}
export const strandCoverageGLSL=`
 float coverageForLOD(float raw,float gain){
   return 1.0-pow(max(0.0,1.0-raw),gain);
 }
`;
