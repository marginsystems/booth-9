import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  BoothAudioEngine,
  MAX_AUDIO_DECODE_CONCURRENCY,
} from '../src/audio/audio-engine.ts';
import { createBoothInputController } from '../src/game/input-controller.ts';
import { createAtmosphereFxSystem } from '../src/render/atmosphere-fx.ts';
import { createBoothLiveFeeds } from '../src/render/crt-feeds.ts';
import {
  buildInstancedScenery,
  freezeStaticSubtree,
  mergeStaticGeometries,
  type SceneryPlacement,
} from '../src/render/static-scene.ts';
import { ShiftSim } from '../src/sim/shift-sim.ts';
import type { BoothManifest } from '../src/sim/types.ts';
import { BoothHud } from '../src/ui/hud.ts';

const TEST_MANIFEST: BoothManifest = {
  lightmapScale: 3.8,
  lightmaps: {},
  meshAtlasMap: {},
  anchors: {
    eye: [0.0, 1.46, 0.50],
    laneZ: -2.55,
    carStopX: 0.35,
    gatePivot: [-3.15, 0.94, -1.25],
    crtCenter: [0.74, 1.09, -0.42],
    crtYawDeg: -30.0,
    convexMirror: [0.96, 1.82, -1.46],
    floodlightPos: [-0.15, 2.28, -1.16],
    deskLampPos: [-0.85, 1.45, -0.60],
    fluorPos: [0.0, 2.42, -0.10],
    passTrayPos: [0.0, 0.935, -0.78],
    rearDoorCenter: [0.0, 1.04, 1.04],
    fuseBoxPos: [1.02, 1.34, 0.62],
  },
};

function makeFakeCanvas2d(counters?: { fillRect: number; clearRect: number; arc: number }) {
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    clearRect: () => {
      if (counters) counters.clearRect++;
    },
    fillRect: () => {
      if (counters) counters.fillRect++;
    },
    strokeRect: () => {},
    fillText: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {
      if (counters) counters.arc++;
    },
    fill: () => {},
    stroke: () => {},
    save: () => {},
    restore: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
  };
  return {
    width: 320,
    height: 240,
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
  };
}

