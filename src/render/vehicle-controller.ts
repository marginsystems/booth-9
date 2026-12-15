import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { BreachPhase, DriverCastProfile, EncounterSpec, VehicleModelId } from '../sim/types.ts';
import { createVolumetricBeamMaterial } from './atmosphere-fx.ts';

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
  /** Car world X stop coordinate so the driver window aligns dead-center in front of Booth 9! */
  stopX: number;
  plateFrontY: number;
  plateFrontZ: number;
  plateRearY: number;
  plateRearZ: number;
  hasLightbar?: boolean;
  lightbarY?: number;
  lightbarZ?: number;
}

export const VEHICLE_SPECS: Record<VehicleModelId, VehicleCabinSpec> = {
  sedan: {
    head: [0.585, 0.681, 2.293, 0.38, 0.21],
    tail: [0.65, 0.71, -2.373, 0.29, 0.18],
    driverX: 0.38, seatZ: 0.24, backZ: -0.78,
    roofY: 1.35, targetHeadTopY: 1.17, driverScale: 0.84, stopX: 0.44,
    plateFrontY: 0.44, plateFrontZ: 2.52, plateRearY: 0.56, plateRearZ: -2.52,
  },
  wagon: {
    head: [0.60, 0.677, 2.209, 0.38, 0.22],
    tail: [0.65, 0.71, -2.364, 0.29, 0.18],
    driverX: 0.38, seatZ: 0.24, backZ: -0.80,
    roofY: 1.35, targetHeadTopY: 1.17, driverScale: 0.84, stopX: 0.44,
    plateFrontY: 0.44, plateFrontZ: 2.53, plateRearY: 0.56, plateRearZ: -2.53,
  },
  hatch: {
    head: [0.58, 0.64, 2.003, 0.27, 0.22],
    tail: [0.61, 0.758, -2.052, 0.29, 0.16],
    driverX: 0.36, seatZ: 0.16, backZ: -0.74,
    roofY: 1.32, targetHeadTopY: 1.15, driverScale: 0.82, stopX: 0.36,
    plateFrontY: 0.40, plateFrontZ: 2.18, plateRearY: 0.54, plateRearZ: -2.18,
  },
  pickup: {
    head: [0.621, 0.66, 2.057, 0.32, 0.27],
    tail: [0.648, 0.672, -2.214, 0.17, 0.20],
    driverX: 0.36, seatZ: 0.26, backZ: -1.10,
    roofY: 1.29, targetHeadTopY: 1.13, driverScale: 0.82, stopX: 0.46,
    plateFrontY: 0.42, plateFrontZ: 2.38, plateRearY: 0.50, plateRearZ: -2.38,
  },
  van: {
    head: [0.665, 0.972, 2.405, 0.34, 0.19],
    tail: [0.755, 0.959, -2.422, 0.26, 0.23],
    driverX: 0.46, seatZ: 1.14, backZ: -0.68,
    roofY: 1.93, targetHeadTopY: 1.62, driverScale: 0.88, stopX: 1.34,
    plateFrontY: 0.54, plateFrontZ: 2.48, plateRearY: 0.62, plateRearZ: -2.48,
  },
  police: {
    head: [0.585, 0.681, 2.257, 0.38, 0.21],
    tail: [0.65, 0.71, -2.410, 0.29, 0.18],
    driverX: 0.38, seatZ: 0.24, backZ: -0.78,
    roofY: 1.35, targetHeadTopY: 1.17, driverScale: 0.84, stopX: 0.44,
    plateFrontY: 0.44, plateFrontZ: 2.56, plateRearY: 0.56, plateRearZ: -2.56,
    hasLightbar: true, lightbarY: 1.48, lightbarZ: -0.22,
  },
  taxi: {
    head: [0.722, 1.004, 2.566, 0.38, 0.28],
    tail: [0.831, 0.97, -2.526, 0.19, 0.16],
    driverX: 0.42, seatZ: 0.36, backZ: -0.78,
    roofY: 1.73, targetHeadTopY: 1.50, driverScale: 0.88, stopX: 0.56,
    plateFrontY: 0.48, plateFrontZ: 2.68, plateRearY: 0.58, plateRearZ: -2.68,
  },
  ambulance: {
    head: [0.665, 0.962, 2.467, 0.34, 0.19],
    tail: [0.753, 0.945, -2.365, 0.26, 0.23],
    driverX: 0.46, seatZ: 1.18, backZ: -0.72,
    roofY: 2.23, targetHeadTopY: 1.62, driverScale: 0.88, stopX: 1.38,
    plateFrontY: 0.54, plateFrontZ: 2.54, plateRearY: 0.62, plateRearZ: -2.54,
    hasLightbar: true, lightbarY: 2.20, lightbarZ: 1.12,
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

/** Build a compact 3D Steering Wheel & Steering Column inside the car's US left driver side! */
function createSteeringWheelAssembly(): THREE.Group {
  const g = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.55, metalness: 0.25 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.017, 10, 22), darkMat);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.036, 12), darkMat);
  hub.rotation.x = Math.PI / 2;
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.020, 0.018), darkMat);
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.15, 0.018), darkMat);
  spokeV.position.set(0, -0.075, 0);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.28, 10), darkMat);
  column.rotation.x = Math.PI / 2;
  column.position.set(0, 0, 0.14);
  g.add(rim, hub, spokeH, spokeV, column);
  g.rotation.x = 0.42;
  return g;
}

