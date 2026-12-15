import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BreachPhase, EncounterSpec, VehicleModelId } from '../sim/types.ts';

/**
 * Three.js Layer Architecture for BOOTH 9:
 *   Layer 0: Main reality (visible to player eye, approach cam, rear CCTV, convex mirror)
 *   Layer 1: Normal-only meshes (hidden from Convex Mirror when mirrorAnomaly === 'empty_seat' or 'neck_tilt'!)
 *   Layer 2: Mirror-only horror meshes (ONLY visible inside the live Exterior Convex Mirror!)
 *   Layer 3: Dedicated GPU Thermal FLIR proxies (rendered ONLY by the Overhead Thermal Camera!)
 */
export const LAYER_MAIN = 0;
export const LAYER_HIDE_IN_MIRROR = 1;
export const LAYER_MIRROR_ONLY = 2;
export const LAYER_THERMAL = 3;

interface LampSpec {
  head: [number, number, number, number, number];
  tail: [number, number, number, number, number];
  seatY: number;
  seatZ: number;
  backZ: number;
  plateFrontY: number;
  plateFrontZ: number;
  plateRearY: number;
  plateRearZ: number;
  hasLightbar?: boolean;
  lightbarY?: number;
  lightbarZ?: number;
}

const VEHICLE_SPECS: Record<VehicleModelId, LampSpec> = {
  sedan: {
    head: [0.585, 0.681, 2.293, 0.38, 0.21],
    tail: [0.65, 0.71, -2.373, 0.29, 0.18],
    seatY: 0.44, seatZ: 0.14, backZ: -0.72,
    plateFrontY: 0.44, plateFrontZ: 2.52, plateRearY: 0.56, plateRearZ: -2.52,
  },
  wagon: {
    head: [0.60, 0.677, 2.209, 0.38, 0.22],
    tail: [0.65, 0.71, -2.364, 0.29, 0.18],
    seatY: 0.45, seatZ: 0.12, backZ: -0.74,
    plateFrontY: 0.44, plateFrontZ: 2.53, plateRearY: 0.56, plateRearZ: -2.53,
  },
  hatch: {
    head: [0.58, 0.64, 2.003, 0.27, 0.22],
    tail: [0.61, 0.758, -2.052, 0.29, 0.16],
    seatY: 0.42, seatZ: 0.10, backZ: -0.68,
    plateFrontY: 0.40, plateFrontZ: 2.18, plateRearY: 0.54, plateRearZ: -2.18,
  },
  pickup: {
    head: [0.621, 0.66, 2.057, 0.32, 0.27],
    tail: [0.648, 0.672, -2.214, 0.17, 0.20],
    seatY: 0.50, seatZ: 0.24, backZ: -1.15,
    plateFrontY: 0.42, plateFrontZ: 2.38, plateRearY: 0.50, plateRearZ: -2.38,
  },
  van: {
    head: [0.665, 0.972, 2.405, 0.34, 0.19],
    tail: [0.755, 0.959, -2.422, 0.26, 0.23],
    seatY: 0.68, seatZ: 0.72, backZ: -0.78,
    plateFrontY: 0.54, plateFrontZ: 2.48, plateRearY: 0.62, plateRearZ: -2.48,
  },
  police: {
    head: [0.585, 0.681, 2.257, 0.38, 0.21],
    tail: [0.65, 0.71, -2.410, 0.29, 0.18],
    seatY: 0.46, seatZ: 0.14, backZ: -0.72,
    plateFrontY: 0.44, plateFrontZ: 2.56, plateRearY: 0.56, plateRearZ: -2.56,
    hasLightbar: true, lightbarY: 1.48, lightbarZ: -0.22,
  },
  taxi: {
    head: [0.722, 1.004, 2.566, 0.38, 0.28],
    tail: [0.831, 0.97, -2.526, 0.19, 0.16],
    seatY: 0.56, seatZ: 0.20, backZ: -0.74,
    plateFrontY: 0.48, plateFrontZ: 2.68, plateRearY: 0.58, plateRearZ: -2.68,
  },
  ambulance: {
    head: [0.665, 0.962, 2.467, 0.34, 0.19],
    tail: [0.753, 0.945, -2.365, 0.26, 0.23],
    seatY: 0.72, seatZ: 0.76, backZ: -0.82,
    plateFrontY: 0.54, plateFrontZ: 2.54, plateRearY: 0.62, plateRearZ: -2.54,
    hasLightbar: true, lightbarY: 2.20, lightbarZ: 1.12,
  },
};

