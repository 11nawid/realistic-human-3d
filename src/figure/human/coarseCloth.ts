import * as THREE from 'three';

type Edge={a:number;b:number;opposite:number[]};
export type CoarseCloth={representatives:number[];map:Int32Array;triangles:Uint32Array;};

/** Topology-preserving rest-space edge contraction. A contraction is accepted
 * only when its link condition is satisfied, its boundary classification and
 * attachment state agree, and adjacent surviving triangles retain orientation.
 * Unlike voxel welding, facing panels cannot become the same solver vertex
 * unless they are connected through a legal garment edge.
 */
export function coarsenCloth(geometry:THREE.BufferGeometry,count:number,pinned:(i:number)=>boolean,maxLength:number,maxPasses=12):CoarseCloth{
 const p=geometry.getAttribute('position'),indices=geometry.index!.array;
 const parent=Int32Array.from({length:count},(_,i)=>i);
 const find=(i:number):number=>{let j=i;while(parent[j]!==j)j=parent[j];while(parent[i]!==i){const n=parent[i];parent[i]=j;i=n;}return j;};
 const pin=Array.from({length:count},(_,i)=>pinned(i));
 let faces:number[][]=[];
 for(let k=0;k<indices.length;k+=3){const a=indices[k],b=indices[k+1],c=indices[k+2];if(a<count&&b<count&&c<count)faces.push([a,b,c]);}
 const A=new THREE.Vector3(),B=new THREE.Vector3(),C=new THREE.Vector3(),oldN=new THREE.Vector3(),newN=new THREE.Vector3(),u=new THREE.Vector3(),v=new THREE.Vector3();
 function normal(a:number,b:number,c:number,out:THREE.Vector3){
   A.fromBufferAttribute(p,a);B.fromBufferAttribute(p,b);C.fromBufferAttribute(p,c);return out.crossVectors(u.subVectors(B,A),v.subVectors(C,A));
 }
 for(let pass=0;pass<maxPasses;pass++){
   const adj=new Map<number,Set<number>>(),incident=new Map<number,number[][]>(),edgeMap=new Map<string,Edge>();
   for(const f of faces){
     for(const i of f){if(!adj.has(i))adj.set(i,new Set());if(!incident.has(i))incident.set(i,[]);incident.get(i)!.push(f);}
     for(const [a,b,c] of [[f[0],f[1],f[2]],[f[1],f[2],f[0]],[f[2],f[0],f[1]]]){
       adj.get(a)!.add(b);adj.get(b)!.add(a);const lo=Math.min(a,b),hi=Math.max(a,b),key=lo+':'+hi;
       const edge=edgeMap.get(key)??{a:lo,b:hi,opposite:[]};edge.opposite.push(c);edgeMap.set(key,edge);
     }
   }
   const boundary=new Set<number>();for(const e of edgeMap.values())if(e.opposite.length===1){boundary.add(e.a);boundary.add(e.b);}
   const candidates=[...edgeMap.values()].filter(e=>e.opposite.length<=2&&pin[e.a]===pin[e.b]&&boundary.has(e.a)===boundary.has(e.b)&&(!boundary.has(e.a)||e.opposite.length===1))
     .map(e=>({...e,length:A.fromBufferAttribute(p,e.a).distanceTo(B.fromBufferAttribute(p,e.b))})).filter(e=>e.length<maxLength).sort((a,b)=>a.length-b.length);
   const blocked=new Set<number>();let collapsed=0;
   for(const e of candidates){
     const {a,b,opposite}=e;if(blocked.has(a)||blocked.has(b))continue;
     const common=[...adj.get(a)!].filter(i=>adj.get(b)!.has(i));
     if(common.length!==new Set(opposite).size||common.some(i=>!opposite.includes(i)))continue;
     let valid=true;
     for(const f of incident.get(b)??[]){
       if(f.includes(a))continue;const next=f.map(i=>i===b?a:i);
       normal(f[0],f[1],f[2],oldN);normal(next[0],next[1],next[2],newN);
       if(newN.lengthSq()<1e-14||oldN.dot(newN)<=0){valid=false;break;}
     }
     if(!valid)continue;
     parent[b]=a;collapsed++;blocked.add(a);blocked.add(b);for(const i of adj.get(a)!)blocked.add(i);for(const i of adj.get(b)!)blocked.add(i);
   }
   if(!collapsed)break;
   const seen=new Set<string>();faces=faces.map(f=>f.map(find)).filter(f=>{if(new Set(f).size!==3)return false;const key=[...f].sort((a,b)=>a-b).join(':');if(seen.has(key))return false;seen.add(key);return true;});
 }
 const representatives=[...new Set(faces.flat())],indexById=new Map(representatives.map((i,k)=>[i,k]));
 // Original garment vertices are mapped to the attached coarse representative.
 const map=Int32Array.from({length:count},(_,i)=>indexById.get(find(i))??0);
 return {representatives,map,triangles:Uint32Array.from(faces.flat().map(i=>indexById.get(i)!))};
}
