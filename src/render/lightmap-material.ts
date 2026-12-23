import * as THREE from 'three';
import type { BoothManifest } from '../sim/types.ts';
import type { TextureSource } from './asset-loaders.ts';
import { LOOK } from './device-look.ts';

/**
 * Custom GLSL Rain-On-Glass Shader for Booth 9 Service Window & Side Panes:
 * - Animated falling raindrop trails + static condensation micro-beads
 * - Refracted headlight & sodium-vapor specular streaks dancing down wet glass
 * - Foggy moisture condensation near frame borders & subtle glass interior reflection
 */
function createRainGlassMaterial(frostedWire = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uHeadlightGlow: { value: 0 },
      uFloodGlow: { value: 0 },
      uLightning: { value: 0 },
      uEmergencyRed: { value: 0 },
      uEmergencyBlue: { value: 0 },
      uFrost: { value: 0 },
      uFrosted: { value: frostedWire ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uHeadlightGlow;
      uniform float uFloodGlow;
      uniform float uLightning;
      uniform float uEmergencyRed;
      uniform float uEmergencyBlue;
      uniform float uFrost;
      uniform float uFrosted;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      // Delicate vertically elongated wet teardrop rivulets (zero snowball polka-dots!)
      vec3 rainLayer(vec2 uv, float t, float scale) {
        vec2 aspect = vec2(3.4, 1.0);
        vec2 st = uv * scale * aspect;
        st.y += t * 0.20;
        vec2 id = floor(st);
        vec2 gv = fract(st) - 0.5;

        float n = hash21(id);
        if (n < 0.32) return vec3(0.0);
        float tt = t * (0.75 + 0.5 * n) + n * 6.2831;
        float w = uv.y * 8.5;
        float x = (n - 0.5) * 0.72;
        float s3 = sin(w) * sin(w) * sin(w);
        x += (0.35 - abs(x)) * sin(3.0 * w) * s3 * s3 * 0.28;
        float y = -sin(tt + sin(tt + sin(tt) * 0.5)) * 0.42;
        y -= (gv.x - x) * (gv.x - x);

        vec2 dropPos = (gv - vec2(x, y)) / aspect;
        dropPos.y *= 0.68;
        float rDrop = length(dropPos);
        // Hollow glass bead rim refraction (transparent core + subtle edge glint, zero white pinhead dots!)
        float drop = smoothstep(0.024, 0.008, rDrop) * smoothstep(0.003, 0.015, rDrop);

        // Soft tapered water rivulet trailing upward behind falling drop
        float streakX = smoothstep(0.007, 0.0015, abs(dropPos.x));
        float streakY = smoothstep(-0.02, 0.03, gv.y - y) * smoothstep(0.42, y, gv.y);
        float trail = streakX * streakY * 0.28;

        float mask = max(drop, trail);
        vec2 nOff = dropPos * drop * 32.0 + vec2(dropPos.x, 0.0) * trail * 12.0;
        return vec3(mask, nOff);
      }

      void main() {
        vec2 rainUv = uFrosted > 0.5 ? vUv * vec2(0.85, 0.85) : vUv * vec2(1.65, 1.0);
        vec3 r1 = rainLayer(rainUv, uTime * 1.05, 7.5);
        vec3 r2 = rainLayer(rainUv + vec2(0.41, 0.23), uTime * 0.78, 13.0);
        float dropMask = clamp(r1.x + r2.x * 0.55, 0.0, 1.0);
        vec2 dropN = r1.yz + r2.yz * 0.45;

        // Subtle edge condensation grime ONLY right along window mullions (center stays razor-clear!)
        vec2 edge = abs(vUv - 0.5) * 2.0;
        float borderFog = smoothstep(0.86, 1.03, max(edge.x, edge.y));

        // Fresnel grazing sheen + subtle wet droplet rim specular glints!
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vWorldNormal + vec3(dropN.x * 0.22, dropN.y * 0.22, 0.0));
        // Head-on, |dot| can round above 1.0; pow() of a negative base is NaN, so clamp it
        float fresnel = pow(max(1.0 - abs(dot(V, N)), 0.0), 4.2);
        float glint = pow(clamp(length(dropN) * 0.80, 0.0, 1.0), 2.8);

        vec3 sodiumCol = vec3(1.0, 0.56, 0.20);
        vec3 headCol = vec3(1.0, 0.94, 0.82);
        vec3 stormCol = vec3(0.09, 0.16, 0.26);

        vec3 col = stormCol * (0.06 + uLightning * 0.22);
        col += sodiumCol * (glint * 0.48 + fresnel * 0.24 + borderFog * 0.10);
        col += headCol * uHeadlightGlow * (glint * 0.72 + dropMask * 0.10 + borderFog * 0.10);
        col += vec3(0.86, 0.94, 1.0) * uFloodGlow * (glint * 0.30 + dropMask * 0.04);
        col += vec3(1.0, 0.12, 0.08) * uEmergencyRed * (glint * 0.65 + dropMask * 0.22 + fresnel * 0.22);
        col += vec3(0.14, 0.38, 1.0) * uEmergencyBlue * (glint * 0.65 + dropMask * 0.22 + fresnel * 0.22);

        if (uFrosted > 0.5) {
          // Crisp 45-degree embedded industrial diamond safety-wire glass with dark transparent night view!
          vec2 diagUv = vec2(vUv.x + vUv.y, vUv.x - vUv.y) * 9.5;
          vec2 grid = abs(fract(diagUv) - 0.5);
          float wire = 1.0 - smoothstep(0.016, 0.036, min(grid.x, grid.y));
          vec3 wireCol = vec3(0.035, 0.04, 0.045) + sodiumCol * (0.06 + glint * 0.14);
          vec3 rearCol = stormCol * (0.04 + uLightning * 0.22) + sodiumCol * (glint * 0.62 + fresnel * 0.16 + borderFog * 0.08);
          rearCol = mix(rearCol, wireCol, wire * 0.92);
          float alpha = clamp(0.035 + borderFog * 0.14 + dropMask * (0.08 + glint * 0.16) + wire * 0.42, 0.03, 0.56);
          gl_FragColor = vec4(rearCol, alpha);
          return;
        }

        // Cold condensation & frost creeping inward from mullions when booth heater dies during blackout
        float frostMask = 0.0;
        if (uFrost > 0.01) {
          float frostNoise =
            hash21(floor(vUv * 36.0)) * 0.55 +
            hash21(floor(vUv * 82.0 + vec2(3.1, 7.4))) * 0.45;
          float rimDist = max(edge.x, edge.y);
          float creep = smoothstep(0.96 - uFrost * 0.54, 1.02, rimDist + (frostNoise - 0.5) * 0.16);
          frostMask = clamp(creep * uFrost, 0.0, 0.85);
          col = mix(col, vec3(0.42, 0.58, 0.72) * (0.28 + uLightning * 0.55 + uHeadlightGlow * 0.35), frostMask * 0.72);
        }

        float alpha = clamp(
          0.010 + fresnel * 0.10 + borderFog * 0.10 + dropMask * (0.07 + glint * 0.16) + frostMask * 0.28,
          0.008,
          0.44
        );
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Patches Cycles-baked Booth 9 PBR materials with calibrated HDR multi-bounce GI lightmaps,
 * zero duplicate diffuse IBL, Frostbite specular occlusion, and damp concrete/painted-metal sheen.
 */
function patchBoothLightmapMaterial(
  mat: THREE.MeshStandardMaterial,
  lightMap: THREE.Texture,
  lightmapScale: number,
  isExterior: boolean,
  lowPowerSoftwareGl = false,
): void {
  mat.lightMap = lightMap;
  mat.lightMapIntensity = lightmapScale * Math.PI * (isExterior ? 0.82 : 0.76);
  mat.envMapIntensity = isExterior ? 0.42 : 0.48;

  for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap]) {
    if (tex) tex.anisotropy = LOOK.anisotropy;
  }

  const prevCompile = mat.onBeforeCompile;
  mat.customProgramCacheKey = () =>
    lowPowerSoftwareGl ? 'booth9_cycles_lm_v1_sw' : isExterior ? 'booth9_cycles_lm_v1_ext' : 'booth9_cycles_lm_v1_int';

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);

    const needle = '#include <lights_fragment_maps>';
    if (shader.fragmentShader.includes(needle)) {
      shader.fragmentShader = shader.fragmentShader.replace(
        needle,
        `
        #include <lights_fragment_maps>
        #ifdef USE_LIGHTMAP
          // Zero uniform diffuse IBL so Cycles baked GI shadows keep true cinematic depth
          iblIrradiance = vec3( 0.0 );
          vec3 cyclesDiffuse = lightMapIrradiance * RECIPROCAL_PI;
          float lmLum = dot( cyclesDiffuse, vec3( 0.2126, 0.7152, 0.0722 ) );
          float localVis = clamp( pow( lmLum * 1.15 + 0.04, 0.65 ), 0.05, 1.0 );
          float dotNV_lm = saturate( dot( geometryNormal, geometryViewDir ) );
          float specOcc = computeSpecularOcclusion( dotNV_lm, localVis, material.roughness );
          float metalLift = mix( specOcc, mix( specOcc, 1.0, 0.48 ), material.metalness );
          radiance *= clamp( metalLift * ( 0.52 + 0.55 * clamp( lmLum, 0.0, 1.4 ) ), 0.06, 1.25 );
        #endif
        `,
      );
    }
  };
  mat.needsUpdate = true;
}

