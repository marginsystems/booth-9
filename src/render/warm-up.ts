import * as THREE from 'three';
import type { EncounterSpec } from '../sim/types.ts';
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

/** Keep the game's framebuffer and shader variants, but shade only a small tile behind the loading screen.
 * The viewport fits the whole view into the tile. The scissor also limits color and depth clears.
 * Never hold this state across a yield: the page may resize or draw the real view in the meantime.
 */
function withWarmUpTarget(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, work: () => void): void {
  const previous = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace();
  const level = renderer.getActiveMipmapLevel();
  const viewport = target.viewport.clone();
  const scissor = target.scissor.clone();
  const scissorTest = target.scissorTest;
  try {
    target.viewport.set(0, 0, Math.min(16, target.width), Math.min(16, target.height));
    target.scissor.copy(target.viewport);
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    work();
  } finally {
    target.viewport.copy(viewport);
    target.scissor.copy(scissor);
    target.scissorTest = scissorTest;
    renderer.setRenderTarget(previous, face, level);
  }
}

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
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const fallback = new Promise<void>((resolve) => { timeout = setTimeout(resolve, 2000); });
      await Promise.race([Promise.all(compiled), fallback]);
    } finally {
      clearTimeout(timeout);
    }
    for (const object of part) {
      object.layers.mask = camera.layers.mask;
      object.frustumCulled = false;
    }
    withWarmUpTarget(renderer, target, () => renderer.render(scene, camera));
    for (const object of part) object.layers.mask = 0;
    await letPageDraw();
  };

  for (const { object } of all) object.layers.mask = 0;
  try {
    let next = 0;
    while (next < queue.length) {
      const part: THREE.Object3D[] = [];
      const compiled: Array<Promise<unknown>> = [];
      const before = programCount(renderer);
      // Bind the target once per batch, even when dozens of meshes share a shader.
      withWarmUpTarget(renderer, target, () => {
        while (next < queue.length) {
          const object = queue[next++];
          compiled.push(renderer.compileAsync(object, camera, scene));
          part.push(object);
          if (programCount(renderer) - before >= 2 || part.length >= 40) break;
        }
      });
      // oxlint-disable-next-line no-await-in-loop -- one part after the other is the point
      await drawPart(part, compiled);
      onPart?.(next / queue.length);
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

/**
 * Extracts all shader-affecting visual features of an encounter so phone warm-up compiles every
 * runtime material/mesh/light/mirror/thermal variant without redundantly cloning identical combinations.
 */
export function encounterShaderFeatures(enc: EncounterSpec): Set<string> {
  const features = new Set<string>([
    `vehicle:${enc.vehicle}`,
    `cast:${enc.driverCast.cast}`,
    `hair:${enc.driverCast.hair}`,
    `castHair:${enc.driverCast.cast}:${enc.driverCast.hair}`,
    `sleep:${enc.driverCast.hasSleepingPassenger ? 1 : 0}`,
    `eyes:${enc.driverCast.corruptedEyes ? 1 : 0}`,
    `driverType:${enc.driverType}`,
    `headlights:${enc.hasHeadlights ? 1 : 0}`,
    `emergency:${enc.hasEmergencyLights ? 1 : 0}`,
    // Only backseat_stowaways and final_mimic mount extra crouched stowaway meshes in loadEncounter()
    `anomaly:${enc.anomaly === 'backseat_stowaways' || enc.anomaly === 'final_mimic' ? 'stowaways' : 'none'}`,
    `mirror:${enc.mirrorAnomaly}`,
  ]);
  for (const target of enc.thermalTargets) {
    features.add(`thermal:${target.kind}`);
  }
  return features;
}

/**
 * Dynamically picks a minimal greedy covering subset of `candidates` so `[initialEncounter, ...selected]`
 * covers every shader-affecting feature present across `[initialEncounter, ...candidates]`.
 */
export function selectWarmupEncounters(
  initialEncounter: EncounterSpec,
  candidates: readonly EncounterSpec[],
): EncounterSpec[] {
  const covered = encounterShaderFeatures(initialEncounter);
  const candidateFeatures = candidates.map((enc) => ({
    enc,
    features: encounterShaderFeatures(enc),
    picked: false,
  }));

  const selected: EncounterSpec[] = [];
  for (;;) {
    let bestIdx = -1;
    let bestGain = 0;
    for (let i = 0; i < candidateFeatures.length; i++) {
      const entry = candidateFeatures[i];
      if (entry.picked) continue;
      let gain = 0;
      for (const feat of entry.features) {
        if (!covered.has(feat)) gain++;
      }
      if (gain > bestGain) {
        bestGain = gain;
        bestIdx = i;
      }
    }
    if (bestIdx < 0 || bestGain === 0) break;
    const chosen = candidateFeatures[bestIdx];
    chosen.picked = true;
    selected.push(chosen.enc);
    for (const feat of chosen.features) {
      covered.add(feat);
    }
  }
  return selected;
}
