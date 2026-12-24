import {portraitScale} from './portraitLens';
import { headPivot, headStrides } from './geometry';

import type { RenderMesh } from './features';
import { readBrowContact } from './browContact';
import { bakeComplexion, baseSkin, pigmentSize } from './complexion';
import { bakeSkinMicrodetail,skinMicroSize } from './skinMicrodetail';
import { ramp } from '../skin/anatomy';
import {colorHeadMode,headKey,headTint} from './headLighting';
import { createReferenceGroom } from './scalp/referenceGroom';
import { CROP_STRIDE } from './scalp/crop';
import { makeHairDepthOrder } from './scalp/depthOrder';

export type HeadFrame = {
  mesh: RenderMesh;
  details: boolean;
  viewRevision: number;
  fit: number;
  centerX: number;
  centerY: number;
  yawCos: number;
  yawSin: number;
  pitchCos: number;
  pitchSin: number;
  contact: [number, number, number, number];
  earContact?: boolean;
  pressNormal: [number, number, number];
  shear: [number, number, number];
  muscle: [number, number, number];
  lightingMode: number;
  bodyProjection?: Float32Array;
  bodyView?:Float32Array;
};

export const captureWidth = 1200;
export const captureHeight = 840;
export const cardScale = (captureHeight * 0.97) / (5.63 + 1.74);
export const cardX = captureWidth / 2;
export const cardY = (captureHeight - cardScale * (5.63 - 1.74)) / 2;

