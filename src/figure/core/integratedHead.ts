import * as THREE from 'three';
import { livePortrait } from '../../artworks/renderers/head/livePortrait';
import { headStrides as S, headPivot } from '../../artworks/renderers/head/geometry';
import { sewBust } from '../../artworks/renderers/head/sewBust';
import { paintIrises, type RenderMesh } from '../../artworks/renderers/head/features';
import { createGpuHead } from '../../artworks/renderers/head/fullHead';
import type { HeadFrame } from '../../artworks/renderers/head/softwareHead';
import { evaluateTorsoPoint } from '../torso/profile';
import { ANATOMY } from './dimensions';
import type { FigureMaterials } from './materials';
import type { FigureRig } from './types';

const UNIT=.023, CENTER=1.600, HEAD_Z=-.008, NECK_Y=1.41, NECK_Z=-.005;
const CUT_ROW=28;
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const smooth=(n:number)=>{const t=clamp(n);return t*t*(3-2*t)};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
export function isPortraitCollar(vertices:Float32Array,a:number,b:number,c:number){return [a,b,c].some(i=>vertices[i*S+7]>.75&&vertices[i*S+1]>4);}
/** Body triangles reuse the original portrait's ring IDs instead of duplicating them. */
export function weldNativeSkinIndices(indices:ArrayLike<number>,bodyRim:number[],collarStart:number,bodyOffset:number):number[]{
 const rim=new Map(bodyRim.map((id,c)=>[id,collarStart+c]));
 const map=(id:number)=>rim.get(id)??bodyOffset+id;
 const result:number[]=[];
 for(let k=0;k<indices.length;k+=3)result.push(map(indices[k]),map(indices[k+2]),map(indices[k+1]));
 return result;
}
export function partitionPortraitDrawStages(vertices:Float32Array,indices:ArrayLike<number>,skinEnd:number,opaqueEnd:number){
 const opaqueIndices:number[]=[],collarIndices:number[]=[],detailIndices:number[]=[];
 for(let k=0;k<indices.length;k+=3){const a=indices[k],b=indices[k+1],c=indices[k+2];(k>=opaqueEnd?detailIndices:k<skinEnd&&isPortraitCollar(vertices,a,b,c)?collarIndices:opaqueIndices).push(a,c,b);}
 return {opaqueIndices,collarIndices,detailIndices};
}

/** The identical live portrait geometry, original GPU program, iris painting,
 * shadow/refraction passes and scalp renderer are submitted DIRECTLY into the
 * body's existing WebGL framebuffer. There is no second head material, texture,
 * separate projection, head replica or screen-space overlay. */
