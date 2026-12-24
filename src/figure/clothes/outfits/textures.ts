import * as THREE from 'three';

function makeCanvas(w = 512, h = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates crisp procedural washed wide-leg denim textures matching the 4 attached outfits.
 */
function createDenimMaterial(
  baseHex: string,
  fadeHex: string,
  darkHex: string,
  seedVal: number
): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const [albedoC, aCtx] = makeCanvas(512, 512);
  const [bumpC, bCtx] = makeCanvas(256, 256);

  // Realistic smooth stonewashed denim: subtle thigh brightness fading gently into seams
  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, 512, 512);

  const vGrad = aCtx.createRadialGradient(256, 180, 30, 256, 260, 290);
  vGrad.addColorStop(0, fadeHex);
  vGrad.addColorStop(0.55, baseHex);
  vGrad.addColorStop(1, darkHex);
  aCtx.globalAlpha = 0.55;
  aCtx.fillStyle = vGrad;
  aCtx.fillRect(0, 0, 512, 512);

  // Subtle fine diagonal twill grain (no thick lines or vertical corduroy stripes!)
  const rand = seeded(seedVal);
  aCtx.globalAlpha = 0.06;
  aCtx.strokeStyle = '#ffffff';
  aCtx.lineWidth = 1;
  for (let i = -512; i < 1024; i += 6) {
    aCtx.beginPath();
    aCtx.moveTo(i, 0);
    aCtx.lineTo(i + 512, 512);
    aCtx.stroke();
  }

  // Soft authentic cotton mottling
  for (let i = 0; i < 900; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    aCtx.fillStyle = rand() > 0.45 ? fadeHex : darkHex;
    aCtx.globalAlpha = 0.04 + rand() * 0.05;
    aCtx.fillRect(x, y, 2 + rand() * 4, 2 + rand() * 8);
  }

  // Subtle topstitched hem border along bottom (y=494..512)
  aCtx.globalAlpha = 0.45;
  aCtx.strokeStyle = darkHex;
  aCtx.lineWidth = 3;
  aCtx.beginPath();
  aCtx.moveTo(0, 496);
  aCtx.lineTo(512, 496);
  aCtx.stroke();

  // Gentle twill bump map
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);
  bCtx.strokeStyle = '#929292';
  bCtx.lineWidth = 1;
  for (let i = -256; i < 512; i += 4) {
    bCtx.beginPath();
    bCtx.moveTo(i, 0);
    bCtx.lineTo(i + 256, 256);
    bCtx.stroke();
  }

  const map = finalizeTex(albedoC, true, 1, 1);
  const bumpMap = finalizeTex(bumpC, false, 2, 3);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map,
    bumpMap,
    bumpScale: 0.0012,
    roughness: 0.90,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color(fadeHex),
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  return { mat, textures: [map, bumpMap] };
}

/**
 * Magenta berry floral-printed cotton kurti (image_19c478be.png)
 */
