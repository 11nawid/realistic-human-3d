import { headStrides as S } from '../geometry.ts';
type Strand = { a:number; b:number; c:number; u:number; v:number; length:number; width:number; tilt:number; phase:number };
const rand=(i:number,s:number)=>{const v=Math.sin(i*53.712+s*831.72)*43758.545;return v-Math.floor(v);};
const rowSize=9, wire=36;
export function bodyVellus(v:Float32Array, skin:number[], start:number){
 const strands:Strand[]=[], indices:number[]=[];
 for(let i=0;i<skin.length;i+=3){
   const a=skin[i]*S,b=skin[i+1]*S,c=skin[i+2]*S;
   const x=(v[a]+v[b]+v[c])/3,y=(v[a+1]+v[b+1]+v[c+1])/3,z=(v[a+2]+v[b+2]+v[c+2])/3;
   if(y<3.9||y>12.2||v[a+7]>1.8)continue;
   const ux=v[b]-v[a],uy=v[b+1]-v[a+1],uz=v[b+2]-v[a+2];
   const wx=v[c]-v[a],wy=v[c+1]-v[a+1],wz=v[c+2]-v[a+2];
   const area=.5*Math.hypot(uy*wz-uz*wy,uz*wx-ux*wz,ux*wy-uy*wx);
   const neck=y<7.5, back=z<-.75, shoulder=Math.abs(x)>3.3;
   // Measured vellus density is much lower on the torso than on the
   // face. Render a visible fraction of it as geometry for closeups.
   const density=neck?5.7:back?5.2:shoulder?4.4:3.2;
   const desired=area*density;
   const n=Math.floor(desired)+(rand(i+17,1)<desired%1?1:0);
   for(let j=0;j<n;j++){
    const seed=i*37+j+1;let u=rand(seed,2),w=rand(seed,3);
    if(u+w>1){u=1-u;w=1-w;}
    strands.push({a,b,c,u,v:w,length:(neck?.025:.030)+.049*rand(seed,4)**1.8,
      width:.00031+.00051*rand(seed,5),tilt:1.32*(rand(seed,6)-.5),phase:6.283*rand(seed,7)});
    const k=start+(strands.length-1)*rowSize;
    for(let r=0;r<2;r++)for(let col=0;col<3;col++){
     const a0=k+3*r+col,b0=k+3*r+(col+1)%3;
     indices.push(a0,b0,a0+3,b0,b0+3,a0+3);
    }
   }
 }
 function update(out:Float32Array,time:number){
   for(let i=0;i<strands.length;i++){
    const s=strands[i],{a,b,c,u,v}=s,w=1-u-v,k0=(start+i*rowSize)*S;
    const bx=out[a]*w+out[b]*u+out[c]*v,by=out[a+1]*w+out[b+1]*u+out[c+1]*v,bz=out[a+2]*w+out[b+2]*u+out[c+2]*v;
    let nx=out[a+3]*w+out[b+3]*u+out[c+3]*v,ny=out[a+4]*w+out[b+4]*u+out[c+4]*v,nz=out[a+5]*w+out[b+5]*u+out[c+5]*v;
    const inv=1/(Math.hypot(nx,ny,nz)||1);nx*=inv;ny*=inv;nz*=inv;
    let tx=s.tilt,ty=1,tz=.11; const dn=nx*tx+ny*ty+nz*tz;tx-=dn*nx;ty-=dn*ny;tz-=dn*nz;
    const tnorm=1/Math.max(.1,Math.hypot(tx,ty,tz));tx*=tnorm;ty*=tnorm;tz*=tnorm;
    const qx=ny*tz-nz*ty,qy=nz*tx-nx*tz,qz=nx*ty-ny*tx;
    for(let j=0;j<3;j++){
     const t=j*.5, h=s.length*(.70*t-.35*t*t)-.0007, slide=s.length*t;
     const sway=.006*s.length*Math.sin(time*2.1+s.phase)*t*t;
     const radius=s.width*(1-.95*t);
     for(let c=0;c<3;c++){
       const k=k0+(j*3+c)*S, a=c*2*Math.PI/3, sn=Math.sin(a),cs=Math.cos(a);
       out[k]=bx+nx*(h+sn*radius)+tx*slide+qx*(cs*radius+sway);
       out[k+1]=by+ny*(h+sn*radius)+ty*slide+qy*(cs*radius+sway);
       out[k+2]=bz+nz*(h+sn*radius)+tz*slide+qz*(cs*radius+sway);
       out[k+3]=nx*sn+qx*cs;out[k+4]=ny*sn+qy*cs;out[k+5]=nz*sn+qz*cs;
       out[k+6]=1;out[k+7]=-1.6;
       out[k+9]=.62+.16*Math.sin(s.phase)*t;out[k+10]=t;
     }
    }
   }
 }
 return {vertexCount:strands.length*rowSize,indices,update};
}
