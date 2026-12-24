import * as THREE from 'three';
import source from './bodyAsset.json';
import type { BuildContext } from '../core/types';
import type { FigureMaterials } from '../core/materials';

// Nail plates are fitted to the actual anatomical skin mesh using ray hits,
// rather than generic ellipsoids or copied procedural fingers.
export function attachAnatomicNails(ctx:BuildContext,materials:FigureMaterials){
 const skin=new THREE.BufferGeometry();
 skin.setAttribute('position',new THREE.Float32BufferAttribute(source.positions,3));
 skin.setIndex([...source.parts.hands,...source.parts.feet]);
 skin.computeVertexNormals();
 const probeMat=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
 const probe=new THREE.Mesh(skin,probeMat),ray=new THREE.Raycaster();
 const pos=new THREE.Vector3(),origin=new THREE.Vector3();
 const attached:THREE.Mesh[]=[];
 const create=(name:string,bone:THREE.Bone,center:THREE.Vector3,axis:THREE.Vector3,dorsal:THREE.Vector3,length:number,width:number)=>{
   const across=axis.clone().cross(dorsal).normalize();dorsal=across.clone().cross(axis).normalize();
   const vertices:number[]=[],uv:number[]=[],indices:number[]=[],hits:boolean[]=[];
   const rows=6,cols=6;
   for(let r=0;r<=rows;r++)for(let c=0;c<=cols;c++){
      const v=r/rows,u=c/cols,round=Math.sqrt(Math.max(.12,1-Math.pow(Math.abs(v-.5)*1.8,4)));
      pos.copy(center).addScaledVector(axis,(v-.5)*length).addScaledVector(across,(u-.5)*width*round);
      origin.copy(pos).addScaledVector(dorsal,.028);
      ray.set(origin,dorsal.clone().negate());ray.far=.055;
      const hit=ray.intersectObject(probe,false)[0];hits.push(!!hit);
      if(hit){pos.copy(hit.point).addScaledVector(dorsal,.00045);}
      else{pos.addScaledVector(dorsal,.004);}
      bone.worldToLocal(pos);vertices.push(pos.x,pos.y,pos.z);uv.push(u,v);
      if(r<rows&&c<cols){const a=r*(cols+1)+c;indices.push(a,a+1,a+cols+1,a+1,a+cols+2,a+cols+1);}
   }
   const valid=indices.filter((_,i)=>{const k=i-i%3;return hits[indices[k]]&&hits[indices[k+1]]&&hits[indices[k+2]];});if(!valid.length)return;
   const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(valid);geo.computeVertexNormals();
   const material=materials.nail.clone();material.side=THREE.DoubleSide;material.color.set('#e5bab0');material.roughness=.64;
   const mesh=new THREE.Mesh(geo,material);mesh.name=name;bone.add(mesh);attached.push(mesh);
 };
 ctx.root.updateMatrixWorld(true);
 for(const side of ['left','right'] as const){
   const sign=side==='left'?1:-1;
   const j=source.fingerJoints as Record<string,number[][]>;
   for(const finger of ['thumb','index','middle','ring','pinky']){
     const name=side+'_'+finger+'_3',joint=j[name],bone=ctx.bones[name];if(!joint||!bone)continue;
     const a=new THREE.Vector3(...joint[0]),b=new THREE.Vector3(...joint[1]),axis=b.clone().sub(a).normalize();
     const dorsal=new THREE.Vector3(sign,0,finger==='thumb'?.35:0);
     create(side+'Fingernail_'+finger,bone,a.clone().lerp(b,.68),axis,dorsal,Math.min(.015,a.distanceTo(b)*.63),finger==='thumb'?.011:finger==='pinky'?.007:.009);
   }
   const bone=ctx.bones[side+'Toes'];
   if(bone)for(let t=0;t<5;t++){
     const x=sign*(.060+t*.0165),z=.156-t*.008;
     create(side+'Toenail_'+t,bone,new THREE.Vector3(x,.019,z),new THREE.Vector3(0,0,1),new THREE.Vector3(0,1,0),t===0?.014:.008,t===0?.014:.008);
   }
 }
 probeMat.dispose();skin.dispose();
 return {setView(part:string){for(const mesh of attached){const toe=mesh.name.includes('Toenail');mesh.visible=part==='full'||(toe?(part==='feet'||part==='legs'):(part==='hands'||part==='arms'));}},dispose(){for(const mesh of attached){mesh.geometry.dispose();(mesh.material as THREE.Material).dispose();mesh.removeFromParent();}}};
}
