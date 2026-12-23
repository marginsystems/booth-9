import * as THREE from 'three';
import { PHONE } from './device-look.ts';
import { LAYER_THERMAL } from './vehicle-specs.ts';

/**
 * On a phone, resolves once the page has had a chance to draw, so the loading bar moves between two parts that keep
 * the page busy. A hidden page draws nothing, so it does not wait for it. A computer goes straight on.
 */
export async function letPageDraw(): Promise<void> {
  if (!PHONE) return;
  await new Promise<void>((resolve) => {
    const late = setTimeout(resolve, 120);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(late);
        resolve();
      }),
    );
  });
}

const isDrawn = (o: THREE.Object3D) =>
  o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line || o instanceof THREE.Sprite;

const programCount = (renderer: THREE.WebGLRenderer) => renderer.info.programs?.length ?? 0;

/**
 * Prepares the shaders of everything under `root` a few at a time, and draws each object once, because a phone only
 * finishes a shader at its first use. Doing that in one go stops an iPhone for half a minute.
 *
 * Objects take turns by layer and never by `visible`: hiding a parent would hide its lights too, and another number of
 * lights needs other shaders.
 */
export async function warmUpInParts(params: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** The picture the game draws into: drawing to the screen needs other shaders. */
  target: THREE.WebGLRenderTarget;
  root: THREE.Object3D;
  onPart?: (share: number) => void;
}): Promise<void> {
  const { renderer, scene, camera, target, root, onPart } = params;
  const all: Array<{ object: THREE.Object3D; mask: number; culled: boolean }> = [];
  scene.traverse((object) => {
    if (isDrawn(object)) all.push({ object, mask: object.layers.mask, culled: object.frustumCulled });
  });
  const own = new Set<THREE.Object3D>();
  root.traverse((object) => own.add(object));
  // What only the heat camera sees is drawn without any lights, so its shaders are made when that camera draws
  const queue = all.filter(({ object, mask }) => own.has(object) && mask !== 1 << LAYER_THERMAL).map(({ object }) => object);

  const drawPart = async (part: THREE.Object3D[], compiled: Array<Promise<unknown>>) => {
    // Some drivers never say that they are done; drawing then waits for them itself
    await Promise.race([Promise.all(compiled), new Promise((resolve) => setTimeout(resolve, 2000))]);
    for (const object of part) {
      object.layers.mask = camera.layers.mask;
      object.frustumCulled = false;
    }
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    for (const object of part) object.layers.mask = 0;
    await letPageDraw();
  };

  for (const { object } of all) object.layers.mask = 0;
  try {
    let part: THREE.Object3D[] = [];
    let compiled: Array<Promise<unknown>> = [];
    let before = programCount(renderer);
    for (const [i, object] of queue.entries()) {
      renderer.setRenderTarget(target);
      compiled.push(renderer.compileAsync(object, camera, scene));
      renderer.setRenderTarget(null);
      part.push(object);
      if (programCount(renderer) - before < 2 && part.length < 40 && i < queue.length - 1) continue;
      // oxlint-disable-next-line no-await-in-loop -- one part after the other is the point
      await drawPart(part, compiled);
      onPart?.((i + 1) / queue.length);
      part = [];
      compiled = [];
      before = programCount(renderer);
    }
  } finally {
    for (const { object, mask, culled } of all) {
      object.layers.mask = mask;
      object.frustumCulled = culled;
    }
  }
}

const kept = new WeakSet<object>();

/** Keeps every shader made so far: a car takes its materials with it when it leaves, and the next one needs them. */
export function keepShaders(renderer: THREE.WebGLRenderer): void {
  for (const program of renderer.info.programs ?? []) {
    if (kept.has(program)) continue;
    kept.add(program);
    program.usedTimes++;
  }
}
