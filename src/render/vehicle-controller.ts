import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { REMIX } from '../remix.config.ts';
import type {
  BreachPhase,
  EncounterSpec,
  SideWindowSide,
  VehicleModelId,
} from '../sim/types.ts';
import { createCharacterRigFactory } from './character-rigs.ts';
import { timeStep } from './load-times.ts';
import {
  alignRigHeadToCar,
  cacheMonsterBarrierBones,
  type DriverSeatingController,
  poseMonsterAgainstBarrier,
  poseSleepingPassengerRig,
  selectGripStyle,
  setupDriverSeating,
  updateDriverSeatingMotion,
} from './driver-seating.ts';
import { createVehicleOpticsAssembly } from './vehicle-headlights.ts';
import { disposeObjectResources } from './render-lifecycle.ts';
import { letPageDraw } from './warm-up.ts';
import {
  createCabinDashboardKit,
  createWindshieldWiperKit,
  enhanceVehiclePaintMaterial,
  LAYER_HIDE_IN_MIRROR,
  LAYER_MIRROR_ONLY,
  LAYER_THERMAL,
  makeLicensePlateTexture,
  makeThermalMaterial,
  normalizeVehiclePrototypeMaterials,
  setObjectLayerRecursive,
  VEHICLE_SPECS,
} from './vehicle-specs.ts';

export {
  getVehicleStopX,
  LAYER_HIDE_IN_MIRROR,
  LAYER_MAIN,
  LAYER_MIRROR_ONLY,
  LAYER_THERMAL,
  VEHICLE_SPECS,
  type VehicleCabinSpec,
} from './vehicle-specs.ts';

export interface VehicleSystem {
  carRoot: THREE.Group;
  prowlerGroup: THREE.Group;
  frontBreachGroup: THREE.Group;
  sideBreachGroup: THREE.Group;
  jumpscareGroup: THREE.Group;
  loadEncounter: (enc: EncounterSpec) => void;
  /** Uploads every texture, then runs `drawAll` with every rig in view. */
  warmup: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, drawAll: () => Promise<void>) => Promise<void>;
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
  dispose: () => void;
}

function clearGroup(g: THREE.Group): void {
  while (g.children.length > 0) {
    g.remove(g.children[0]);
  }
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
      normalizeVehiclePrototypeMaterials(root, id, paintTimeUniform);
      vehicleModels.set(id, root);
    }),
  ]);

  await letPageDraw();
  const built = timeStep('build cars and people');
  const rigs = createCharacterRigFactory({
    civiliansGltf,
    characterGltf,
    animsGltf,
    hollowGltf,
    doctorGltf,
  });
  const {
    drivingClip,
    sittingClip,
    hollowClips,
    buildMakeHumanRig,
    buildDoctorSeatedRig,
    buildHollowWalkerRig,
    buildCrouchedHollowStowaway,
    buildJumpscareRig,
  } = rigs;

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
  prowler.rig.scale.setScalar(REMIX.monsters.size);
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
  frontBreach.rig.scale.setScalar(REMIX.monsters.size);
  const frontBarrierBones = cacheMonsterBarrierBones(frontBreach.rig);
  frontBreachGroup.add(frontBreach.rig);
  frontBreachGroup.visible = false;
  scene.add(frontBreachGroup);
  onAttachBounce?.(frontBreachGroup);

  // Side-Window Knocker Rig (barrier-clamped strictly outside x = +/-1.20 Left/Right glass!)
  const sideBreachGroup = new THREE.Group();
  const sideBreach = buildHollowWalkerRig('Walking', 0.30);
  sideBreach.rig.scale.setScalar(REMIX.monsters.size);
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

  // Visceral Close-Up Jumpscare Rig (Hollow Walker head & splayed claws dead-center in lens)
  const jumpscareGroup = new THREE.Group();
  const scareRig = buildJumpscareRig();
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

  /**
   * Boot-time complete shader & texture pre-warm: temporarily reveals all breach rigs
   * (prowler, front breach, jumpscare) and car slots, compiles every GLSL program across
   * main camera + CRT channels + Convex Mirror, then restores hidden state so the first
   * Deny -> Monster attack triggers ZERO GLSL compilation stalls!
   */
  async function warmup(
    renderer: THREE.WebGLRenderer,
    rootScene: THREE.Scene,
    drawAll: () => Promise<void>,
  ): Promise<void> {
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
    const uploaded = timeStep('upload pictures');
    uploadFromRoot(rootScene);
    for (const proto of vehicleModels.values()) uploadFromRoot(proto);
    uploadFromRoot(civiliansGltf.scene);
    uploadFromRoot(characterGltf.scene);
    uploadFromRoot(hollowGltf.scene);
    uploadFromRoot(doctorGltf.scene);
    uploaded();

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

    try {
      await drawAll();
    } finally {
      carRoot.visible = prevCar;
      prowlerGroup.visible = prevProwler;
      frontBreachGroup.visible = prevFront;
      sideBreachGroup.visible = prevSide;
      jumpscareGroup.visible = prevJump;
    }
  }

  built();
  return {
    carRoot,
    prowlerGroup,
    frontBreachGroup,
    sideBreachGroup,
    jumpscareGroup,
    loadEncounter,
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
        const [targetR, targetG, targetB] = floodlightOn
          ? REMIX.monsters.hiddenLitColor
          : REMIX.monsters.hiddenColor;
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
    dispose() {
      disposeEncounterResources();
      optics.dispose();
      sharedPlateGeo.dispose();
      sharedPlateBracketGeo.dispose();
      sharedPlateBracketMat.dispose();
      sharedTagLampGeo.dispose();
      sharedTagLampMat.dispose();
      sharedThermalHullGeo.dispose();
      sharedThermalEngineGeo.dispose();
      sharedThermalHeadGeo.dispose();
      disposeObjectResources(sharedDashKit.group);
      disposeObjectResources(sharedWiperKit.group);
      for (const proto of vehicleModels.values()) {
        disposeObjectResources(proto);
      }
      vehicleModels.clear();
      disposeObjectResources(civiliansGltf.scene);
      disposeObjectResources(characterGltf.scene);
      disposeObjectResources(hollowGltf.scene);
      disposeObjectResources(doctorGltf.scene);
    },
  };
}
