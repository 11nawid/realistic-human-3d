import { nativeShaderSource } from './gpuDialect';
import type { ArtworkRenderer, PointerState } from '../../types';
import { paintIrises, type RenderMesh } from './features';
import { bindExpression } from './expression';
import type { LivePortraitRig } from './livePortrait';
import { fitReference, referencePoint } from './referenceFit';
import {portraitScale} from './portraitLens';
import { gazeTarget } from './gazeTarget';
import { browContactWidth, browContactHeight } from './browContact';
import { clamp } from '../../math';
import { ramp } from '../skin/anatomy';
import {
  faceCoordinates,
  faceCoverage,
  headBottom,
  headPivot,
  headStrides,
  headSurface,
  headTop,
} from './geometry';

import {
  cardScale,
  cardX,
  cardY,
  captureHeight,
  captureWidth,
  createSoftwareHead,
  type HeadFrame,
} from './softwareHead';

type Point = [number, number, number];
type Hit = { p: Point; normal: Point; u: number; v: number; softness: number; facing: number; ear: boolean; body: boolean };
type Grip = 'face' | 'shell' | 'orbital';

import { vertex, fragment } from './lighting';
import {colorHeadMode} from './headLighting';
import { createScalpHair } from './scalp/drawHair';
import { scalpRootField } from './scalp/follicles';
import { createBust } from './bust';
import { joinPortrait } from './joinPortrait';
import { bakeComplexion, pigmentSize } from './complexion';
import { bakeSkinMicrodetail,skinMicroSize } from './skinMicrodetail';
import { makeHairBrush, pickHairBrush } from './hairBrush';
function createProgram(gl: WebGLRenderingContext,webgl2=false) {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, nativeShaderSource(text,type===gl.FRAGMENT_SHADER,webgl2));
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      gl.deleteProgram(program);
      return null;
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  console.error(gl.getProgramInfoLog(program));
  gl.deleteProgram(program);
  return null;
}

/** Compile the identical native portrait shader without synchronously waiting
 * for each shader's compile/link status when the GPU exposes parallel compile.
 * Only body-mode initialization uses this; the head editor keeps its own pipeline.
 */
