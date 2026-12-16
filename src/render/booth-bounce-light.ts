import type * as THREE from 'three';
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

const EXTERIOR_BOUNCE_CONFIG = {
  arrivalSeconds: 0.65,
  diffuseGain: 1.48,
  ambientFloor: 0.02,
  specularGain: 1.05,
  wetSpecularBoost: 1.85,
  wetRoadSheen: 0.92,
  clearcoatGain: 1.18,
  wetness: 0.96,
} as const;

const INTERIOR_BOUNCE_CONFIG = {
  arrivalSeconds: 0.55,
  // Balanced with the 2048px Cycles lightmap: crisp directional specular & colored bounce vectors without washing out AO!
  diffuseGain: 0.56,
  ambientFloor: 0.01,
  specularGain: 1.62,
  wetSpecularBoost: 1.15,
  wetRoadSheen: 0.14,
  clearcoatGain: 1.28,
  wetness: 0.22,
} as const;

export interface BoothBounceLightSystem {
  readonly uniforms: BounceUniforms;
  readonly interiorUniforms: BounceUniforms;
  readonly ready: Promise<BounceStats | null>;
  stats: () => BounceStats | null;
  interiorStats: () => BounceStats | null;
  attach: (root: THREE.Object3D) => void;
  attachInterior: (root: THREE.Object3D) => void;
  withSuspended: <T>(work: () => T) => T;
  update: (params: {
    dt: number;
    breakerTripped: boolean;
    fluorFlicker: number;
    floodlightOn: boolean;
    lightning: number;
    breachActive?: boolean;
  }) => void;
  dispose: () => void;
}

/**
 * Builds Booth 9's exterior highway 3D AABB occlusion geometry and multi-bounce emitters
 * for @marginsystems/bounce-light (0.1.0@cdb8c2f), matching the precompute-once,
 * GPU-sampled light-field architecture used in Coastline and The Lost Storm.
 */
export function buildBoothBounceScene(manifest: BoothManifest): BounceScene {
  const laneZ = manifest.anchors.laneZ;
  const [fx, fy, fz] = manifest.anchors.fluorPos;
  const [dx, dy, dz] = manifest.anchors.deskLampPos;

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
    // Sculpted coastal hillside & cliff embankment behind Route 1
    { minX: -24.0, maxX: 24.0, minY: 0.0, maxY: 3.85, minZ: -14.0, maxZ: -6.8 },
    // Rear alley road barriers & wooded rear embankment
    { minX: -5.0, maxX: -2.6, minY: 0.0, maxY: 0.85, minZ: 3.35, maxZ: 3.95 },
    { minX: 2.6, maxX: 5.0, minY: 0.0, maxY: 0.85, minZ: 3.35, maxZ: 3.95 },
    { minX: -18.0, maxX: 18.0, minY: 0.0, maxY: 3.20, minZ: 6.8, maxZ: 12.0 },
  ];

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
    // 3. Booth 9 interior overhead fluorescent tube spill
    {
      kind: 'line',
      start: [fx - 0.52, fy - 0.06, fz],
      end: [fx + 0.52, fy - 0.06, fz],
      color: [0.76, 1.0, 0.88],
      power: 5.2,
      reach: 8.2,
      samples: 3,
    },
    // 4. Booth 9 front service window spill rect onto driver faces & wet paint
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
    // 5. Warm tungsten gooseneck desk lamp spill
    {
      kind: 'point',
      position: [dx + 0.06, dy - 0.12, dz + 0.06],
      color: [1.0, 0.66, 0.26],
      power: 3.6,
      reach: 4.6,
    },
    // 6. Rear alley sodium sconce & rear lot streetlamp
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
    // 7. Deep midnight-indigo overcast coastal storm sky fill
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
 * Builds Booth 9's dedicated HIGH-RESOLUTION interior precomputed irradiance + directional
 * light-vector volume (`12.5 cm` irradiance cells, `20 cm` vector probes) matching the
 * multi-zone Cycles interior rig: warm tungsten desk lamp, cool-mint overhead fluorescent,
 * emerald-cyan CRT screen, amber-crimson rear bulkhead sconce, console dial glow, and storm spill.
 */
