import { createCathedralEye } from '../engravedEye';
import type { ArtworkRenderer, PointerState } from '../../types';
import { headSurface } from './geometry';
import { bindExpression } from './expression';
import { fitReference } from './referenceFit';
import { createBust } from './bust';
import { joinPortrait } from './joinPortrait';
import { bakeComplexion } from './complexion';
import { bakeSkinMicrodetail } from './skinMicrodetail';
import { createReferenceGroom } from './scalp/referenceGroom';
import { CROP_FIBERS,CROP_SAMPLES,CROP_STRIDE } from './scalp/crop';

// One live character owns the original portrait's expression, fitted mesh,
// bust, time and scalp fiber data. Views are GPU adapters, not characters.
export class LivePortraitRig {
  readonly renderer: ArtworkRenderer;
  private ready=false;
  private expressionRig?:ReturnType<typeof bindExpression>;
  private fitted?:ReturnType<typeof fitReference>;
  private bustRig?:ReturnType<typeof createBust>;
  private joined?:ReturnType<typeof joinPortrait>;
  private hairCache=new Map<number,ReturnType<typeof createReferenceGroom>>();
  private capture?:HTMLCanvasElement;
  private pigmentBytes?:ReturnType<typeof bakeComplexion>;
  private microBytes?:ReturnType<typeof bakeSkinMicrodetail>;
  revision=0;
  time=0;
  mode:'head'|'body'='head';
  constructor(renderer:ArtworkRenderer=createCathedralEye()){this.renderer=renderer;}
  initialize(w:number,h:number,dpr:number){
    if(this.ready)return;
    this.ready=true;this.renderer.init(w,h,dpr);
  }
  advance(dt:number){this.time+=Math.max(0,dt);return this.time;}
  pigment(){return this.pigmentBytes??=bakeComplexion();}
  microSurface(){return this.microBytes??=bakeSkinMicrodetail();}
  get expression(){return this.expressionRig;}
  get mesh(){return this.fitted?.mesh;}
  update(details:boolean){
    const p=this.renderer.facialPose?.();
    if(!p)return this.mesh;
    if(!this.expressionRig){
      this.expressionRig=bindExpression(headSurface(),p);
      this.expressionRig.apply(p,details);
      this.fitted=fitReference(this.expressionRig.mesh);
      this.revision++;
    }else if(this.expressionRig.apply(p,details)){
      this.fitted!.update();this.revision++;
    }
    return this.fitted!.mesh;
  }
  getBust(){return this.bustRig??=createBust();}
  getPortrait(){
    const mesh=this.mesh;
    if(!mesh)throw Error('Portrait geometry is not ready');
    return this.joined??=joinPortrait(mesh,this.getBust());
  }
  enterBody() {
    if(this.mode==='body')return;
    this.mode='body';
    this.renderer.setCameraReflection?.(false);
    this.renderer.setFaceParts?.(true,true,true,true);
  }
  enterHead(){this.mode='head';}
  sampleBody(dt:number,gaze?:{x:number;y:number},contact?:PointerState){
    this.initialize(1200,840,1);
    this.enterBody();
    if(!this.capture){this.capture=document.createElement('canvas');this.capture.width=600;this.capture.height=420;}
    const ctx=this.capture.getContext('2d')!;
    ctx.setTransform(.5,0,0,.5,0,0);
    const pointer:PointerState=contact??{x:-1000,y:-1000,vx:0,vy:0,active:false,down:false,pulses:[]};
    pointer.gazeTarget=gaze;
    this.renderer.render(ctx,this.advance(dt),Math.min(.075,dt),pointer,1200,840,false,true);
    const mesh=this.update(false);
    if(mesh&&this.bustRig){
      const breath=.5-.5*Math.cos(this.time*Math.PI*2/4.7);
      this.bustRig.pose(0,0,this.time,0,breath,this.renderer.facialPose?.()?.mouth.jaw??0);
    }
    return mesh;
  }
  ensureMesh(){
    // Opening Body first initializes the same original rig once, without
    // constructing a hidden portrait WebGL renderer.
    if(!this.mesh){
      this.mode='head';this.sampleBody(.016);
    }
    if(!this.mesh)throw Error('The original portrait has no fitted surface');
    return this.mesh;
  }
  groom(count=CROP_FIBERS){
    this.ensureMesh();
    const cached=this.hairCache.get(count);if(cached)return cached;
    // All ordinary-density views consume strands from the same full
    // interactive groom. A low-power view selects real strand IDs, not a
    // newly randomized hair model. 100k is a deliberate density extension.
    const canonicalCount=Math.max(CROP_FIBERS,count);
    let canonical=this.hairCache.get(canonicalCount);
    if(!canonical){
      const portrait=this.getPortrait();
      portrait.update(this.time);
      canonical=createReferenceGroom(portrait.mesh,canonicalCount);
      this.hairCache.set(canonicalCount,canonical);
    }
    if(count===canonicalCount)return canonical;
    const stride=CROP_SAMPLES*2*CROP_STRIDE, perFiber=(CROP_SAMPLES-1)*6;
    const data=new Float32Array(count*stride),indices=new Uint32Array(count*perFiber);
    for(let i=0;i<count;i++){
      const src=Math.floor(i*canonicalCount/count);
      data.set(canonical.data.subarray(src*stride,(src+1)*stride),i*stride);
      const delta=(i-src)*CROP_SAMPLES*2;
      for(let j=0;j<perFiber;j++)indices[i*perFiber+j]=canonical.indices[src*perFiber+j]+delta;
    }
    const out={...canonical,data,indices,loose:[]};
    this.hairCache.set(count,out);return out;
  }
  dispose(){this.renderer.dispose();this.hairCache.clear();}
}
let session: LivePortraitRig|undefined;
export const livePortrait=()=>session??=new LivePortraitRig();
export function disposeLivePortrait(){session?.dispose();session=undefined;}
