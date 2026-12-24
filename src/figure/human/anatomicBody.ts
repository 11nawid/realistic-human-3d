import {kurtiNeckline} from './referenceKurti';
import * as THREE from 'three';
import source from './bodyAsset.json';
import { ANATOMY, FINGER_NAMES } from '../core/dimensions';
import { evaluateTorsoPoint } from '../torso/profile';
import { livePortrait } from '../../artworks/renderers/head/livePortrait';
import { fragment as portraitFragment } from '../../artworks/renderers/head/lighting';
import { pigmentSize } from '../../artworks/renderers/head/complexion';
import { skinMicroSize } from '../../artworks/renderers/head/skinMicrodetail';
import type { FigureMaterials } from '../core/materials';
import type { BodyPartView, BuildContext, CharacterPose, OutfitId, SoftTissueState } from '../core/types';

const TAU=Math.PI*2, RIM=104;
const P=source.positions, N=source.normals, originalCount=P.length/3;
const V=new THREE.Vector3(), Q=new THREE.Quaternion();
const d=(x:number)=>Math.max(0,Math.min(1,x));
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const smooth=(a:number,b:number,x:number)=>{const t=d((x-a)/(b-a));return t*t*(3-2*t);};

export function configureHumanFingerRig(ctx:Pick<BuildContext,'bones'|'restQuats'|'skeleton'|'root'>){
  const j=source.fingerJoints as Record<string,number[][]>;
  for(const side of ['left','right'])for(const f of FINGER_NAMES)for(let k=1;k<=3;k++){
    const bone=ctx.bones[`${side}_${f}_${k}`], entry=j[bone.name]; if(!entry)continue;
    ctx.root.updateMatrixWorld(true);
    const start=new THREE.Vector3(...entry[0]),end=new THREE.Vector3(...entry[1]),parent=bone.parent!;
    // Local -Y follows the genuine phalanx direction; Z remains the finger's lateral flexion axis.
    const y=start.clone().sub(end).normalize(), z=new THREE.Vector3(0,0,1).addScaledVector(y,-y.z).normalize();
    const x=y.clone().cross(z).normalize();
    const worldQ=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
    const parentQ=parent.getWorldQuaternion(new THREE.Quaternion());
    bone.position.copy(parent.worldToLocal(start));
    bone.quaternion.copy(parentQ.invert().multiply(worldQ));
    ctx.restQuats[bone.name]=bone.quaternion.clone();
  }
  ctx.root.updateMatrixWorld(true); ctx.skeleton.calculateInverses();
}
function tex(bytes:Uint8Array|Uint8ClampedArray,w:number,h:number,repeat=false){
  const t=new THREE.DataTexture(new Uint8Array(bytes),w,h);
  t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;
  if(repeat)t.wrapS=t.wrapT=THREE.RepeatWrapping;t.needsUpdate=true;return t;
}
/** Use the original portrait's actual fragment material and skin microstructure
 * rather than the old mannequin's PBR palette. Three supplies only skeleton and projection. */