export function buildBoothInteriorBounceScene(manifest: BoothManifest): BounceScene {
  const [fx, fy, fz] = manifest.anchors.fluorPos;
  const [dx, dy, dz] = manifest.anchors.deskLampPos;
  const [cx, cy, cz] = manifest.anchors.crtCenter;

  // Perimeter structural walls & under-counter apron generate real interior multi-bounce wall/floor patches
  const blockers: BounceBox[] = [
    // Exterior wall shells framing the 2.4m x 2.0m booth cavity
    { minX: -1.42, maxX: -1.24, minY: 0.0, maxY: 2.60, minZ: -1.16, maxZ: 1.24 },
    { minX: 1.24, maxX: 1.42, minY: 0.0, maxY: 2.60, minZ: -1.16, maxZ: 1.24 },
    { minX: -1.42, maxX: 1.42, minY: 0.0, maxY: 2.60, minZ: 1.10, maxZ: 1.28 },
    { minX: -1.42, maxX: 1.42, minY: 0.0, maxY: 0.90, minZ: -1.18, maxZ: -1.00 },
    { minX: -1.42, maxX: 1.42, minY: 2.54, maxY: 2.74, minZ: -1.18, maxZ: 1.26 },
    // Solid steel counter base apron beneath the wrap-around desk
    { minX: -1.12, maxX: 1.12, minY: 0.0, maxY: 0.86, minZ: -0.92, maxZ: -0.66 },
  ];

  const lights: BounceLightSource[] = [
    // 1. Warm 2350K tungsten gooseneck desk lamp (left desk hero pool -> directional amber vector!)
    {
      kind: 'point',
      position: [dx + 0.10, dy - 0.18, dz + 0.06],
      color: [1.0, 0.48, 0.10],
      power: 1.85,
      reach: 2.2,
    },
    // 2. Sickly cool-mint louvered overhead fluorescent tube (top-down directional vector!)
    {
      kind: 'line',
      start: [fx - 0.50, fy - 0.06, fz],
      end: [fx + 0.50, fy - 0.06, fz],
      color: [0.48, 0.96, 0.78],
      power: 1.10,
      reach: 3.0,
      samples: 4,
    },
    // 3. Saturated emerald-cyan CRT screen glow directed toward the right desk & console!
    {
      kind: 'rect',
      center: [cx - 0.11, cy + 0.04, cz + 0.10],
      axisU: [0.26, 0, 0.15],
      axisV: [0, 0.22, 0],
      color: [0.10, 0.98, 0.68],
      power: 1.65,
      reach: 2.2,
      samplesU: 2,
      samplesV: 2,
      facing: { normal: [-0.52, 0.0, 0.85], frontBias: 0.62, backCutoff: -0.10 },
    },
    // 4. Rear industrial caged bulkhead sconce (warm sodium-amber grazing light down rear steel door, clock, shelf & fire gear!)
    {
      kind: 'point',
      position: [0.0, 2.04, 0.82],
      color: [1.0, 0.44, 0.14],
      power: 2.05,
      reach: 2.8,
    },
    // 5. Subtle warm backlit console switch & analog dial glow
    {
      kind: 'line',
      start: [-0.28, 1.06, -0.45],
      end: [0.28, 1.06, -0.45],
      color: [1.0, 0.62, 0.20],
      power: 0.42,
      reach: 1.2,
      samples: 3,
    },
    // 6. Midnight storm-blue moonlight grazing inward through front service glass
    {
      kind: 'rect',
      center: [0.0, 1.56, -0.94],
      axisU: [1.35, 0, 0],
      axisV: [0, 0.68, 0],
      color: [0.32, 0.54, 1.0],
      power: 0.62,
      reach: 2.4,
      samplesU: 2,
      samplesV: 2,
      facing: { normal: [0, 0, 1], frontBias: 0.56, backCutoff: -0.05 },
    },
    // 7. Cold coastal midnight storm-blue spill inward through the barred rear peephole window!
    {
      kind: 'rect',
      center: [0.0, 1.61, 0.96],
      axisU: [0.42, 0, 0],
      axisV: [0, 0.42, 0],
      color: [0.26, 0.52, 1.0],
      power: 0.68,
      reach: 2.2,
      samplesU: 2,
      samplesV: 2,
      facing: { normal: [0, 0, -1], frontBias: 0.62, backCutoff: -0.08 },
    },
  ];

  return {
    blockers,
    lights,
    settings: {
      bounds: { minX: -2.0, maxX: 2.0, minZ: -2.0, maxZ: 2.0 },
      pageMetres: 2.0,
      innerCells: 16,
      dirInnerCells: 10,
      heights: [0.30, 0.96, 1.54, 2.32],
      topFade: [3.2, 4.8],
      maxIrradiance: 8.0,
      softening: 0.55,
      includeAutoBounce: true,
      autoBounce: {
        floorAlbedo: 0.22,
        wallAlbedo: 0.22,
        bounceReach: 3.2,
      },
    },
  };
}

/**
 * Precomputes Booth 9's dual 2.5D paged irradiance + directional light-vector volumes ONCE
 * off the main thread (exterior highway field + high-resolution 12.5 cm / 20 cm booth interior
 * vector field), installs both into GPU memory once, and samples strictly from memory every frame.
 */