export interface VehicleSystem {
  carRoot: THREE.Group;
  prowlerGroup: THREE.Group;
  frontBreachGroup: THREE.Group;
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

  // Preload all 8 real vehicles + 2K KTX2 MakeHuman civilians & casual-suit cast + animations + Hollow Walker & Doctor!
  const vehicleModels = new Map<VehicleModelId, THREE.Group>();
  const modelIds: VehicleModelId[] = ['sedan', 'wagon', 'pickup', 'van', 'police', 'taxi', 'ambulance', 'hatch'];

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
        const m = o.material as THREE.MeshStandardMaterial;
        if (!m || !m.name) return;
        if (m.name === 'Body') {
          const baseCol = m.color ? m.color.clone() : new THREE.Color(0x444c54);
          if (id === 'police' || id === 'ambulance') {
            baseCol.multiplyScalar(0.74);
          }
          const phys = new THREE.MeshPhysicalMaterial({
            color: baseCol,
            map: m.map,
            normalMap: m.normalMap,
            roughnessMap: m.roughnessMap,
            metalnessMap: m.metalnessMap,
            roughness: 0.34,
            metalness: 0.26,
            clearcoat: 0.48,
            clearcoatRoughness: 0.32,
            envMapIntensity: 0.72,
          });
          phys.name = 'Body';
          o.material = phys;
        } else if (m.name === 'Glass') {
          // Low-glare tinted automotive glass (zero mirror-ball floodlight hotspot blocking driver face!)
          const glass = new THREE.MeshStandardMaterial({
            color: new THREE.Color(0x091118),
            roughness: 0.62,
            metalness: 0.0,
            transparent: true,
            opacity: 0.15,
            envMapIntensity: 0.22,
            depthWrite: false,
          });
          glass.name = 'Glass';
          o.material = glass;
        } else if (m.name === 'Lamps') {
          const lampM = m.clone();
          lampM.emissive = new THREE.Color(0xfff1cc);
          lampM.emissiveIntensity = 1.6;
          o.material = lampM;
        }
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

  /** Instantiate the CC BY 4.0 Doctor/Torturer weathered trenchcoat visitor in a seated driving posture */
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

    // Apply subtle idle or manual seated bend so thighs/knees tuck cleanly inside the cabin & hands rest forward on wheel!
    const lThigh = findBoneByRegex(rig, /LeftUpLeg/i);
    const rThigh = findBoneByRegex(rig, /RightUpLeg/i);
    const lShin = findBoneByRegex(rig, /LeftLeg/i);
    const rShin = findBoneByRegex(rig, /RightLeg/i);
    const lArm = findBoneByRegex(rig, /LeftArm/i);
    const rArm = findBoneByRegex(rig, /RightArm/i);
    const lFore = findBoneByRegex(rig, /LeftForeArm/i);
    const rFore = findBoneByRegex(rig, /RightForeArm/i);