test('buildInstancedScenery splits front/rear batches with exact matrices and tight bounding spheres', () => {
  const proto = new THREE.Group();
  proto.name = 'coastal_fir';
  const childOffset = new THREE.Group();
  childOffset.position.set(0.25, 1.1, -0.15);
  childOffset.rotation.y = 0.3;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.15, 2.0, 6),
    new THREE.MeshStandardMaterial({ color: 0x3b2a1c }),
  );
  trunk.name = 'trunk';
  const canopy = new THREE.Mesh(
    new THREE.ConeGeometry(0.8, 2.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x1e3824 }),
  );
  canopy.position.y = 1.4;
  canopy.name = 'canopy';
  childOffset.add(trunk, canopy);
  proto.add(childOffset);

  const placements: SceneryPlacement[] = [
    { x: -10, y: 1.5, z: -12, scaleX: 1.2, scaleY: 0.85, scaleZ: 1.0, yaw: 0.4, tiltX: 0.05, tiltZ: -0.02 },
    { x: 8, y: 2.0, z: -15, scaleX: 1.5, scaleY: 1.5, scaleZ: 1.5, yaw: 2.1, tiltX: 0.0, tiltZ: 0.03 },
    { x: -4, y: 0.4, z: 9.5, scaleX: 1.1, scaleY: 1.1, scaleZ: 1.1, yaw: Math.PI, tiltX: 0, tiltZ: 0 },
  ];

  const batches = buildInstancedScenery(proto, placements);
  // 2 child meshes x 2 buckets (front + rear) = 4 InstancedMesh draw calls
  assert.equal(batches.length, 4);

  const frontTrunk = batches.find((b) => b.geometry === trunk.geometry && b.name.endsWith('_front'));
  const rearTrunk = batches.find((b) => b.geometry === trunk.geometry && b.name.endsWith('_rear'));
  assert.ok(frontTrunk && rearTrunk);
  assert.equal(frontTrunk.count, 2);
  assert.equal(rearTrunk.count, 1);

  // Tight bounding spheres stay cleanly in z < 0 (front) vs z > 0 (rear)
  assert.ok(frontTrunk.boundingSphere && frontTrunk.boundingSphere.center.z < -8);
  assert.ok(rearTrunk.boundingSphere && rearTrunk.boundingSphere.center.z > 6);

  // Exact world-matrix parity with proto.clone(true)
  const expectedClone = proto.clone(true);
  const p0 = placements[0];
  expectedClone.position.set(p0.x, p0.y, p0.z);
  expectedClone.scale.set(p0.scaleX, p0.scaleY, p0.scaleZ);
  expectedClone.rotation.set(p0.tiltX, p0.yaw, p0.tiltZ);
  expectedClone.updateMatrixWorld(true);
  const expectedTrunk = expectedClone.getObjectByName('trunk');
  assert.ok(expectedTrunk);

  const actualMat = new THREE.Matrix4();
  frontTrunk.getMatrixAt(0, actualMat);
  for (let i = 0; i < 16; i++) {
    assert.ok(
      Math.abs(actualMat.elements[i] - expectedTrunk.matrixWorld.elements[i]) < 1e-5,
      `matrix element ${i} mismatch: ${actualMat.elements[i]} vs ${expectedTrunk.matrixWorld.elements[i]}`,
    );
  }

  for (const b of batches) b.dispose();
  trunk.geometry.dispose();
  canopy.geometry.dispose();
  (trunk.material as THREE.Material).dispose();
  (canopy.material as THREE.Material).dispose();
});

test('mergeStaticGeometries combines 9 TubeGeometry wires into 1 geometry and disposes sources', () => {
  const sources: THREE.BufferGeometry[] = [];
  let sourceDisposes = 0;
  let totalVerts = 0;
  for (let i = 0; i < 9; i++) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(i, 4, -7),
      new THREE.Vector3(i + 0.5, 3.6, -7),
      new THREE.Vector3(i + 1, 4, -7),
    );
    const geo = new THREE.TubeGeometry(curve, 16, 0.015, 4, false);
    totalVerts += geo.attributes.position.count;
    const origDispose = geo.dispose.bind(geo);
    geo.dispose = () => {
      sourceDisposes++;
      origDispose();
    };
    sources.push(geo);
  }

  const merged = mergeStaticGeometries(sources);
  assert.ok(merged, 'expected merged BufferGeometry');
  assert.equal(sourceDisposes, 9, 'all 9 unmerged wire geometries must be disposed');
  assert.equal(merged.attributes.position.count, totalVerts);
  merged.dispose();
});

