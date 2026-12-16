import * as THREE from 'three';
import type { VehicleModelId } from '../sim/types.ts';
import { getCanvas2d } from './canvas-utils.ts';
import type { SteeringWheelRigSpec } from './driver-seating.ts';

/**
 * Three.js Layer Architecture for BOOTH 9:
 *   Layer 0: Main reality (visible to player eye, approach cam, rear CCTV, convex mirror)
 *   Layer 1: Normal-only meshes (hidden from Convex Mirror when mirrorAnomaly === 'empty_seat' or 'neck_tilt')
 *   Layer 2: Mirror-only horror meshes (ONLY visible inside the live Exterior Convex Mirror)
 *   Layer 3: Dedicated GPU Thermal FLIR proxies (rendered ONLY by the Overhead Thermal Camera)
 */
export const LAYER_MAIN = 0;
export const LAYER_HIDE_IN_MIRROR = 1;
export const LAYER_MIRROR_ONLY = 2;
export const LAYER_THERMAL = 3;

export interface VehicleCabinSpec {
  head: [number, number, number, number, number];
  tail: [number, number, number, number, number];
  driverX: number;
  seatZ: number;
  backZ: number;
  roofY: number;
  targetHeadTopY: number;
  driverScale: number;
  seatBackRecline: number;
  wheel: SteeringWheelRigSpec;
  stopX: number;
  plateFrontY: number;
  plateFrontZ: number;
  plateRearY: number;
  plateRearZ: number;
  wiperY: number;
  wiperZ: number;
  wiperPitch: number;
  shadowWidth: number;
  shadowLength: number;
  hasNativeOptics?: boolean;
  hasLightbar?: boolean;
  lightbarY?: number;
  lightbarZ?: number;
}