    if (lThigh) lThigh.rotation.x = -1.48;
    if (rThigh) rThigh.rotation.x = -1.48;
    if (lShin) lShin.rotation.x = 1.52;
    if (rShin) rShin.rotation.x = 1.52;
    if (lArm) { lArm.rotation.x = 0.65; lArm.rotation.z = -0.78; }
    if (rArm) { rArm.rotation.x = 0.65; rArm.rotation.z = 0.78; }
    if (lFore) lFore.rotation.y = 0.62;
    if (rFore) rFore.rotation.y = -0.62;

    const headBone = findBoneByRegex(rig, /Head_/i) ?? findBoneByRegex(rig, /Head$/i);
    const neckBone = findBoneByRegex(rig, /Neck/i);
    const crownRef = findObjectByRegex(rig, /HeadTop_End/i);
    // Do NOT run standing Idle animation over our seated limb rotations (keeps legs safely tucked in cabin!)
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

  /**
   * Mathematically aligns ANY character rig so the top of their head/hat sits EXACTLY
   * at (targetX, targetHeadTopY, targetZ) in carRoot local space (strictly below the roof
   * AND squarely centered in front of the B-pillar inside the open driver window!).
   */
  function alignRigHeadToCar(
    rig: THREE.Object3D,
    targetX: number,
    targetHeadTopY: number,
    targetZ: number,
    headRef: THREE.Object3D | null,
    crownOffset: number,
  ): void {
    rig.position.set(targetX, 0, targetZ);
    rig.updateMatrixWorld(true);
    let headLocalY = 1.35 * rig.scale.y;
    let headLocalZ = targetZ;
    if (headRef) {
      const wp = new THREE.Vector3();
      headRef.getWorldPosition(wp);
      const inCar = rig.parent ? rig.parent.worldToLocal(wp.clone()) : wp;
      headLocalY = inCar.y;
      headLocalZ = inCar.z;
    }
    const crownY = headLocalY + crownOffset * rig.scale.y;
    rig.position.y += targetHeadTopY - crownY;
    rig.position.z += targetZ - headLocalZ;
    rig.updateMatrixWorld(true);
  }

