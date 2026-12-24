import { headSurface, headStrides } from '../geometry.ts';
import {scalpSkinVertex,type ScalpSurface} from './follicles.ts';
import type { Vec } from './groom.ts';

// Bake the actual head's radial skin distances, then keep the parted
// top layers outside that volume. The roots stay on their sampled scalp triangles.
export function scalpClearance(surface:ScalpSurface = headSurface()){
 const sectors=112,rows=115, y0=-5.38, h=10.1, z0=-.91, tau=2*Math.PI;
 const points=surface.vertices, map=new Float32Array(sectors*rows);
 // The free pinna is not scalp. Including those protruding ear vertices
 // in the radial hull bent hair into angular elbows beside the auricle.
 const seen=new Uint8Array(points.length/headStrides);
 const end=surface.skinIndices??surface.indices.length;
 for(let j=0;j<end;j++){
   const id=surface.indices[j];if(seen[id])continue;seen[id]=1;
   if(!scalpSkinVertex(surface,id))continue;
   const i=id*headStrides,x=points[i], y=points[i+1], z=points[i+2]-z0;
   const a=((Math.atan2(x,z)+tau)%tau)*sectors/tau;
   const b=(y-y0)*(rows-1)/h;
   if(b<0||b>=rows) continue;
   const r=Math.hypot(x,z);
   for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
     const u=(Math.floor(a)+j+sectors)%sectors, v=Math.floor(b)+k;
     if(v>=0&&v<rows){const w=v*sectors+u;map[w]=Math.max(map[w],r);}
   }
 }
 // Smooth the sampled envelope without cutting through the actual scalp.
 // This eliminates angular steps where strands cross the radial grid.
 const raw=map.slice();
 for(let y=1;y<rows-1;y++)for(let x=0;x<sectors;x++){
   const at=(a:number,b:number)=>raw[b*sectors+(a+sectors)%sectors];
   const sum=(2*at(x,y)+at(x-1,y)+at(x+1,y)+at(x,y-1)+at(x,y+1))/6;
   map[y*sectors+x]=Math.max(.984*raw[y*sectors+x],sum);
 }
 const get=(ix:number,iy:number)=>map[iy*sectors+(ix+sectors)%sectors];
 return (p:Vec, t:number, margin:number)=>{
   if(t<.065||p[1]<y0||p[1]>3.91)return;
   const z=p[2]-z0,x=p[0],r=Math.hypot(x,z);
   if(r<.035)return;
   const a=((Math.atan2(x,z)+tau)%tau)*sectors/tau,b=(p[1]-y0)*(rows-1)/h;
   const j=Math.floor(a), k=Math.floor(b),dx=a-j,dy=b-k;
   const d=(get(j,k)*(1-dx)+get(j+1,k)*dx)*(1-dy)+(get(j,k+1)*(1-dx)+get(j+1,k+1)*dx)*dy;
   const t0=Math.min(1,(t-.065)/.18), t1=Math.min(1,(3.91-p[1])/.63);
   const k0=t0*t0*(3-2*t0)*t1*t1*(3-2*t1)*Math.max(0,d+margin-r)/r;
   p[0]+=x*k0;p[2]+=z*k0;
 };
}
