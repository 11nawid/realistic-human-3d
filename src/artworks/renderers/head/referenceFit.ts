import {headStrides as S} from './geometry.ts';
import type {RenderMesh} from './features.ts';
import {jawKinematics,jawPoint} from './jawMotion.ts';
import {centerX,centerZ,radius,irisRadius} from './openings.ts';
type P=[number,number,number];
const smooth=(a:number,b:number,v:number)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};
const bell=(v:number)=>Math.exp(-v*v);

// Geometric reference fitting in model space. The neutral facial rig remains
// the source of truth; every attached eyelid, tooth, nose wall and brow is
// carried by this same continuous transform, rather than scaled separately.
export function referencePoint(x:number,y:number,z:number):P{
 const a=Math.abs(x), sign=x<0?-1:1;
 const frontal=smooth(-.65,1.85,z);
 const eyes=bell((a-1.61)/1.08)*bell(y/.90)*frontal;
 const browRidge=bell((a-1.65)/1.12)*bell((y+1.06)/.43)*frontal;
 const cheeks=bell((y-1.83)/1.74)*smooth(1.16,2.91,a);
 const jaw=bell((y-3.96)/1.37)*smooth(.62,2.30,a);
 const nose=bell(x/.83)*bell((y-1.70)/.98)*frontal;
 const tip=bell(x/.48)*bell((y-1.85)/.45)*smooth(3.18,4.05,z);
 const nasion=bell(x/.42)*bell((y-.30)/1.00)*frontal;
 const asym=Math.tanh(x*1.5);
 const mouth=bell(x/1.75)*bell((y-3.32)/.74)*frontal;
 const mouthSurround=bell(x/2.50)*bell((y-3.32)/1.10)*frontal;
 const chin=bell(x/1.35)*bell((y-4.76)/.76)*frontal;
 const cheekPad=bell((a-1.94)/.86)*bell((y-1.43)/.95)*frontal;
 // The reference has gently full cheek fat descending toward the mouth.
 const buccalTransition=bell((a-2.02)/1.02)*bell((y-2.82)/1.24)*frontal;
 const lipCushion=bell(x/1.12)*bell((y-3.70)/.36)*smooth(2.65,3.15,z);
 const ala=bell((a-.64)/.32)*bell((y-2.05)/.42)*frontal;
 const chinRound=bell((y-4.67)/.69)*bell((a-.92)/.87)*frontal;
 const tipBroad=bell(x/.80)*bell((y-1.84)/.57)*smooth(3.20,3.92,z);
 const columella=bell(x/.35)*bell((y-2.06)/.23)*smooth(3.12,3.93,z);
 const cheekSide=bell((a-2.75)/.85)*bell((y-2.11)/1.18)*bell((z-1.65)/1.53);
 const masseter=bell((a-2.88)/.86)*bell((y-3.13)/1.07)*bell((z-1.13)/1.35);
 const outerMalar=bell((a-2.47)/.91)*bell((y-1.39)/.98)*smooth(.65,2.16,z);
 const philtrumRidge=bell((a-.23)/.24)*bell((y-2.78)/.47)*frontal;
 // The photograph has a round, softly full malar and buccal
 // silhouette. Add lateral fullness below (not inside) the eye orbit,
 // tapering toward the mouth corner and retaining the original chin.
 const cheekFullness=bell((y-1.83)/1.86)*smooth(1.50,3.06,a);
 // Support the lateral malar plane with a broad shallow soft-tissue
 // envelope. A sharp vertical cutoff creates a protruding cheek mound;
 // fade laterally instead so the previously repaired oral pad is untouched.
 const malarSoft=bell((a-2.54)/1.35)*bell((y-1.82)/1.86)*frontal;
 const cheekDepth=.022*malarSoft*smooth(1.65,2.68,a);
 // Match the reference's closer-set, rounder eyes and compact mouth,
 // retaining a continuous deformation across the orbit and oral cavity.
 const dx=x*(-.015*cheeks-.018*jaw+.006*asym*cheeks+.014*cheekFullness)-.094*x*mouth-.210*x*mouthSurround
   +sign*((a-1.61)*(-.028)-.142)*eyes*smooth(0,.72,a)-.040*x*nose-.108*x*ala+.042*x*chinRound+.008*x*cheekSide+.012*x*masseter+.022*nose*frontal;
 const dy=-.43*smooth(.05,2.23,y)-.40*smooth(3.38,5.56,y)
   +(.255+.018*asym)*y*eyes-.045*(y-3.32)*mouth+.155*mouth-.068*nose-.055*chin+(.078+.052*bell((a-1.94)/.59))*browRidge
   +.026*asym*eyes+.034*asym*mouth-.045*tip+.036*columella+.030*(y-2.03)/.28*ala
   -.050*bell((a-.28)/.16)*bell((y-3.03)/.25)*frontal
   +.030*bell(x/.56)*bell((y-3.88)/.26)*frontal;
 const dz=.045*cheeks*frontal+.014*cheekPad+.045*buccalTransition+.032*jaw*frontal+cheekDepth-.095*nose-.092*tip+.122*tipBroad+.089*columella+.047*nasion+.012*cheekSide-.027*masseter-.042*outerMalar-.030*philtrumRidge
   +(.003+.015*bell(x/.66))*mouth-.045*lipCushion+.035*chin;
 return [x+dx,y+dy,z+dz];
}

