import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BoothManifest } from '../sim/types.ts';
import { createLampHaloMesh, createLampPoolMesh } from './vehicle-headlights.ts';

export interface WetHighwaySystem {
  group: THREE.Group;
  gateArmPivot: THREE.Group;
  shutterMesh: THREE.Mesh;
  sideShutterLeftMesh: THREE.Mesh;
  sideShutterRightMesh: THREE.Mesh;
  laneSignMat: THREE.MeshBasicMaterial;
  setLaneSign: (mode: 'open' | 'stop' | 'closed') => void;
  update: (params: {
    time: number;
    gateAngle: number;
    shutterPos: number;
    lightning: number;
    carX: number;
    carLightsOn: boolean;
    floodlightOn: boolean;
  }) => void;
}

/**
 * Deterministic sculpted Pacific Northwest coastal hillside & cliff embankment elevation.
 * Shared verbatim by the terrain mesh vertices AND every tree/rock/root placement so no
 * tree trunk or boulder can ever float above flat asphalt!
 */
export function embankmentHeight(x: number, z: number): number {
  if (z < -5.8) {
    const d = -(z + 5.8);
    const slope = Math.min(4.8, Math.pow(d * 0.24, 1.16) * 1.55);
    const ridge =
      0.38 * Math.sin(x * 0.16 + z * 0.14) +
      0.22 * Math.cos(x * 0.37 - z * 0.27) +
      0.11 * Math.sin(x * 0.72 + z * 0.52);
    const blend = Math.min(1.0, d / 2.2);
    return -0.05 + (slope + ridge * blend) * blend;
  }
  if (z > 4.8) {
    const d = z - 4.8;
    const slope = Math.min(3.3, Math.pow(d * 0.22, 1.12) * 1.28);
    const ridge = 0.28 * Math.sin(x * 0.21 - z * 0.19) + 0.16 * Math.cos(x * 0.44 + z * 0.31);
    const blend = Math.min(1.0, d / 2.0);
    return -0.05 + (slope + ridge * blend) * blend;
  }
  return -0.04;
}

function makeLaneSignTexture(mode: 'open' | 'stop' | 'closed'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#090b0c';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#2b3236';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 120);

  const color = mode === 'open' ? '#3bff86' : mode === 'stop' ? '#ff2a1f' : '#ffaa22';
  const label = mode === 'open' ? 'LANE 9  ●  OPEN' : mode === 'stop' ? 'STOP  -  DO NOT ENTER' : 'ROUTE 1  -  BOOTH 9';
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.font = '700 42px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBoothNumberSign(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#15382a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#d4d8ce';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#e8ece2';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ROUTE 1  ·  BOOTH 9', 256, 48);
  ctx.fillStyle = '#c8aa52';
  ctx.font = '700 24px monospace';
  ctx.fillText('MILEPOST 47  -  COASTAL FOGWAY', 256, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRockslideWarningSign(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c78c18';
  ctx.fillRect(0, 0, 256, 192);
  // Coastal salt grime & rain streaks
  ctx.fillStyle = 'rgba(18, 22, 18, 0.24)';
  ctx.fillRect(0, 0, 256, 26);
  ctx.fillRect(0, 166, 256, 26);
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 236, 172);
  ctx.fillStyle = '#111214';
  ctx.textAlign = 'center';
  ctx.font = '900 30px sans-serif';
  ctx.fillText('MILE 52 CLOSED', 128, 66);
  ctx.font = '800 24px monospace';
  ctx.fillText('ROCKSLIDE AHEAD', 128, 108);
  ctx.font = '700 20px monospace';
  ctx.fillText('LOCAL PERMIT ONLY', 128, 148);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeChevronTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c98c16';
  ctx.fillRect(0, 0, 128, 160);
  ctx.strokeStyle = '#121314';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(84, 24);
  ctx.lineTo(36, 80);
  ctx.lineTo(84, 136);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShutterTexture(
  heading = 'EMERGENCY LOCKDOWN',
  subheading = 'DO NOT RELEASE UNTIL ALL-CLEAR',
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2e3336';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 24) {
    const g = ctx.createLinearGradient(0, y, 0, y + 24);
    g.addColorStop(0.0, '#171a1c');
    g.addColorStop(0.32, '#4c5256');
    g.addColorStop(0.62, '#2d3235');
    g.addColorStop(1.0, '#111315');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 512, 24);
  }
  ctx.fillStyle = '#a67414';
  ctx.fillRect(0, 444, 512, 68);
  ctx.fillStyle = '#141516';
  for (let x = -64; x < 560; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 444);
    ctx.lineTo(x + 32, 444);
    ctx.lineTo(x + 6, 512);
    ctx.lineTo(x - 26, 512);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(220, 212, 195, 0.55)';
  ctx.font = '800 32px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(heading, 256, 260);
  ctx.font = '700 20px monospace';
  ctx.fillText(subheading, 256, 294);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build a continuous vertex-displaced mossy hillside & rocky coastal embankment mesh! */
function buildEmbankmentMesh(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  segX: number,
  segZ: number,
  material: THREE.MeshStandardMaterial,
): THREE.Mesh {
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + cx;
    const wz = pos.getZ(i) + cz;
    const wy = embankmentHeight(wx, wz);
    pos.setXYZ(i, wx, wy, wz);
    uv.setXY(i, wx * 0.22, wz * 0.22);

    // Dark wet drainage-ditch AO right beside highway, transitioning to damp dark pine-loam & moss
    const edgeDist = wz < 0 ? Math.max(0, -(wz + 5.8)) : Math.max(0, wz - 4.8);
    const ditchAo = THREE.MathUtils.clamp(0.28 + edgeDist * 0.16, 0.28, 0.92);
    const mossMix = THREE.MathUtils.clamp((wy - 0.35) * 0.28, 0, 1);
    const r = THREE.MathUtils.lerp(0.54, 0.42, mossMix) * ditchAo;
    const g = THREE.MathUtils.lerp(0.56, 0.54, mossMix) * ditchAo;
    const b = THREE.MathUtils.lerp(0.52, 0.46, mossMix) * ditchAo;
    colors[i * 3 + 0] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** Darken & wet-tune coastal scenery assets so they read as rain-soaked midnight PNW cliffs & evergreens! */
function tuneMoodyScenery(
  root: THREE.Object3D | null,
  colorScale: number,
  roughnessOverride: number,
  envScale = 0.55,
): void {
  if (!root) return;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const raw of mats) {
      if (raw instanceof THREE.MeshStandardMaterial) {
        raw.color.multiplyScalar(colorScale);
        raw.roughness = Math.min(raw.roughness, roughnessOverride);
        raw.metalness = Math.min(raw.metalness, 0.08);
        raw.envMapIntensity = envScale;
      }
    }
  });
}