export function createSoftwareHead(paint: CanvasRenderingContext2D, sharedGroom?:(count:number)=>ReturnType<typeof createReferenceGroom>) {
  const layer = document.createElement('canvas');
  const context = layer.getContext('2d')!;
  const source = paint.canvas;
  const complexion = bakeComplexion();
  const microSkin=bakeSkinMicrodetail();
  const repeatMicro=(x:number)=>((Math.floor(x*skinMicroSize)%skinMicroSize)+skinMicroSize)%skinMicroSize;

  let viewWidth = 1,
    viewHeight = 1,
    left = 0,
    scaleX = 1,
    scaleY = 1;
  let pixels: ImageData;
  let zBuffer: Float32Array, atlasU: Float32Array, atlasV: Float32Array, skin: Uint8Array;
  let screen = new Float32Array(0),
    light = new Float32Array(0),
    glint = new Float32Array(0);
  let shine: Uint8Array, irisMap: Uint8Array, tint: Uint8ClampedArray;
  let irisPixels:Uint8ClampedArray|undefined;
  let groomMesh:RenderMesh|undefined;
  let groom:Float32Array|undefined, order:ReturnType<typeof makeHairDepthOrder>|undefined;
  let hairScreen=new Float32Array(0), hairLayer=new Uint8ClampedArray(0);
  let lastHairView=-Infinity, hairYaw=NaN,hairPitch=NaN,hairFit=NaN;
  let lastView = -1,
    lastPose: number[] = [],
    lastSurface = -Infinity;
  let faceVersion = 0,
    drawnFace = -1;

  function resize(width: number, height: number) {
    // Rasterize the area the head can occupy. The outer canvas still handles pan and zoom.
    viewWidth = Math.min(width, height * 1.22);
    viewHeight = height;
    left = (width - viewWidth) * 0.5;
    const density = Math.min(1, 700 / height);
    layer.width = Math.max(1, Math.round(viewWidth * density));
    layer.height = Math.max(1, Math.round(height * density));
    scaleX = layer.width / viewWidth;
    scaleY = layer.height / height;
    pixels = context.createImageData(layer.width, layer.height);
    const n = layer.width * layer.height;
    zBuffer = new Float32Array(n);
    atlasU = new Float32Array(n);
    atlasV = new Float32Array(n);

    skin = new Uint8Array(n);
    shine = new Uint8Array(n);
    tint = new Uint8ClampedArray(n * 3);
    irisMap = new Uint8Array(n);
    lastView = -1;
    lastHairView=-Infinity;hairLayer=new Uint8ClampedArray(n*4);
  }

  function project(frame: HeadFrame) {
    const { vertices } = frame.mesh;
    const { yawCos, yawSin, pitchCos, pitchSin, fit, centerX, centerY, contact, shear, muscle } = frame;
    const count = vertices.length / headStrides;
    if (screen.length !== count * 3) {
      screen = new Float32Array(count * 3);
      light = new Float32Array(count);
      glint = new Float32Array(count);
    }
    const pressing = contact[3] > 0.00035 || Math.hypot(...shear) > 0.001;
    const keyVector=headKey(frame.lightingMode),keyNorm=Math.hypot(...keyVector);
    for (let i = 0, n = 0; i < vertices.length; i += headStrides, n++) {
      let x = vertices[i],
        y = vertices[i + 1],
        z = vertices[i + 2];
      let nx = vertices[i + 3],
        ny = vertices[i + 4],
        nz = vertices[i + 5];
      let contactShade = 0;
      if (pressing) {
        const dx = x - contact[0],
          dy = y - contact[1],
          dz = z - contact[2];
        const range = frame.earContact ? 0.29 : 0.39;
        const r = (dx * dx + dy * dy + dz * dz) / range;
        if (r < 16) {
          const near = Math.exp(-r),
            far = Math.exp(-0.39 * r);
          const q = Math.max(0, Math.min(1, (Math.abs(x) - 3.31) / 0.57));
          const root = frame.earContact ? (0.24 + 0.76*q*q*(3-2*q)) * (0.45 + 0.55*Math.min(1,vertices[i+8])) : 1;
          const depth = contact[3] * (0.36 + 0.78 * vertices[i + 8]) * root;
          const inward = (depth * (near - 0.39 * far)) / 0.61;
          const normalDistance = dx * nx + dy * ny + dz * nz;
          const tx = dx - normalDistance * nx,
            ty = dy - normalDistance * ny,
            tz = dz - normalDistance * nz;
          const ax = frame.earContact ? frame.pressNormal[0] : nx;
          const ay = frame.earContact ? frame.pressNormal[1] : ny;
          const az = frame.earContact ? frame.pressNormal[2] : nz;
          const along = shear[0] * ax + shear[1] * ay + shear[2] * az;
          const bulge = (frame.earContact ? 0.08 : 0.29) * depth;
          x += -ax * inward + near * (root * (shear[0] - along * ax) + bulge * tx);
          y += -ay * inward + near * (root * (shear[1] - along * ay) + bulge * ty);
          z += -az * inward + near * (root * (shear[2] - along * az) + bulge * tz);
          const slope = ((ax * nx + ay * ny + az * nz) * depth * (-near + 0.1521 * far) * 2) / (range * 0.61);
          nx += slope * tx;
          ny += slope * ty;
          nz += slope * tz;
          contactShade = 0.18 * depth * near;
        }
      }
      const squeeze = vertices[i + 7] < 0 ? 0 : muscle[1] * 0.013 * vertices[i + 9];
      const brow = muscle[2] * 0.021 * Math.exp(-((y + 1.99) ** 2)) * Math.max(0, vertices[i + 6]) ** 3;
      const mastoid = muscle[0] * 0.007 * Math.max(0, -vertices[i + 6]);
      x += nx * (squeeze + mastoid);
      y += ny * (squeeze + mastoid) - brow;
      z += nz * (squeeze + mastoid);
      y -= headPivot.y;
      z -= headPivot.z;
      const depth = yawCos * z - yawSin * x;
      const d= pitchCos*depth+pitchSin*y,lens=portraitScale(d);
      screen[n * 3] = (centerX - left + fit * (yawCos*x+yawSin*z)*lens) * scaleX;
      screen[n * 3+1] = (centerY+fit*(pitchCos*y-pitchSin*depth)*lens)*scaleY;
      screen[n * 3+2]=d;
      const length = Math.hypot(nx, ny, nz);
      const enX = (yawCos * nx + yawSin * nz) / length;
      const enY = (pitchCos * ny - pitchSin * (yawCos * nz - yawSin * nx)) / length;
      const enZ = (pitchCos * (yawCos * nz - yawSin * nx) + pitchSin * ny) / length;
      const studio = frame.lightingMode === 2 || frame.lightingMode===14 ? 1 : -1;
      const body = ramp(1.02, 1.46, vertices[i + 7]) * ramp(4.20, 7.16, frame.mesh.bind![n * 3 + 1]);
      const wrap = 0.19 + 0.14 * vertices[i + 8] + 0.12 * vertices[i + 15];
      const direct=(keyVector[0]*enX+keyVector[1]*enY+keyVector[2]*enZ)/keyNorm;
      const key = Math.max(0, (direct + wrap) / (1 + wrap));
      const fill = Math.max(0, -0.772 * studio * enX - 0.254 * enY + 0.58 * enZ);
      const rim = Math.max(0, -0.598 * studio * enX - 0.359 * enY - 0.717 * enZ);
      const gloss = Math.max(0, 0.288 * studio * enX - 0.303 * enY + 0.908 * enZ);
      if (vertices[i + 7] < -0.85) {
        if (Math.abs(vertices[i + 7] + 1.15) < 0.04 && vertices[i + 11] > 0.5) {
          const ax = vertices[i + 12], ay = vertices[i + 13], az = vertices[i + 14];
          const dz = yawCos * az - yawSin * ax;
          const vx = yawCos * ax + yawSin * az;
          const vy = pitchCos * ay - pitchSin * dz;
          const vz = pitchCos * dz + pitchSin * ay;
          const along = 0.224 * studio * vx - 0.293 * vy + 0.929 * vz;
          const keyAxis = 0.524 * studio * vx - 0.551 * vy + 0.65 * vz;
          const fibre = Math.sqrt(Math.max(0, 1 - keyAxis * keyAxis));
          const band = Math.exp(-along * along / (0.21 + 0.21 * vertices[i + 8]));
          light[n] = 255 * vertices[i + 9] * (0.69 + 0.20 * key + 0.11 * fill + 0.12 * fibre + 0.046 * band * key);
          glint[n] = 0;
          continue;
        }
        const iris = vertices[i + 7] === -5;
        glint[n] = vertices[i + 7] === -2 ? 82 * vertices[i + 8] * vertices[i + 15] * gloss ** 88 : 0;
        const sclera = Math.abs(vertices[i + 7] + 1.31) < 0.01;
        light[n] = vertices[i + 9] * (iris ? 134 * (0.82 + 0.26 * key) : 255 * (0.69 + 0.37 * key)) +
          (sclera ? 255 * 0.049 * vertices[i + 8] * gloss ** 49 : 0);
        continue;
      }
      light[n] =
        255 *
        (0.174 +
          0.46 * key +
          0.152 * fill +
          0.205 * rim +
          0.135 * Math.max(0, -0.16 * enX + 0.87 * enY + 0.46 * enZ) ** 2 +
          0.05 * vertices[i + 8] * Math.max(0, 0.7 - Math.abs(direct)) +
          body * (0.017 + 0.012 * (1 - Math.exp(-0.23 * x * x))) *
            Math.max(0, 1 - Math.abs(direct)) * Math.max(0, 0.9 - enZ * 0.35) +
          (0.047 - 0.010 * (vertices[i + 7] > 1.01 ? 0 : vertices[i + 7]) - 0.020 * body) *
            gloss ** (27 - 5 * body) * (0.44 + 0.56 * key) -
          contactShade + 0.060 * vertices[i + 14] * gloss ** 61) *
        (1 - vertices[i + 12]) *
        (1 - 0.135 * vertices[i + 13] - 0.068 * vertices[i + 15]);
    }
  }

  function raster(frame: HeadFrame) {
    project(frame);
    const { vertices, indices, bind } = frame.mesh;
    const color = colorHeadMode(frame.lightingMode);
    const w = layer.width,
      h = layer.height;
    const data = pixels.data;
    data.fill(0);
    zBuffer.fill(-Infinity);
    for (let i = 0; i < indices.length; i += 3) {
      if (!frame.details && i === frame.mesh.detailStart) i = frame.mesh.toolStart;
      if (!frame.mesh.probeActive && i === frame.mesh.toolStart) i = frame.mesh.glassStart;
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2];
      if (
        frame.lightingMode === 1 &&
        vertices[a * headStrides + 7] < -0.85 &&
        vertices[a * headStrides + 7] > -1.3 &&
        vertices[a * headStrides + 9] < 0.43
      )
        continue;
      const ai = a * 3,
        bi = b * 3,
        ci = c * 3;
      const ax = screen[ai],
        ay = screen[ai + 1],
        bx = screen[bi],
        by = screen[bi + 1];
      const cx = screen[ci],
        cy = screen[ci + 1];
      const area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (area <= 0.0001) continue;
      const xMin = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5));
      const xMax = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
      const yMin = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5));
      const yMax = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
      const va = a * headStrides,
        vb = b * headStrides,
        vc = c * headStrides;
      const da = (by - cy) / area,
        db = (cy - ay) / area;
      for (let y = yMin; y <= yMax; y++) {
        const xx = xMin + 0.5 - cx,
          yy = y + 0.5 - cy;
        let u = xx * da + (yy * (cx - bx)) / area;
        let v = xx * db + (yy * (ax - cx)) / area;
        for (let x = xMin; x <= xMax; x++, u += da, v += db) {
          const t = 1 - u - v;
          if (u < -1e-5 || v < -1e-5 || t < -1e-5) continue;
          const n = y * w + x;
          const z = screen[ai + 2] * u + screen[bi + 2] * v + screen[ci + 2] * t;
          if (z <= zBuffer[n]) continue;
          if (i >= frame.mesh.glassStart) {
            shine[n] = glint[a] * u + glint[b] * v + glint[c] * t;
            continue;
          }
          zBuffer[n] = z;
          const mx = bind![ai] * u + bind![bi] * v + bind![ci] * t;
          const my = bind![ai + 1] * u + bind![bi + 1] * v + bind![ci + 1] * t;
          const mz = bind![ai + 2] * u + bind![bi + 2] * v + bind![ci + 2] * t;
          const tu = vertices[va + 10] * u + vertices[vb + 10] * v + vertices[vc + 10] * t;
          const tv = vertices[va + 11] * u + vertices[vb + 11] * v + vertices[vc + 11] * t;
          const region = vertices[va + 7] * u + vertices[vb + 7] * v + vertices[vc + 7] * t;
          const body = ramp(1.02, 1.46, region) * ramp(4.20, 7.16, my);
          const iris = region < -4.5;
          irisMap[n] = iris ? 1 : 0;
          // Keep diffuse tint separate from luminance. A reflection update
          // can then reuse the color buffer without re-rasterizing the head.
          let red = 190, green = 190, blue = 190;
          if (color && region >= -0.85) {
            const face = ramp(0.72, 2.26, mz) * ramp(-2.5, -1.7, my);
            const tx = Math.max(0, Math.min(pigmentSize - 1, Math.floor((mx + 4) * pigmentSize / 8)));
            const ty = Math.max(0, Math.min(pigmentSize - 1, Math.floor((my + 2.5) * pigmentSize / 8)));
            const p = 4 * (ty * pigmentSize + tx);
            const lip = ramp(0.02, 0.93, vertices[va + 13] * u + vertices[vb + 13] * v + vertices[vc + 13] * t);
            red = baseSkin[0] + face * (complexion[p] - baseSkin[0]);
            green = baseSkin[1] + face * (complexion[p + 1] - baseSkin[1]);
            blue = baseSkin[2] + face * (complexion[p + 2] - baseSkin[2]);
            // Shared material tint even when the GPU renderer is
            // unavailable. A modest pigment field stays in bind space.
            const micro=(microSkin[(repeatMicro(my*.53+.62)*skinMicroSize+repeatMicro(mx*.53+.13))*4+2]/255-.5)*(1-lip);
            red*=1+.13*micro;green*=1+.21*micro;blue*=1+.24*micro;
            if (body > 0) {
              const a = Math.sin(mx * 0.91 + my * 0.62 + mz * 0.80);
              const b = Math.sin(mx * 1.70 - my * 1.16 + mz * 1.41);
              const patch = 0.31 * a * b + 0.14 * Math.sin(mx * 2.75 + my * 1.61 - mz * 2.7);
              const pigment = (0.080 * patch + 0.017 * a) * body;
              const warmth = 0.041 * (patch + 0.2 * a) * body;
              red *= 1 + pigment + warmth;
              green *= 1 + pigment - 0.34 * warmth;
              blue *= 1 + pigment - 0.65 * warmth;
            }
            red += (236 - red) * lip * 0.84;
            green += (141 - green) * lip * 0.84;
            blue += (130 - blue) * lip * 0.84;
          } else if (color && iris) {
            red=green=blue=190;
          } else if(color && (Math.abs(region+1.31)<.025 || Math.abs(region+1.0)<.025)){
            red=192;green=184;blue=174;
          } else if (color && region > -3.5 && region < -2.35) {
            red = 255; green = 122; blue = 125;
          } else if (color && region > -2.35 && region < -2.15) {
            red = 203; green = 199; blue = 188;
          } else if (color && Math.abs(region + 1.15) < 0.04) {
            if (i >= frame.mesh.browStart && i < frame.mesh.detailStart) {
              red = 193; green = 160; blue = 145;
            } else {
              red = 173; green = 129; blue = 116;
            }
          }
          tint[n * 3] = red;
          tint[n * 3 + 1] = green;
          tint[n * 3 + 2] = blue;
          atlasU[n] = Math.max(0, Math.min(source.width - 1.01, tu * source.width - 0.5));
          atlasV[n] = Math.max(0, Math.min(source.height - 1.01, tv * source.height - 0.5));
          // Sample grain in material coordinates so it moves with the mesh.
          const seed =
            Math.imul(Math.floor(mx * 147), 1597334677) ^
            Math.imul(Math.floor(my * 151), 3812015801) ^
            Math.imul(Math.floor(mz * 157), 958282119);
          const hashed = ((seed ^ (seed >>> 13)) & 255) / 255;
          const grain = ((seed ^ (seed >>> 13)) & 255) / 42.5 - 3 -
            body * (3.12 * ramp(0.72, 0.99, hashed) - 0.58);
          const contact = frame.mesh.browContact;
          const underBrow = contact && region >= 0 && my < -0.40 && my > -1.8 && mz > 1.05
            ? 255 * readBrowContact(contact, mx, my, frame.lightingMode !== 2) : 0;
          shine[n] = 0;
          skin[n] = Math.min(
            255,
            Math.max(
              0,
              Math.round(light[a] * u + light[b] * v + light[c] * t + (frame.lightingMode === 1 ? 0 : grain - underBrow)),
            ),
          );
          data[n * 4 + 3] = 255;
        }
      }
    }
  }

  function compose(frame:HeadFrame) {
    const sw = source.width;
    const rgba = irisPixels ?? paint.getImageData(0, 0, sw, source.height).data;
    const dst = pixels.data,tintLight=headTint(frame.lightingMode);
    for (let n = 0, off = 0; n < zBuffer.length; n++, off += 4) {
      if (!dst[off + 3]) continue;
      let value = skin[n];
      if (irisMap[n]) {
        const u = atlasU[n],
          v = atlasV[n];
        const x = Math.floor(u),
          y = Math.floor(v);
        const fx = u - x,
          fy = v - y;
        const a = (y * sw + x) * 4,
          b = a + sw * 4;
        const channels=[0,1,2].map(c=>{
          const one=rgba[a+c]+(rgba[a+4+c]-rgba[a+c])*fx;
          const two=rgba[b+c]+(rgba[b+4+c]-rgba[b+c])*fx;
          return one+(two-one)*fy;
        });
        for(let c=0;c<3;c++)dst[off+c]=value*channels[c]/(255*.70)+shine[n];
        continue;
      }
      dst[off] = (value * tint[n * 3] / 190 + shine[n])*tintLight[0];
      dst[off + 1] = (value * tint[n * 3 + 1] / 190 + shine[n])*tintLight[1];
      dst[off + 2] = (value * tint[n * 3 + 2] / 190 + shine[n])*tintLight[2];
    }
    drawnFace = faceVersion;
  }

  function hair(frame:HeadFrame){
    if(!colorHeadMode(frame.lightingMode))return;
    if(groomMesh!==frame.mesh){
      groomMesh=frame.mesh;
      // A smaller representative groom is sufficient for software. It
      // uses the same real roots, 3D guides, bends and pigmentation.
      groom=(sharedGroom?.(6500)??createReferenceGroom(frame.mesh,6500)).data;
      order=makeHairDepthOrder(groom);
      hairScreen=new Float32Array(groom.length/CROP_STRIDE/2*3);
      lastHairView=-Infinity;
    }
    const {yawCos:cy,yawSin:sy,pitchCos:cp,pitchSin:sp,fit,centerX,centerY}=frame;
    const yaw=Math.atan2(sy,cy),pitch=Math.atan2(sp,cp);
    const changed=lastHairView===-Infinity || Math.abs(yaw-hairYaw)>.005 || Math.abs(pitch-hairPitch)>.005 || Math.abs(fit-hairFit)>.01;
    // The body/face can animate independently while the fallback hair
    // remains at rest. Reproject only on camera changes.
    if(changed){
      lastHairView=frame.viewRevision;hairYaw=yaw;hairPitch=pitch;hairFit=fit;
      const g=groom!,w=layer.width,h=layer.height,tintLight=headTint(frame.lightingMode);
      hairLayer.fill(0);
      for(let i=0,j=0;i<g.length;i+=2*CROP_STRIDE,j+=3){
        const x=g[i],y=g[i+1]-headPivot.y,z=g[i+2]-headPivot.z;
        const depth=cy*z-sy*x,d=cp*depth+sp*y,lens=portraitScale(d);
        hairScreen[j]=(centerX-left+fit*(cy*x+sy*z)*lens)*scaleX;
        hairScreen[j+1]=(centerY+fit*(cp*y-sp*depth)*lens)*scaleY;
        hairScreen[j+2]=d;
      }
      const sorted=order!.order(-sy*cp,sp,cy*cp);
      // Far to near; individual projected fiber segments have a soft
      // pixel footprint and do not draw through the face or neck.
      for(let k=0;k<sorted.length;k+=6){
        const a=sorted[k]/2,b=a+1,ai=a*3,bi=b*3,at=a*2*CROP_STRIDE;
        const ax=hairScreen[ai],ay=hairScreen[ai+1],az=hairScreen[ai+2];
        const bx=hairScreen[bi],by=hairScreen[bi+1],bz=hairScreen[bi+2];
        const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy;
        if(len<.0001)continue;
        const radius=Math.max(.34,Math.min(1.10,g[at+7]*fit*scaleY*3.6));
        const x0=Math.max(0,Math.floor(Math.min(ax,bx)-radius-1)),x1=Math.min(w-1,Math.ceil(Math.max(ax,bx)+radius+1));
        const y0=Math.max(0,Math.floor(Math.min(ay,by)-radius-1)),y1=Math.min(h-1,Math.ceil(Math.max(ay,by)+radius+1));
        const t=g[at+8],pigment=g[at+10],tone=g[at+11];
        const nx=g[at+12],ny=g[at+13],nz=g[at+14];
        const facing=Math.max(0,(cy*nx+sy*nz)*(-.3)-ny*.7+(cy*nz-sy*nx)*.5);
        const shade=(.55+.45*facing)*(.54+.46*Math.min(1,t*5));
        const r=(23+66*pigment+25*tone)*shade*tintLight[0],gg=(13+41*pigment+16*tone)*shade*tintLight[1],bb=(8+25*pigment+10*tone)*shade*tintLight[2];
        for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
          const f=Math.max(0,Math.min(1,((x+.5-ax)*dx+(y+.5-ay)*dy)/len));
          const d=Math.hypot(x+.5-ax-f*dx,y+.5-ay-f*dy);
          const alpha=Math.max(0,Math.min(.91,(radius+.5-d)*.76))*(.65+.35*Math.min(1,g[at+7]*500));
          if(alpha<.03)continue;
          const n=y*w+x;
          if(az+f*(bz-az)<zBuffer[n]-.018)continue;
          const off=n*4,remain=1-alpha;
          hairLayer[off]=r*alpha+hairLayer[off]*remain;
          hairLayer[off+1]=gg*alpha+hairLayer[off+1]*remain;
          hairLayer[off+2]=bb*alpha+hairLayer[off+2]*remain;
          hairLayer[off+3]=255*alpha+hairLayer[off+3]*remain;
        }
      }
    }
    const dst=pixels.data;
    for(let i=0;i<dst.length;i+=4){
      const a=hairLayer[i+3]/255;if(a<.005)continue;
      const base=dst[i+3]/255*(1-a),sum=a+base;
      dst[i]=(hairLayer[i]+dst[i]*base)/sum;
      dst[i+1]=(hairLayer[i+1]+dst[i+1]*base)/sum;
      dst[i+2]=(hairLayer[i+2]+dst[i+2]*base)/sum;
      dst[i+3]=255*sum;
    }
  }
  return {
    resize,
    faceUpdated() {
      irisPixels=paint.getImageData(0,0,source.width,source.height).data;
      faceVersion++;
    },
    draw(ctx: CanvasRenderingContext2D, frame: HeadFrame, time: number) {
      const pose = [...frame.contact, ...frame.shear, ...frame.muscle];
      const moved = pose.some((value, index) => Math.abs(value - lastPose[index]) > (index >= 7 ? 0.23 : 0.0013));
      const refresh = frame.viewRevision !== lastView || (moved && time - lastSurface > 1 / 28);
      if (refresh) {
        raster(frame);
        lastView = frame.viewRevision;
        lastPose = pose;
        lastSurface = time;
      }
      if (refresh || faceVersion !== drawnFace){
        // Recompose from the unmodified skin buffer; reset alpha wherever
        // a previous hair-only pixel had no face surface.
        for(let n=0;n<zBuffer.length;n++)pixels.data[n*4+3]=Number.isFinite(zBuffer[n])?255:0;
        compose(frame);hair(frame);context.putImageData(pixels,0,0);
      }
      ctx.drawImage(layer, left, 0, viewWidth, viewHeight);
    },
  };
}