export function makeAnatomicSkin(){
  const portrait=livePortrait(),p=tex(portrait.pigment(),pigmentSize,pigmentSize),m=tex(portrait.microSurface(),skinMicroSize,skinMicroSize,true);
  const dummy=tex(new Uint8Array([255,0,0,0]),1,1);
  const uniforms={face:{value:dummy},shadowMap:{value:dummy},underGlass:{value:dummy},browContact:{value:dummy},
    complexion:{value:p},microSkin:{value:m},screenPixel:{value:new THREE.Vector2(1/1200,1/800)},scale:{value:new THREE.Vector2(.04,.04)},
    yaw:{value:new THREE.Vector2(1,0)},pitch:{value:new THREE.Vector2(1,0)},refracting:{value:0},lightingMode:{value:0},shadowPass:{value:0},externalCamera:{value:0}};
  const a=portraitFragment.indexOf('vec3 transport('),b=portraitFragment.indexOf('// The iris texture',a);
  const fragment= (portraitFragment.slice(0,a)+'vec3 transport(float c,float t,float e){return vec3(0.,max(0.,c),max(0.,-c));}\n'+portraitFragment.slice(b))
    .replace(/\bpatch\b/g,'dermalPatch').replace('float faceMask=smoothstep(0.72,2.26,world.z)*smoothstep(-2.5,-1.7,world.y);','float faceMask=0.0;');
  const vertex=`
    #include <common>
    #include <skinning_pars_vertex>
    varying vec3 world,surfaceNormal,lightCoord;
    varying vec4 material,skin;
    varying vec2 atlas;
    varying float shaftAlpha,rootOcclusion,earTissue;
    void main(){
      #include <skinbase_vertex>
      vec3 objectNormal=normal;
      #include <skinnormal_vertex>
      vec3 transformed=position;
      #include <skinning_vertex>
      vec3 n=normalize(normalMatrix*objectNormal);
      world=vec3(position.x,(1.618-position.y),position.z)/.023;
      surfaceNormal=vec3(n.x,-n.y,n.z);
      material=vec4(0.,1.5,.33,0.);skin=vec4(0.,0.,0.,.06);
      atlas=vec2(0.);lightCoord=vec3(.5);
      shaftAlpha=1.;rootOcclusion=0.;earTissue=0.;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(transformed,1.);
    }
  `;
  const mat=new THREE.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms,toneMapped:false,side:THREE.DoubleSide});
  const vp=new THREE.Vector2(), pos=new THREE.Vector3();
  function update(renderer:THREE.WebGLRenderer,camera:THREE.Camera,mesh:THREE.Object3D){
    renderer.getDrawingBufferSize(vp);uniforms.screenPixel.value.set(1/Math.max(1,vp.x),1/Math.max(1,vp.y));
    mesh.getWorldPosition(pos);pos.y+=1.0;pos.applyMatrix4(camera.matrixWorldInverse);
    const dist=Math.max(.12,-pos.z);uniforms.scale.value.set(Math.abs(camera.projectionMatrix.elements[0])*.023/dist, Math.abs(camera.projectionMatrix.elements[5])*.023/dist);
    const light=document.body.dataset.lighting;
    uniforms.lightingMode.value=light==='daylight'?13:light==='warm'?14:0;
  }
  return {mat,update,dispose(){p.dispose();m.dispose();dummy.dispose();mat.dispose();}};
}
function skinAttributes(ctx:BuildContext){
 const si=new Uint16Array(source.skinIndex.length),sw=new Float32Array(source.skinWeight);
 for(let i=0;i<si.length;i++)si[i]=ctx.boneIdx[source.boneNames[source.skinIndex[i]]]??ctx.boneIdx.chest;
 // Coherent weights taper to the cervical bone before the shared cut, so a
 // head turn cannot twist individual neighboring triangles independently.
 for(let i=0;i<P.length/3;i++){
   const x=Math.abs(P[i*3]),y=P[i*3+1],t=smooth(1.365,1.425,y)*(1-smooth(.072,.115,x));
   if(t<.001)continue;
   const weights=new Map<number,number>();for(let j=0;j<4;j++)weights.set(si[i*4+j],(weights.get(si[i*4+j])??0)+sw[i*4+j]*(1-t));
   const id=ctx.boneIdx.neck;weights.set(id,(weights.get(id)??0)+t);
   const ranked=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4),sum=ranked.reduce((s,e)=>s+e[1],0)||1;
   for(let j=0;j<4;j++){si[i*4+j]=ranked[j]?.[0]??id;sw[i*4+j]=(ranked[j]?.[1]??0)/sum;}
 }
 return {si,sw};
}
function uvFor(x:number,y:number,z:number){return [(.5+Math.atan2(x,z)/TAU+1)%1,y*2.4];}
function attach(ctx:BuildContext, name:string, index:number[], positions:Float32Array, normal:Float32Array, si:Uint16Array, sw:Float32Array, mat:THREE.Material, grab:any){
 const g=new THREE.BufferGeometry(), n=positions.length/3, uv=new Float32Array(n*2), color=new Float32Array(n*3).fill(1);
 for(let i=0;i<n;i++)uv.set(uvFor(positions[i*3],positions[i*3+1],positions[i*3+2]),i*2);
 g.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
 g.setAttribute('normal',new THREE.BufferAttribute(normal,3));
 g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
 g.setAttribute('color',new THREE.BufferAttribute(color,3));
 g.setAttribute('skinIndex',new THREE.BufferAttribute(si,4));
 g.setAttribute('skinWeight',new THREE.BufferAttribute(sw,4));
 g.setIndex(index);
 return ctx.attachSkinned(name,g,mat,grab);
}
export function buildAnatomicBody(ctx:BuildContext,materials:FigureMaterials){
 const {si,sw}=skinAttributes(ctx), skin=makeAnatomicSkin();
 const basePos=new Float32Array(P), baseNorm=new Float32Array(N);
 const all=Object.values(source.parts).flat() as number[];
 // Replace the source head with the original portrait's exact 104-point neck.
 const boundary=source.neckBoundary, ring:number[]=[],bridge:number[][]=[];
 const bust=livePortrait().getBust();bust.pose(0,0,0,0,0,0);
 const headRing=(r:number,c:number)=>{const k=(r*bust.columns+c)*16,v=bust.vertices;return new THREE.Vector3(v[k]*.023,1.600-v[k+1]*.023,v[k+2]*.023-.008);};
 // Measured source rim is about 131 mm wide while the portrait rim is
 // about 100 mm. Spreading the correction down the native upper neck
 // avoids a sudden steep ring immediately below the portrait. Preserve
 // the collarbones and head dimensions; no overlapping geometry is added.
 const sourceHalf=Math.max(...boundary.map(i=>Math.abs(basePos[i*3])));
 const headHalf=Math.max(...Array.from({length:RIM},(_,c)=>Math.abs(headRing(28,c).x)));
 const match=Math.max(.72,Math.min(1,headHalf/sourceHalf));
 for(let i=0;i<originalCount;i++){
   const k=i*3,x=basePos[k],y=basePos[k+1],blend=smooth(1.362,1.425,y)*(1-smooth(.077,.116,Math.abs(x)));
   basePos[k]=x*(1-(1-match)*.68*blend);
 }
 const index=all.slice(), pos=Array.from(basePos),norm=Array.from(baseNorm),skinIds=Array.from(si),skinWeights=Array.from(sw);
 const centerZ=(Math.min(...boundary.map(i=>P[i*3+2]))+Math.max(...boundary.map(i=>P[i*3+2])))*.5;
 const angle=(i:number)=>(Math.atan2(pos[i*3],pos[i*3+2]-centerZ)+TAU)%TAU;
 const b=[...boundary].sort((a,b)=>angle(a)-angle(b));
 function sample(a:number){
  let at=b.findIndex(i=>angle(i)>a);if(at<0)at=0;
  const id0=b[(at+b.length-1)%b.length],id1=b[at];let a0=angle(id0),a1=angle(id1);
  if(a1<=a0)a1+=TAU;if(a<a0)a+=TAU;
  const f=d((a-a0)/Math.max(1e-6,a1-a0));
  return new THREE.Vector3(basePos[id0*3],basePos[id0*3+1],basePos[id0*3+2]).lerp(new THREE.Vector3(basePos[id1*3],basePos[id1*3+1],basePos[id1*3+2]),f);
 }
 // Source boundary is consistently clockwise opposite the new strip.
 // Never flip individual triangles on a curved surface: that creates literal
 // holes under back-face culling when local normals cross the radial vector.
 function triangle(a:number,b:number,c:number){index.push(a,b,c);}
 // The portrait's actual neck is 20 mm farther back than the old body.
 // Use the exact original 28th neck course, never an invented circular collar.
 // Ten cubic transitional courses bridge from the lower source neck and match
 // the original surface tangent at the upper rim.
 const curveData=new Map<number,{p:THREE.Vector3;q:THREE.Vector3;tangent:THREE.Vector3;tangent0:THREE.Vector3}>();
 for(let r=1;r<=10;r++){
  const ids:number[]=[],t=r/10,t2=t*t,t3=t2*t;
  for(let c=0;c<RIM;c++){
   const a=c/RIM*TAU;let cached=curveData.get(c);if(!cached){const p=sample(a),q=headRing(28,c),prev=headRing(27,c);
   const dy=Math.max(.015,q.y-p.y),tangent=prev.clone().sub(q).multiplyScalar(dy/Math.max(.0007,prev.y-q.y));
   // The actual boundary's averaged outward normal yields the meridional
   // slope. Adjacent rings use a coherent low-frequency curve rather than
   // the nearest single body vertex (which caused vertical folds).
   const radial=new THREE.Vector3(Math.sin(a),0,Math.cos(a)),nn=new THREE.Vector3();
   let sum=0;
   for(const id of b){const da=Math.atan2(Math.sin(angle(id)-a),Math.cos(angle(id)-a));if(Math.abs(da)>.48)continue;
     const f=Math.exp(-((da/.19)**2));nn.addScaledVector(new THREE.Vector3(N[id*3],N[id*3+1],N[id*3+2]),f);sum+=f;}
   if(sum>0)nn.multiplyScalar(1/sum).normalize();
   const slope=Math.max(-.8,Math.min(.8,-nn.y/Math.max(.30,nn.dot(radial))));
   const tangent0=radial.multiplyScalar(dy*slope);tangent0.y=dy;
   // Limit both endpoint slopes to the difference between running courses.
   // The slope cap avoids overshoot and ridges while preserving the neck.
   for(const axis of ['x','z'] as const){const change=q[axis]-p[axis],cap=Math.max(.004,2.1*Math.abs(change));tangent0[axis]=Math.max(-cap,Math.min(cap,tangent0[axis]));tangent[axis]=Math.max(-cap,Math.min(cap,tangent[axis]));}
   cached={p,q,tangent,tangent0};curveData.set(c,cached);}const {p,q,tangent,tangent0}=cached;
   const v=new THREE.Vector3().addScaledVector(p,2*t3-3*t2+1).addScaledVector(tangent0,t3-2*t2+t).addScaledVector(q,-2*t3+3*t2).addScaledVector(tangent,t3-t2);
   v.y=mix(p.y,q.y,t); // consistent increasing axial coordinate
   if(r===10)v.copy(q);
   ids.push(pos.length/3);pos.push(v.x,v.y,v.z);norm.push(Math.sin(a),0,Math.cos(a));skinIds.push(ctx.boneIdx.neck,0,0,0);skinWeights.push(1,0,0,0);
  }
  bridge.push(ids);
 }
 ring.push(...bridge[bridge.length-1]);
 let i=0,j=0,first=bridge[0];
 while(i<b.length||j<first.length){
  const na=i<b.length?(i+1<b.length?angle(b[i+1]):TAU):Infinity,nb=j<first.length?(j+1)/RIM*TAU:Infinity;
  if(na<=nb){triangle(b[i%b.length],b[(i+1)%b.length],first[j%RIM]);i++;}
  else{triangle(b[i%b.length],first[(j+1)%RIM],first[j%RIM]);j++;}
 }
 for(let r=0;r<bridge.length-1;r++)for(let c=0;c<RIM;c++){
  const n=(c+1)%RIM,a=bridge[r][c],b=bridge[r][n],d=bridge[r+1][n],e=bridge[r+1][c];triangle(a,b,e);triangle(b,d,e);
 } const referenceVisible:number[]=[];
 for(let i=0;i<all.length;i+=3){
   const a=all[i],b=all[i+1],c=all[i+2],x=(P[a*3]+P[b*3]+P[c*3])/3,y=(P[a*3+1]+P[b*3+1]+P[c*3+1])/3,z=(P[a*3+2]+P[b*3+2]+P[c*3+2])/3;
   let arm=0;for(const id of [a,b,c])for(let k=0;k<4;k++){const name=source.boneNames[source.skinIndex[id*4+k]];if(name.endsWith('Shoulder')||name.endsWith('Elbow')||name.endsWith('Wrist')||name.includes('_'))arm+=source.skinWeight[id*4+k]/3;}
   const theta=Math.atan2(x,z),f=Math.max(0,Math.cos(theta)),s=Math.abs(Math.sin(theta));
   const neckline=kurtiNeckline(x,z);
   if(y>1.24||arm>.48&&y<1.025||y<.085)referenceVisible.push(a,b,c);
 }
 referenceVisible.push(...index.slice(all.length));
 const body=attach(ctx,'BodyTorsoNeck',index,new Float32Array(pos),new Float32Array(norm),new Uint16Array(skinIds),new Float32Array(skinWeights),skin.mat,{kind:'chest'});
 body.geometry.userData.neckRim=ring;body.geometry.userData.neckBridge=bridge;body.geometry.userData.neckSourceBoundary=b;body.geometry.userData.anatomic=true;body.userData.nativeSkin=true;body.geometry.computeVertexNormals();
 const setSkinRender=(mesh:THREE.SkinnedMesh)=>{mesh.onBeforeRender=(renderer,_,camera)=>skin.update(renderer,camera,mesh);};
 setSkinRender(body);
 const parts:Record<string,THREE.SkinnedMesh>={};
 for(const [part,indices] of Object.entries(source.parts)){
   const m=attach(ctx,`Anatomic_${part}`,indices,basePos.slice(),baseNorm.slice(),si.slice(),sw.slice(),skin.mat,{kind:part==='hands'?'hand':part==='arms'?'upperArm':part==='feet'?'foot':part==='legs'?'thigh':'chest'});
   parts[part]=m;setSkinRender(m);m.visible=false;
 }
 const shirtMat=materials.tank.clone();shirtMat.color.set('#a7a5a1');shirtMat.normalScale.set(.4,.4);shirtMat.roughness=.88;
 const trouserMat=materials.shorts.clone();trouserMat.color.set('#555e70');trouserMat.normalScale.set(.42,.42);trouserMat.roughness=.9;
 function garment(name:string,tri:number[],material:THREE.Material,kind:'tankTop'|'shorts',ease:number){
   const p=basePos.slice();
   for(let i=0;i<originalCount;i++){
     const k=i*3,y=p[k+1],fold=Math.sin(y*79+p[k]*19)*Math.sin(y*21+p[k+2]*37);
     const offset=ease+(kind==='shorts'?.006*smooth(.65,.18,y):0)+.0012*fold;
     for(let a=0;a<3;a++)p[k+a]+=baseNorm[k+a]*offset;
   }
   const edgeCount=new Map<string,{a:number,b:number,n:number}>();
   for(let k=0;k<tri.length;k+=3)for(const [a,b] of [[tri[k],tri[k+1]],[tri[k+1],tri[k+2]],[tri[k+2],tri[k]]]){
       const key=a<b?a+':'+b:b+':'+a,entry=edgeCount.get(key);
       if(entry)entry.n++;else edgeCount.set(key,{a,b,n:1});
   }
   const neighbors=new Map<number,number[]>();
   for(const {a,b,n} of edgeCount.values())if(n===1){if(!neighbors.has(a))neighbors.set(a,[]);if(!neighbors.has(b))neighbors.set(b,[]);neighbors.get(a)!.push(b);neighbors.get(b)!.push(a);}
   for(let pass=0;pass<5;pass++){
     const before=p.slice();
     for(const [i,nb] of neighbors){if(nb.length!==2)continue;const k=i*3;
       for(let a=0;a<3;a++)p[k+a]=before[k+a]*.46+(before[nb[0]*3+a]+before[nb[1]*3+a])*.27;
       // Keep material outside the body while softening the jagged edge.
       const clearance=(p[k]-basePos[k])*baseNorm[k]+(p[k+1]-basePos[k+1])*baseNorm[k+1]+(p[k+2]-basePos[k+2])*baseNorm[k+2];
       const extra=Math.max(0,ease*.86-clearance);
       for(let a=0;a<3;a++)p[k+a]+=baseNorm[k+a]*extra;
     }
   }
   const mesh=attach(ctx,name,tri,p,baseNorm.slice(),si.slice(),sw.slice(),material,{kind});
   mesh.geometry.computeVertexNormals();return {mesh,base:p.slice()};
 }
 const shirt=garment('AnatomicKnitShirt',source.shirt,shirtMat,'tankTop',.007);
 const trousers=garment('AnatomicTrousers',source.trousers,trouserMat,'shorts',.010);
 const palettes:Record<OutfitId,[string,string]>={butter:['#c7bdb0','#555e70'],magenta_kurti:['#a8395b','#384c61'],rose_chikankari:['#b87184','#45444c'],white_floral:['#e9e0d3','#8a8d91'],yellow_hoodie:['#c6ac58','#41556e']};
 function setOutfit(id:OutfitId){const c=palettes[id];shirtMat.color.set(c[0]);trouserMat.color.set(c[1]);}
 function setView(part:BodyPartView,referenceOutfit=false){
   body.visible=false;body.userData.nativeSkinVisible=part==='full';const activeIndex=referenceOutfit?referenceVisible:index;if(body.geometry.userData.referenceOutfit!==referenceOutfit){body.geometry.setIndex(activeIndex);body.geometry.userData.referenceOutfit=referenceOutfit;}
   for(const [name,mesh] of Object.entries(parts))mesh.visible=part!=='full'&&(name===part||(part==='arms'&&name==='hands')||(part==='legs'&&name==='feet'));
   shirt.mesh.visible=!referenceOutfit&&(part==='full'||part==='torso'||part==='arms');
   trousers.mesh.visible=!referenceOutfit&&(part==='full'||part==='torso'||part==='legs');
 }
 const delta=new Float32Array(originalCount*3),armWeight=new Float32Array(originalCount),legWeight=new Float32Array(originalCount),torsoWeight=new Float32Array(originalCount),armFalloff=new Float32Array(originalCount),legFalloff=new Float32Array(originalCount),breathFalloff=new Float32Array(originalCount);
 for(let i=0;i<originalCount;i++){const y=P[i*3+1];for(let a=0;a<4;a++){const b=source.boneNames[source.skinIndex[i*4+a]],w=source.skinWeight[i*4+a];if(b.endsWith('Shoulder'))armWeight[i]+=w;if(b.endsWith('Hip'))legWeight[i]+=w;if(b==='chest'||b==='spine')torsoWeight[i]+=w;}
 armFalloff[i]=Math.exp(-(((y-1.2)/.115)**2));legFalloff[i]=Math.exp(-(((y-.68)/.15)**2));breathFalloff[i]=Math.exp(-(((y-1.17)/.17)**2))*(1-smooth(1.36,1.43,y));}
 function update(pose:CharacterPose,tissue:SoftTissueState){
    // Pose-dependent soft-tissue deformation is small, surface-tangent and localized.
    // Anatomical weight regions preserve the hard bony endpoints and the neck weld.
    const breath=Math.sin(tissue.breathPhase)*.0016;
    for(let i=0;i<originalCount;i++){
      const k=i*3,x=P[k],y=P[k+1];
      const elbow=x>0?pose.leftArm.elbowBend:pose.rightArm.elbowBend;
      const knee=x>0?pose.leftLeg.kneeBend:pose.rightLeg.kneeBend;
      const flex=.0018*armWeight[i]*Math.sin(elbow)*armFalloff[i]+.0013*legWeight[i]*Math.sin(knee)*legFalloff[i];
      const respiration=torsoWeight[i]*breath*breathFalloff[i];
      for(let a=0;a<3;a++)delta[k+a]=N[k+a]*(flex+respiration);
    }
    for(const [mesh,base] of [[body,basePos],[shirt.mesh,shirt.base],[trousers.mesh,trousers.base],...Object.values(parts).filter(m=>m.visible).map(m=>[m,basePos])] as [THREE.SkinnedMesh,Float32Array][]){
       const attr=mesh.geometry.getAttribute('position'),arr=attr.array as Float32Array;
       for(let k=0;k<delta.length;k++)arr[k]=base[k]+delta[k];
       attr.needsUpdate=true;
    }
 }
 setOutfit('butter');setView('full');
 return {body,parts,shirt:shirt.mesh,trousers:trousers.mesh,setOutfit,setView,update,dispose(){skin.dispose();shirtMat.dispose();trouserMat.dispose();}};
}
