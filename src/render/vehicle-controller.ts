import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type {
  BreachPhase,
  DriverCastProfile,
  EncounterSpec,
  SideWindowSide,
  VehicleModelId,
} from '../sim/types.ts';
import {
  alignRigHeadToCar,
  cacheMonsterBarrierBones,
  type DriverSeatingController,
  poseCrouchedStowawayRig,
  poseMonsterAgainstBarrier,
  poseSleepingPassengerRig,
  selectGripStyle,
  setupDriverSeating,
  type SteeringWheelRigSpec,
  updateDriverSeatingMotion,
} from './driver-seating.ts';
import { createVehicleOpticsAssembly } from './vehicle-headlights.ts';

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
  /** Local +X = US LEFT DRIVER SIDE (maps to world +Z directly next to Booth 9 window!) */
  driverX: number;
  /** Local Z center of the driver-side front window opening */
  seatZ: number;
  /** Local Z of rear passenger bench / cargo front */
  backZ: number;
  /** Measured exterior roof Y of the vehicle GLB */
  roofY: number;
  /** Strictly roof-safe top-of-head crown target Y (always >= 14cm below roofY & framed inside side window!) */
  targetHeadTopY: number;
  /** Character rig body scale inside this cabin */
  driverScale: number;
  /** Natural backrest recline angle in radians for this vehicle's seat geometry */
  seatBackRecline: number;
  /** Measured native steering wheel center, radius, and tilt in carRoot local space */
  wheel: SteeringWheelRigSpec;
  /** Car world X stop coordinate so the driver window aligns dead-center in front of Booth 9! */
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

/**
 * Custom FLIR Ironbow Thermal Shader for the live Overhead Thermal Camera (Layer 3):
 *   heat ~ 0.05 -> icy cold dead blue-black (dead corpses / cold mimics / ice chest)
 *   heat ~ 0.35 -> cool indigo-purple (cold rain-soaked car chassis)
 *   heat ~ 0.65 -> warm engine red-orange
 *   heat ~ 0.92 -> living warm human gold-yellow
 *   heat ~ 1.00 -> scorching anomalous white-hot
 */
function makeThermalMaterial(heat: number): THREE.ShaderMaterial {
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

function makeLicensePlateTexture(plateText: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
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

function setObjectLayerRecursive(root: THREE.Object3D, layer: number, only = true): void {
  root.traverse((o) => {
    if (only) {
      o.layers.set(layer);
    } else {
      o.layers.enable(layer);
    }
  });
}

function prepSkinnedMeshes(root: THREE.Object3D, disableCull = true): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      if (disableCull) o.frustumCulled = false;
      o.castShadow = false;
      o.receiveShadow = true;
    }
  });
}

function findBoneByRegex(root: THREE.Object3D, re: RegExp): THREE.Bone | null {
  let found: THREE.Bone | null = null;
  root.traverse((o) => {
    if (!found && o instanceof THREE.Bone && re.test(o.name)) {
      found = o;
    }
  });
  return found;
}

function findObjectByRegex(root: THREE.Object3D, re: RegExp): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!found && re.test(o.name)) {
      found = o;
    }
  });
  return found;
}

/** Build glowing retro 1980s interior instrument cluster + dash binnacle + rearview mirror. */
function createCabinDashboardKit(): { group: THREE.Group; gaugeMat: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#070a09';
  ctx.fillRect(0, 0, 256, 96);
  // Warm emerald & amber analog speedometer/tachometer rings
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
  // Slim interior gauge bezel strictly tucked inside the cabin behind the steering wheel (zero hood clipping!)
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.095, 0.03), dashMat);
  bezel.position.set(0, 0, 0.015);
  const gaugeMat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.4, 1.4, 1.4) });
  const gauges = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.075), gaugeMat);
  gauges.position.set(0, 0, -0.002);
  gauges.rotation.y = Math.PI;

  // Interior hanging rearview mirror tucked cleanly under upper windshield header
  const mirrorStem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 6), dashMat);
  mirrorStem.position.set(-0.34, 0.32, -0.02);
  const mirrorBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.02), dashMat);
  mirrorBody.position.set(-0.34, 0.28, -0.02);

  group.add(bezel, gauges, mirrorStem, mirrorBody);
  return { group, gaugeMat };
}