test('freezeStaticSubtree freezes static nodes while keeping dynamic subtrees live for world updates', () => {
  const root = new THREE.Group();
  const staticParent = new THREE.Group();
  staticParent.position.set(2, 0, -3);
  const pureStaticBranch = new THREE.Group();
  const staticLeaf = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  staticLeaf.position.set(0, 1, 0);
  pureStaticBranch.add(staticLeaf);

  const dynamicPivot = new THREE.Group();
  dynamicPivot.position.set(0, 2, 0);
  const dynamicChild = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial());
  dynamicChild.position.set(0, 0, -1);
  dynamicPivot.add(dynamicChild);

  staticParent.add(pureStaticBranch, dynamicPivot);
  root.add(staticParent);

  freezeStaticSubtree(root, new Set([dynamicPivot]));

  // Ancestors of dynamicPivot freeze local matrixAutoUpdate but keep matrixWorldAutoUpdate=true so traversal reaches dynamicPivot
  assert.equal(root.matrixAutoUpdate, false);
  assert.equal(root.matrixWorldAutoUpdate, true);
  assert.equal(staticParent.matrixAutoUpdate, false);
  assert.equal(staticParent.matrixWorldAutoUpdate, true);

  // Pure static branches freeze BOTH flags so Three.js prunes them in O(1)
  assert.equal(pureStaticBranch.matrixAutoUpdate, false);
  assert.equal(pureStaticBranch.matrixWorldAutoUpdate, false);
  assert.equal(staticLeaf.matrixAutoUpdate, false);
  assert.equal(staticLeaf.matrixWorldAutoUpdate, false);

  // Dynamic pivot and its entire descendant subtree remain live
  assert.equal(dynamicPivot.matrixAutoUpdate, true);
  assert.equal(dynamicPivot.matrixWorldAutoUpdate, true);
  assert.equal(dynamicChild.matrixAutoUpdate, true);
  assert.equal(dynamicChild.matrixWorldAutoUpdate, true);

  // Static leaf has its baked world position
  const staticWorld = staticLeaf.getWorldPosition(new THREE.Vector3());
  assert.deepEqual(staticWorld.toArray(), [2, 1, -3]);

  // Rotating dynamicPivot +90deg around +X maps local (0, 0, -1) -> (0, +1, 0), so world = (2, 3, -3)
  dynamicPivot.rotation.x = Math.PI / 2;
  root.updateMatrixWorld();
  const dynWorld = dynamicChild.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(dynWorld.x - 2) < 1e-5, `expected x=2, got ${dynWorld.x}`);
  assert.ok(Math.abs(dynWorld.y - 3) < 1e-5, `expected y=3, got ${dynWorld.y}`);
  assert.ok(Math.abs(dynWorld.z - -3) < 1e-5, `expected z=-3, got ${dynWorld.z}`);

  // A completely static root freezes both flags on itself too
  const fullyStaticRoot = new THREE.Group();
  fullyStaticRoot.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()));
  freezeStaticSubtree(fullyStaticRoot);
  assert.equal(fullyStaticRoot.matrixAutoUpdate, false);
  assert.equal(fullyStaticRoot.matrixWorldAutoUpdate, false);

  staticLeaf.geometry.dispose();
  (staticLeaf.material as THREE.Material).dispose();
  dynamicChild.geometry.dispose();
  (dynamicChild.material as THREE.Material).dispose();
  const staticMesh = fullyStaticRoot.children[0] as THREE.Mesh;
  staticMesh.geometry.dispose();
  (staticMesh.material as THREE.Material).dispose();
});