function createMagentaKurtiMaterial(): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const [c, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#780b34');
  grad.addColorStop(0.5, '#991246');
  grad.addColorStop(1, '#7e0e38');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const rand = seeded(101);
  // Subtle woven mottling
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,140,180,0.06)' : 'rgba(50,0,20,0.07)';
    ctx.fillRect(rand() * 512, rand() * 512, 2 + rand() * 8, 2 + rand() * 4);
  }

  // Rich deep magenta-berry botanical micro block-print matching image_19c478be.png
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 12; col++) {
      const cx = (col + 0.5 + (row % 2) * 0.48) * 43 + (rand() - 0.5) * 14;
      const cy = (row + 0.5) * 43 + (rand() - 0.5) * 14;
      const scale = 0.45 + rand() * 0.42;
      ctx.save();
      ctx.translate(cx % 512, cy % 512);
      ctx.scale(scale, scale);
      ctx.fillStyle = 'rgba(245, 200, 218, 0.44)';
      for (let p = 0; p < 5; p++) {
        ctx.save();
        ctx.rotate((p * Math.PI * 2) / 5);
        ctx.beginPath();
        ctx.ellipse(0, -6, 2.2, 4.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(255, 232, 240, 0.62)';
      ctx.beginPath();
      ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
      ctx.fill();
      for (let d = 0; d < 4; d++) {
        const a = (d * Math.PI * 2) / 4 + rand() * 0.5;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 10, Math.sin(a) * 10, 1.0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Subtle vertical central botanical medallion line down neckline
  ctx.fillStyle = 'rgba(246, 205, 222, 0.55)';
  for (let y = 36; y < 220; y += 26) {
    ctx.beginPath();
    ctx.ellipse(256, y, 6, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = finalizeTex(c, true, 1, 1);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map,
    roughness: 0.78,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#d95a88'),
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  return { mat, textures: [map] };
}

/**
 * Dusty rose-pink chikankari embroidered kurti (image_0c106dc7.png)
 */
function createRoseChikankariMaterial(): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const [c, ctx] = makeCanvas(512, 512);
  const [b, bCtx] = makeCanvas(256, 256);

  ctx.fillStyle = '#c86f86';
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = '#7c7c7c';
  bCtx.fillRect(0, 0, 256, 256);

  const rand = seeded(202);
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(235,175,190,0.08)' : 'rgba(130,50,72,0.07)';
    ctx.fillRect(rand() * 512, rand() * 512, 3 + rand() * 6, 2);
  }

  const drawFloral = (
    cx: number,
    cy: number,
    r: number,
    alpha: number,
    bumpCol: string
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = `rgba(242, 206, 216, ${alpha})`;
    ctx.strokeStyle = `rgba(250, 224, 232, ${alpha * 0.9})`;
    ctx.lineWidth = 1.6;
    for (let p = 0; p < 6; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI * 2) / 6);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.95, r * 0.36, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    bCtx.save();
    bCtx.translate(cx * 0.5, cy * 0.5);
    bCtx.fillStyle = bumpCol;
    bCtx.beginPath();
    bCtx.arc(0, 0, r * 0.58, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.restore();
  };

  // Rich tone-on-tone chikankari chest yoke centered at top (v near 0.7..0.95 -> canvas y near 40..250)
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const spread = Math.sin(t * Math.PI) * 115 + 24;
    const cy = 62 + t * 185;
    const xOff = (rand() - 0.5) * spread * 1.3;
    drawFloral(256 + xOff, cy, 8 + rand() * 5, 0.72, '#d8d8d8');
  }
  // Delicate neckline border vines
  ctx.strokeStyle = 'rgba(248, 222, 230, 0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(256, 0, 128, 0.15, Math.PI - 0.15);
  ctx.stroke();

  // Bottom hem embroidered border band (canvas y near 465..505)
  for (let x = 16; x < 512; x += 28) {
    drawFloral(x, 480 + (rand() - 0.5) * 12, 6 + rand() * 2.5, 0.78, '#dcdcdc');
  }
  ctx.strokeStyle = 'rgba(248, 222, 230, 0.78)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 502);
  ctx.lineTo(512, 502);
  ctx.stroke();

  const map = finalizeTex(c, true, 1, 1);
  const bumpMap = finalizeTex(b, false, 1, 1);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map,
    bumpMap,
    bumpScale: 0.0038,
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.35,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color('#ebb0bf'),
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  return { mat, textures: [map, bumpMap] };
}

/**
 * Off-white boho linen tunic with pink & sage-green floral chest/hem embroidery (image_1678997a.png)
 */
function createWhiteFloralBohoMaterial(): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#f2ede5';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle linen slub crosshatch
  const rand = seeded(303);
  ctx.strokeStyle = 'rgba(210, 202, 190, 0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 512; i += 4) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const drawFlower = (cx: number, cy: number, r: number, color: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    // Sage leaves
    ctx.fillStyle = '#6f8f64';
    for (let l = 0; l < 3; l++) {
      ctx.save();
      ctx.rotate(l * 2.1 + 0.4);
      ctx.beginPath();
      ctx.ellipse(0, -r * 1.35, r * 0.3, r * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Pink petals
    ctx.fillStyle = color;
    for (let p = 0; p < 7; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI * 2) / 7);
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.78, r * 0.28, r * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#f0c878';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // V-neck collar garland of pink flowers & sage leaves
  for (let i = -5; i <= 5; i++) {
    const t = Math.abs(i) / 5;
    const fx = 256 + i * 28;
    const fy = 48 + (1 - t) * 125;
    const col = i % 2 === 0 ? '#d84f7f' : '#e684a3';
    drawFlower(fx, fy, 11 + (1 - t) * 5, col);
  }
  // Extra floral cluster along chest center
  drawFlower(256, 198, 16, '#cc4374');
  drawFlower(220, 168, 12, '#e27ca0');
  drawFlower(292, 168, 12, '#e27ca0');

  // Embroidered V-neck trim stitch
  ctx.strokeStyle = '#cf5a82';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(150, 0);
  ctx.lineTo(256, 118);
  ctx.lineTo(362, 0);
  ctx.stroke();

  // Rich floral hem border band (canvas y near 430..495)
  for (let x = 28; x < 512; x += 56) {
    drawFlower(x, 456 + (rand() - 0.5) * 18, 13 + rand() * 3, rand() > 0.4 ? '#d44b7b' : '#e688a6');
    drawFlower(x + 28, 476 + (rand() - 0.5) * 12, 9, '#c95c84');
  }
  // Bottom rose geometric hem stitch
  ctx.strokeStyle = '#cc587f';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 498);
  ctx.lineTo(512, 498);
  ctx.stroke();

  const map = finalizeTex(c, true, 1, 1);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map,
    roughness: 0.85,
    metalness: 0.0,
    sheen: 0.32,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color('#fffaf2'),
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  return { mat, textures: [map] };
}

/**
 * Pastel butter-yellow plush cotton fleece material (image_57d40fbb.png)
 */
function createYellowFleeceMaterial(): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#efe9a8';
  ctx.fillRect(0, 0, 256, 256);
  const rand = seeded(404);
  for (let i = 0; i < 2000; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,252,220,0.16)' : 'rgba(186,174,108,0.10)';
    ctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  const map = finalizeTex(c, true, 2, 2);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map,
    roughness: 0.92,
    metalness: 0.0,
    sheen: 0.65,
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color('#fcf8d0'),
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  return { mat, textures: [map] };
}

