// Object-space coordinates and tissue weights are independent of the
// camera. Only the light frame, contact and view change during orbit.
import {portraitLensGLSL} from "./portraitLens";
import {headLightingGLSL} from "./headLighting";
export const vertex = `
attribute vec3 point,normal,bindPoint;
attribute vec4 region,tissue;
attribute vec2 faceUV;
attribute vec2 scalpOcclusion;
uniform vec2 yaw,pitch,scale,center,screenPixel;
uniform float externalCamera; uniform mat4 bodyProjection; uniform mat3 bodyView;
uniform vec3 pivot,shear,activation,pressNormal;
uniform vec4 touch;
uniform float lightingMode,shadowPass,earContact;
varying vec3 world,surfaceNormal,lightCoord;
varying vec4 material,skin;
varying vec2 atlas;
varying float shaftAlpha,rootOcclusion,earTissue;

${portraitLensGLSL}
${headLightingGLSL}
vec3 rotate(vec3 p) {
  if(externalCamera>.5)return bodyView*p;
  vec3 q=vec3(yaw.x*p.x+yaw.y*p.z,p.y,yaw.x*p.z-yaw.y*p.x);
  return vec3(q.x,pitch.x*q.y-pitch.y*q.z,pitch.x*q.z+pitch.y*q.y);
}
void main() {
  vec3 delta=point-touch.xyz;
  float pressRange=mix(0.39,0.29,earContact);
  float r2=dot(delta,delta)/pressRange;
  float local=exp(-r2), surround=exp(-0.39*r2);
  // Drag can move the cartilage and lobe, but not pull the mastoid
  // attachment off the skull. Small stresses still spread to the root.
  float earYield=mix(0.24,1.0,smoothstep(3.31,3.88,abs(point.x)))*mix(0.45,1.0,clamp(region.z,0.0,1.0));
  float fixedRoot=mix(1.0,earYield,earContact);
  float depth=touch.w*(0.36+0.78*region.z)*fixedRoot;
  vec3 tangent=delta-dot(delta,normal)*normal;
  // The two faces of a pinna have opposing normals. Bend the cartilage
  // along the picked normal so a press doesn't collapse its thickness.
  vec3 axis=mix(normal,pressNormal,earContact);
  vec3 drag=fixedRoot*(shear-dot(shear,axis)*axis);
  float pressure=depth*(local-0.39*surround)/0.61;
  float gradient=depth*(-local+0.1521*surround)*2.0/(pressRange*0.61);
  vec3 p=point-axis*pressure+local*(drag+mix(0.29,0.08,earContact)*depth*tangent);
  if(region.y>=0.0) {
    float temple=max(0.0,region.w);
    float masseter=exp(-pow(abs(p.y-3.12)/0.86,2.0))*smoothstep(0.55,0.93,abs(normal.x));
    p+=normal*(activation.y*(0.019*masseter+0.012*temple));
  }
  vec3 view=rotate(p-pivot);
  vec3 key=headKey(lightingMode);
  vec3 u=normalize(vec3(key.z,0,-key.x)),v=cross(key,u);
  lightCoord=vec3(dot(view,u),dot(view,v),-dot(view,key))/12.0+0.5;
  // Broaden only subpixel brow fibers in screen space and conserve the
  // covered area through alpha. The real tube still controls depth.
  bool browShaft=abs(region.y+1.15)<0.04 && faceUV.y>0.50;
  vec2 edge=vec2(view.x*scale.x,-view.y*scale.y);
  shaftAlpha=1.0;
  if(browShaft && shadowPass<0.5) {
    float radius=max(0.00001,region.x);
    float filtered=max(radius,0.46*2.0*screenPixel.y*(externalCamera>.5?1.0:portraitW(view.z))/max(0.0001,scale.y));
    vec3 radial=rotate(normal);
    edge+=vec2(radial.x*scale.x,-radial.y*scale.y)*(filtered-radius);
    shaftAlpha=radius/filtered;
  }
  float w=portraitW(view.z);
  gl_Position=shadowPass>0.5?vec4(2.0*lightCoord-1.0,1.0):
    vec4(edge+center*w,(-view.z/15.0)*w,w);
  if(externalCamera>.5&&shadowPass<.5){vec4 c=bodyProjection*vec4(p,1.); vec2 extra=edge-vec2(view.x*scale.x,-view.y*scale.y);c.xy+=extra*c.w;gl_Position=c;}
  atlas=faceUV;
  rootOcclusion=scalpOcclusion.x;
  earTissue=scalpOcclusion.y;
  world=bindPoint;
  surfaceNormal=rotate(normal+gradient*dot(axis,normal)*tangent);
  material=region;
  skin=tissue;
  if(abs(region.y+1.15)<0.04 && faceUV.y>0.50) skin.xyz=rotate(tissue.xyz);
  else skin.x+=0.36*depth*local;
}`;