export const VEHICLE_SPECS: Record<VehicleModelId, VehicleCabinSpec> = {
  sedan: {
    head: [0.585, 0.681, 2.293, 0.38, 0.21],
    tail: [0.65, 0.71, -2.373, 0.29, 0.18],
    driverX: 0.40, seatZ: -0.04, backZ: -0.78,
    roofY: 1.35, targetHeadTopY: 1.19, driverScale: 0.85, seatBackRecline: 0.18, stopX: 0.12,
    wheel: { pos: [0.40, 0.77, 0.34], radius: 0.160, tilt: 0.44 },
    plateFrontY: 0.44, plateFrontZ: 2.52, plateRearY: 0.56, plateRearZ: -2.52,
    wiperY: 0.83, wiperZ: 1.04, wiperPitch: -0.82, shadowWidth: 2.35, shadowLength: 5.55,
  },
  wagon: {
    head: [0.60, 0.677, 2.209, 0.38, 0.22],
    tail: [0.65, 0.71, -2.364, 0.29, 0.18],
    driverX: 0.40, seatZ: -0.04, backZ: -0.80,
    roofY: 1.35, targetHeadTopY: 1.19, driverScale: 0.85, seatBackRecline: 0.18, stopX: 0.12,
    wheel: { pos: [0.40, 0.78, 0.35], radius: 0.160, tilt: 0.44 },
    plateFrontY: 0.44, plateFrontZ: 2.53, plateRearY: 0.56, plateRearZ: -2.53,
    wiperY: 0.83, wiperZ: 1.04, wiperPitch: -0.82, shadowWidth: 2.35, shadowLength: 5.55,
  },
  hatch: {
    head: [0.58, 0.64, 2.003, 0.27, 0.22],
    tail: [0.61, 0.758, -2.052, 0.29, 0.16],
    driverX: 0.38, seatZ: 0.03, backZ: -0.74,
    roofY: 1.32, targetHeadTopY: 1.17, driverScale: 0.83, seatBackRecline: 0.17, stopX: 0.19,
    wheel: { pos: [0.38, 0.74, 0.39], radius: 0.155, tilt: 0.44 },
    plateFrontY: 0.40, plateFrontZ: 2.18, plateRearY: 0.54, plateRearZ: -2.18,
    wiperY: 0.81, wiperZ: 0.92, wiperPitch: -0.76, shadowWidth: 2.15, shadowLength: 4.85,
  },
  pickup: {
    head: [0.621, 0.66, 2.057, 0.32, 0.27],
    tail: [0.648, 0.672, -2.214, 0.17, 0.20],
    driverX: 0.36, seatZ: -0.07, backZ: -1.10,
    roofY: 1.29, targetHeadTopY: 1.15, driverScale: 0.82, seatBackRecline: 0.14, stopX: 0.09,
    wheel: { pos: [0.36, 0.78, 0.31], radius: 0.155, tilt: 0.46 },
    plateFrontY: 0.42, plateFrontZ: 2.38, plateRearY: 0.50, plateRearZ: -2.38,
    wiperY: 0.81, wiperZ: 0.96, wiperPitch: -0.62, shadowWidth: 2.32, shadowLength: 5.25,
  },
  van: {
    head: [0.665, 0.972, 2.405, 0.34, 0.19],
    tail: [0.755, 0.959, -2.422, 0.26, 0.23],
    driverX: 0.46, seatZ: 1.00, backZ: -0.68,
    roofY: 1.93, targetHeadTopY: 1.69, driverScale: 0.90, seatBackRecline: 0.12, stopX: 1.16,
    wheel: { pos: [0.44, 1.18, 1.38], radius: 0.170, tilt: 0.56 },
    plateFrontY: 0.54, plateFrontZ: 2.48, plateRearY: 0.62, plateRearZ: -2.48,
    wiperY: 1.21, wiperZ: 1.96, wiperPitch: -0.48, shadowWidth: 2.55, shadowLength: 5.65,
  },
  police: {
    head: [0.585, 0.681, 2.257, 0.38, 0.21],
    tail: [0.65, 0.71, -2.410, 0.29, 0.18],
    driverX: 0.40, seatZ: -0.05, backZ: -0.78,
    roofY: 1.35, targetHeadTopY: 1.19, driverScale: 0.85, seatBackRecline: 0.18, stopX: 0.11,
    wheel: { pos: [0.40, 0.77, 0.33], radius: 0.160, tilt: 0.44 },
    plateFrontY: 0.44, plateFrontZ: 2.56, plateRearY: 0.56, plateRearZ: -2.56,
    wiperY: 0.83, wiperZ: 1.04, wiperPitch: -0.82, shadowWidth: 2.38, shadowLength: 5.60,
    hasLightbar: true, lightbarY: 1.48, lightbarZ: -0.22,
  },
  taxi: {
    head: [0.722, 1.004, 2.566, 0.38, 0.28],
    tail: [0.831, 0.97, -2.526, 0.19, 0.16],
    driverX: 0.40, seatZ: 0.22, backZ: -0.86,
    roofY: 1.73, targetHeadTopY: 1.48, driverScale: 0.88, seatBackRecline: 0.16, stopX: 0.38,
    wheel: { pos: [0.38, 1.03, 0.60], radius: 0.170, tilt: 0.45 },
    plateFrontY: 0.48, plateFrontZ: 2.68, plateRearY: 0.58, plateRearZ: -2.68,
    wiperY: 1.09, wiperZ: 1.24, wiperPitch: -0.72, shadowWidth: 2.55, shadowLength: 5.85,
  },
  ambulance: {
    head: [0.665, 0.962, 2.467, 0.34, 0.19],
    tail: [0.753, 0.945, -2.365, 0.26, 0.23],
    driverX: 0.46, seatZ: 1.06, backZ: -0.72,
    roofY: 2.23, targetHeadTopY: 1.69, driverScale: 0.90, seatBackRecline: 0.12, stopX: 1.22,
    wheel: { pos: [0.44, 1.18, 1.44], radius: 0.170, tilt: 0.56 },
    plateFrontY: 0.54, plateFrontZ: 2.54, plateRearY: 0.62, plateRearZ: -2.54,
    wiperY: 1.21, wiperZ: 2.00, wiperPitch: -0.48, shadowWidth: 2.65, shadowLength: 5.85,
    hasLightbar: true, lightbarY: 2.20, lightbarZ: 1.12,
  },
  coupe: {
    head: [0.66, 0.64, 2.20, 0.34, 0.16],
    tail: [0.66, 0.72, -2.20, 0.34, 0.14],
    driverX: 0.38, seatZ: -0.23, backZ: -0.78,
    roofY: 1.24, targetHeadTopY: 1.08, driverScale: 0.82, seatBackRecline: 0.24, stopX: -0.07,
    wheel: { pos: [0.36, 0.72, 0.16], radius: 0.150, tilt: 0.38 },
    plateFrontY: 0.38, plateFrontZ: 2.29, plateRearY: 0.56, plateRearZ: -2.26,
    wiperY: 0.77, wiperZ: 0.94, wiperPitch: -0.94, shadowWidth: 2.45, shadowLength: 5.25,
    hasNativeOptics: true,
  },
  suv: {
    head: [0.74, 0.88, 2.34, 0.36, 0.18],
    tail: [0.74, 0.96, -2.35, 0.36, 0.18],
    driverX: 0.42, seatZ: 0.04, backZ: -0.78,
    roofY: 1.89, targetHeadTopY: 1.49, driverScale: 0.87, seatBackRecline: 0.17, stopX: 0.20,
    wheel: { pos: [0.40, 1.04, 0.42], radius: 0.170, tilt: 0.44 },
    plateFrontY: 0.46, plateFrontZ: 2.44, plateRearY: 0.68, plateRearZ: -2.44,
    wiperY: 1.16, wiperZ: 1.16, wiperPitch: -0.76, shadowWidth: 2.62, shadowLength: 5.55,
    hasNativeOptics: true,
  },
};

