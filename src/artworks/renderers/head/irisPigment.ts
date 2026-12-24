// Iris stroma in polar material coordinates. No baked catchlights: all
// reflection belongs to the dynamic cornea. Two eyes share coloration
// but have independent fiber trajectories, pits and contraction furrows.
const TAU=2*Math.PI;
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(a:number,b:number,v:number)=>{const x=clamp((v-a)/(b-a));return x*x*(3-2*x);};
const bell=(x:number)=>Math.exp(-x*x);
const hash=(x:number,y:number,seed:number)=>{let h=Math.imul(x+137,1597334677)^Math.imul(y+47,3812015801)^Math.imul(seed+13,958282119);h=Math.imul(h^(h>>>15),2246822519);return ((h^(h>>>13))>>>0)/4294967295;};
function polarNoise(a:number,r:number,period:number,radial:number,seed:number){
 const x=a*period,y=r*radial,i=Math.floor(x),j=Math.floor(y),f=smooth(0,1,x-i),g=smooth(0,1,y-j);
 const wrap=(v:number)=>(v%period+period)%period;
 return mix(mix(hash(wrap(i),j,seed),hash(wrap(i+1),j,seed),f),mix(hash(wrap(i),j+1,seed),hash(wrap(i+1),j+1,seed),f),g);
}
export function bakeIrisPigment(size:number,side:number){
 const data=new Uint8ClampedArray(size*size*4),seed=19+side*131;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const px=(x+.5)*2/size-1,py=(y+.5)*2/size-1,r=Math.hypot(px,py),k=(y*size+x)*4;
  if(r>1.008){data[k+3]=255;continue;}
  const a=(Math.atan2(py,px)+TAU)%TAU/TAU;
  const sector=polarNoise(a,r,21,3,seed),warp=(polarNoise(a,r,28,3,seed+1)-.5)*.018+(polarNoise(a,r,77,9,seed+2)-.5)*.0045;
  const A=a+warp;
  const thick=polarNoise(A,r,184,3,seed+3),fine=polarNoise(A,r,512,7,seed+4),micro=polarNoise(A,r,884,16,seed+5);
  const coll=.486+.065*(polarNoise(a,r,13,2,seed+6)-.5)+.018*Math.sin(a*TAU*39+side);
  const crypt=bell((r-coll)/.071)*smooth(.57,.84,polarNoise(A,r,53,13,seed+7));
  const trabecula=bell((r-coll-.037)/.027)*( .45+.55*thick);
  const outerFurrow=bell((r-(.825+.028*polarNoise(a,r,18,2,seed+8)))/.014)*smooth(.33,.70,sector);
  const outerFurrow2=bell((r-(.915+.023*polarNoise(a,r,24,3,seed+9)))/.012)*smooth(.40,.78,thick);
  const cross=polarNoise(A,r,161,29,seed+12);
  const structure=.206*(thick-.5)+.143*(fine-.5)+.082*(micro-.5)+.119*(sector-.5)+.094*(cross-.5)+.062*trabecula-.143*crypt-.049*outerFurrow-.034*outerFurrow2;
  const pigmentRing=(1-smooth(coll-.035,coll+.18,r))*(.48+.52*polarNoise(a,r,29,4,seed+10));
  const amber=mix(.14,.84,pigmentRing),limbus=smooth(.78+.038*(sector-.5),.995,r),ruff=bell((r-.346-.008*thick)/.027);
  // Slate blue-green outer stroma and amber olive around the pupil.
  // Fibers change both scattering and pigment rather than acting as ink lines.
  const outer=[.27,.35,.355],inner=[.48,.39,.23],edge=[.075,.11,.135];
  const subtle=side?.008:-.008;
  for(let c=0;c<3;c++){
   const base=mix(outer[c],inner[c],amber)+subtle;
   const detail=structure*(c===0?.82:c===1?1.04:1.08)+.018*(hash(x,y,seed+11)-.5);
   const color=mix(base+detail,edge[c],limbus*.84)*(.99-.44*ruff);
   data[k+c]=Math.round(clamp(color)*255);
  }
  data[k+3]=255;
 }
 return data;
}

// View-independent atlas pixels. Both rendering adapters use the same source.
const irisPigmentCache=new Map<string,ReturnType<typeof bakeIrisPigment>>();
export function sharedIrisPigment(size:number, side:number){
  const key=size+':'+side;
  let pixels=irisPigmentCache.get(key);
  if(!pixels){pixels=bakeIrisPigment(size,side);irisPigmentCache.set(key,pixels);}
  return pixels;
}
