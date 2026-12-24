import { nativeShaderSource } from '../gpuDialect';
import { GUIDE_COUNT, GUIDE_LINKS, FULL_FIBERS } from './groom';
import { CROP_FIBERS, CROP_SAMPLES, CROP_STRIDE } from './crop';
import {createReferenceGroom} from './referenceGroom';
import { createCropPhysics } from './cropPhysics';
import { createContactLayer } from './contactLayer';
import { makeHairDepthOrder } from './depthOrder';
import { headPivot } from '../geometry';
import {portraitLensGLSL} from '../portraitLens';
import {headKey,headTint} from '../headLighting';
import {interactiveFiberCoverage,strandCoverageGLSL} from './strandCoverage';
import type { ScalpSurface } from './follicles';
const N=GUIDE_COUNT*GUIDE_LINKS;
const vertex=`
attribute vec3 point,tangent,rootNormal,contactShift;
attribute vec4 strand;
attribute vec2 color;
uniform vec2 yaw,pitch,scale,center,pixel;
uniform float shadowPass; uniform float externalCamera; uniform mat4 bodyProjection; uniform mat3 bodyView;
uniform vec3 key;
uniform vec3 guide[${N}];
varying vec3 direction, hullNormal;
varying vec4 surface;
varying vec2 strandPixels;
${portraitLensGLSL}
vec3 rotate(vec3 p){
 if(externalCamera>.5)return bodyView*p;
 vec3 q=vec3(yaw.x*p.x+yaw.y*p.z,p.y,yaw.x*p.z-yaw.y*p.x);
 return vec3(q.x,pitch.x*q.y-pitch.y*q.z,pitch.x*q.z+pitch.y*q.y);
}
vec3 node(int g,float t){
 float f=clamp(t,0.0,1.0)*${GUIDE_LINKS.toFixed(1)};
 int j=int(floor(f)),k=g*${GUIDE_LINKS};
 if(j==0) return guide[k]*f;
 if(j>=${GUIDE_LINKS}) return guide[k+${GUIDE_LINKS-1}];
 return mix(guide[k+j-1],guide[k+j],fract(f));
}
vec3 motion(float t){
 float group=mod(strand.w,${GUIDE_COUNT.toFixed(1)});
 float kind=floor(strand.w/${GUIDE_COUNT.toFixed(1)});
 int a=int(floor(group)),b=a+1;
 if(b>=${GUIDE_COUNT}) b=0;
 float mobility=kind<.5?1.0:(kind<1.5?.28:(kind<2.5?.12:.055));
 return mobility*mix(node(a,t),node(b,t),fract(group));
}
vec3 displacement(float t){
 vec3 p=motion(t);
 float inward=dot(p,rootNormal);
 return p+rootNormal*max(0.0,-inward-.026*t);
}
void main(){
 float t=strand.z;
 vec3 delta=displacement(t)+contactShift,v=rotate(point+delta-vec3(0.0,${headPivot.y.toFixed(4)},${headPivot.z.toFixed(4)}));
 direction=normalize(rotate(tangent+5.2*(displacement(t+.055)-displacement(t-.055))));
 vec2 rail=normalize(vec2(-direction.y,direction.x)+vec2(0.00001,0.0));
 float w=externalCamera>.5?1.:portraitW(v.z);
 float unitPx=2.0*pixel.y*w/scale.y;
 float width=strand.y+.55*unitPx;
 v.xy+=rail*strand.x*width;
 hullNormal=rotate(rootNormal);
 surface=vec4(strand.x,t,color.x,color.y);
 strandPixels=vec2(strand.y,width)/unitPx;
 if(shadowPass>.5){
   vec3 U=normalize(vec3(key.z,0.0,-key.x)), W=cross(key,U);
   vec3 q=rotate(point+delta-vec3(0.0,${headPivot.y.toFixed(4)},${headPivot.z.toFixed(4)}));
   vec2 dir=normalize(vec2(dot(direction,U),dot(direction,W))+vec2(.00001,0.0));
   vec2 off=vec2(-dir.y,dir.x)*strand.x*min(.021,max(.008,1.35*strand.y));
   gl_Position=vec4((vec2(dot(q,U),dot(q,W))+off)/6.0,-dot(q,key)/6.0,1.0);
 } else if(externalCamera>.5){vec4 c=bodyProjection*vec4(point+delta,1.);c.xy+=vec2(rail.x,-rail.y)*strand.x*width*scale*c.w;gl_Position=c;} else gl_Position=vec4(vec2(v.x,-v.y)*scale+center*w,(-v.z/15.0)*w,w);
}`;
export const referenceHairFragment=`
precision highp float;
uniform float shadowPass; uniform float externalCamera; uniform mat4 bodyProjection; uniform mat3 bodyView;
uniform vec3 key;
uniform float solidPass,coverageGain;
uniform vec3 lightTint;
varying vec3 direction,hullNormal;
varying vec4 surface;
varying vec2 strandPixels;
${strandCoverageGLSL}
void main(){
 if(shadowPass>.5){
   if(abs(surface.x)>.87 || surface.y>.982) discard;
   float d=gl_FragCoord.z*255.0;
   gl_FragColor=vec4(floor(d)/255.0,fract(d),1.0,0.0);
   return;
 }
 vec3 T=normalize(direction), V=vec3(0.0,0.0,1.0);
 vec3 H=normalize(key+V);
 float x=dot(T,H), lean=dot(T,key);
 // Hair is an absorbing fiber with two broad, shifted reflection lobes.
 // Slight variations in melanin, cuticle and highlight direction prevent
 // the cap from looking uniformly painted or glossy plastic.
 float jitter=(surface.w-.5)*.17;
 float spread=.085+.135*surface.w;
 float primary=exp(-pow((x+.12+jitter)/spread,2.0));
 float secondary=exp(-pow((x-.20+jitter)/(.29+.05*surface.w),2.0));
 // The raised crown catches a finite overhead panel with a second
 // shifted reflection, rather than lighting every shaft uniformly.
 float overhead=exp(-pow((x+.36+jitter)/(.115+.08*surface.w),2.0));
 float fiber=sqrt(max(0.0,1.0-lean*lean));
 vec3 hull=normalize(hullNormal);
 float volume=.50+.50*smoothstep(-.55,.87,dot(hull,key));
 float edge=sqrt(max(0.0,1.0-abs(dot(V,hull))));
 // Melanin varies independently between fibers and slowly toward
 // tips. Only close zoom resolves the finer cuticle highlight.
 float root=mix(.60,1.06,smoothstep(.02,.78,surface.y));
 float resolved=smoothstep(.10,.48,strandPixels.x);
 float cuticle=1.0+resolved*(.042*sin(surface.y*360.0+surface.w*173.0)+.027*sin(surface.y*147.0+surface.z*211.0));
 float shaft=.88+.075*sin(surface.y*12.0+surface.z*17.0)+.034*sin(surface.y*37.0+surface.w*23.0);
 float melanin=pow(surface.w,1.40);
 vec3 coolBrown=vec3(.032,.021,.014), warmBrown=vec3(.155,.098,.061);
 vec3 base=mix(coolBrown,warmBrown,melanin)*(0.49+0.92*surface.z)*shaft;
 vec3 reflection=mix(vec3(.105,.072,.046),vec3(.37,.277,.187),melanin)*cuticle;
 // A strong finite overhead source catches smoothly curved locks
 // across the crown, while the shadowed strands retain brown pigment.
 float crownLight=smoothstep(-.36,.79,dot(hull,key));
 vec3 rgb=base*(.65+.32*fiber)*volume*root
     +reflection*(.78*primary+.34*secondary+.50*overhead*crownLight)*(.46+.54*crownLight)*root
     +vec3(.075,.057,.040)*edge*(.38+.33*surface.w)*root;
 // Grazing transmission gives the thin loose fibers a warm photographic
 // rim while the bulk remains dark, not a uniform plastic clearcoat.
 float grazing=pow(edge,1.8)*(.25+.75*secondary)*smoothstep(.07,.44,surface.y)*(.67+.33*surface.w);
 rgb+=vec3(.095,.070,.041)*grazing*(.42+.58*surface.w)*root;
 // Area of the pixel covered by the projected diameter. A resolved
 // shaft core is fully opaque and writes depth; only the edge blends.
 float xpx=abs(surface.x)*strandPixels.y;
 float r=strandPixels.x;
 float physical=clamp(min(r,xpx+.5)-max(-r,xpx-.5),0.0,1.0);
 float alpha=physical;
 if(solidPass>.5){if(physical<.985)discard;alpha=1.0;}
 else{
   if(physical>=.985||physical<.003)discard;
   // Apply bundle coverage only to antialiased fragments; a resolved
   // core remains genuinely opaque in the depth-writing pass.
   alpha=coverageForLOD(physical,coverageGain);
 }
 gl_FragColor=vec4(rgb*lightTint*alpha,alpha);
}`;