export function getVehicleStopX(vehicle: VehicleModelId): number {
  return VEHICLE_SPECS[vehicle].stopX;
}

export function makeThermalMaterial(heat: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uHeat: { value: heat },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uHeat;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      vec3 ironbow(float t) {
        t = clamp(t, 0.0, 1.0);
        vec3 c0 = vec3(0.02, 0.03, 0.14);
        vec3 c1 = vec3(0.18, 0.06, 0.42);
        vec3 c2 = vec3(0.72, 0.10, 0.28);
        vec3 c3 = vec3(0.98, 0.54, 0.06);
        vec3 c4 = vec3(1.00, 0.96, 0.72);
        vec3 c5 = vec3(1.00, 1.00, 1.00);
        if (t < 0.22) return mix(c0, c1, t / 0.22);
        if (t < 0.48) return mix(c1, c2, (t - 0.22) / 0.26);
        if (t < 0.74) return mix(c2, c3, (t - 0.48) / 0.26);
        if (t < 0.92) return mix(c3, c4, (t - 0.74) / 0.18);
        return mix(c4, c5, (t - 0.92) / 0.08);
      }

      void main() {
        float rim = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float pulse = sin(uTime * 3.5) * 0.025 * step(0.85, uHeat);
        float temp = clamp(uHeat * (0.76 + 0.28 * rim) + pulse, 0.02, 1.0);
        gl_FragColor = vec4(ironbow(temp), 1.0);
      }
    `,
  });
}

export function makeLicensePlateTexture(plateText: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = getCanvas2d(c);
  if (plateText === 'NO-PLATE') {
    ctx.fillStyle = '#0c0d0e';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#222426';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 240, 112);
  } else {
    ctx.fillStyle = '#ddd8c4';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#1b3d6e';
    ctx.fillRect(0, 0, 256, 26);
    ctx.fillStyle = '#e8e4d8';
    ctx.font = '700 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PACIFIC COAST', 128, 19);
    ctx.fillStyle = '#14253e';
    ctx.font = '900 54px "Courier New", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(plateText, 128, 80);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function setObjectLayerRecursive(root: THREE.Object3D, layer: number, only = true): void {
  root.traverse((o) => {
    if (only) {
      o.layers.set(layer);
    } else {
      o.layers.enable(layer);
    }
  });
}

export function prepSkinnedMeshes(root: THREE.Object3D, disableCull = true): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      if (disableCull) o.frustumCulled = false;
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
}

export function createCabinDashboardKit(): { group: THREE.Group; gaugeMat: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = getCanvas2d(c);
  ctx.fillStyle = '#070a09';
  ctx.fillRect(0, 0, 256, 96);
  for (const [cx, r, col] of [[68, 32, '#4effa4'], [148, 30, '#4effa4'], [214, 18, '#ffae42']] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, 50, r, Math.PI * 0.78, Math.PI * 2.22);
    ctx.stroke();
    ctx.strokeStyle = '#ff6038';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, 50);
    ctx.lineTo(cx - r * 0.45, 50 - r * 0.52);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  const dashMat = new THREE.MeshStandardMaterial({ color: 0x111417, roughness: 0.82, metalness: 0.10 });
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.095, 0.03), dashMat);
  bezel.position.set(0, 0, 0.015);
  const gaugeMat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.4, 1.4, 1.4) });
  const gauges = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.075), gaugeMat);
  gauges.position.set(0, 0, -0.002);
  gauges.rotation.y = Math.PI;

  const mirrorStem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 6), dashMat);
  mirrorStem.position.set(-0.34, 0.32, -0.02);
  const mirrorBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.02), dashMat);
  mirrorBody.position.set(-0.34, 0.28, -0.02);

  group.add(bezel, gauges, mirrorStem, mirrorBody);
  return { group, gaugeMat };
}

export function createWindshieldWiperKit(): { group: THREE.Group; armL: THREE.Group; armR: THREE.Group } {
  const group = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x101316, roughness: 0.48, metalness: 0.65 });

  const makeArm = (x: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.33, 0.009), metalMat);
    arm.position.set(0, 0.165, 0.006);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.27, 0.011), metalMat);
    blade.position.set(0.010, 0.24, 0.002);
    pivot.add(arm, blade);
    return pivot;
  };

  const armL = makeArm(-0.32);
  const armR = makeArm(0.24);
  group.add(armL, armR);
  return { group, armL, armR };
}

export function enhanceVehiclePaintMaterial(
  material: THREE.MeshPhysicalMaterial,
  paintTimeUniform: { value: number },
): void {
  const prevCompile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'booth9-car-paint-v1';
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uPaintRainTime = paintTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPaintLocal;\nvarying vec3 vPaintNormalObj;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvPaintLocal = position;\nvPaintNormalObj = normalize(objectNormal);',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uPaintRainTime;
        varying vec3 vPaintLocal;
        varying vec3 vPaintNormalObj;
        float paintFlakeHash(vec3 p) {
          vec3 q = fract(p * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float paintViewDot = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
        float paintFlop = pow(max(1.0 - paintViewDot, 0.0), 2.5);
        diffuseColor.rgb *= mix(1.04, 0.68, paintFlop * 0.68);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float flakeFoot = length(fwidth(vPaintLocal * 360.0));
        float flakeFade = 1.0 - smoothstep(0.35, 1.6, flakeFoot);
        float flakeSparkle = smoothstep(0.76, 0.99, paintFlakeHash(floor(vPaintLocal * 360.0))) * flakeFade;
        float upFacing = smoothstep(0.25, 0.85, vPaintNormalObj.y);
        vec2 beadCell = floor(vPaintLocal.xz * 26.0);
        vec2 beadUv = fract(vPaintLocal.xz * 26.0) - 0.5;
        float beadSeed = paintFlakeHash(vec3(beadCell, 7.1));
        float beadMask = smoothstep(0.24, 0.07, length(beadUv)) * step(0.48, beadSeed) * upFacing;
        float wetPulse = 0.85 + 0.15 * sin(uPaintRainTime * 2.4 + beadSeed * 25.0);
        roughnessFactor = clamp(roughnessFactor - flakeSparkle * 0.055 - beadMask * 0.14 * wetPulse, 0.10, 1.0);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 paintHi = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        #ifdef USE_CLEARCOAT
          paintHi += (clearcoatSpecularDirect + clearcoatSpecularIndirect) * material.clearcoat;
        #endif
        float paintPeak = max(paintHi.r, max(paintHi.g, paintHi.b));
        if (paintPeak > 1.35) {
          float excess = paintPeak - 1.35;
          float retained = (1.35 + excess / (1.0 + excess / 1.15)) / paintPeak;
          reflectedLight.directSpecular *= retained;
          reflectedLight.indirectSpecular *= retained;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect *= retained;
            clearcoatSpecularIndirect *= retained;
          #endif
        }`,
      );
  };
  material.needsUpdate = true;
}