/** Build animated 3D dual windshield wipers seated flush against every vehicle's windshield glass! */
function createWindshieldWiperKit(): { group: THREE.Group; armL: THREE.Group; armR: THREE.Group } {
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

/**
 * Coastline-grade automotive metallic-flake clearcoat + Fresnel paint flop + specular
 * highlight-knee clamp + procedural rain-beaded wet hood/roof sheen (chains cleanly with |bounce-light).
 */
function enhanceVehiclePaintMaterial(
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
        // Rich automotive Fresnel paint flop (deeper metallic tone at grazing angles)
        float paintViewDot = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
        float paintFlop = pow(max(1.0 - paintViewDot, 0.0), 2.5);
        diffuseColor.rgb *= mix(1.04, 0.68, paintFlop * 0.68);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Micro metallic flake sparkle + rain-beaded wet clearcoat sheen across upward hood/roof panels!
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
        // Soft specular highlight knee prevents blown-out white glare orbs on wet car clearcoat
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

export interface VehicleSystem {
  carRoot: THREE.Group;
  prowlerGroup: THREE.Group;
  frontBreachGroup: THREE.Group;
  sideBreachGroup: THREE.Group;
  jumpscareGroup: THREE.Group;
  loadEncounter: (enc: EncounterSpec) => void;
  clearEncounter: () => void;
  warmup: (
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
    onWarmupFeeds?: () => void,
  ) => void;
  getCabinFocusY: () => number;
  getDriverWindowLocalZ: () => number;
  getDriverLocalX: () => number;
  update: (params: {
    time: number;
    dt: number;
    carX: number;
    carPhase: 'idle' | 'approaching' | 'stopped' | 'departing_forward' | 'reversing_out';
    carVisible: boolean;
    carLightsOn: boolean;
    floodlightOn: boolean;
    breachPhase: BreachPhase;
    prowlerProgress: number;
    frontLungeProgress: number;
    sideBreachSide?: SideWindowSide;
    sideLungeProgress?: number;
    jumpscareActive: boolean;
    jumpscareOrigin: 'front' | 'rear';
    jumpscareTimer: number;
    camera: THREE.PerspectiveCamera;
  }) => { emergencyRed: number; emergencyBlue: number; headlightFactor: number };
}

export async function createVehicleSystem(
  scene: THREE.Scene,
  loader: GLTFLoader,
  laneZ: number,
  onAttachBounce?: (root: THREE.Object3D) => void,
): Promise<VehicleSystem> {
  loader.setMeshoptDecoder(MeshoptDecoder);

  const carRoot = new THREE.Group();
  carRoot.position.set(36, 0.02, laneZ);
  // Car travels from +X toward -X -> native +Z forward rotates by -PI/2 around Y!
  // Under R_y(-PI/2): (x, y, z) -> (-z, y, +x).
  // Therefore local +X (US LEFT DRIVER SIDE!) maps to world +Z (RIGHT NEXT TO BOOTH 9 SERVICE WINDOW)!
  carRoot.rotation.y = -Math.PI / 2;
  scene.add(carRoot);

  // Preload all 10 real vehicles (including sculpted coupe & Grand Cherokee SUV!) + 2K MakeHuman cast + horror rigs!
  const paintTimeUniform = { value: 0 };
  const vehicleModels = new Map<VehicleModelId, THREE.Group>();
  const modelIds: VehicleModelId[] = ['sedan', 'wagon', 'pickup', 'van', 'police', 'taxi', 'ambulance', 'hatch', 'coupe', 'suv'];

  const [civiliansGltf, characterGltf, animsGltf, hollowGltf, doctorGltf] = await Promise.all([
    loader.loadAsync('./models/civilians.glb'),
    loader.loadAsync('./models/character.glb'),
    loader.loadAsync('./models/character-ual2-anims.glb'),
    loader.loadAsync('./models/hollow_walker.glb'),
    loader.loadAsync('./models/doctor_visitor.glb'),
    ...modelIds.map(async (id) => {
      const gltf = await loader.loadAsync(`./models/traffic/${id}.glb`);
      const root = gltf.scene;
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
      vehicleModels.set(id, root);
    }),
  ]);

  // Extract clean MakeHuman 'man', 'woman', and 2K casual-suit 'suit' templates (aligned to DEF-* Driving_Loop!)
  const extractCivilianTemplate = (frame: 'man' | 'woman'): THREE.Object3D => {
    const found = civiliansGltf.scene.getObjectByName(frame) ?? civiliansGltf.scene;
    const tpl = cloneSkinned(found);
    tpl.traverse((part) => {
      part.name = part.name.replace(/^(man|woman)_/, '');
    });
    return tpl;
  };
  const manTemplate = extractCivilianTemplate('man');
  const womanTemplate = extractCivilianTemplate('woman');
  const suitTemplate = cloneSkinned(characterGltf.scene);

  const ualClips = new Map<string, THREE.AnimationClip>();
  for (const clip of animsGltf.animations) {
    ualClips.set(clip.name, clip);
  }
  const drivingClip = ualClips.get('Driving_Loop') ?? ualClips.get('Sitting_Idle_Loop') ?? null;
  const sittingClip = ualClips.get('Sitting_Idle_Loop') ?? drivingClip;

  const hollowClips = new Map<string, THREE.AnimationClip>();
  for (const clip of hollowGltf.animations) {
    hollowClips.set(clip.name, clip);
  }
  const doctorIdleClip = doctorGltf.animations[0] ?? null;

  /** Instantiate and style a high-fidelity MakeHuman driver or passenger */
  function buildMakeHumanRig(profile: DriverCastProfile, clip: THREE.AnimationClip | null): {
    rig: THREE.Object3D;
    mixer: THREE.AnimationMixer | null;
    headBone: THREE.Bone | null;
    neckBone: THREE.Bone | null;
    spineBone: THREE.Bone | null;
  } {
    const base =
      profile.cast === 'woman'
        ? womanTemplate
        : profile.cast === 'suit'
          ? suitTemplate
          : manTemplate;
    const rig = cloneSkinned(base);
    prepSkinnedMeshes(rig, true);

    rig.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
      const mat = o.material.clone();
      o.material = mat;

      if (o.name.startsWith('Hair_')) {
        o.visible = profile.hair !== 'none' && o.name === `Hair_${profile.hair}`;
        mat.color.setHex(profile.hairHex);
        mat.roughness = 0.72;
      } else if (mat.name === 'Complexion' || mat.name === 'Skin' || o.name === 'Head' || o.name === 'Hands') {
        mat.color.setHex(profile.skinHex);
        mat.roughness = 0.62;
      } else if (mat.name === 'Brows' || o.name === 'Eyebrows') {
        mat.color.setHex(profile.hairHex);
      } else if (mat.name === 'Iris' || o.name === 'Eyes') {
        if (profile.corruptedEyes) {
          mat.color.setHex(0x030305);
          mat.emissive = new THREE.Color(0x050202);
          mat.roughness = 0.08;
        }
      } else if (mat.name === 'Shirting' || o.name === 'Shirt') {
        mat.color.setHex(profile.shirtHex);
        mat.roughness = 0.78;
      } else if (mat.name === 'Denim' || o.name === 'Trousers') {
        mat.color.setHex(0x262c34);
      }
    });

    let mixer: THREE.AnimationMixer | null = null;
    if (clip) {
      mixer = new THREE.AnimationMixer(rig);
      const act = mixer.clipAction(clip);
      act.play();
      mixer.update(0.25);
    }

    const headBone = findBoneByRegex(rig, /^DEF-head$/i);
    const neckBone = findBoneByRegex(rig, /^DEF-neck$/i);
    const spineBone = findBoneByRegex(rig, /^DEF-spine\.?002$/i);
    return { rig, mixer, headBone, neckBone, spineBone };
  }

  /** Instantiate the CC BY 4.0 Doctor/Torturer weathered trenchcoat visitor (seated via driver-seating.ts IK) */
  function buildDoctorSeatedRig(profile: DriverCastProfile): {
    rig: THREE.Object3D;
    mixer: THREE.AnimationMixer | null;
    headBone: THREE.Bone | null;
    neckBone: THREE.Bone | null;
    crownRef: THREE.Object3D | null;
  } {
    const rig = cloneSkinned(doctorGltf.scene);
    prepSkinnedMeshes(rig, true);

    rig.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (m instanceof THREE.MeshStandardMaterial) {
          const c = m.clone();
          if (profile.corruptedEyes && c.name === 'Body') {
            c.color.multiply(new THREE.Color(0x9ca4a8));
          }
          c.roughness = Math.min(0.92, Math.max(0.32, c.roughness));
          if (Array.isArray(o.material)) o.material[i] = c;
          else o.material = c;
        }
      }
    });

    const headBone = findBoneByRegex(rig, /Head_/i) ?? findBoneByRegex(rig, /Head$/i);
    const neckBone = findBoneByRegex(rig, /Neck/i);
    const crownRef = findObjectByRegex(rig, /HeadTop_End/i);
    // Seated posture, level pelvis, footwell leg aiming, and 2-bone steering-wheel arm IK run in setupDriverSeating()
    void doctorIdleClip;
    return { rig, mixer: null, headBone, neckBone, crownRef };
  }

  /** Instantiate an animated CC BY 4.0 Hollow Walker horror creature */
  function buildHollowWalkerRig(clipName: 'Walking' | 'Running' | 'Skill_01', speed = 1.0): {
    rig: THREE.Object3D;
    mixer: THREE.AnimationMixer;
    action: THREE.AnimationAction | null;
    headBone: THREE.Bone | null;
    neckBone: THREE.Bone | null;
    crownRef: THREE.Object3D | null;
  } {
    const rig = cloneSkinned(hollowGltf.scene);
    prepSkinnedMeshes(rig, true);
    rig.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        const m = o.material.clone();
        // Strip embedded glossy roughness/metalness maps so organic horror hide reads gaunt & fleshy, not chrome!
        m.roughnessMap = null;
        m.metalnessMap = null;
        m.roughness = 0.84;
        m.metalness = 0.0;
        m.envMapIntensity = 0.26;
        m.color.setHex(0x6b6560);
        o.material = m;
      }
    });
    const mixer = new THREE.AnimationMixer(rig);
    const clip = hollowClips.get(clipName) ?? hollowGltf.animations[0] ?? null;
    let action: THREE.AnimationAction | null = null;
    if (clip) {
      action = mixer.clipAction(clip);
      action.timeScale = speed;
      action.play();
      mixer.update(0.1);
    }
    const headBone = findBoneByRegex(rig, /mixamorig:Head$/i) ?? findBoneByRegex(rig, /Head/i);
    const neckBone = findBoneByRegex(rig, /Neck/i);
    const crownRef = findObjectByRegex(rig, /HeadTop_End/i);
    return { rig, mixer, action, headBone, neckBone, crownRef };
  }

  /** Build a dark, tightly tucked fetal backseat Hollow Walker (zero limb clipping outside car glass!) */
  function buildCrouchedHollowStowaway(): {
    rig: THREE.Object3D;
    headBone: THREE.Bone | null;
    crownRef: THREE.Object3D | null;
  } {
    const rig = cloneSkinned(hollowGltf.scene);
    prepSkinnedMeshes(rig, true);
    rig.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        const m = o.material.clone();
        m.roughnessMap = null;
        m.metalnessMap = null;
        m.roughness = 0.94;
        m.metalness = 0.0;
        m.envMapIntensity = 0.14;
        // Deep shadowed charcoal-flesh hide stays hidden in ambient backseat dark until Floodlight hits!
        m.color.setHex(0x282524);
        o.material = m;
      }
    });
    // World/rig-space tucked fetal crouch keeping every bone & claw strictly within |x| <= 0.25m of rig center
    poseCrouchedStowawayRig(rig);

    const headBone = findBoneByRegex(rig, /mixamorig:?Head$/i) ?? findBoneByRegex(rig, /Head/i);
    const crownRef = findObjectByRegex(rig, /HeadTop_End/i);
    return { rig, headBone, crownRef };
  }

  // Persistent car sub-groups
  const chassisSlot = new THREE.Group();
  const interiorSlot = new THREE.Group();
  const mirrorOnlySlot = new THREE.Group();
  const thermalSlot = new THREE.Group();
  const plateSlot = new THREE.Group();
  carRoot.add(chassisSlot, interiorSlot, mirrorOnlySlot, thermalSlot, plateSlot);

  // ===========================================================================
  // ZERO-FREEZE PERMANENTLY VISIBLE SCENE-ROOT LIGHT CARRIER GROUPS!
  // Keeps NUM_POINT_LIGHTS & NUM_SPOT_LIGHTS strictly invariant for the entire
  // session (never toggling .visible on any Light or Light parent), eliminating
  // full-scene GLSL shader recompiles on car spawn, Deny, breach, or jumpscare!
  // ===========================================================================
  const carLightsGroup = new THREE.Group();
  carLightsGroup.position.copy(carRoot.position);
  carLightsGroup.quaternion.copy(carRoot.quaternion);
  scene.add(carLightsGroup);

  const prowlerLightsGroup = new THREE.Group();
  scene.add(prowlerLightsGroup);

  const jumpscareLightsGroup = new THREE.Group();
  scene.add(jumpscareLightsGroup);

  // Single disciplined forward headlight SpotLight + SpotTarget (inside permanent carLightsGroup!)
  // Paired with optical dual-exp lens halos, feathered 22m wet-road beam throw & soft fog cones!
  const headLight = new THREE.SpotLight(0xffeacc, 0.0, 28, Math.PI / 3.8, 0.85, 1.45);
  const headTarget = new THREE.Object3D();
  headTarget.position.set(0.0, 0.18, 16.0);
  headLight.target = headTarget;
  carLightsGroup.add(headLight, headTarget);

  // AAA Optical Headlights, Taillights, Ground Beam Projection, Contact Shadow & Soft Mist Cones!
  const optics = createVehicleOpticsAssembly();
  carRoot.add(optics.root);

  // Emergency Lightbar Flashing PointLights (live inside permanent carLightsGroup!)
  const emergRedLight = new THREE.PointLight(0xff1814, 0, 12, 1.7);
  const emergBlueLight = new THREE.PointLight(0x1a5aff, 0, 12, 1.7);
  const emergRedBulb = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.12, 0.18),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 0.15, 0.1) }),
  );
  const emergBlueBulb = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.12, 0.18),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.55, 3.8) }),
  );
  carLightsGroup.add(emergRedLight, emergBlueLight);
  carRoot.add(emergRedBulb, emergBlueBulb);

  // Compact localized Interior Dome Light (inside permanent carLightsGroup; Floodlight illuminates backseat!)
  const driverFaceLight = new THREE.PointLight(0xffe2bc, 0.0, 2.35, 1.85);
  carLightsGroup.add(driverFaceLight);

  // Reusable shared static geometries & 3D cabin/exterior detail kits (zero per-encounter GPU leaks!)
  // All 10 vehicle GLBs carry native US left-hand steering wheels, so no duplicate wheel mesh is overlaid.
  const sharedDashKit = createCabinDashboardKit();
  const sharedWiperKit = createWindshieldWiperKit();
  const sharedPlateGeo = new THREE.PlaneGeometry(0.42, 0.20);
  const sharedPlateBracketGeo = new THREE.BoxGeometry(0.45, 0.23, 0.018);
  const sharedPlateBracketMat = new THREE.MeshStandardMaterial({ color: 0x121518, roughness: 0.62, metalness: 0.45 });
  const sharedTagLampGeo = new THREE.BoxGeometry(0.18, 0.016, 0.024);
  const sharedTagLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.55, 1.1) });
  const sharedThermalHullGeo = new THREE.BoxGeometry(1.78, 0.92, 4.35);
  const sharedThermalEngineGeo = new THREE.BoxGeometry(1.12, 0.52, 0.96);
  const sharedThermalHeadGeo = new THREE.SphereGeometry(0.145, 12, 10);

  // Active encounter animation & disposal tracking
  let activeEncounter: EncounterSpec | null = null;
  let activeHeadlampMats: THREE.MeshStandardMaterial[] = [];
  let activeDriverSeating: DriverSeatingController | null = null;
  let activeSleepOverlay: ((time: number) => void) | null = null;
  let activeHeadOverrides: Array<{ bone: THREE.Bone; baseQuat: THREE.Quaternion; quat: THREE.Quaternion; animated: boolean }> = [];
  let activeMixers: THREE.AnimationMixer[] = [];
  let activeCrawlers: THREE.Object3D[] = [];
  let activeCrawlerMats: THREE.MeshStandardMaterial[] = [];
  let activeThermalMats: THREE.ShaderMaterial[] = [];
  let encounterDisposables: Array<{ dispose: () => void }> = [];

  // Rear-Alley Prowler Rig (barrier-clamped strictly outside z = 1.04 Rear Door!)
  const prowlerGroup = new THREE.Group();
  const prowler = buildHollowWalkerRig('Walking', 0.92);
  prowler.rig.scale.setScalar(1.04);
  const prowlerWalkAction = prowler.mixer.clipAction(hollowClips.get('Walking') ?? hollowGltf.animations[0]);
  prowlerWalkAction.play();
  const prowlerBarrierBones = cacheMonsterBarrierBones(prowler.rig);
  const prowlerRimLight = new THREE.PointLight(0xffb478, 0.0, 3.6, 1.65);
  prowlerRimLight.position.set(0.24, 1.66, 0.42);
  prowlerLightsGroup.add(prowlerRimLight);
  prowlerGroup.add(prowler.rig);
  prowlerGroup.visible = false;
  scene.add(prowlerGroup);
  onAttachBounce?.(prowlerGroup);

  // Front-Window Breach Rig (barrier-clamped strictly outside z = -0.95 glass / z = -0.87 shutter!)
  const frontBreachGroup = new THREE.Group();
  const frontBreach = buildHollowWalkerRig('Walking', 0.35);
  frontBreach.rig.scale.setScalar(1.04);
  const frontBarrierBones = cacheMonsterBarrierBones(frontBreach.rig);
  frontBreachGroup.add(frontBreach.rig);
  frontBreachGroup.visible = false;
  scene.add(frontBreachGroup);
  onAttachBounce?.(frontBreachGroup);

  // Side-Window Knocker Rig (barrier-clamped strictly outside x = +/-1.20 Left/Right glass!)
  const sideBreachGroup = new THREE.Group();
  const sideBreach = buildHollowWalkerRig('Walking', 0.30);
  sideBreach.rig.scale.setScalar(1.04);
  const sideBarrierBones = cacheMonsterBarrierBones(sideBreach.rig);
  sideBreachGroup.add(sideBreach.rig);
  sideBreachGroup.visible = false;
  scene.add(sideBreachGroup);
  onAttachBounce?.(sideBreachGroup);

  // Pre-allocated barrier IK scratch targets (zero per-frame heap allocations!)
  const barrierHandL = new THREE.Vector3();
  const barrierHandR = new THREE.Vector3();
  const BARRIER_NORM_REAR = new THREE.Vector3(0, 0, 1);
  const BARRIER_NORM_FRONT = new THREE.Vector3(0, 0, -1);
  const BARRIER_NORM_LEFT = new THREE.Vector3(-1, 0, 0);
  const BARRIER_NORM_RIGHT = new THREE.Vector3(1, 0, 0);

  // Visceral Close-Up Jumpscare Rig (Hollow Walker head & splayed claws DEAD-CENTER in lens!)
  const jumpscareGroup = new THREE.Group();
  const scareRig = cloneSkinned(hollowGltf.scene);
  prepSkinnedMeshes(scareRig, true);
  scareRig.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
      const m = o.material.clone();
      m.roughnessMap = null;
      m.metalnessMap = null;
      m.roughness = 0.82;
      m.metalness = 0.0;
      m.envMapIntensity = 0.24;
      m.color.setHex(0x706964);
      o.material = m;
    }
  });
  // Pose arms reaching outward around the frame edges while keeping gaunt horror face dead-center in lens!
  const sLArm = findBoneByRegex(scareRig, /LeftArm/i);
  const sRArm = findBoneByRegex(scareRig, /RightArm/i);
  const sLFore = findBoneByRegex(scareRig, /LeftForeArm/i);
  const sRFore = findBoneByRegex(scareRig, /RightForeArm/i);
  if (sLArm) { sLArm.rotation.x = 0.78; sLArm.rotation.z = -0.62; }
  if (sRArm) { sRArm.rotation.x = 0.78; sRArm.rotation.z = 0.62; }
  if (sLFore) sLFore.rotation.x = 0.42;
  if (sRFore) sRFore.rotation.x = 0.42;
  scareRig.scale.setScalar(1.0);
  scareRig.position.set(0.0, -1.46, 0.02);
  scareRig.rotation.y = 0; // Face (+Z) directly into camera lens!
  jumpscareGroup.add(scareRig);
  const scareLight = new THREE.PointLight(0xd2dcd6, 0.0, 2.6, 1.5);
  scareLight.position.set(0.0, -0.22, 0.42); // Horror under-lighting sculpting brow & jaw!
  const scareRim = new THREE.PointLight(0xd81814, 0.0, 2.8, 1.5);
  scareRim.position.set(-0.28, 0.18, 0.18);
  jumpscareLightsGroup.add(scareLight, scareRim);
  jumpscareGroup.visible = false;
  scene.add(jumpscareGroup);

  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpFwd = new THREE.Vector3();

  function clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      g.remove(g.children[0]);
    }
  }

  function disposeEncounterResources(): void {
    for (const d of encounterDisposables) {
      d.dispose();
    }
    encounterDisposables = [];
  }

  function trackClonedMaterials(root: THREE.Object3D): void {
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m) encounterDisposables.push(m);
      }
    });
  }

  function loadEncounter(enc: EncounterSpec): void {
    disposeEncounterResources();
    activeEncounter = enc;
    activeHeadlampMats = [];
    activeDriverSeating = null;
    activeSleepOverlay = null;
    activeHeadOverrides = [];
    activeMixers = [];
    activeCrawlers = [];
    activeCrawlerMats = [];
    activeThermalMats = [];

    clearGroup(chassisSlot);
    clearGroup(interiorSlot);
    clearGroup(mirrorOnlySlot);
    clearGroup(thermalSlot);
    clearGroup(plateSlot);

    const spec = VEHICLE_SPECS[enc.vehicle];
    const proto = vehicleModels.get(enc.vehicle);
    if (proto) {
      const carClone = proto.clone(true);
      carClone.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const nextMats = mats.map((raw) => {
          const mat = raw as THREE.MeshStandardMaterial;
          if (!mat || !mat.name) return raw;
          if ((mat.name === 'Body' || mat.name === 'Paint') && enc.vehicle !== 'police' && enc.vehicle !== 'ambulance') {
            const m = (mat as THREE.MeshPhysicalMaterial).clone();
            m.color.setHex(enc.paintHex);
            enhanceVehiclePaintMaterial(m, paintTimeUniform);
            encounterDisposables.push(m);
            return m;
          }
          if (mat.name === 'Headlight' || mat.name === 'Lamps') {
            const lm = mat.clone();
            encounterDisposables.push(lm);
            activeHeadlampMats.push(lm);
            return lm;
          }
          return raw;
        });
        o.material = Array.isArray(o.material) ? nextMats : nextMats[0];
      });
      chassisSlot.add(carClone);
      onAttachBounce?.(carClone);
    }

    // Configure single disciplined forward headlight SpotLight + AAA optical lens/beam/contact-shadow rig!
    const [hx, hy, hz] = spec.head;
    const [tx, ty, tz] = spec.tail;
    headLight.position.set(0, hy + 0.06, hz + 0.10);
    optics.configure({
      head: [hx, hy, hz],
      tail: [tx, ty, tz],
      hasNativeOptics: Boolean(spec.hasNativeOptics),
      shadowWidth: spec.shadowWidth,
      shadowLength: spec.shadowLength,
    });

    if (spec.hasLightbar && spec.lightbarY && spec.lightbarZ !== undefined) {
      emergRedLight.position.set(-0.34, spec.lightbarY + 0.14, spec.lightbarZ);
      emergBlueLight.position.set(0.34, spec.lightbarY + 0.14, spec.lightbarZ);
      emergRedBulb.position.set(-0.32, spec.lightbarY, spec.lightbarZ);
      emergBlueBulb.position.set(0.32, spec.lightbarY, spec.lightbarZ);
    }
    emergRedBulb.visible = enc.hasEmergencyLights;
    emergBlueBulb.visible = enc.hasEmergencyLights;

    // Position localized interior dome light per approved #7 cabin calibration
    // (paired with Glass.roughness = 0.82 so face, torso, and steering-wheel hands read cleanly without glare dots!)
    driverFaceLight.position.set(
      spec.driverX - 0.28,
      spec.targetHeadTopY - 0.18,
      spec.wheel.pos[2] - 0.08,
    );

    // Front & Rear Readable License Plates with 3D Recessed Bracket & Subtle Overhead Tag-Lamp Glow
    const plateTex = makeLicensePlateTexture(enc.actualPlate);
    const plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.35,
      metalness: 0.2,
      emissiveMap: plateTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.28,
    });
    encounterDisposables.push(plateTex, plateMat);
    const frontBracket = new THREE.Mesh(sharedPlateBracketGeo, sharedPlateBracketMat);
    frontBracket.position.set(0, spec.plateFrontY, spec.plateFrontZ - 0.011);
    const frontTagLamp = new THREE.Mesh(sharedTagLampGeo, sharedTagLampMat);
    frontTagLamp.position.set(0, spec.plateFrontY + 0.115, spec.plateFrontZ + 0.008);
    const frontPlate = new THREE.Mesh(sharedPlateGeo, plateMat);
    frontPlate.position.set(0, spec.plateFrontY, spec.plateFrontZ);
    plateSlot.add(frontBracket, frontTagLamp, frontPlate);

    const rearBracket = new THREE.Mesh(sharedPlateBracketGeo, sharedPlateBracketMat);
    rearBracket.position.set(0, spec.plateRearY, spec.plateRearZ + 0.011);
    const rearPlate = new THREE.Mesh(sharedPlateGeo, plateMat);
    rearPlate.position.set(0, spec.plateRearY, spec.plateRearZ);
    rearPlate.rotation.y = Math.PI;
    plateSlot.add(rearBracket, rearPlate);

    // Mount glowing interior gauges + rearview mirror tucked behind the native steering wheel & flush wipers!
    sharedDashKit.group.position.set(spec.wheel.pos[0], spec.wheel.pos[1] + 0.01, spec.wheel.pos[2] + 0.11);
    sharedWiperKit.group.position.set(0, spec.wiperY, spec.wiperZ);
    sharedWiperKit.group.rotation.x = spec.wiperPitch;
    interiorSlot.add(sharedDashKit.group, sharedWiperKit.group);

    // Mount High-Fidelity 2K Rigged Driver squarely inside US LEFT DRIVER SEAT (+spec.driverX -> Booth 9 window!)
    // Hips face straight forward, spine reclines naturally into the backrest, and 2-bone IK grips the native wheel!
    const isMimic = enc.driverType === 'mimic';
    const gripStyle = selectGripStyle(enc.driverCast.cast, isMimic, enc.vehicle);
    let driverRoot: THREE.Object3D;
    if (enc.driverCast.cast === 'doctor') {
      const doc = buildDoctorSeatedRig(enc.driverCast);
      driverRoot = doc.rig;
      driverRoot.scale.setScalar(spec.driverScale * 0.94);
      interiorSlot.add(driverRoot);
      activeDriverSeating = setupDriverSeating({
        carRoot,
        rig: driverRoot,
        cast: 'doctor',
        isMimic,
        gripStyle,
        driverX: spec.driverX,
        seatZ: spec.seatZ,
        targetHeadTopY: spec.targetHeadTopY,
        seatBackRecline: spec.seatBackRecline,
        wheel: spec.wheel,
        headRef: doc.headBone,
        crownHeightRef: doc.crownRef,
        crownOffset: doc.crownRef ? 0.06 : 0.26,
        isAnimated: false,
      });
    } else {
      const mh = buildMakeHumanRig(enc.driverCast, drivingClip);
      driverRoot = mh.rig;
      const castScaleMult = enc.driverCast.cast === 'woman' ? 0.97 : 1.0;
      driverRoot.scale.setScalar(spec.driverScale * castScaleMult);
      interiorSlot.add(driverRoot);
      activeDriverSeating = setupDriverSeating({
        carRoot,
        rig: driverRoot,
        cast: enc.driverCast.cast,
        isMimic,
        gripStyle,
        driverX: spec.driverX,
        seatZ: spec.seatZ,
        targetHeadTopY: spec.targetHeadTopY,
        seatBackRecline: spec.seatBackRecline,
        wheel: spec.wheel,
        headRef: mh.headBone,
        crownOffset: 0.165,
        isAnimated: Boolean(mh.mixer),
      });
      if (mh.mixer) activeMixers.push(mh.mixer);
    }

    trackClonedMaterials(driverRoot);
    onAttachBounce?.(driverRoot);

    if (enc.mirrorAnomaly === 'empty_seat' || enc.mirrorAnomaly === 'neck_tilt') {
      setObjectLayerRecursive(driverRoot, LAYER_HIDE_IN_MIRROR, true);
    }

    if (enc.driverCast.hasSleepingPassenger) {
      const fare = buildMakeHumanRig(
        {
          cast: 'man',
          hair: 'short02',
          shirtHex: 0x3b4856,
          skinHex: 0xe3bfa4,
          hairHex: 0x2b221c,
        },
        sittingClip,
      );
      fare.rig.scale.setScalar(spec.driverScale * 0.93);
      interiorSlot.add(fare.rig);
      const sleepPose = poseSleepingPassengerRig(
        fare.rig,
        -0.34,
        spec.targetHeadTopY - 0.08,
        spec.backZ,
      );
      activeSleepOverlay = sleepPose.applySleepOverlay;
      if (fare.mixer) activeMixers.push(fare.mixer);
      trackClonedMaterials(fare.rig);
      onAttachBounce?.(fare.rig);
    }

    if (enc.mirrorAnomaly === 'neck_tilt') {
      const mEnt = buildHollowWalkerRig('Skill_01', 0.35);
      mEnt.rig.scale.setScalar(spec.driverScale * 0.92);
      mEnt.rig.rotation.y = Math.PI / 2;
      mirrorOnlySlot.add(mEnt.rig);
      alignRigHeadToCar(
        mEnt.rig,
        spec.driverX,
        spec.targetHeadTopY,
        spec.seatZ,
        mEnt.headBone ?? mEnt.crownRef,
        0.04,
        mEnt.crownRef,
      );
      if (mEnt.headBone) {
        const skillClip = hollowClips.get('Skill_01') ?? hollowGltf.animations[0];
        const headName = mEnt.headBone.name;
        const mHeadAnim = Boolean(
          skillClip?.tracks.some((t) => t.name === `${headName}.quaternion`),
        );
        activeHeadOverrides.push({
          bone: mEnt.headBone,
          baseQuat: mEnt.headBone.quaternion.clone(),
          quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 1.18, 'YXZ')),
          animated: mHeadAnim,
        });
      }
      setObjectLayerRecursive(mEnt.rig, LAYER_MIRROR_ONLY, true);
      trackClonedMaterials(mEnt.rig);
      activeMixers.push(mEnt.mixer);
    } else if (enc.mirrorAnomaly === 'looming_shadow') {
      const mEnt = buildHollowWalkerRig('Skill_01', 0.4);
      mEnt.rig.scale.setScalar(spec.driverScale * 0.90);
      mEnt.rig.rotation.y = Math.PI / 2.2;
      mirrorOnlySlot.add(mEnt.rig);
      alignRigHeadToCar(mEnt.rig, 0.06, spec.targetHeadTopY - 0.02, spec.backZ + 0.18, mEnt.crownRef ?? mEnt.headBone, 0.04);
      setObjectLayerRecursive(mEnt.rig, LAYER_MIRROR_ONLY, true);
      trackClonedMaterials(mEnt.rig);
      activeMixers.push(mEnt.mixer);
    }

    if (enc.anomaly === 'backseat_stowaways' || enc.anomaly === 'final_mimic') {
      const offsets: Array<[number, number]> =
        enc.anomaly === 'backseat_stowaways'
          ? [[0.28, spec.backZ + 0.02], [0.0, spec.backZ + 0.06], [-0.28, spec.backZ + 0.00]]
          : [[0.06, spec.backZ + 0.04]];
      for (const [cx, cz] of offsets) {
        const cr = buildCrouchedHollowStowaway();
        cr.rig.scale.setScalar(spec.driverScale * 0.66);
        cr.rig.rotation.y = cx > 0.1 ? 0.14 : cx < -0.1 ? -0.14 : 0.05;
        interiorSlot.add(cr.rig);
        // Tucked deep in dark backseat shadow below headrests until Floodlight reveals them!
        alignRigHeadToCar(
          cr.rig,
          cx,
          spec.targetHeadTopY - 0.34,
          cz,
          cr.headBone ?? cr.crownRef,
          0.05,
          cr.crownRef,
        );
        cr.rig.userData.baseY = cr.rig.position.y;
        cr.rig.userData.maxRise = 0.27;
        cr.rig.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
            activeCrawlerMats.push(o.material);
          }
        });
        trackClonedMaterials(cr.rig);
        onAttachBounce?.(cr.rig);
        activeCrawlers.push(cr.rig);
      }
    }

    // Build REAL GPU Thermal Proxies on Layer 3 (pooled hull/engine/head geometries, disposed per-car mats!)
    const hullMat = makeThermalMaterial(0.28);
    const engineMat = makeThermalMaterial(0.66);
    activeThermalMats.push(hullMat, engineMat);
    encounterDisposables.push(hullMat, engineMat);

    const hullMesh = new THREE.Mesh(sharedThermalHullGeo, hullMat);
    hullMesh.position.set(0, 0.62, 0);
    hullMesh.layers.set(LAYER_THERMAL);
    thermalSlot.add(hullMesh);

    const engineMesh = new THREE.Mesh(sharedThermalEngineGeo, engineMat);
    engineMesh.position.set(0, 0.65, 1.55);
    engineMesh.layers.set(LAYER_THERMAL);
    thermalSlot.add(engineMesh);

    for (const t of enc.thermalTargets) {
      const tm = makeThermalMaterial(t.heat);
      activeThermalMats.push(tm);
      const geo =
        t.kind === 'icebox'
          ? new THREE.BoxGeometry(t.scale[0], t.scale[1], t.scale[2])
          : new THREE.CapsuleGeometry(t.scale[0] * 0.45, t.scale[1] * 0.48, 8, 12);
      encounterDisposables.push(tm, geo);
      const body = new THREE.Mesh(geo, tm);
      body.position.set(t.x, t.y + 0.36, t.z);
      body.layers.set(LAYER_THERMAL);
      thermalSlot.add(body);

      if (t.kind === 'human' || t.kind === 'crawler') {
        const head = new THREE.Mesh(sharedThermalHeadGeo, tm);
        head.position.set(t.x, t.y + 0.36 + t.scale[1] * 0.45, t.z);
        head.layers.set(LAYER_THERMAL);
        thermalSlot.add(head);
      }
    }
  }

  function clearEncounter(): void {
    disposeEncounterResources();
    activeEncounter = null;
    activeHeadlampMats = [];
    activeDriverSeating = null;
    activeSleepOverlay = null;
    activeMixers = [];
    activeHeadOverrides = [];
    activeCrawlers = [];
    activeThermalMats = [];
    clearGroup(chassisSlot);
    clearGroup(interiorSlot);
    clearGroup(mirrorOnlySlot);
    clearGroup(thermalSlot);
    clearGroup(plateSlot);
  }

  /**
   * Boot-time complete shader & texture pre-warm: temporarily reveals all breach rigs
   * (prowler, front breach, jumpscare) and car slots, compiles every GLSL program across
   * main camera + CRT channels + Convex Mirror, then restores hidden state so the first
   * Deny -> Monster attack triggers ZERO GLSL compilation stalls!
   */
  function warmup(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    rootScene: THREE.Scene,
    onWarmupFeeds?: () => void,
  ): void {
    // Pre-upload every preloaded KTX2 & WEBP GPU texture across all vehicles, civilians, suit & monsters upfront!
    const uploadedTex = new Set<THREE.Texture>();
    const uploadFromRoot = (root: THREE.Object3D) => {
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const mat of mats) {
          if (!mat) continue;
          const m = mat as unknown as Record<string, unknown>;
          for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'lightMap']) {
            const tex = m[key];
            if (tex instanceof THREE.Texture && !uploadedTex.has(tex)) {
              uploadedTex.add(tex);
              renderer.initTexture(tex);
            }
          }
        }
      });
    };
    uploadFromRoot(rootScene);
    for (const proto of vehicleModels.values()) uploadFromRoot(proto);
    uploadFromRoot(civiliansGltf.scene);
    uploadFromRoot(characterGltf.scene);
    uploadFromRoot(hollowGltf.scene);
    uploadFromRoot(doctorGltf.scene);

    const prevProwler = prowlerGroup.visible;
    const prevFront = frontBreachGroup.visible;
    const prevSide = sideBreachGroup.visible;
    const prevJump = jumpscareGroup.visible;
    const prevCar = carRoot.visible;

    carRoot.visible = true;
    prowlerGroup.visible = true;
    frontBreachGroup.visible = true;
    sideBreachGroup.visible = true;
    jumpscareGroup.visible = true;
    prowlerGroup.position.set(0.2, 0.1, 3.2);
    frontBreachGroup.position.set(0.0, 0.0, -1.64);
    sideBreachGroup.position.set(-1.88, 0.18, -0.34);
    jumpscareGroup.position.set(0.0, 1.46, -0.35);
    prowlerLightsGroup.position.copy(prowlerGroup.position);
    jumpscareLightsGroup.position.copy(jumpscareGroup.position);

    prowler.mixer.update(0.016);
    frontBreach.mixer.update(0.016);
    sideBreach.mixer.update(0.016);

    renderer.compile(rootScene, camera);
    onWarmupFeeds?.();

    carRoot.visible = prevCar;
    prowlerGroup.visible = prevProwler;
    frontBreachGroup.visible = prevFront;
    sideBreachGroup.visible = prevSide;
    jumpscareGroup.visible = prevJump;
  }

  return {
    carRoot,
    prowlerGroup,
    frontBreachGroup,
    sideBreachGroup,
    jumpscareGroup,
    loadEncounter,
    clearEncounter,
    warmup,
    getCabinFocusY() {
      const spec = activeEncounter ? VEHICLE_SPECS[activeEncounter.vehicle] : VEHICLE_SPECS.sedan;
      return spec.targetHeadTopY - 0.14;
    },
    getDriverWindowLocalZ() {
      const spec = activeEncounter ? VEHICLE_SPECS[activeEncounter.vehicle] : VEHICLE_SPECS.sedan;
      return spec.seatZ;
    },
    getDriverLocalX() {
      const spec = activeEncounter ? VEHICLE_SPECS[activeEncounter.vehicle] : VEHICLE_SPECS.sedan;
      return spec.driverX;
    },
    update({
      time,
      dt,
      carX,
      carPhase,
      carVisible,
      carLightsOn,
      floodlightOn,
      breachPhase,
      prowlerProgress,
      frontLungeProgress,
      sideBreachSide = 'left',
      sideLungeProgress = 0,
      jumpscareActive,
      jumpscareOrigin,
      jumpscareTimer,
      camera,
    }) {
      carRoot.visible = carVisible;
      const spec = activeEncounter ? VEHICLE_SPECS[activeEncounter.vehicle] : VEHICLE_SPECS.sedan;
      const idleVib = carVisible && Math.abs(carX - spec.stopX) < 0.2 ? Math.sin(time * 48) * 0.0025 : 0;
      carRoot.position.set(carX, 0.02 + idleVib, laneZ);
      // Sync permanently visible carLightsGroup with carRoot transform (exact local offsets, zero light count toggles!)
      carLightsGroup.position.copy(carRoot.position);
      carLightsGroup.quaternion.copy(carRoot.quaternion);

      paintTimeUniform.value = time;
      const showHead = carVisible && carLightsOn;
      headLight.intensity = showHead ? 22.0 : 0;
      const braking = carPhase === 'stopped' || (carPhase === 'approaching' && carX < spec.stopX + 7.0);
      const reversing = carPhase === 'reversing_out';
      for (const lm of activeHeadlampMats) {
        lm.emissiveIntensity = showHead ? (lm.name === 'Headlight' ? 4.8 : 2.2) : 0.0;
      }
      optics.update({
        time,
        carVisible,
        headlightsOn: carLightsOn,
        braking,
        reversing,
        carWorldPos: carRoot.position,
        cameraWorldPos: camera.position,
      });

      // Animate realistic dual 3D windshield wipers sweeping in the rain!
      if (carVisible && carLightsOn) {
        const wipeRate = carPhase === 'stopped' ? 2.4 : 4.2;
        const wipeAngle = -0.78 + (0.5 + 0.5 * Math.sin(time * wipeRate)) * 1.48;
        sharedWiperKit.armL.rotation.z = wipeAngle;
        sharedWiperKit.armR.rotation.z = wipeAngle;
      } else {
        sharedWiperKit.armL.rotation.z = -0.82;
        sharedWiperKit.armR.rotation.z = -0.82;
      }
      sharedDashKit.gaugeMat.color.setScalar(carVisible && carLightsOn ? 1.35 : 0.12);

      // Emergency strobe alternation (Police cruiser / active EMS)
      let emergencyRed = 0;
      let emergencyBlue = 0;
      if (carVisible && activeEncounter?.hasEmergencyLights && carLightsOn) {
        const strobe = Math.sin(time * 13.0) > 0;
        emergencyRed = strobe ? 1 : 0;
        emergencyBlue = strobe ? 0 : 1;
        emergRedLight.intensity = strobe ? 11.0 : 0.0;
        emergBlueLight.intensity = strobe ? 0.0 : 11.0;
        emergRedBulb.visible = strobe;
        emergBlueBulb.visible = !strobe;
      } else {
        emergRedLight.intensity = 0;
        emergBlueLight.intensity = 0;
      }

      // Localized interior dome light (Floodlight illuminates cab & backseat cleanly!)
      driverFaceLight.intensity = carVisible ? (floodlightOn ? 1.85 : 0.85) : 0;

      // Step skeletal animation mixers, anatomical driver seating + 2-bone steering-wheel IK & sleeping fare!
      if (carVisible) {
        for (const m of activeMixers) {
          m.update(dt);
        }
        if (activeDriverSeating) {
          updateDriverSeatingMotion(activeDriverSeating, {
            time,
            dt,
            carPhase,
            floodlightOn,
          });
        }
        if (activeSleepOverlay) {
          activeSleepOverlay(time);
        }
        for (const ov of activeHeadOverrides) {
          if (ov.animated) {
            ov.bone.quaternion.multiply(ov.quat);
          } else {
            ov.bone.quaternion.copy(ov.baseQuat).multiply(ov.quat);
          }
        }
      }

      // Animate Backseat Hollow Walker Stowaways: hidden deep in shadow until Floodlight makes them twitch & peek!
      for (let i = 0; i < activeCrawlers.length; i++) {
        const cr = activeCrawlers[i];
        const baseY = (cr.userData.baseY as number) ?? 0.0;
        const maxRise = (cr.userData.maxRise as number) ?? 0.27;
        const targetY = floodlightOn ? baseY + maxRise : baseY - 0.02;
        cr.position.y = THREE.MathUtils.lerp(cr.position.y, targetY, floodlightOn ? 0.14 : 0.14);
        cr.rotation.z = Math.sin(time * (floodlightOn ? 5.2 : 1.4) + i * 2.1) * (floodlightOn ? 0.075 : 0.012);
      }
      if (activeCrawlerMats.length > 0) {
        const targetR = floodlightOn ? 0.42 : 0.13;
        const targetG = floodlightOn ? 0.39 : 0.12;
        const targetB = floodlightOn ? 0.37 : 0.115;
        for (const cm of activeCrawlerMats) {
          cm.color.r = THREE.MathUtils.lerp(cm.color.r, targetR, 0.16);
          cm.color.g = THREE.MathUtils.lerp(cm.color.g, targetG, 0.16);
          cm.color.b = THREE.MathUtils.lerp(cm.color.b, targetB, 0.16);
        }
      }

      for (const tm of activeThermalMats) {
        tm.uniforms.uTime.value = time;
      }

      // Rear-Alley Animated Hollow Walker Prowler (barrier-clamped strictly outside z = 1.04 Rear Door!)
      const decoyStalking =
        activeEncounter?.anomaly === 'rear_decoy_stalker' &&
        carVisible &&
        carPhase === 'stopped' &&
        prowlerProgress > 0.04;
      const prowling =
        decoyStalking ||
        breachPhase === 'exiting_car' ||
        breachPhase === 'stalking_rear' ||
        breachPhase === 'pounding_rear' ||
        (breachPhase === 'retreating' && prowlerProgress > 0.02);
      prowlerGroup.visible = prowling;
      let rimLightClaimed = false;
      if (prowling) {
        const pounding =
          breachPhase === 'pounding_rear' ||
          (breachPhase === 'stalking_rear' && prowlerProgress > 0.88);
        prowlerWalkAction.setEffectiveWeight(pounding ? 0.18 : 1.0);
        prowler.mixer.update(dt);
        const px = THREE.MathUtils.lerp(2.6, 0.0, prowlerProgress);
        // Root stays strictly >= z = 1.72 (68 cm outside z = 1.04 steel door!) & frames head center-peephole!
        const pz = THREE.MathUtils.lerp(6.1, 1.72, prowlerProgress);
        const py = THREE.MathUtils.lerp(-0.04, 0.11, prowlerProgress);
        prowlerGroup.position.set(px, py, pz);
        prowlerGroup.rotation.y = Math.PI + Math.sin(time * 2.6) * 0.035;
        if (pounding) {
          const poundL = Math.abs(Math.sin(time * 9.5));
          const poundR = Math.abs(Math.sin(time * 9.5 + 1.4));
          barrierHandL.set(-0.22, 1.48 + poundL * 0.10, 1.20 + (1 - poundL) * 0.12);
          barrierHandR.set(0.22, 1.52 + poundR * 0.10, 1.20 + (1 - poundR) * 0.12);
          poseMonsterAgainstBarrier(prowlerBarrierBones, {
            rig: prowler.rig,
            targetHandL: barrierHandL,
            targetHandR: barrierHandR,
            outwardNormal: BARRIER_NORM_REAR,
            headRoll: Math.sin(time * 4.2) * 0.16,
            headPitch: 0.04,
          });
        }
        prowlerLightsGroup.position.copy(prowlerGroup.position);
        prowlerLightsGroup.quaternion.copy(prowlerGroup.quaternion);
        prowlerRimLight.intensity = 2.65;
        rimLightClaimed = true;
      }

      // Front-Window Animated Hollow Walker Breach (barrier-clamped strictly outside z = -0.95 glass / z = -0.87 shutter!)
      const frontAttack =
        breachPhase === 'scratching_front' ||
        breachPhase === 'front_lunge' ||
        (breachPhase === 'retreating' && frontLungeProgress > 0.02);
      frontBreachGroup.visible = frontAttack;
      if (frontAttack) {
        frontBreach.mixer.update(dt);
        const riseT = Math.min(1.0, frontLungeProgress * 1.45);
        const fy = THREE.MathUtils.lerp(-0.48, 0.16, riseT) + Math.sin(time * 12) * 0.015;
        // Root stays strictly <= z = -1.64 (69 cm outside z = -0.95 glass!)
        const fz = THREE.MathUtils.lerp(-1.80, -1.64, frontLungeProgress);
        frontBreachGroup.position.set(0.02, fy, fz);
        frontBreachGroup.rotation.y = 0;
        const dragL = Math.sin(time * 7.2) * 0.16;
        const dragR = Math.sin(time * 7.2 + 2.1) * 0.16;
        barrierHandL.set(0.32, 1.42 + dragL, -1.11);
        barrierHandR.set(-0.32, 1.46 + dragR, -1.11);
        poseMonsterAgainstBarrier(frontBarrierBones, {
          rig: frontBreach.rig,
          targetHandL: barrierHandL,
          targetHandR: barrierHandR,
          outwardNormal: BARRIER_NORM_FRONT,
          headRoll: Math.sin(time * 5.8) * 0.22,
          headPitch: 0.08,
        });
      }

      // Side-Window Knocker Hollow Walker (barrier-clamped strictly outside x = +/-1.20 Left/Right glass!)
      const sideAttack =
        breachPhase === 'side_knocking' ||
        (breachPhase === 'retreating' && sideLungeProgress > 0.02);
      sideBreachGroup.visible = sideAttack;
      if (sideAttack) {
        sideBreach.mixer.update(dt);
        const isLeft = sideBreachSide === 'left';
        const sign = isLeft ? -1 : 1;
        const riseT = Math.min(1.0, sideLungeProgress * 1.35);
        const sy = THREE.MathUtils.lerp(-0.44, -0.06, riseT) + Math.sin(time * 8.0) * 0.014;
        // Root stays strictly outside |x| >= 1.88 (68 cm outside x = +/-1.20 side window glass!)
        const sx = sign * THREE.MathUtils.lerp(2.14, 1.88, sideLungeProgress);
        sideBreachGroup.position.set(sx, sy, -0.46);
        sideBreachGroup.rotation.y = isLeft ? Math.PI / 2 : -Math.PI / 2;
        const tapL = Math.abs(Math.sin(time * 8.5));
        const tapR = Math.abs(Math.sin(time * 8.5 + 1.8));
        const handX = sign * (1.36 + (1 - tapL) * 0.10);
        const handXR = sign * (1.36 + (1 - tapR) * 0.10);
        if (isLeft) {
          barrierHandL.set(handX, 1.34 + tapL * 0.10, -0.68);
          barrierHandR.set(handXR, 1.40 + tapR * 0.10, -0.24);
        } else {
          barrierHandL.set(handX, 1.34 + tapL * 0.10, -0.24);
          barrierHandR.set(handXR, 1.40 + tapR * 0.10, -0.68);
        }
        poseMonsterAgainstBarrier(sideBarrierBones, {
          rig: sideBreach.rig,
          targetHandL: barrierHandL,
          targetHandR: barrierHandR,
          outwardNormal: isLeft ? BARRIER_NORM_LEFT : BARRIER_NORM_RIGHT,
          headRoll: sign * (0.16 + Math.sin(time * 4.5) * 0.10),
          headPitch: 0.06,
        });
        if (!rimLightClaimed) {
          prowlerLightsGroup.position.copy(sideBreachGroup.position);
          prowlerLightsGroup.quaternion.copy(sideBreachGroup.quaternion);
          prowlerRimLight.intensity = 2.15;
          rimLightClaimed = true;
        }
      }

      if (!rimLightClaimed) {
        prowlerRimLight.intensity = 0.0;
      }

      // Visceral Close-Up Jumpscare (zero per-frame Vector3 allocations + invariant light count!)
      jumpscareGroup.visible = jumpscareActive;
      if (jumpscareActive) {
        tmpFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
        const lungeDist = THREE.MathUtils.lerp(0.46, 0.62, Math.min(1, jumpscareTimer / 1.55));
        jumpscareGroup.position.copy(camera.position).addScaledVector(tmpFwd, lungeDist);
        jumpscareGroup.quaternion.copy(camera.quaternion);
        jumpscareGroup.position.x += (Math.random() - 0.5) * 0.018;
        jumpscareGroup.position.y += (Math.random() - 0.5) * 0.018 - 0.02;
        // Roll around the head pivot (jumpscareGroup), NOT around the feet, so the horror head stays dead-center!
        tmpEuler.set(0, 0, (jumpscareOrigin === 'rear' ? -0.10 : 0.10) + Math.sin(time * 32) * 0.07, 'YXZ');
        tmpQuat.setFromEuler(tmpEuler);
        jumpscareGroup.quaternion.multiply(tmpQuat);
        scareRig.rotation.z = 0;
        jumpscareLightsGroup.position.copy(jumpscareGroup.position);
        jumpscareLightsGroup.quaternion.copy(jumpscareGroup.quaternion);
        scareLight.intensity = 1.85;
        scareRim.intensity = 2.25;
      } else {
        scareLight.intensity = 0.0;
        scareRim.intensity = 0.0;
      }

      const distToWindow = Math.abs(carX - spec.stopX);
      const headlightFactor = showHead ? THREE.MathUtils.clamp(1.0 - distToWindow / 22.0, 0.0, 1.0) : 0.0;
      return { emergencyRed, emergencyBlue, headlightFactor };
    },
  };
}
