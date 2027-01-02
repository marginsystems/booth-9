import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { BoothAudioEngine, computeStereoPan } from './audio/audio-engine.ts';
import { createBoothInputController, STATION_ANGLES } from './game/input-controller.ts';
import {
  computeShiftScore,
  reportEndlessVehicles,
  reportShiftScore,
  resetOwaReporter,
} from './game/owa-bridge.ts';
import { createStageShot } from './game/qa-stage.ts';
import { REMIX } from './remix.config.ts';
import { createAssetLoaders } from './render/asset-loaders.ts';
import { createAtmosphereFxSystem } from './render/atmosphere-fx.ts';
import { createBoothBounceLightSystem } from './render/booth-bounce-light.ts';
import { createBoothHardware, type InteractAction } from './render/booth-hardware.ts';
import { portraitFov } from './render/camera-fov.ts';
import { installDarkLightSkip } from './render/dark-light-skip.ts';
import { PHONE, screenPixelRatio } from './render/device-look.ts';
import { applyCyclesLightmapsToBooth, loadBoothLightMaps } from './render/lightmap-material.ts';
import { DownloadProgress, filesToLoad, trackDownloads } from './render/load-progress.ts';
import { loadTimes, showLoadTimes, timeStep, watchFreezes } from './render/load-times.ts';
import { createBoothPostPipeline } from './render/post-pipeline.ts';
import { createRenderLifecycle, disposeObjectResources } from './render/render-lifecycle.ts';
import { freezeStaticSubtree } from './render/static-scene.ts';
import {
  createVehicleSystem,
  LAYER_HIDE_IN_MIRROR,
  LAYER_MAIN,
} from './render/vehicle-controller.ts';
import { keepShaders, letPageDraw, selectWarmupEncounters, warmUpInParts } from './render/warm-up.ts';
import { createWetHighwaySystem } from './render/wet-highway.ts';
import { EXTRA_ANOMALY_ENCOUNTERS, EXTRA_SAFE_ENCOUNTERS, SHIFT_ENCOUNTERS } from './sim/encounters.ts';
import { SHIFT_CONFIG } from './sim/shift-config.ts';
import { generateShiftDeck, resolveShiftSeed } from './sim/shift-deck.ts';
import { ShiftSim } from './sim/shift-sim.ts';
import type { BoothManifest, CameraStation, CarPhase, EncounterSpec, ShiftRuleEntry } from './sim/types.ts';
import { BoothHud, type StartShiftRequest } from './ui/hud.ts';

const EXTERIOR_SFX = new Set([
  'car_approach_wet',
  'car_depart_wet',
  'thunder_coastal',
  'glass_scratch',
  'wet_footsteps_prowl',
  'door_pound_steel',
]);

/** Sounds the monsters make: their pitch is REMIX.sounds.monsterPitch. */
const MONSTER_SFX = new Set(['glass_scratch', 'wet_footsteps_prowl', 'door_pound_steel', 'breach_jumpscare']);

function collectEncounterVoiceIds(enc: EncounterSpec): string[] {
  const ids: string[] = [];
  if (enc.preDispatch?.audio) ids.push(enc.preDispatch.audio);
  if (enc.greetAudio) ids.push(enc.greetAudio);
  if (enc.askAudio) ids.push(enc.askAudio);
  return ids;
}

/** File sizes under public/, written in by vite.config.ts. */
declare const __BOOT_ASSET_SIZES__: Record<string, number>;

