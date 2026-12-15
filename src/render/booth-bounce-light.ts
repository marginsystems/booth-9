import * as THREE from 'three';
import {
  createBounceArrival,
  type BounceBox,
  type BounceLightSource,
  type BounceScene,
  type BounceStats,
} from '../three-kit/bounce-light/index.ts';
import {
  applyBounceLight,
  clearBounceVolume,
  createBounceUniforms,
  installBounceVolume,
  setBounceStrength,
  setBounceWetness,
  type BounceGpuVolume,
  type BounceUniforms,
} from '../three-kit/bounce-light/three-adapter.ts';
import {
  bakeBounceLightAsync,
  type BounceBakeAsyncOptions,
} from '../three-kit/bounce-light/worker-client.ts';
import type { BoothManifest } from '../sim/types.ts';

export const BOOTH_BOUNCE_CONFIG = {
  arrivalSeconds: 0.65,
  diffuseGain: 1.48,
  ambientFloor: 0.02,
  specularGain: 1.05,
  wetSpecularBoost: 1.85,
  wetRoadSheen: 0.92,
  clearcoatGain: 1.18,
  wetness: 0.96,
} as const;

export interface BoothBounceLightSystem {
  readonly uniforms: BounceUniforms;
  readonly ready: Promise<BounceStats | null>;
  stats: () => BounceStats | null;
  attach: (root: THREE.Object3D) => void;
  withSuspended: <T>(work: () => T) => T;
  update: (params: {
    dt: number;
    breakerTripped: boolean;
    fluorFlicker: number;
    floodlightOn: boolean;
    lightning: number;
  }) => void;
  dispose: () => void;
}

/**
 * Builds Booth 9's physical 3D AABB occlusion geometry and multi-bounce emitters
 * for @marginsystems/bounce-light (0.1.0@cdb8c2f), matching the precompute-once,
 * GPU-sampled light-field architecture used in Coastline and The Lost Storm.
 */
