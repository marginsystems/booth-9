import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { bloomSize, createBoothPostPipeline } from '../src/render/post-pipeline.ts';
import {
  collectClonedRigDisposables,
  createRenderLifecycle,
  disposeObjectResources,
  type DisposableOwner,
  type DocumentLike,
  type EventTargetLike,
  type RendererLike,
} from '../src/render/render-lifecycle.ts';

class FakeEventTarget implements EventTargetLike {
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: Event): void {
    const list = [...(this.listeners.get(type) ?? [])];
    for (const listener of list) {
      if (typeof listener === 'function') {
        listener(event);
      } else {
        listener.handleEvent(event);
      }
    }
  }
}

class FakeDocument extends FakeEventTarget implements DocumentLike {
  hidden = false;
}

function createHarness(opts?: {
  phone?: boolean;
  hidden?: boolean;
  owners?: DisposableOwner[];
  scene?: THREE.Scene;
  loseContextExt?: { loseContext?: () => void } | null;
  log?: string[];
}) {
  const log = opts?.log ?? [];
  const canvas = new FakeEventTarget();
  const win = new FakeEventTarget();
  const doc = new FakeDocument();
  doc.hidden = opts?.hidden ?? false;
  const scene = opts?.scene ?? new THREE.Scene();

  let clock = 1000;
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  const requestCalls: number[] = [];
  const cancelCalls: number[] = [];

  const requestFrame = (cb: FrameRequestCallback): number => {
    const id = nextId++;
    pending.set(id, cb);
    requestCalls.push(id);
    return id;
  };
  const cancelFrame = (id: number): void => {
    log.push(`cancelFrame:${id}`);
    cancelCalls.push(id);
    pending.delete(id);
  };
  const stepFrame = (advanceMs = 16): boolean => {
    const first = pending.entries().next();
    if (first.done) return false;
    const [id, cb] = first.value;
    pending.delete(id);
    clock += advanceMs;
    cb(clock);
    return true;
  };

  let phoneReloads = 0;
  let rendererDisposeCount = 0;
  let loseContextCount = 0;

  const defaultExt = {
    loseContext: () => {
      loseContextCount++;
      log.push('webgl:loseContext');
      const lost = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatch('webglcontextlost', lost);
    },
  };
  const extValue = opts && 'loseContextExt' in opts ? opts.loseContextExt : defaultExt;

  const renderer: RendererLike = {
    dispose() {
      rendererDisposeCount++;
      log.push('renderer:dispose');
    },
    getContext() {
      return {
        getExtension(name: string) {
          return name === 'WEBGL_lose_context' ? extValue : null;
        },
      };
    },
  };

  const lifecycle = createRenderLifecycle({
    canvas,
    renderer,
    scene,
    phone: opts?.phone ?? false,
    onPhoneContextRestored: () => {
      phoneReloads++;
    },
    owners: opts?.owners,
    win,
    doc,
    requestFrame,
    cancelFrame,
    now: () => clock,
  });

  return {
    lifecycle,
    canvas,
    win,
    doc,
    scene,
    pending,
    requestCalls,
    cancelCalls,
    stepFrame,
    advanceClock: (ms: number) => {
      clock += ms;
    },
    getPhoneReloads: () => phoneReloads,
    getRendererDisposeCount: () => rendererDisposeCount,
    getLoseContextCount: () => loseContextCount,
    log,
  };
}

