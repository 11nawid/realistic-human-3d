import { headStrides as S } from './geometry.ts';
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
const smooth=(a:number,b:number,x:number)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
type Fit={i:number;weight:number;neighbors:Int32Array;coeff:Float32Array};
// Fair the two upper cutaneous pads where the mouth's dense return
// geometry meets the cheek cage. A moving local plane supplies a
// surface-based correction to the actual vertices, not a painted mask.
// The maxillary plane, central philtrum, lip pigment and nostrils are
// excluded; facial motion and contact remain in the original rig.
export function perioralPad(indices:readonly number[]|Uint32Array){
 let fits:Fit[]|undefined,delta:Float32Array;
 const radius=.36, cell=radius;
 const key=(x:number,y:number)=>x+':'+y;
 return (v:Float32Array,amount:number)=>{
   if(!fits){
     const ids=new Set<number>();
     for(const id of indices){
       const i=id*S,a=Math.abs(v[i]),y=v[i+1],z=v[i+2];
       if(a<.92||a>2.85||y<2.14||y>3.64||z<2.25||v[i+7]<-.005||v[i+13]>.033||v[i+12]>.17)continue;
       ids.add(i);
     }
     const bins=new Map<string,number[]>();
     for(const i of ids){const k=key(Math.floor(v[i]/cell),Math.floor(v[i+1]/cell));const bin=bins.get(k);if(bin)bin.push(i);else bins.set(k,[i]);}
     fits=[];
     for(const i of ids){
       const x=v[i],y=v[i+1],z=v[i+2],a=Math.abs(x);
       const weight=smooth(1.10,1.42,a)*smooth(2.59,2.12,a)*smooth(2.30,2.62,y)*smooth(3.44,3.12,y);
       if(weight<.015)continue;
       const bx=Math.floor(x/cell),by=Math.floor(y/cell);
       // Equal radial/angle sectors reduce the sampling bias of the
       // narrow return-patch triangles versus the coarse head surface.
       const binsNear=new Map<number,{i:number;dx:number;dy:number;w:number;score:number}>();
       for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)for(const n of bins.get(key(bx+k,by+j))??[]){
         if(n===i)continue;
         const dx=v[n]-x,dy=v[n+1]-y,dz=v[n+2]-z,d=(dx*dx+dy*dy+.22*dz*dz)/(radius*radius);
         if(d>=1||d<.013)continue;
         const band=Math.min(2,Math.floor(Math.sqrt(d)*3)),sector=Math.min(11,Math.floor((Math.atan2(dy,dx)+Math.PI)/Math.PI*6));
         const id=band*12+sector,score=Math.abs(Math.sqrt(d)-(band+.5)/3),prior=binsNear.get(id);
         if(!prior||score<prior.score)binsNear.set(id,{i:n,dx,dy,w:(1-d)**2,score});
       }
       const near=[...binsNear.values()];if(near.length<8)continue;
       let total=0,mx=0,my=0,xx=0,xy=0,yy=0;
       for(const {dx,dy,w} of near){total+=w;mx+=w*dx;my+=w*dy;xx+=w*dx*dx;xy+=w*dx*dy;yy+=w*dy*dy;}
       mx/=total;my/=total;xx-=total*mx*mx;xy-=total*mx*my;yy-=total*my*my;
       const det=xx*yy-xy*xy;if(det<1e-7)continue;
       const neighbors=new Int32Array(near.length),coeff=new Float32Array(near.length);
       for(let j=0;j<near.length;j++){
         const q=near[j],dx=q.dx-mx,dy=q.dy-my;
         const gx=q.w*(yy*dx-xy*dy)/det,gy=q.w*(xx*dy-xy*dx)/det;
         neighbors[j]=q.i;coeff[j]=q.w/total-mx*gx-my*gy;
       }
       fits.push({i,weight,neighbors,coeff});
     }
     delta=new Float32Array(fits.length);
   }
   if(amount<=.001)return;
   for(let pass=0;pass<2;pass++){
     for(let j=0;j<fits.length;j++){
       const {i,weight,neighbors,coeff}=fits[j];let dz=0;
       for(let k=0;k<neighbors.length;k++)dz+=(v[neighbors[k]+2]-v[i+2])*coeff[k];
       delta[j]=clamp(dz,-.050,.050)*weight*amount*.78;
     }
     for(let j=0;j<fits.length;j++)v[fits[j].i+2]+=delta[j];
   }
 };
}