export async function loadBoothLightMaps(
  manifest: BoothManifest,
  loader: TextureSource,
  maxAnisotropy: number,
): Promise<Record<string, THREE.Texture>> {
  const out: Record<string, THREE.Texture> = {};
  await Promise.all(
    Object.entries(manifest.lightmaps).map(async ([name, url]) => {
      const tex = await loader.loadAsync(url);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.channel = 1;
      tex.anisotropy = Math.min(LOOK.anisotropy, maxAnisotropy);
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = !(tex instanceof THREE.CompressedTexture); // Packed pictures carry their own
      tex.needsUpdate = true;
      out[name] = tex;
    }),
  );
  return out;
}

export interface BoothWorldRefs {
  rainGlassMats: THREE.ShaderMaterial[];
  fluorTubeMat: THREE.MeshBasicMaterial | null;
  deskBulbMat: THREE.MeshBasicMaterial | null;
  rearBulkheadMat: THREE.MeshBasicMaterial | null;
  sodiumBulbMats: THREE.MeshBasicMaterial[];
  interiorLightmappedMats: THREE.MeshStandardMaterial[];
  crtPropMesh: THREE.Object3D | null;
  clipboardMesh: THREE.Object3D | null;
  radioMesh: THREE.Object3D | null;
  fuseBoxMesh: THREE.Object3D | null;
}

