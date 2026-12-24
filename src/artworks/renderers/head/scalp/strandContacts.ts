
const clamp=(x:number,l:number,h:number)=>Math.min(h,Math.max(l,x));

// Closest points between *finite* centerline links. Broad-phase callers
// reject neighbor links of the same hair before reaching this function.
export function segmentContact(p:Float32Array,a:number,b:number,r:number){
 const x=p[a+3]-p[a],y=p[a+4]-p[a+1],z=p[a+5]-p[a+2];
 const X=p[b+3]-p[b],Y=p[b+4]-p[b+1],Z=p[b+5]-p[b+2];
 const i=p[a]-p[b],j=p[a+1]-p[b+1],k=p[a+2]-p[b+2];
 const aa=x*x+y*y+z*z,bb=X*X+Y*Y+Z*Z,ab=x*X+y*Y+z*Z;
 const ar=x*i+y*j+z*k,br=X*i+Y*j+Z*k;
 if(aa<1e-10||bb<1e-10)return null;
 const determinant=aa*bb-ab*ab;
 let s=determinant>1e-10?clamp((ab*br-ar*bb)/determinant,0,1):0;
 let t=(ab*s+br)/bb;
 if(t<0){t=0;s=clamp(-ar/aa,0,1);}
 if(t>1){t=1;s=clamp((ab-ar)/aa,0,1);}
 let nx=i+x*s-X*t,ny=j+y*s-Y*t,nz=k+z*s-Z*t;
 const d2=nx*nx+ny*ny+nz*nz;
 if(d2>=r*r)return null;
 const d=Math.sqrt(d2);
 if(d<1e-7){
   nx=y*Z-z*Y;ny=z*X-x*Z;nz=x*Y-y*X;
   if(nx*nx+ny*ny+nz*nz<1e-10){
     if(Math.abs(y)<.75*Math.sqrt(aa)){nx=-z;ny=0;nz=x;}
     else{nx=0;ny=z;nz=-y;}
   }
 }
 const n=Math.hypot(nx,ny,nz)||1;
 return {s,t,nx:nx/n,ny:ny/n,nz:nz/n,depth:r-d};
}