test('BoothAudioEngine uses bounded preload concurrency, prefetches encounter voices, and evicts finished one-shots', async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevFetch = g.fetch;
  const prevStorage = g.localStorage;

  const fetchedUrls: string[] = [];
  let fetchInFlight = 0;
  let peakFetchInFlight = 0;
  let decodeInFlight = 0;
  let peakDecodeInFlight = 0;
  let combinedInFlight = 0;
  let peakCombinedInFlight = 0;
  const decodeGateWaiters: Array<() => void> = [];
  let decodeGateReleased = false;

  interface FakeSource {
    buffer: unknown;
    loop: boolean;
    playbackRate: { value: number };
    stopped: boolean;
    connect: () => void;
    start: () => void;
    stop: () => void;
    addEventListener: (type: string, fn: () => void) => void;
    fireEnded: () => void;
  }
  const startedSources: FakeSource[] = [];

  class FakeAudioContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    resume = async () => {};
    close = async () => {};
    createGain = () => ({ gain: { value: 1, setTargetAtTime: () => {} }, connect: () => {} });
    createBiquadFilter = () => ({
      type: 'lowpass',
      frequency: { value: 1000, setTargetAtTime: () => {} },
      Q: { value: 1 },
      gain: { value: 0 },
      connect: () => {},
    });
    createAnalyser = () => ({
      fftSize: 256,
      smoothingTimeConstant: 0.72,
      connect: () => {},
      getByteTimeDomainData: () => {},
    });
    createWaveShaper = () => ({ curve: null, connect: () => {} });
    createStereoPanner = () => ({ pan: { value: 0 }, connect: () => {} });
    createBufferSource = (): FakeSource => {
      const listeners: Array<() => void> = [];
      const src: FakeSource = {
        buffer: null,
        loop: false,
        playbackRate: { value: 1 },
        stopped: false,
        connect: () => {},
        start: () => {
          startedSources.push(src);
        },
        stop: () => {
          src.stopped = true;
        },
        addEventListener: (type: string, fn: () => void) => {
          if (type === 'ended') listeners.push(fn);
        },
        fireEnded: () => {
          for (const fn of listeners) fn();
        },
      };
      return src;
    };
    decodeAudioData = async (arr: ArrayBuffer) => {
      decodeInFlight++;
      combinedInFlight++;
      peakDecodeInFlight = Math.max(peakDecodeInFlight, decodeInFlight);
      peakCombinedInFlight = Math.max(peakCombinedInFlight, combinedInFlight);
      if (!decodeGateReleased) {
        if (decodeInFlight >= MAX_AUDIO_DECODE_CONCURRENCY) {
          decodeGateReleased = true;
          while (decodeGateWaiters.length > 0) {
            decodeGateWaiters.shift()?.();
          }
        } else {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 25);
            decodeGateWaiters.push(() => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
      } else {
        await Promise.resolve();
      }
      decodeInFlight--;
      combinedInFlight--;
      return { byteLength: arr.byteLength } as unknown as AudioBuffer;
    };
  }

  g.window = { AudioContext: FakeAudioContext };
  g.localStorage = { getItem: () => null, setItem: () => {} };
  g.fetch = async (url: string) => {
    fetchedUrls.push(url);
    fetchInFlight++;
    combinedInFlight++;
    peakFetchInFlight = Math.max(peakFetchInFlight, fetchInFlight);
    peakCombinedInFlight = Math.max(peakCombinedInFlight, combinedInFlight);
    await Promise.resolve();
    fetchInFlight--;
    combinedInFlight--;
    if (url.includes('missing_voice')) {
      return { ok: false, arrayBuffer: async () => new ArrayBuffer(0) };
    }
    return {
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    };
  };

  try {
    const engine = new BoothAudioEngine();
    await engine.preload();

    assert.ok(
      peakFetchInFlight > 0 && peakFetchInFlight <= MAX_AUDIO_DECODE_CONCURRENCY,
      `peak concurrent fetches (${peakFetchInFlight}) must be within 1..${MAX_AUDIO_DECODE_CONCURRENCY}`,
    );
    assert.equal(
      peakDecodeInFlight,
      MAX_AUDIO_DECODE_CONCURRENCY,
      `expected concurrent decodeAudioData calls to reach and respect bound (${MAX_AUDIO_DECODE_CONCURRENCY}), got ${peakDecodeInFlight}`,
    );
    assert.ok(
      peakCombinedInFlight <= MAX_AUDIO_DECODE_CONCURRENCY,
      `peak combined fetch+decode concurrency (${peakCombinedInFlight}) exceeded limit (${MAX_AUDIO_DECODE_CONCURRENCY})`,
    );
    // Core SFX + persistent dispatch voices are preloaded; encounter voices are NOT preloaded upfront
    assert.equal(engine.hasSfxBuffered('rain_booth_loop'), true);
    assert.equal(engine.hasVoiceBuffered('disp_intro'), true);
    assert.equal(engine.hasVoiceBuffered('disp_dawn'), true);
    assert.equal(engine.hasVoiceBuffered('c1_greet'), false);
    assert.equal(engine.hasVoiceBuffered('c5_ask'), false);
    assert.ok(!fetchedUrls.some((u) => u.includes('c1_greet')));

    // Prefetch encounter voices on approach
    await engine.prefetchEncounterVoices(['disp_bolo_cop', 'c5_greet', 'c5_ask']);
    assert.equal(engine.hasVoiceBuffered('disp_bolo_cop'), true);
    assert.equal(engine.hasVoiceBuffered('c5_greet'), true);
    assert.equal(engine.hasVoiceBuffered('c5_ask'), true);

    // Start playing c5_greet, then request an uncached/missing voice:
    // the currently playing line must NOT be cut off when the replacement fails to load!
    engine.playVoice('c5_greet', 'intercom');
    assert.equal(startedSources.length, 1);
    engine.playVoice('missing_voice', 'dispatch');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(startedSources[0].stopped, false, 'failed uncached voice must not stop active playback');

    // Evict encounter voices: non-playing one-shots evict immediately; active voice waits for 'ended'; persistent stays!
    engine.evictVoices(['disp_intro', 'disp_bolo_cop', 'c5_greet', 'c5_ask']);
    assert.equal(engine.hasVoiceBuffered('disp_intro'), true, 'persistent dispatch voice must stay buffered');
    assert.equal(engine.hasVoiceBuffered('disp_bolo_cop'), false, 'idle one-shot preDispatch must evict');
    assert.equal(engine.hasVoiceBuffered('c5_ask'), false, 'idle one-shot askAudio must evict');
    assert.equal(engine.hasVoiceBuffered('c5_greet'), true, 'actively playing voice waits until playback ends');

    startedSources[0].fireEnded();
    assert.equal(engine.hasVoiceBuffered('c5_greet'), false, 'finished one-shot voice must evict on ended');

    engine.dispose();
  } finally {
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
    if (prevFetch === undefined) delete g.fetch;
    else g.fetch = prevFetch;
    if (prevStorage === undefined) delete g.localStorage;
    else g.localStorage = prevStorage;
  }
});