export function buildBoothBounceScene(manifest: BoothManifest): BounceScene {
  const laneZ = manifest.anchors.laneZ;
  const [fx, fy, fz] = manifest.anchors.fluorPos;
  const [dx, dy, dz] = manifest.anchors.deskLampPos;

  // 3D AABB occluders representing Booth 9 walls (with window cutouts), roof,
  // structural canopy trusses/columns, highway jersey barriers, and guardrails.
  const blockers: BounceBox[] = [
    // Booth front knee wall (below service glass) & header (above service glass)
    { minX: -1.16, maxX: 1.16, minY: 0.0, maxY: 0.95, minZ: -1.04, maxZ: -0.86 },
    { minX: -1.16, maxX: 1.16, minY: 2.16, maxY: 2.66, minZ: -1.04, maxZ: -0.86 },
    // Booth rear solid steel wall
    { minX: -1.16, maxX: 1.16, minY: 0.0, maxY: 2.66, minZ: 0.96, maxZ: 1.14 },
    // Booth left & right knee walls + rear solid wall sections
    { minX: -1.24, maxX: -0.96, minY: 0.0, maxY: 0.96, minZ: -0.95, maxZ: 1.05 },
    { minX: -1.24, maxX: -0.96, minY: 0.96, maxY: 2.66, minZ: 0.25, maxZ: 1.05 },
    { minX: 0.96, maxX: 1.24, minY: 0.0, maxY: 0.96, minZ: -0.95, maxZ: 1.05 },
    { minX: 0.96, maxX: 1.24, minY: 0.96, maxY: 2.66, minZ: 0.20, maxZ: 1.05 },
    // Booth exterior roof cap
    { minX: -1.39, maxX: 1.39, minY: 2.54, maxY: 2.80, minZ: -1.18, maxZ: 1.24 },
    // Overhead highway toll canopy roof slab & fascia
    { minX: -4.45, maxX: 4.45, minY: 3.86, maxY: 4.52, minZ: -6.15, maxZ: 1.65 },
    // Canopy concrete columns (matching build_and_bake.py exact coordinates)
    { minX: -2.96, maxX: -2.34, minY: 0.0, maxY: 3.92, minZ: -5.02, maxZ: -4.38 },
    { minX: 2.34, maxX: 2.96, minY: 0.0, maxY: 3.92, minZ: -5.02, maxZ: -4.38 },
    { minX: -2.72, maxX: -2.18, minY: 0.0, maxY: 3.92, minZ: -0.02, maxZ: 0.52 },
    { minX: 2.18, maxX: 2.72, minY: 0.0, maxY: 3.92, minZ: -0.02, maxZ: 0.52 },
    // Far highway concrete jersey barriers & W-beam guardrail bank
    { minX: -22.0, maxX: 22.0, minY: 0.0, maxY: 0.88, minZ: -5.35, maxZ: -4.65 },
    // Sculpted coastal hillside & cliff embankment behind Route 1 (occludes sodium light for deep horror forest shadows!)
    { minX: -24.0, maxX: 24.0, minY: 0.0, maxY: 3.85, minZ: -14.0, maxZ: -6.8 },
    // Rear alley road barriers & wooded rear embankment
    { minX: -5.0, maxX: -2.6, minY: 0.0, maxY: 0.85, minZ: 3.35, maxZ: 3.95 },
    { minX: 2.6, maxX: 5.0, minY: 0.0, maxY: 0.85, minZ: 3.35, maxZ: 3.95 },
    { minX: -18.0, maxX: 18.0, minY: 0.0, maxY: 3.20, minZ: 6.8, maxZ: 12.0 },
  ];

  // Physical emitters + auto floor/wall bounce patches precomputed once into the 2.5D volume
  // Replaces redundant raw PointLights (canopySodium, rearSconceLight, interiorFluorLight, hemi)!
  const lights: BounceLightSource[] = [
    // 1. Overhead canopy sodium-vapor soffit area light directly above toll lane
    {
      kind: 'rect',
      center: [0.0, 3.68, laneZ],
      axisU: [3.2, 0, 0],
      axisV: [0, 0, 1.25],
      color: [1.0, 0.54, 0.16],
      power: 21.0,
      reach: 16.5,
      samplesU: 3,
      samplesV: 2,
      facing: { normal: [0, -1, 0], frontBias: 0.52, backCutoff: -0.15 },
    },
    // 2. Approach & exit coastal highway sodium streetlamps
    {
      kind: 'point',
      position: [9.2, 4.9, -4.3],
      color: [1.0, 0.50, 0.14],
      power: 22.0,
      reach: 21.0,
    },
    {
      kind: 'point',
      position: [-9.8, 4.9, -4.3],
      color: [1.0, 0.50, 0.14],
      power: 20.0,
      reach: 21.0,
    },
    // 3. Booth 9 interior overhead fluorescent tube (casts cool green-white bounce inside & spills out window)
    {
      kind: 'line',
      start: [fx - 0.52, fy - 0.06, fz],
      end: [fx + 0.52, fy - 0.06, fz],
      color: [0.76, 1.0, 0.88],
      power: 5.2,
      reach: 8.2,
      samples: 3,
    },
    // 4. Booth 9 front service window spill rect (carries warm-cool interior glow onto driver faces & wet paint)
    {
      kind: 'rect',
      center: [0.0, 1.48, -1.16],
      axisU: [0.78, 0, 0],
      axisV: [0, 0.50, 0],
      color: [0.96, 0.84, 0.64],
      power: 4.4,
      reach: 6.8,
      samplesU: 2,
      samplesV: 2,
      facing: { normal: [0, 0, -1], frontBias: 0.58, backCutoff: -0.05 },
    },
    // 5. Warm tungsten gooseneck desk lamp inside booth
    {
      kind: 'point',
      position: [dx + 0.06, dy - 0.12, dz + 0.06],
      color: [1.0, 0.66, 0.26],
      power: 3.6,
      reach: 4.6,
    },
    // 6. Rear alley sodium sconce & rear lot streetlamp (bounced rim lighting for CAM-02 & prowler)
    {
      kind: 'point',
      position: [0.0, 2.38, 1.42],
      color: [1.0, 0.50, 0.16],
      power: 12.5,
      reach: 13.5,
    },
    {
      kind: 'point',
      position: [-2.2, 4.6, 4.4],
      color: [0.94, 0.48, 0.15],
      power: 14.5,
      reach: 17.5,
    },
    // 7. Deep midnight-indigo overcast coastal storm sky fill (moody cold-blue clearcoat & puddle highlights)
    {
      kind: 'rect',
      center: [0.0, 7.2, laneZ - 3.5],
      axisU: [14.0, 0, 0],
      axisV: [0, 0, 6.0],
      color: [0.16, 0.28, 0.56],
      power: 6.8,
      reach: 26.0,
      samplesU: 3,
      samplesV: 2,
      facing: { normal: [0, -1, 0], frontBias: 0.40, backCutoff: 0.0 },
    },
  ];

  return {
    blockers,
    lights,
    settings: {
      bounds: { minX: -24, maxX: 24, minZ: -14, maxZ: 12 },
      pageMetres: 8,
      innerCells: 10,
      dirInnerCells: 5,
      heights: [0.35, 1.15, 2.15, 3.60],
      topFade: [5.5, 10.5],
      maxIrradiance: 9.0,
      softening: 1.65,
      includeAutoBounce: true,
      autoBounce: {
        floorAlbedo: 0.36,
        wallAlbedo: 0.30,
        bounceReach: 16.5,
      },
    },
  };
}

