import * as THREE from 'three';
import source from './bodyAsset.json';
import type { BuildContext } from '../core/types';

const smooth=(a:number,b:number,v:number)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t)};

/**
 * The reference jeans use the original anatomical pants surface, not a
 * capped pelvis plus two intersecting cylinders. The continuous crotch and
 * inseams already belong to one manifold mesh with three opening loops.
 * Tailor that surface in bind space; retain anatomical weights and the
 * silhouette of wide-leg denim.
 */
export function buildReferenceJeans(ctx:BuildContext,material:THREE.Material,fastener?:THREE.Material){
  const tri=source.trousers,ids=[...new Set(tri)],map=new Map(ids.map((id,i)=>[id,i]));
  const P=source.positions,N=source.normals;
  const position:number[]=[],uv:number[]=[],fabricCenters:number[]=[],colors:number[]=[],skinIndex:number[]=[],skinWeight:number[]=[];
  // Fit circumferential ease to the underlying leg cross sections. The
  // left/right centers are measured from the actual anatomical source.
  const edgeCount=new Map<string,{a:number;b:number;n:number}>();
  for(let k=0;k<tri.length;k+=3)for(const [a,b] of [[tri[k],tri[k+1]],[tri[k+1],tri[k+2]],[tri[k+2],tri[k]]]){
    const key=a<b?a+':'+b:b+':'+a,e=edgeCount.get(key)??{a,b,n:0};e.n++;edgeCount.set(key,e);
  }
  const cuffs=new Set<number>();for(const e of edgeCount.values())if(e.n===1&&P[e.a*3+1]<.10&&P[e.b*3+1]<.10){cuffs.add(e.a);cuffs.add(e.b);}
  const sections=new Map<string,{minX:number;maxX:number;minZ:number;maxZ:number}>();
  const pitch=.035;
  const sectionKey=(x:number,y:number)=>[x<0?-1:1,Math.round(y/pitch)].join(':');
  for(const i of ids){
    const k=i*3,x=P[k],y=P[k+1],z=P[k+2];if(y>.76)continue;
    const key=sectionKey(x,y),s=sections.get(key)??{minX:x,maxX:x,minZ:z,maxZ:z};
    s.minX=Math.min(s.minX,x);s.maxX=Math.max(s.maxX,x);s.minZ=Math.min(s.minZ,z);s.maxZ=Math.max(s.maxZ,z);sections.set(key,s);
  }
  function crossSection(x:number,y:number){
    const sign=x<0?-1:1,bin=Math.round(y/pitch);let cx=0,cz=0,rx=0,rz=0,total=0;
    for(let j=-2;j<=2;j++){const s=sections.get([sign,bin+j].join(':'));if(!s)continue;const w=3-Math.abs(j);
      cx+=(s.minX+s.maxX)*.5*w;cz+=(s.minZ+s.maxZ)*.5*w;rx+=(s.maxX-s.minX)*.5*w;rz+=(s.maxZ-s.minZ)*.5*w;total+=w;}
    return total?{cx:cx/total,cz:cz/total,rx:Math.max(.018,rx/total),rz:Math.max(.025,rz/total)}:null;
  }
  for(const i of ids){
    const k=i*3,x=P[k],y=P[k+1],z=P[k+2],n=new THREE.Vector3(N[k],N[k+1],N[k+2]);
    const p=new THREE.Vector3(x,y,z).addScaledVector(n,.013);
    const section=crossSection(x,y);
    if(section&&y<.76){
      const {cx,cz,rx,rz}=section,angle=Math.atan2((x-cx)/rx,(z-cz)/rz);
      // Wide trouser legs hang relatively straight. The real data determines
      // crotch and hip; progressively relax the fit below the upper thigh.
      const drape=1-smooth(.56,.76,y);
      const rX=Math.min(Math.max(rx+.012,.074+.012*(1-smooth(.12,.52,y))),Math.max(.063,Math.abs(cx)-.004));
      const rZ=Math.max(rz+.013,.076+.008*(1-smooth(.12,.52,y)));
      p.x=THREE.MathUtils.lerp(p.x,cx+rX*Math.sin(angle),drape*.90);
      p.z=THREE.MathUtils.lerp(p.z,cz+rZ*Math.cos(angle),drape*.90);
      // Extend the existing actual ankle opening; preserve the boundary loop.
      p.y-=.034*(1-smooth(.075,.21,y));
    }
    // Preserve a positive standoff from the original skin even where the
    // relaxed silhouette differs from the body's elliptical section.
    if(y>.12){
      const gap=(p.x-x)*n.x+(p.y-y)*n.y+(p.z-z)*n.z;
      if(gap<.008)p.addScaledVector(n,.008-gap);
    }
    if(cuffs.has(i))p.y=.034;
    position.push(p.x,p.y,p.z);
    const centerX=section?.cx??0,centerZ=section?.cz??0;
    fabricCenters.push(centerX,centerZ);
    uv.push(Math.atan2(p.x-centerX,p.z-centerZ)/(2*Math.PI)+.5,(p.y-.028)/.96);
    const hem=1-.07*(1-smooth(.027,.060,p.y));colors.push(hem,hem,hem);
    for(let a=0;a<4;a++){const sourceBone=source.boneNames[source.skinIndex[i*4+a]];skinIndex.push(ctx.boneIdx[sourceBone]??ctx.boneIdx.hips);skinWeight.push(source.skinWeight[i*4+a]);}
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('fabricRestPosition',new THREE.Float32BufferAttribute(position,3));
  g.setAttribute('fabricCenter',new THREE.Float32BufferAttribute(fabricCenters,2));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinIndex,4));
  g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinWeight,4));
  g.setIndex(tri.map(i=>map.get(i)!));
  g.computeVertexNormals();
  g.userData.garmentTopology='continuous waistband, crotch, two open hems';
  g.userData.fabric='denim';
  const mesh=ctx.attachSkinned('ReferenceWideLeg_ConnectedDenim',g,material,{kind:'palazzo',outfitId:'magenta_kurti'});
  if(fastener){
    // Preserve the original waist fastener, fitted to the new continuous
    // panel instead of its old disconnected pelvis cylinder.
    let best=-Infinity,point=new THREE.Vector3();
    for(let i=0;i<position.length;i+=3){
      const x=position[i],y=position[i+1],z=position[i+2];
      if(y>.93&&Math.abs(x)<.025){const score=z-Math.abs(y-.961)*2-Math.abs(x)*3;if(score>best){best=score;point.set(x,y,z+.003);}}
    }
    if(Number.isFinite(best)){
      const geo=new THREE.CylinderGeometry(.0065,.0065,.003,14);geo.rotateX(Math.PI/2);ctx.root.updateMatrixWorld(true);
      point.applyMatrix4(ctx.root.matrixWorld);ctx.bones.hips.worldToLocal(point);geo.translate(point.x,point.y,point.z);
      ctx.geometries.push(geo);const button=new THREE.Mesh(geo,fastener);button.name='ReferenceWideLeg_JeansButton';button.userData.grab={kind:'palazzo',outfitId:'magenta_kurti'};ctx.bones.hips.add(button);
    }
  }
  return mesh;
}
