import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { BoothAudioEngine } from './audio/audio-engine.ts';
import {
  computeShiftScore,
  reportEndlessVehicles,
  reportShiftScore,
  resetOwaReporter,
} from './game/owa-bridge.ts';
import { createAtmosphereFxSystem } from './render/atmosphere-fx.ts';
import { createBoothBounceLightSystem } from './render/booth-bounce-light.ts';
import { createBoothHardware, type InteractAction } from './render/booth-hardware.ts';
import { installDarkLightSkip } from './render/dark-light-skip.ts';
import { applyCyclesLightmapsToBooth, loadBoothLightMaps } from './render/lightmap-material.ts';
import { createBoothPostPipeline } from './render/post-pipeline.ts';
import {
  createVehicleSystem,
  getVehicleStopX,
  LAYER_HIDE_IN_MIRROR,
  LAYER_MAIN,
} from './render/vehicle-controller.ts';
import { createWetHighwaySystem } from './render/wet-highway.ts';
import {
  EXTRA_ANOMALY_ENCOUNTERS,
  EXTRA_SAFE_ENCOUNTERS,
  generateShiftDeck,
  SHIFT_ENCOUNTERS,
} from './sim/encounters.ts';
import { ShiftSim } from './sim/shift-sim.ts';
import type { BoothManifest, CameraStation } from './sim/types.ts';
import { BoothHud } from './ui/hud.ts';

declare global {
  interface Window {
    __BOOTH9__?: {
      sim: ShiftSim;
      startShift: (endless?: boolean, guidedTutorial?: boolean) => void;
      stageShot: (preset: string) => void;
      bounceStats?: {
        pageCount: number;
        textureBytes: number;
        bakeMs: number;
        lightCount: number;
        patchCount: number;
      };
    };
  }
}