export const fragment = `
precision highp float;
uniform sampler2D face,shadowMap,underGlass,browContact,complexion,microSkin;
uniform vec2 screenPixel,scale,yaw,pitch;
uniform float refracting; uniform float externalCamera;
uniform float lightingMode,shadowPass;
varying vec3 world,surfaceNormal,lightCoord;
varying vec4 material,skin;
varying vec2 atlas;
varying float shaftAlpha,rootOcclusion,earTissue;
${headLightingGLSL}
float hash(vec3 p) {
  p=fract(p*vec3(0.1031,0.1030,0.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.x+p.y)*p.z);
}
float noise(vec3 p) {
  vec3 i=floor(p), f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
// Reuse the light pass for short-range diffusion. RG is packed depth,
// B is incident flux, A rejects lashes, tools and non-skin receivers.
vec3 transport(float cosine, float thin, float extraPenumbra) {
  float sum=0.0;
  vec2 central=texture2D(shadowMap,lightCoord.xy).rg;
  float thickness=max(0.0,lightCoord.z-central.x-central.y/255.0)*12.0;
  float penumbra=1.8+1.1*thin+3.2*smoothstep(0.09,0.85,thickness)+extraPenumbra;
  float flux=0.0, weight=0.0;
  float bias=0.0016+0.0038*(1.0-max(0.0,cosine));
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    vec2 uv=vec2(float(i),float(j));
    // Disk-shaped footprint models a finite emitter without the
    // rectangular staircase of a square shadow sampling grid.
    uv*=mix(1.0,.707107,abs(uv.x*uv.y));
    vec2 p=lightCoord.xy+mat2(0.91,0.41,-0.41,0.91)*uv*penumbra/1024.0;
    vec4 code=texture2D(shadowMap,p);
    float dz=lightCoord.z-code.x-code.y/255.0;
    // Thin hair strands cast a near shadow, not projected stencil marks
    // centimeters below the ear. Keep the solid head's occlusion intact.
    float hairCaster=step(0.995,code.b)*(1.0-step(0.5,code.a));
    float hairVisibility=1.0-0.86*smoothstep(0.021,0.103,dz);
    sum+=smoothstep(bias,bias+0.003,dz)*mix(1.0,hairVisibility,hairCaster);
    float w=code.a*(1.0-smoothstep(0.002,0.009,abs(dz)))*(1.0-smoothstep(0.18,0.55,abs(code.b-cosine)));
    flux+=code.b*w;
    weight+=w;
  }
  float transmitted=exp(-thickness/(0.067+0.123*thin))*max(0.0,-cosine);
  return vec3(sum/9.0,(flux+max(0.0,cosine))/(weight+1.0),transmitted);
}
// The iris texture supplies radial fibers and the live reflection. Use
// its local radius so the amber collarette follows the pupil during gaze.
vec3 irisColor(vec3 pigment, float light){
  return pigment * (0.50+0.57*light);
}
// Fine, branched conjunctival vessels tethered to the wet globe rather
// than painted onto the surrounding face. Paths fade at the limbus.
float scleralVessels(vec3 p){
  float x=abs(p.x)-1.614,y=p.y;
  float u=clamp((abs(x)-.315)/.42,0.0,1.0),sgn=sign(x),side=sign(p.x);
  float cover=smoothstep(.29,.46,abs(x))*smoothstep(.04,.35,u);
  float vessels=0.0;
  for(int i=0;i<3;i++){
    float j=float(i),phase=j*2.63+side*.74+sgn*.93;
    float origin=(j-1.0)*.128+.034*sin(phase);
    float curve=origin+.14*sin(phase+1.10)*(1.0-u)+.042*sin(phase+3.8*u)+.012*sin(phase+14.0*u);
    float dist=abs(y-curve),width=0.0016+0.0026*u;
    vessels+=(1.0-smoothstep(width*.32,width*1.8,dist))*smoothstep(.04+.18*j,.32+.14*j,u);
    // Join at a real branch node near the edge, then diverge and taper
    // inward toward separate capillary tips; no parallel repeating lines.
    float branchNode=.59+.12*sin(phase),dt=max(0.0,branchNode-u);
    float branch=curve+(.13*sin(phase+1.35))*pow(dt,.78)+.018*sin(u*22.0+phase)*dt;
    vessels+=.55*(1.0-smoothstep(.0008,.0042,abs(y-branch)))*smoothstep(.11,.26,u)*(1.0-smoothstep(branchNode-.015,branchNode+.02,u));
  }
  return clamp(vessels*cover,0.0,1.0);
}
void main(){
  if(shadowPass>0.5) {
    float d=gl_FragCoord.z*255.0;
    vec3 key=headKey(lightingMode);
    float irradiance=max(0.0,dot(normalize(surfaceNormal),key));
    gl_FragColor=vec4(floor(d)/255.0,fract(d),irradiance,step(-0.45,material.y));
    return;
  }
  vec3 n=normalize(surfaceNormal);
  float kind=material.y;
  // Positive marker is outside the head's scalp range and every optical
  // or wet-tissue branch. Use bind coordinates so detail follows skin.
  float bustSurface=smoothstep(1.02,1.46,kind);
  float body=bustSurface*smoothstep(4.20,7.16,world.y);
  bool hair=abs(kind+1.15)<0.04||abs(kind+1.6)<0.04;
  bool glass=abs(kind+2.0)<0.01;
  bool brow=abs(kind+1.15)<0.04 && atlas.y>0.5;
  float studio=(lightingMode==2.0||lightingMode==14.0)?1.0:-1.0;
  vec3 key=headKey(lightingMode);
  vec3 fill=normalize(vec3(-studio*0.76,-0.17,0.52));
  vec3 rim=normalize(vec3(-studio*0.60,-0.36,-0.72));
  float ndl=dot(n,key);
  // The repaired jaw/neck uses the same geometric visibility as the face.
  // No spatially painted shadow attenuation at the old attachment seam.
  // A broad studio light reaches the living cheek and perioral pad.
  // Retain the compact contact shadows of the lashes and mouth cavity.
  float exposedSkin=step(0.0,kind)*smoothstep(1.24,3.02,world.z)*(1.0-smoothstep(.10,.49,skin.x));
  float lowerFace=exposedSkin*smoothstep(.45,1.48,world.y)*(1.0-smoothstep(4.85,5.55,world.y))*(1.0-.72*skin.y);
  vec3 light=transport(ndl,clamp(skin.w,0.0,1.0),2.2*lowerFace);
  // The finite head shadow atlas may end on a shoulder at close orbit.
  // Fade transport at its actual boundary, never at a line on the neck.
  float mapEdge=max(max(abs(lightCoord.x-0.5),abs(lightCoord.y-0.5)),abs(lightCoord.z-0.5));
  float atlasFade=body*smoothstep(0.39,0.49,mapEdge);
  // The full-body native camera uses a broad feather as the local face
  // shadow atlas ends. Retain jaw contact shadow, not a horizontal collar band.
  atlasFade=max(atlasFade,externalCamera*bustSurface*max(smoothstep(.28,.49,mapEdge),smoothstep(5.2,9.0,world.y)));
  light=mix(light,vec3(0.0,max(0.0,ndl),0.0),atlasFade);
  float visibility=1.0-mix(.325,.265,lowerFace)*light.x*smoothstep(-0.20,0.35,ndl);
  bool clay=lightingMode==1.0||lightingMode==11.0;
  if(clay && (hair||glass)) discard;
  if(lightingMode==3.0) {gl_FragColor=vec4(0.78,0.82,0.88,1);return;}
  if(lightingMode==4.0) {gl_FragColor=vec4(n*0.5+0.5,1);return;}
  if(lightingMode==5.0) {gl_FragColor=vec4(vec3(0.22+0.58*mod(dot(floor(world*5.0),vec3(1)),2.0)),1);return;}
  if(lightingMode==6.0) {
    float mark=step(0.93,skin.w)+step(0.58,skin.y)+step(0.135,skin.x);
    gl_FragColor=vec4(mix(vec3(0.31),vec3(0.97,0.57,0.17),min(1.0,mark)),1);return;
  }
  if(lightingMode==7.0) {
    gl_FragColor=vec4(kind< -3.8?vec3(0.89,0.21,0.19):mix(vec3(0.16),vec3(0.03,0.84,0.77),skin.x),1);return;
  }
  if(lightingMode==8.0) {gl_FragColor=vec4(material.z,skin.w,skin.y,1);return;}
  if(lightingMode==12.0) {gl_FragColor=vec4(hair?mix(vec3(1,0,0),vec3(0,1,0),smoothstep(0.06,0.25,atlas.x)):vec3(0.23),1);return;}
  vec3 h=normalize(key+vec3(0,0,1));
  if(kind< -0.85 && !clay) {
    float direct=max(0.0,ndl);
    float tone=material.w*(0.66+0.43*direct)*(0.78+0.22*visibility);
    float vascularTint=0.0;
    if(glass){
      // Reflect the finite studio light in the tear film. The cap's
      // normal, rather than a highlight painted onto the iris, sets its position.
      vec3 reflected=reflect(vec3(0,0,-1),n);
      vec2 panel=reflected.xy-vec2(0.39*studio,-0.31);
      panel.y+=0.13*panel.x*studio;
      // Feathered finite softbox with nonuniform radiance and falloff.
      // The reflected direction follows each cornea, not a painted dot.
      vec2 uvPanel=panel/vec2(.295,.213);
      float shape=dot(uvPanel,uvPanel)+.18*uvPanel.x*uvPanel.y;
      float windowShape=pow(pow(abs(uvPanel.x),6.0)+pow(abs(uvPanel.y),6.0),1.0/6.0);
      float windowLight=(1.0-smoothstep(.80,1.12,windowShape))*smoothstep(.21,.48,reflected.z);
      float mullion=1.0-.66*(1.0-smoothstep(.028,.086,abs(uvPanel.x+.24+.07*uvPanel.y)));
      mullion*=1.0-.55*(1.0-smoothstep(.036,.095,abs(uvPanel.y-.22)));
      windowLight*=mullion*(.72+.28*smoothstep(-.73,.45,uvPanel.x-.24*uvPanel.y));
      float fresnel=0.023+0.145*pow(1.0-clamp(n.z,0.0,1.0),4.0);
      float sheen=pow(max(0.0,dot(n,h)),64.0);
      float sky=exp(-5.6*dot(panel,panel))*smoothstep(0.18,0.62,reflected.z);
      float film=0.87+0.13*noise(world*32.0);
      float bounceCatch=exp(-38.0*dot(reflected.xy-vec2(-0.25*studio,0.32),reflected.xy-vec2(-0.25*studio,0.32)));
      float alpha=(0.45*fresnel+material.z*(0.092*sheen+0.54*windowLight+.13*exp(-14.0*shape)+0.066*sky+.071*bounceCatch))*skin.w*visibility*film;
      if(refracting<0.5){gl_FragColor=vec4(vec3(0.97),alpha);return;}
      vec3 ray=refract(vec3(0,0,-1),n,1.0/1.376);
      vec2 disk=vec2(fract(2.0*atlas.x),atlas.y)*2.0-1.0;
      float cap=max(0.0,1.0-dot(disk,disk));
      float depth=0.074*cap+0.036*cap*cap;
      // Undo the camera orbit and gaze to intersect the tilted iris plane.
      vec2 q=vec2(pitch.x*ray.y+pitch.y*ray.z,pitch.x*ray.z-pitch.y*ray.y);
      vec3 local=vec3(yaw.x*ray.x-yaw.y*q.y,q.x,yaw.y*ray.x+yaw.x*q.y);
      vec2 c=cos(skin.xy), s=sin(skin.xy);
      float forward=local.x*s.x+local.z*c.x;
      vec2 tangent=vec2(local.x*c.x-local.z*s.x,local.y*c.y-forward*s.y);
      float path=depth/max(0.29,-forward*c.y-local.y*s.y);
      vec2 shift=ray.xy*vec2(1.0,-1.0)*path;
      vec2 uv=gl_FragCoord.xy*screenPixel+shift*scale*0.5;
      vec3 transmitted=texture2D(underGlass,uv).rgb;
      // At grazing angles the opaque pass sees past the back of the
      // chamber. Resolve those rays from the same iris atlas and pupil.
      vec2 hit=disk+tangent*(path/0.335);
      float r=length(hit);
      float ring=clamp((r-skin.z)/(1.0-skin.z),0.0,1.0);
      vec2 tex=hit*(0.34+0.66*ring)/max(0.0001,r);
      vec2 st=vec2(0.25+0.5*step(0.5,atlas.x),0.5)+tex*vec2(0.249,0.498);
      vec3 iris=mix(vec3(.016,.019,.020),texture2D(face,st).rgb,smoothstep(skin.z-0.006,skin.z+0.009,r));
      float oblique=1.0-smoothstep(0.24,0.72,-forward*c.y-local.y*s.y);
      transmitted=mix(transmitted,irisColor(iris,skin.w),oblique);
      gl_FragColor=vec4(mix(transmitted,vec3(0.96,0.98,1.0),alpha),1.0);return;
    } else if(kind< -4.5){
      tone=material.w*(texture2D(face,atlas).r*(0.82+0.26*direct)+0.008);
    } else if(kind< -3.5) {
      tone=material.w*(0.41+0.59*direct)*visibility;
    } else if(kind< -2.5) {
      float grain=noise(world*47.0);
      float papilla=smoothstep(.50,.79,noise(world*vec3(62.0,49.0,56.0)));
      tone+=(grain-0.5)*.047+.017*papilla+pow(max(0.0,dot(n,h)),35.0)*(.043+.105*grain+.025*papilla);
    } else if(kind< -2.15) {
      // Incisal enamel transmits more light near the edge. The neck
      // is more diffuse and the gingival margin carries a wet highlight.
      float glaze=pow(max(0.0,dot(n,h)),72.0);
      if(kind> -2.35) {
        float incisal=smoothstep(0.43,0.61,atlas.x);
        float lines=noise(world*vec3(78.0,9.0,41.0));
        tone=material.w*(0.77+0.27*direct+0.052*incisal+0.041*(lines-0.5)+0.14*glaze);
      } else {
        tone=material.w*(0.69+0.29*direct+0.31*glaze+0.07*noise(world*49.0));
      }
    } else if(brow) {
      vec3 strand=normalize(skin.xyz);
      float longitudinal=dot(strand,h);
      // Broad dyed-keratin lobe. Its reflectance is a small fraction of
      // the fiber tone, so a grazing highlight cannot turn gray hair silver.
      float fibreLight=exp(-longitudinal*longitudinal/mix(0.21,0.42,material.z));
      float shaftDiffuse=sqrt(max(0.0,1.0-pow(dot(strand,key),2.0)));
      float front=0.44+0.56*smoothstep(-0.65,0.89,ndl);
      float back=0.40+0.60*max(0.0,dot(n,fill));
      float root=0.84+0.16*smoothstep(0.0,0.34,atlas.x);
      vec2 follicleUV=(world.xy+vec2(3.55,1.72))/vec2(7.10,1.31);
      vec3 beneath=texture2D(browContact,follicleUV).rgb;
      float nearby=studio>0.0?beneath.g:beneath.b;
      float layer=1.0-0.23*nearby*(1.0-skin.w);
      tone=material.w*layer*root*(0.63+0.24*front+0.11*back
        + (0.12*shaftDiffuse+0.046*fibreLight*front)*visibility);
    } else if(hair) {
      tone+=0.049*pow(max(0.0,dot(n,h)),12.0);
      if(abs(kind+1.15)<0.04) {
        float emergence=1.0-smoothstep(0.0,0.24,atlas.x);
        tone+=0.077*emergence+0.041*atlas.y;
      }
    } else if(kind< -1.29 || (kind> -1.07 && abs(world.y)<0.52 && abs(world.x)>0.75 && material.w>0.13)) {
      float side=abs(abs(world.x)-1.614);
      float wet=pow(max(0.0,dot(n,h)),76.0);
      float moisture=material.z;
      // Soft ivory/taupe under the wet tear film; the upper lid and
      // peripheral conjunctiva are naturally darker than its lit apex.
      float lidDepth=abs(world.y);
      float scleraWrap=.94-.075*smoothstep(.25,.58,side)-.055*smoothstep(.12,.43,lidDepth);
      tone=material.w*(0.817+0.168*direct+0.050*max(0.0,dot(n,fill)))*scleraWrap+wet*0.035*moisture;
      vec3 tissue=world*vec3(12.0,21.0,14.0);
      float branch=noise(tissue*0.49);
      float vein=abs(noise(tissue+0.72*noise(tissue*1.8))-0.47);
      float finer=abs(noise(tissue*1.71+0.55*branch)-0.52);
      float vessel=(1.0-smoothstep(0.005,0.037,vein))*smoothstep(0.39,0.73,branch);
      vessel+=0.38*(1.0-smoothstep(0.003,0.040,finer))*smoothstep(0.71,0.96,branch);
      float trees=scleralVessels(world);
      vascularTint=.18*vessel*smoothstep(.28,.64,side)+.45*trees;
      tone-=.025*vessel*smoothstep(.30,.62,side)+.034*trees;
      vec3 reflectedEye=reflect(vec3(0,0,-1),n);
      vec2 eyePanel=(reflectedEye.xy-vec2(.39*studio,-.31))/vec2(.23,.17);
      float sheenPatch=exp(-2.5*dot(eyePanel,eyePanel))*smoothstep(.26,.61,reflectedEye.z);
      tone+=moisture*(.105*sheenPatch+.038*pow(max(0.0,dot(n,h)),38.0));
      tone+=(noise(world*29.0)-0.5)*0.016;
      if(kind> -1.07) {
        float lake=1.0-smoothstep(-0.89,-0.66,atlas.x);
        float curtain=exp(-pow(abs(atlas.x+0.79)/0.046,2.0));
        tone+=lake*(0.064*direct+0.039*noise(tissue)+0.012+0.18*wet*moisture);
        tone+=curtain*(0.031*direct+0.012*wet);
      }
    }
    vec3 rgb=vec3(tone);
    if(kind < -4.5) {
      rgb=irisColor(texture2D(face,atlas).rgb,material.w*(.82+.24*direct));
    } else if(kind < -3.5) {
      rgb*=vec3(0.94,0.98,1.0);
    } else if(kind < -2.35) {
      rgb*=vec3(1.51,0.64,0.66);
    } else if(kind < -2.15) {
      // Enamel seen through the narrow oral gap receives warm
      // reflected light from the lip rather than a cool gray cavity.
      float oralShade=1.0-smoothstep(.35,.72,material.w);
      rgb*=mix(vec3(1.075,1.036,.966),vec3(1.15,.99,.88),oralShade);
    } else if(brow) {
      rgb*=vec3(.96,.76,.65);
    } else if(hair) {
      rgb*=kind < -1.4 ? vec3(1.1,0.85,0.69) : vec3(0.91,0.68,0.61);
    } else {
      float duct=kind > -1.07 ? (1.0-smoothstep(-0.93,-0.63,atlas.x)) : 0.0;
      rgb*=mix(vec3(1.012,.973,.925),vec3(1.04,.68,.65),duct);
      rgb=mix(rgb,rgb*vec3(1.08,.67,.68),vascularTint);
    }
    if(abs(kind+1.6)<.04){
      // Fine vellus partly transmits light; opaque black pixels create
      // artificial stubble. Dark nasal fibers remain visible inside.
      float alpha=mix(.65,.24,smoothstep(.21,.57,material.w))*(1.0-.51*smoothstep(.32,1.0,atlas.x));
      gl_FragColor=vec4(rgb*alpha,alpha);return;
    }
    gl_FragColor=vec4(rgb * shaftAlpha,shaftAlpha);return;
  }
  vec2 follicleUV=(world.xy+vec2(3.55,1.72))/vec2(7.10,1.31);
  vec4 follicle=vec4(0.0);
  if(!clay && kind>=0.0 && world.z>1.05 &&
      all(greaterThan(follicleUV,vec2(0.0))) && all(lessThan(follicleUV,vec2(1.0)))) {
    follicle=texture2D(browContact,follicleUV);
  }
  float lip=skin.y;
  float lowerLip=lip*mix(smoothstep(3.23,3.58,world.y),smoothstep(.22,.49,skin.z-.44*skin.x),.35);
  float thin=skin.w;
  // Natural oil remains on the philtrum, lip surround and chin; it is
  // separated from the wet vermilion and recessed oral lining.
  float perioral=smoothstep(2.38,3.35,world.z)*(1.0-lip)*step(0.0,kind)*
    (0.65*exp(-pow(world.x/.93,2.0)-pow((world.y-2.72)/.53,2.0))+
     0.57*exp(-pow(world.x/1.02,2.0)-pow((world.y-4.40)/.59,2.0)));
  float oil=exp(-world.x*world.x*1.6)*smoothstep(2.7,3.5,world.z)*(1.0-smoothstep(2.05,2.82,world.y));
  float tipOil=exp(-pow(world.x/.48,2.0)-pow((world.y-1.83)/.45,2.0))*smoothstep(3.68,4.24,world.z);
  // The collar transitions from cranial to body skin, not into scalp.
  float scalp=kind>1.01?0.0:max(kind,0.0)*(1.0-smoothstep(2.15,4.25,world.y));
  // Dermal thickness is interpolated from the three-dimensional
  // compartments; pore size and sheen differ across the same surface.
  // Broad continuous thickness field through all emitted skin triangles;
  // no UV cut at the stitched eye, nostril, and lip boundaries.
  float cheekVolume=exp(-pow(abs(abs(world.x)-1.76)/1.14,2.0)-pow(abs(world.y-2.08)/1.35,2.0));
  float chinVolume=exp(-pow(abs(world.x)/1.21,2.0)-pow(abs(world.y-4.79)/0.69,2.0));
  float foreheadVolume=exp(-pow(abs(world.x)/2.36,2.0)-pow(abs(world.y+2.53)/1.23,2.0));
  float dermis=smoothstep(1.32,2.95,world.z)*(0.71*cheekVolume+0.32*chinVolume+0.33*foreheadVolume);
  float cheekSkin=dermis*smoothstep(0.61,1.64,world.y)*(1.0-smoothstep(4.69,5.35,world.y));
  float foreheadSkin=dermis*(1.0-smoothstep(-2.15,-1.34,world.y));
  // Keep the lattice fixed in bind space. Varying the frequency by
  // position stretches cells into stripes across the nose and eyelids.
  float detail=smoothstep(40.0,155.0,0.5*scale.y/screenPixel.y);
  float tzone=clamp(oil+0.42*foreheadSkin+0.32*chinVolume*smoothstep(2.2,3.2,world.z),0.0,1.0);
  vec3 pore=world*48.0+0.23*sin(world.zxy*27.0)+0.19*sin(world.yzx*13.0);
  vec3 cell=floor(pore);
  float seed=hash(cell);
  vec3 offset=fract(pore)-(0.34+0.32*vec3(hash(cell+3.1),hash(cell+7.6),hash(cell+19.5)));
  float diameter=clamp(0.178+0.062*seed+0.068*tzone+0.037*cheekSkin-0.092*thin,0.10,0.31);
  float poreDensity=noise(world*6.8+vec3(2.1,5.2,3.7));
  vec3 poreShape=offset*vec3(1.0,1.07+.23*(poreDensity-.5),.94+.12*poreDensity);
  float pit=(1.0-smoothstep(.018,diameter,length(poreShape)))*smoothstep(.33-.19*tzone+.11*(poreDensity-.5),.77,seed);
  float fine=noise(world*69.0)-0.5;
  // Blend periodic skin microdetail in three bind-space projections.
  // The weights follow the underlying surface normal; the texture
  // follows the animated skin rather than sliding in screen space.
  vec3 microSlope=vec3(0.0);
  float microPigment=0.0,microRoughness=0.0;
  // Less pronounced follicular pits on the delicate eyelid and
  // external cartilage; firmer oily skin around the nose and forehead.
  float microMask=detail*(1.0-smoothstep(.0,.1,lip))*(1.0-.62*scalp)*step(0.0,kind);
  microMask*=1.0-.38*thin-.19*earTissue+.10*tzone;
  if(microMask>.025){
    vec3 unpitch=vec3(n.x,pitch.x*n.y+pitch.y*n.z,pitch.x*n.z-pitch.y*n.y);
    vec3 bindN=vec3(yaw.x*unpitch.x-yaw.y*unpitch.z,unpitch.y,yaw.y*unpitch.x+yaw.x*unpitch.z);
    vec3 weight=pow(abs(bindN),vec3(5.0));weight/=max(.0001,weight.x+weight.y+weight.z);
    vec4 tx=texture2D(microSkin,world.yz*.53+vec2(.31,.17));
    vec4 ty=texture2D(microSkin,world.xz*.53+vec2(.73,.41));
    vec4 tz=texture2D(microSkin,world.xy*.53+vec2(.13,.62));
    microSlope=(weight.x*vec3(0,tx.r-.5,tx.g-.5)+weight.y*vec3(ty.r-.5,0,ty.g-.5)
      +weight.z*vec3(tz.r-.5,tz.g-.5,0))*microMask;
    microPigment=(dot(weight,vec3(tx.b,ty.b,tz.b))-.5)*microMask;
    microRoughness=(dot(weight,vec3(tx.a,ty.a,tz.a))-.55)*microMask;
  }
  float microFolds=0.0;
  if(detail>.10 && lip<.02 && scalp<.90){
    vec3 mf=world*vec3(43.0,72.0,48.0)+vec3(0.0,1.7*sin(world.x*6.2),0.0);
    float cluster=noise(world*9.3+5.6);
    float a=noise(mf),b=noise(mf*vec3(1.51,.68,1.14)+3.7);
    microFolds=(.5-.67*a-.33*b)*smoothstep(.18,.85,cluster)*detail;
  }
  float variation=0.61*noise(world*13.9)+0.39*noise(world*27.8)-0.5;
  float pigment=noise(world*3.68+variation*0.38)-0.5;
  float porePatch=0.76+0.43*noise(world*6.1+3.1);
  float relief=(0.78+0.43*tzone-0.51*thin-0.14*scalp)*(0.48+0.52*detail)*porePatch;
  relief*=1.0+.23*perioral*detail;
  // Neck pores are finer than cheek pores and appear in short, irregular
  // patches. LOD controls contrast, not coordinates, to avoid swimming.
  float dermalPatch=0.0;
  float portraitGrain=0.0;
  if(body>0.0) {
    dermalPatch=noise(world*vec3(2.25,1.65,2.2)+7.3)-0.5;
    float density=0.88+0.82*dermalPatch;
    float pixelsPerUnit=0.5*scale.y/screenPixel.y;
    float midDetail=smoothstep(13.0,80.0,pixelsPerUnit);
    relief*=mix(1.0,(1.02+0.32*midDetail)*density,body);
    pit*=mix(1.0,0.75+0.63*midDetail+0.31*dermalPatch,body);
    // At fit scale the finest pores are subpixel; keep only the broader
    // follicular contrast visible, and fade it continuously when zoomed out.
    float mottle=noise(world*vec3(12.3,13.2,11.6)+5.71);
    portraitGrain=body*smoothstep(10.0,37.0,pixelsPerUnit)*(0.017*(mottle-0.50)-
      0.014*smoothstep(0.63,0.83,mottle)*(0.75+dermalPatch));
  }
  float roughness=clamp(0.505+0.107*scalp+0.034*material.z+0.126*fine+0.036*cheekSkin
    +0.064*variation+0.056*pigment-0.066*tzone-0.172*skin.z+body*(0.108+0.138*dermalPatch),0.27,0.76);
  float lid=clamp(-material.w,0.0,1.0);
  float wrinkle=0.0;
  if(lid>0.0){
    // Fine fold-parallel relief on the tarsal plate, fading into cheek.
    float orbit=1.0-smoothstep(0.02,0.15,skin.z);
    relief*=mix(1.0,0.64,orbit*lid);
    vec3 along=vec3(world.x*14.0,world.y*89.0+3.0*noise(world*5.0),world.z*18.0);
    wrinkle=lid*(noise(along)-0.5)*(0.33+0.66*noise(world*8.0))*(1.0-0.51*skin.z);
    roughness=clamp(roughness+lid*(0.038+0.049*wrinkle-0.17*skin.z),0.29,0.84);
  }
  // Break up the clear coat along lip creases rather than reflecting
  // the entire key light as a single smooth stripe.
  roughness+=lip*(0.055+0.122*variation+0.109*fine)+.070*microFolds-.055*tipOil-.055*perioral+.034*perioral*fine+earTissue*(.033+.037*variation)+.19*microRoughness;
  float furrow=0.0,lipPlate=0.0;
  vec2 keratinSlope=vec2(0.0);
  if(lip>0.01) {
    vec3 pos=vec3(world.x*56.0+2.4*noise(world*6.0)+world.x*(world.y-3.43)*14.0,world.y*10.7,world.z*12.0);
    float broken=0.26+0.74*noise(world*vec3(8.0,23.0,9.0));
    // Fine vertical fissures branch and stop at variable heights. A
    // second scale produces the narrow glints beside the furrow edges.
    vec3 lipGrain=vec3(world.x*87.0+1.8*noise(world*7.0)+world.y*.85,
      world.y*10.2+1.7*noise(world*vec3(5.0,11.0,5.0)),world.z*19.0);
    float microLine=noise(lipGrain);
    float fissure=(1.0-smoothstep(.035,.114,abs(microLine-.48)))*smoothstep(.23,.72,broken);
    lipPlate=lip*smoothstep(.36,.70,noise(lipGrain+vec3(.21,0,0)))*(1.0-.67*fissure);
    // Paired slopes follow each vertical microfold, producing broken
    // highlights on one edge and a shallow shadow on the other.
    if(detail>.10){
      float dx=noise(lipGrain+vec3(.27,0,0))-noise(lipGrain-vec3(.27,0,0));
      float dy=noise(lipGrain+vec3(0,.24,0))-noise(lipGrain-vec3(0,.24,0));
      keratinSlope=lip*detail*vec2(.55*dx,.20*dy);
    }
    furrow=lip*broken*(0.51-0.69*noise(pos)-0.31*noise(world*vec3(73.0,32.0,32.0)))+.095*lip*fissure;
  }
  if(lightingMode==9.0) {gl_FragColor=vec4(vec3(roughness),1);return;}
  if(lightingMode==10.0) {gl_FragColor=vec4(vec3(0.5+fine*relief-pit*0.35-furrow),1);return;}
  if(!clay){
    vec3 grain=vec3(fine,variation,-0.6*fine);
    vec3 bump=relief*(grain*0.117-pit*offset*0.77)+vec3(0.255*furrow,0.036*furrow+.08*microFolds,0);
    bump.xy+=keratinSlope;
    bump-=microSlope*(.48+.28*tzone);
    // The philtrum and chin have a fine network of crossed skin
    // micro-ridges. Reconstruct the local slopes, not a uniform noise tint.
    if(detail>.14 && perioral>.04){
      vec3 reliefUV=world*vec3(82.0,77.0,69.0);
      float gx=noise(reliefUV+vec3(.24,0,0))-noise(reliefUV-vec3(.24,0,0));
      float gy=noise(reliefUV+vec3(0,.24,0))-noise(reliefUV-vec3(0,.24,0));
      bump.xy+=vec2(gx,gy)*(.32*detail*perioral);
    }
    // Rotate surface detail with the head as it orbits.
    vec2 bx=vec2(yaw.x*bump.x+yaw.y*bump.z,yaw.x*bump.z-yaw.y*bump.x);
    vec3 micro=vec3(bx.x,pitch.x*bump.y-pitch.y*bx.y,pitch.x*bx.y+pitch.y*bump.y);
    n=normalize(n+micro-n*dot(micro,n));
  }
  if(!clay && lid>0.0) n=normalize(n+vec3(0.012*fine,0.147*wrinkle,0));
  ndl=dot(n,key);
  float wrap=0.19+0.14*material.z+0.12*thin+0.07*lowerFace;
  float diffused=mix(ndl,light.y,clamp(0.19+0.18*dermis+0.19*thin,0.0,0.56)*smoothstep(-0.14,0.25,ndl));
  float diffuse=max(0.0,(diffused+wrap)/(1.0+wrap));
  float soft=max(0.0,dot(n,fill));
  float edge=max(0.0,dot(n,rim));
  float scatter=0.067*(material.z+thin)*max(0.0,0.75-abs(ndl));
  // Approximate diffuse transport across the terminator in thicker
  // pads. Keep the gain bounded and leave feature shaders unchanged.
  scatter+=0.027*dermis*smoothstep(-0.67,0.42,ndl)*(1.0-smoothstep(0.25,0.89,ndl));
  float cheekBounce=.029*lowerFace*dermis*(1.0-smoothstep(.16,.81,ndl));
  scatter+=cheekBounce;
  float term=max(0.0,dot(n,h));
  float a2=pow(roughness,4.0);
  float D=a2/(3.14159*pow(term*term*(a2-1.0)+1.0,2.0));
  // Dielectric Fresnel and Smith masking for the GGX specular lobe.
  // Integrate a finite key by bounding the effective highlight width.
  float nv=clamp(n.z,0.0,1.0);
  float nl=max(0.0,ndl);
  float k=(roughness+1.0)*(roughness+1.0)*0.125;
  float G=nl/(nl*(1.0-k)+k);
  float F=mix(0.028,0.048,skin.z)+0.952*pow(1.0-h.z,5.0);
  float spec=min(0.138,1.11*D*F*G/(4.0*(nv*(1.0-k)+k)));
  spec*=1.0-0.30*body;
  spec=min(.143,spec*(1.0+.12*tipOil));
  scatter+=light.z*0.18*thin;
  // A weak broad transport lobe through the superficial dermis, with
  // slightly more transmission on the sides than over the sternum.
  float dermalSide=1.0-exp(-0.23*world.x*world.x);
  float bodyScatter=body*(0.017+0.012*dermalSide+0.003*dermalPatch)*
    max(0.0,1.0-abs(ndl))*max(0.0,0.9-n.z*0.35);
  scatter+=bodyScatter;
  // Bounce from the lower studio wall lights the underside of the tip,
  // alar rims and lips without filling the recessed nasal lining.
  float bounce=max(0.0,dot(n,vec3(-0.16,0.87,0.46)));
  float ambient=(lightingMode==13.0?.201:lightingMode==14.0?.161:.178)+0.154*soft+0.142*edge+scatter+0.099*bounce*bounce;
  float nosePad=exp(-pow(abs(world.x)/0.56,2.0)-pow(abs(world.y-1.93)/0.40,2.0))*smoothstep(3.50,4.14,world.z);
  ambient+=0.079*bounce*nosePad;
  // A small broad transport lobe around the alar mound and columella.
  // It affects only exposed skin, not the recessed nostril surfaces.
  float alarBounce=exp(-pow((abs(world.x)-.51)/.42,2.0)-pow((world.y-2.07)/.42,2.0))
    *smoothstep(2.8,3.58,world.z)*step(0.0,kind)*(1.0-smoothstep(.12,.46,skin.x));
  ambient+=.055*alarBounce*bounce;
  // Indirect light reflected from the upper thorax and nearby skin reaches
  // the exposed submental and philtral surfaces. Preserve the true cavity
  // shadows and the mandibular outline, without a harsh synthetic band.
  float submental=exp(-pow(world.x/1.72,2.0)-pow((world.y-5.31)/.76,2.0))*smoothstep(.98,2.55,world.z)*step(0.0,kind);
  ambient+=.058*submental*(.30+.70*bounce)*(1.0-smoothstep(.13,.60,skin.x));
  float subnasal=exp(-pow(world.x/.87,2.0)-pow((world.y-2.39)/.43,2.0))*smoothstep(2.72,3.57,world.z)*step(0.0,kind);
  ambient+=.041*subnasal*bounce*(1.0-smoothstep(.12,.58,skin.x));
  // Soft bounce under the brow pad avoids over-darkening from a
  // depth buffer made for larger structures like cheeks and nose.
  float orbitalPad=exp(-pow(abs(abs(world.x)-1.57)/0.82,4.0)-pow(abs(world.y+0.67)/0.57,2.0))
    *smoothstep(2.0,2.62,world.z);
  float underBrow=orbitalPad*(1.0-smoothstep(-0.78,-0.44,world.y));
  float tissueVisibility=mix(visibility,0.62*visibility+0.38,orbitalPad);
  // Broader light wrap across the brow pad reduces the sharp transition.
  float browDiffuse=0.5*(diffuse+smoothstep(-0.36,0.92,ndl));
  diffuse=mix(diffuse,browDiffuse,0.61*underBrow);
  float frontalFill=0.055*pow(max(0.0,dot(n,normalize(vec3(-.08,-.18,.98)))),1.8);
  // The oily bulb of the nose reflects a broad warm source without a
  // fixed painted highlight; the lobe follows the sculpted surface.
  float tipShine=tipOil*.047*pow(max(0.0,dot(n,normalize(vec3(.16*studio,-.43,.89)))),13.0);
  frontalFill+=tipShine;
  float underEyePad=exp(-pow(abs(abs(world.x)-1.72)/1.12,2.0)-pow(abs(world.y-.63)/.55,2.0))*smoothstep(1.85,2.40,world.z);
  float tone=ambient+frontalFill+.047*underEyePad*(1.0-.45*diffuse)+tissueVisibility*(0.463*diffuse+spec)+0.025*orbitalPad*soft;
  if(lightingMode==11.0){gl_FragColor=vec4(vec3(tone),1.0);return;}
  if(!clay) {
    float moisture=skin.z*(0.5+0.5*noise(world*38.0));
    float meniscus=smoothstep(0.08,0.56,skin.z)*lid;
    // The tear film sees the overhead panel even when the camera is
    // level with the globe. Only the wet lower return reflects it.
    float panel=exp(-pow(abs(n.y+0.71)/0.235,2.0))*smoothstep(0.12,0.53,nv);
    tone+=0.44*meniscus*panel*(0.72+0.28*noise(world*24.0));
    tone+=meniscus*(0.29*pow(term,67.0)+0.067*soft+0.086*pow(1.0-nv,2.0))*(0.81+0.19*noise(world*25.0))+0.024*wrinkle;
    float reflectedSky=pow(max(0.0,dot(n,normalize(vec3(0.19*studio,-0.24,0.95)))),8.0);
    tone+=lip*moisture*pow(term,32.0)*0.064;
    tone+=lowerLip*reflectedSky*(0.045+0.065*variation-0.11*furrow);
    tone+=lowerLip*.055*pow(term,57.0)*(0.4+0.6*noise(world*vec3(18.0,31.0,20.0)));
    // The lower lip has a broken saliva film: a second small dielectric
    // lobe catches the overhead source only where the tissue is damp.
    float filmPatch=smoothstep(.36,.73,noise(world*vec3(31.0,28.0,23.0)));
    float lipGlint=pow(max(0.0,dot(n,normalize(vec3(.13*studio,-.24,.96)))),36.0);
    tone+=lowerLip*moisture*.073*filmPatch*lipGlint;
    float lining=smoothstep(0.01,0.39,-kind);
    if(lining>0.0){
      float folds=noise(world*vec3(31.0,24.0,9.0));
      float bounce=0.11+0.085*soft+0.17*max(0.0,dot(n,normalize(vec3(-0.28,0.65,0.52))));
      tone=mix(tone,0.51*tone+0.71*bounce+0.17*(folds-0.5)+0.11*fine+moisture*0.19*pow(term,31.0),lining);
    }
    tone*=1.0-0.084*lip-0.046*thin;
    // Broad pigmentation breaks up the underlying albedo. Sparse tiny
    // darker spots favor exposed malar skin; neither layer moves on drag.
    float faceSkin=smoothstep(1.13,3.0,world.z)*(1.0-thin);
    float spot=smoothstep(0.245,0.415,variation+0.21*pigment);
    tone+=faceSkin*(0.028*pigment+0.032*variation-0.041*spot*(0.37+cheekSkin));
    tone+=relief*((noise(world*5.6)-0.5)*0.033+fine*0.060-pit*(0.108+0.020*cheekSkin))-0.086*furrow;
    tone+=dermis*(0.031*variation-0.023*smoothstep(0.18,0.40,variation)*cheekSkin)+portraitGrain;
  }
  float depthLoss = clamp(skin.x,0.0,0.98);
  tone*=1.0-depthLoss;
  float fibreShadow=studio>0.0?follicle.g:follicle.b;
  // Fine undergrowth and follicular pigment darken the actual
  // brow bed softly between the rooted shafts, instead of drawn outlines.
  tone*=1.0-0.143*follicle.r-(0.081+0.083*diffuse)*fibreShadow;
  if(clay) { gl_FragColor=vec4(vec3(clamp(tone,0.012,1.0)),1);return; }
  vec2 uv=(world.xy+vec2(4.0,2.5))/8.0;
  float faceMask=smoothstep(0.72,2.26,world.z)*smoothstep(-2.5,-1.7,world.y);faceMask*=1.-externalCamera*smoothstep(4.4,6.1,world.y)*bustSurface;
  vec3 albedo=mix(vec3(225,179,154)/255.0,texture2D(complexion,uv).rgb,faceMask)*(255.0/190.0);
  albedo*=1.0+microPigment*vec3(.15,.26,.30);
  float blood=clamp(0.70*thin*(1.0-lid)+0.9*smoothstep(0.02,0.4,-kind)+.23*lid*smoothstep(.07,.35,skin.z),0.0,1.0);
  // Natural follicular pigment and contact shadow beneath the real fibers.
  albedo*=mix(vec3(1.0),vec3(.55,.43,.34),rootOcclusion*.88);
  albedo*=mix(vec3(1.0),vec3(1.02,0.83,0.83),blood);
  float lateralSkin=smoothstep(2.18,3.20,abs(world.x))*(1.0-smoothstep(1.65,2.85,world.z))
    *smoothstep(-1.1,.38,world.y)*(1.0-rootOcclusion)*(1.0-earTissue);
  float lateralPigment=noise(world*vec3(2.7,2.1,1.9)+1.83)-.5;
  albedo*=1.0+lateralSkin*(vec3(.038,.024,.016)*lateralPigment+vec3(.018,-.008,-.012));
  if(earTissue>.01){
    // Cartilage is thinner and more vascular than cheek skin. Small
    // irregular capillary tracings follow the actual pinna mesh.
    float earPatch=noise(world*vec3(7.8,10.1,8.6));
    float fineVessel=(1.0-smoothstep(.007,.031,abs(noise(world*vec3(13.2,19.2,11.3)+2.9)-.48)))
      *smoothstep(.44,.79,earPatch)*smoothstep(.12,.43,thin);
    float flush=earTissue*(.23+.33*thin+.16*earPatch+.12*fineVessel);
    albedo*=mix(vec3(1.0),vec3(1.04,.86,.83),flush);
  }
  float blush=exp(-pow(abs(abs(world.x)-2.00)/1.05,2.0)-pow(abs(world.y-1.52)/1.02,2.0))*faceMask;
  albedo=mix(albedo, albedo*vec3(1.02,.90,.91),.17*blush);
  // The lower skin shares the face pigment base, with slight broken
  // vascular mottling instead of extending the face's freckles downward.
  if(body>0.0) {
    // Two scales of low-contrast pigment; cooler and warmer areas remain
    // variation in skin reflectance, not shadows painted onto the mesh.
    float tint=noise(world*vec3(0.89,0.66,0.92)+3.71)-0.5;
    float fleck=smoothstep(0.16,0.36,variation+0.10*dermalPatch);
    float lumen=0.045*tint+0.034*dermalPatch-0.024*fleck;
    albedo*=1.0+body*(vec3(lumen)+vec3(0.068,-0.023,-0.048)*(0.64*tint+0.36*dermalPatch));
  }
  float vermilion=smoothstep(0.025,0.97,lip+lip*(1.0-lip)*(1.75*variation+0.49*fine));
  float lipCenter=exp(-pow(world.x/1.04,2.0));
  float lipEdge=1.0-smoothstep(.24,.84,lip);
  vec3 rose=mix(vec3(1.16,.655,.606),vec3(1.20,.716,.663),lowerLip);
  rose*=1.0+vec3(0.073,0.128,0.105)*variation-vec3(0.024,0.052,0.043)*furrow;
  rose*=1.0+vec3(.02,-.035,-.025)*lipCenter-vec3(.008,.040,.026)*lipEdge;
  float wetEdge=lip*smoothstep(.34,.61,skin.z);
  rose*=mix(vec3(1.0),vec3(.96,.88,.90),.33*wetEdge);
  albedo=mix(albedo,rose,0.70*vermilion);
  // Slight asymmetric vascular shading follows the actual cheek, not a
  // uniform face mask. The highlight is broad and off-axis.
  float warmth=0.017*noise(world*2.2+4.9)*faceMask;
  albedo+=vec3(warmth,-.35*warmth,-.38*warmth)+tipOil*vec3(.020,-.008,-.009);
  // Cool skylight on the cheek and neutral reflection from the oily
  // surface sit above the pigment. The shadow side retains red bounce.
  float reflection=min(tone,spec*tissueVisibility*(1.0-depthLoss)*(.89+.11*lip));
  vec3 rgb=(tone-reflection)*albedo*headTint(lightingMode)+reflection*vec3(1.05,1.02,0.96)*headTint(lightingMode);
  // Fine dielectric highlights on moist lip plate edges. Unlike pigment,
  // the white glint follows the normal and light as the head turns.
  float moistPlate=lowerLip*lipPlate*(.28+.72*skin.z);
  float lipSpark=pow(max(0.0,dot(n,normalize(vec3(.10*studio,-.16,.98)))),39.0);
  // A broad soft source picks out individual broken wet lip plates.
  // Preserve the little luminance differences at close inspection.
  float softGlint=pow(max(0.0,dot(n,normalize(vec3(.14*studio,-.22,.96)))),13.0);
  rgb+=vec3(.171,.157,.142)*moistPlate*(.48*lipSpark+.52*softGlint)*(1.0-depthLoss);
  float skinSheen=pow(max(0.0,dot(n,normalize(vec3(.10*studio,-.24,.965)))),12.0);
  float oilyPatches=.48+.52*noise(world*vec3(49.0,51.0,43.0));
  rgb+=vec3(.054,.047,.039)*perioral*skinSheen*oilyPatches*(1.0-depthLoss);
  rgb+=vec3(.034,.015,-.020)*diffuse*visibility;
  rgb+=bodyScatter*vec3(0.15,-0.037,-0.054);
  rgb+=earTissue*thin*light.z*vec3(.07,.012,-.012);
  // Bound red-biased dermal transport at areas of thin vascular skin:
  // it is diffusion in the existing lighting model, not a waxy clearcoat.
  float dermalTint=(scatter+light.z*0.07)*smoothstep(0.8,2.7,world.z)*(1.0-0.58*lip);
  rgb+=dermalTint*vec3(0.116,-0.022,-0.052)+cheekBounce*vec3(.32,.12,-.035);
  rgb+=vec3(-0.039,0.017,0.054)*soft*soft*tone;
  rgb+=vec3(0.020,0.047,0.072)*edge;
  // A broad cool window grazes the near cheekbone and nose.
  float window=pow(max(0.0,dot(n,normalize(vec3(0.53*studio,-0.15,0.84)))),9.0);
  rgb+=vec3(0.021,0.041,0.057)*window*(1.0-depthLoss)*(1.0-0.65*lip)*(0.84+0.16*porePatch);
  rgb+=vec3(0.021,0.012,0.031)*(1.0-smoothstep(0.06,0.54,tone));
  if(body>0.0 && detail>0.17) {
    // Sparse tapered vellus microdetail. Sculpted silhouette and shadow
    // remain geometry; these short filaments only catch grazing light.
    vec3 ff=world*vec3(30.0,15.0,26.0);
    vec3 cell=floor(ff);
    float hseed=hash(cell+57.3);
    vec3 q=fract(ff)-vec3(0.22+0.52*hseed,0.52,0.21+0.52*hash(cell+19.0));
    q.x-=q.y*(0.36*hseed-0.19);
    q.z-=q.y*0.16;
    float strand=step(0.84,hseed)*(1.0-smoothstep(0.015,0.082-0.055*abs(q.y)*2.0,length(q.xz)))
      *(1.0-smoothstep(0.095,0.37,abs(q.y)));
    rgb+=vec3(0.049,0.039,0.025)*strand*body*detail*(0.18+0.82*edge);
  }
  // Facial vellus becomes visible only at macro distance, not as visible
  // stubble at fit scale. Anchor small irregular fibers in the bind mesh.
  if(body<0.01 && detail>0.20 && lip<0.03 && rootOcclusion<0.05){
    float faceFuzz=smoothstep(1.05,2.45,world.z)*smoothstep(.72,1.34,world.y)
      *(1.0-smoothstep(3.0,3.56,world.y))*smoothstep(.90,1.61,abs(world.x));
    vec3 ff=world*vec3(37.0,17.0,31.0);
    vec3 cellF=floor(ff);
    float seedF=hash(cellF+73.1);
    vec3 fp=fract(ff)-vec3(.27+.46*seedF,.5,.22+.45*hash(cellF+13.7));
    fp.x-=fp.y*(seedF*.43-.19);
    float f=step(.89,seedF)*(1.0-smoothstep(.018,.088,length(fp.xz)))*(1.0-smoothstep(.13,.37,abs(fp.y)));
    rgb+=vec3(.036,.032,.026)*faceFuzz*f*detail*(.12+.88*edge);
  }
  // Fill only a fraction of the sub-pixel coverage. At close range
  // the tubes themselves provide the dark shaft, not the bind-space map.
  float browLod=smoothstep(0.013,0.056,2.0*screenPixel.y/max(0.0001,scale.y));
  rgb*=1.0-mix(0.16,0.46,browLod)*follicle.a;
  gl_FragColor=vec4(clamp(rgb,0.0,1.0),1);
}`;