test('createBoothLiveFeeds renders REC in GLSL without 2 Hz CanvasTexture redraws and skips mirrorRT when shutters are sealed', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevDoc = g.document;
  const drawCounters = { fillRect: 0, clearRect: 0, arc: 0 };

  g.document = {
    createElement: (tag: string) => {
      assert.equal(tag, 'canvas');
      return makeFakeCanvas2d(drawCounters);
    },
  };

  try {
    const feeds = createBoothLiveFeeds(TEST_MANIFEST, () => {});
    const crtMesh = feeds.crtGroup.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && c.material instanceof THREE.ShaderMaterial,
    );
    assert.ok(crtMesh);
    const crtMat = crtMesh.material as THREE.ShaderMaterial;
    const hudTex = crtMat.uniforms.tHud.value as THREE.CanvasTexture;

    assert.equal(hudTex.generateMipmaps, false, 'crtHudTex must disable mipmap generation');
    assert.equal(hudTex.minFilter, THREE.LinearFilter, 'crtHudTex must use LinearFilter');
    assert.ok(crtMat.fragmentShader.includes('uRecEnabled'), 'CRT fragment shader must render blinking REC indicator');
    assert.ok(crtMat.fragmentShader.includes('floor(uTime * 2.0)'), 'CRT REC blink must use uTime in GLSL');

    let currentTarget: THREE.WebGLRenderTarget | null = null;
    const renderedTargets: Array<THREE.WebGLRenderTarget | null> = [];
    const fakeRenderer = {
      getRenderTarget: () => currentTarget,
      setRenderTarget: (rt: THREE.WebGLRenderTarget | null) => {
        currentTarget = rt;
      },
      render: () => {
        renderedTargets.push(currentTarget);
      },
    } as unknown as THREE.WebGLRenderer;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
    camera.position.set(0, 1.46, 0.5);
    camera.updateMatrixWorld(true);

    // Clear initial setup draw counters from button labels
    drawCounters.clearRect = 0;
    drawCounters.arc = 0;

    // Simulate 8 ticks across multiple 0.5s blink half-periods with identical channel/clock/breaker
    for (let i = 0; i < 8; i++) {
      feeds.renderLiveFeeds(fakeRenderer, scene, {
        camera,
        channel: 'thermal',
        station: 'center',
        breakerTripped: false,
        shutterPos: 0.0,
        time: i * 0.5,
        carX: 0.12,
        carVisible: true,
        clockLabel: '12:14 AM',
        mirrorAnomalyActive: false,
        cabinFocusY: 1.05,
        driverWindowLocalZ: -0.04,
        driverLocalX: 0.4,
      });
    }
    assert.equal(drawCounters.clearRect, 1, 'CRT HUD canvas must redraw only once when channel/clock/breaker are unchanged');
    assert.equal(drawCounters.arc, 0, 'REC dot must not be drawn on Canvas2D');

    // Verify mirrorRT is rendered when shutters are open, and skipped when shutters are sealed (shutterPos >= 0.99)
    const mirrorMesh = feeds.mirrorHousing.children.find(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh && c.material instanceof THREE.ShaderMaterial,
    );
    assert.ok(mirrorMesh);
    const mirrorTex = (mirrorMesh.material as THREE.ShaderMaterial).uniforms.tMirror.value as THREE.Texture;

    const mirrorRendersOpen = renderedTargets.filter((rt) => rt?.texture === mirrorTex).length;
    assert.ok(mirrorRendersOpen > 0, 'mirrorRT must render while blast shutters are open');

    renderedTargets.length = 0;
    for (let i = 0; i < 8; i++) {
      feeds.renderLiveFeeds(fakeRenderer, scene, {
        camera,
        channel: 'thermal',
        station: 'center',
        breakerTripped: false,
        shutterPos: 1.0,
        time: 5.0 + i * 0.5,
        carX: 0.12,
        carVisible: true,
        clockLabel: '12:14 AM',
        mirrorAnomalyActive: false,
        cabinFocusY: 1.05,
        driverWindowLocalZ: -0.04,
        driverLocalX: 0.4,
      });
    }
    const mirrorRendersSealed = renderedTargets.filter((rt) => rt?.texture === mirrorTex).length;
    assert.equal(mirrorRendersSealed, 0, 'mirrorRT rendering must be skipped when opaque blast shutters are sealed');

    feeds.dispose();
  } finally {
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
  }
});

