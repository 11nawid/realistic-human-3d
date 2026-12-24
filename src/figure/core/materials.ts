import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';

export interface FigureMaterials {
  skin: THREE.MeshPhysicalMaterial;
  handSkin: THREE.MeshPhysicalMaterial;
  handPalmSkin: THREE.MeshPhysicalMaterial;
  handFingerSkin: THREE.MeshPhysicalMaterial;
  handUnifiedSkin: THREE.MeshPhysicalMaterial;
  tank: THREE.MeshPhysicalMaterial;
  tankTrim: THREE.MeshPhysicalMaterial;
  shorts: THREE.MeshPhysicalMaterial;
  kameez: THREE.MeshPhysicalMaterial;
  kameezTrim: THREE.MeshPhysicalMaterial;
  palazzo: THREE.MeshPhysicalMaterial;
  dupatta: THREE.MeshPhysicalMaterial;
  jutti: THREE.MeshPhysicalMaterial;
  gold: THREE.MeshStandardMaterial;
  nail: THREE.MeshPhysicalMaterial;
  neckCap: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * Enhanced photorealistic human skin shader with subsurface wrap lighting,
 * warm hemoglobin scatter along shadow terminators, and subtle grazing sheen.
 */
function enhanceSkinShader(mat: THREE.MeshPhysicalMaterial, sssBoost = 1.0) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      {
        vec3 sssWarm = vec3(0.92, 0.28, 0.16) * ${sssBoost.toFixed(2)};
        vec3 sssDeep = vec3(0.66, 0.14, 0.10) * ${sssBoost.toFixed(2)};
        vec3 viewN = normalize(normal);
        vec3 viewD = normalize(vViewPosition);
        float ndv = clamp(dot(viewN, viewD), 0.0, 1.0);
        float rimWrap = pow(1.0 - ndv, 2.55);
        float lum = dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114));
        float terminator = smoothstep(0.01, 0.24, lum) * (1.0 - smoothstep(0.18, 0.68, lum));
        float deepBand = smoothstep(0.0, 0.12, lum) * (1.0 - smoothstep(0.09, 0.30, lum));
        reflectedLight.directDiffuse +=
          sssWarm * (terminator * 0.11 + rimWrap * 0.062 * (0.24 + lum)) +
          sssDeep * (deepBand * 0.056);
      }`
    );
  };
  mat.customProgramCacheKey = () => `photoreal-human-skin-sss-v5-${sssBoost.toFixed(2)}`;
}

/**
 * Seamless triplanar shader for the unified SDF human hand mesh:
 * - Zero UV stretching or seams along finger sides, webs, thumb, or wrist.
 * - Uses per-vertex `aPalmar` attribute to keep palm matte (+0.14 roughness)
 *   while dorsal back of hand stays naturally satin.
 * - Calibrated warm hemoglobin terminator SSS without washing midtones peach.
 */
function enhanceUnifiedHandShader(mat: THREE.MeshPhysicalMaterial, sssBoost = 1.0) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPalmar;
        attribute vec4 aAnatomy;
        attribute vec3 aRestPos;
        attribute vec3 aRestNorm;
        varying float vPalmar;
        varying vec4 vAnatomy;
        varying vec3 vRestPos;
        varying vec3 vRestNorm;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPalmar = aPalmar;
        vAnatomy = aAnatomy;
        vRestPos = aRestPos;
        vRestNorm = aRestNorm;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vPalmar;
        varying vec4 vAnatomy;
        varying vec3 vRestPos;
        varying vec3 vRestNorm;`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
        {
          vec3 triW = pow(abs(normalize(vRestNorm)), vec3(4.0));
          triW /= max(triW.x + triW.y + triW.z, 1e-4);
          float triScale = 12.0;
          vec4 tx = texture2D(map, vRestPos.zy * triScale);
          vec4 ty = texture2D(map, vRestPos.xz * triScale);
          vec4 tz = texture2D(map, vRestPos.xy * triScale);
          vec4 sampledDiffuseColor = tx * triW.x + ty * triW.y + tz * triW.z;
          diffuseColor *= sampledDiffuseColor;
        }
        #endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
        {
          vec3 triW = pow(abs(normalize(vRestNorm)), vec3(4.0));
          triW /= max(triW.x + triW.y + triW.z, 1e-4);
          float triScale = 12.0;
          float rx = texture2D(roughnessMap, vRestPos.zy * triScale).g;
          float ry = texture2D(roughnessMap, vRestPos.xz * triScale).g;
          float rz = texture2D(roughnessMap, vRestPos.xy * triScale).g;
          roughnessFactor *= (rx * triW.x + ry * triW.y + rz * triW.z);
        }
        #endif
        float creaseRough = vAnatomy.y * 0.09;
        float knuckleSatin = vAnatomy.z * (1.0 - vPalmar) * -0.04;
        roughnessFactor = clamp(roughnessFactor + vPalmar * 0.14 + creaseRough + knuckleSatin, 0.36, 0.88);`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          vec3 sssWarm = vec3(0.95, 0.30, 0.17) * ${sssBoost.toFixed(2)};
          vec3 sssDeep = vec3(0.68, 0.15, 0.10) * ${sssBoost.toFixed(2)};
          vec3 viewN = normalize(normal);
          vec3 viewD = normalize(vViewPosition);
          float ndv = clamp(dot(viewN, viewD), 0.0, 1.0);
          float rimWrap = pow(1.0 - ndv, 2.45);
          float lum = dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114));
          float terminator = smoothstep(0.01, 0.24, lum) * (1.0 - smoothstep(0.18, 0.66, lum));
          float deepBand = smoothstep(0.0, 0.12, lum) * (1.0 - smoothstep(0.09, 0.28, lum));
          float thinBoost = 1.0 + vAnatomy.z * 0.55;
          reflectedLight.directDiffuse +=
            sssWarm * (terminator * 0.105 * thinBoost + rimWrap * 0.058 * thinBoost * (0.22 + lum)) +
            sssDeep * (deepBand * 0.048 * (1.0 + vAnatomy.z * 0.30));
        }`
      );
  };
  mat.customProgramCacheKey = () => `photoreal-unified-hand-silky-v3-${sssBoost.toFixed(2)}`;
}