/** Moody nocturnal coastal thunderhead storm sky dome illuminating during lightning flashes! */
function createStormSkyDome(): { mesh: THREE.Mesh; uniforms: { uTime: { value: number }; uLightning: { value: number } } } {
  const uniforms = {
    uTime: { value: 0 },
    uLightning: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLightning;
      varying vec3 vDir;

      float h21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }
      float vn(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
          mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 4; i++) {
          v += a * vn(p);
          p = p * 2.04 + vec2(9.2, 5.1);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        float elev = clamp(vDir.y, 0.0, 1.0);
        // Deep midnight coastal horizon to brooding ink-slate zenith
        vec3 horizon = vec3(0.032, 0.048, 0.072);
        vec3 zenith = vec3(0.006, 0.012, 0.022);
        vec3 col = mix(horizon, zenith, pow(elev, 0.55));

        // Slow drifting nocturnal storm thunderheads above pine ridgeline
        vec2 cloudUv = vDir.xz / (elev + 0.24) * 1.45 + vec2(uTime * 0.014, uTime * 0.006);
        float c1 = fbm(cloudUv);
        float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.022, 0.0));
        float clouds = smoothstep(0.32, 0.84, c1 * 0.68 + c2 * 0.32);
        float cloudVis = smoothstep(0.02, 0.26, elev);

        // Faint overcast moonlit rim + dramatic sheet-lightning glow behind clouds!
        col += vec3(0.028, 0.044, 0.068) * clouds * cloudVis;
        float flashMask = smoothstep(0.38, 0.85, c1) * cloudVis;
        col += vec3(0.45, 0.62, 0.96) * flashMask * uLightning * 0.95;

        // Subtle warm sodium light-pollution haze hugging horizon near toll plaza
        float plazaGlow = exp(-pow(elev * 5.8, 2.0)) * 0.35;
        col += vec3(0.08, 0.042, 0.016) * plazaGlow;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(86, 24, 16), mat);
  return { mesh, uniforms };
}

