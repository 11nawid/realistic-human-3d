import { headStrides as S } from './geometry.ts';

const smooth=(v:number)=>{const t=Math.min(1,Math.max(0,v));return t*t*(3-2*t);};
type P={id:number; weight:number; side:number; neighbors:Int32Array; sy:Float32Array; sz:Float32Array};

// The head and the sewn collar meet beneath the angle of the mandible.
// Along the lateral jaw the tissue is predominantly an x(y,z) surface;
// fit its physical slope over both topologies. Unlike blurring the
// rendered image, this remains attached to the posed three-dimensional
// skin and preserves the genuine mandibular edge and other facial features.
export function lateralJawNormals(head:number[],seam:number[]){
 let sites:P[]|undefined;
 const cell=.52;
 const key=(x:number,y:number,z:number)=>x+':'+y+':'+z;
 const coords=(x:number,y:number,z:number)=>[Math.floor(x/cell),Math.floor(y/cell),Math.floor(z/cell)];
 return (v:Float32Array)=>{
  if(!sites){
   const ids=new Set<number>(),bins=new Map<string,number[]>();
   for(const list of [head,seam])for(const id of list){
    const a=id*S;
    if(v[a+1]<2.45||v[a+1]>6.15||v[a+2]<-1.85||v[a+2]>2.68||Math.abs(v[a])<.85||Math.abs(v[a+3])<.33)continue;
    ids.add(id);
   }
   for(const id of ids){
    const k=id*S,[x,y,z]=coords(v[k],v[k+1],v[k+2]),code=key(x,y,z),bin=bins.get(code);
    if(bin)bin.push(id);else bins.set(code,[id]);
   }
   sites=[];
   for(const id of ids){
    const a=id*S,x=v[a],y=v[a+1],z=v[a+2],side=Math.sign(x);
    const weight=smooth((Math.abs(x)-1.00)/.66)*smooth((y-2.88)/.58)*smooth((5.9-y)/.68)
      *smooth((z+1.52)/.88)*smooth((2.52-z)/.71)*smooth((side*v[a+3]-.42)/.31);
    if(weight<.025)continue;
    const [bx,by,bz]=coords(x,y,z);
    // One representative in each small angular/radial sector. The
    // much denser skull triangles cannot overwhelm the collar samples.
    const buckets=new Map<number,{id:number;dy:number;dz:number;w:number;score:number}>();
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++){
     for(const n of bins.get(key(bx+i,by+j,bz+k))??[]){
      if(id===n)continue;
      const b=n*S,dx=v[b]-x,dy=v[b+1]-y,dz=v[b+2]-z;
      const d=(dy*dy+dz*dz+.46*dx*dx)/(.72*.72);
      if(d>=1||side*v[b+3]<.30 || Math.hypot(dy,dz)<.035)continue;
      const radial=Math.min(3,Math.floor(Math.sqrt(d)*4));
      const angle=Math.floor((Math.atan2(dz,dy)+Math.PI)/(Math.PI*2)*16)%16;
      const index=radial*16+angle, score=Math.abs(Math.sqrt(d)-(radial+.5)/4);
      const old=buckets.get(index);
      if(!old||score<old.score)buckets.set(index,{id:n,dy,dz,w:(1-d)**2,score});
     }
    }
    const near=[...buckets.values()];
    if(near.length<9)continue;
    let sum=0,my=0,mz=0,yy=0,yz=0,zz=0;
    for(const {dy,dz,w} of near){sum+=w;my+=w*dy;mz+=w*dz;yy+=w*dy*dy;yz+=w*dy*dz;zz+=w*dz*dz;}
    my/=sum;mz/=sum;yy-=my*my*sum;yz-=my*mz*sum;zz-=mz*mz*sum;
    const det=yy*zz-yz*yz;if(det<1e-7)continue;
    const neighbors=new Int32Array(near.length),sy=new Float32Array(near.length),sz=new Float32Array(near.length);
    for(let i=0;i<near.length;i++){
     const q=near[i],u=q.dy-my,w=q.dz-mz;
     neighbors[i]=q.id;sy[i]=q.w*(zz*u-yz*w)/det;sz[i]=q.w*(yy*w-yz*u)/det;
    }
    sites.push({id,weight,side,neighbors,sy,sz});
   }
  }
  for(const {id,weight,side,neighbors,sy,sz} of sites){
   const a=id*S,x=v[a];let dy=0,dz=0;
   for(let i=0;i<neighbors.length;i++){const d=v[neighbors[i]*S]-x;dy+=d*sy[i];dz+=d*sz[i];}
   const len=Math.hypot(1,dy,dz),nx=side/len,ny=-side*dy/len,nz=-side*dz/len;
   const align=v[a+3]*nx+v[a+4]*ny+v[a+5]*nz;
   const gain=.82*weight*smooth((align-.52)/.35);
   const u=v[a+3]+gain*(nx-v[a+3]),w=v[a+4]+gain*(ny-v[a+4]),t=v[a+5]+gain*(nz-v[a+5]);
   const norm=Math.hypot(u,w,t)||1;v[a+3]=u/norm;v[a+4]=w/norm;v[a+5]=t/norm;
  }
 };
}