test('createAtmosphereFxSystem keeps plumeMesh and sparkMesh visible for warmup then gates them when inactive', () => {
  const atmo = createAtmosphereFxSystem(TEST_MANIFEST, false);
  // Children order: [fogMesh, rainMesh, splashMesh, plumeMesh, sparkMesh]
  assert.equal(atmo.group.children.length, 5);
  const plumeMesh = atmo.group.children[3];
  const sparkMesh = atmo.group.children[4];

  assert.equal(plumeMesh.visible, true, 'plumeMesh must be visible before first update for shader warmup');
  assert.equal(sparkMesh.visible, true, 'sparkMesh must be visible before first update for shader warmup');

  atmo.update({
    time: 1.0,
    dt: 0.016,
    carX: 36,
    carSpeed: 0,
    carVisible: false,
    carLightsOn: false,
    floodlightOn: false,
    lightning: 0,
    emergencyRed: 0,
    emergencyBlue: 0,
    breakerTripped: false,
  });
  assert.equal(plumeMesh.visible, false, 'plumeMesh must hide when no car is visible');
  assert.equal(sparkMesh.visible, false, 'sparkMesh must hide when fuse breaker is healthy');

  atmo.update({
    time: 2.0,
    dt: 0.016,
    carX: 1.0,
    carSpeed: 4.0,
    carVisible: true,
    carLightsOn: true,
    floodlightOn: false,
    lightning: 0,
    emergencyRed: 0,
    emergencyBlue: 0,
    breakerTripped: true,
  });
  assert.equal(plumeMesh.visible, true, 'plumeMesh must show when car is visible');
  assert.equal(sparkMesh.visible, true, 'sparkMesh must show when fuse breaker is tripped');

  atmo.dispose();
});