/**
 * Crisp white ribbed tank top worn under the open pastel-yellow zip hoodie
 */
function createWhiteRibbedTankMaterial(): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#f6f6f3';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 6) {
    ctx.fillStyle = 'rgba(218, 218, 214, 0.55)';
    ctx.fillRect(x, 0, 2, 256);
  }
  const map = finalizeTex(c, true, 2, 1);
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map,
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.35,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color('#ffffff'),
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  return { mat, textures: [map] };
}

export interface ExtraOutfitMaterials {
  magentaKurti: THREE.MeshPhysicalMaterial;
  roseKurti: THREE.MeshPhysicalMaterial;
  whiteBoho: THREE.MeshPhysicalMaterial;
  yellowFleece: THREE.MeshPhysicalMaterial;
  whiteRibTank: THREE.MeshPhysicalMaterial;
  indigoJeans: THREE.MeshPhysicalMaterial;
  charcoalJeans: THREE.MeshPhysicalMaterial;
  lightGreyJeans: THREE.MeshPhysicalMaterial;
  mediumBlueJeans: THREE.MeshPhysicalMaterial;
  blackLeather: THREE.MeshStandardMaterial;
  brownLeather: THREE.MeshStandardMaterial;
  creamSneaker: THREE.MeshStandardMaterial;
  sneakerSole: THREE.MeshStandardMaterial;
  darkFlat: THREE.MeshStandardMaterial;
  silver: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createExtraOutfitMaterials(): ExtraOutfitMaterials {
  const disposables: Array<{ dispose: () => void }> = [];

  const mk = <T extends { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] }>(built: T) => {
    disposables.push(built.mat, ...built.textures);
    return built.mat;
  };

