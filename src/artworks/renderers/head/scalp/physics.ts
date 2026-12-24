import { GUIDE_COUNT, GUIDE_LINKS, guideRest, type Vec } from './groom.ts';
const clamp=(x:number,m:number)=>Math.max(-m,Math.min(m,x));
const angle=(x:number)=>Math.atan2(Math.sin(x),Math.cos(x));
const copy=(v:Vec):Vec=>[...v];
const length=(a:Vec,b:Vec)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

export function createHairPhysics(){
 const rest=Array.from({length:GUIDE_COUNT},(_,i)=>guideRest(i));
 const positions=rest.map(g=>g.map(copy)), old=rest.map(g=>g.map(copy));
 const lengths=rest.map(g=>g.slice(1).map((p,j)=>length(g[j],p)));
 const offsets=new Float32Array(GUIDE_COUNT*GUIDE_LINKS*3);
 let yaw=0,pitch=0,vy=0,vp=0,ax=0,az=0,acc=0,ready=false;
 function pose(nextYaw:number,nextPitch:number,dt:number,time:number,reduced=false){
  if(reduced){offsets.fill(0);ready=false;return offsets;}
  if(!ready){
    yaw=nextYaw;pitch=nextPitch;vy=vp=ax=az=acc=0;ready=true;
    rest.forEach((g,i)=>g.forEach((p,j)=>{positions[i][j].splice(0,3,...p);old[i][j].splice(0,3,...p);}));
  }
  const frame=Math.max(.001,Math.min(.048,dt)), h=1/96;
  const yRate=clamp(angle(nextYaw-yaw)/frame,7),pRate=clamp((nextPitch-pitch)/frame,7);
  ax+=(clamp((yRate-vy)/frame,21)-ax)*(1-Math.exp(-frame*12));
  az+=(clamp((pRate-vp)/frame,21)-az)*(1-Math.exp(-frame*12));
  vy=yRate;vp=pRate;yaw=nextYaw;pitch=nextPitch;acc=Math.min(.07,acc+frame);
  while(acc>=h){
   acc-=h;
   for(let g=0;g<GUIDE_COUNT;g++){
    const points=positions[g], previous=old[g], bind=rest[g];
    const fringe=bind[4][1]<2, stiffness=fringe?51:24, inertia=fringe?.34:1;
    const direction=g/GUIDE_COUNT*2*Math.PI-Math.PI;
    for(let j=1;j<=GUIDE_LINKS;j++){
     const p=points[j], o=previous[j], b=bind[j], r=j/GUIDE_LINKS;
     const free=r*r;
     const forces:Vec=[
       free*inertia*(-.74*ax+.65*Math.sin(time*1.34+1.8*direction)),
       free*inertia*(7.9*(Math.cos(pitch)-1)+.29*Math.sin(time*1.62+direction)),
       free*inertia*(-.65*az+7.9*Math.sin(pitch)+.39*Math.sin(time*1.21+direction))
     ];
     for(let d=0;d<3;d++){
       const base=p[d], drag=.94-(1-r)*.028;
       p[d]=base+drag*(base-o[d])+h*h*(forces[d]-(p[d]-b[d])*stiffness/(.54+.46*r));
       o[d]=base;
     }
    }
    for(let iteration=0;iteration<4;iteration++)for(let j=1;j<=GUIDE_LINKS;j++){
      const a=points[j-1], p=points[j], b=bind[j], length0=lengths[g][j-1];
      const n=length(a,p)||1, corr=(n-length0)/n*.91;
      for(let d=0;d<3;d++){
        const q=(p[d]-a[d])*corr, share=j===1?0:.36;
        a[d]+=q*share;p[d]-=q*(1-share);
      }
      // The styled rest profile clears the face and shoulder. Project
      // displaced guides back out of their contact envelope so the
      // loose ends cannot swing through cheek, neck or upper torso.
      const max=fringe?.13:j<3?.16:.42;
      for(let d=0;d<3;d++)p[d]=b[d]+clamp(p[d]-b[d],max);
      if(fringe && b[1]>-4.6) p[2]=Math.max(p[2],b[2]-.045);
      if(!fringe && b[1]>-2.4 && b[1]<5.3 && Math.abs(b[0])>2.5) {
        const side=Math.sign(b[0]);p[0]=side*Math.max(Math.abs(b[0])-.095,side*p[0]);
      }
      if(!fringe && b[1]>6.5) p[1]=Math.min(p[1],b[1]+.084);
      if(b[2]<-3.7) p[2]=Math.min(p[2],b[2]+.13);
    }
   }
  }
  for(let g=0,k=0;g<GUIDE_COUNT;g++) for(let j=1;j<=GUIDE_LINKS;j++)
   for(let d=0;d<3;d++) offsets[k++]=positions[g][j][d]-rest[g][j][d];
  return offsets;
 }
 return { pose, positions, rest, lengths };
}