// A dense, cached oral deformation field. Interpolate position and the
// cofactor normal transform together, so a wide opening stays faithful
// to the nonlinear fit without evaluating dozens of exponentials for
// each moving vertex every frame. Grid spacing is about two millimeters.
export function createReferenceField(){
 const step=.10, low=[-4,1.8,-1.8], dims=[81,52,70], [X,Y,Z]=dims;
 const stride=12,data=new Float32Array(X*Y*Z*stride);
 const at=(x:number,y:number,z:number)=>((z*Y+y)*X+x)*stride;
 for(let z=0;z<Z;z++)for(let y=0;y<Y;y++)for(let x=0;x<X;x++){
   const a=low[0]+x*step,b=low[1]+y*step,c=low[2]+z*step;
   const p=referencePoint(a,b,c),i=at(x,y,z);
   data[i]=p[0]-a;data[i+1]=p[1]-b;data[i+2]=p[2]-c;
 }
 for(let z=0;z<Z;z++)for(let y=0;y<Y;y++)for(let x=0;x<X;x++){
   const i=at(x,y,z),lx=Math.max(0,x-1),hx=Math.min(X-1,x+1),ly=Math.max(0,y-1),hy=Math.min(Y-1,y+1),lz=Math.max(0,z-1),hz=Math.min(Z-1,z+1);
   const ax=at(lx,y,z),bx=at(hx,y,z),ay=at(x,ly,z),by=at(x,hy,z),az=at(x,y,lz),bz=at(x,y,hz);
   const ix=1/((hx-lx)*step),iy=1/((hy-ly)*step),iz=1/((hz-lz)*step);
   const a=1+(data[bx]-data[ax])*ix,b=(data[by]-data[ay])*iy,c=(data[bz]-data[az])*iz;
   const d=(data[bx+1]-data[ax+1])*ix,e=1+(data[by+1]-data[ay+1])*iy,f=(data[bz+1]-data[az+1])*iz;
   const g=(data[bx+2]-data[ax+2])*ix,h=(data[by+2]-data[ay+2])*iy,j=1+(data[bz+2]-data[az+2])*iz;
   data[i+3]=e*j-f*h;data[i+4]=f*g-d*j;data[i+5]=d*h-e*g;
   data[i+6]=c*h-b*j;data[i+7]=a*j-c*g;data[i+8]=b*g-a*h;
   data[i+9]=b*f-c*e;data[i+10]=c*d-a*f;data[i+11]=a*e-b*d;
 }
 function contains(x:number,y:number,z:number){return x>=low[0]&&x<low[0]+(X-1)*step&&y>=low[1]&&y<low[1]+(Y-1)*step&&z>=low[2]&&z<low[2]+(Z-1)*step;}
 function sample(x:number,y:number,z:number,nx:number,ny:number,nz:number,out:Float32Array,i:number){
   const a=(x-low[0])/step,b=(y-low[1])/step,c=(z-low[2])/step;
   const ix=Math.min(X-2,Math.floor(a)),iy=Math.min(Y-2,Math.floor(b)),iz=Math.min(Z-2,Math.floor(c)),u=a-ix,v=b-iy,w=c-iz;
   let px=0,py=0,pz=0,qx=0,qy=0,qz=0;
   for(let k=0;k<8;k++){
     const dx=k&1,dy=(k>>1)&1,dz=(k>>2)&1,j=at(ix+dx,iy+dy,iz+dz);
     const s=(dx?u:1-u)*(dy?v:1-v)*(dz?w:1-w);
     px+=data[j]*s;py+=data[j+1]*s;pz+=data[j+2]*s;
     qx+=(data[j+3]*nx+data[j+4]*ny+data[j+5]*nz)*s;
     qy+=(data[j+6]*nx+data[j+7]*ny+data[j+8]*nz)*s;
     qz+=(data[j+9]*nx+data[j+10]*ny+data[j+11]*nz)*s;
   }
   out[i]=x+px;out[i+1]=y+py;out[i+2]=z+pz;
   const l=Math.hypot(qx,qy,qz)||1;
   out[i+3]=qx/l;out[i+4]=qy/l;out[i+5]=qz/l;
 }
 return {contains,sample};
}

