
import { headStrides as S } from './geometry.ts';
const ramp=(x:number)=>{const t=Math.min(1,Math.max(0,x));return t*t*(3-2*t);};
type Site = { vertex:number; weight:number; near:number[]; dx:number[]; dz:number[] };

// Fit normals to the underside's actual y(x,z) slope across the chin/neck
// stitch. Never fit the forward-facing chin, lips or cheek from that plane.
export function submentalNormals(head:number[],seam:number[],first:number) {
 let sites:Site[] | undefined;
 return (v:Float32Array)=>{
   if(!sites){
     const hood=new Set<number>();
     for(const list of [head,seam])for(const p of list){
       const a=p*S;
       if(v[a+1]>4.84 && v[a+1]<6.32 && v[a+2]>1.13 && Math.abs(v[a])<1.93 && v[a+4]>.24)hood.add(p);
     }
     // Neighbor radius is .6 on x/z and .99 on y. Spatial bins
     // avoid scanning every underside vertex for every local fit.
     const cells=new Map<string,number[]>();
     const key=(x:number,y:number,z:number)=>x+':'+y+':'+z;
     const bucket=(x:number,y:number,z:number)=>[Math.floor(x/.6),Math.floor(y/.99),Math.floor(z/.6)];
     for(const i of hood){
       const o=i*S,[x,y,z]=bucket(v[o],v[o+1],v[o+2]),k=key(x,y,z);
       const ids=cells.get(k);
       if(ids)ids.push(i);else cells.set(k,[i]);
     }
     sites=[];
     for(const i of hood){
       const a=i*S,x=v[a],y=v[a+1],z=v[a+2];
       const weight=ramp((y-(i<first?5.16:4.99))/.27)*ramp((6.21-y)/.47)*ramp((z-1.27)/.66)*
         ramp((1.81-Math.abs(x))/.62);
       if(weight<.006)continue;
       let sum=0,mx=0,mz=0,xx=0,xz=0,zz=0;
       const near:number[] = [], dx:number[] = [], dz:number[] = [], weights:number[] = [];
       const [bx,by,bz]=bucket(x,y,z);
       const candidates:number[]=[];
       for(let dz=-1;dz<=1;dz++)for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
         candidates.push(...(cells.get(key(bx+dx,by+dy,bz+dz))??[]));
       for(const j of candidates){
         const b=j*S,u=v[b]-x,w=v[b+2]-z,V=v[b+1]-y,d=(u*u+w*w+V*V*.37)/.36;
         if(d>=1)continue;
         const gain=(1-d)**3;
         near.push(j);dx.push(u);dz.push(w);weights.push(gain);
         sum+=gain;mx+=gain*u;mz+=gain*w;xx+=gain*u*u;xz+=gain*u*w;zz+=gain*w*w;
       }
       if(near.length<8)continue;
       xx-=mx*mx/sum;xz-=mx*mz/sum;zz-=mz*mz/sum;
       const det=xx*zz-xz*xz;
       if(det<=1e-8)continue;
       for(let j=0;j<near.length;j++){
          const u=dx[j]-mx/sum,w=dz[j]-mz/sum, g=weights[j]/det;
          dx[j]=g*(zz*u-xz*w);dz[j]=g*(xx*w-xz*u);
       }
       sites.push({vertex:i,weight,near,dx,dz});
     }
   }
   for(const {vertex,weight,near,dx,dz} of sites){
     const a=vertex*S,y=v[a+1];
     if(v[a+4]<.30)continue;
     let xSlope=0,zSlope=0;
     for(let j=0;j<near.length;j++){
       const d=v[near[j]*S+1]-y;
       xSlope+=d*dx[j];zSlope+=d*dz[j];
     }
     const n=Math.hypot(xSlope,1,zSlope);
     const nx=-xSlope/n,ny=1/n,nz=-zSlope/n,align=v[a+3]*nx+v[a+4]*ny+v[a+5]*nz;
     const gain=.89*weight*ramp((align-.47)/.35);
     const x=v[a+3]+gain*(nx-v[a+3]),b=v[a+4]+gain*(ny-v[a+4]),z=v[a+5]+gain*(nz-v[a+5]);
     const d=Math.hypot(x,b,z)||1;
     v[a+3]=x/d;v[a+4]=b/d;v[a+5]=z/d;
   }
 };
}