export function normalizeVehiclePrototypeMaterials(
  root: THREE.Object3D,
  id: VehicleModelId,
  paintTimeUniform: { value: number },
): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = false;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const nextMats = mats.map((raw) => {
      const m = raw as THREE.MeshStandardMaterial;
      if (!m || !m.name) return raw;
      if (m.name === 'Body' || m.name === 'Paint') {
        const baseCol = m.color ? m.color.clone() : new THREE.Color(0x444c54);
        if (id === 'police' || id === 'ambulance') {
          baseCol.multiplyScalar(0.72);
        }
        const phys = new THREE.MeshPhysicalMaterial({
          color: baseCol,
          map: m.map,
          normalMap: m.normalMap,
          roughnessMap: m.roughnessMap,
          metalnessMap: m.metalnessMap,
          roughness: 0.24,
          metalness: 0.46,
          clearcoat: 0.85,
          clearcoatRoughness: 0.16,
          envMapIntensity: 0.92,
        });
        phys.name = m.name;
        enhanceVehiclePaintMaterial(phys, paintTimeUniform);
        return phys;
      }
      if (m.name === 'Glass') {
        const glass = new THREE.MeshStandardMaterial({
          color: new THREE.Color(0x091118),
          roughness: 0.82,
          metalness: 0.0,
          transparent: true,
          opacity: 0.14,
          envMapIntensity: 0.20,
          depthWrite: false,
        });
        glass.name = 'Glass';
        return glass;
      }
      if (m.name === 'Headlight' || m.name === 'Lamps') {
        const lampM = m.clone();
        lampM.emissive = new THREE.Color(0xfff0cc);
        lampM.emissiveIntensity = m.name === 'Headlight' ? 4.8 : 2.2;
        return lampM;
      }
      if (m.name === 'Taillight' || m.name === 'BrakeLens') {
        const tailM = m.clone();
        tailM.emissive = new THREE.Color(0xff1808);
        tailM.emissiveIntensity = m.name === 'BrakeLens' ? 3.2 : 1.9;
        return tailM;
      }
      if (m.name === 'Tyre') {
        const tyreM = m.clone();
        tyreM.color.setHex(0x16181c);
        tyreM.roughness = 0.34;
        tyreM.metalness = 0.04;
        return tyreM;
      }
      return raw;
    });
    o.material = Array.isArray(o.material) ? nextMats : nextMats[0];
  });
}