// Freeze the local Jacobian for tiny motions. For a wide jaw opening or
// a strong local press, evaluate the original continuous facial field
// exactly: independent neutral-pose linearizations fold the lower lip.
export function fitReference(source:RenderMesh){
 const origin=source.vertices, target=origin.slice(), n=origin.length/S;
 const base=new Float32Array(n*3), mapped=new Float32Array(n*3);
 const matrix=new Float32Array(n*9), normals=new Float32Array(n*9);
 const eps=.002;
 for(let i=0,k=0,m=0;i<origin.length;i+=S,k+=3,m+=9){
   const x=origin[i],y=origin[i+1],z=origin[i+2];
   base.set([x,y,z],k);const p=referencePoint(x,y,z);mapped.set(p,k);
   const A=referencePoint(x+eps,y,z),B=referencePoint(x,y+eps,z),C=referencePoint(x,y,z+eps);
   const a=(A[0]-p[0])/eps,b=(B[0]-p[0])/eps,c=(C[0]-p[0])/eps;
   const d=(A[1]-p[1])/eps,e=(B[1]-p[1])/eps,f=(C[1]-p[1])/eps;
   const g=(A[2]-p[2])/eps,h=(B[2]-p[2])/eps,j=(C[2]-p[2])/eps;
   matrix.set([a,b,c,d,e,f,g,h,j],m);
   const inv=1/Math.max(.12,a*(e*j-f*h)-b*(d*j-f*g)+c*(d*h-e*g));
   normals.set([(e*j-f*h)*inv,(f*g-d*j)*inv,(d*h-e*g)*inv,
     (c*h-b*j)*inv,(a*j-c*g)*inv,(b*g-a*h)*inv,
     (b*f-c*e)*inv,(c*d-a*f)*inv,(a*e-b*d)*inv],m);
 }
 const mesh:RenderMesh={...source,vertices:target};
 // Portrait fitting lengthens the eyelid aperture vertically, but a real
 // iris, pupil and refracting cornea remain circular. Apply a uniform
 // local similarity to the central optics; outer sclera smoothly merges
 // back into the fitted socket without altering the eye opening.
 const optics=(source.eyeOptics??[]).map(o=>{
   const cx=(o.side?-1:1)*centerX,cz=centerZ+Math.sqrt(radius*radius-irisRadius*irisRadius),anchor=referencePoint(cx,0,cz);
   const dx=referencePoint(cx+eps,0,cz),scale=Math.max(.89,Math.min(1.06,(dx[0]-anchor[0])/eps));
   return {...o,cx,cz,anchor,scale};
 });
 // Bake the fitted lower teeth and gums once. Nonlinear skin refits are
 // appropriate for soft tissue, but enamel must not stretch as it moves.
 const dentalRanges=source.lowerDentalRanges??[];
 const biteNeutral=jawKinematics(source.jawOpen??0);
 const biteAnchor=(k:ReturnType<typeof jawKinematics>)=>{
   const [y,z]=jawPoint(3.70,3.25,k);return referencePoint(0,y,z);
 };
 const neutralAnchor=biteAnchor(biteNeutral);
 const lowerNormals=new Float32Array(dentalRanges.reduce((sum,[a,b])=>sum+3*(b-a)/S,0));
 for(let d=0, j=0;d<dentalRanges.length;d++)for(let i=dentalRanges[d][0];i<dentalRanges[d][1];i+=S,j+=3){
   const m=i/S*9,a=origin[i+3],b=origin[i+4],c=origin[i+5];
   const x=normals[m]*a+normals[m+1]*b+normals[m+2]*c,y=normals[m+3]*a+normals[m+4]*b+normals[m+5]*c,z=normals[m+6]*a+normals[m+7]*b+normals[m+8]*c;
   const n=Math.hypot(x,y,z)||1;lowerNormals.set([x/n,y/n,z/n],j);
 }
 let oralField:ReturnType<typeof createReferenceField>|undefined;
 function update(){
   target.set(origin);
   for(let i=0,k=0,m=0;i<origin.length;i+=S,k+=3,m+=9){
     const x=origin[i]-base[k],y=origin[i+1]-base[k+1],z=origin[i+2]-base[k+2];
     target[i]=mapped[k]+matrix[m]*x+matrix[m+1]*y+matrix[m+2]*z;
     target[i+1]=mapped[k+1]+matrix[m+3]*x+matrix[m+4]*y+matrix[m+5]*z;
     target[i+2]=mapped[k+2]+matrix[m+6]*x+matrix[m+7]*y+matrix[m+8]*z;
     const a=origin[i+3],b=origin[i+4],c=origin[i+5];
     let nx=normals[m]*a+normals[m+1]*b+normals[m+2]*c;
     let ny=normals[m+3]*a+normals[m+4]*b+normals[m+5]*c;
     let nz=normals[m+6]*a+normals[m+7]*b+normals[m+8]*c;
     const motion=Math.abs(x)+Math.abs(y)+Math.abs(z);
     if(motion>.15 || (motion>.035 && (base[k+1]>2.05||origin[i+1]>2.05) && (base[k+2]>.42||origin[i+2]>.42))){
       const ox=origin[i],oy=origin[i+1],oz=origin[i+2];
       if(oy>1.83&&oz>-1.76&&ox>-3.95&&ox<3.95){
         oralField??=createReferenceField();
         if(oralField.contains(ox,oy,oz)){oralField.sample(ox,oy,oz,a,b,c,target,i);continue;}
       }
       const P=referencePoint(ox,oy,oz);
       target[i]=P[0];target[i+1]=P[1];target[i+2]=P[2];
       if(motion>.09){
         const A=referencePoint(ox+eps,oy,oz),B=referencePoint(ox,oy+eps,oz),C=referencePoint(ox,oy,oz+eps);
         const j0=A[0]-P[0],j1=B[0]-P[0],j2=C[0]-P[0],
          j3=A[1]-P[1],j4=B[1]-P[1],j5=C[1]-P[1],
          j6=A[2]-P[2],j7=B[2]-P[2],j8=C[2]-P[2];
         nx=(j4*j8-j5*j7)*a+(j5*j6-j3*j8)*b+(j3*j7-j4*j6)*c;
         ny=(j2*j7-j1*j8)*a+(j0*j8-j2*j6)*b+(j1*j6-j0*j7)*c;
         nz=(j1*j5-j2*j4)*a+(j2*j3-j0*j5)*b+(j0*j4-j1*j3)*c;
       }
     }
     const l=Math.hypot(nx,ny,nz)||1;
     target[i+3]=nx/l;target[i+4]=ny/l;target[i+5]=nz/l;
   }
   for(const eye of optics){
     for(const [range,globe] of [[eye.iris,false],[eye.chamber,false],[eye.cornea,false],[eye.sclera,true]] as const){
       for(let i=range[0];i<range[1];i+=S){
         const q=Math.hypot((2*origin[i+10]-eye.side-.5)/.499,(origin[i+11]-.5)/.499);
         const w=globe?(1-smooth(1.0,1.71,q))*smooth(centerZ+.03,centerZ+.29,origin[i+2]):1;
         if(w<.001)continue;
         const x=eye.anchor[0]+eye.scale*(origin[i]-eye.cx),y=eye.anchor[1]+eye.scale*origin[i+1],z=eye.anchor[2]+eye.scale*(origin[i+2]-eye.cz);
         target[i]+=(x-target[i])*w;target[i+1]+=(y-target[i+1])*w;target[i+2]+=(z-target[i+2])*w;
         const nx=target[i+3]+w*(origin[i+3]-target[i+3]),ny=target[i+4]+w*(origin[i+4]-target[i+4]),nz=target[i+5]+w*(origin[i+5]-target[i+5]),len=Math.hypot(nx,ny,nz)||1;
         target[i+3]=nx/len;target[i+4]=ny/len;target[i+5]=nz/len;
       }
     }
   }
   if(dentalRanges.length){
     const current=jawKinematics(source.jawOpen??0),anchor=biteAnchor(current);
     const cos=current.cos*biteNeutral.cos+current.sin*biteNeutral.sin;
     const sin=current.sin*biteNeutral.cos-current.cos*biteNeutral.sin;
     for(let d=0,j=0;d<dentalRanges.length;d++)for(let i=dentalRanges[d][0];i<dentalRanges[d][1];i+=S,j+=3){
       const k=i/S*3,y=mapped[k+1]-neutralAnchor[1],z=mapped[k+2]-neutralAnchor[2];
       target[i]=mapped[k];target[i+1]=anchor[1]+cos*y+sin*z;target[i+2]=anchor[2]+cos*z-sin*y;
       target[i+3]=lowerNormals[j];target[i+4]=cos*lowerNormals[j+1]+sin*lowerNormals[j+2];target[i+5]=cos*lowerNormals[j+2]-sin*lowerNormals[j+1];
     }
   }
   mesh.probeActive=source.probeActive;
   mesh.jawOpen=source.jawOpen;
 }
 update();
 return {mesh,update};
}