test('visibilitychange pauses background RAF, resets lastNow on resume, and never spawns duplicate RAF chains', () => {
  const h = createHarness();
  const dts: number[] = [];

  h.lifecycle.start((dt) => {
    dts.push(dt);
  });

  assert.equal(h.pending.size, 1);
  assert.equal(h.lifecycle.hasPendingFrame(), true);

  // Two normal frames at 16ms
  assert.equal(h.stepFrame(16), true);
  assert.equal(h.stepFrame(16), true);
  assert.equal(dts.length, 2);
  assert.ok(Math.abs(dts[0] - 0.016) < 1e-6);
  assert.equal(h.pending.size, 1);

  // Background the tab: pending RAF is cancelled immediately
  const pendingIdBeforeHide = [...h.pending.keys()][0];
  h.doc.hidden = true;
  h.doc.dispatch('visibilitychange', new Event('visibilitychange'));
  assert.equal(h.pending.size, 0);
  assert.equal(h.lifecycle.hasPendingFrame(), false);
  assert.deepEqual(h.cancelCalls, [pendingIdBeforeHide]);

  // 60 seconds pass while hidden; returning to visible resets lastNow and schedules ONE RAF
  h.advanceClock(60_000);
  h.doc.hidden = false;
  h.doc.dispatch('visibilitychange', new Event('visibilitychange'));
  assert.equal(h.pending.size, 1);
  const countAfterResume = h.requestCalls.length;

  // Duplicate visible event must NOT schedule a second RAF chain
  h.doc.dispatch('visibilitychange', new Event('visibilitychange'));
  assert.equal(h.pending.size, 1);
  assert.equal(h.requestCalls.length, countAfterResume);

  // First resumed frame gets ~16ms delta instead of a 60s spike clamped to 50ms
  assert.equal(h.stepFrame(16), true);
  assert.equal(dts.length, 3);
  assert.ok(Math.abs(dts[2] - 0.016) < 1e-6);
  assert.equal(h.pending.size, 1);
});

test('starting while document is already hidden waits for visibilitychange before scheduling RAF', () => {
  const h = createHarness({ hidden: true });
  let ticks = 0;

  h.lifecycle.start(() => {
    ticks++;
  });
  assert.equal(h.pending.size, 0);
  assert.equal(h.lifecycle.hasPendingFrame(), false);

  h.doc.hidden = false;
  h.doc.dispatch('visibilitychange', new Event('visibilitychange'));
  assert.equal(h.pending.size, 1);
  h.stepFrame(16);
  assert.equal(ticks, 1);
});

test('webglcontextlost calls preventDefault, marks context lost, cancels RAF, and blocks visibility resume', () => {
  const h = createHarness({ phone: false });
  let ticks = 0;
  h.lifecycle.start(() => {
    ticks++;
  });
  assert.equal(h.pending.size, 1);

  const lostEvent = new Event('webglcontextlost', { cancelable: true });
  h.canvas.dispatch('webglcontextlost', lostEvent);

  assert.equal(lostEvent.defaultPrevented, true);
  assert.equal(h.lifecycle.isContextLost(), true);
  assert.equal(h.pending.size, 0);
  assert.equal(h.lifecycle.hasPendingFrame(), false);

  // Visibility churn while context is lost must NOT resume RAF
  h.doc.hidden = true;
  h.doc.dispatch('visibilitychange', new Event('visibilitychange'));
  h.doc.hidden = false;
  h.doc.dispatch('visibilitychange', new Event('visibilitychange'));
  assert.equal(h.pending.size, 0);
  assert.equal(ticks, 0);
});

test('webglcontextrestored reloads on phone and resumes cleanly on desktop only when visible and not disposed', () => {
  // Phone path: reload on restore, never resume RAF
  const phoneHarness = createHarness({ phone: true });
  phoneHarness.lifecycle.start(() => {});
  const phoneLost = new Event('webglcontextlost', { cancelable: true });
  phoneHarness.canvas.dispatch('webglcontextlost', phoneLost);
  assert.equal(phoneLost.defaultPrevented, true);
  assert.equal(phoneHarness.pending.size, 0);

  phoneHarness.canvas.dispatch('webglcontextrestored', new Event('webglcontextrestored'));
  assert.equal(phoneHarness.getPhoneReloads(), 1);
  assert.equal(phoneHarness.pending.size, 0);

  // Desktop path: resumes cleanly when visible, stays paused if hidden, never duplicates RAF
  const desktopHarness = createHarness({ phone: false });
  const dts: number[] = [];
  desktopHarness.lifecycle.start((dt) => dts.push(dt));
  desktopHarness.canvas.dispatch('webglcontextlost', new Event('webglcontextlost', { cancelable: true }));
  desktopHarness.advanceClock(30_000);

  // Restoring while hidden clears contextLost but keeps RAF paused
  desktopHarness.doc.hidden = true;
  desktopHarness.canvas.dispatch('webglcontextrestored', new Event('webglcontextrestored'));
  assert.equal(desktopHarness.lifecycle.isContextLost(), false);
  assert.equal(desktopHarness.getPhoneReloads(), 0);
  assert.equal(desktopHarness.pending.size, 0);

  // Returning to visible resumes exactly one RAF
  desktopHarness.doc.hidden = false;
  desktopHarness.doc.dispatch('visibilitychange', new Event('visibilitychange'));
  assert.equal(desktopHarness.pending.size, 1);

  // Spurious second restored event must not duplicate RAF
  desktopHarness.canvas.dispatch('webglcontextrestored', new Event('webglcontextrestored'));
  assert.equal(desktopHarness.pending.size, 1);

  desktopHarness.stepFrame(16);
  assert.equal(dts.length, 1);
  assert.ok(Math.abs(dts[0] - 0.016) < 1e-6);
});