test('createBoothInputController skips 60 Hz hover raycasting on touch while preserving tap-to-act and dirty-checks desktop cursor', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWin = g.window;
  const prevDoc = g.document;

  const canvasListeners = new Map<string, Array<(e: unknown) => void>>();
  let cursorWrites = 0;
  let currentCursor = '';
  const fakeCanvas = {
    style: {
      get cursor() {
        return currentCursor;
      },
      set cursor(v: string) {
        cursorWrites++;
        currentCursor = v;
      },
    },
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = canvasListeners.get(type) ?? [];
      list.push(fn);
      canvasListeners.set(type, list);
    },
  } as unknown as HTMLCanvasElement;

  g.window = {
    innerWidth: 400,
    innerHeight: 800,
    addEventListener: () => {},
  };
  g.document = {
    hidden: false,
    addEventListener: () => {},
  };

  try {
    const targetMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.2), new THREE.MeshBasicMaterial());
    targetMesh.position.set(0, 0, -2);
    targetMesh.updateMatrixWorld(true);
    targetMesh.userData.interactAction = 'floodlight';
    targetMesh.userData.interactLabel = 'TOGGLE FLOODLIGHT';
    targetMesh.userData.interactHotkey = 'F';

    let raycastCalls = 0;
    const origRaycast = targetMesh.raycast.bind(targetMesh);
    targetMesh.raycast = (rc, intersects) => {
      raycastCalls++;
      origRaycast(rc, intersects);
    };

    const camera = new THREE.PerspectiveCamera(60, 0.5, 0.1, 20);
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -2);
    camera.updateMatrixWorld(true);

    const sim = new ShiftSim();
    sim.startShift(false, false);

    const fakeAudio = { unlock: async () => {} } as unknown as BoothAudioEngine;
    let hoverTipCalls = 0;
    const fakeHud = {
      setHoverTip: () => {
        hoverTipCalls++;
      },
      toggleMute: () => {},
      toggleStreamHud: () => false,
      showToast: () => {},
      closeAudioMixer: () => {},
    } as unknown as BoothHud;

    // 1. Touch mode: 60 Hz updateHoverRaycast skips raycasting & cursor writes; tap pointerdown still acts!
    const touchCtrl = createBoothInputController({
      canvas: fakeCanvas,
      sim,
      audio: fakeAudio,
      hud: fakeHud,
      interactMeshes: [targetMesh],
      onRetryShift: () => {},
      touchInput: true,
    });

    for (let i = 0; i < 60; i++) {
      assert.equal(touchCtrl.updateHoverRaycast(camera), null);
    }
    assert.equal(raycastCalls, 0, 'touch devices must not run 60 Hz hover raycasts');
    assert.equal(cursorWrites, 0, 'touch devices must not write canvas.style.cursor');
    assert.equal(hoverTipCalls, 0);

    // Tapping center of canvas hits targetMesh once and toggles floodlight
    assert.equal(sim.floodlightOn, false);
    const downHandlers = canvasListeners.get('pointerdown') ?? [];
    for (const h of downHandlers) {
      h({ button: 0, pointerType: 'touch', clientX: 200, clientY: 400 });
    }
    assert.equal(raycastCalls, 1, 'touch tap must raycast once on pointerdown');
    assert.equal(sim.floodlightOn, true, 'touch tap on 3D mesh must execute its action');

    // 2. Desktop mode: dirty-checks canvas.style.cursor across 60 unchanged frames
    canvasListeners.clear();
    cursorWrites = 0;
    currentCursor = '';
    const deskCtrl = createBoothInputController({
      canvas: fakeCanvas,
      sim,
      audio: fakeAudio,
      hud: fakeHud,
      interactMeshes: [targetMesh],
      onRetryShift: () => {},
      touchInput: false,
    });

    for (let i = 0; i < 60; i++) {
      assert.equal(deskCtrl.updateHoverRaycast(camera), 'floodlight');
    }
    assert.equal(cursorWrites, 1, 'desktop hover must dirty-check canvas.style.cursor');
    assert.equal(currentCursor, 'pointer');

    targetMesh.geometry.dispose();
    (targetMesh.material as THREE.Material).dispose();
  } finally {
    if (prevWin === undefined) delete g.window;
    else g.window = prevWin;
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
  }
});