export function attachIntegratedHead(figure:FigureRig,_materials:FigureMaterials,software=false){
 const group=new THREE.Group();group.name='NativePortraitCervicalRig';figure.bones.neck.add(group);
 const rig=livePortrait(),head=rig.ensureMesh();rig.enterBody();
 const bust=rig.getBust(),sewn=sewBust(head,bust),headCount=head.vertices.length/S;
 const body=figure.root.getObjectByName('BodyTorsoNeck') as THREE.SkinnedMesh;
 const bodyGeo=body.geometry,bodyRim=bodyGeo.userData.neckRim as number[],bodyBridge=bodyGeo.userData.neckBridge as number[][];
 const bodyCount=bodyGeo.getAttribute('position').count,bodyOffset=sewn.vertexCount;
 const vertices=new Float32Array((bodyOffset+bodyCount)*S);
 vertices.set(head.vertices);vertices.set(bust.vertices,head.vertices.length);sewn.update(vertices);
 const cutEnd=headCount+(CUT_ROW+1)*bust.columns,collarStart=headCount+CUT_ROW*bust.columns;
 const portraitBind=rig.getPortrait().mesh.bind!,bind=new Float32Array((bodyOffset+bodyCount)*3);
 bind.set(portraitBind.subarray(0,bodyOffset*3));
 const bodyPos=bodyGeo.getAttribute('position'),bodyNorm=bodyGeo.getAttribute('normal'),si=bodyGeo.getAttribute('skinIndex'),sw=bodyGeo.getAttribute('skinWeight');
 const restBridge=bodyBridge.map(r=>r.map(i=>new THREE.Vector3(bodyPos.getX(i),bodyPos.getY(i),bodyPos.getZ(i))));
 const initialRim=restBridge.at(-1)!;
 const smoothNeckIds=new Set<number>(),normalFaces:number[]=[];

 const headTorso:number[]=[];
 for(let k=0;k<sewn.torso.length;k+=3){const a=sewn.torso[k],b=sewn.torso[k+1],c=sewn.torso[k+2];if(a<cutEnd&&b<cutEnd&&c<cutEnd)headTorso.push(a,b,c);}
 const mesh:RenderMesh={...head,vertices,indices:new Uint32Array(0),bind,pickVertices:bodyOffset+bodyCount};
 let previousIndex:THREE.BufferAttribute|null=null;
 function rebuildIndices(){
   const bodyIndices=bodyGeo.index!;
   if(previousIndex===bodyIndices)return false;previousIndex=bodyIndices;
   const index:number[]=[];

   // Every body triangle is rendered in the SAME original portrait material.
   // The cervical triangles reuse the head ring's actual vertex IDs. There is
   // one topologically joined skin surface with no second neck, no overlap.
   for(const id of weldNativeSkinIndices(bodyIndices.array,bodyRim,collarStart,bodyOffset))index.push(id);
   for(const i of headTorso)index.push(i);
   mesh.bustIndexCount=index.length;
   for(const i of sewn.seam)index.push(i);
   for(const i of sewn.retained)index.push(i);
   mesh.skinIndices=index.length;
   const offset=mesh.skinIndices-head.skinIndices;
   for(let k=head.skinIndices;k<head.indices.length;k++)index.push(head.indices[k]);
   mesh.indices=new Uint32Array(index);
   mesh.pickEnd=head.pickEnd+offset;mesh.browStart=head.browStart+offset;mesh.detailStart=head.detailStart+offset;mesh.toolStart=head.toolStart+offset;mesh.glassStart=head.glassStart+offset;
   smoothNeckIds.clear();normalFaces.length=0;
   for(let row=Math.round(bust.rows*.31)+1;row<=CUT_ROW;row++)for(let c=0;c<bust.columns;c++)smoothNeckIds.add(headCount+row*bust.columns+c);
   for(const ring of bodyBridge.slice(0,-1))for(const i of ring)smoothNeckIds.add(bodyOffset+i);
   // Both source-side neck and bridge normals are accumulated from the same
   // oriented triangles. No normal discontinuity at the source boundary.
   for(const i of bodyGeo.userData.neckSourceBoundary as number[])smoothNeckIds.add(bodyOffset+i);
   for(let i=0;i<bodyCount;i++){const x=Math.abs(bodyPos.getX(i)),y=bodyPos.getY(i);if(y>1.382&&y<1.433&&x<.10)smoothNeckIds.add(bodyOffset+i);}

   for(let k=0;k<mesh.skinIndices;k+=3)if(smoothNeckIds.has(index[k])||smoothNeckIds.has(index[k+1])||smoothNeckIds.has(index[k+2]))normalFaces.push(index[k],index[k+1],index[k+2]);
   return true;
 }
 rebuildIndices();
 // Bind-space coordinates and material properties are shared with the original
 // bust skin, including follicular microstructure, pigment and finite light.
 for(let i=0;i<bodyCount;i++){
    const x=bodyPos.getX(i),y=bodyPos.getY(i),z=bodyPos.getZ(i),k=(bodyOffset+i)*S;
    const px=x/UNIT,py=(CENTER-y)/UNIT,pz=(z-HEAD_Z)/UNIT;
    const front=Math.max(0,Math.cos(Math.atan2(x,z+.018)));
    bind.set([px,py,pz],(bodyOffset+i)*3);
    vertices.set([px,py,pz,bodyNorm.getX(i),-bodyNorm.getY(i),bodyNorm.getZ(i),front,1.5,.28+.10*front,0,
      px,py,0,0,0,.035+.052*front],k);
 }
 const worldHead=new THREE.Matrix4(),headInverse=new THREE.Matrix4();
 const nativeLocal=new THREE.Matrix4().compose(new THREE.Vector3(0,CENTER-NECK_Y,HEAD_Z-NECK_Z),new THREE.Quaternion(),new THREE.Vector3(UNIT,-UNIT,UNIT));
 const rootRow=Math.round(bust.rows*.31),neckChains:number[][]=[];
 for(let c=0;c<bodyRim.length;c++){const ids:number[]=[];for(let r=rootRow;r<=CUT_ROW;r++)ids.push(headCount+r*bust.columns+c);for(let r=bodyBridge.length-2;r>=0;r--)ids.push(bodyOffset+bodyBridge[r][c]);neckChains.push(ids);}
 const normalM=new THREE.Matrix3(),localBodyPoint=new THREE.Vector3(),localBodyNormal=new THREE.Vector3(),target=new THREE.Vector3(),delta=new THREE.Vector3();
 function updateCervicalBridge(){
   // The actual 3D original neck's neutral profile is untouched. Only its
   // anatomical connection into the upper body follows live throat motion.
   for(let c=0;c<bodyRim.length;c++){
      const k=(collarStart+c)*S;
      target.set(vertices[k]*UNIT,CENTER-vertices[k+1]*UNIT,HEAD_Z+vertices[k+2]*UNIT);
      delta.copy(target).sub(initialRim[c]);
      for(let r=0;r<bodyBridge.length;r++){
         const i=bodyBridge[r][c],p=restBridge[r][c],f=(r+1)/bodyBridge.length;
         bodyPos.setXYZ(i,p.x+delta.x*smooth(f),p.y+delta.y*smooth(f),p.z+delta.z*smooth(f));
      }
   }
   bodyPos.needsUpdate=true;
 }
 function updateBodySkin(){
   figure.root.updateMatrixWorld(true);figure.skeleton.update();worldHead.multiplyMatrices(group.matrixWorld,nativeLocal);headInverse.copy(worldHead).invert();
   normalM.setFromMatrix4(headInverse);
   const matrices=figure.skeleton.boneMatrices!;
   for(let i=0;i<bodyCount;i++){
     const x=bodyPos.getX(i),y=bodyPos.getY(i),z=bodyPos.getZ(i),nx=bodyNorm.getX(i),ny=bodyNorm.getY(i),nz=bodyNorm.getZ(i);
     let X=0,Y=0,Z=0,NX=0,NY=0,NZ=0;
     for(let a=0;a<4;a++){const w=sw.getComponent(i,a);if(w<1e-6)continue;const j=si.getComponent(i,a)*16;
       X+=w*(matrices[j]*x+matrices[j+4]*y+matrices[j+8]*z+matrices[j+12]);
       Y+=w*(matrices[j+1]*x+matrices[j+5]*y+matrices[j+9]*z+matrices[j+13]);
       Z+=w*(matrices[j+2]*x+matrices[j+6]*y+matrices[j+10]*z+matrices[j+14]);
       NX+=w*(matrices[j]*nx+matrices[j+4]*ny+matrices[j+8]*nz);
       NY+=w*(matrices[j+1]*nx+matrices[j+5]*ny+matrices[j+9]*nz);
       NZ+=w*(matrices[j+2]*nx+matrices[j+6]*ny+matrices[j+10]*nz);
     }
     localBodyPoint.set(X,Y,Z).applyMatrix4(headInverse);localBodyNormal.set(NX,NY,NZ).applyMatrix3(normalM).normalize();
     const k=(bodyOffset+i)*S;vertices[k]=localBodyPoint.x;vertices[k+1]=localBodyPoint.y;vertices[k+2]=localBodyPoint.z;vertices[k+3]=localBodyNormal.x;vertices[k+4]=localBodyNormal.y;vertices[k+5]=localBodyNormal.z;
   }
   // Smooth the actual connected skin around its cervical join. No added
   // neck geometry: the one shared surface is corrected in place.
   for(let row=rootRow+1;row<=CUT_ROW;row++)for(let c=0;c<bust.columns;c++){
      const localIndex=(row*bust.columns+c)*S,k=head.vertices.length+localIndex;
      vertices[k]=bust.vertices[localIndex];vertices[k+1]=bust.vertices[localIndex+1];vertices[k+2]=bust.vertices[localIndex+2];
   }
   for(let pass=0;pass<5;pass++){
     for(const ids of neckChains){
       const copy=ids.map(i=>[vertices[i*S],vertices[i*S+1],vertices[i*S+2]]);
       for(let i=1;i<ids.length-1;i++){
         const k=ids[i]*S,a=copy[i-1],b=copy[i],c=copy[i+1],d=c[1]-a[1];
         if(d<.0001)continue;
         const t=clamp((b[1]-a[1])/d),w=.70;
         vertices[k]=mix(b[0],mix(a[0],c[0],t),w);vertices[k+2]=mix(b[2],mix(a[2],c[2],t),w);
       }
     }
   }
   // At the shared rim both sides now use the same area-weighted surface
   // normal, reconstructed from the genuine joined triangles.
   const normals=new Map<number,THREE.Vector3>();
   for(const i of smoothNeckIds)normals.set(i,new THREE.Vector3());
   for(let j=0;j<normalFaces.length;j+=3){
      const a=normalFaces[j],b=normalFaces[j+1],c=normalFaces[j+2],A=a*S,B=b*S,C=c*S;
      const ux=vertices[B]-vertices[A],uy=vertices[B+1]-vertices[A+1],uz=vertices[B+2]-vertices[A+2];
      const vx=vertices[C]-vertices[A],vy=vertices[C+1]-vertices[A+1],vz=vertices[C+2]-vertices[A+2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      for(const i of [a,b,c]){const n=normals.get(i);if(n){n.x+=nx;n.y+=ny;n.z+=nz;}}
   }
   for(const [i,n] of normals){const k=i*S;n.normalize();if(n.x*vertices[k+3]+n.y*vertices[k+4]+n.z*vertices[k+5]<0)n.negate();vertices[k+3]=n.x;vertices[k+4]=n.y;vertices[k+5]=n.z;}

 }
 updateCervicalBridge();
 const capture=document.createElement('canvas');capture.width=1536;capture.height=768;const paint=capture.getContext('2d')!;
 let gaze:{x:number;y:number}|undefined;
 const gazeOrigin=new THREE.Vector3(),gazeScale=new THREE.Vector3();
 let gpu:ReturnType<typeof createGpuHead>|undefined,lastRevision=-1,seenRevision=-1,w=0,h=0,next=0,last=0,lighting='studio',visible=true,close=false,failed=false;
 const local=new THREE.Matrix4().compose(new THREE.Vector3(0,CENTER-NECK_Y,HEAD_Z-NECK_Z),new THREE.Quaternion(),new THREE.Vector3(UNIT,-UNIT,UNIT));
 const mv=new THREE.Matrix4(),projection=new THREE.Matrix4(),view=new Float32Array(9),matrix=new Float32Array(16),center=new THREE.Vector3(),cameraPos=new THREE.Vector3();
 function update(t:number,dt:number,show:boolean,near=false,light='studio'){
   visible=show;group.visible=show;close=near;lighting=light;if(!show)return;
   const entering=rig.mode!=='body';if(entering){rig.enterBody();last=t;}
   const period=software?(near?.18:.32):(near?.05:.10);
   if(entering||t>=next){next=t+period;rig.sampleBody(Math.max(.016,Math.min(period,t-last)),gaze);last=t;}
   if(seenRevision!==rig.revision){
     seenRevision=rig.revision;vertices.set(head.vertices);vertices.set(bust.vertices,head.vertices.length);sewn.update(vertices);
     updateCervicalBridge();mesh.probeActive=head.probeActive;mesh.jawOpen=head.jawOpen;
   }
 }
 function draw(renderer:THREE.WebGLRenderer,camera:THREE.Camera,time:number){
   if(!visible||failed)return;
   // Body color and depth already exist. Original portrait writes to the same
   // framebuffer and honors foreground arms, clothes, jaw and hair depth.
   renderer.resetState();
   const gl=renderer.getContext() as WebGL2RenderingContext;
   try{
     if(!gpu){gpu=createGpuHead(capture,rig,{gl,canvas:renderer.domElement});if(!gpu){failed=true;renderer.domElement.dataset.headRenderer='unavailable';return;}lastRevision=-1;}
     if(w!==renderer.domElement.width||h!==renderer.domElement.height){w=renderer.domElement.width;h=renderer.domElement.height;gpu.resize(w,h,1);}
     const pose=rig.renderer.facialPose?.();if(pose&&lastRevision===-1){paintIrises(paint,pose.eyes);gpu.faceUpdated();}
     const topologyChanged=rebuildIndices();updateBodySkin();gpu.setMesh(mesh,lastRevision===-1||topologyChanged,topologyChanged||lastRevision!==seenRevision?0:(headCount+rootRow*bust.columns)*S);lastRevision=seenRevision;
     group.updateWorldMatrix(true,false);camera.updateMatrixWorld(true);
     mv.multiplyMatrices(camera.matrixWorldInverse,group.matrixWorld).multiply(local);
     projection.multiplyMatrices(camera.projectionMatrix,mv);matrix.set(projection.elements);
     const m=mv.elements;
     for(let c=0;c<3;c++){view[c*3]=m[c*4]/UNIT;view[c*3+1]=-m[c*4+1]/UNIT;view[c*3+2]=m[c*4+2]/UNIT;}
     center.set(0,headPivot.y,headPivot.z).applyMatrix4(projection);cameraPos.set(0,headPivot.y,headPivot.z).applyMatrix4(mv);
     const fit=Math.abs(camera.projectionMatrix.elements[5])*UNIT*h*.5/Math.max(.08,-cameraPos.z);
     const yaw=Math.atan2(view[6],view[0]),pitch=Math.atan2(view[5],view[4]);
     const frame:HeadFrame={mesh,details:close,viewRevision:seenRevision,fit,centerX:(center.x*.5+.5)*w,centerY:(.5-center.y*.5)*h,
       yawCos:Math.cos(yaw),yawSin:Math.sin(yaw),pitchCos:Math.cos(pitch),pitchSin:Math.sin(pitch),
       contact:[0,0,0,0],pressNormal:[0,0,1],shear:[0,0,0],muscle:rig.renderer.headMotion?.()??[0,0,0],
       lightingMode:lighting==='daylight'?13:lighting==='warm'?14:0,bodyProjection:matrix,bodyView:view};
     gpu.draw(null,frame,w,h,time,software,false);
     renderer.domElement.dataset.headRenderer='original-portrait-gpu';
   }catch(e){console.error('Original portrait rendering failed',e);failed=true;renderer.domElement.dataset.headRenderer='unavailable';}
   finally{renderer.resetState();}
 }
 group.userData.portraitRig=rig;group.userData.source='original portrait GPU pipeline, shared depth';
 function setPointer(x:number,y:number,camera:THREE.Camera){
   group.updateWorldMatrix(true,false);camera.updateMatrixWorld(true);
   gazeOrigin.set(0,.14,.045).applyMatrix4(group.matrixWorld).project(camera);
   gazeScale.set(.08,.14,.045).applyMatrix4(group.matrixWorld).project(camera);
   const scale=Math.max(.12,Math.abs(gazeScale.x-gazeOrigin.x)*3.4);
   const yaw=new THREE.Vector3(0,0,1).transformDirection(group.matrixWorld).transformDirection(camera.matrixWorldInverse);
   const direction=yaw.z>=0?1:-1;
   gaze={x:Math.max(-1,Math.min(1,(x-gazeOrigin.x)/scale*direction)),y:Math.max(-1,Math.min(1,(gazeOrigin.y-y)/scale))};
 }
 return {group,update,draw,setPointer,clearPointer(){gaze=undefined;},dispose(){gpu?.dispose();group.removeFromParent();}};
}