/**
 * Custom FLIR Ironbow Thermal Shader for the live Overhead Thermal Camera (Layer 3):
 *   heat ~ 0.05 -> icy cold dead blue-black (dead corpses / cold mimics / ice chest)
 *   heat ~ 0.35 -> cool indigo-purple (cold rain-soaked car chassis)
 *   heat ~ 0.65 -> warm engine red-orange
 *   heat ~ 0.92 -> living warm human gold-yellow
 *   heat ~ 1.00 -> scorching anomalous white-hot!!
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
        vec3 c0 = vec3(0.02, 0.03, 0.14); // freezing dead indigo
        vec3 c1 = vec3(0.18, 0.06, 0.42); // cool purple
        vec3 c2 = vec3(0.72, 0.10, 0.28); // warm crimson
        vec3 c3 = vec3(0.98, 0.54, 0.06); // hot orange
        vec3 c4 = vec3(1.00, 0.96, 0.72); // living yellow-white
        vec3 c5 = vec3(1.00, 1.00, 1.00); // scorching anomaly
        if (t < 0.22) return mix(c0, c1, t / 0.22);
        if (t < 0.48) return mix(c1, c2, (t - 0.22) / 0.26);
        if (t < 0.74) return mix(c2, c3, (t - 0.48) / 0.26);
        if (t < 0.92) return mix(c3, c4, (t - 0.74) / 0.18);
        return mix(c4, c5, (t - 0.92) / 0.08);
      }

      void main() {
        float rim = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float pulse = sin(uTime * 3.5) * 0.025 * step(0.85, uHeat);
        // Core is hottest, edges slightly cooler for authentic FLIR thermal readability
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

export interface VehicleSystem {
  carRoot: THREE.Group;
  prowlerGroup: THREE.Group;
  frontBreachGroup: THREE.Group;
  jumpscareGroup: THREE.Group;
  loadEncounter: (enc: EncounterSpec) => void;
  clearEncounter: () => void;
  getCabinFocusY: () => number;
  getDriverWindowLocalZ: () => number;
  update: (params: {
    time: number;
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
): Promise<VehicleSystem> {
  const carRoot = new THREE.Group();
  carRoot.position.set(36, -0.21, laneZ);
  // Car travels from +X toward -X -> native +Z forward rotates by -PI/2 around Y!
  // Thus local -X (US driver side!) points cleanly toward +Z (BOOTH 9 SERVICE WINDOW)!
  carRoot.rotation.y = -Math.PI / 2;
  scene.add(carRoot);

  // Preload all 8 real vehicle GLBs + 3 sculpted Blender entity rigs cleanly in parallel
  const vehicleModels = new Map<VehicleModelId, THREE.Group>();
  const modelIds: VehicleModelId[] = ['sedan', 'wagon', 'pickup', 'van', 'police', 'taxi', 'ambulance', 'hatch'];

  const [driverGltf, mimicGltf, crawlerGltf] = await Promise.all([
    loader.loadAsync('./models/driver_normal.glb'),
    loader.loadAsync('./models/entity_mimic.glb'),
    loader.loadAsync('./models/entity_crawler.glb'),
    ...modelIds.map(async (id) => {
      const gltf = await loader.loadAsync(`./models/traffic/${id}.glb`);
      const root = gltf.scene;
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.castShadow = true;
        o.receiveShadow = true;
        const m = o.material as THREE.MeshStandardMaterial;
        if (!m || !m.name) return;
        if (m.name === 'Body') {
          // Wet rain-slicked automotive clearcoat finish!
          const phys = new THREE.MeshPhysicalMaterial({
            color: m.color ? m.color.clone() : new THREE.Color(0x444c54),
            map: m.map,
            roughness: 0.24,
            metalness: 0.35,
            clearcoat: 0.92,
            clearcoatRoughness: 0.10,
            envMapIntensity: 1.25,
          });
          phys.name = 'Body';
          o.material = phys;
        } else if (m.name === 'Glass') {
          // Translucent dark rain-wet side windows so you can peer inside with Floodlight!
          const glass = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(0x0c1318),
            roughness: 0.08,
            metalness: 0.1,
            transparent: true,
            opacity: 0.42,
            clearcoat: 1.0,
            envMapIntensity: 1.4,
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

  // Persistent car sub-groups
  const chassisSlot = new THREE.Group();
  const interiorSlot = new THREE.Group();
  const mirrorOnlySlot = new THREE.Group();
  const thermalSlot = new THREE.Group();
  const plateSlot = new THREE.Group();
  carRoot.add(chassisSlot, interiorSlot, mirrorOnlySlot, thermalSlot, plateSlot);

  // Twin Live Headlight SpotLights + Volumetric Mist Cones!
  const headLightL = new THREE.SpotLight(0xfff0cc, 18.0, 26, Math.PI / 5.2, 0.55, 1.4);
  const headLightR = new THREE.SpotLight(0xfff0cc, 18.0, 26, Math.PI / 5.2, 0.55, 1.4);
  const headTargetL = new THREE.Object3D();
  const headTargetR = new THREE.Object3D();
  headTargetL.position.set(-0.55, 0.2, 14.0);
  headTargetR.position.set(0.55, 0.2, 14.0);
  headLightL.target = headTargetL;
  headLightR.target = headTargetR;
  carRoot.add(headLightL, headLightR, headTargetL, headTargetR);

  // Volumetric headlight fog cones
  const coneGeo = new THREE.ConeGeometry(1.45, 7.8, 18, 1, true);
  coneGeo.translate(0, -3.9, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffe8b8,
    transparent: true,
    opacity: 0.075,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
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

  // Emergency Lightbar Flashing PointLights (Police / Ambulance)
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
  carRoot.add(emergRedLight, emergBlueLight, emergRedBulb, emergBlueBulb);

  // Subtle dim interior cab dome light (dramatically boosted when player blasts Floodlight!)
  const cabLight = new THREE.PointLight(0xdceeff, 0.45, 3.4, 1.8);
  cabLight.position.set(0, 1.24, -0.15);
  carRoot.add(cabLight);

  // Active references for animation
  let activeEncounter: EncounterSpec | null = null;
  let activeDriverHead: THREE.Object3D | null = null;
  let activeDriverJaw: THREE.Object3D | null = null;
  let activeCrawlers: THREE.Object3D[] = [];
  let activeThermalMats: THREE.ShaderMaterial[] = [];

  // Rear-Alley Prowler Rig (walks in world space behind Booth 9, visible on CAM-02 & rear peephole!)
  const prowlerGroup = new THREE.Group();
  const prowlerRig = mimicGltf.scene.clone(true);
  prowlerRig.scale.setScalar(1.0);
  prowlerGroup.add(prowlerRig);
  prowlerGroup.visible = false;
  scene.add(prowlerGroup);

  // Front-Window Breach Rig (slams hands & unhinged jaw right against front rain glass!)
  const frontBreachGroup = new THREE.Group();
  const frontRig = mimicGltf.scene.clone(true);
  frontBreachGroup.add(frontRig);
  frontBreachGroup.visible = false;
  scene.add(frontBreachGroup);

  // Visceral Close-Up Jumpscare Rig (facing STRAIGHT AT CAMERA +Z -> camera looks along -Z!)
  const jumpscareGroup = new THREE.Group();
  const scareRig = mimicGltf.scene.clone(true);
  scareRig.position.set(0, -1.87, 0);
  scareRig.rotation.y = 0; // Face (+Z) directly into camera lens!
  jumpscareGroup.add(scareRig);
  const scareLight = new THREE.PointLight(0xd9b08a, 3.2, 2.4, 1.6);
  scareLight.position.set(0.08, -0.20, 0.34);
  const scareRim = new THREE.PointLight(0xb81814, 2.4, 2.5, 1.6);
  scareRim.position.set(-0.28, 0.16, 0.10);
  jumpscareGroup.add(scareLight, scareRim);
  jumpscareGroup.visible = false;
  scene.add(jumpscareGroup);

  function clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      g.remove(g.children[0]);
    }
  }

  function loadEncounter(enc: EncounterSpec): void {
    activeEncounter = enc;
    activeDriverHead = null;
    activeDriverJaw = null;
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
      // Tint car body paint color cleanly per encounter (skip police/ambulance liveries)
      if (enc.vehicle !== 'police' && enc.vehicle !== 'ambulance') {
        carClone.traverse((o) => {
          if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'Body') {
            const m = (o.material as THREE.MeshPhysicalMaterial).clone();
            m.color.setHex(enc.paintHex);
            o.material = m;
          }
        });
      }
      chassisSlot.add(carClone);
    }

    // Position headlights, volumetric beams & taillights from exact TrafficLamps specs!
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

    // Front & Rear Readable License Plates!
    const plateTex = makeLicensePlateTexture(enc.actualPlate);
    const plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.35,
      metalness: 0.2,
      emissiveMap: plateTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.25,
    });
    const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.20), plateMat);
    frontPlate.position.set(0, spec.plateFrontY, spec.plateFrontZ);
    plateSlot.add(frontPlate);

    const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.20), plateMat);
    rearPlate.position.set(0, spec.plateRearY, spec.plateRearZ);
    rearPlate.rotation.y = Math.PI;
    plateSlot.add(rearPlate);

    // Mount Driver Silhouette inside Left Driver Seat (local X = -0.38 -> faces BOOTH 9 window!)
    const driverRig =
      enc.driverType === 'mimic' ? mimicGltf.scene.clone(true) : driverGltf.scene.clone(true);
    if (enc.driverType === 'mimic') {
      // Properly seat tall mimic inside cab so head aligns cleanly through side window (never above roof!)
      driverRig.position.set(-0.38, spec.seatY - 1.24, spec.seatZ);
    } else {
      driverRig.position.set(-0.38, spec.seatY - 0.10, spec.seatZ);
    }
    // Slight turn toward booth service window (-X is booth side!)
    driverRig.rotation.y = -0.45;
    activeDriverHead = driverRig.getObjectByName('HeadPivot') ?? null;
    activeDriverJaw = driverRig.getObjectByName('JawPivot') ?? null;

    // If mirrorAnomaly hides or replaces the driver in the live Exterior Convex Mirror, put normal driver on Layer 1!
    if (enc.mirrorAnomaly === 'empty_seat' || enc.mirrorAnomaly === 'neck_tilt') {
      setObjectLayerRecursive(driverRig, LAYER_HIDE_IN_MIRROR, true);
    }
    interiorSlot.add(driverRig);

    // Mirror-Only Horror Entities (Layer 2 -> ONLY rendered inside the Exterior Convex Mirror!)
    if (enc.mirrorAnomaly === 'neck_tilt') {
      const mRig = mimicGltf.scene.clone(true);
      mRig.position.set(-0.38, spec.seatY - 1.22, spec.seatZ);
      mRig.rotation.y = -Math.PI / 2; // Staring dead sideways straight into the mirror!
      const mh = mRig.getObjectByName('HeadPivot');
      if (mh) mh.rotation.z = 1.25; // Sickening broken neck tilt!
      const mj = mRig.getObjectByName('JawPivot');
      if (mj) mj.rotation.x = 0.68;
      setObjectLayerRecursive(mRig, LAYER_MIRROR_ONLY, true);
      mirrorOnlySlot.add(mRig);
    } else if (enc.mirrorAnomaly === 'looming_shadow') {
      const mRig = mimicGltf.scene.clone(true);
      mRig.position.set(-0.14, spec.seatY - 1.15, spec.backZ + 0.18);
      mRig.rotation.y = -Math.PI / 2.2;
      const mj = mRig.getObjectByName('JawPivot');
      if (mj) mj.rotation.x = 0.55;
      setObjectLayerRecursive(mRig, LAYER_MIRROR_ONLY, true);
      mirrorOnlySlot.add(mRig);
    }

    // Visible Backseat Crawlers (crouched behind headrests; rise smoothly with splayed claws under Floodlight!)
    if (enc.anomaly === 'backseat_stowaways' || enc.anomaly === 'final_mimic') {
      const offsets: Array<[number, number]> =
        enc.anomaly === 'backseat_stowaways'
          ? [[-0.40, spec.backZ], [0.02, spec.backZ + 0.08], [0.38, spec.backZ - 0.04]]
          : [[0.0, spec.backZ]];
      for (const [cx, cz] of offsets) {
        const cr = crawlerGltf.scene.clone(true);
        cr.position.set(cx, spec.seatY - 0.24, cz);
        cr.rotation.y = -Math.PI / 2.2;
        cr.userData.baseY = spec.seatY - 0.24;
        interiorSlot.add(cr);
        activeCrawlers.push(cr);
      }
    }

    // Build REAL GPU Thermal Proxies on Layer 3 (Car Hull + Hot Engine Block + All Passenger Heat Signatures!)
    const hullMat = makeThermalMaterial(0.28);
    const engineMat = makeThermalMaterial(0.66);
    activeThermalMats.push(hullMat, engineMat);

    // Translucent thermal wireframe/chassis silhouette so you clearly recognize the car on FLIR!
    const hullMesh = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.92, 4.35), hullMat);
    hullMesh.position.set(0, 0.62, 0);
    hullMesh.layers.set(LAYER_THERMAL);
    thermalSlot.add(hullMesh);

    const engineMesh = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.52, 0.96), engineMat);
    engineMesh.position.set(0, 0.65, 1.55);
    engineMesh.layers.set(LAYER_THERMAL);
    thermalSlot.add(engineMesh);

    // Individual thermal body blobs (living warm humans, scorching backseat crawlers, or ice-cold dead mimics!)
    for (const t of enc.thermalTargets) {
      const tm = makeThermalMaterial(t.heat);
      activeThermalMats.push(tm);
      const geo =
        t.kind === 'icebox'
          ? new THREE.BoxGeometry(t.scale[0], t.scale[1], t.scale[2])
          : new THREE.CapsuleGeometry(t.scale[0] * 0.45, t.scale[1] * 0.48, 8, 12);
      const body = new THREE.Mesh(geo, tm);
      body.position.set(t.x, t.y + 0.36, t.z);
      body.layers.set(LAYER_THERMAL);
      thermalSlot.add(body);

      if (t.kind === 'human' || t.kind === 'crawler') {
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 12, 10), tm);
        head.position.set(t.x, t.y + 0.36 + t.scale[1] * 0.45, t.z);
        head.layers.set(LAYER_THERMAL);
        thermalSlot.add(head);
      }
    }
  }

  function clearEncounter(): void {
    activeEncounter = null;
    clearGroup(chassisSlot);
    clearGroup(interiorSlot);
    clearGroup(mirrorOnlySlot);
    clearGroup(thermalSlot);
    clearGroup(plateSlot);
  }

  return {
    carRoot,
    prowlerGroup,
    frontBreachGroup,
    jumpscareGroup,
    loadEncounter,
    clearEncounter,
    getCabinFocusY() {
      const spec = activeEncounter ? VEHICLE_SPECS[activeEncounter.vehicle] : VEHICLE_SPECS.sedan;
      return spec.seatY + 0.62;
    },
    getDriverWindowLocalZ() {
      const spec = activeEncounter ? VEHICLE_SPECS[activeEncounter.vehicle] : VEHICLE_SPECS.sedan;
      return spec.seatZ;
    },
    update({
      time,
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
      // Subtle running engine vibration while stopped - car sits at Y = +0.02 so cabin aligns squarely inside window!
      const idleVib = carVisible && Math.abs(carX - 0.35) < 0.2 ? Math.sin(time * 48) * 0.003 : 0;
      carRoot.position.set(carX, 0.02 + idleVib, laneZ);

      const showHead = carVisible && carLightsOn;
      headLightL.intensity = showHead ? 20.0 : 0;
      headLightR.intensity = showHead ? 20.0 : 0;
      beamConeL.visible = showHead;
      beamConeR.visible = showHead;
      headGlowL.visible = showHead;
      headGlowR.visible = showHead;
      tailGlowL.visible = carVisible;
      tailGlowR.visible = carVisible;
      // Brake lights flare bright when braking into Booth 9 or holding stopped; backup lamps glow when reversing!
      const braking = carPhase === 'stopped' || (carPhase === 'approaching' && carX < 7.5);
      tailGlowMat.color.setRGB(braking ? 4.2 : 2.1, braking ? 0.22 : 0.12, braking ? 0.14 : 0.08);
      const reversing = carPhase === 'reversing_out';
      revGlowL.visible = carVisible && reversing;
      revGlowR.visible = carVisible && reversing;

      // Emergency strobe alternation (Police cruiser)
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

      // Cab lighting spikes dramatically when Floodlight cuts into the car (crisp moody contrast, never blown out!)
      cabLight.intensity = carVisible ? (floodlightOn ? 2.4 : 0.38) : 0;

      // Animate driver subtle breathing / uncanny head-snap under floodlight!
      if (activeDriverHead && activeEncounter) {
        if (activeEncounter.driverType === 'mimic' && floodlightOn) {
          // Sharp unsettling head turn directly at booth + jaw slowly unhinges!
          activeDriverHead.rotation.y = THREE.MathUtils.lerp(activeDriverHead.rotation.y, -1.15, 0.14);
          activeDriverHead.rotation.z = Math.sin(time * 22) * 0.08 + 0.34;
          if (activeDriverJaw) activeDriverJaw.rotation.x = THREE.MathUtils.lerp(activeDriverJaw.rotation.x, 0.62, 0.10);
        } else {
          activeDriverHead.rotation.y = Math.sin(time * 0.9) * 0.14 - 0.25;
          activeDriverHead.rotation.z = Math.sin(time * 0.6) * 0.03;
          if (activeDriverJaw) activeDriverJaw.rotation.x = THREE.MathUtils.lerp(activeDriverJaw.rotation.x, 0.04, 0.12);
        }
      }

      // Animate Backseat Crawlers rising smoothly into view when Floodlight hits the backseat!
      for (let i = 0; i < activeCrawlers.length; i++) {
        const cr = activeCrawlers[i];
        const baseY = (cr.userData.baseY as number) ?? 0.20;
        const targetY = floodlightOn ? baseY + 0.24 : baseY - 0.05;
        cr.position.y = THREE.MathUtils.lerp(cr.position.y, targetY, 0.09);
        cr.rotation.z = Math.sin(time * 4.2 + i * 2.1) * (floodlightOn ? 0.08 : 0.02);
      }

      // Update thermal pulse shaders
      for (const tm of activeThermalMats) {
        tm.uniforms.uTime.value = time;
      }

      // Rear-Alley Prowler stalking across CAM-02 straight toward Booth 9 Rear Steel Door (Z = +1.05)!
      // Stops cleanly at pz = 1.66 so raised crooked talons & shadowed face press cleanly OUTSIDE wire peephole!
      const prowling = breachPhase === 'exiting_car' || breachPhase === 'stalking_rear' || breachPhase === 'pounding_rear' || (breachPhase === 'retreating' && prowlerProgress > 0.02);
      prowlerGroup.visible = prowling;
      if (prowling) {
        const px = THREE.MathUtils.lerp(2.6, 0.02, prowlerProgress);
        const pz = THREE.MathUtils.lerp(5.8, 1.84, prowlerProgress);
        const limpBob = Math.abs(Math.sin(time * 5.2)) * 0.06 * (prowlerProgress < 0.98 ? 1 : 0);
        prowlerGroup.position.set(px, -0.24 + limpBob, pz);
        // Face straight toward the rear door peephole (-Z)!
        prowlerGroup.rotation.y = Math.PI + Math.sin(time * 3.1) * 0.05;
        const pHead = prowlerRig.getObjectByName('HeadPivot');
        if (pHead) pHead.rotation.z = 0.22 + Math.sin(time * 7.5) * 0.08;
        const pArmL = prowlerRig.getObjectByName('ArmLPivot');
        const pArmR = prowlerRig.getObjectByName('ArmRPivot');
        if (breachPhase === 'pounding_rear') {
          const bang = Math.sin(time * 18.0);
          if (pArmL) pArmL.rotation.x = -0.82 + bang * 0.24;
          if (pArmR) pArmR.rotation.x = -0.82 - bang * 0.24;
        } else {
          if (pArmL) pArmL.rotation.x = -0.25 + Math.sin(time * 5.2) * 0.22;
          if (pArmR) pArmR.rotation.x = -0.25 - Math.sin(time * 5.2) * 0.22;
        }
      }

      // Front-Window Breach Entity rises right out of the dark rain alley BETWEEN vehicle & service glass!
      // Stays strictly between Z = -1.35 and -1.24 (outside wide vans AND cleanly outside Z = -0.87 Steel Shutter!)
      const frontAttack = breachPhase === 'scratching_front' || breachPhase === 'front_lunge' || (breachPhase === 'retreating' && frontLungeProgress > 0.02);
      frontBreachGroup.visible = frontAttack;
      if (frontAttack) {
        const riseT = Math.min(1.0, frontLungeProgress * 1.45);
        const fy = THREE.MathUtils.lerp(-1.18, -0.38, riseT) + Math.sin(time * 16) * 0.025;
        const fz = THREE.MathUtils.lerp(-1.35, -1.26, frontLungeProgress);
        frontBreachGroup.position.set(0.02, fy, fz);
        frontBreachGroup.rotation.y = 0; // Facing straight into booth (+Z)!
        const fh = frontRig.getObjectByName('HeadPivot');
        const fj = frontRig.getObjectByName('JawPivot');
        const faL = frontRig.getObjectByName('ArmLPivot');
        const faR = frontRig.getObjectByName('ArmRPivot');
        if (fh) fh.rotation.z = -0.18 + Math.sin(time * 24) * 0.10;
        if (fj) fj.rotation.x = 0.82;
        // Raised claws scraping outside rain glass without ever piercing Z = -0.87 shutter plane!
        if (faL) faL.rotation.x = -0.68 + Math.sin(time * 14) * 0.16;
        if (faR) faR.rotation.x = -0.68 - Math.sin(time * 14) * 0.16;
      }

      // Visceral Jumpscare Face-Lunge locked directly in front of camera lens!
      jumpscareGroup.visible = jumpscareActive;
      if (jumpscareActive) {
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        const lungeDist = THREE.MathUtils.lerp(0.38, 0.56, Math.min(1, jumpscareTimer / 1.55));
        jumpscareGroup.position.copy(camera.position).addScaledVector(fwd, lungeDist);
        jumpscareGroup.quaternion.copy(camera.quaternion);
        jumpscareGroup.position.x += (Math.random() - 0.5) * 0.018;
        jumpscareGroup.position.y += (Math.random() - 0.5) * 0.018 - 0.02;
        const jJaw = scareRig.getObjectByName('JawPivot');
        const jHead = scareRig.getObjectByName('HeadPivot');
        if (jJaw) jJaw.rotation.x = 0.88 + Math.sin(time * 42) * 0.12;
        if (jHead) jHead.rotation.z = (jumpscareOrigin === 'rear' ? -0.18 : 0.18) + Math.sin(time * 34) * 0.10;
      }

      const distToWindow = Math.abs(carX - 0.35);
      const headlightFactor = showHead ? THREE.MathUtils.clamp(1.0 - distToWindow / 22.0, 0.0, 1.0) : 0.0;
      return { emergencyRed, emergencyBlue, headlightFactor };
    },
  };
}