/**
 * Precomputes Booth 9's 2.5D paged irradiance + directional probe volume ONCE off the main thread
 * (Web Worker with transferable ArrayBuffers, sliced fallback if unavailable), installs it into
 * GPU memory once, and samples strictly from memory every frame with zero runtime rebakes.
 */
export function createBoothBounceLightSystem(
  manifest: BoothManifest,
  options?: Pick<BounceBakeAsyncOptions, 'useWorker' | 'createWorker'>,
): BoothBounceLightSystem {
  const uniforms = createBounceUniforms({
    diffuseGain: BOOTH_BOUNCE_CONFIG.diffuseGain,
    ambientFloor: BOOTH_BOUNCE_CONFIG.ambientFloor,
    specularGain: BOOTH_BOUNCE_CONFIG.specularGain,
    wetSpecularBoost: BOOTH_BOUNCE_CONFIG.wetSpecularBoost,
    wetRoadSheen: BOOTH_BOUNCE_CONFIG.wetRoadSheen,
    clearcoatGain: BOOTH_BOUNCE_CONFIG.clearcoatGain,
  });

  const scene = buildBoothBounceScene(manifest);
  const abort = new AbortController();
  const arrival = createBounceArrival({ seconds: BOOTH_BOUNCE_CONFIG.arrivalSeconds });
  const token = arrival.begin();

  let gpuVolume: BounceGpuVolume | null = null;
  let installedStats: BounceStats | null = null;
  let disposed = false;
  let elapsedSec = 0;

  const ready: Promise<BounceStats | null> = bakeBounceLightAsync(scene, {
    signal: abort.signal,
    ...(options?.useWorker === undefined ? {} : { useWorker: options.useWorker }),
    ...(options?.createWorker === undefined ? {} : { createWorker: options.createWorker }),
  })
    .then((volume): BounceStats | null => {
      if (disposed || volume === null) return null;
      gpuVolume = installBounceVolume(uniforms, volume, gpuVolume);
      setBounceWetness(uniforms, BOOTH_BOUNCE_CONFIG.wetness);
      arrival.markReady(token);
      installedStats = volume.stats;
      return volume.stats;
    })
    .catch((): null => null);

  return {
    uniforms,
    ready,
    stats() {
      return installedStats;
    },
    attach(root: THREE.Object3D) {
      applyBounceLight(root, uniforms);
    },
    withSuspended<T>(work: () => T): T {
      const saved = uniforms.uBounceStrength.value;
      uniforms.uBounceStrength.value = 0;
      try {
        return work();
      } finally {
        uniforms.uBounceStrength.value = saved;
      }
    },
    update({ dt, breakerTripped, fluorFlicker, floodlightOn, lightning }) {
      elapsedSec += dt;
      if (disposed || !arrival.isReady()) return;
      const powerMult = breakerTripped ? 0.36 : 0.78 + 0.16 * fluorFlicker;
      const boost = (floodlightOn && !breakerTripped ? 0.14 : 0) + lightning * 0.24;
      const targetLight = Math.min(1.0, powerMult + boost);
      setBounceStrength(uniforms, arrival.update(targetLight, elapsedSec));
      setBounceWetness(uniforms, BOOTH_BOUNCE_CONFIG.wetness);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      abort.abort();
      arrival.reset();
      clearBounceVolume(uniforms, gpuVolume);
      gpuVolume = null;
      installedStats = null;
    },
  };
}