test('BoothHud.setHoverTip caches tip dimensions on content change to prevent 60 Hz layout reflow', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevDoc = g.document;
  const prevWin = g.window;
  const prevStorage = g.localStorage;

  let offsetReads = 0;
  const makeEl = (id: string) => {
    const cls = new Set<string>();
    const el = {
      id,
      dataset: {} as Record<string, string>,
      classList: {
        add: (c: string) => cls.add(c),
        remove: (c: string) => cls.delete(c),
        toggle: (c: string, force?: boolean) => (force === undefined ? !cls.delete(c) && Boolean(cls.add(c)) : force ? (cls.add(c), true) : (cls.delete(c), false)),
        contains: (c: string) => cls.has(c),
      },
      style: {
        left: '',
        top: '',
        display: '',
        width: '',
        background: '',
        color: '',
        transform: '',
        setProperty: () => {},
      },
      disabled: false,
      value: '',
      className: '',
      textContent: '',
      innerHTML: '',
      inert: false,
      addEventListener: () => {},
      get offsetWidth(): number {
        offsetReads++;
        return 180;
      },
      get offsetHeight(): number {
        offsetReads++;
        return 30;
      },
    };
    return el;
  };

  const els = new Map<string, ReturnType<typeof makeEl>>();
  const getOrMake = (id: string) => {
    let el = els.get(id);
    if (!el) {
      el = makeEl(id);
      els.set(id, el);
    }
    return el;
  };

  g.document = {
    getElementById: (id: string) => getOrMake(id),
    querySelectorAll: () => [],
    documentElement: makeEl('html'),
    body: makeEl('body'),
  };
  g.window = {
    innerWidth: 1280,
    innerHeight: 720,
    setTimeout: () => 1,
    clearTimeout: () => {},
  };
  g.localStorage = { getItem: () => null, setItem: () => {} };

  try {
    const hud = new BoothHud({
      onStart: () => {},
      onStation: () => {},
      onAction: () => {},
      onBreakerHold: () => {},
      onGetMuted: () => false,
      onSetMuted: () => {},
      onGetAudioVolumes: () => ({ voice: 1, sfx: 0.85, ambience: 0.78 }),
      onSetAudioVolume: () => {},
      onSkipTutorial: () => {},
      onToggleHelp: () => {},
    });

    offsetReads = 0;
    for (let i = 0; i < 60; i++) {
      hud.setHoverTip(true, 'TOGGLE FLOODLIGHT', 'F', 200 + i, 300 + i);
    }
    assert.equal(offsetReads, 2, 'offsetWidth/offsetHeight should be measured only once per distinct tooltip HTML');

    // Changing tooltip content re-measures once
    hud.setHoverTip(true, 'APPROVE & LIFT GATE', 'G', 250, 320);
    assert.equal(offsetReads, 4);
  } finally {
    if (prevDoc === undefined) delete g.document;
    else g.document = prevDoc;
    if (prevWin === undefined) delete g.window;
    else g.window = prevWin;
    if (prevStorage === undefined) delete g.localStorage;
    else g.localStorage = prevStorage;
  }
});
