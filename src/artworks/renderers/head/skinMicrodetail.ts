// A periodic physical micro-surface tile, independent of pose or light:
// RG encode height gradients, B diffuse pigment and A local roughness.
// One tile spans approximately 38 mm of skin, with irregular elliptical
// follicular pits, raised rims and a fine interconnecting crease network.
export const skinMicroSize=512;
const grid=64;
const hash=(x:number,y:number,s:number)=>{
  x=(x+grid)%grid;y=(y+grid)%grid;
  let n=Math.imul(x+11,0x85ebca6b)^Math.imul(y+19,0xc2b2ae35)^Math.imul(s+1,0x27d4eb2d);
  n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);
  return ((n^(n>>>16))>>>0)/4294967296;
};
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(a:number,b:number,x:number)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};
export function bakeSkinMicrodetail(){
 const size=skinMicroSize, count=size*size;
 const height=new Float32Array(count),pigment=new Float32Array(count),rough=new Float32Array(count);
 const sites=Array.from({length:grid*grid},(_,i)=>{
   const x=i%grid,y=(i/grid)|0,angle=hash(x,y,6)*Math.PI*2;
   return {x:.13+.74*hash(x,y,1),y:.13+.74*hash(x,y,2),cs:Math.cos(angle),sn:Math.sin(angle),
     rx:.11+.16*hash(x,y,3),ry:.08+.15*hash(x,y,4),density:.25+.75*hash(x,y,5),
     present:hash(x,y,8)>.17,shade:hash(x,y,9)};
 });
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const u=(x+.5)*grid/size,v=(y+.5)*grid/size,ix=Math.floor(u),iy=Math.floor(v);
   let d0=Infinity,d1=Infinity,pit=0,rim=0,tone=0,roughness=0;
   for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
     const cx=ix+i,cy=iy+j,site=sites[((cy+grid)%grid)*grid+(cx+grid)%grid];
     const dx=u-(cx+site.x),dy=v-(cy+site.y);
     const d=dx*dx+dy*dy;
     if(d<d0){d1=d0;d0=d;tone=site.shade;roughness=site.density;}else if(d<d1)d1=d;
     if(site.present){
       const a=(dx*site.cs+dy*site.sn)/site.rx,b=(dy*site.cs-dx*site.sn)/site.ry;
       const r=a*a+b*b;
       pit=Math.max(pit,Math.exp(-r*1.7)*site.density);
       rim=Math.max(rim,Math.exp(-((Math.sqrt(r)-1.22)**2)*7.3)*site.density);
     }
   }
   // Fine shallow, discontinuous skin microrelief around polygonal
   // corneocyte groups. The edges are soft, never cracked/drawn lines.
   const crevice=(1-smooth(.018,.115,Math.sqrt(d1)-Math.sqrt(d0)))*(.24+.46*tone);
   const p=y*size+x;
   const grain=hash(x%grid,y%grid,10)-.5;
   height[p]=-.30*pit+.067*rim-.067*crevice+.012*grain;
   pigment[p]=clamp(.52-.22*pit-.085*crevice+.105*(tone-.5)+.032*grain);
   rough[p]=clamp(.55+.23*(roughness-.5)+.065*crevice-.17*pit);
 }
 const out=new Uint8Array(count*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const p=y*size+x,i=p*4;
   const gx=height[y*size+(x+1)%size]-height[y*size+(x+size-1)%size];
   const gy=height[((y+1)%size)*size+x]-height[((y+size-1)%size)*size+x];
   out[i]=Math.round(clamp(.5+gx*1.8)*255);
   out[i+1]=Math.round(clamp(.5+gy*1.8)*255);
   out[i+2]=Math.round(pigment[p]*255);out[i+3]=Math.round(rough[p]*255);
 }
 return out;
}