declare global {
  interface Window {
    __BOOTH9__?: {
      sim: ShiftSim;
      /** What the boot spent its time on, in ms. */
      loadTimes: typeof loadTimes;
      startShift: (endless?: boolean, guidedTutorial?: boolean) => void;
      stageShot: (preset: string) => void;
      bounceStats?: {
        pageCount: number;
        textureBytes: number;
        bakeMs: number;
        lightCount: number;
        patchCount: number;
      };
      interiorBounceStats?: {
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
  installDarkLightSkip();

  const canvas = document.getElementById('viewport') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    // Frames are drawn to the post pipeline's own target, so a phone saves the depth of the canvas
    depth: !PHONE,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(screenPixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = false;

  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  const lowPowerSoftwareGl = /swiftshader|llvmpipe|software/i.test(gpuStr);

  const scene = new THREE.Scene();
  // Brooding midnight-slate coastal mist matching highway-props.ts horizon & issue #19 spec
  scene.background = new THREE.Color(0x101c29);
  scene.fog = new THREE.FogExp2(REMIX.look.fogColor, REMIX.look.fogDensity);

  // A phone keeps no second copy of its pictures, so a lost graphics card means loading again
  const lifecycle = createRenderLifecycle({
    canvas,
    renderer,
    scene,
    phone: PHONE,
    onPhoneContextRestored: () => location.reload(),
  });

  const baseCameraFov = 60;
  const initAspect = window.innerHeight > 0 ? window.innerWidth / window.innerHeight : 1;
  const camera = new THREE.PerspectiveCamera(portraitFov(baseCameraFov, initAspect), initAspect, 0.08, 120);
  camera.layers.enable(LAYER_MAIN);
  camera.layers.enable(LAYER_HIDE_IN_MIRROR);

  const sim = new ShiftSim();
  const audio = new BoothAudioEngine();
  lifecycle.addOwner(audio);

  let activeStationAction: ((a: InteractAction) => void) | null = null;
  let activeLookAt: ((st: CameraStation) => void) | null = null;
  let activeBreakerHold: ((holding: boolean) => void) | null = null;
  let frostLevel = 0;
  let activeEncounterVoiceIds: string[] = [];

  const scoreCache = {
    mode: '' as string,
    nightmare: false,
    endless: false,
    vehiclesProcessed: -1,
    correctApprovals: -1,
    correctDenials: -1,
    breachesSurvived: -1,
    anomaliesMissed: -1,
    civiliansDenied: -1,
  };

  const beginShift = (req: StartShiftRequest) => {
    resetOwaReporter();
    scoreCache.mode = '';
    frostLevel = 0;
    if (activeEncounterVoiceIds.length > 0) {
      audio.evictVoices(activeEncounterVoiceIds);
      activeEncounterVoiceIds = [];
    }
    const { seed, shiftCode } = resolveShiftSeed(req.seedCode);
    const guided = req.guidedTutorial && !req.nightmare && !req.endless;
    const deck = generateShiftDeck({ guidedTutorial: guided, endless: req.endless, seed });
    if (deck.length > 0) {
      activeEncounterVoiceIds = collectEncounterVoiceIds(deck[0]);
      void audio.prefetchEncounterVoices(activeEncounterVoiceIds);
    }
    sim.startShift(req.endless, guided, deck, {
      nightmare: req.nightmare,
      seed,
      shiftCode,
    });
  };

  const launchShift = (req: StartShiftRequest) => {
    void audio.unlock();
    hud.fadeThroughBlack(() => beginShift(req));
  };

  const hud = new BoothHud({
    onStart: launchShift,
    onStation: (st) => {
      activeLookAt?.(st);
    },
    onAction: (act) => {
      void audio.unlock();
      activeStationAction?.(act);
    },
    onBreakerHold: (holding) => {
      void audio.unlock();
      activeBreakerHold?.(holding);
    },
    onGetMuted: () => audio.muted,
    onSetMuted: (muted) => {
      audio.setMuted(muted);
    },
    onGetAudioVolumes: () => audio.getVolumes(),
    onSetAudioVolume: (bus, value) => {
      audio.setBusVolume(bus, value);
    },
    onSkipTutorial: () => {
      sim.skipTutorial();
    },
    onToggleHelp: () => {
      sim.toggleHelp();
    },
  });

  const stopWatching = watchFreezes();
  let watchingFreezes = true;
  const endFreezeWatch = () => {
    if (!watchingFreezes) return;
    watchingFreezes = false;
    stopWatching();
  };
  lifecycle.addOwner({ dispose: endFreezeWatch });

  let timed = timeStep('download and unpack');
  hud.setLoadProgress(2, 'OPENING ROUTE 1...');

  const loaders = createAssetLoaders(renderer);
  let loadersDisposed = false;
  const disposeLoaders = () => {
    if (loadersDisposed) return;
    loadersDisposed = true;
    loaders.dispose();
  };
  lifecycle.addOwner({ dispose: disposeLoaders });
  const rgbeLoader = new RGBELoader();

  // A phone spends the last third of the wait on its shaders, and the bar follows that too
  const loadedAt = PHONE ? 62 : 84;
  const downloads = new DownloadProgress(filesToLoad(__BOOT_ASSET_SIZES__, PHONE), (share) => {
    hud.setLoadProgress(2 + share * (loadedAt - 2), `OPENING ROUTE 1... ${Math.floor(share * 100)}%`);
  });
  const countedOnArrival = PHONE ? 0.5 : 1;
  trackDownloads(loaders.models, downloads, countedOnArrival);
  trackDownloads(loaders.textures, downloads, countedOnArrival);
  trackDownloads(rgbeLoader, downloads);
  loaders.sharedPictures.onProgress = (url) => downloads.finish(url.slice(url.lastIndexOf('shared/')));

  // Start manifest-independent boot assets immediately in parallel with booth_manifest.json
  const manifestPromise: Promise<BoothManifest> = fetch('./booth_manifest.json').then((res) => {
    if (!res.ok) throw new Error(`Failed to load booth_manifest.json (${res.status})`);
    return res.json() as Promise<BoothManifest>;
  });
  const envTexPromise = rgbeLoader.loadAsync('./hdr/env_booth.hdr');
  const boothGltfPromise = loaders.models.loadAsync('./models/booth_world.glb');
  // Prevent premature unhandledrejection if an early asset fails before manifestPromise settles
  void envTexPromise.catch(() => undefined);
  void boothGltfPromise.catch(() => undefined);

  const cleanupEarlyBootPromises = () => {
    void envTexPromise.then((t) => t.dispose(), () => {});
    void boothGltfPromise.then((g) => disposeObjectResources(g.scene), () => {});
  };

  let manifest: BoothManifest;
  try {
    manifest = await manifestPromise;
  } catch (err) {
    cleanupEarlyBootPromises();
    throw err;
  }
  if (lifecycle.isDisposed()) {
    cleanupEarlyBootPromises();
    return;
  }
  const bounceLight = createBoothBounceLightSystem(manifest);
  lifecycle.addOwner(bounceLight);

  // Everything else downloads at once now that manifest anchors & lightmaps are known
  const [envTex, lightmaps, boothGltf, highway, vehicles] = await Promise.all([
    envTexPromise,
    loadBoothLightMaps(manifest, loaders.textures, renderer.capabilities.getMaxAnisotropy()),
    boothGltfPromise,
    createWetHighwaySystem(manifest, loaders.models, loaders.textures),
    createVehicleSystem(scene, loaders.models, manifest.anchors.laneZ, (root) => bounceLight.attach(root)),
  ]);
  disposeLoaders();
  timed();

  if (lifecycle.isDisposed()) {
    envTex.dispose();
    for (const tex of Object.values(lightmaps)) tex.dispose();
    disposeObjectResources(boothGltf.scene);
    highway.dispose();
    vehicles.dispose();
    return;
  }
  lifecycle.addOwner(highway);
  lifecycle.addOwner(vehicles);

  const warming = 'SWITCHING ON THE BOOTH...';
  if (PHONE) {
    hud.setLoadProgress(loadedAt, warming);
    await letPageDraw();
  } else {
    await hud.settleLoad(warming);
  }
  if (lifecycle.isDisposed()) {
    envTex.dispose();
    for (const tex of Object.values(lightmaps)) tex.dispose();
    disposeObjectResources(boothGltf.scene);
    return;
  }

  timed = timeStep('sky reflections');
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRt = pmrem.fromEquirectangular(envTex);
  scene.environment = envRt.texture;
  lifecycle.addOwner(envRt);
  envTex.dispose();
  pmrem.dispose();

  timed();
  await letPageDraw();
  if (lifecycle.isDisposed()) {
    for (const tex of Object.values(lightmaps)) tex.dispose();
    disposeObjectResources(boothGltf.scene);
    return;
  }
  timed = timeStep('build booth, rain, desk and light');
  const boothRoot = boothGltf.scene;
  scene.add(boothRoot);
  const boothRefs = applyCyclesLightmapsToBooth(boothRoot, manifest, lightmaps, lowPowerSoftwareGl);

  boothRoot.traverse((o) => {
    if (o.name === 'DeskLampBulb_Glow') o.visible = false;
  });

  boothRoot.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const atlas = manifest.meshAtlasMap[o.name] ?? (o.parent ? manifest.meshAtlasMap[o.parent.name] : undefined);
    if (atlas === 'booth_ext') {
      bounceLight.attach(o);
    } else if (atlas === 'booth_int') {
      bounceLight.attachInterior(o);
    }
  });

  scene.add(highway.group);
  bounceLight.attach(highway.group);

  const atmosphere = createAtmosphereFxSystem(manifest, lowPowerSoftwareGl);
  lifecycle.addOwner(atmosphere);
  scene.add(atmosphere.group);

  const hardware = createBoothHardware(
    scene,
    manifest,
    boothRefs.crtPropMesh,
    boothRefs.clipboardMesh,
    boothRefs.fuseBoxMesh,
  );
  lifecycle.addOwner(hardware);
  bounceLight.attachInterior(hardware.group);

  const bounceStats = await bounceLight.ready;
  if (lifecycle.isDisposed()) return;
  const interiorBounceStats = bounceLight.interiorStats();
  const post = createBoothPostPipeline(renderer, scene, camera, lowPowerSoftwareGl);
  lifecycle.addOwner(post);

  // Bake final static matrices once and freeze static booth, highway & desk subtrees
  scene.updateMatrixWorld(true);
  freezeStaticSubtree(boothRoot);
  freezeStaticSubtree(highway.group, new Set(highway.dynamicObjects));
  freezeStaticSubtree(hardware.group, new Set(hardware.dynamicObjects));
  timed();

  const [eyeX, eyeY, eyeZ] = manifest.anchors.eye;
  camera.position.set(eyeX, eyeY, eyeZ);

  // The usual right-hand view splits its aim between CRT and mirror, which only fits a wide screen
  const aimAt = ([x, y, z]: [number, number, number]) => ({
    yaw: Math.atan2(eyeX - x, eyeZ - z),
    pitch: Math.atan2(y - eyeY, Math.hypot(x - eyeX, z - eyeZ)),
  });
  const crtAngles = aimAt(manifest.anchors.crtCenter);
  const mirrorAngles = aimAt(manifest.anchors.convexMirror);

  let curYaw = STATION_ANGLES.center.yaw;
  let curPitch = STATION_ANGLES.center.pitch;
  let curEyeZ = eyeZ;
  let loadedEncounterId = '';
  let dispatchVoiceActiveTimer = 0;
  let stagedCameraOverride = false;

  const input = createBoothInputController({
    canvas,
    sim,
    audio,
    hud,
    interactMeshes: hardware.interactables.map((t) => t.mesh),
    onRetryShift: () => {
      launchShift({
        endless: sim.endless,
        guidedTutorial: false,
        nightmare: sim.nightmare,
        seedCode: sim.shiftCode,
      });
    },
  });
  activeStationAction = input.executeAction;
  activeLookAt = input.lookAt;
  activeBreakerHold = input.setPointerBreakerHold;

  const onResize = () => {
    if (lifecycle.isDisposed()) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w <= 0 || h <= 0) return;
    const pr = screenPixelRatio();
    const aspect = w / h;
    camera.aspect = aspect;
    camera.fov = portraitFov(baseCameraFov, aspect);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h, pr);
  };
  window.addEventListener('resize', onResize);
  lifecycle.addOwner({ dispose: () => window.removeEventListener('resize', onResize) });

  const stageShot = createStageShot(sim, hud, vehicles, {
    camera,
    setAngles: (yaw, pitch) => {
      curYaw = yaw;
      curPitch = pitch;
    },
    setOverride: (enabled) => {
      stagedCameraOverride = enabled;
    },
    setLoadedEncounterId: (id) => {
      loadedEncounterId = id;
    },
  });

  window.__BOOTH9__ = {
    sim,
    loadTimes,
    startShift: (endless = false, guidedTutorial = true) => {
      void audio.unlock();
      beginShift({ endless, guidedTutorial, nightmare: false });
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
    interiorBounceStats: interiorBounceStats
      ? {
          pageCount: interiorBounceStats.pageCount,
          textureBytes: interiorBounceStats.textureBytes,
          bakeMs: interiorBounceStats.bakeMs,
          lightCount: interiorBounceStats.lightCount,
          patchCount: interiorBounceStats.patchCount,
        }
      : undefined,
  };

  vehicles.loadEncounter(SHIFT_ENCOUNTERS[0]);
  loadedEncounterId = SHIFT_ENCOUNTERS[0].id;
  sim.carPhase = 'approaching';
  sim.carX = 8.5;

  /** On phones: the shaders of the booth, of the picture effects and of every car and driver, a few at a time. */
  const warmUpForPhone = async () => {
    const warmUp = async (name: string, root: THREE.Object3D, onPart: (share: number) => void) => {
      if (lifecycle.isDisposed()) return;
      const done = timeStep(`shaders of ${name}`);
      const inScene = root instanceof THREE.Scene ? root : scene;
      await warmUpInParts({ renderer, scene: inScene, camera, target: post.target, root, onPart });
      if (lifecycle.isDisposed()) return;
      keepShaders(renderer);
      done();
    };
    await warmUp('the booth', scene, (share) => hud.setLoadProgress(loadedAt + 26 * share, warming));
    await warmUp('the picture effects', post.effects, () => hud.setLoadProgress(89, warming));
    const cars = selectWarmupEncounters(SHIFT_ENCOUNTERS[0], [
      ...SHIFT_ENCOUNTERS.slice(1),
      ...EXTRA_SAFE_ENCOUNTERS,
      ...EXTRA_ANOMALY_ENCOUNTERS,
    ]);
    for (const [i, car] of cars.entries()) {
      if (lifecycle.isDisposed()) return;
      vehicles.loadEncounter(car);
      // oxlint-disable-next-line no-await-in-loop -- a car can only be drawn while it is the one in the lane
      await warmUp(car.id, vehicles.carRoot, (share) =>
        hud.setLoadProgress(90 + (9 * (i + share)) / Math.max(1, cars.length), warming),
      );
    }
    if (lifecycle.isDisposed()) return;
    vehicles.loadEncounter(SHIFT_ENCOUNTERS[0]);
  };

  timed = timeStep('all shaders and first frames');
  await vehicles.warmup(renderer, scene, async () => {
    if (lifecycle.isDisposed()) return;
    if (PHONE) {
      await warmUpForPhone();
    } else {
      renderer.setRenderTarget(post.target); // Drawing to the screen would need other shaders than the game uses
      renderer.compile(scene, camera);
      renderer.setRenderTarget(null);
    }
    if (lifecycle.isDisposed()) return;
    let drawn = timeStep('first picture of the TV and the mirror');
    hardware.warmupFeeds(renderer, scene, (work) => bounceLight.withSuspended(work));
    drawn();
    await letPageDraw();
    if (lifecycle.isDisposed()) return;
    camera.rotation.order = 'YXZ';
    for (const st of ['center', 'right', 'rear'] as const) {
      if (lifecycle.isDisposed()) return;
      const ang = STATION_ANGLES[st];
      drawn = timeStep(`first view ${st}`);
      camera.position.set(eyeX, eyeY, st === 'rear' ? -0.36 : eyeZ);
      camera.rotation.set(ang.pitch, ang.yaw, 0);
      post.render({
        time: 0.1,
        dread: 0.2,
        scare: st === 'rear' ? 0.5 : 0,
        lightning: 0.2,
        blackout: st === 'rear' ? 1.0 : 0.0,
        strobe: st === 'rear' ? 0.2 : 0.0,
        signalLoss: st === 'rear' ? 0.2 : 0.0,
        exposure: REMIX.look.brightness,
      });
      drawn();
      // oxlint-disable-next-line no-await-in-loop -- one view after the other is the point
      await letPageDraw();
    }
    if (lifecycle.isDisposed()) return;
    if (PHONE) keepShaders(renderer);
    camera.position.set(eyeX, eyeY, eyeZ);
    camera.rotation.set(curPitch, curYaw, 0);
  });
  if (lifecycle.isDisposed()) return;
  timed();
  endFreezeWatch();

  hud.setLoadProgress(100, 'SHIFT READY');
  hud.markReady();
  showLoadTimes();
  // Defer bounded core SFX/ambience decoding until after boot warmup and SHIFT READY
  void audio.preload();

  let prevCarPhase: CarPhase = sim.carPhase;
  let cachedRulesRef: readonly ShiftRuleEntry[] | null = null;
  let cachedRulesLen = -1;
  let cachedBoloNotes: string[] = [];

  function tick(dt: number): void {

    if (sim.mode === 'title') {
      sim.elapsed += dt;
      sim.carX -= dt * 1.1;
      if (sim.carX < -16) sim.carX = 20;
      sim.fluorFlicker = 0.92 + 0.08 * Math.sin(sim.elapsed * 26);
    } else {
      input.syncBreakerHoldOnTick();
      sim.step(dt);
    }

    if (dispatchVoiceActiveTimer > 0) {
      dispatchVoiceActiveTimer = Math.max(0, dispatchVoiceActiveTimer - dt);
    }

    if (sim.currentEncounter && sim.currentEncounter.id !== loadedEncounterId) {
      const nextVoiceIds = collectEncounterVoiceIds(sim.currentEncounter);
      const nextVoiceSet = new Set(nextVoiceIds);
      const staleVoiceIds = activeEncounterVoiceIds.filter((id) => !nextVoiceSet.has(id));
      if (staleVoiceIds.length > 0) {
        audio.evictVoices(staleVoiceIds);
      }
      activeEncounterVoiceIds = nextVoiceIds;
      void audio.prefetchEncounterVoices(nextVoiceIds);
      vehicles.loadEncounter(sim.currentEncounter);
      loadedEncounterId = sim.currentEncounter.id;
    } else if (
      sim.carPhase === 'idle' &&
      prevCarPhase !== 'idle' &&
      sim.breachPhase === 'none' &&
      activeEncounterVoiceIds.length > 0
    ) {
      audio.evictVoices(activeEncounterVoiceIds);
      activeEncounterVoiceIds = [];
    }
    prevCarPhase = sim.carPhase;

    for (const ev of sim.drainEvents()) {
      if (ev.type === 'sfx' && ev.id) {
        const vol = ev.id === 'breach_jumpscare' ? 0.98 : ev.id === 'shutter_slam' ? 0.92 : 0.72;
        const pan = ev.spatial ? computeStereoPan(ev.spatial, sim.station) : 0;
        const exterior = EXTERIOR_SFX.has(ev.id);
        audio.playSfx(ev.id, vol, MONSTER_SFX.has(ev.id) ? REMIX.sounds.monsterPitch : 1.0, { pan, exterior });
      } else if (ev.type === 'dispatch_voice' && ev.id) {
        const pan = computeStereoPan('left', sim.station) * 0.42;
        audio.playVoice(ev.id, 'dispatch', false, 1.0, pan);
        dispatchVoiceActiveTimer = 7.5;
      } else if (ev.type === 'driver_voice' && ev.id) {
        const pan = computeStereoPan('front', sim.station) * 0.48;
        audio.playVoice(ev.id, 'intercom', !!ev.distorted, sim.currentEncounter?.voiceRate ?? 1.0, pan);
      } else if (ev.type === 'horror_sting') {
        audio.playSfx('horror_reveal_sting', 0.88);
      } else if (ev.type === 'toast' && ev.text) {
        const isAlert = /BREACH|SHUTTER|LOCK|POWER|BACKSEAT|CITATION|EMPTY|VIOLATION|BOLO/i.test(ev.text);
        hud.showToast(ev.text, isAlert);
      }
    }

    if (!stagedCameraOverride) {
      const portraitRight = sim.station === 'right' && camera.aspect < 1;
      const portraitAim = input.isWatchingCrt() ? crtAngles : mirrorAngles;
      const st = portraitRight ? portraitAim : STATION_ANGLES[sim.station];
      let targetYaw = st.yaw;
      let targetPitch = st.pitch;
      const targetEyeZ = sim.station === 'rear' ? -0.36 : eyeZ;
      curEyeZ += (targetEyeZ - curEyeZ) * Math.min(1, dt * 7.5);

      if (sim.mode === 'title') {
        targetYaw = Math.sin(sim.elapsed * 0.22) * 0.14;
        targetPitch = -0.14 + Math.sin(sim.elapsed * 0.35) * 0.025;
      } else if (sim.mode === 'playing') {
        const ptr = input.getPointerNdc();
        const deskSteady = ptr.y < -0.15 ? 0.30 : 1.0;
        targetYaw -= ptr.x * 0.08 * deskSteady;
        targetPitch += ptr.y * 0.045 * deskSteady;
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

    const hoveredAction = input.updateHoverRaycast(camera);

    const breachActive = sim.breachPhase !== 'none' && sim.breachPhase !== 'retreating';
    bounceLight.update({
      dt,
      breakerTripped: sim.breakerTripped,
      fluorFlicker: sim.fluorFlicker,
      floodlightOn: sim.floodlightOn,
      lightning: sim.lightning,
      breachActive,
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

    // Smooth cold frost creep across booth glass while booth heater is dead during power blackouts
    const targetFrost = sim.breakerTripped ? 1.0 : 0.0;
    frostLevel += (targetFrost - frostLevel) * Math.min(1, dt * (sim.breakerTripped ? 0.45 : 1.55));
    for (const gm of boothRefs.rainGlassMats) {
      gm.uniforms.uTime.value = sim.elapsed;
      gm.uniforms.uHeadlightGlow.value = vehState.headlightFactor;
      gm.uniforms.uFloodGlow.value = sim.floodlightOn && !sim.breakerTripped ? 1.0 : 0.0;
      gm.uniforms.uLightning.value = sim.lightning;
      gm.uniforms.uEmergencyRed.value = vehState.emergencyRed;
      gm.uniforms.uEmergencyBlue.value = vehState.emergencyBlue;
      gm.uniforms.uFrost.value = frostLevel;
    }

    if (boothRefs.fluorTubeMat) {
      const f = sim.breakerTripped ? 0.05 : sim.fluorFlicker;
      boothRefs.fluorTubeMat.color.setRGB(1.9 * f, 2.35 * f, 2.05 * f);
    }
    if (boothRefs.rearBulkheadMat) {
      if (sim.breakerTripped) {
        boothRefs.rearBulkheadMat.color.setRGB(0.10, 0.03, 0.02);
      } else if (breachActive) {
        const pulse = 0.45 + 0.55 * (Math.sin(sim.elapsed * 14) * 0.5 + 0.5);
        boothRefs.rearBulkheadMat.color.setRGB(3.6 * pulse, 0.35 * pulse, 0.14 * pulse);
      } else {
        boothRefs.rearBulkheadMat.color.setRGB(2.8, 1.05, 0.36);
      }
    }
    const lmScaleTarget = sim.breakerTripped
      ? manifest.lightmapScale * Math.PI * 0.14
      : manifest.lightmapScale * Math.PI * (0.64 + 0.14 * sim.fluorFlicker);
    for (const m of boothRefs.interiorLightmappedMats) {
      m.lightMapIntensity = lmScaleTarget;
    }

    const liveVoiceLevel = audio.getVoiceLevel();
    const fallbackVoiceLevel =
      sim.subtitleTimer > 0 && sim.mode === 'playing'
        ? 0.24 + 0.54 * Math.abs(Math.sin(sim.elapsed * 14.3) * Math.cos(sim.elapsed * 6.7))
        : 0;
    if (sim.structuredRules !== cachedRulesRef || sim.structuredRules.length !== cachedRulesLen) {
      cachedRulesRef = sim.structuredRules;
      cachedRulesLen = sim.structuredRules.length;
      cachedBoloNotes = sim.structuredRules.filter((r) => r.isBolo).map((r) => r.title);
    }

    hardware.update({
      time: sim.elapsed,
      gateOpen: sim.gateOpen,
      denyFlash: sim.denyLampTimer,
      backupBattery: sim.backupBattery,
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
      breachActive,
      boloCount: cachedBoloNotes.length,
      boloNotes: cachedBoloNotes,
      voiceLevel: liveVoiceLevel > 0.01 ? liveVoiceLevel : fallbackVoiceLevel,
      fluorFlicker: sim.fluorFlicker,
      dispatchActive: dispatchVoiceActiveTimer > 0,
      hoveredAction,
    });

    hardware.renderLiveFeeds(renderer, scene, {
      camera,
      channel: sim.crtChannel,
      station: sim.station,
      breakerTripped: sim.breakerTripped,
      shutterPos: sim.shutterPos,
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
      const s = sim.stats;
      if (
        scoreCache.mode !== sim.mode ||
        scoreCache.nightmare !== sim.nightmare ||
        scoreCache.endless !== sim.endless ||
        scoreCache.vehiclesProcessed !== s.vehiclesProcessed ||
        scoreCache.correctApprovals !== s.correctApprovals ||
        scoreCache.correctDenials !== s.correctDenials ||
        scoreCache.breachesSurvived !== s.breachesSurvived ||
        scoreCache.anomaliesMissed !== s.anomaliesMissed ||
        scoreCache.civiliansDenied !== s.civiliansDenied
      ) {
        scoreCache.mode = sim.mode;
        scoreCache.nightmare = sim.nightmare;
        scoreCache.endless = sim.endless;
        scoreCache.vehiclesProcessed = s.vehiclesProcessed;
        scoreCache.correctApprovals = s.correctApprovals;
        scoreCache.correctDenials = s.correctDenials;
        scoreCache.breachesSurvived = s.breachesSurvived;
        scoreCache.anomaliesMissed = s.anomaliesMissed;
        scoreCache.civiliansDenied = s.civiliansDenied;

        const score = computeShiftScore({
          ...s,
          survived: sim.mode === 'victory',
          nightmare: sim.nightmare,
        });
        const final = sim.mode !== 'playing';
        reportShiftScore(score, final);
        if (sim.endless && s.vehiclesProcessed > 0) {
          reportEndlessVehicles(s.vehiclesProcessed, final);
        }
      }
    }
    hud.sync(sim, dt);

    let scareStrobe = 0;
    let signalLoss = 0;
    if (sim.mode === 'jumpscare') {
      const elapsedScare = Math.max(0, SHIFT_CONFIG.jumpscareDurationSec - sim.jumpscareTimer);
      if (elapsedScare < SHIFT_CONFIG.jumpscareStrobeSec) {
        const decay = 1 - elapsedScare / SHIFT_CONFIG.jumpscareStrobeSec;
        scareStrobe = decay * (Math.sin(elapsedScare * 95) > -0.2 ? 1.0 : 0.25);
      }
      if (sim.jumpscareTimer < SHIFT_CONFIG.jumpscareSignalLossSec) {
        signalLoss = Math.max(0, Math.min(1, 1 - sim.jumpscareTimer / SHIFT_CONFIG.jumpscareSignalLossSec));
      }
    }

    post.render({
      time: sim.elapsed,
      dread: sim.dread,
      scare: sim.scareIntensity,
      lightning: sim.lightning,
      blackout: sim.breakerTripped ? 1.0 : 0.0,
      strobe: scareStrobe,
      signalLoss,
      exposure: REMIX.look.brightness,
    });
  }

  lifecycle.start(tick);
}

boot().catch((err) => {
  console.error('[BOOTH 9] Boot failed:', err);
  const sub = document.getElementById('load-sub');
  if (sub) sub.textContent = `BOOT ERROR: ${String(err)}`;
});