// Positions are world/model xyz packed by hair and sample. This spatial
// broad phase inserts each capsule's expanded bounds, not only its ends.
export function makeStrandContacts(total:number,samples:number){
 const links=samples-1, count=total*links;
 const size=76, slice=size*size, offset=38, scale=4.2;
 const heads=new Int32Array(size*slice), seen=new Int32Array(count);
 let chain=new Int32Array(count*5+10), ids=new Int32Array(chain.length);
 const bounds=new Float32Array(count*6), positions=new Float32Array(total*samples*3);
 const inverseMass=new Float32Array(samples); const pairs=new Int32Array(count*38+2),lastTarget=new Float32Array(positions.length); let pairLength=0,age=0,cached=false;
 for(let j=1;j<samples;j++)inverseMass[j]=Math.min(1,j/2);
 function solve(target:Float32Array,radii:Float32Array,normals:Float32Array,sweeps:number,warm?:Float32Array){
   positions.set(target);
   if(warm)for(let i=0;i<positions.length;i++)positions[i]+=warm[i]*.72;
   let contacts=0;
   // Reuse links that were close in the last broad phase; a larger
   // change in guide pose invalidates the cache and hashes again.
   let change=0;
   for(let i=0;i<target.length;i+=3){
     const dx=Math.abs(target[i]-lastTarget[i]),dy=Math.abs(target[i+1]-lastTarget[i+1]),dz=Math.abs(target[i+2]-lastTarget[i+2]);
     if(dx>change)change=dx;if(dy>change)change=dy;if(dz>change)change=dz;
   }
   const rebuild=!cached||change>.019||++age>25;
   if(rebuild){pairLength=0;lastTarget.set(target);age=0;cached=true;}
   function solvePair(a:number,b:number,gather:boolean){
     const aHair=(a/links)|0,bHair=(b/links)|0,j=a%links,l=b%links;
     const ai=aHair*samples+j,bi=bHair*samples+l,u=ai*3,v=bi*3;
     const ra=(radii[ai]+radii[ai+1])*.5,rb=(radii[bi]+radii[bi+1])*.5;
     const pad=gather?.04:0;
     const hit=segmentContact(positions,u,v,ra+rb+pad);
     if(!hit)return;
     if(gather&&pairLength<pairs.length){pairs[pairLength++]=a;pairs[pairLength++]=b;}
     const depth=hit.depth-pad;
     if(depth<=0)return;
     const {s,t,nx,ny,nz}=hit;
     const A=1-s,B=s,C=1-t,D=t;
     const m0=inverseMass[j],m1=inverseMass[j+1],m2=inverseMass[l],m3=inverseMass[l+1];
     const den=A*A*m0+B*B*m1+C*C*m2+D*D*m3;
     if(den<1e-6)return;
     const w=Math.min(.012,depth/(den+.02))*.79;
     positions[u]+=nx*w*A*m0;positions[u+1]+=ny*w*A*m0;positions[u+2]+=nz*w*A*m0;
     positions[u+3]+=nx*w*B*m1;positions[u+4]+=ny*w*B*m1;positions[u+5]+=nz*w*B*m1;
     positions[v]-=nx*w*C*m2;positions[v+1]-=ny*w*C*m2;positions[v+2]-=nz*w*C*m2;
     positions[v+3]-=nx*w*D*m3;positions[v+4]-=ny*w*D*m3;positions[v+5]-=nz*w*D*m3;
     contacts++;
   }
   for(let pass=0;pass<sweeps;pass++){
    if(!rebuild||pass>0){
      for(let c=0;c<pairLength;c+=2)solvePair(pairs[c],pairs[c+1],false);
    }else{
    heads.fill(-1); seen.fill(0);
    let used=0;
    for(let fiber=0,a=0;fiber<total;fiber++)for(let j=0;j<links;j++,a++){
     const ai=fiber*samples+j,u=ai*3, p=a*6;
     const ra=(radii[ai]+radii[ai+1])*.5;
     for(let k=0;k<3;k++){
       // The radius and a little solver slack cover motions this pass.
       bounds[p+k]=Math.min(positions[u+k],positions[u+k+3])-ra-.022;
       bounds[p+k+3]=Math.max(positions[u+k],positions[u+k+3])+ra+.022;
     }
     const x0=clamp(Math.floor(bounds[p]*scale)+offset,0,size-1),x1=clamp(Math.floor(bounds[p+3]*scale)+offset,0,size-1);
     const y0=clamp(Math.floor(bounds[p+1]*scale)+offset,0,size-1),y1=clamp(Math.floor(bounds[p+4]*scale)+offset,0,size-1);
     const z0=clamp(Math.floor(bounds[p+2]*scale)+offset,0,size-1),z1=clamp(Math.floor(bounds[p+5]*scale)+offset,0,size-1);
     for(let z=z0;z<=z1;z++)for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
       const cell=z*slice+y*size+x;
       for(let e=heads[cell];e>=0;e=chain[e]){
        const b=ids[e]; if(seen[b]===a+1)continue; seen[b]=a+1;
        const other=(b/links)|0; if(fiber===other)continue;
        const q=b*6;
        if(bounds[p+3]<bounds[q]||bounds[q+3]<bounds[p]||
           bounds[p+4]<bounds[q+1]||bounds[q+4]<bounds[p+1]||
           bounds[p+5]<bounds[q+2]||bounds[q+5]<bounds[p+2])continue;
        solvePair(a,b,true);
       }
       if(used===ids.length){
         const largerChain=new Int32Array(chain.length*2),largerIds=new Int32Array(ids.length*2);
         largerChain.set(chain);largerIds.set(ids);chain=largerChain;ids=largerIds;
       }
       chain[used]=heads[cell];ids[used]=a;heads[cell]=used++;
     }
    }
    }
    for(let i=0;i<total;i++)for(let j=1;j<samples;j++){
      const p=(i*samples+j)*3, q=p-3;
      let x=positions[p]-positions[q],y=positions[p+1]-positions[q+1],z=positions[p+2]-positions[q+2];
      const len=Math.hypot(x,y,z)||1;
      const want=Math.hypot(target[p]-target[q],target[p+1]-target[q+1],target[p+2]-target[q+2]);
      const fix=.41*(len-want)/len;
      x=positions[p]-target[p]-x*fix;y=positions[p+1]-target[p+1]-y*fix;z=positions[p+2]-target[p+2]-z*fix;
      const cap=.045, d=Math.hypot(x,y,z);
      if(d>cap){const s=cap/d;x*=s;y*=s;z*=s;}
      const n=i*3, nx=normals[n],ny=normals[n+1],nz=normals[n+2];
      const push=Math.max(0,-(x*nx+y*ny+z*nz)-.014*j/links);
      positions[p]=target[p]+x+nx*push;positions[p+1]=target[p+1]+y+ny*push;positions[p+2]=target[p+2]+z+nz*push;
    }
   }
   const correction=new Float32Array(positions.length);
   for(let i=0;i<positions.length;i++)correction[i]=positions[i]-target[i];
   return {correction,contacts};
 }
 return {solve};
}