export function createFigureMaterials(textures: ProceduralTextureSet): FigureMaterials {
  const skin = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.skinAlbedo,
    normalMap: textures.skinNormal,
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughnessMap: textures.skinRoughness,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.66,
    sheenColor: new THREE.Color(0xebbda4),
    specularIntensity: 0.39,
    clearcoat: 0.025,
    clearcoatRoughness: 0.62,
    vertexColors: true,
  });
  enhanceSkinShader(skin, 0.96);

  // Non-mirrored planar palm & dorsum skin (anatomical creases, veins, pores, fine dorsal hairs)
  const handPalmSkin = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.handPalmAlbedo,
    normalMap: textures.handPalmNormal,
    normalScale: new THREE.Vector2(0.12, 0.12),
    roughnessMap: textures.handPalmRoughness,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.16,
    sheenRoughness: 0.74,
    sheenColor: new THREE.Color(0xe6ba9f),
    specularIntensity: 0.42,
    vertexColors: true,
  });
  enhanceSkinShader(handPalmSkin, 1.05);

  // Non-mirrored finger skin (double MCP/PIP/DIP flexion creases, fingertip whorls, nail-fold warmth)
  const handFingerSkin = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.handFingerAlbedo,
    normalMap: textures.handFingerNormal,
    normalScale: new THREE.Vector2(0.10, 0.10),
    roughnessMap: textures.handFingerRoughness,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.17,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xe7bca1),
    specularIntensity: 0.44,
    vertexColors: true,
  });
  enhanceSkinShader(handFingerSkin, 1.12);

  // Single unified SDF hand manifold skin (silky triplanar micro-pores + vertex anatomy + matte palm)
  const handUnifiedSkin = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.handMicroAlbedo,
    normalMap: textures.handMicroNormal,
    normalScale: new THREE.Vector2(0.055, 0.055),
    roughnessMap: textures.handMicroRoughness,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.20,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(0xebbda4),
    specularIntensity: 0.46,
    clearcoat: 0.06,
    clearcoatRoughness: 0.48,
    vertexColors: true,
  });
  enhanceUnifiedHandShader(handUnifiedSkin, 0.96);

  const handSkin = handUnifiedSkin;

  const tank = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.tankAlbedo,
    normalMap: textures.tankNormal,
    normalScale: new THREE.Vector2(0.92, 0.72),
    roughnessMap: textures.tankRoughness,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.32,
    sheenRoughness: 0.76,
    sheenColor: new THREE.Color(0x6e747a),
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  const tankTrim = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x35393c),
    normalMap: textures.tankNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.90,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.74,
    sheenColor: new THREE.Color(0x6d7379),
  });

  const shorts = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.shortsAlbedo,
    normalMap: textures.shortsNormal,
    normalScale: new THREE.Vector2(0.78, 0.78),
    roughnessMap: textures.shortsRoughness,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.38,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0x787f86),
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  // Butter-yellow silk-cotton / cambric kameez (tunic) with delicate sheen
  const kameez = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.kameezAlbedo,
    normalMap: textures.kameezNormal,
    normalScale: new THREE.Vector2(0.58, 0.58),
    roughnessMap: textures.kameezRoughness,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.58,
    sheenRoughness: 0.58,
    sheenColor: new THREE.Color(0xfff7dc),
    specularIntensity: 0.36,
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  const kameezTrim = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xefe0ab),
    normalMap: textures.kameezNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.76,
    metalness: 0.0,
    sheen: 0.52,
    sheenRoughness: 0.58,
    sheenColor: new THREE.Color(0xfff7dc),
    side: THREE.DoubleSide,
  });

  // Deep burgundy / wine-maroon flowing georgette palazzo trousers
  const palazzo = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.palazzoAlbedo,
    normalMap: textures.palazzoNormal,
    normalScale: new THREE.Vector2(0.72, 0.62),
    roughnessMap: textures.palazzoRoughness,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.72,
    sheenRoughness: 0.54,
    sheenColor: new THREE.Color(0xb13d56),
    specularIntensity: 0.42,
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  // Sheer burgundy georgette/chiffon dupatta scarf with layered luminosity
  const dupatta = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.dupattaAlbedo,
    normalMap: textures.dupattaNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.68,
    metalness: 0.0,
    sheen: 0.85,
    sheenRoughness: 0.48,
    sheenColor: new THREE.Color(0xc44965),
    transparent: true,
    opacity: 0.82,
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  // Cream-ivory silk embroidered jutti / khussa flat shoes
  const jutti = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.juttiAlbedo,
    normalMap: textures.juttiNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.56,
    metalness: 0.14,
    sheen: 0.45,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(0xf7e3b2),
    clearcoat: 0.12,
    clearcoatRoughness: 0.45,
    side: THREE.DoubleSide,
  });

  // Warm 22k brushed gold jewelry material for necklace, pendant & rings
  const gold = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xe6be68),
    metalness: 0.94,
    roughness: 0.22,
  });

  const nail = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.nailAlbedo,
    normalMap: textures.nailNormal,
    normalScale: new THREE.Vector2(0.13, 0.13),
    roughnessMap: textures.nailRoughness,
    roughness: 1.0,
    metalness: 0.0,
    clearcoat: 0.52,
    clearcoatRoughness: 0.18,
    specularIntensity: 0.64,
  });

  const neckCap = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x161211),
    roughness: 0.94,
    metalness: 0.0,
  });

  return {
    skin,
    handSkin,
    handPalmSkin,
    handFingerSkin,
    handUnifiedSkin,
    tank,
    tankTrim,
    shorts,
    kameez,
    kameezTrim,
    palazzo,
    dupatta,
    jutti,
    gold,
    nail,
    neckCap,
    dispose: () => {
      skin.dispose();
      handPalmSkin.dispose();
      handFingerSkin.dispose();
      handUnifiedSkin.dispose();
      tank.dispose();
      tankTrim.dispose();
      shorts.dispose();
      kameez.dispose();
      kameezTrim.dispose();
      palazzo.dispose();
      dupatta.dispose();
      jutti.dispose();
      gold.dispose();
      nail.dispose();
      neckCap.dispose();
    },
  };
}