async function boot(): Promise<void> {
  // Color-gated dark-light skip: permanently visible lights at intensity 0 skip PBR shading cleanly!
  installDarkLightSkip();

  const canvas = document.getElementById('viewport') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // AgX handled in BoothFilmPass!
  renderer.shadowMap.enabled = false;

  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  const lowPowerSoftwareGl = /swiftshader|llvmpipe|software/i.test(gpuStr);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03060a);
  scene.fog = new THREE.FogExp2(0x05090f, 0.048);

  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.08, 120);
  // Player camera sees Main (0) + HideInMirror (1), NEVER MirrorOnly (2) or Thermal (3)
  camera.layers.enable(LAYER_MAIN);
  camera.layers.enable(LAYER_HIDE_IN_MIRROR);

  const sim = new ShiftSim();
  const audio = new BoothAudioEngine();

  let activeStationAction: (a: InteractAction) => void = () => {};
  let bKeyHeld = false;
  let bPointerHeld = false;

  const hud = new BoothHud({
    onStart: (endless, guidedTutorial) => {
      void audio.unlock();
      resetOwaReporter();
      const deck = generateShiftDeck({ guidedTutorial, endless });
      sim.startShift(endless, guidedTutorial, deck);
    },
    onStation: (st) => {
      sim.setStation(st);
    },
    onAction: (act) => {
      void audio.unlock();
      activeStationAction(act);
    },
    onBreakerHold: (holding) => {
      void audio.unlock();
      bPointerHeld = holding;
      if (holding) {
        sim.setBreakerResetHolding(true);
      } else if (!bKeyHeld) {
        sim.setBreakerResetHolding(false);
      }
    },
    onToggleMute: () => {
      audio.setMuted(!audio.muted);
      return audio.muted;
    },
    onSkipTutorial: () => {
      sim.skipTutorial();
    },
    onToggleHelp: () => {
      sim.toggleHelp();
    },
  });

  hud.setLoadProgress(12, 'LOADING BOOTH 9 MANIFEST & PRECOMPUTING LIGHT FIELD...');

  const manifest: BoothManifest = await (await fetch('./booth_manifest.json')).json();

  // Start precomputing the 2.5D paged bounce-light volume ONCE off-thread in parallel with asset loads!
  const bounceLight = createBoothBounceLightSystem(manifest);

  const gltfLoader = new GLTFLoader();
  const ktx2Loader = new KTX2Loader().setTranscoderPath('./basis/').detectSupport(renderer);
  gltfLoader.setKTX2Loader(ktx2Loader);
  const texLoader = new THREE.TextureLoader();
  const rgbeLoader = new RGBELoader();

  const [envTex, lightmaps, boothGltf] = await Promise.all([
    rgbeLoader.loadAsync('./hdr/env_booth.hdr'),
    loadBoothLightMaps(manifest, renderer.capabilities.getMaxAnisotropy()),
    gltfLoader.loadAsync('./models/booth_world.glb'),
  ]);

  envTex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRt = pmrem.fromEquirectangular(envTex);
  scene.environment = envRt.texture;
  envTex.dispose();
  pmrem.dispose();

  hud.setLoadProgress(52, 'ASSEMBLING 2K COASTAL HIGHWAY & HIGH-FI CAST...');

  const boothRoot = boothGltf.scene;
  scene.add(boothRoot);
  const boothRefs = applyCyclesLightmapsToBooth(boothRoot, manifest, lightmaps, lowPowerSoftwareGl);

  boothRoot.traverse((o) => {
    if (o.name === 'DeskLampBulb_Glow') o.visible = false;
  });

  // Attach precomputed bounce-light probe volume to Booth 9 exterior architecture (preserving Cycles interior GI)
  boothRoot.traverse((o) => {
    if (o instanceof THREE.Mesh && manifest.meshAtlasMap[o.name] === 'booth_ext') {
      bounceLight.attach(o);
    }
  });

  const [highway, vehicles] = await Promise.all([
    createWetHighwaySystem(manifest, gltfLoader, texLoader),
    createVehicleSystem(scene, gltfLoader, manifest.anchors.laneZ, (root) => bounceLight.attach(root)),
  ]);
  ktx2Loader.dispose();
  scene.add(highway.group);
  // Apply bounce-light probe volume across wet asphalt, canopy signs, barrier gate, shutter, 2K rocks & trees!
  bounceLight.attach(highway.group);

  // Layered volumetric coastal fog banks, instanced rain streaks, splashes, exhaust plumes & breaker sparks!
  const atmosphere = createAtmosphereFxSystem(manifest, lowPowerSoftwareGl);
  scene.add(atmosphere.group);

  hud.setLoadProgress(82, 'PRE-WARMING SHADERS, THERMAL FLIR & BREACH RIGS...');

  const hardware = createBoothHardware(
    scene,
    manifest,
    boothRefs.crtPropMesh,
    boothRefs.clipboardMesh,
    boothRefs.fuseBoxMesh,
  );
  bounceLight.attach(hardware.group);

  // Wait for off-thread bounce-light precompute to finish uploading to GPU memory before warmup compile
  // (No unoccluded HemisphereLight wash: Cycles GI + precomputed bounce-light carry deep dark-noir shadows!)
  const bounceStats = await bounceLight.ready;

  const post = createBoothPostPipeline(renderer, scene, camera, lowPowerSoftwareGl);

  void audio.preload();

  const [eyeX, eyeY, eyeZ] = manifest.anchors.eye;
  camera.position.set(eyeX, eyeY, eyeZ);

  const STATION_ANGLES: Record<CameraStation, { yaw: number; pitch: number }> = {
    center: { yaw: 0.0, pitch: -0.15 },
    left: { yaw: 0.62, pitch: -0.22 },
    right: { yaw: -0.60, pitch: -0.18 },
    rear: { yaw: Math.PI, pitch: -0.06 },
  };

  let curYaw = STATION_ANGLES.center.yaw;
  let curPitch = STATION_ANGLES.center.pitch;
  let curEyeZ = eyeZ;
  let pointerNdcX = 0;
  let pointerNdcY = 0;
  let clientMouseX = window.innerWidth * 0.5;
  let clientMouseY = window.innerHeight * 0.5;
  let hoveredAction: InteractAction | null = null;
  let loadedEncounterId = '';
  let dispatchVoiceActiveTimer = 0;

  const raycaster = new THREE.Raycaster();
  const pointerVec = new THREE.Vector2();
  const interactMeshes = hardware.interactables.map((t) => t.mesh);

  const executeAction = (action: InteractAction) => {
    switch (action) {
      case 'approve':
        sim.approveVehicle();
        break;
      case 'deny':
        sim.denyVehicle();
        break;
      case 'floodlight':
        sim.toggleFloodlight();
        break;
      case 'intercom':
        sim.pressIntercomTalk();
        break;
      case 'shutter':
        sim.toggleShutter();
        break;
      case 'cam_thermal':
        sim.setCrtChannel('thermal');
        break;
      case 'cam_rear':
        sim.setCrtChannel('rear');
        break;
      case 'cam_approach':
        sim.setCrtChannel('approach');
        break;
      case 'pass':
        sim.togglePassInspect();
        break;
      case 'clipboard':
        sim.toggleClipboard();
        break;
      case 'deadbolt':
        sim.toggleRearDeadbolt();
        break;
      case 'breaker':
        sim.resetFuseBreaker();
        break;
    }
  };
  activeStationAction = executeAction;

  window.addEventListener('pointermove', (e) => {
    clientMouseX = e.clientX;
    clientMouseY = e.clientY;
    pointerNdcX = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNdcY = -(e.clientY / window.innerHeight) * 2 + 1;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (sim.mode !== 'playing' || e.button !== 0) return;
    void audio.unlock();
    if (hoveredAction === 'breaker') {
      bPointerHeld = true;
      sim.setBreakerResetHolding(true);
    } else if (hoveredAction) {
      executeAction(hoveredAction);
    }
  });
  const releasePointerBreakerHold = () => {
    if (!bPointerHeld) return;
    bPointerHeld = false;
    if (!bKeyHeld) {
      sim.setBreakerResetHolding(false);
    }
  };
  window.addEventListener('pointerup', releasePointerBreakerHold);
  window.addEventListener('pointercancel', releasePointerBreakerHold);
  window.addEventListener('blur', () => {
    bKeyHeld = false;
    bPointerHeld = false;
    sim.setBreakerResetHolding(false);
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyM') {
      audio.setMuted(!audio.muted);
      const b = document.getElementById('btn-mute');
      if (b) b.textContent = audio.muted ? 'AUDIO: MUTED' : 'AUDIO: ON';
      return;
    }
    if (e.code === 'KeyR' && (sim.mode === 'gameover' || sim.mode === 'victory')) {
      void audio.unlock();
      resetOwaReporter();
      const deck = generateShiftDeck({ guidedTutorial: false, endless: sim.endless });
      sim.startShift(sim.endless, false, deck);
      return;
    }
    if (sim.mode !== 'playing') return;

    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        sim.setStation('center');
        break;
      case 'KeyA':
      case 'ArrowLeft':
        sim.setStation(sim.station === 'right' ? 'center' : sim.station === 'rear' ? 'right' : 'left');
        break;
      case 'KeyD':
      case 'ArrowRight':
        sim.setStation(sim.station === 'left' ? 'center' : sim.station === 'rear' ? 'left' : 'right');
        break;
      case 'KeyS':
      case 'ArrowDown':
      case 'Tab':
        e.preventDefault();
        sim.setStation(sim.station === 'rear' ? 'center' : 'rear');
        break;
      case 'Digit1':
        sim.setCrtChannel('thermal');
        break;
      case 'Digit2':
        sim.setCrtChannel('rear');
        break;
      case 'Digit3':
        sim.setCrtChannel('approach');
        break;
      case 'KeyF':
        sim.toggleFloodlight();
        break;
      case 'KeyE':
        sim.pressIntercomTalk();
        break;
      case 'KeyG':
        sim.approveVehicle();
        break;
      case 'KeyX':
        sim.denyVehicle();
        break;
      case 'Space':
        e.preventDefault();
        sim.toggleShutter();
        break;
      case 'KeyQ':
        sim.togglePassInspect();
        break;
      case 'KeyC':
        sim.toggleClipboard();
        break;
      case 'KeyH':
      case 'Slash':
        sim.toggleHelp();
        break;
      case 'KeyL':
        sim.toggleRearDeadbolt();
        break;
      case 'KeyB':
        bKeyHeld = true;
        sim.setBreakerResetHolding(true);
        break;
      case 'Escape':
        sim.togglePassInspect(false);
        sim.toggleClipboard(false);
        sim.toggleHelp(false);
        break;
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyB') {
      bKeyHeld = false;
      if (!bPointerHeld) {
        sim.setBreakerResetHolding(false);
      }
    }
  });

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h, pr);
  });

  // Expose deterministic QA, Vehicle Calibration & Cover Shot Staging API
  let stagedCameraOverride = false;
  const stageShot = (preset: string) => {
    stagedCameraOverride = false;
    hud.setHudVisibleForCover(true);
    hud.clearToast();
    sim.subtitleText = '';
    sim.subtitleTimer = 0;
    sim.passInspected = false;
    sim.clipboardOpen = false;
    sim.helpOpen = false;
    sim.tutorialEnabled = false;
    sim.tutorialStep = 'complete';
    sim.breakerTripped = false;
    sim.shutterClosed = false;
    sim.shutterPos = 0;
    sim.breachPhase = 'none';
    sim.breachTimer = 99;
    sim.prowlerProgress = 0;
    sim.frontLungeProgress = 0;
    sim.floodlightOn = false;
    sim.dread = 0.20;
    sim.scareIntensity = 0;
    sim.cameraShake = 0;

    const loadCar = (idx: number) => {
      const enc = SHIFT_ENCOUNTERS[idx];
      sim.mode = 'playing';
      sim.encounterIndex = idx;
      sim.currentEncounter = enc;
      sim.carPhase = 'stopped';
      sim.carX = getVehicleStopX(enc.vehicle);
      sim.carLightsOn = true;
      sim.passInTray = true;
      sim.decisionMade = 'none';
      sim.thermalSpottedThisCar = true;
      sim.floodRevealedThisCar = true;
      vehicles.loadEncounter(enc);
      loadedEncounterId = enc.id;
      return enc;
    };

    // Per-vehicle QA presets (veh_0 through veh_8) so we visually verify EVERY car & character!
    if (preset.startsWith('veh_')) {
      const idx = Number.parseInt(preset.slice(4), 10);
      if (Number.isFinite(idx) && idx >= 0 && idx < SHIFT_ENCOUNTERS.length) {
        const enc = loadCar(idx);
        sim.station = 'center';
        sim.crtChannel = 'thermal';
        sim.floodlightOn = true;
        sim.setSubtitle(`${enc.driverName} (${enc.vehicle.toUpperCase()} · ${enc.actualPlate})`, 10);
        curYaw = 0;
        curPitch = -0.10;
        return;
      }
    }

    if (preset === 'title') {
      sim.mode = 'title';
      const enc = SHIFT_ENCOUNTERS[0];
      vehicles.loadEncounter(enc);
      loadedEncounterId = enc.id;
      sim.carPhase = 'approaching';
      sim.carX = 4.2;
      sim.carLightsOn = true;
      curYaw = 0.04;
      curPitch = -0.12;
      return;
    }

    if (preset === 'tutorial') {
      const enc = loadCar(0);
      sim.tutorialEnabled = true;
      sim.tutorialStep = 'check_pass';
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.setSubtitle(enc.greetSubtitle, 10);
      curYaw = 0;
      curPitch = -0.13;
      return;
    }

    if (preset === 'rules_manual') {
      loadCar(0);
      sim.clipboardOpen = true;
      sim.station = 'center';
      curYaw = 0;
      curPitch = -0.14;
      return;
    }

    if (preset === 'commuter') {
      const enc = loadCar(0);
      sim.station = 'center';
      sim.crtChannel = 'approach';
      sim.floodlightOn = true;
      sim.setSubtitle(enc.greetSubtitle, 10);
      curYaw = 0;
      curPitch = -0.13;
      return;
    }

    if (preset === 'thermal_stowaways') {
      const enc = loadCar(2);
      sim.station = 'right';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.dread = 0.45;
      sim.setSubtitle(enc.askSubtitle, 10);
      curYaw = -0.44;
      curPitch = -0.22;
      return;
    }

    if (preset === 'floodlight_reveal') {
      loadCar(2);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.dread = 0.50;
      sim.setSubtitle('MAYA LIN: "No! Nobody is in the back! Please do not shine that light in here!"', 10);
      curYaw = 0.0;
      curPitch = -0.12;
      return;
    }

    if (preset === 'cold_cop_mirror') {
      loadCar(4);
      sim.station = 'right';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.dread = 0.55;
      sim.setSubtitle('"OFFICER MILLER": "Do not look in the side mirror, Booth Nine. Open the door."', 10);
      curYaw = -0.34;
      curPitch = -0.05;
      return;
    }

    if (preset === 'cam2_rear_cctv') {
      loadCar(4);
      sim.station = 'right';
      sim.crtChannel = 'rear';
      sim.breachPhase = 'stalking_rear';
      sim.breachTimer = 99;
      sim.prowlerProgress = 0.65;
      sim.dread = 0.68;
      curYaw = -0.46;
      curPitch = -0.22;
      return;
    }

    if (preset === 'rear_prowler') {
      loadCar(4);
      sim.station = 'rear';
      sim.breachPhase = 'pounding_rear';
      sim.breachTimer = 99;
      sim.prowlerProgress = 1.0;
      sim.rearDeadboltLocked = false;
      sim.breakerTripped = true;
      sim.dread = 0.72;
      curYaw = Math.PI;
      curPitch = -0.04;
      return;
    }

    if (preset === 'shutter_breach') {
      loadCar(2);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.breachPhase = 'front_lunge';
      sim.breachTimer = 99;
      sim.frontLungeProgress = 1.0;
      sim.shutterClosed = true;
      sim.shutterPos = 1.0;
      sim.floodlightOn = true;
      sim.dread = 0.72;
      curYaw = 0;
      curPitch = -0.08;
      return;
    }

    if (preset === 'shutter_3sided_left') {
      loadCar(2);
      sim.station = 'left';
      sim.shutterClosed = true;
      sim.shutterPos = 1.0;
      sim.dread = 0.55;
      curYaw = 0.68;
      curPitch = -0.10;
      return;
    }

    if (preset === 'front_breach_open') {
      loadCar(2);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.breachPhase = 'front_lunge';
      sim.breachTimer = 99;
      sim.frontLungeProgress = 1.0;
      sim.shutterClosed = false;
      sim.shutterPos = 0.0;
      sim.floodlightOn = true;
      sim.dread = 0.85;
      curYaw = 0;
      curPitch = -0.06;
      return;
    }

    if (preset === 'side_knocker') {
      loadCar(0);
      sim.carPhase = 'idle';
      sim.carX = 36;
      sim.station = 'left';
      sim.breachPhase = 'side_knocking';
      sim.sideBreachSide = 'left';
      sim.breachTimer = 99;
      sim.sideLungeProgress = 1.0;
      sim.shutterClosed = false;
      sim.shutterPos = 0.0;
      sim.dread = 0.82;
      curYaw = 0.92;
      curPitch = -0.04;
      return;
    }

    if (preset === 'stowaways_dark') {
      loadCar(2);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = false;
      sim.dread = 0.30;
      curYaw = 0.0;
      curPitch = -0.10;
      return;
    }

    if (preset === 'pass_inspect') {
      loadCar(6);
      sim.station = 'center';
      sim.passInspected = true;
      curYaw = 0;
      curPitch = -0.14;
      return;
    }

    if (preset === 'jumpscare') {
      loadCar(4);
      hud.setHudVisibleForCover(false);
      sim.mode = 'jumpscare';
      sim.jumpscareOrigin = 'front';
      sim.jumpscareTimer = 1.35;
      sim.scareIntensity = 0.78;
      sim.dread = 1.0;
      curYaw = 0;
      curPitch = -0.04;
      return;
    }

    if (preset === 'gameover') {
      loadCar(2);
      sim.mode = 'gameover';
      sim.deathCause = 'SERVICE WINDOW BREACHED';
      sim.deathDetail = SHIFT_ENCOUNTERS[2].debriefReason;
      sim.stats.vehiclesProcessed = 3;
      sim.stats.correctApprovals = 2;
      sim.stats.correctDenials = 1;
      sim.stats.breachesSurvived = 1;
      return;
    }

    if (preset === 'suit_commuter' || preset === 'veh_coupe') {
      const enc = EXTRA_SAFE_ENCOUNTERS[0];
      sim.mode = 'playing';
      sim.encounterIndex = 1;
      sim.currentEncounter = enc;
      sim.carPhase = 'stopped';
      sim.carX = getVehicleStopX(enc.vehicle);
      sim.carLightsOn = true;
      sim.passInTray = true;
      sim.decisionMade = 'none';
      vehicles.loadEncounter(enc);
      loadedEncounterId = enc.id;
      sim.station = 'center';
      sim.crtChannel = 'approach';
      sim.floodlightOn = true;
      sim.setSubtitle(enc.greetSubtitle, 10);
      curYaw = 0;
      curPitch = -0.11;
      return;
    }

    if (preset === 'veh_suv') {
      const enc = EXTRA_ANOMALY_ENCOUNTERS[2];
      sim.mode = 'playing';
      sim.encounterIndex = 5;
      sim.currentEncounter = enc;
      sim.carPhase = 'stopped';
      sim.carX = getVehicleStopX(enc.vehicle);
      sim.carLightsOn = true;
      sim.passInTray = true;
      sim.decisionMade = 'none';
      vehicles.loadEncounter(enc);
      loadedEncounterId = enc.id;
      sim.station = 'center';
      sim.crtChannel = 'rear';
      sim.floodlightOn = true;
      sim.setSubtitle(enc.greetSubtitle, 10);
      curYaw = 0;
      curPitch = -0.10;
      return;
    }

    if (preset === 'rear_decoy') {
      const enc = EXTRA_ANOMALY_ENCOUNTERS[2];
      sim.mode = 'playing';
      sim.encounterIndex = 5;
      sim.currentEncounter = enc;
      sim.carPhase = 'stopped';
      sim.carX = getVehicleStopX(enc.vehicle);
      sim.carLightsOn = true;
      sim.passInTray = true;
      sim.decisionMade = 'none';
      sim.prowlerProgress = 0.56;
      vehicles.loadEncounter(enc);
      loadedEncounterId = enc.id;
      sim.station = 'right';
      sim.crtChannel = 'rear';
      sim.dread = 0.62;
      sim.setSubtitle(enc.askSubtitle, 10);
      curYaw = -0.44;
      curPitch = -0.20;
      return;
    }

    if (preset === 'fog_approach') {
      const enc = SHIFT_ENCOUNTERS[4];
      sim.mode = 'playing';
      sim.encounterIndex = 4;
      sim.currentEncounter = enc;
      sim.carPhase = 'approaching';
      sim.carX = 4.6;
      sim.carSpeed = 5.4;
      sim.carLightsOn = true;
      vehicles.loadEncounter(enc);
      loadedEncounterId = enc.id;
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = false;
      sim.dread = 0.38;
      curYaw = -0.22;
      curPitch = -0.09;
      return;
    }

    if (preset === 'cover') {
      loadCar(2);
      hud.setHudVisibleForCover(false);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.dread = 0.28;
      stagedCameraOverride = true;
      camera.position.set(-0.04, 1.44, 0.54);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(-0.15, -0.08, 0.0);
    }
  };

  window.__BOOTH9__ = {
    sim,
    startShift: (endless = false, guidedTutorial = true) => {
      void audio.unlock();
      const deck = generateShiftDeck({ guidedTutorial, endless });
      sim.startShift(endless, guidedTutorial, deck);
    },
    stageShot,
    bounceStats: bounceStats
      ? {
          pageCount: bounceStats.pageCount,
          textureBytes: bounceStats.textureBytes,
          bakeMs: bounceStats.bakeMs,
          lightCount: bounceStats.lightCount,
          patchCount: bounceStats.patchCount,
        }
      : undefined,
  };

  // Stage atmospheric title scene & pre-warm EVERY GPU texture, PSO, breach rig, post-pass, CRT feed,
  // and all 4 camera orientations (including 180-deg Rear Door!) BEFORE SHIFT READY so Deny -> Breach has ZERO freezes!
  vehicles.loadEncounter(SHIFT_ENCOUNTERS[0]);
  loadedEncounterId = SHIFT_ENCOUNTERS[0].id;
  sim.carPhase = 'approaching';
  sim.carX = 8.5;

  vehicles.warmup(renderer, camera, scene, () => {
    hardware.warmupFeeds(renderer, scene, (work) => bounceLight.withSuspended(work));
    camera.rotation.order = 'YXZ';
    // Render front, right, and 180-deg rear station once through full EffectComposer pipeline during boot!
    for (const st of ['center', 'right', 'rear'] as const) {
      const ang = STATION_ANGLES[st];
      camera.position.set(eyeX, eyeY, st === 'rear' ? -0.18 : eyeZ);
      camera.rotation.set(ang.pitch, ang.yaw, 0);
      post.render({ time: 0.1, dread: 0.2, scare: 0, lightning: 0, blackout: st === 'rear' ? 1.0 : 0.0, exposure: 1.18 });
    }
    camera.position.set(eyeX, eyeY, eyeZ);
    camera.rotation.set(curPitch, curYaw, 0);
  });

  hud.setLoadProgress(100, 'SHIFT READY');
  hud.markReady();

  let lastNow = performance.now();

  function tick(now: number): void {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    if (sim.mode === 'title') {
      sim.elapsed += dt;
      sim.carX -= dt * 1.1;
      if (sim.carX < -16) sim.carX = 20;
      sim.fluorFlicker = 0.92 + 0.08 * Math.sin(sim.elapsed * 26);
    } else {
      if ((bKeyHeld || bPointerHeld) && sim.mode === 'playing' && sim.breakerTripped && sim.station === 'rear' && !sim.breakerResetHolding) {
        sim.setBreakerResetHolding(true);
      }
      sim.step(dt);
    }

    if (dispatchVoiceActiveTimer > 0) {
      dispatchVoiceActiveTimer = Math.max(0, dispatchVoiceActiveTimer - dt);
    }

    for (const ev of sim.drainEvents()) {
      if (ev.type === 'sfx' && ev.id) {
        const vol = ev.id === 'breach_jumpscare' ? 0.98 : ev.id === 'shutter_slam' ? 0.92 : 0.72;
        audio.playSfx(ev.id, vol);
      } else if (ev.type === 'dispatch_voice' && ev.id) {
        audio.playVoice(ev.id, 'dispatch', false);
        dispatchVoiceActiveTimer = 7.5;
      } else if (ev.type === 'driver_voice' && ev.id) {
        audio.playVoice(ev.id, 'intercom', !!ev.distorted, sim.currentEncounter?.voiceRate ?? 1.0);
      } else if (ev.type === 'horror_sting') {
        audio.playSfx('horror_reveal_sting', 0.88);
      } else if (ev.type === 'toast' && ev.text) {
        const isAlert = /BREACH|SHUTTER|LOCK|POWER|BACKSEAT|CITATION|EMPTY|VIOLATION|BOLO/i.test(ev.text);
        hud.showToast(ev.text, isAlert);
      }
    }

    if (sim.currentEncounter && sim.currentEncounter.id !== loadedEncounterId) {
      vehicles.loadEncounter(sim.currentEncounter);
      loadedEncounterId = sim.currentEncounter.id;
    }

    if (!stagedCameraOverride) {
      const st = STATION_ANGLES[sim.station];
      let targetYaw = st.yaw;
      let targetPitch = st.pitch;
      const targetEyeZ = sim.station === 'rear' ? -0.18 : eyeZ;
      curEyeZ += (targetEyeZ - curEyeZ) * Math.min(1, dt * 7.5);

      if (sim.mode === 'title') {
        targetYaw = Math.sin(sim.elapsed * 0.22) * 0.14;
        targetPitch = -0.14 + Math.sin(sim.elapsed * 0.35) * 0.025;
      } else if (sim.mode === 'playing') {
        const deskSteady = pointerNdcY < -0.15 ? 0.30 : 1.0;
        targetYaw -= pointerNdcX * 0.08 * deskSteady;
        targetPitch += pointerNdcY * 0.045 * deskSteady;
      }

      let dy = targetYaw - curYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      curYaw += dy * Math.min(1, dt * 7.5);
      curPitch += (targetPitch - curPitch) * Math.min(1, dt * 7.5);

      const shakeX = sim.cameraShake > 0.01 ? (Math.random() - 0.5) * 0.045 * sim.cameraShake : 0;
      const shakeY = sim.cameraShake > 0.01 ? (Math.random() - 0.5) * 0.045 * sim.cameraShake : 0;
      const breathY = Math.sin(sim.elapsed * (1.7 + sim.dread * 2.5)) * 0.004;

      camera.position.set(eyeX + shakeX, eyeY + breathY + shakeY, curEyeZ);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(curPitch + shakeY * 0.8, curYaw + shakeX * 0.8, 0.0);
    }

    hoveredAction = null;
    if (sim.mode === 'playing' && !sim.passInspected && !sim.clipboardOpen && !sim.helpOpen) {
      pointerVec.set(pointerNdcX, pointerNdcY);
      raycaster.setFromCamera(pointerVec, camera);
      const hits = raycaster.intersectObjects(interactMeshes, false);
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        hoveredAction = (hitObj.userData.interactAction as InteractAction) ?? null;
        if (hoveredAction) {
          hud.setHoverTip(
            true,
            String(hitObj.userData.interactLabel || ''),
            String(hitObj.userData.interactHotkey || ''),
            clientMouseX,
            clientMouseY,
          );
          canvas.style.cursor = 'pointer';
        }
      }
    }
    if (!hoveredAction) {
      hud.setHoverTip(false, '', '', 0, 0);
      canvas.style.cursor = 'default';
    }

    // Update live @marginsystems/bounce-light dynamic probe strength
    bounceLight.update({
      dt,
      breakerTripped: sim.breakerTripped,
      fluorFlicker: sim.fluorFlicker,
      floodlightOn: sim.floodlightOn,
      lightning: sim.lightning,
    });

    const carVisible = sim.mode === 'title' || sim.carPhase !== 'idle';
    const vehState = vehicles.update({
      time: sim.elapsed,
      dt,
      carX: sim.carX,
      carPhase: sim.carPhase,
      carVisible,
      carLightsOn: sim.carLightsOn,
      floodlightOn: sim.floodlightOn && !sim.breakerTripped,
      breachPhase: sim.breachPhase,
      prowlerProgress: sim.prowlerProgress,
      frontLungeProgress: sim.frontLungeProgress,
      sideBreachSide: sim.sideBreachSide,
      sideLungeProgress: sim.sideLungeProgress,
      jumpscareActive: sim.mode === 'jumpscare',
      jumpscareOrigin: sim.jumpscareOrigin,
      jumpscareTimer: sim.jumpscareTimer,
      camera,
    });

    highway.setLaneSign(sim.denyLampTimer > 0 || sim.shutterClosed ? 'stop' : sim.gateOpen ? 'open' : 'closed');
    highway.update({
      time: sim.elapsed,
      gateAngle: sim.gateAngle,
      shutterPos: sim.shutterPos,
      lightning: sim.lightning,
      carX: sim.carX,
      carLightsOn: sim.carLightsOn && carVisible,
      floodlightOn: sim.floodlightOn && !sim.breakerTripped,
    });

    atmosphere.update({
      time: sim.elapsed,
      dt,
      carX: sim.carX,
      carSpeed: sim.carSpeed,
      carVisible,
      carLightsOn: sim.carLightsOn,
      floodlightOn: sim.floodlightOn && !sim.breakerTripped,
      lightning: sim.lightning,
      emergencyRed: vehState.emergencyRed,
      emergencyBlue: vehState.emergencyBlue,
      breakerTripped: sim.breakerTripped,
    });

    for (const gm of boothRefs.rainGlassMats) {
      gm.uniforms.uTime.value = sim.elapsed;
      gm.uniforms.uHeadlightGlow.value = vehState.headlightFactor;
      gm.uniforms.uFloodGlow.value = sim.floodlightOn && !sim.breakerTripped ? 1.0 : 0.0;
      gm.uniforms.uLightning.value = sim.lightning;
      gm.uniforms.uEmergencyRed.value = vehState.emergencyRed;
      gm.uniforms.uEmergencyBlue.value = vehState.emergencyBlue;
    }

    if (boothRefs.fluorTubeMat) {
      const f = sim.breakerTripped ? 0.05 : sim.fluorFlicker;
      boothRefs.fluorTubeMat.color.setRGB(1.9 * f, 2.35 * f, 2.05 * f);
    }
    const lmScaleTarget = sim.breakerTripped
      ? manifest.lightmapScale * Math.PI * 0.14
      : manifest.lightmapScale * Math.PI * (0.64 + 0.14 * sim.fluorFlicker);
    for (const m of boothRefs.interiorLightmappedMats) {
      m.lightMapIntensity = lmScaleTarget;
    }

    hardware.update({
      time: sim.elapsed,
      gateOpen: sim.gateOpen,
      denyFlash: sim.denyLampTimer,
      floodlightOn: sim.floodlightOn,
      floodHeat: sim.floodHeat,
      floodOverheated: sim.floodOverheated,
      shutterClosed: sim.shutterClosed,
      crtChannel: sim.crtChannel,
      passInTray: sim.passInTray,
      rearDeadboltLocked: sim.rearDeadboltLocked,
      deadboltHeat: sim.deadboltHeat,
      deadboltOverheated: sim.deadboltOverheated,
      breakerTripped: sim.breakerTripped,
      breakerResetProgress: sim.breakerResetProgress,
      breachActive: sim.breachPhase !== 'none' && sim.breachPhase !== 'retreating',
      boloCount: Math.max(0, sim.structuredRules.filter((r) => r.isBolo).length),
      fluorFlicker: sim.fluorFlicker,
      dispatchActive: dispatchVoiceActiveTimer > 0,
      hoveredAction,
    });

    hardware.renderLiveFeeds(renderer, scene, {
      channel: sim.crtChannel,
      station: sim.station,
      breakerTripped: sim.breakerTripped,
      time: sim.elapsed,
      carX: sim.carX,
      carVisible,
      clockLabel: sim.getClockDisplay(),
      mirrorAnomalyActive: (sim.currentEncounter?.mirrorAnomaly ?? 'none') !== 'none' && carVisible,
      cabinFocusY: vehicles.getCabinFocusY(),
      driverWindowLocalZ: vehicles.getDriverWindowLocalZ(),
      driverLocalX: vehicles.getDriverLocalX(),
      withBounceSuspended: (work) => bounceLight.withSuspended(work),
    });

    audio.updateAtmosphere({
      dread: sim.dread,
      shutterPos: sim.shutterPos,
      breakerTripped: sim.breakerTripped,
      fluorFlicker: sim.fluorFlicker,
    });
    if (sim.mode === 'playing' || sim.mode === 'gameover' || sim.mode === 'victory') {
      const score = computeShiftScore({
        ...sim.stats,
        survived: sim.mode === 'victory',
      });
      reportShiftScore(score);
      if (sim.endless && sim.stats.vehiclesProcessed > 0) {
        reportEndlessVehicles(sim.stats.vehiclesProcessed);
      }
    }
    hud.sync(sim, dt);

    post.render({
      time: sim.elapsed,
      dread: sim.dread,
      scare: sim.scareIntensity,
      lightning: sim.lightning,
      blackout: sim.breakerTripped ? 1.0 : 0.0,
      exposure: 1.18,
    });
  }

  requestAnimationFrame(tick);
}

boot().catch((err) => {
  console.error('[BOOTH 9] Boot failed:', err);
  const sub = document.getElementById('load-sub');
  if (sub) sub.textContent = `BOOT ERROR: ${String(err)}`;
});