  const magentaKurti = mk(createMagentaKurtiMaterial());
  const roseKurti = mk(createRoseChikankariMaterial());
  const whiteBoho = mk(createWhiteFloralBohoMaterial());
  const yellowFleece = mk(createYellowFleeceMaterial());
  const whiteRibTank = mk(createWhiteRibbedTankMaterial());

  const indigoJeans = mk(createDenimMaterial('#3b5a7d', '#5d7fa4', '#233850', 11));
  const charcoalJeans = mk(createDenimMaterial('#323438', '#4c5056', '#1c1d20', 22));
  const lightGreyJeans = mk(createDenimMaterial('#8d9299', '#b2b7be', '#5e6268', 33));
  const mediumBlueJeans = mk(createDenimMaterial('#4a6f9c', '#7ea1cb', '#2b4769', 44));

  const blackLeather = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1c1d20'),
    roughness: 0.48,
    metalness: 0.08,
  });
  const brownLeather = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3f2920'),
    roughness: 0.42,
    metalness: 0.08,
  });
  const creamSneaker = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ede8e1'),
    roughness: 0.62,
    metalness: 0.0,
  });
  const sneakerSole = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cfc7bc'),
    roughness: 0.78,
    metalness: 0.0,
  });
  const darkFlat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#232021'),
    roughness: 0.55,
    metalness: 0.05,
  });
  const silver = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d8dde2'),
    metalness: 0.94,
    roughness: 0.22,
  });

  disposables.push(blackLeather, brownLeather, creamSneaker, sneakerSole, darkFlat, silver);

  return {
    magentaKurti,
    roseKurti,
    whiteBoho,
    yellowFleece,
    whiteRibTank,
    indigoJeans,
    charcoalJeans,
    lightGreyJeans,
    mediumBlueJeans,
    blackLeather,
    brownLeather,
    creamSneaker,
    sneakerSole,
    darkFlat,
    silver,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

/** Reference maroon/cream block print, diamond trellis and small leaf motifs.
 * Color comes from fabric dye, not pre-baked flat garment lighting. */
export function createReferenceOutfitMaterials(){
 const [c,ctx]=makeCanvas(1024,1024),[b,bx]=makeCanvas(256,256);
 const rand=seeded(8181);
 ctx.fillStyle='#662225';ctx.fillRect(0,0,1024,1024);
 for(let i=0;i<32000;i++){ctx.fillStyle=rand()>.5?'rgba(240,175,150,.055)':'rgba(40,6,12,.065)';ctx.fillRect(rand()*1024,rand()*1024,1+rand()*3,1+rand()*3);}
 for(let row=0;row<18;row++)for(let col=0;col<16;col++){
   const x=(col+.5)*64,y=(row+.5)*56;ctx.save();ctx.translate(x+(rand()-.5)*1.5,y+(rand()-.5)*1.5);
   ctx.strokeStyle='rgba(221,184,154,.62)';ctx.fillStyle='rgba(226,190,160,.60)';ctx.lineWidth=1.3;
   if((row+col)%2===0){
     for(const [dx,dy] of [[15,23],[10,17]]){ctx.beginPath();ctx.moveTo(0,-dy);ctx.lineTo(dx,0);ctx.lineTo(0,dy);ctx.lineTo(-dx,0);ctx.closePath();ctx.stroke();}
     for(let k=0;k<7;k++){const t=(k+1)/8;for(const sign of [-1,1]){ctx.beginPath();ctx.ellipse(sign*15*t,-23+23*t,1.1,2.0,sign*.6,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.ellipse(sign*15*t,23-23*t,1.1,2.0,-sign*.6,0,Math.PI*2);ctx.fill();}}
     for(let k=0;k<4;k++){ctx.save();ctx.rotate(k*Math.PI/2);ctx.beginPath();ctx.ellipse(0,-5,2.5,4,.3,0,Math.PI*2);ctx.fill();ctx.restore();}
   }else{
     ctx.beginPath();ctx.moveTo(-7,10);ctx.quadraticCurveTo(4,0,0,-12);ctx.stroke();
     for(let k=0;k<6;k++){ctx.save();ctx.rotate(k*Math.PI*2/6);ctx.beginPath();ctx.ellipse(0,-7,3,5,.45,0,Math.PI*2);ctx.fill();ctx.restore();}
     ctx.beginPath();ctx.arc(0,0,2,0,Math.PI*2);ctx.fill();
   }
   ctx.restore();
 }
 bx.fillStyle='#808080';bx.fillRect(0,0,256,256);for(let y=0;y<256;y+=2){bx.fillStyle=y%4?'#858585':'#777777';bx.fillRect(0,y,256,1);}for(let x=0;x<256;x+=2){bx.fillStyle='rgba(160,160,160,.12)';bx.fillRect(x,0,1,256);}
 const map=finalizeTex(c,true,1,1),bump=finalizeTex(b,false,4,6);
 const kurti=new THREE.MeshPhysicalMaterial({map,bumpMap:bump,bumpScale:.00032,roughness:.91,sheen:.18,sheenColor:new THREE.Color('#d0a49d'),sheenRoughness:.85,side:THREE.DoubleSide,vertexColors:true});
 // Rest-space projections preserve print size across the shoulder and fabric seams.
 kurti.bumpMap=null;
 kurti.onBeforeCompile=shader=>{
   shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 fabricRestPosition; attribute vec3 fabricRestNormal; varying vec3 vFabricP; varying vec3 vFabricN;').replace('#include <begin_vertex>','#include <begin_vertex>\nvFabricP=fabricRestPosition; vFabricN=fabricRestNormal;');
   shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vFabricP; varying vec3 vFabricN;').replace('#include <map_fragment>',`
   #ifdef USE_MAP
   vec3 w=pow(abs(normalize(vFabricN)),vec3(6.0)); w/=max(dot(w,vec3(1.0)),.00001);
   vec3 p=vFabricP*1.65;
   diffuseColor*=texture2D(map,p.zy)*w.x+texture2D(map,p.xz)*w.y+texture2D(map,p.xy)*w.z;
   #endif
   `);
 };
 kurti.customProgramCacheKey=()=> 'cotton-rest-space-v1';
 const denim=createDenimMaterial('#34516d','#5d7a96','#22394e',702);
 // Calculate the repeating cylindrical denim coordinates per fragment,
 // avoiding the atan2 discontinuity becoming a stretched UV triangle at
 // the inseam. Coordinates are frozen in the tailored bind fabric.
 denim.mat.bumpScale=.00045;
 denim.mat.onBeforeCompile=shader=>{
   shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec3 fabricRestPosition; attribute vec2 fabricCenter; varying vec3 vDenimP; varying vec2 vDenimC;').replace('#include <begin_vertex>','#include <begin_vertex>\nvDenimP=fabricRestPosition;vDenimC=fabricCenter;');
   shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vDenimP; varying vec2 vDenimC;').replace('#include <map_fragment>',`
    #ifdef USE_MAP
    vec2 q=vec2(atan(vDenimP.x-vDenimC.x,vDenimP.z-vDenimC.y)/6.2831853+.5,(vDenimP.y-.028)/.96);
    diffuseColor*=texture2D(map,q);
    #endif
   `);
 };
 denim.mat.customProgramCacheKey=()=> 'connected-denim-rest-v1';
 const seam=new THREE.MeshStandardMaterial({color:'#8f857c',roughness:.72,metalness:.05});
 return {kurti,denim:denim.mat,seam,dispose(){[kurti,denim.mat,seam].forEach(m=>m.dispose());[map,bump,...denim.textures].forEach(t=>t.dispose());}};
}