export function createScalpHair(gl:WebGLRenderingContext,sharedGroom?:(count?:number)=>ReturnType<typeof createReferenceGroom>,webgl2=false) {
 const program=gl.createProgram(), vertices=gl.createBuffer(), elements=gl.createBuffer(), shadowElements=gl.createBuffer();
 if(!program||!vertices||!elements||!shadowElements)return null;
 for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,referenceHairFragment]] as const){
   const shader=gl.createShader(kind);
   if(!shader)return null;
   gl.shaderSource(shader,nativeShaderSource(source,kind===gl.FRAGMENT_SHADER,webgl2));gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){
     console.error(gl.getShaderInfoLog(shader));gl.deleteShader(shader);gl.deleteProgram(program);gl.deleteBuffer(vertices);gl.deleteBuffer(elements);return null;
   }
   gl.attachShader(program,shader);gl.deleteShader(shader);
 }
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
   console.error(gl.getProgramInfoLog(program));gl.deleteProgram(program);gl.deleteBuffer(vertices);gl.deleteBuffer(elements);return null;
 }
 const bodyFibers=4200;
 let elementCount=0,shadowCount=0,built=false,lastTime=-1, offsets:Float32Array;
 let surface:ScalpSurface | undefined;
 let physics:ReturnType<typeof createCropPhysics>;
 let contacts:ReturnType<typeof createContactLayer> | undefined;
 let depthOrder:ReturnType<typeof makeHairDepthOrder>;
 let viewStamp=-Infinity, lastYaw=NaN,lastPitch=NaN,lastScale=NaN;
 let highUnusedSince=-1;
 let high: { vertices:WebGLBuffer; elements:WebGLBuffer; count:number; contacts:ReturnType<typeof createContactLayer>; depthOrder:ReturnType<typeof makeHairDepthOrder> } | undefined;
 function buildFull(){
   const verts=gl.createBuffer(), idx=gl.createBuffer(); if(!verts||!idx)return;
   const {data,indices,loose}=sharedGroom?.(webgl2?CROP_FIBERS:FULL_FIBERS)??createReferenceGroom(surface,webgl2?CROP_FIBERS:FULL_FIBERS);
   gl.bindBuffer(gl.ARRAY_BUFFER,verts);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,idx);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.DYNAMIC_DRAW);
   high={vertices:verts,elements:idx,count:indices.length,contacts:createContactLayer(gl,data,loose),depthOrder:makeHairDepthOrder(data)};
 }
 const uniforms=Object.fromEntries(['yaw','pitch','scale','center','pixel','key','shadowPass','solidPass','coverageGain','lightTint','guide[0]','externalCamera','bodyProjection','bodyView'].map(n=>[n,gl.getUniformLocation(program,n)]));
 const attrs=(['point','tangent','strand','color','rootNormal'] as const).map(n=>gl.getAttribLocation(program,n));
 const contactAttr=gl.getAttribLocation(program,'contactShift');
 function build(){
   physics=createCropPhysics(surface);lastTime=-1;
   const {data,indices,loose}=sharedGroom?.(webgl2?bodyFibers:CROP_FIBERS)??createReferenceGroom(surface,webgl2?bodyFibers:CROP_FIBERS);
   contacts?.dispose();contacts=webgl2?undefined:createContactLayer(gl,data,loose);depthOrder=makeHairDepthOrder(data);
   gl.bindBuffer(gl.ARRAY_BUFFER,vertices);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.DYNAMIC_DRAW);
   const perFiber=(CROP_SAMPLES-1)*6, lite=new Uint32Array(Math.ceil(indices.length/(perFiber*9))*perFiber);
   for(let i=0,j=0;i<indices.length;i+=9*perFiber,j+=perFiber) lite.set(indices.subarray(i,i+perFiber),j);
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,shadowElements);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,lite,gl.STATIC_DRAW);
   shadowCount=lite.length;elementCount=indices.length;built=true;
 }
 return {
  setScalp(next:ScalpSurface){
    if(surface===next)return;
    surface=next; built=false;
    if(high){high.contacts.dispose();gl.deleteBuffer(high.vertices);gl.deleteBuffer(high.elements);high=undefined;}
  },
  draw(time:number,reduced:boolean,sx:number,sy:number,cx:number,cy:number,pw:number,ph:number,yawCos:number,yawSin:number,pitchCos:number,pitchSin:number,studio:number,shadow=false,fullDensity=false,projection?:Float32Array,view?:Float32Array){
   if(!built) build();
   if(time!==lastTime){
     const dt=lastTime<0?1/60:Math.max(1/120,time-lastTime);lastTime=time;
     offsets=physics.pose(Math.atan2(yawSin,yawCos),Math.atan2(pitchSin,pitchCos),dt,reduced);
   }
   gl.useProgram(program);
   gl.uniform1f(uniforms.externalCamera,projection&&view?1:0);if(projection&&view){gl.uniformMatrix4fv(uniforms.bodyProjection,false,projection);gl.uniformMatrix3fv(uniforms.bodyView,false,view);}
   gl.uniform2f(uniforms.yaw,yawCos,yawSin);gl.uniform2f(uniforms.pitch,pitchCos,pitchSin);
   gl.uniform2f(uniforms.scale,sx,sy);gl.uniform2f(uniforms.center,cx,cy);
   gl.uniform2f(uniforms.pixel,1/pw,1/ph);
   const light=headKey(studio),keyScale=1/Math.hypot(...light);
   gl.uniform3f(uniforms.key,light[0]*keyScale,light[1]*keyScale,light[2]*keyScale);
   gl.uniform3f(uniforms.lightTint,...headTint(studio));
   gl.uniform1f(uniforms.shadowPass,shadow?1:0);
   gl.uniform3fv(uniforms['guide[0]'],offsets);
   if(!shadow){
     const angle=Math.atan2(yawSin,yawCos), tilt=Math.atan2(pitchSin,pitchCos);
     if(!Number.isFinite(lastYaw)||Math.abs(Math.atan2(Math.sin(angle-lastYaw),Math.cos(angle-lastYaw)))>.009||
        Math.abs(tilt-lastPitch)>.009||Math.abs(sy-lastScale)>.004){
       viewStamp=time;lastYaw=angle;lastPitch=tilt;lastScale=sy;
     }
   }
   // Render every requested fiber at rest; use the ordinary interactive
   // groom during a head drag/zoom so an orbit does not queue millions of
   // nearly subpixel triangles on the GPU every animation frame.
   const settled=time-viewStamp>.20;
   if(!shadow){
     // Release the large 100k buffers when the user returns to preview.
     // Keep them during short camera movements to avoid reallocation churn.
     if(fullDensity||webgl2)highUnusedSince=-1;
     else if(high && highUnusedSince<0)highUnusedSince=time;
     if(high && highUnusedSince>=0 && time-highUnusedSince>2){
       high.contacts.dispose();gl.deleteBuffer(high.vertices);gl.deleteBuffer(high.elements);
       high=undefined;highUnusedSince=-1;
     }
   }
   const closeBody=webgl2&&sy*ph*.5>36;
   if((fullDensity||closeBody)&&!shadow&&settled&&!high)buildFull();
   const selected=(fullDensity||closeBody)&&!shadow&&settled?high:undefined;
   // Match optical coverage as the renderer switches between 29k
   // interactive representatives and 100k individual live strands.
   gl.uniform1f(uniforms.coverageGain,webgl2?(selected?interactiveFiberCoverage:interactiveFiberCoverage*CROP_FIBERS/bodyFibers):selected?1:interactiveFiberCoverage);
   gl.bindBuffer(gl.ARRAY_BUFFER,selected?.vertices??vertices);
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,shadow?shadowElements:selected?.elements??elements);
   if(!shadow){
     const sorted=(selected?.depthOrder??depthOrder).update(time,yawCos,yawSin,pitchCos,pitchSin,!!selected);
     if(sorted)gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER,0,sorted);
   }
   for(let j=0;j<attrs.length;j++){const a=attrs[j];gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,[3,3,4,2,3][j],gl.FLOAT,false,CROP_STRIDE*4,[0,12,24,40,48][j]);}
   const layer=selected?.contacts??contacts;
   if(layer)layer.bind(contactAttr,time,offsets,!shadow);else{gl.disableVertexAttribArray(contactAttr);gl.vertexAttrib3f(contactAttr,0,0,0);}
   gl.disable(gl.CULL_FACE);
   const n=shadow?shadowCount:selected?.count??elementCount;
   gl.depthMask(true);
   gl.disable(gl.BLEND);
   gl.uniform1f(uniforms.solidPass,1);
   // At fit scale no shaft can cover a whole pixel. The previous opaque
   // pass discarded every fragment after submitting the entire groom.
   // Skip that redundant geometry pass unless a physical diameter is
   // actually resolved. The coverage-preserving blended pass stays intact.
   const maxRadius=selected ? .0039 : .0073;
   const mayResolve=maxRadius*(sy*ph*.5)/.70>.49;
   if(shadow||mayResolve)gl.drawElements(gl.TRIANGLES,n,gl.UNSIGNED_INT,0);
   if(!shadow){
     gl.uniform1f(uniforms.solidPass,0);
     gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
     gl.depthMask(false);
     gl.drawElements(gl.TRIANGLES,n,gl.UNSIGNED_INT,0);
   }
   gl.depthMask(true);gl.disable(gl.BLEND);gl.enable(gl.CULL_FACE);
   for(const a of attrs)gl.disableVertexAttribArray(a);
   gl.disableVertexAttribArray(contactAttr);
  },
  dispose(){contacts?.dispose();if(high){high.contacts.dispose();gl.deleteBuffer(high.vertices);gl.deleteBuffer(high.elements);}gl.deleteBuffer(vertices);gl.deleteBuffer(elements);gl.deleteBuffer(shadowElements);gl.deleteProgram(program);}
 };
}