export async function createWetHighwaySystem(
  manifest: BoothManifest,
  loader: GLTFLoader,
  texLoader: THREE.TextureLoader,
): Promise<WetHighwaySystem> {
  const group = new THREE.Group();
  group.name = 'WetHighwaySystem';

  // 0. Moody Coastal Storm-Cloud Sky Dome (illuminates brooding clouds behind pine ridge during lightning!)
  const skyDome = createStormSkyDome();
  group.add(skyDome.mesh);

  // 1. Rainline-Grade Wet Coastal Asphalt Road trimmed cleanly to real highway width (z = -5.8 .. +4.8)!
  const loadTexSafe = async (url: string) => {
    try {
      return await texLoader.loadAsync(url);
    } catch {
      return null;
    }
  };
  const [asphDiff, asphNor, asphRough, forestDiff, forestNor] = await Promise.all([
    texLoader.loadAsync('./textures/asphalt_diff.jpg'),
    texLoader.loadAsync('./textures/asphalt_nor_gl.jpg'),
    texLoader.loadAsync('./textures/asphalt_rough.jpg'),
    loadTexSafe('./textures/forest_color.webp'),
    loadTexSafe('./textures/forest_normal.webp'),
  ]);
  asphDiff.colorSpace = THREE.SRGBColorSpace;
  for (const t of [asphDiff, asphNor, asphRough]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(22, 2.4);
    t.anisotropy = 8;
  }

  const roadUniforms = {
    uTime: { value: 0 },
    uCarX: { value: 36.0 },
    uCarLights: { value: 0.0 },
    uLightning: { value: 0.0 },
  };

  const roadMat = new THREE.MeshStandardMaterial({
    map: asphDiff,
    normalMap: asphNor,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: asphRough,
    roughness: 0.34,
    metalness: 0.16,
    color: new THREE.Color(0x1f242a),
    envMapIntensity: 1.42,
  });

  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = roadUniforms.uTime;
    shader.uniforms.uCarX = roadUniforms.uCarX;
    shader.uniforms.uCarLights = roadUniforms.uCarLights;
    shader.uniforms.uLightning = roadUniforms.uLightning;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoadWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uCarX;
        uniform float uCarLights;
        uniform float uLightning;
        varying vec3 vRoadWorld;
        float rHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Rain-slicked puddles with animated circular raindrop ripples!
        float pNoise = sin(vRoadWorld.x * 0.42 + cos(vRoadWorld.z * 0.72)) * cos(vRoadWorld.z * 0.55 - vRoadWorld.x * 0.25);
        float puddle = smoothstep(-0.18, 0.52, pNoise);
        vec2 rCell = floor(vRoadWorld.xz * 2.2);
        vec2 rUv = fract(vRoadWorld.xz * 2.2) - 0.5;
        float rPhase = fract(uTime * 1.45 + rHash(rCell));
        float ring = smoothstep(0.06, 0.0, abs(length(rUv) - rPhase * 0.48)) * (1.0 - rPhase);
        roughnessFactor = clamp(mix(roughnessFactor * 0.74, 0.07 + ring * 0.14, puddle), 0.06, 0.90);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Wet-asphalt sodium puddle specular + subtle oncoming twin-beam ripple reflection + lane paint!
        float laneDist = abs(vRoadWorld.z + 2.55);
        float puddleMask = 0.42 + 0.58 * smoothstep(-0.2, 0.5, sin(vRoadWorld.x * 0.42 + cos(vRoadWorld.z * 0.72)));
        float canopyPool = exp(-vRoadWorld.x * vRoadWorld.x * 0.055) * exp(-laneDist * laneDist * 0.18);
        totalEmissiveRadiance += vec3(0.32, 0.16, 0.04) * canopyPool * puddleMask;
        // Modulated wet puddle shimmer ahead of oncoming vehicle headlights
        float dxCar = (uCarX - 2.2) - vRoadWorld.x;
        float inFront = smoothstep(-0.4, 2.2, dxCar) * exp(-max(0.0, dxCar) * 0.11);
        float headCone = exp(-laneDist * laneDist * 0.42);
        totalEmissiveRadiance += vec3(0.95, 0.86, 0.68) * inFront * headCone * puddleMask * uCarLights * 0.34;
        // Crisp weathered stop bar & coastal fog-line highway markings
        float stopBar = smoothstep(0.16, 0.04, abs(vRoadWorld.x + 2.15)) * smoothstep(1.35, 1.05, laneDist);
        float edgeLine1 = smoothstep(0.06, 0.02, abs(vRoadWorld.z + 1.32));
        float edgeLine2 = smoothstep(0.06, 0.02, abs(vRoadWorld.z + 3.78));
        totalEmissiveRadiance += vec3(0.15, 0.14, 0.12) * (stopBar * 0.72 + (edgeLine1 + edgeLine2) * 0.24);`,
      );
  };

  // Trimmed to real highway & rear lot width (z = -5.8..+4.8) so forest embankment rises right behind guardrail!
  const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(130, 10.6), roadMat);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, -0.02, -0.5);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Weathered concrete highway shoulder curb & dark wet drainage gravel border along z = -5.65
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x25282b, roughness: 0.78, metalness: 0.06 });
  const farCurb = new THREE.Mesh(new THREE.BoxGeometry(92, 0.20, 0.32), curbMat);
  farCurb.position.set(0, 0.04, -5.68);
  group.add(farCurb);

  // Continuous sculpted coastal forest hillside & mossy cliff embankment (front & rear — ZERO floating trees!)
  if (forestDiff) {
    forestDiff.colorSpace = THREE.SRGBColorSpace;
    forestDiff.wrapS = THREE.RepeatWrapping;
    forestDiff.wrapT = THREE.RepeatWrapping;
    forestDiff.anisotropy = 8;
  }
  if (forestNor) {
    forestNor.wrapS = THREE.RepeatWrapping;
    forestNor.wrapT = THREE.RepeatWrapping;
    forestNor.anisotropy = 8;
  }
  const hillsideMat = new THREE.MeshStandardMaterial({
    map: forestDiff ?? undefined,
    normalMap: forestNor ?? undefined,
    normalScale: new THREE.Vector2(1.4, 1.4),
    color: new THREE.Color(0x3a4239),
    roughness: 0.86,
    metalness: 0.02,
    vertexColors: true,
    envMapIntensity: 0.42,
  });
  const frontHill = buildEmbankmentMesh(-46, 46, -34, -5.65, 96, 42, hillsideMat);
  const rearHill = buildEmbankmentMesh(-26, 26, 4.65, 22, 48, 20, hillsideMat);
  group.add(frontHill, rearHill);

  // 1b. Coastline-style multiplicative sodium road pools + dual-exp optical fixture halos (ZERO extra PointLights!)
  const canopyPool = createLampPoolMesh(12.5, 7.2, [1.0, 0.66, 0.30], 2.2);
  canopyPool.position.set(0.0, -0.012, manifest.anchors.laneZ);
  const lampPoolR = createLampPoolMesh(11.5, 7.6, [1.0, 0.62, 0.26], 1.9);
  lampPoolR.position.set(9.2, -0.012, -3.2);
  const lampPoolL = createLampPoolMesh(11.5, 7.6, [1.0, 0.62, 0.26], 1.8);
  lampPoolL.position.set(-9.8, -0.012, -3.2);
  const rearPool = createLampPoolMesh(7.6, 6.2, [1.0, 0.60, 0.25], 1.6);
  rearPool.position.set(0.0, -0.012, 2.35);
  group.add(canopyPool, lampPoolR, lampPoolL, rearPool);

  // Camera-facing dual-exponential optical halos on streetlamps & canopy sodium fixtures
  const haloCanopyL = createLampHaloMesh(2.2, [1.0, 0.62, 0.22], 0.32);
  haloCanopyL.position.set(-1.6, 3.68, manifest.anchors.laneZ);
  const haloCanopyR = createLampHaloMesh(2.2, [1.0, 0.62, 0.22], 0.32);
  haloCanopyR.position.set(1.6, 3.68, manifest.anchors.laneZ);
  const haloLampR = createLampHaloMesh(3.4, [1.0, 0.58, 0.20], 0.52);
  haloLampR.position.set(9.2, 4.88, -4.3);
  const haloLampL = createLampHaloMesh(3.4, [1.0, 0.58, 0.20], 0.48);
  haloLampL.position.set(-9.8, 4.88, -4.3);
  const haloRear = createLampHaloMesh(1.9, [1.0, 0.56, 0.20], 0.34);
  haloRear.position.set(0.0, 2.38, 1.46);
  group.add(haloCanopyL, haloCanopyR, haloLampR, haloLampL, haloRear);

  // 2. Hydraulic Red-and-White Striped Barrier Gate Arm!
  const gateArmPivot = new THREE.Group();
  const [gx, gy, gz] = manifest.anchors.gatePivot;
  gateArmPivot.position.set(gx, gy, gz);

  const armCanvas = document.createElement('canvas');
  armCanvas.width = 256;
  armCanvas.height = 32;
  const actx = armCanvas.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    actx.fillStyle = i % 2 === 0 ? '#cc1f1a' : '#e4e8e6';
    actx.fillRect(i * 32, 0, 32, 32);
  }
  const armTex = new THREE.CanvasTexture(armCanvas);
  armTex.colorSpace = THREE.SRGBColorSpace;
  const armMat = new THREE.MeshStandardMaterial({
    map: armTex,
    roughness: 0.34,
    metalness: 0.25,
    emissive: new THREE.Color(0x240908),
    emissiveIntensity: 0.35,
  });
  const armBeam = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 2.72), armMat);
  armBeam.position.set(0, 0, -1.36);
  gateArmPivot.add(armBeam);

  const tipLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.18, 0.12) }),
  );
  tipLed.position.set(0, 0.06, -1.4);
  gateArmPivot.add(tipLed);
  group.add(gateArmPivot);

  // 3. Overhead Canopy LED Lane Sign, Route 1 Header Sign & Weathered Highway Warning Signs!
  const signTexOpen = makeLaneSignTexture('open');
  const signTexStop = makeLaneSignTexture('stop');
  const signTexClosed = makeLaneSignTexture('closed');
  const laneSignMat = new THREE.MeshBasicMaterial({ map: signTexOpen });

  const laneSignHousing = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.44, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x181c1e, roughness: 0.5, metalness: 0.7 }),
  );
  laneSignHousing.position.set(-2.2, 3.62, -2.55);
  laneSignHousing.rotation.y = Math.PI / 2;
  group.add(laneSignHousing);

  const laneSignFace = new THREE.Mesh(new THREE.PlaneGeometry(1.64, 0.36), laneSignMat);
  laneSignFace.position.set(-2.12, 3.62, -2.55);
  laneSignFace.rotation.y = Math.PI / 2;
  group.add(laneSignFace);

  const routeSignTex = makeBoothNumberSign();
  const routeSignMat = new THREE.MeshStandardMaterial({
    map: routeSignTex,
    roughness: 0.42,
    metalness: 0.18,
    emissiveMap: routeSignTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.24,
  });
  const canopySign = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.68), routeSignMat);
  canopySign.position.set(0.0, 3.55, -4.38);
  group.add(canopySign);

  // Roadside "MILE 52 CLOSED - ROCKSLIDE" warning sign & reflective curve chevrons catching headlights!
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3b4044, roughness: 0.62, metalness: 0.68 });
  const warnTex = makeRockslideWarningSign();
  const warnSign = new THREE.Group();
  const warnPost = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 2.35, 8), postMat);
  warnPost.position.y = 1.15;
  const warnBoard = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.88, 0.03),
    new THREE.MeshStandardMaterial({ map: warnTex, roughness: 0.36, metalness: 0.18 }),
  );
  warnBoard.position.set(0, 2.05, 0.02);
  warnSign.add(warnPost, warnBoard);
  warnSign.position.set(-5.6, embankmentHeight(-5.6, -5.9) - 0.1, -5.9);
  warnSign.rotation.y = 0.28;
  group.add(warnSign);

  const chevTex = makeChevronTexture();
  const chevMat = new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.32, metalness: 0.22 });
  for (const [cx, yaw] of [[6.8, -0.34], [12.4, -0.22], [-11.8, 0.26]] as const) {
    const cg = new THREE.Group();
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 1.55, 6), postMat);
    p.position.y = 0.75;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.024), chevMat);
    b.position.set(0, 1.38, 0.02);
    cg.add(p, b);
    cg.position.set(cx, embankmentHeight(cx, -5.85) - 0.08, -5.85);
    cg.rotation.y = yaw;
    group.add(cg);
  }

  // 4. Synchronized 3-Sided Wrap-Around Corrugated Emergency Steel Blast Shutters (Front + Left + Right)!
  const shutterTex = makeShutterTexture('EMERGENCY LOCKDOWN', 'DO NOT RELEASE UNTIL ALL-CLEAR');
  const shutterMat = new THREE.MeshStandardMaterial({
    map: shutterTex,
    roughness: 0.48,
    metalness: 0.72,
    color: 0xa6adb2,
  });
  const shutterSideTex = makeShutterTexture('SIDE BLAST SHUTTER', 'PERIMETER SEALED');
  const shutterSideMat = new THREE.MeshStandardMaterial({
    map: shutterSideTex,
    roughness: 0.50,
    metalness: 0.72,
    color: 0x9aa2a8,
  });
  const shutterFrameMat = new THREE.MeshStandardMaterial({
    color: 0x22262a,
    roughness: 0.58,
    metalness: 0.78,
  });

  // Front service window shutter (x: -1.01..1.01, y: 0.97..2.11, z = -0.87)
  const shutterMesh = new THREE.Mesh(new THREE.BoxGeometry(1.98, 1.20, 0.036), shutterMat);
  shutterMesh.position.set(0.0, 2.74, -0.87);
  shutterMesh.visible = false;
  shutterMesh.castShadow = true;
  shutterMesh.receiveShadow = true;
  group.add(shutterMesh);

  // Left side window blast shutter + overhead steel roller housing + vertical guide rails (Glass_LeftSide x = -1.20, z: -0.88..0.24)
  const sideShutterLeftMesh = new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.20, 0.036), shutterSideMat);
  sideShutterLeftMesh.rotation.y = Math.PI / 2;
  sideShutterLeftMesh.position.set(-1.115, 2.74, -0.32);
  sideShutterLeftMesh.visible = false;
  sideShutterLeftMesh.receiveShadow = true;
  const sideHousingL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.19, 1.26), shutterFrameMat);
  sideHousingL.position.set(-1.115, 2.21, -0.32);
  const sideRailLF = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.20, 0.05), shutterFrameMat);
  sideRailLF.position.set(-1.115, 1.54, -0.90);
  const sideRailLR = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.20, 0.05), shutterFrameMat);
  sideRailLR.position.set(-1.115, 1.54, 0.26);
  group.add(sideShutterLeftMesh, sideHousingL, sideRailLF, sideRailLR);

  // Right side window blast shutter + overhead steel roller housing + vertical guide rails (Glass_RightSide x = +1.20, z: -0.88..0.20)
  const sideShutterRightMesh = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.20, 0.036), shutterSideMat);
  sideShutterRightMesh.rotation.y = -Math.PI / 2;
  sideShutterRightMesh.position.set(1.115, 2.74, -0.34);
  sideShutterRightMesh.visible = false;
  sideShutterRightMesh.receiveShadow = true;
  const sideHousingR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.19, 1.22), shutterFrameMat);
  sideHousingR.position.set(1.115, 2.21, -0.34);
  const sideRailRF = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.20, 0.05), shutterFrameMat);
  sideRailRF.position.set(1.115, 1.54, -0.90);
  const sideRailRR = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.20, 0.05), shutterFrameMat);
  sideRailRR.position.set(1.115, 1.54, 0.22);
  group.add(sideShutterRightMesh, sideHousingR, sideRailRF, sideRailRR);

  // 5. Dense Grounded Coastal Pine Forest, Wet Cliff Faces, 1K Root Clusters & Gnarled Dead Horror Trees!
  const loadScenery = async (url: string) => {
    try {
      const g = await loader.loadAsync(url);
      return g.scene;
    } catch {
      return null;
    }
  };
  const [
    pineProto,
    pondProto,
    coneProto,
    delinProto,
    outcropProto,
    logProto,
    barrelProto,
    binProto,
    rockFaceA,
    rockFaceB,
    boulderLarge,
    boulderMossA,
    boulderMossB,
    earthRootsA,
    earthRootsB,
    mossBankA,
    deadTreeA,
    deadTreeLarge,
    deadTreeMed,
  ] = await Promise.all([
    loadScenery('./models/scenery/pine.glb'),
    loadScenery('./models/scenery/ponderosa-mature.glb'),
    loadScenery('./models/scenery/cone.glb'),
    loadScenery('./models/scenery/delineator.glb'),
    loadScenery('./models/scenery/hill-outcrop.glb'),
    loadScenery('./models/scenery/fallen-log.glb'),
    loadScenery('./models/scenery/trash-barrel.glb'),
    loadScenery('./models/scenery/refuse-bin.glb'),
    loadScenery('./models/scenery/rock_face_a.glb'),
    loadScenery('./models/scenery/rock_face_b.glb'),
    loadScenery('./models/scenery/boulder_large.glb'),
    loadScenery('./models/scenery/boulder_mossy_a.glb'),
    loadScenery('./models/scenery/boulder_mossy_b.glb'),
    loadScenery('./models/scenery/earth_roots_a.glb'),
    loadScenery('./models/scenery/earth_roots_b.glb'),
    loadScenery('./models/scenery/moss_bank_a.glb'),
    loadScenery('./models/scenery/dead_tree_a.glb'),
    loadScenery('./models/scenery/dead_tree_large.glb'),
    loadScenery('./models/scenery/dead_tree_medium.glb'),
  ]);

  // Mood-tune all exterior rocks, roots & forest foliage so rain-soaked PNW woods look dark, wet & menacing!
  tuneMoodyScenery(pineProto, 0.56, 0.72, 0.42);
  tuneMoodyScenery(pondProto, 0.54, 0.74, 0.40);
  tuneMoodyScenery(outcropProto, 0.46, 0.50, 0.55);
  tuneMoodyScenery(rockFaceA, 0.50, 0.48, 0.58);
  tuneMoodyScenery(rockFaceB, 0.50, 0.48, 0.58);
  tuneMoodyScenery(boulderLarge, 0.52, 0.50, 0.56);
  tuneMoodyScenery(boulderMossA, 0.50, 0.54, 0.48);
  tuneMoodyScenery(boulderMossB, 0.50, 0.54, 0.48);
  tuneMoodyScenery(earthRootsA, 0.58, 0.68, 0.44);
  tuneMoodyScenery(earthRootsB, 0.58, 0.68, 0.44);
  tuneMoodyScenery(mossBankA, 0.52, 0.78, 0.36);
  tuneMoodyScenery(logProto, 0.54, 0.64, 0.44);
  tuneMoodyScenery(deadTreeA, 0.52, 0.66, 0.44);
  tuneMoodyScenery(deadTreeLarge, 0.50, 0.68, 0.42);
  tuneMoodyScenery(deadTreeMed, 0.50, 0.68, 0.42);

  const placeClone = (
    proto: THREE.Object3D | null,
    x: number,
    y: number,
    z: number,
    scale: number,
    yaw = 0,
    tiltX = 0,
    tiltZ = 0,
  ) => {
    if (!proto) return;
    const c = proto.clone(true);
    c.position.set(x, y, z);
    c.scale.setScalar(scale);
    c.rotation.set(tiltX, yaw, tiltZ);
    group.add(c);
  };

  // A. Towering Wet Mossy Cliff Wall lining the highway embankment right behind the guardrail (z = -7.0 .. -10.4)
  const cliffRockA = rockFaceA ?? outcropProto;
  const cliffRockB = rockFaceB ?? outcropProto;
  const cliffPlacements: Array<[THREE.Object3D | null, number, number, number, number]> = [
    [cliffRockA, -18.5, -9.4, 1.35, 0.25],
    [cliffRockB, -12.6, -8.8, 1.55, 1.45],
    [outcropProto, -7.8, -8.2, 1.65, 2.20],
    [cliffRockA, -3.4, -11.4, 1.05, -0.55],
    [outcropProto, 0.2, -9.8, 1.45, 1.15],
    [cliffRockB, 3.8, -9.6, 1.32, 0.65],
    [outcropProto, 8.6, -8.4, 1.75, 2.80],
    [cliffRockA, 14.5, -9.2, 1.42, 0.90],
    [cliffRockB, 21.0, -9.5, 1.60, 3.60],
    // Rear alley cliff ledges framing the prowler approach
    [cliffRockB, -6.2, 7.6, 1.40, 2.80],
    [outcropProto, -2.6, 8.2, 1.45, 0.85],
    [cliffRockB, 4.8, 7.8, 1.45, 3.40],
  ];
  for (const [proto, rx, rz, sc, yaw] of cliffPlacements) {
    placeClone(proto, rx, embankmentHeight(rx, rz) - 0.55, rz, sc, yaw);
  }

  // B. Foreground Mossy Boulders, 1K Earth Root Clusters & Moss Mounds anchoring the ditch & tree bases!
  const groundDressings: Array<[THREE.Object3D | null, number, number, number, number]> = [
    [earthRootsA ?? boulderLarge, -5.2, -7.4, 1.05, 0.45],
    [earthRootsB ?? mossBankA, -0.8, -7.6, 1.35, 1.80],
    [earthRootsA ?? boulderLarge, 4.6, -7.5, 1.10, -0.60],
    [earthRootsB ?? mossBankA, 10.2, -7.3, 1.25, 2.40],
    [boulderMossA ?? boulderLarge, -9.4, -7.1, 0.72, 0.95],
    [boulderMossB ?? boulderLarge, -3.4, -6.9, 0.65, 2.15],
    [boulderLarge ?? outcropProto, 1.8, -7.0, 1.05, 1.15],
    [boulderMossA ?? boulderLarge, 6.2, -7.1, 0.78, 3.20],
    [mossBankA, -1.8, -6.6, 1.65, 0.30],
    [mossBankA, 2.8, -6.5, 1.55, 2.10],
    [mossBankA, -6.2, -6.7, 1.45, 1.20],
    [logProto, -8.8, -6.9, 1.35, 0.32],
    [deadTreeA ?? logProto, 7.6, -7.1, 1.15, -0.45],
    [logProto, 4.2, 6.4, 1.15, 0.85],
    [earthRootsA ?? boulderLarge, -3.4, 6.6, 0.95, 2.95],
    [boulderMossB ?? boulderLarge, 3.4, 6.8, 0.72, 1.55],
  ];
  for (const [proto, dx, dz, sc, yaw] of groundDressings) {
    placeClone(proto, dx, embankmentHeight(dx, dz) - 0.16, dz, sc, yaw);
  }

  // C. Dense 3-Tier Pacific Northwest Coastal Forest Wall (EVERY trunk sunk deep into embankmentHeight(x,z)!)
  const frontTrees: Array<[number, number, number, boolean]> = [
    // Tier 1: Front embankment treeline (z = -8.6..-11.2) anchored in boulders & root clusters!
    [-19.5, -9.6, 6.2, true], [-14.2, -9.4, 6.8, false], [-9.4, -9.2, 5.8, true],
    [-5.0, -9.5, 6.4, false], [-2.2, -9.4, 6.2, false], [0.4, -10.2, 6.8, true], [2.8, -9.4, 6.2, false],
    [6.6, -9.6, 6.5, true], [11.0, -9.3, 6.9, false], [15.4, -9.8, 6.1, true],
    [20.2, -9.6, 6.7, false], [-24.5, -10.2, 7.0, false], [25.0, -10.4, 6.8, true],
    // Tier 2: Dense mid-slope towering forest filling every sightline gap (z = -12.6..-16.2)
    [-21.5, -13.6, 7.8, false], [-16.4, -13.2, 7.4, true], [-11.8, -14.0, 8.2, false],
    [-7.2, -13.1, 7.6, true], [-3.2, -13.8, 8.4, false], [0.8, -13.4, 7.9, true],
    [4.6, -14.2, 8.3, false], [8.8, -13.5, 7.7, true], [13.2, -14.1, 8.5, false],
    [17.8, -13.6, 7.8, true], [22.6, -14.4, 8.4, false],
    // Tier 3: Towering dark silhouette ridgeline framing lightning flashes (z = -18.0..-23.0)
    [-18.0, -19.5, 9.6, true], [-10.0, -19.2, 10.2, false], [-2.5, -20.0, 9.8, true],
    [4.5, -19.4, 10.4, false], [12.0, -20.2, 9.8, true], [19.5, -19.6, 10.2, false],
  ];
  for (let i = 0; i < frontTrees.length; i++) {
    const [tx, tz, sc, usePine] = frontTrees[i];
    const ty = embankmentHeight(tx, tz) - 0.55;
    placeClone(usePine ? pineProto : pondProto, tx, ty, tz, sc, i * 1.37, 0.02 * Math.sin(i), 0.02 * Math.cos(i));
    // Anchor foreground Tier 1 trunks with moss/root collars so base silhouette is 100% grounded!
    if (tz > -11.5 && i % 2 === 0) {
      placeClone(mossBankA ?? boulderLarge, tx + 0.25, embankmentHeight(tx, tz) - 0.12, tz + 0.35, 1.35, i * 0.9);
    }
  }

  // D. Twisted Gnarled Dead Horror Trees leaning ominously out of the hillside into the coastal fog!
  const deadTreeSpots: Array<[THREE.Object3D | null, number, number, number, number]> = [
    [deadTreeMed, -4.1, -8.4, 0.92, 0.65],
    [deadTreeLarge, 4.9, -10.2, 0.88, -1.15],
    [deadTreeMed, 13.4, -8.8, 0.95, 2.25],
    [deadTreeLarge, -12.8, -10.6, 0.90, 0.30],
    // Rear alley gnarled silhouettes visible on CAM-02 & barred rear door!
    [deadTreeMed, -4.4, 7.2, 0.84, 1.95],
    [deadTreeLarge, 3.8, 8.6, 0.82, -0.75],
  ];
  for (const [proto, dx, dz, sc, yaw] of deadTreeSpots) {
    placeClone(proto, dx, embankmentHeight(dx, dz) - 0.42, dz, sc, yaw);
  }

  // E. Dense Grounded Rear Alley Pine Wall (framing CAM-02 & Rear Door Peephole!)
  const rearTrees: Array<[number, number, number, boolean]> = [
    [-10.2, 8.4, 6.0, true], [-6.8, 8.0, 6.4, false], [-3.2, 9.2, 6.8, true],
    [0.6, 9.8, 7.0, false], [3.6, 9.0, 6.5, true], [7.2, 8.6, 6.6, false],
    [10.8, 9.4, 6.2, true], [-8.4, 13.0, 7.8, false], [-2.0, 13.8, 8.2, true],
    [4.4, 13.4, 8.0, false], [9.2, 13.6, 7.6, true],
  ];
  for (let i = 0; i < rearTrees.length; i++) {
    const [tx, tz, sc, usePine] = rearTrees[i];
    placeClone(usePine ? pineProto : pondProto, tx, embankmentHeight(tx, tz) - 0.55, tz, sc, i * 1.61);
  }

  // Weathered 2K toll-plaza utility drums & refuse bin grounding Booth 9 exterior & rear alley!
  placeClone(barrelProto, -2.15, -0.02, 1.72, 1.0, 0.7);
  placeClone(barrelProto, 3.15, -0.02, -4.52, 1.0, 2.1);
  placeClone(binProto, 2.35, -0.02, 1.95, 0.95, -0.45);

  // Reflective 2K traffic cones & highway delineators along toll apron
  for (const [cx, cz] of [
    [4.4, -1.15], [6.2, -1.15], [8.0, -1.15],
    [-4.6, -1.15], [-6.8, -1.15],
    [3.8, -4.05], [-4.2, -4.05],
  ]) {
    placeClone(coneProto, cx, -0.02, cz, 0.42, cx);
  }
  for (let dx = -14; dx <= 20; dx += 4.5) {
    if (Math.abs(dx) < 4.5) continue;
    placeClone(delinProto, dx, -0.02, -4.25, 0.85, 0);
  }

  // Distant coastal red radio tower blinking high above the dark mountain pine ridge!
  const towerPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.15, 22, 8),
    new THREE.MeshBasicMaterial({ color: 0x090d12 }),
  );
  towerPole.position.set(14, 11.5, -28);
  group.add(towerPole);
  const towerBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.16, 0.08) }),
  );
  towerBeacon.position.set(14, 22.4, -28);
  group.add(towerBeacon);

  // Single lightning flash DirectionalLight (intensity === 0 normally -> skipped cleanly by dark-light-skip!)
  const stormFlashLight = new THREE.DirectionalLight(0x88b4ff, 0.0);
  stormFlashLight.position.set(8, 16, -20);
  group.add(stormFlashLight);

  let lastLaneMode: 'open' | 'stop' | 'closed' = 'open';

  return {
    group,
    gateArmPivot,
    shutterMesh,
    sideShutterLeftMesh,
    sideShutterRightMesh,
    laneSignMat,
    setLaneSign(mode) {
      if (mode === lastLaneMode) return;
      lastLaneMode = mode;
      laneSignMat.map = mode === 'open' ? signTexOpen : mode === 'stop' ? signTexStop : signTexClosed;
      laneSignMat.needsUpdate = true;
    },
    update({ time, gateAngle, shutterPos, lightning, carX, carLightsOn }) {
      roadUniforms.uTime.value = time;
      roadUniforms.uCarX.value = carX;
      roadUniforms.uCarLights.value = carLightsOn ? 1.0 : 0.0;
      roadUniforms.uLightning.value = lightning;
      skyDome.uniforms.uTime.value = time;
      skyDome.uniforms.uLightning.value = lightning;

      gateArmPivot.rotation.x = gateAngle;

      // Synchronized 3-window lockdown drop with subtle mechanical stagger across front, left & right steel panels
      const pFront = THREE.MathUtils.clamp(shutterPos, 0, 1);
      const pLeft = THREE.MathUtils.clamp((shutterPos - 0.06) / 0.94, 0, 1);
      const pRight = THREE.MathUtils.clamp((shutterPos - 0.10) / 0.90, 0, 1);
      shutterMesh.visible = pFront > 0.012;
      shutterMesh.position.y = THREE.MathUtils.lerp(2.74, 1.54, pFront);
      sideShutterLeftMesh.visible = pLeft > 0.012;
      sideShutterLeftMesh.position.y = THREE.MathUtils.lerp(2.74, 1.54, pLeft);
      sideShutterRightMesh.visible = pRight > 0.012;
      sideShutterRightMesh.position.y = THREE.MathUtils.lerp(2.74, 1.54, pRight);

      towerBeacon.visible = Math.sin(time * 2.4) > 0.25;
      stormFlashLight.intensity = lightning * 5.8;
    },
  };
}