test('pagehide ignores bfcache persisted events and runs idempotent owner-first GPU teardown on unload', () => {
  const log: string[] = [];
  const scene = new THREE.Scene();

  const counts = new Map<string, number>();
  const trackDispose = <T extends { dispose: () => void }>(label: string, obj: T): T => {
    const orig = obj.dispose.bind(obj);
    obj.dispose = () => {
      counts.set(label, (counts.get(label) ?? 0) + 1);
      log.push(label);
      orig();
    };
    return obj;
  };

  // Shared geometry, standard material, and texture across two meshes to verify deduplication
  const sharedGeo = trackDispose('scene:geo', new THREE.BoxGeometry(1, 1, 1));
  const mapTex = trackDispose('scene:mapTex', new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const sharedMat = trackDispose('scene:stdMat', new THREE.MeshStandardMaterial({ map: mapTex }));
  scene.add(new THREE.Mesh(sharedGeo, sharedMat), new THREE.Mesh(sharedGeo, sharedMat));

  // ShaderMaterial uniform texture (like crtHudTex) + scene.environment texture
  const hudTex = trackDispose('scene:hudTex', new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const shaderMat = trackDispose(
    'scene:shaderMat',
    new THREE.ShaderMaterial({ uniforms: { tHud: { value: hudTex } } }),
  );
  scene.add(new THREE.Mesh(sharedGeo, shaderMat));

  const envTex = trackDispose('scene:envTex', new THREE.DataTexture(new Uint8Array(4), 1, 1));
  scene.environment = envTex;

  const makeOwner = (name: string): DisposableOwner => ({
    dispose: () => {
      counts.set(name, (counts.get(name) ?? 0) + 1);
      log.push(name);
    },
  });

  const h = createHarness({
    scene,
    log,
    owners: [
      makeOwner('owner:hardware'),
      makeOwner('owner:atmosphere'),
      makeOwner('owner:bounceLight'),
      makeOwner('owner:post'),
    ],
  });
  h.lifecycle.start(() => {});
  assert.equal(h.pending.size, 1);

  // Persisted pagehide (bfcache) must NOT dispose anything
  const persistedHide = Object.assign(new Event('pagehide'), { persisted: true });
  h.win.dispatch('pagehide', persistedHide);
  assert.equal(h.lifecycle.isDisposed(), false);
  assert.equal(log.length, 0);
  assert.equal(h.pending.size, 1);

  // Non-persisted pagehide runs full teardown in strict order
  let lostEventDuringTeardown: Event | null = null;
  h.canvas.addEventListener('webglcontextlost', (e) => {
    lostEventDuringTeardown = e;
  });
  const realHide = Object.assign(new Event('pagehide'), { persisted: false });
  h.win.dispatch('pagehide', realHide);

  assert.equal(h.lifecycle.isDisposed(), true);
  assert.equal(h.pending.size, 0);
  assert.equal(h.getRendererDisposeCount(), 1);
  assert.equal(h.getLoseContextCount(), 1);

  // Verify strict order: RAF cancelled -> explicit owners -> scene resources -> renderer -> loseContext
  const cancelIdx = log.findIndex((entry) => entry.startsWith('cancelFrame:'));
  const hwIdx = log.indexOf('owner:hardware');
  const atmoIdx = log.indexOf('owner:atmosphere');
  const bounceIdx = log.indexOf('owner:bounceLight');
  const postIdx = log.indexOf('owner:post');
  const firstSceneIdx = log.findIndex((entry) => entry.startsWith('scene:'));
  const lastSceneIdx = log.findLastIndex((entry) => entry.startsWith('scene:'));
  const rendererIdx = log.indexOf('renderer:dispose');
  const loseCtxIdx = log.indexOf('webgl:loseContext');

  assert.ok(cancelIdx >= 0 && cancelIdx < hwIdx, `cancelFrame must precede owners: ${log.join(', ')}`);
  assert.ok(hwIdx < atmoIdx && atmoIdx < bounceIdx && bounceIdx < postIdx, `owners must run in order: ${log.join(', ')}`);
  assert.ok(postIdx < firstSceneIdx, `all explicit owners must run before scene traversal: ${log.join(', ')}`);
  assert.ok(lastSceneIdx < rendererIdx, `scene traversal must precede renderer.dispose: ${log.join(', ')}`);
  assert.ok(rendererIdx < loseCtxIdx, `renderer.dispose must precede WEBGL_lose_context: ${log.join(', ')}`);

  // Every deduplicated resource and explicit owner was disposed exactly once
  for (const key of [
    'owner:hardware',
    'owner:atmosphere',
    'owner:bounceLight',
    'owner:post',
    'scene:geo',
    'scene:stdMat',
    'scene:shaderMat',
    'scene:mapTex',
    'scene:hudTex',
    'scene:envTex',
  ]) {
    assert.equal(counts.get(key), 1, `expected ${key} to be disposed exactly once`);
  }

  // Intentional loseContext during teardown must NOT have preventDefault() called by lifecycle
  assert.ok(lostEventDuringTeardown !== null);
  assert.equal((lostEventDuringTeardown as Event).defaultPrevented, false);

  // Subsequent pagehide and direct disposeAll() are strict no-ops
  const snapshotLen = log.length;
  h.win.dispatch('pagehide', Object.assign(new Event('pagehide'), { persisted: false }));
  h.lifecycle.disposeAll();
  assert.equal(log.length, snapshotLen);

  // Post-disposal visibility/restore events cannot restart RAF
  h.doc.hidden = false;
  h.doc.dispatch('visibilitychange', new Event('visibilitychange'));
  h.canvas.dispatch('webglcontextrestored', new Event('webglcontextrestored'));
  assert.equal(h.pending.size, 0);
});

test('beforeunload does not prematurely dispose and non-persisted pagehide tolerates missing or throwing WEBGL_lose_context', () => {
  const ownerLog: string[] = [];
  const h = createHarness({
    owners: [{ dispose: () => ownerLog.push('owner') }],
    loseContextExt: {
      loseContext() {
        throw new Error('context already lost');
      },
    },
  });
  h.lifecycle.start(() => {});

  // beforeunload must not tear down GPU state (preserves bfcache and cancelled navigations)
  h.win.dispatch('beforeunload', new Event('beforeunload'));
  assert.equal(h.lifecycle.isDisposed(), false);
  assert.deepEqual(ownerLog, []);
  assert.equal(h.getRendererDisposeCount(), 0);

  assert.doesNotThrow(() => {
    h.win.dispatch('pagehide', Object.assign(new Event('pagehide'), { persisted: false }));
  });
  assert.equal(h.lifecycle.isDisposed(), true);
  assert.deepEqual(ownerLog, ['owner']);
  assert.equal(h.getRendererDisposeCount(), 1);

  // Following pagehide is idempotent
  h.win.dispatch('pagehide', Object.assign(new Event('pagehide'), { persisted: false }));
  assert.deepEqual(ownerLog, ['owner']);
  assert.equal(h.getRendererDisposeCount(), 1);
});

test('bloomSize halves dimensions on phones with a >=2px floor and preserves full size on desktop', () => {
  assert.deepEqual(bloomSize(1920, 1080, false), [1920, 1080]);
  assert.deepEqual(bloomSize(1366.9, 768.4, false), [1366, 768]);
  assert.deepEqual(bloomSize(800, 1600, true), [400, 800]);
  assert.deepEqual(bloomSize(1179, 2556, true), [589, 1278]);
  assert.deepEqual(bloomSize(3, 2, true), [2, 2]);
  assert.deepEqual(bloomSize(1, 0, false), [2, 2]);
});

test('createBoothPostPipeline applies bloomSize at construction and setSize while preserving 8-bit phone SMAA masks', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevImage = g.Image;
  g.window = { innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1 };
  g.Image = class FakeImage {
    src = '';
    onload: (() => void) | null = null;
  };

  try {
    const renderer = { getPixelRatio: () => 1 } as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();

    const inspectPipeline = (phone: boolean) => {
      const post = createBoothPostPipeline(renderer, scene, camera, false, phone);
      // effects children: [0]=highPass, [1..5]=separableBlur[0..4], [6]=composite, [7]=blend, [8]=smaaEdges, [9]=smaaWeights, [10]=smaaBlend
      const blur0Mat = (post.effects.children[1] as THREE.Mesh).material as THREE.ShaderMaterial;
      const smaaWeightsMat = (post.effects.children[9] as THREE.Mesh).material as THREE.ShaderMaterial;
      const smaaBlendMat = (post.effects.children[10] as THREE.Mesh).material as THREE.ShaderMaterial;
      const edgesTex = smaaWeightsMat.uniforms.tDiffuse.value as THREE.Texture;
      const weightsTex = smaaBlendMat.uniforms.tDiffuse.value as THREE.Texture;
      return { post, blur0Mat, edgesTex, weightsTex };
    };

    const phonePipe = inspectPipeline(true);
    const desktopPipe = inspectPipeline(false);

    // At construction (1200x800, pr=1): desktop bloom mip0 is 600x400; phone bloom mip0 is 300x200 (half-res)
    const phoneInitInv = phonePipe.blur0Mat.uniforms.invSize.value as THREE.Vector2;
    const deskInitInv = desktopPipe.blur0Mat.uniforms.invSize.value as THREE.Vector2;
    assert.ok(Math.abs(phoneInitInv.x - 1 / 300) < 1e-6);
    assert.ok(Math.abs(phoneInitInv.y - 1 / 200) < 1e-6);
    assert.ok(Math.abs(deskInitInv.x - 1 / 600) < 1e-6);
    assert.ok(Math.abs(deskInitInv.y - 1 / 400) < 1e-6);

    // Phone keeps 8-bit SMAA masks; desktop keeps HalfFloat SMAA masks
    assert.equal(phonePipe.edgesTex.type, THREE.UnsignedByteType);
    assert.equal(phonePipe.weightsTex.type, THREE.UnsignedByteType);
    assert.equal(desktopPipe.edgesTex.type, THREE.HalfFloatType);
    assert.equal(desktopPipe.weightsTex.type, THREE.HalfFloatType);

    // After setSize(1600, 1000, 1): desktop bloom mip0 is 800x500; phone bloom mip0 is 400x250
    phonePipe.post.setSize(1600, 1000, 1);
    desktopPipe.post.setSize(1600, 1000, 1);
    const phoneResizedInv = phonePipe.blur0Mat.uniforms.invSize.value as THREE.Vector2;
    const deskResizedInv = desktopPipe.blur0Mat.uniforms.invSize.value as THREE.Vector2;
    assert.ok(Math.abs(phoneResizedInv.x - 1 / 400) < 1e-6);
    assert.ok(Math.abs(phoneResizedInv.y - 1 / 250) < 1e-6);
    assert.ok(Math.abs(deskResizedInv.x - 1 / 800) < 1e-6);
    assert.ok(Math.abs(deskResizedInv.y - 1 / 500) < 1e-6);

    phonePipe.post.dispose();
    desktopPipe.post.dispose();
  } finally {
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
    if (prevImage === undefined) delete g.Image;
    else g.Image = prevImage;
  }
});

test('disposeObjectResources and collectClonedRigDisposables dispose unique Skeleton.boneTexture and InstancedMesh once', () => {
  const bone = new THREE.Bone();
  const sharedSkeleton = new THREE.Skeleton([bone]);
  sharedSkeleton.boneTexture = new THREE.DataTexture(new Float32Array(16), 4, 1, THREE.RGBAFormat, THREE.FloatType);

  let skelDisposes = 0;
  let boneTexDisposes = 0;
  const origSkelDispose = sharedSkeleton.dispose.bind(sharedSkeleton);
  sharedSkeleton.dispose = () => {
    skelDisposes++;
    origSkelDispose();
  };
  const origTexDispose = sharedSkeleton.boneTexture.dispose.bind(sharedSkeleton.boneTexture);
  sharedSkeleton.boneTexture.dispose = () => {
    boneTexDisposes++;
    origTexDispose();
  };

  const geo = new THREE.BoxGeometry(1, 1, 1);
  const matA = new THREE.MeshStandardMaterial();
  const matB = new THREE.MeshStandardMaterial();
  let matADisposes = 0;
  let matBDisposes = 0;
  const origMatA = matA.dispose.bind(matA);
  matA.dispose = () => {
    matADisposes++;
    origMatA();
  };
  const origMatB = matB.dispose.bind(matB);
  matB.dispose = () => {
    matBDisposes++;
    origMatB();
  };

  // Two SkinnedMeshes sharing the same Skeleton (mirrors MakeHuman multi-part rigs)
  const smA = new THREE.SkinnedMesh(geo, matA);
  smA.bind(sharedSkeleton);
  const smB = new THREE.SkinnedMesh(geo, matB);
  smB.bind(sharedSkeleton);

  const rig = new THREE.Group();
  rig.add(bone, smA, smB);

  const tracked = collectClonedRigDisposables(rig);
  assert.equal(tracked.length, 3, 'expected 1 unique skeleton + 2 unique materials');
  for (const d of tracked) d.dispose();
  assert.equal(skelDisposes, 1, 'shared skeleton must be disposed exactly once on encounter swap');
  assert.equal(boneTexDisposes, 1, 'Skeleton.boneTexture must be freed on encounter swap');
  assert.equal(matADisposes, 1);
  assert.equal(matBDisposes, 1);

  // Verify disposeObjectResources disposes unique skeletons AND InstancedMesh buffers
  const bone2 = new THREE.Bone();
  const skel2 = new THREE.Skeleton([bone2]);
  skel2.boneTexture = new THREE.DataTexture(new Float32Array(16), 4, 1, THREE.RGBAFormat, THREE.FloatType);
  let skel2Disposes = 0;
  const origSkel2 = skel2.dispose.bind(skel2);
  skel2.dispose = () => {
    skel2Disposes++;
    origSkel2();
  };

  const geo2 = new THREE.BoxGeometry(1, 1, 1);
  const mat2 = new THREE.MeshStandardMaterial();
  const sm2a = new THREE.SkinnedMesh(geo2, mat2);
  sm2a.bind(skel2);
  const sm2b = new THREE.SkinnedMesh(geo2, mat2);
  sm2b.bind(skel2);

  const inst = new THREE.InstancedMesh(geo2, mat2, 3);
  let instDisposes = 0;
  const origInstDispose = inst.dispose.bind(inst);
  inst.dispose = () => {
    instDisposes++;
    origInstDispose();
  };

  const root = new THREE.Group();
  root.add(bone2, sm2a, sm2b, inst);
  disposeObjectResources(root);

  assert.equal(skel2Disposes, 1, 'disposeObjectResources must dispose each unique skeleton once');
  assert.equal(skel2.boneTexture, null, 'skeleton.dispose() must clear boneTexture');
  assert.equal(instDisposes, 1, 'disposeObjectResources must dispose InstancedMesh instance buffers');
  geo.dispose();
});
