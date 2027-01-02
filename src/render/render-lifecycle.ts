import * as THREE from 'three';

export interface DisposableOwner {
  dispose: () => void;
}

export interface EventTargetLike {
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

export interface DocumentLike extends EventTargetLike {
  readonly hidden: boolean;
}

export interface RendererLike {
  dispose: () => void;
  getContext: () => { getExtension: (name: string) => unknown } | null;
}

export interface RenderLifecycleOptions {
  canvas: EventTargetLike;
  renderer: RendererLike;
  scene: THREE.Scene;
  phone: boolean;
  onPhoneContextRestored: () => void;
  owners?: DisposableOwner[];
  win?: EventTargetLike;
  doc?: DocumentLike;
  requestFrame?: (cb: FrameRequestCallback) => number;
  cancelFrame?: (id: number) => void;
  now?: () => number;
}

export interface RenderLifecycle {
  addOwner: (owner: DisposableOwner) => void;
  start: (onFrame: (dt: number, nowMs: number) => void) => void;
  disposeAll: () => void;
  isDisposed: () => boolean;
  isContextLost: () => boolean;
  hasPendingFrame: () => boolean;
}

function collectMaterialTextures(material: THREE.Material, textures: Set<THREE.Texture>): void {
  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture) {
      textures.add(value);
    }
  }
  if (material instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(material.uniforms)) {
      const val = uniform?.value;
      if (val instanceof THREE.Texture) {
        textures.add(val);
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (item instanceof THREE.Texture) {
            textures.add(item);
          }
        }
      }
    }
  }
}

/**
 * Traverses an Object3D subtree and disposes every unique skeleton (`boneTexture`),
 * instanced mesh buffer, geometry, material, standard material texture, and
 * ShaderMaterial uniform texture exactly once.
 */
export function disposeObjectResources(
  root: THREE.Object3D,
  extraTextures: ReadonlyArray<unknown> = [],
): void {
  const skeletons = new Set<THREE.Skeleton>();
  const instancedMeshes = new Set<THREE.InstancedMesh>();
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh && obj.skeleton) {
      skeletons.add(obj.skeleton);
    }
    if (obj instanceof THREE.InstancedMesh) {
      instancedMeshes.add(obj);
    }
    const maybeGeo = (obj as { geometry?: unknown }).geometry;
    if (maybeGeo instanceof THREE.BufferGeometry) {
      geometries.add(maybeGeo);
    }
    const maybeMat = (obj as { material?: unknown }).material;
    if (Array.isArray(maybeMat)) {
      for (const m of maybeMat) {
        if (m instanceof THREE.Material) {
          materials.add(m);
          collectMaterialTextures(m, textures);
        }
      }
    } else if (maybeMat instanceof THREE.Material) {
      materials.add(maybeMat);
      collectMaterialTextures(maybeMat, textures);
    }
  });

  for (const extra of extraTextures) {
    if (extra instanceof THREE.Texture) {
      textures.add(extra);
    }
  }

  for (const skel of skeletons) skel.dispose();
  for (const inst of instancedMeshes) inst.dispose();
  for (const tex of textures) tex.dispose();
  for (const mat of materials) mat.dispose();
  for (const geo of geometries) geo.dispose();
}

/**
 * Collects unique cloned materials and `THREE.Skeleton` instances from a cloned character
 * or encounter rig so swapping encounters frees every `Skeleton.boneTexture` and material.
 */
export function collectClonedRigDisposables(root: THREE.Object3D): Array<{ dispose: () => void }> {
  const skeletons = new Set<THREE.Skeleton>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh && obj.skeleton) {
      skeletons.add(obj.skeleton);
    }
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m) materials.add(m);
    }
  });
  return [...skeletons, ...materials];
}

/**
 * Disposes all deduplicated GPU resources still attached to a Three.js Scene,
 * including `scene.environment` and `scene.background` when they are textures.
 */
export function disposeSceneResources(scene: THREE.Scene): void {
  disposeObjectResources(scene, [scene.environment, scene.background]);
}