export async function prepareExternalHeadProgram(gl:WebGL2RenderingContext):Promise<WebGLProgram|null>{
 const ext=gl.getExtension('KHR_parallel_shader_compile');
 if(!ext)return createProgram(gl as unknown as WebGLRenderingContext,true);
 const program=gl.createProgram();if(!program)return null;
 for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
   const shader=gl.createShader(type);if(!shader){gl.deleteProgram(program);return null;}
   gl.shaderSource(shader,nativeShaderSource(source,type===gl.FRAGMENT_SHADER,true));gl.compileShader(shader);gl.attachShader(program,shader);gl.deleteShader(shader);
 }
 gl.linkProgram(program);
 while(!gl.getProgramParameter(program,ext.COMPLETION_STATUS_KHR)){
   if(gl.isContextLost()){gl.deleteProgram(program);return null;}
   await new Promise<void>(resolve=>setTimeout(resolve,16));
 }
 if(!gl.getProgramParameter(program,gl.LINK_STATUS)){console.error(gl.getProgramInfoLog(program));gl.deleteProgram(program);return null;}
 return program;
}
export function createGpuHead(capture: HTMLCanvasElement, shared?:LivePortraitRig, external?:{gl:WebGL2RenderingContext;canvas:HTMLCanvasElement;program?:WebGLProgram}) {
  const layer = external?.canvas??document.createElement('canvas');
  const gl = (external?.gl as unknown as WebGLRenderingContext|undefined)??layer.getContext('webgl', { alpha: true, depth: true, antialias: true, premultipliedAlpha: true });
  if (!gl || (!external&&!gl.getExtension('OES_element_index_uint'))) return null;
  const program = external?.program??createProgram(gl,!!external);
  const vertexBuffer = gl.createBuffer(),
    indexBuffer = gl.createBuffer(),
    plate = gl.createTexture();
  if (!program || !vertexBuffer || !indexBuffer || !plate) return null;
  const glass = gl.createTexture();
  const follicles = gl.createTexture();
  const complexion = gl.createTexture();
  const microSkin = gl.createTexture();
  const bindBuffer = gl.createBuffer(),
    scalpOcclusionBuffer = gl.createBuffer(),
    shadow = gl.createTexture(),
    target = gl.createFramebuffer(),
    depth = gl.createRenderbuffer();
  if (!glass || !follicles || !complexion || !microSkin || !bindBuffer || !scalpOcclusionBuffer || !shadow || !target || !depth) return null;
  const gpu = gl;
  const uniforms = Object.fromEntries(
    [
      'externalCamera','bodyProjection','bodyView',
      'yaw',
      'pitch',
      'scale',
      'center',
      'pivot',
      'touch',
      'earContact',
      'pressNormal',
      'shear',
      'activation',
      'face',
      'browContact',
      'complexion',
      'microSkin',
      'underGlass',
      'refracting',
      'screenPixel',
      'shadowMap',
      'shadowPass',
      'lightingMode',
    ].map((key) => [key, gl.getUniformLocation(program, key)]),
  );
  let lines: WebGLBuffer | null = null;let vertexBytes=0;
  let lastShadowAt=-Infinity,lastShadowView="",shadowDirty=true;
  const scalpHair = createScalpHair(gl,shared?count=>shared.groom(count):undefined,!!external);
  const vao=external?.gl.createVertexArray();
  const headAttributes = ([
    ['point', 3, 0],
    ['normal', 3, 3],
    ['region', 4, 6],
    ['faceUV', 2, 10],
    ['tissue', 4, 12],
  ] as const).map(([key, size, offset]) => [gpu.getAttribLocation(program, key), size, offset] as const);
  const bindIndex = gpu.getAttribLocation(program, 'bindPoint');
  const scalpIndex = gpu.getAttribLocation(program, 'scalpOcclusion');
  function bindHeadAttributes() {
    if(vao)external!.gl.bindVertexArray(vao);
    gpu.useProgram(program);
    gpu.bindBuffer(gpu.ARRAY_BUFFER, vertexBuffer);
    gpu.bindBuffer(gpu.ELEMENT_ARRAY_BUFFER, indexBuffer);
    for (const [index, size, offset] of headAttributes) {
      gpu.enableVertexAttribArray(index);
      gpu.vertexAttribPointer(index, size, gpu.FLOAT, false, headStrides * 4, offset * 4);
    }
    gpu.bindBuffer(gpu.ARRAY_BUFFER, bindBuffer);
    gpu.enableVertexAttribArray(bindIndex);
    gpu.vertexAttribPointer(bindIndex, 3, gpu.FLOAT, false, 0, 0);
    gpu.bindBuffer(gpu.ARRAY_BUFFER, scalpOcclusionBuffer);
    gpu.enableVertexAttribArray(scalpIndex);
    gpu.vertexAttribPointer(scalpIndex, 2, gpu.FLOAT, false, 0, 0);
  }
  bindHeadAttributes();
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, glass);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(uniforms.underGlass, 2);
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_2D, complexion);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pigmentSize, pigmentSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, shared?.pigment()??bakeComplexion());
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.uniform1i(uniforms.complexion, 4);
  gl.activeTexture(gl.TEXTURE5);
  gl.bindTexture(gl.TEXTURE_2D, microSkin);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,skinMicroSize,skinMicroSize,0,gl.RGBA,gl.UNSIGNED_BYTE,shared?.microSurface()??bakeSkinMicrodetail());
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.uniform1i(uniforms.microSkin,5);
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, follicles);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.uniform1i(uniforms.browContact, 3);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, shadow);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 1024, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadow, 0);
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, 1024, 1024);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, plate);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, capture.width, capture.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.uniform1i(uniforms.face, 0);
  gl.uniform1i(uniforms.shadowMap, 1);
  gl.uniform3f(uniforms.pivot, 0, headPivot.y, headPivot.z);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.frontFace(gl.CW);
  gl.clearColor(0, 0, 0, 0);
  return {
    available: () => !gpu.isContextLost(),
    simulateContextLoss: () => gpu.getExtension('WEBGL_lose_context')?.loseContext(),
    resize(width: number, height: number, density: number) {
      if(!external){layer.width = Math.max(1, Math.round(width * density));layer.height = Math.max(1, Math.round(height * density));}
      bindHeadAttributes();gpu.activeTexture(gpu.TEXTURE2);gpu.bindTexture(gpu.TEXTURE_2D,glass);
      gpu.activeTexture(gpu.TEXTURE2);
      gpu.texImage2D(gpu.TEXTURE_2D, 0, gpu.RGBA, layer.width, layer.height, 0, gpu.RGBA, gpu.UNSIGNED_BYTE, null);
      gpu.uniform2f(uniforms.screenPixel, 1 / layer.width, 1 / layer.height);
      gpu.activeTexture(gpu.TEXTURE0);
      gpu.viewport(0, 0, layer.width, layer.height);
    },
    setMesh(mesh: HeadFrame['mesh'], rebuild: boolean,startFloat=0) {
      bindHeadAttributes();
      if(rebuild)shadowDirty=true;
      gpu.bindBuffer(gpu.ARRAY_BUFFER, vertexBuffer);
      if(vertexBytes===mesh.vertices.byteLength)gpu.bufferSubData(gpu.ARRAY_BUFFER,startFloat*4,startFloat?mesh.vertices.subarray(startFloat):mesh.vertices);else{gpu.bufferData(gpu.ARRAY_BUFFER,mesh.vertices,gpu.DYNAMIC_DRAW);vertexBytes=mesh.vertices.byteLength;}
      if (!rebuild) return;
      scalpHair?.setScalp(mesh);
      const roots=scalpHair?scalpRootField(mesh):new Float32Array(2*mesh.vertices.length/headStrides);
      // Preserve pinna tissue markers if the GPU hair program is unavailable.
      if(!scalpHair)for(let i=mesh.earVertexStart;i<mesh.skinCount;i++)roots[i*2+1]=1;
      gpu.bindBuffer(gpu.ARRAY_BUFFER, scalpOcclusionBuffer);
      gpu.bufferData(gpu.ARRAY_BUFFER, roots,gpu.STATIC_DRAW);
      if (lines) { gpu.deleteBuffer(lines); lines = null; }
      if (mesh.browContact) {
        gpu.activeTexture(gpu.TEXTURE3);
        gpu.bindTexture(gpu.TEXTURE_2D, follicles);
        gpu.texImage2D(gpu.TEXTURE_2D, 0, gpu.RGBA, browContactWidth, browContactHeight, 0, gpu.RGBA, gpu.UNSIGNED_BYTE, mesh.browContact);
        gpu.generateMipmap(gpu.TEXTURE_2D);
        gpu.activeTexture(gpu.TEXTURE0);
      }
      gpu.bindBuffer(gpu.ARRAY_BUFFER, bindBuffer);
      gpu.bufferData(gpu.ARRAY_BUFFER, mesh.bind!, gpu.STATIC_DRAW);
      gpu.bindBuffer(gpu.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gpu.bufferData(gpu.ELEMENT_ARRAY_BUFFER, mesh.indices, gpu.STATIC_DRAW);
    },
    faceUpdated() {
      gpu.activeTexture(gpu.TEXTURE0);gpu.bindTexture(gpu.TEXTURE_2D,plate);gpu.texSubImage2D(gpu.TEXTURE_2D, 0, 0, 0, gpu.RGBA, gpu.UNSIGNED_BYTE, capture);
    },
    draw(ctx: CanvasRenderingContext2D|null, frame: HeadFrame, width: number, height: number, time: number, reduced: boolean, fullHairDensity: boolean) {
      bindHeadAttributes();
      if(external){for(const [unit,tex] of [[0,plate],[1,shadow],[2,glass],[3,follicles],[4,complexion],[5,microSkin]] as const){gpu.activeTexture(gpu.TEXTURE0+unit);gpu.bindTexture(gpu.TEXTURE_2D,tex);}gpu.activeTexture(gpu.TEXTURE0);gpu.enable(gpu.DEPTH_TEST);gpu.depthFunc(gpu.LEQUAL);gpu.depthMask(true);gpu.disable(gpu.BLEND);gpu.enable(gpu.CULL_FACE);gpu.cullFace(gpu.BACK);gpu.frontFace(gpu.CW);gpu.disable(gpu.SCISSOR_TEST);gpu.colorMask(true,true,true,true);}
      gpu.uniform1f(uniforms.externalCamera,frame.bodyProjection?1:0);if(frame.bodyProjection&&frame.bodyView){gpu.uniformMatrix4fv(uniforms.bodyProjection,false,frame.bodyProjection);gpu.uniformMatrix3fv(uniforms.bodyView,false,frame.bodyView);}
      gpu.uniform2f(uniforms.yaw, frame.yawCos, frame.yawSin);
      gpu.uniform2f(uniforms.pitch, frame.pitchCos, frame.pitchSin);
      gpu.uniform2f(uniforms.scale, (2 * frame.fit) / width, (2 * frame.fit) / height);
      gpu.uniform2f(uniforms.center, (2 * frame.centerX) / width - 1, 1 - (2 * frame.centerY) / height);

      gpu.uniform1f(uniforms.lightingMode, frame.lightingMode);
      gpu.uniform4f(uniforms.touch, ...frame.contact);
      gpu.uniform1f(uniforms.earContact, frame.earContact ? 1 : 0);
      gpu.uniform3fv(uniforms.pressNormal, frame.pressNormal);
      gpu.uniform3f(uniforms.shear, ...frame.shear);
      gpu.uniform3f(uniforms.activation, ...frame.muscle);
      const { glassStart, browStart, detailStart, toolStart, probeActive, indices } = frame.mesh;
      const drawProbe = () => {
        if (probeActive) gpu.drawElements(gpu.TRIANGLES, glassStart - toolStart, gpu.UNSIGNED_INT, toolStart * 4);
      };
      const showHair = scalpHair && colorHeadMode(frame.lightingMode);
      const viewStamp=[frame.yawCos,frame.yawSin,frame.pitchCos,frame.pitchSin].map(v=>Math.round(v*400)).join(':')+':'+frame.lightingMode;
      const shadowDue=shadowDirty||(external?(time-lastShadowAt>(frame.details?.35:1.5)):(viewStamp!==lastShadowView||frame.contact[3]>.001||time-lastShadowAt>.09));
      if(shadowDue){
      lastShadowAt=time;lastShadowView=viewStamp;shadowDirty=false;
      gpu.activeTexture(gpu.TEXTURE1);
      gpu.bindTexture(gpu.TEXTURE_2D, null);
      gpu.bindFramebuffer(gpu.FRAMEBUFFER, target);
      gpu.viewport(0, 0, 1024, 1024);
      gpu.clearColor(1, 1, 0, 0);
      gpu.clear(gpu.COLOR_BUFFER_BIT | gpu.DEPTH_BUFFER_BIT);
      gpu.uniform1f(uniforms.shadowPass, 1);
      const bustOffset = frame.mesh.bustIndexCount ?? 0;
      gpu.drawElements(gpu.TRIANGLES, browStart - bustOffset, gpu.UNSIGNED_INT, bustOffset * 4);
      // Microscopic fibers use the local directional contact atlas. The
      // 1024px cast-shadow map cannot resolve their widths without speckling.

      drawProbe();
      if (showHair) {
        scalpHair.draw(time, reduced, 1, 1, 0, 0, 1024, 1024,
          frame.yawCos, frame.yawSin, frame.pitchCos, frame.pitchSin, frame.lightingMode, true,false,frame.bodyProjection,frame.bodyView);
        bindHeadAttributes();
      }
      gpu.bindFramebuffer(gpu.FRAMEBUFFER, null);
      gpu.activeTexture(gpu.TEXTURE1);gpu.bindTexture(gpu.TEXTURE_2D, shadow);
      gpu.activeTexture(gpu.TEXTURE0);
      }
      gpu.viewport(0, 0, layer.width, layer.height);
      if(!external){gpu.clearColor(0, 0, 0, 0);gpu.clear(gpu.COLOR_BUFFER_BIT | gpu.DEPTH_BUFFER_BIT);}
      gpu.uniform1f(uniforms.shadowPass, 0);
      // Apply canvas zoom to the projection so the eye retains subpixel
      // detail instead of magnifying a low-resolution intermediate image.
      const transform = ctx?.getTransform()??{a:1,d:1,e:0,f:0},canvasWidth=ctx?.canvas.width??layer.width,canvasHeight=ctx?.canvas.height??layer.height,
        zoom = (transform.a * width) / canvasWidth;
      gpu.uniform2f(uniforms.scale, (2 * frame.fit * zoom) / width, (2 * frame.fit * zoom) / height);
      gpu.uniform2f(
        uniforms.center,
        2 * ((frame.centerX * zoom) / width + transform.e / canvasWidth) - 1,
        1 - 2 * ((frame.centerY * zoom) / height + transform.f / canvasHeight),
      );
      if (import.meta.env.DEV && frame.lightingMode === 3) {
        if (!lines) {
          lines = gpu.createBuffer();
          gpu.bindBuffer(gpu.ELEMENT_ARRAY_BUFFER, lines);
          const edges = new Uint32Array(frame.mesh.skinIndices * 2);
          for (let i = 0; i < frame.mesh.skinIndices; i += 3) {
            const a = indices[i],
              b = indices[i + 1],
              c = indices[i + 2];
            edges.set([a, b, b, c, c, a], 2 * i);
          }
          gpu.bufferData(gpu.ELEMENT_ARRAY_BUFFER, edges, gpu.STATIC_DRAW);
        }
        gpu.bindBuffer(gpu.ELEMENT_ARRAY_BUFFER, lines);
        gpu.drawElements(gpu.LINES, frame.mesh.skinIndices * 2, gpu.UNSIGNED_INT, 0);
        gpu.bindBuffer(gpu.ELEMENT_ARRAY_BUFFER, indexBuffer);
      } else {
        const limit = frame.details ? toolStart : detailStart;
        gpu.drawElements(gpu.TRIANGLES, browStart, gpu.UNSIGNED_INT, 0);
        if (limit > detailStart) {
          gpu.enable(gpu.BLEND);
          gpu.blendFunc(gpu.ONE,gpu.ONE_MINUS_SRC_ALPHA);
          gpu.depthMask(false);
          gpu.drawElements(gpu.TRIANGLES,limit-detailStart,gpu.UNSIGNED_INT,detailStart*4);
          gpu.depthMask(true);
          gpu.disable(gpu.BLEND);
        }
        if (detailStart > browStart) {
          gpu.enable(gpu.BLEND);
          gpu.blendFunc(gpu.ONE, gpu.ONE_MINUS_SRC_ALPHA);
          gpu.depthMask(false);
          gpu.drawElements(gpu.TRIANGLES, detailStart - browStart, gpu.UNSIGNED_INT, browStart * 4);
          gpu.depthMask(true);
          gpu.disable(gpu.BLEND);
        }
      }
      drawProbe();
      if (frame.yawCos > -0.5 && frame.lightingMode !== 3) {
        // Copy only the part of the opaque pass behind each cornea.
        gpu.activeTexture(gpu.TEXTURE2);
        const refracting = frame.details && frame.lightingMode !== 1;
        gpu.uniform1f(uniforms.refracting, refracting ? 1 : 0);
        if (refracting)
          for (const side of [-1, 1]) {
            const x = side * 1.614,
              z = 3.14 - headPivot.z;
            const rz=frame.yawCos*z-frame.yawSin*x;
            const factor=portraitScale(frame.pitchCos*rz);
            let sx = frame.centerX + frame.fit * factor * (frame.yawCos * x + frame.yawSin * z);
            let sy = frame.centerY - frame.fit * factor * frame.pitchSin * rz;
            if(frame.bodyProjection){const m=frame.bodyProjection, zz=3.14,w=m[3]*x+m[11]*zz+m[15];sx=(.5+.5*(m[0]*x+m[8]*zz+m[12])/w)*width;sy=(.5-.5*(m[1]*x+m[9]*zz+m[13])/w)*height;}
            // Include the projected globe plus refraction offset at the near eye.
            const r = Math.ceil(frame.fit * transform.a * factor * 0.93);
            const px = Math.round(sx * transform.a + transform.e),
              py = layer.height - Math.round(sy * transform.d + transform.f);
            const left = Math.max(0, px - r),
              bottom = Math.max(0, py - r);
            const w = Math.min(layer.width, px + r) - left,
              h = Math.min(layer.height, py + r) - bottom;
            if (w > 0 && h > 0) gpu.copyTexSubImage2D(gpu.TEXTURE_2D, 0, left, bottom, left, bottom, w, h);
          }
        gpu.activeTexture(gpu.TEXTURE0);
        gpu.enable(gpu.BLEND);
        gpu.blendFuncSeparate(gpu.SRC_ALPHA, gpu.ONE_MINUS_SRC_ALPHA, gpu.ONE, gpu.ONE_MINUS_SRC_ALPHA);
        gpu.drawElements(gpu.TRIANGLES, indices.length - glassStart, gpu.UNSIGNED_INT, 4 * glassStart);
        gpu.disable(gpu.BLEND);
      }
      if (showHair) {
        scalpHair.draw(time, reduced, (2 * frame.fit * zoom) / width, (2 * frame.fit * zoom) / height,
          2 * ((frame.centerX * zoom) / width + transform.e / canvasWidth) - 1,
          1 - 2 * ((frame.centerY * zoom) / height + transform.f / canvasHeight),
          layer.width, layer.height, frame.yawCos, frame.yawSin, frame.pitchCos, frame.pitchSin, frame.lightingMode, false, fullHairDensity,frame.bodyProjection,frame.bodyView);
        bindHeadAttributes();
      }
      if(ctx){ctx.save();ctx.resetTransform();ctx.drawImage(layer,0,0,ctx.canvas.width,ctx.canvas.height);ctx.restore();}if(external)external.gl.bindVertexArray(null);
    },
    dispose() {
      scalpHair?.dispose();
      gpu.deleteBuffer(lines);
      gpu.deleteTexture(glass);
      gpu.deleteTexture(follicles);
      gpu.deleteTexture(complexion);
      gpu.deleteTexture(microSkin);
      gpu.deleteTexture(shadow);
      gpu.deleteFramebuffer(target);
      gpu.deleteRenderbuffer(depth);
      gpu.deleteBuffer(bindBuffer);
      gpu.deleteBuffer(scalpOcclusionBuffer);
      gpu.deleteTexture(plate);
      gpu.deleteBuffer(vertexBuffer);
      gpu.deleteBuffer(indexBuffer);
      gpu.deleteProgram(program);
      if(external){if(vao)external.gl.deleteVertexArray(vao);}else gpu.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

export function createFullHead(
  renderer: ArtworkRenderer,
  screenWidth: number,
  screenHeight: number,
  pixelRatio: number,
  shared?:LivePortraitRig,
) {
  const capture = document.createElement('canvas');
  const inspection = new URLSearchParams(window.location.search);
  const diagnostic = inspection.get('headLight');
  const viewpoints = new Map<string, [number, number]>([
    ['front', [0, 0]],
    ['left-three-quarter', [0.79, 0]],
    ['right-three-quarter', [-0.79, 0]],
    ['left', [Math.PI / 2, 0]],
    ['right', [-Math.PI / 2, 0]],
    ['rear', [Math.PI, 0]],
    ['above', [0, -0.67]],
    ['below', [0, 0.67]],
    ['top', [0, -Math.PI / 2]],
    ['bottom', [0, Math.PI / 2]],
  ]);
  const diagnostics = [
    'studio',
    'clay',
    'reverse',
    'wire',
    'normals',
    'checker',
    'landmarks',
    'collision',
    'influence',
    'roughness',
    'displacement',
    'light',
    'roots',
    'daylight',
    'indoor',
  ];
  const lightingMode = import.meta.env.DEV ? Math.max(0, diagnostics.indexOf(diagnostic ?? '')) : 0;
  capture.width = 1536;
  capture.height = 768;
  let gpu = inspection.get('headGpu')==='software' && import.meta.env.DEV ? null : createGpuHead(capture,shared);
  const forceSoftware=import.meta.env.DEV && inspection.get('headGpu')==='software';
  let retryAt=0, retryDelay=.65, recoveryCount=0, safeUntil=-Infinity;
  let requestedFullHair=false;
  let backendChanged=true;
  // Development-only context loss reproducer; never runs in normal sessions.
  const simulateLoss=import.meta.env.DEV && inspection.get('headGpu')==='loss';
  let simulated=false;
  const paint = capture.getContext('2d', { willReadFrequently: !gpu });
  if (!paint) {
    gpu?.dispose();
    return null;
  }
  const facePaint = paint;
  let cpu: ReturnType<typeof createSoftwareHead> | undefined;
  let viewRevision = 0;
  let width = screenWidth,
    height = screenHeight,
    density = pixelRatio,
    fit = 1;
  let baseFit = 1,
    centerX = 0,
    centerY = 0;
  let yaw = 0,
    pitch = 0,
    cy = 1,
    sy = 0,
    cp = 1,
    sp = 0;
  let mesh: RenderMesh | undefined;
  let bust: ReturnType<typeof createBust> | undefined;
  let portrait: ReturnType<typeof joinPortrait> | undefined;
  let bustVisible = true, renderDirty = true, renderTopologyDirty = true;
  let lastBustFrame = -Infinity, lastBustYaw = NaN, lastBustPitch = NaN;
  let swallowAt = -Infinity;
  let expression: ReturnType<typeof bindExpression> | undefined;
  let reference: ReturnType<typeof fitReference> | undefined;
  let screen: Float32Array, outcodes: Uint8Array;
  let cameraDirty = true;
  let projectDirty = true,
    captureTime = -Infinity,
    pendingDt = 0;
  let lastPulse = -Infinity,
    hasFace = false,
    hadDetails = false,
    lastX = NaN,
    lastY = NaN,
    cachedHit: Hit | null = null;
  let grip: Grip | undefined, origin: Hit | undefined;
  let indentation = 0,
    velocity = 0,
    loadTime = 0,
    creep = 0;
  let shear: Point = [0, 0, 0];
  let previousPointer: Point | undefined;
  const hairBrush = makeHairBrush();
  let orbital = false, tap: Hit | undefined, moved = false;
  let reflected = false;

  function resize(w: number, h: number, dpr: number) {
    width = w;
    height = h;
    density = dpr;
    baseFit = Math.min((w * 0.88) / 8.14, (h * 0.91) / (headBottom - headTop));
    gpu?.resize(w, h, density);
    cpu?.resize(w, h);
    cameraDirty = true;
    projectDirty = true;
  }
  resize(width, height, density);
  const preset = viewpoints.get(inspection.get('headView') ?? '');
  if (preset) orbit(...preset);

  let seenRevision=-1;
  function getMesh(details: boolean) {
    if(shared){
      const fit=shared.update(details);
      if(!fit)return;
      const rebuild=mesh!==fit;
      mesh=fit;expression=shared.expression;
      if(rebuild){screen=new Float32Array(mesh.pickVertices*3);outcodes=new Uint8Array(mesh.pickVertices);}
      if(rebuild||seenRevision!==shared.revision){seenRevision=shared.revision;renderDirty=true;renderTopologyDirty||=rebuild;projectDirty=true;}
      return;
    }
    const rebuild = !mesh;
    if (rebuild) {
      expression = bindExpression(headSurface(), renderer.facialPose?.());
      // Initialize all stitched pockets, optical/dental meshes and hair
      // roots in the actual neutral pose before baking the reference fit.
      expression.apply(renderer.facialPose?.(), details);
      reference = fitReference(expression.mesh);
      mesh = reference.mesh;
      screen = new Float32Array(mesh.pickVertices * 3);
      outcodes = new Uint8Array(mesh.pickVertices);
    }
    if (expression!.apply(renderer.facialPose?.(), details) || rebuild) {
      reference!.update();
      renderDirty = true;
      renderTopologyDirty ||= rebuild;
      projectDirty = true;
    }
  }

  function orbit(dx: number, dy: number) {
    yaw = (yaw + dx + 2 * Math.PI) % (2 * Math.PI);
    pitch = clamp(pitch + dy, -Math.PI / 2, Math.PI / 2);
    cy = Math.cos(yaw);
    sy = Math.sin(yaw);
    cp = Math.cos(pitch);
    sp = Math.sin(pitch);
    cameraDirty = true;
    projectDirty = true;
  }
  function reset() {
    hairBrush.reset();
    yaw = pitch = sy = sp = 0;
    cy = cp = 1;
    cameraDirty = true;
    projectDirty = true;
    release(false);
    tap = undefined;
  }

  function setBust(visible: boolean) {
    if (visible === bustVisible) return;
    bustVisible = visible;
    cameraDirty = projectDirty = renderDirty = renderTopologyDirty = true;
  }

  function prepareProjection() {
    if (!mesh || !projectDirty) return;
    projectDirty = false;
    viewRevision++;
    lastX = lastY = NaN;
    const visible = bustVisible && portrait ? portrait.mesh : mesh;
    const { vertices } = visible;
    if (screen.length !== visible.pickVertices * 3) {
      screen = new Float32Array(visible.pickVertices * 3);
      outcodes = new Uint8Array(visible.pickVertices);
    }
    // Fit the bind pose so opening the mouth cannot move the camera.
    const rest = expression!.rest;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (let i = 0, j = 0; j < screen.length; i += headStrides, j += 3) {
      const x = vertices[i],
        y = vertices[i + 1] - headPivot.y,
        z = vertices[i + 2] - headPivot.z;
      const dz = cy * z - sy * x;
      const xx = cy * x + sy * z,
        yy = cp * y - sp * dz;
      const depth=cp*dz+sp*y, lens=portraitScale(depth);
      screen[j] = xx*lens;
      screen[j + 1] = yy*lens;
      screen[j + 2] = depth;
      const ear = i >= mesh.earVertexStart * headStrides && i < mesh.skinCount * headStrides;
      if (!cameraDirty || (i >= rest.length && !ear)) continue;
      const posed = ear ? [vertices[i],vertices[i+1],vertices[i+2]] : referencePoint(rest[i],rest[i+1],rest[i+2]);
      const bindZ = posed[2] - headPivot.z;
      const dz0=cy*bindZ-sy*posed[0],py=posed[1]-headPivot.y;
      const lens0=portraitScale(cp*dz0+sp*py);
      const bindX = (cy * posed[0] + sy * bindZ)*lens0;
      const bindY = (cp*py-sp*dz0)*lens0;
      minX = Math.min(minX, bindX);
      maxX = Math.max(maxX, bindX);
      minY = Math.min(minY, bindY);
      maxY = Math.max(maxY, bindY);
    }
    if (!cameraDirty) return;
    cameraDirty = false;
    if (bustVisible && portrait) {
      const bind = portrait.bustBind;
      for (let k = 0; k < bind.length; k += 3) {
        const x = bind[k], y = bind[k + 1] - headPivot.y, z = bind[k + 2] - headPivot.z;
        const dz0=cy*z-sy*x,lens0=portraitScale(cp*dz0+sp*y);
        const bx = (cy*x+sy*z)*lens0, by=(cp*y-sp*dz0)*lens0;
        minX = Math.min(minX, bx); maxX = Math.max(maxX, bx);
        minY = Math.min(minY, by); maxY = Math.max(maxY, by);
      }
    }
    // Leave breathing room above the coiffure with the bust visible.
    if (gpu?.available() && colorHeadMode(lightingMode)) {
      // Fit the full twin-bun silhouette and loose tendrils through a turn.
      for(const side of [-1,1]) for(const dx of [-1.48,1.48]) for(const dy of [-1.45,1.45]) for(const dz of [-1.28,1.28]) {
        const x=side*4.10+dx, y=-3.30+dy-headPivot.y,z=-.9+dz-headPivot.z;
        const dz0=cy*z-sy*x,lens0=portraitScale(cp*dz0+sp*y);
        const bx=(cy*x+sy*z)*lens0, by=(cp*y-sp*dz0)*lens0;
        minX=Math.min(minX,bx);maxX=Math.max(maxX,bx);minY=Math.min(minY,by);maxY=Math.max(maxY,by);
      }
      minY -= .16;
    }
    fit = Math.min(baseFit, (width * 0.91) / (maxX - minX), (height * 0.93) / (maxY - minY));
    centerX = width * 0.5 - (minX + maxX) * fit * 0.5;
    centerY = height * 0.5 - (minY + maxY) * fit * 0.5;
  }

  function hit(x: number, y: number): Hit | null {
    if (!mesh || x < 0 || y < 0 || x >= width || y >= height) return null;
    const visible = bustVisible && portrait ? portrait.mesh : mesh;
    const { vertices, indices } = visible;
    prepareProjection();
    if (x === lastX && y === lastY) return cachedHit;
    lastX = x;
    lastY = y;
    cachedHit = null;
    let closest = -Infinity;
    x = (x - centerX) / fit;
    y = (y - centerY) / fit;
    // Classify each shared vertex once. Triangles with a common outside
    // half-space cannot intersect the orthographic pointer ray.
    for (let j = 0, k = 0; j < screen.length; j += 3, k++) {
      outcodes[k] =
        (screen[j] < x ? 1 : screen[j] > x ? 2 : 0) | (screen[j + 1] < y ? 4 : screen[j + 1] > y ? 8 : 0);
    }
    for (let i = 0; i < visible.pickEnd; i += 3) {
      if (outcodes[indices[i]] & outcodes[indices[i + 1]] & outcodes[indices[i + 2]]) continue;
      const ia = indices[i] * 3,
        ib = indices[i + 1] * 3,
        ic = indices[i + 2] * 3;
      const ax = screen[ia],
        ay = screen[ia + 1],
        bx = screen[ib],
        by = screen[ib + 1];
      const cx = screen[ic],
        cy = screen[ic + 1];
      if (
        x < Math.min(ax, bx, cx) ||
        y < Math.min(ay, by, cy) ||
        x > Math.max(ax, bx, cx) ||
        y > Math.max(ay, by, cy)
      )
        continue;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (d < 1e-10) continue;
      let a = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
      let b = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      let c = 1 - a - b;
      if (a < 0 || b < 0 || c < 0) continue;
      a*=portraitScale(screen[ia+2]);b*=portraitScale(screen[ib+2]);c*=portraitScale(screen[ic+2]);
      const total=a+b+c;a/=total;b/=total;c/=total;
      const depth = a * screen[ia + 2] + b * screen[ib + 2] + c * screen[ic + 2];
      if (depth < closest || vertices[indices[i] * headStrides + 7] === -4) continue;
      closest = depth;
      const i0 = indices[i] * headStrides,
        i1 = indices[i + 1] * headStrides,
        i2 = indices[i + 2] * headStrides;
      const sample = (k: number) => a * vertices[i0 + k] + b * vertices[i1 + k] + c * vertices[i2 + k];
      const [u, faceY] =
        i0 >= mesh.skinCount * headStrides ? faceCoordinates(sample(0), sample(1)) : [sample(10), sample(11)];
      // A visible crown always belongs to the opening. Its projected height
      // can fall outside the 2D seam after shaping the cupid's bow or orbiting.
      let v = faceY;
      if (vertices[i0 + 7] === -2.25) {
        const mouth = renderer.facialPose?.()?.mouth;
        if (mouth) {
          const col = clamp(Math.round(((u + 2) * mouth.top.length) / 4), 0, mouth.top.length - 1);
          v = (mouth.top[col] + mouth.bottom[col]) * 0.5;
        }
      }
      const length = Math.max(1e-6, Math.hypot(sample(3), sample(4), sample(5)));
      cachedHit = { p: [sample(0), sample(1), sample(2)],
        normal: [sample(3) / length, sample(4) / length, sample(5) / length],
        u, v, facing: sample(6), softness: sample(8), body: i0 >= mesh.vertices.length || i1 >= mesh.vertices.length || i2 >= mesh.vertices.length,
        ear: [i0,i1,i2].filter(i => i / headStrides >= mesh!.earVertexStart && i / headStrides < mesh!.skinCount).length >= 2 };
    }
    return cachedHit;
  }

  function canvasFace(h: Hit | null) {
    if (!h || h.ear || h.body || faceCoverage(h.u, h.v, h.facing) < 0.19) return null;
    return { x: cardX + h.u * cardScale, y: cardY + h.v * cardScale };
  }
  function contact(x: number, y: number) {
    const location = hit(x, y);
    if (!location) return false;
    const face = canvasFace(location);
    const a = Math.abs(location.u);
    const orbitalSkin = !!face && location.softness > 0.01 && a > 0.72 && a < 3.49 &&
      location.v > -1.39 && location.v < 0.57 &&
      Math.hypot((a - 2.04) / 1.57, (location.v + 0.49) / 1.19) < 1;
    if (!orbitalSkin && face && renderer.beginSkinContact?.(face.x, face.y)) {
      grip = 'face';
      return true;
    }
    // The existing eyes, nose and lips retain their own click paths.
    if (!orbitalSkin && face && faceCoverage(location.u, location.v, location.facing) > 0.77 && location.p[1] > -1.0) return false;
    orbital = orbitalSkin;
    moved = false;
    grip = orbital ? 'orbital' : 'shell';
    origin = location;
    loadTime = 0;
    creep = 0;
    velocity = 0;
    indentation = 0;
    shear = [0, 0, 0];
    previousPointer = location.p;
    return true;
  }
  function release(allowTap = true) {
    if (allowTap && grip === 'orbital' && !moved && loadTime < 0.23) tap = origin;
    if (grip === 'face') renderer.endSkinContact?.();
    grip = undefined;
    previousPointer = undefined;
  }
  function dynamics(dt: number, pointer: PointerState, location: Hit | null) {
    if (!pointer.down || pointer.cancelInteraction) release(false);
    if (!origin) return;
    const p = origin.p;
    const active = (grip === 'shell' || grip === 'orbital') && location;
    const compliance = origin.softness;
    const dx = active ? location.p[0] - p[0] : 0,
      dy = active ? location.p[1] - p[1] : 0;
    const dz = active ? location.p[2] - p[2] : 0;
    if (Math.hypot(dx, dy) > 0.065) moved = true;
    const valid = active ? ramp(0.92, 0.28, Math.hypot(dx, dy, dz)) : 0;
    if (active) loadTime += dt;
    const force = valid * (pointer.skinPressure ?? 0.2 + 0.8 * ramp(0.04, 0.6, loadTime));
    creep += (force - creep) * (1 - Math.exp(-dt * (active ? 6 : 4)));
    // The concha and tragus are firm, while the lobule yields more.
    const target = (origin.ear ? 0.012 + compliance * 0.120 : 0.016 + compliance * 0.077) *
      (0.79 * force + 0.21 * creep);
    const stiffness = origin.ear ? 208 - 94 * compliance : 145 - 42 * compliance;
    const damping = 1.91 * Math.sqrt(stiffness);
    const n = Math.max(1, Math.ceil(dt / 0.009)),
      step = dt / n;
    for (let i = 0; i < n; i++) {
      velocity += ((target - indentation) * stiffness * (1 + 7 * indentation) - velocity * damping) * step;
      indentation = clamp(indentation + velocity * step, 0, 0.096);
    }
    const speed =
      active && previousPointer
        ? Math.hypot(
            location.p[0] - previousPointer[0],
            location.p[1] - previousPointer[1],
            location.p[2] - previousPointer[2],
          ) / Math.max(dt, 0.002)
        : 0;
    const friction = (valid * (0.13 + 0.39 * compliance)) / (1 + 0.035 * speed);
    previousPointer = active ? location.p : undefined;
    const filter = 1 - Math.exp(-dt * (active ? 18 : 13 - 5 * compliance));
    const max = origin.ear ? 0.022 + 0.089 * compliance : 0.025 + 0.075 * compliance;
    // Limit total strain, independent of the direction of a drag.
    const gain = Math.min(friction, max / Math.max(1e-6, Math.hypot(dx, dy, dz)));
    shear[0] += (dx * gain - shear[0]) * filter;
    shear[1] += (dy * gain - shear[1]) * filter;
    shear[2] += (dz * gain - shear[2]) * filter;
  }

  function draw(
    ctx: CanvasRenderingContext2D,
    time: number,
    dt: number,
    pointer: PointerState,
    reduced: boolean,
    liveCamera: boolean,
    fullHairDensity = false,
  ) {
    reduced ||= lightingMode === 1;
    // After repeated interruptions stay in interactive quality; let
    // the user retry full density by explicitly toggling it off/on.
    if(requestedFullHair && !fullHairDensity){recoveryCount=0;safeUntil=-Infinity;}
    requestedFullHair=fullHairDensity;
    if(simulateLoss && !simulated && time>2 && gpu?.available()){
      simulated=true;gpu.simulateContextLoss();
    }
    // A lost context is not a usable renderer, even if Chrome later
    // restores it: all old textures, programs and buffers are invalid.
    // Replace it and upload the current topology/iris before drawing.
    if(gpu && !gpu.available()){
      gpu.dispose();gpu=null;
      recoveryCount++;
      retryAt=time+.4;retryDelay=.65;
      safeUntil=time+12;
      backendChanged=true;
      console.warn('Portrait graphics interrupted; recovering at interactive hair density.');
    }
    if(!gpu && !forceSoftware && time>=retryAt){
      gpu=createGpuHead(capture,shared);
      if(gpu?.available()){
        gpu.resize(width,height,density);
        renderDirty=renderTopologyDirty=true;backendChanged=true;
        retryDelay=.65;
        console.info('Portrait graphics recovered.');
      }else{
        gpu?.dispose();gpu=null;
        retryAt=time+retryDelay;retryDelay=Math.min(20,retryDelay*2);
      }
    }
    const accelerated = !!gpu?.available();
    if (!accelerated && !cpu) {
      cpu = createSoftwareHead(facePaint,shared?count=>shared.groom(count):undefined);
      cpu.resize(width, height);
    }
    if(accelerated && cpu)cpu=undefined;
    const details = ctx.getTransform().a * height > 1200 || lightingMode === 12;
    prepareProjection();
    const location = pointer.active ? hit(pointer.x, pointer.y) : null;
    if (!reduced) dynamics(dt, pointer, location);
    else hairBrush.reset();
    const h = location?.p;
    const hitDepth = h ? cp * (cy * (h[2] - headPivot.z) - sy * h[0]) + sp * (h[1] - headPivot.y) : -Infinity;
    const brush = !reduced && pointer.active && !pointer.down && !pointer.cancelInteraction && mesh?.hairBrushFibers && cy > 0.05
      ? pickHairBrush(mesh.vertices, mesh.hairBrushFibers, {
          x: (pointer.x - centerX) / fit, y: (pointer.y - centerY) / fit, depth: hitDepth,
          radius: Math.min(0.074, 5 / (fit * Math.max(0.85, ctx.getTransform().a / density))), cy, sy, cp, sp,perspective:true,
        }) : null;
    const hairMotion = hairBrush.step(brush, dt, Math.max(-3, Math.min(3, pointer.vy / fit)));
    pendingDt = Math.min(0.075, pendingDt + dt);
    const hasFront = cy > -0.62 || Math.abs(sp) > 0.54;
    if (
      !hasFace || backendChanged ||
      details !== hadDetails ||
      (hasFront && time - captureTime >= (accelerated ? 1 / 34 : 1 / 26) && (!reduced || liveCamera))
    ) {
      const activeProbe =
        renderer.interactionDepth?.() != null || renderer.interactionHint?.().startsWith('Move up to insert');
      const projected = brush ? null : canvasFace(location);
      const face =
        grip === 'shell'
          ? null
          : (projected ??
            (activeProbe && pointer.active
              ? {
                  x: cardX + ((pointer.x - centerX) * cardScale) / fit,
                  y: cardY + ((pointer.y - centerY) * cardScale) / fit,
                }
              : null));
      const partner = pointer.skinPartner && canvasFace(hit(pointer.skinPartner.x, pointer.skinPartner.y));
      const pulses = pointer.pulses
        .filter((p) => p.time > lastPulse)
        .flatMap((event) => {
          const at = canvasFace(hit(event.x, event.y));
          return at ? [{ ...event, ...at }] : [];
        });
      if (tap) {
        const at = canvasFace(tap);
        if (at) pulses.push({ ...at, time, strength: 1 });
        tap = undefined;
      }
      lastPulse = pointer.pulses.at(-1)?.time ?? lastPulse;
      facePaint.setTransform(capture.width / captureWidth, 0, 0, capture.height / captureHeight, 0, 0);
      renderer.render(
        facePaint,
        time,
        pendingDt,
        {
          ...pointer,
          x: face?.x ?? -1000,
          y: face?.y ?? -1000,
          vx: (pointer.vx * cardScale) / fit,
          vy: (pointer.vy * cardScale) / fit,
          active: !!face,
          gazeTarget: gazeTarget(pointer, {
            centerX, centerY, fit, yawCos: cy, yawSin: sy, pitchCos: cp, pitchSin: sp,perspective:true,
          }),
          eyeLight: clamp(0.5 + 0.34 * cy * cp + 0.24 * sy * (lightingMode === 2 ? -1 : 1) + 0.22 * sp, 0, 1),
          down: !!face && pointer.down,
          skinPartner: partner || undefined,
          pulses,
        },
        captureWidth,
        captureHeight,
        reduced,
        true,
      );
      const pose = renderer.facialPose?.();
      if (pose) pose.hairMotion = hairMotion;
      if (orbital && origin && pose && !reduced && (indentation > 0.00005 || Math.hypot(...shear) > 0.0001)) {
        const x=origin.u*.803, y=origin.v*.862;
        const eye = pose.eyes[x < 0 ? 1 : 0];
        const compliant = ramp(-0.81, -0.38, y);
        eye.contact = {
          x, y, depth: indentation * (0.6 + 0.44 * compliant),
          sx: shear[0] * (0.57 + 0.34 * compliant), sy: shear[1] * (0.67 + 0.39 * compliant),
        };
      }
      // The 3D iris moves through its UVs. Only live camera reflections
      // change the texture after the initial upload.
      const refresh = !hasFace || backendChanged || reflected || !!pose?.eyes[0].reflection || details !== hadDetails;
      reflected = !!pose?.eyes[0].reflection;
      if (pose && refresh) paintIrises(facePaint, pose.eyes);
      getMesh(details);
      if (refresh) {
        if (accelerated) gpu!.faceUpdated();
        else cpu!.faceUpdated();
      }
      captureTime = time;
      pendingDt = 0;
      hasFace = true;
      hadDetails = details;
      backendChanged=false;
    }
    prepareProjection();
    if (bustVisible && mesh && !bust) {
      bust = shared?.getBust()??createBust();
      portrait = shared?.getPortrait()??joinPortrait(mesh, bust);
      cameraDirty = projectDirty = true;
      prepareProjection();
    }
    const showBust = bustVisible && !!portrait;
    const paintedMesh = showBust ? portrait!.mesh : mesh!;
    const bodyStep = showBust && (lastBustYaw !== yaw || lastBustPitch !== pitch ||
      (!reduced && time - lastBustFrame > 1 / (accelerated ? 26 : 12)));
    if (bodyStep) {
      const manual = time - swallowAt;
      const idlePhase = (time + 2.1) % 24;
      const phase = manual < 1.45 ? manual : idlePhase;
      const swallow = ramp(0.0, 0.30, phase) * ramp(1.02, 0.36, phase);
      const breath = reduced ? 0 : 0.5 - 0.5 * Math.cos(time * (2 * Math.PI / 4.7));
      const signedYaw = yaw > Math.PI ? yaw - Math.PI * 2 : yaw;
      bust!.pose(signedYaw, pitch, reduced ? 0 : time, reduced ? 0 : swallow, breath,renderer.facialPose?.()?.mouth.jaw??0);
      lastBustFrame = time;
      lastBustYaw = yaw;
      lastBustPitch = pitch;
      viewRevision++;
    }
    if (renderDirty || bodyStep || renderTopologyDirty) {
      if (showBust) { portrait!.update(reduced ? 0 : time); projectDirty = true; }
      if (accelerated) gpu!.setMesh(paintedMesh, renderTopologyDirty);
      renderDirty = renderTopologyDirty = false;
    }
    const frame: HeadFrame = {
      details,
      mesh: paintedMesh,
      viewRevision,
      fit,
      centerX,
      centerY,
      yawCos: cy,
      yawSin: sy,
      pitchCos: cp,
      pitchSin: sp,
      contact: [...(origin?.p ?? [0, 0, 0]), reduced || orbital ? 0 : indentation],
      earContact: !!origin?.ear,
      pressNormal: origin?.normal ?? [0, 0, 1],
      shear: reduced || orbital ? [0, 0, 0] : shear,
      muscle: reduced ? [0, 0, 0] : (renderer.headMotion?.() ?? [0, 0, 0]),
      lightingMode,
    };
    if (accelerated) gpu!.draw(ctx, frame, width, height, time, reduced, fullHairDensity && time>=safeUntil && recoveryCount<2);
    else cpu!.draw(ctx, frame, time);
    return true;
  }

  return {
    draw,
    resize,
    orbit,
    reset,
    setBust,
    swallow(time: number) {
      if (bustVisible) swallowAt = time;
    },
    contact,
    release,
    hint(x: number, y: number) {
      return grip === 'shell' || grip === 'orbital'
        ? 'Drag to stretch · Release to relax'
        : hit(x, y)
          ? 'Press or drag the skin · Scroll to zoom'
          : '';
    },
    dispose() {
      gpu?.dispose();
    },
  };
}