export function applyCyclesLightmapsToBooth(
  root: THREE.Object3D,
  manifest: BoothManifest,
  lightmaps: Record<string, THREE.Texture>,
  lowPowerSoftwareGl = false,
): BoothWorldRefs {
  const clonedCache = new Map<string, THREE.Material>();
  const refs: BoothWorldRefs = {
    rainGlassMats: [],
    fluorTubeMat: null,
    deskBulbMat: null,
    rearBulkheadMat: null,
    sodiumBulbMats: [],
    interiorLightmappedMats: [],
    crtPropMesh: null,
    clipboardMesh: null,
    radioMesh: null,
    fuseBoxMesh: null,
  };

  const frontGlassMat = createRainGlassMaterial(false);
  const rearGlassMat = createRainGlassMaterial(true);
  refs.rainGlassMats.push(frontGlassMat, rearGlassMat);

  root.traverse((obj) => {
    const nm = obj.name;
    if (nm === 'Prop_CRTMonitor') refs.crtPropMesh = obj;
    if (nm === 'Prop_Clipboard') refs.clipboardMesh = obj;
    if (nm === 'Prop_DispatchRadio') refs.radioMesh = obj;
    if (nm === 'Prop_FuseBreakerBox') refs.fuseBoxMesh = obj;

    if (!(obj instanceof THREE.Mesh)) return;

    if (nm.startsWith('Glass_')) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.renderOrder = 4;
      obj.material = nm === 'Glass_RearPeephole' ? rearGlassMat : frontGlassMat;
      return;
    }

    if (nm.startsWith('FluorTube_Glow')) {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.35, 2.05) });
      obj.material = m;
      refs.fluorTubeMat = m;
      return;
    }

    if (nm.startsWith('DeskLampBulb_Glow')) {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.72, 0.72) });
      obj.material = m;
      refs.deskBulbMat = m;
      return;
    }

    if (nm.startsWith('RearBulkhead_Glow')) {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 1.05, 0.36) });
      obj.material = m;
      refs.rearBulkheadMat = m;
      return;
    }

    if (nm.startsWith('SodiumBulb_Glow')) {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.7, 1.48, 0.42) });
      obj.material = m;
      refs.sodiumBulbMats.push(m);
      return;
    }

    obj.castShadow = true;
    obj.receiveShadow = true;

    let atlasName = manifest.meshAtlasMap[nm];
    if (!atlasName && obj.parent) {
      atlasName = manifest.meshAtlasMap[obj.parent.name];
    }
    if (!atlasName) {
      const base = nm.replace(/_\d+$/, '');
      atlasName = manifest.meshAtlasMap[base];
    }

    const lmTex = atlasName ? lightmaps[atlasName] : undefined;
    const isExt = atlasName === 'booth_ext';
    if (!lmTex || !obj.geometry.attributes.uv1) {
      return;
    }

    const applyMat = (srcMat: THREE.Material): THREE.Material => {
      if (!(srcMat instanceof THREE.MeshStandardMaterial)) return srcMat;
      const cacheKey = `${srcMat.uuid}::${atlasName}`;
      const existing = clonedCache.get(cacheKey);
      if (existing) return existing;

      if (lowPowerSoftwareGl) {
        const swMat = new THREE.MeshLambertMaterial({
          color: srcMat.color.clone(),
          map: srcMat.map,
          lightMap: lmTex,
          lightMapIntensity: manifest.lightmapScale * Math.PI * (isExt ? 0.82 : 0.76),
        });
        clonedCache.set(cacheKey, swMat);
        return swMat;
      }

      const mat = srcMat.clone();
      patchBoothLightmapMaterial(mat, lmTex, manifest.lightmapScale, isExt, lowPowerSoftwareGl);
      clonedCache.set(cacheKey, mat);
      if (!isExt) {
        refs.interiorLightmappedMats.push(mat);
      }
      return mat;
    };

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(applyMat);
    } else {
      obj.material = applyMat(obj.material);
    }
  });

  return refs;
}