export function createBoothBounceLightSystem(
  manifest: BoothManifest,
  options?: Pick<BounceBakeAsyncOptions, 'useWorker' | 'createWorker'>,
): BoothBounceLightSystem {
  const uniforms = createBounceUniforms({
    diffuseGain: EXTERIOR_BOUNCE_CONFIG.diffuseGain,
    ambientFloor: EXTERIOR_BOUNCE_CONFIG.ambientFloor,
    specularGain: EXTERIOR_BOUNCE_CONFIG.specularGain,
    wetSpecularBoost: EXTERIOR_BOUNCE_CONFIG.wetSpecularBoost,
    wetRoadSheen: EXTERIOR_BOUNCE_CONFIG.wetRoadSheen,
    clearcoatGain: EXTERIOR_BOUNCE_CONFIG.clearcoatGain,
  });

  const interiorUniforms = createBounceUniforms({
    diffuseGain: INTERIOR_BOUNCE_CONFIG.diffuseGain,
    ambientFloor: INTERIOR_BOUNCE_CONFIG.ambientFloor,
    specularGain: INTERIOR_BOUNCE_CONFIG.specularGain,
    wetSpecularBoost: INTERIOR_BOUNCE_CONFIG.wetSpecularBoost,
    wetRoadSheen: INTERIOR_BOUNCE_CONFIG.wetRoadSheen,
    clearcoatGain: INTERIOR_BOUNCE_CONFIG.clearcoatGain,
  });

  const extScene = buildBoothBounceScene(manifest);
  const intScene = buildBoothInteriorBounceScene(manifest);
  const abort = new AbortController();
  const extArrival = createBounceArrival({ seconds: EXTERIOR_BOUNCE_CONFIG.arrivalSeconds });
  const intArrival = createBounceArrival({ seconds: INTERIOR_BOUNCE_CONFIG.arrivalSeconds });
  const extToken = extArrival.begin();
  const intToken = intArrival.begin();

  let extGpuVolume: BounceGpuVolume | null = null;
  let intGpuVolume: BounceGpuVolume | null = null;
  let extStats: BounceStats | null = null;
  let intStats: BounceStats | null = null;
  let disposed = false;
  let elapsedSec = 0;

  const bakeOpts: BounceBakeAsyncOptions = {
    signal: abort.signal,
    ...(options?.useWorker === undefined ? {} : { useWorker: options.useWorker }),
    ...(options?.createWorker === undefined ? {} : { createWorker: options.createWorker }),
  };

  const extReady = bakeBounceLightAsync(extScene, bakeOpts)
    .then((volume): BounceStats | null => {
      if (disposed || volume === null) return null;
      extGpuVolume = installBounceVolume(uniforms, volume, extGpuVolume);
      setBounceWetness(uniforms, EXTERIOR_BOUNCE_CONFIG.wetness);
      extArrival.markReady(extToken);
      extStats = volume.stats;
      return volume.stats;
    })
    .catch((): null => null);

  const intReady = bakeBounceLightAsync(intScene, bakeOpts)
    .then((volume): BounceStats | null => {
      if (disposed || volume === null) return null;
      intGpuVolume = installBounceVolume(interiorUniforms, volume, intGpuVolume);
      setBounceWetness(interiorUniforms, INTERIOR_BOUNCE_CONFIG.wetness);
      intArrival.markReady(intToken);
      intStats = volume.stats;
      return volume.stats;
    })
    .catch((): null => null);

  const ready: Promise<BounceStats | null> = Promise.all([extReady, intReady]).then(([e]) => e);

  return {
    uniforms,
    interiorUniforms,
    ready,
    stats() {
      return extStats;
    },
    interiorStats() {
      return intStats;
    },
    attach(root: THREE.Object3D) {
      applyBounceLight(root, uniforms);
    },
    attachInterior(root: THREE.Object3D) {
      applyBounceLight(root, interiorUniforms);
    },
    withSuspended<T>(work: () => T): T {
      const savedExt = uniforms.uBounceStrength.value;
      const savedInt = interiorUniforms.uBounceStrength.value;
      uniforms.uBounceStrength.value = 0;
      interiorUniforms.uBounceStrength.value = 0;
      try {
        return work();
      } finally {
        uniforms.uBounceStrength.value = savedExt;
        interiorUniforms.uBounceStrength.value = savedInt;
      }
    },
    update({ dt, breakerTripped, fluorFlicker, floodlightOn, lightning, breachActive = false }) {
      elapsedSec += dt;
      if (disposed) return;

      if (extArrival.isReady()) {
        const powerMult = breakerTripped ? 0.36 : 0.78 + 0.16 * fluorFlicker;
        const boost = (floodlightOn && !breakerTripped ? 0.14 : 0) + lightning * 0.24;
        const targetExt = Math.min(1.0, powerMult + boost);
        setBounceStrength(uniforms, extArrival.update(targetExt, elapsedSec));
        setBounceWetness(uniforms, EXTERIOR_BOUNCE_CONFIG.wetness);
      }

      if (intArrival.isReady()) {
        const intBase = breakerTripped
          ? 0.16 + lightning * 0.34
          : 0.76 + 0.18 * fluorFlicker + lightning * 0.18 + (breachActive ? 0.08 : 0);
        const targetInt = Math.min(1.0, intBase);
        setBounceStrength(interiorUniforms, intArrival.update(targetInt, elapsedSec));
        setBounceWetness(interiorUniforms, INTERIOR_BOUNCE_CONFIG.wetness);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      abort.abort();
      extArrival.reset();
      intArrival.reset();
      clearBounceVolume(uniforms, extGpuVolume);
      clearBounceVolume(interiorUniforms, intGpuVolume);
      extGpuVolume = null;
      intGpuVolume = null;
      extStats = null;
      intStats = null;
    },
  };
}