/**
 * Manages Booth 9's WebGL runtime lifecycle:
 * - Single stored `rafId` handle paused cleanly on `visibilitychange` (no duplicate RAF chains)
 * - `webglcontextlost` (`preventDefault()`) + paired `webglcontextrestored` (reload on phone, resume on desktop)
 * - Idempotent `pagehide` (ignoring bfcache `persisted`) GPU teardown; `beforeunload` does not dispose:
 *   explicit subsystem owners first, then scene traversal, then renderer + `WEBGL_lose_context`.
 */
export function createRenderLifecycle(options: RenderLifecycleOptions): RenderLifecycle {
  const {
    canvas,
    renderer,
    scene,
    phone,
    onPhoneContextRestored,
    owners = [],
    win = window,
    doc = document,
    requestFrame = (cb) => requestAnimationFrame(cb),
    cancelFrame = (id) => cancelAnimationFrame(id),
    now = () => performance.now(),
  } = options;

  const ownerList: DisposableOwner[] = [...owners];
  let rafId: number | null = null;
  let disposed = false;
  let contextLost = false;
  let lastNow = now();
  let frameCallback: ((dt: number, nowMs: number) => void) | null = null;

  const canRun = (): boolean => frameCallback !== null && !disposed && !contextLost && !doc.hidden;

  const cancelLoop = (): void => {
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
  };

  const frame = (ts: number): void => {
    rafId = null;
    if (!canRun() || !frameCallback) return;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastNow) / 1000));
    lastNow = ts;
    frameCallback(dt, ts);
    if (canRun() && rafId === null) {
      rafId = requestFrame(frame);
    }
  };

  const schedule = (): void => {
    if (!canRun() || rafId !== null) return;
    rafId = requestFrame(frame);
  };

  const onVisibilityChange = (): void => {
    if (disposed) return;
    if (doc.hidden) {
      cancelLoop();
      return;
    }
    if (canRun() && rafId === null) {
      lastNow = now();
      schedule();
    }
  };

  const onContextLost = (event: Event): void => {
    if (disposed) return;
    event.preventDefault();
    contextLost = true;
    cancelLoop();
  };

  const onContextRestored = (): void => {
    if (disposed) return;
    if (phone) {
      onPhoneContextRestored();
      return;
    }
    contextLost = false;
    if (canRun() && rafId === null) {
      lastNow = now();
      schedule();
    }
  };

  const disposeAll = (): void => {
    if (disposed) return;
    disposed = true;
    cancelLoop();

    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    win.removeEventListener('pagehide', onPageHide);

    for (const owner of ownerList) {
      try {
        owner.dispose();
      } catch {
        // Keep tearing down remaining GPU/worker owners
      }
    }
    ownerList.length = 0;

    disposeSceneResources(scene);

    try {
      renderer.dispose();
    } catch {
      // Ignore renderer errors if context is already lost
    }
    try {
      const ext = renderer.getContext()?.getExtension('WEBGL_lose_context') as
        | { loseContext?: () => void }
        | null
        | undefined;
      ext?.loseContext?.();
    } catch {
      // Ignore if WEBGL_lose_context is unavailable or already lost
    }
  };

  const onPageHide = (event: Event): void => {
    if ('persisted' in event && Boolean((event as PageTransitionEvent).persisted)) {
      return;
    }
    disposeAll();
  };

  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  doc.addEventListener('visibilitychange', onVisibilityChange);
  win.addEventListener('pagehide', onPageHide);

  return {
    addOwner(owner) {
      if (disposed) {
        try {
          owner.dispose();
        } catch {
          // Ignore teardown errors after disposal
        }
        return;
      }
      ownerList.push(owner);
    },
    start(onFrame) {
      frameCallback = onFrame;
      if (!canRun() || rafId !== null) return;
      lastNow = now();
      schedule();
    },
    disposeAll,
    isDisposed: () => disposed,
    isContextLost: () => contextLost,
    hasPendingFrame: () => rafId !== null,
  };
}
