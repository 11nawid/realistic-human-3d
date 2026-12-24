import { headStrides as S } from './geometry.ts';
import { fairPostauricular } from './fairPostauricular.ts';

type Site = { id:number; a:number; b:number; delta:number[] };
// Fit the attachment once. Transport the small correction in a local
// material frame during animation instead of running a large least-squares
// neighborhood fit every frame. Rotating the frame preserves its volume.
export function postauricularCorrection(head:number[],seam:number[],torso:number[],first:number,sides:number,pole:number,attachments:Map<number,number>){
  const fit=fairPostauricular(head,seam,torso,first,sides,pole,false,attachments);
  let sites:Site[]|undefined, staged:Float32Array;
  function frame(v:Float32Array,id:number,a:number,b:number){
    const i=id*S,j=a*S,k=b*S;
    const x=v[j]-v[i],y=v[j+1]-v[i+1],z=v[j+2]-v[i+2],len=Math.hypot(x,y,z)||1;
    const u=v[k]-v[i],w=v[k+1]-v[i+1],t=v[k+2]-v[i+2];
    const nx=y*t-z*w,ny=z*u-x*t,nz=x*w-y*u,n=Math.hypot(nx,ny,nz)||1;
    const e=[x/len,y/len,z/len],normal=[nx/n,ny/n,nz/n];
    return [...e,normal[1]*e[2]-normal[2]*e[1],normal[2]*e[0]-normal[0]*e[2],
      normal[0]*e[1]-normal[1]*e[0],...normal];
  }
  return (v:Float32Array)=>{
    if(!sites){
      const before=v.slice();fit(v);
      const neighbors=new Map<number,Set<number>>();
      for(const triangles of [head,seam,torso])for(let k=0;k<triangles.length;k+=3){
        for(let d=0;d<3;d++){
          const id=triangles[k+d],o=id*S;
          if(Math.abs(v[o]-before[o])<1e-7)continue;
          let n=neighbors.get(id);if(!n)neighbors.set(id,n=new Set());
          n.add(triangles[k+(d+1)%3]);n.add(triangles[k+(d+2)%3]);
        }
      }
      sites=[];
      for(const [id,near] of neighbors){
        const o=id*S,dist=(j:number)=>Math.hypot(before[j*S]-before[o],before[j*S+1]-before[o+1],before[j*S+2]-before[o+2]);
        const a=[...near].sort((j,k)=>dist(k)-dist(j))[0];
        let b=a,best=0;
        const x=before[a*S]-before[o],y=before[a*S+1]-before[o+1],z=before[a*S+2]-before[o+2];
        for(const j of near){
          const u=before[j*S]-before[o],w=before[j*S+1]-before[o+1],t=before[j*S+2]-before[o+2];
          const quality=Math.hypot(y*t-z*w,z*u-x*t,x*w-y*u)/Math.max(1e-6,dist(j));
          if(quality>best){best=quality;b=j;}
        }
        if(best<1e-7)continue;
        const basis=frame(before,id,a,b),dx=v[o]-before[o];
        sites.push({id,a,b,delta:[dx*basis[0],dx*basis[3],dx*basis[6]]});
      }
      staged=new Float32Array(sites.length*3);
      return;
    }
    for(let j=0;j<sites.length;j++){
      const {id,a,b,delta}=sites[j],basis=frame(v,id,a,b);
      for(let d=0;d<3;d++)staged[j*3+d]=basis[d]*delta[0]+basis[3+d]*delta[1]+basis[6+d]*delta[2];
    }
    // Stage first so adjacent frames all use the same uncorrected mesh.
    for(let j=0;j<sites.length;j++)for(let d=0;d<3;d++)v[sites[j].id*S+d]+=staged[j*3+d];
  };
}