  /** Build a crouched, tightly tucked backseat Hollow Walker (zero arm clipping outside car glass!) */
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
        m.roughness = 0.86;
        m.metalness = 0.0;
        m.envMapIntensity = 0.24;
        m.color.setHex(0x5f5a56);
        o.material = m;
      }
    });
    // Tuck legs & arms cleanly inward clutching the front headrests so NOTHING clips out the windows!
    const lThigh = findBoneByRegex(rig, /LeftUpLeg/i);
    const rThigh = findBoneByRegex(rig, /RightUpLeg/i);
    const lShin = findBoneByRegex(rig, /LeftLeg/i);
    const rShin = findBoneByRegex(rig, /RightLeg/i);
    const lArm = findBoneByRegex(rig, /LeftArm/i);
    const rArm = findBoneByRegex(rig, /RightArm/i);
    const lFore = findBoneByRegex(rig, /LeftForeArm/i);
    const rFore = findBoneByRegex(rig, /RightForeArm/i);
    const spine = findBoneByRegex(rig, /Spine1/i);
    if (lThigh) lThigh.rotation.x = -1.55;
    if (rThigh) rThigh.rotation.x = -1.55;
    if (lShin) lShin.rotation.x = 1.65;
    if (rShin) rShin.rotation.x = 1.65;
    if (spine) spine.rotation.x = 0.34;
    if (lArm) { lArm.rotation.x = 0.85; lArm.rotation.z = -1.05; }
    if (rArm) { rArm.rotation.x = 0.85; rArm.rotation.z = 1.05; }
    if (lFore) lFore.rotation.x = 0.72;
    if (rFore) rFore.rotation.x = 0.72;

    const headBone = findBoneByRegex(rig, /mixamorig:Head$/i) ?? findBoneByRegex(rig, /Head/i);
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

  // Twin Live Headlight SpotLights + SpotTargets (live inside permanent carLightsGroup!)
  const headLightL = new THREE.SpotLight(0xfff0cc, 0.0, 26, Math.PI / 5.2, 0.55, 1.4);
  const headLightR = new THREE.SpotLight(0xfff0cc, 0.0, 26, Math.PI / 5.2, 0.55, 1.4);
  const headTargetL = new THREE.Object3D();
  const headTargetR = new THREE.Object3D();
  headTargetL.position.set(-0.55, 0.2, 14.0);
  headTargetR.position.set(0.55, 0.2, 14.0);
  headLightL.target = headTargetL;
  headLightR.target = headTargetR;
  carLightsGroup.add(headLightL, headLightR, headTargetL, headTargetR);

  // Soft Fresnel edge-faded, mist-modulated volumetric headlight beams!
  const coneGeo = new THREE.ConeGeometry(1.65, 8.8, 22, 1, true);
  coneGeo.translate(0, -4.4, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const coneMat = createVolumetricBeamMaterial(0xffe6b2, 0.22, 0.52);
  const beamConeL = new THREE.Mesh(coneGeo, coneMat);
  const beamConeR = new THREE.Mesh(coneGeo, coneMat);
  const headGlowGeo = new THREE.PlaneGeometry(0.38, 0.21);
  const headGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 3.2, 2.3), side: THREE.DoubleSide });
  const tailGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.16, 0.10), side: THREE.DoubleSide });
  const revGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.9, 2.5), side: THREE.DoubleSide });
  const headGlowL = new THREE.Mesh(headGlowGeo, headGlowMat);
  const headGlowR = new THREE.Mesh(headGlowGeo, headGlowMat);
  const tailGlowL = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.18), tailGlowMat);
  const tailGlowR = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.18), tailGlowMat);
  const revGlowL = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.10), revGlowMat);
  const revGlowR = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.10), revGlowMat);
  carRoot.add(beamConeL, beamConeR, headGlowL, headGlowR, tailGlowL, tailGlowR, revGlowL, revGlowR);

  // Emergency Lightbar Flashing PointLights (live inside permanent carLightsGroup!)
  const emergRedLight = new THREE.PointLight(0xff1814, 0, 12, 1.6);
  const emergBlueLight = new THREE.PointLight(0x1a5aff, 0, 12, 1.6);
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

  // Dedicated Booth-Side Driver Face Key Light & Backseat Reveal Light (inside permanent carLightsGroup!)
  const driverFaceLight = new THREE.PointLight(0xffe6c2, 0.0, 2.6, 1.9);
  const backseatLight = new THREE.PointLight(0xdceeff, 0.0, 3.0, 1.7);
  carLightsGroup.add(driverFaceLight, backseatLight);

  // Reusable shared static geometries & steering wheel (eliminates per-encounter GPU buffer leaks!)
  const sharedSteeringWheel = createSteeringWheelAssembly();
  const sharedPlateGeo = new THREE.PlaneGeometry(0.42, 0.20);
  const sharedThermalHullGeo = new THREE.BoxGeometry(1.78, 0.92, 4.35);
  const sharedThermalEngineGeo = new THREE.BoxGeometry(1.12, 0.52, 0.96);
  const sharedThermalHeadGeo = new THREE.SphereGeometry(0.145, 12, 10);

  // Active encounter animation & disposal tracking
  let activeEncounter: EncounterSpec | null = null;
  let activeDriverHead: THREE.Bone | null = null;
  let activeDriverAnimated = false;
  let activeDriverHeadBaseQuat = new THREE.Quaternion();
  let activeHeadOverrides: Array<{ bone: THREE.Bone; baseQuat: THREE.Quaternion; quat: THREE.Quaternion; animated: boolean }> = [];
  let activeMixers: THREE.AnimationMixer[] = [];
  let activeCrawlers: THREE.Object3D[] = [];
  let activeThermalMats: THREE.ShaderMaterial[] = [];
  let encounterDisposables: Array<{ dispose: () => void }> = [];

  // Rear-Alley Prowler Rig (REAL Animated Hollow Walker stalking behind Booth 9 on CAM-02 & Rear Peephole!)
  const prowlerGroup = new THREE.Group();
  const prowler = buildHollowWalkerRig('Walking', 0.92);
  prowler.rig.scale.setScalar(1.06);
  const prowlerWalkAction = prowler.mixer.clipAction(hollowClips.get('Walking') ?? hollowGltf.animations[0]);
  const prowlerSkillAction = prowler.mixer.clipAction(hollowClips.get('Skill_01') ?? hollowGltf.animations[0]);
  prowlerWalkAction.play();
  prowlerSkillAction.play();
  prowlerSkillAction.setEffectiveWeight(0);
  const prowlerRimLight = new THREE.PointLight(0xff8644, 0.0, 3.2, 1.8);
  prowlerRimLight.position.set(0.2, 1.55, -0.35);
  prowlerLightsGroup.add(prowlerRimLight);
  prowlerGroup.add(prowler.rig);
  prowlerGroup.visible = false;
  scene.add(prowlerGroup);
  onAttachBounce?.(prowlerGroup);

  // Front-Window Breach Rig (REAL Animated Hollow Walker clawing right outside front rain glass!)
  const frontBreachGroup = new THREE.Group();
  const frontBreach = buildHollowWalkerRig('Skill_01', 1.15);
  frontBreach.rig.scale.setScalar(1.04);
  frontBreachGroup.add(frontBreach.rig);
  frontBreachGroup.visible = false;
  scene.add(frontBreachGroup);
  onAttachBounce?.(frontBreachGroup);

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
    activeDriverHead = null;
    activeDriverAnimated = false;
    activeHeadOverrides = [];
    activeMixers = [];
    activeCrawlers = [];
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
      if (enc.vehicle !== 'police' && enc.vehicle !== 'ambulance') {
        carClone.traverse((o) => {
          if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'Body') {
            const m = (o.material as THREE.MeshPhysicalMaterial).clone();
            m.color.setHex(enc.paintHex);
            o.material = m;
            encounterDisposables.push(m);
          }
        });
      }
      chassisSlot.add(carClone);
      onAttachBounce?.(carClone);
    }

    // Position headlights, volumetric beams & taillights
    const [hx, hy, hz] = spec.head;
    const [tx, ty, tz] = spec.tail;
    headLightL.position.set(-hx, hy, hz + 0.08);
    headLightR.position.set(hx, hy, hz + 0.08);
    beamConeL.position.set(-hx, hy, hz + 0.06);
    beamConeR.position.set(hx, hy, hz + 0.06);
    headGlowL.position.set(-hx, hy, hz + 0.04);
    headGlowR.position.set(hx, hy, hz + 0.04);
    tailGlowL.position.set(-tx, ty, tz - 0.04);
    tailGlowR.position.set(tx, ty, tz - 0.04);
    revGlowL.position.set(-tx * 0.72, ty - 0.02, tz - 0.045);
    revGlowR.position.set(tx * 0.72, ty - 0.02, tz - 0.045);

    if (spec.hasLightbar && spec.lightbarY && spec.lightbarZ !== undefined) {
      emergRedLight.position.set(-0.34, spec.lightbarY + 0.14, spec.lightbarZ);
      emergBlueLight.position.set(0.34, spec.lightbarY + 0.14, spec.lightbarZ);
      emergRedBulb.position.set(-0.32, spec.lightbarY, spec.lightbarZ);
      emergBlueBulb.position.set(0.32, spec.lightbarY, spec.lightbarZ);
    }
    emergRedBulb.visible = enc.hasEmergencyLights;
    emergBlueBulb.visible = enc.hasEmergencyLights;

    // Position interior cabin lights inward & slightly behind windshield so driver face is warmly lit without glare!
    driverFaceLight.position.set(spec.driverX - 0.12, spec.targetHeadTopY - 0.10, spec.seatZ + 0.02);
    backseatLight.position.set(0.06, spec.targetHeadTopY - 0.06, spec.backZ + 0.18);

    // Front & Rear Readable License Plates (pooled PlaneGeometry, disposed CanvasTexture + Material!)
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
    const frontPlate = new THREE.Mesh(sharedPlateGeo, plateMat);
    frontPlate.position.set(0, spec.plateFrontY, spec.plateFrontZ);
    plateSlot.add(frontPlate);

    const rearPlate = new THREE.Mesh(sharedPlateGeo, plateMat);
    rearPlate.position.set(0, spec.plateRearY, spec.plateRearZ);
    rearPlate.rotation.y = Math.PI;
    plateSlot.add(rearPlate);

    // Mount pooled 3D Steering Wheel on US LEFT DRIVER SIDE (+spec.driverX)
    sharedSteeringWheel.position.set(spec.driverX, spec.targetHeadTopY - 0.32, spec.seatZ + 0.38);
    interiorSlot.add(sharedSteeringWheel);

    // Mount High-Fidelity 2K Rigged Driver inside US LEFT DRIVER SEAT (+spec.driverX -> directly next to Booth 9 window!)
    let driverRoot: THREE.Object3D;
    if (enc.driverCast.cast === 'doctor') {
      const doc = buildDoctorSeatedRig(enc.driverCast);
      driverRoot = doc.rig;
      driverRoot.scale.setScalar(spec.driverScale * 0.94);
      driverRoot.rotation.y = 0.56;
      interiorSlot.add(driverRoot);
      alignRigHeadToCar(driverRoot, spec.driverX, spec.targetHeadTopY, spec.seatZ, doc.crownRef ?? doc.headBone, doc.crownRef ? 0.08 : 0.28);
      activeDriverHead = doc.headBone;
      activeDriverAnimated = false;
      if (doc.headBone) activeDriverHeadBaseQuat.copy(doc.headBone.quaternion);
    } else {
      const mh = buildMakeHumanRig(enc.driverCast, drivingClip);
      driverRoot = mh.rig;
      driverRoot.scale.setScalar(spec.driverScale);
      driverRoot.rotation.y = 0.44;
      interiorSlot.add(driverRoot);
      alignRigHeadToCar(driverRoot, spec.driverX, spec.targetHeadTopY, spec.seatZ, mh.headBone, 0.165);
      activeDriverHead = mh.headBone;
      activeDriverAnimated = Boolean(
        mh.mixer &&
          drivingClip?.tracks.some((t) => /DEF-head\.quaternion$/i.test(t.name)),
      );
      if (mh.headBone) activeDriverHeadBaseQuat.copy(mh.headBone.quaternion);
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
      fare.rig.scale.setScalar(spec.driverScale * 0.94);
      fare.rig.rotation.y = 0.12;
      interiorSlot.add(fare.rig);
      alignRigHeadToCar(fare.rig, -0.32, spec.targetHeadTopY - 0.10, spec.backZ, fare.headBone, 0.16);
      if (fare.headBone) {
        const fareHeadAnim = Boolean(
          fare.mixer &&
            sittingClip?.tracks.some((t) => /DEF-head\.quaternion$/i.test(t.name)),
        );
        activeHeadOverrides.push({
          bone: fare.headBone,
          baseQuat: fare.headBone.quaternion.clone(),
          quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.25, 0, 0.42, 'YXZ')),
          animated: fareHeadAnim,
        });
      }
      if (fare.mixer) activeMixers.push(fare.mixer);
      trackClonedMaterials(fare.rig);
      onAttachBounce?.(fare.rig);
    }

    if (enc.mirrorAnomaly === 'neck_tilt') {
      const mEnt = buildHollowWalkerRig('Skill_01', 0.35);
      mEnt.rig.scale.setScalar(spec.driverScale * 0.92);
      mEnt.rig.rotation.y = Math.PI / 2;
      mirrorOnlySlot.add(mEnt.rig);
      alignRigHeadToCar(mEnt.rig, spec.driverX, spec.targetHeadTopY, spec.seatZ, mEnt.crownRef ?? mEnt.headBone, 0.04);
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
          ? [[0.30, spec.backZ + 0.04], [0.0, spec.backZ + 0.08], [-0.30, spec.backZ + 0.02]]
          : [[0.06, spec.backZ + 0.06]];
      for (const [cx, cz] of offsets) {
        const cr = buildCrouchedHollowStowaway();
        cr.rig.scale.setScalar(spec.driverScale * 0.70);
        cr.rig.rotation.y = 0.55;
        interiorSlot.add(cr.rig);
        alignRigHeadToCar(cr.rig, cx, spec.targetHeadTopY - 0.18, cz, cr.crownRef ?? cr.headBone, 0.05);
        cr.rig.userData.baseY = cr.rig.position.y;
        cr.rig.userData.maxRise = 0.13;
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
    const prevJump = jumpscareGroup.visible;
    const prevCar = carRoot.visible;

    carRoot.visible = true;
    prowlerGroup.visible = true;
    frontBreachGroup.visible = true;
    jumpscareGroup.visible = true;
    prowlerGroup.position.set(0.2, 0.1, 3.2);
    frontBreachGroup.position.set(0.0, 0.0, -1.35);
    jumpscareGroup.position.set(0.0, 1.46, -0.35);
    prowlerLightsGroup.position.copy(prowlerGroup.position);
    jumpscareLightsGroup.position.copy(jumpscareGroup.position);

    prowler.mixer.update(0.016);
    frontBreach.mixer.update(0.016);

    renderer.compile(rootScene, camera);
    onWarmupFeeds?.();

    carRoot.visible = prevCar;
    prowlerGroup.visible = prevProwler;
    frontBreachGroup.visible = prevFront;
    jumpscareGroup.visible = prevJump;
  }

  return {
    carRoot,
    prowlerGroup,
    frontBreachGroup,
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

      const showHead = carVisible && carLightsOn;
      headLightL.intensity = showHead ? 20.0 : 0;
      headLightR.intensity = showHead ? 20.0 : 0;
      beamConeL.visible = showHead;
      beamConeR.visible = showHead;
      coneMat.uniforms.uTime.value = time;
      coneMat.uniforms.uOpacity.value = showHead ? 0.22 : 0.0;
      headGlowL.visible = showHead;
      headGlowR.visible = showHead;
      tailGlowL.visible = carVisible;
      tailGlowR.visible = carVisible;
      const braking = carPhase === 'stopped' || (carPhase === 'approaching' && carX < spec.stopX + 7.0);
      tailGlowMat.color.setRGB(braking ? 4.2 : 2.1, braking ? 0.22 : 0.12, braking ? 0.14 : 0.08);
      const reversing = carPhase === 'reversing_out';
      revGlowL.visible = carVisible && reversing;
      revGlowR.visible = carVisible && reversing;

      // Emergency strobe alternation (Police cruiser / active EMS)
      let emergencyRed = 0;
      let emergencyBlue = 0;
      if (carVisible && activeEncounter?.hasEmergencyLights && carLightsOn) {
        const strobe = Math.sin(time * 13.0) > 0;
        emergencyRed = strobe ? 1 : 0;
        emergencyBlue = strobe ? 0 : 1;
        emergRedLight.intensity = strobe ? 12.0 : 0.2;
        emergBlueLight.intensity = strobe ? 0.2 : 12.0;
        emergRedBulb.visible = strobe;
        emergBlueBulb.visible = !strobe;
      } else {
        emergRedLight.intensity = 0;
        emergBlueLight.intensity = 0;
      }

      // Soft glare-free cabin lighting illuminating 2K driver face & backseat
      driverFaceLight.intensity = carVisible ? (floodlightOn ? 1.22 : 0.78) : 0;
      backseatLight.intensity = carVisible ? (floodlightOn ? 1.95 : 0.18) : 0;

      // Step skeletal animation mixers only while car is visible
      if (carVisible) {
        for (const m of activeMixers) {
          m.update(dt);
        }
        for (const ov of activeHeadOverrides) {
          if (ov.animated) {
            ov.bone.quaternion.multiply(ov.quat);
          } else {
            ov.bone.quaternion.copy(ov.baseQuat).multiply(ov.quat);
          }
        }
      }

      // Animate realistic driver head glance TOWARD Booth 9 (+X -> positive Y yaw!)
      if (activeDriverHead && activeEncounter) {
        if (activeEncounter.driverType === 'mimic' && floodlightOn) {
          tmpEuler.set(
            -0.06,
            0.78 + Math.sin(time * 18) * 0.04,
            0.34 + Math.sin(time * 24) * 0.08,
            'YXZ',
          );
          tmpQuat.setFromEuler(tmpEuler);
          if (activeDriverAnimated) {
            activeDriverHead.quaternion.multiply(tmpQuat);
          } else {
            activeDriverHead.quaternion.copy(activeDriverHeadBaseQuat).multiply(tmpQuat);
          }
        } else {
          const glance = carPhase === 'stopped' ? 0.36 + Math.sin(time * 0.95) * 0.10 : 0.08;
          tmpEuler.set(Math.sin(time * 0.7) * 0.03, glance, Math.sin(time * 0.6) * 0.025, 'YXZ');
          tmpQuat.setFromEuler(tmpEuler);
          if (activeDriverAnimated) {
            activeDriverHead.quaternion.multiply(tmpQuat);
          } else {
            activeDriverHead.quaternion.copy(activeDriverHeadBaseQuat).multiply(tmpQuat);
          }
        }
      }

      // Animate Backseat Hollow Walker Stowaways rising smoothly into view under Floodlight
      for (let i = 0; i < activeCrawlers.length; i++) {
        const cr = activeCrawlers[i];
        const baseY = (cr.userData.baseY as number) ?? 0.0;
        const maxRise = (cr.userData.maxRise as number) ?? 0.13;
        const targetY = floodlightOn ? baseY + maxRise : baseY - 0.05;
        cr.position.y = THREE.MathUtils.lerp(cr.position.y, targetY, 0.09);
        cr.rotation.z = Math.sin(time * 3.4 + i * 2.1) * (floodlightOn ? 0.06 : 0.02);
      }

      for (const tm of activeThermalMats) {
        tm.uniforms.uTime.value = time;
      }

      // Rear-Alley Animated Hollow Walker Prowler (visible on breaches AND proactive rear_decoy_stalker on CAM-02!)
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
      if (prowling) {
        const pounding = breachPhase === 'pounding_rear';
        prowlerWalkAction.setEffectiveWeight(pounding ? 0.15 : 1.0);
        prowlerSkillAction.setEffectiveWeight(pounding ? 1.0 : 0.0);
        prowler.mixer.update(dt);
        const px = THREE.MathUtils.lerp(2.6, 0.02, prowlerProgress);
        const pz = THREE.MathUtils.lerp(5.8, 1.62, prowlerProgress);
        const py = THREE.MathUtils.lerp(-0.02, 0.36, prowlerProgress);
        prowlerGroup.position.set(px, py, pz);
        prowlerGroup.rotation.y = Math.PI + Math.sin(time * 3.1) * 0.04;
        prowlerLightsGroup.position.copy(prowlerGroup.position);
        prowlerLightsGroup.quaternion.copy(prowlerGroup.quaternion);
        prowlerRimLight.intensity = 1.85;
      } else {
        prowlerRimLight.intensity = 0.0;
      }

      // Front-Window Animated Hollow Walker Breach (rises strictly outside Z = -0.87 Shutter!)
      const frontAttack =
        breachPhase === 'scratching_front' ||
        breachPhase === 'front_lunge' ||
        (breachPhase === 'retreating' && frontLungeProgress > 0.02);
      frontBreachGroup.visible = frontAttack;
      if (frontAttack) {
        frontBreach.mixer.update(dt);
        const riseT = Math.min(1.0, frontLungeProgress * 1.45);
        const fy = THREE.MathUtils.lerp(-0.55, 0.14, riseT) + Math.sin(time * 16) * 0.02;
        const fz = THREE.MathUtils.lerp(-1.42, -1.28, frontLungeProgress);
        frontBreachGroup.position.set(0.02, fy, fz);
        frontBreachGroup.rotation.y = 0;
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
