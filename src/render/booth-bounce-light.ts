import * as THREE from 'three';
import {
  bakeBounceLight,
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
import type { BoothManifest } from '../sim/types.ts';

export interface BoothBounceLightSystem {
  readonly uniforms: BounceUniforms;
  readonly stats: BounceStats;
  attach: (root: THREE.Object3D) => void;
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
 * for @marginsystems/bounce-light (2.5D paged irradiance + directional probe volume).
 *
 * Lights both the static wet coastal highway/booth surfaces AND every moving vehicle,
 * clearcoated car chassis, realistic driver, and prowling horror entity with real
 * occluded sodium-vapor canopy bounce, fluorescent window spill, and wet road sheen.
 */
export function createBoothBounceLightSystem(manifest: BoothManifest): BoothBounceLightSystem {
  const laneZ = manifest.anchors.laneZ;
  const [fx, fy, fz] = manifest.anchors.fluorPos;
  const [dx, dy, dz] = manifest.anchors.deskLampPos;

  // 3D AABB occluders representing Booth 9 walls (with window cutouts), roof, canopy, and barriers
  const blockers: BounceBox[] = [
    // Booth front knee wall (below service glass) & header (above service glass)
    { minX: -1.12, maxX: 1.12, minY: 0.0, maxY: 0.94, minZ: -1.04, maxZ: -0.86 },
    { minX: -1.12, maxX: 1.12, minY: 2.18, maxY: 2.66, minZ: -1.04, maxZ: -0.86 },
    // Booth rear solid steel wall
    { minX: -1.12, maxX: 1.12, minY: 0.0, maxY: 2.66, minZ: 0.96, maxZ: 1.14 },
    // Booth left & right knee walls + rear side pillars
    { minX: -1.18, maxX: -0.96, minY: 0.0, maxY: 0.96, minZ: -0.95, maxZ: 1.05 },
    { minX: -1.18, maxX: -0.96, minY: 0.96, maxY: 2.66, minZ: 0.28, maxZ: 1.05 },
    { minX: 0.96, maxX: 1.18, minY: 0.0, maxY: 0.96, minZ: -0.95, maxZ: 1.05 },
    { minX: 0.96, maxX: 1.18, minY: 0.96, maxY: 2.66, minZ: 0.28, maxZ: 1.05 },
    // Booth roof cap
    { minX: -1.28, maxX: 1.28, minY: 2.52, maxY: 2.78, minZ: -1.18, maxZ: 1.18 },
    // Overhead highway toll canopy roof slab
    { minX: -4.8, maxX: 4.8, minY: 3.72, maxY: 4.22, minZ: -5.4, maxZ: 1.9 },
    // Canopy structural columns
    { minX: -4.2, maxX: -3.75, minY: 0.0, maxY: 3.75, minZ: -4.9, maxZ: -4.45 },
    { minX: 3.75, maxX: 4.2, minY: 0.0, maxY: 3.75, minZ: -4.9, maxZ: -4.45 },
    { minX: -4.2, maxX: -3.75, minY: 0.0, maxY: 3.75, minZ: 1.15, maxZ: 1.6 },
    { minX: 3.75, maxX: 4.2, minY: 0.0, maxY: 3.75, minZ: 1.15, maxZ: 1.6 },
    // Far highway concrete jersey barrier
    { minX: -18.0, maxX: 18.0, minY: 0.0, maxY: 0.92, minZ: -5.3, maxZ: -4.7 },
  ];

  // Physical emitters + auto floor/wall bounce patches
  const lights: BounceLightSource[] = [
    // 1. Overhead canopy sodium-vapor soffit area light directly above toll lane (bounces golden light off wet road!)
    {
      kind: 'rect',
      center: [0.0, 3.55, laneZ],
      axisU: [3.2, 0, 0],
      axisV: [0, 0, 1.3],
      color: [1.0, 0.56, 0.18],
      power: 16.0,
      reach: 18.0,
      samplesU: 3,
      samplesV: 2,
      facing: { normal: [0, -1, 0], frontBias: 0.42, backCutoff: -0.2 },
    },
    // 2. Approach & exit coastal highway sodium streetlamps
    {
      kind: 'point',
      position: [12.0, 4.9, laneZ - 2.3],
      color: [1.0, 0.50, 0.14],
      power: 22.0,
      reach: 26.0,
    },
    {
      kind: 'point',
      position: [-12.0, 4.9, laneZ - 2.3],
      color: [1.0, 0.50, 0.14],
      power: 22.0,
      reach: 26.0,
    },
    // 3. Booth 9 interior overhead fluorescent tube (casts cool green-white bounce inside AND spills out window onto driver!)
    {
      kind: 'line',
      start: [fx - 0.52, fy - 0.06, fz],
      end: [fx + 0.52, fy - 0.06, fz],
      color: [0.76, 1.0, 0.88],
      power: 5.2,
      reach: 8.5,
      samples: 3,
    },
    // 4. Booth 9 front service window spill rect (carries warm-cool booth interior glow onto approaching driver faces!)
    {
      kind: 'rect',
      center: [0.0, 1.48, -1.16],
      axisU: [0.75, 0, 0],
      axisV: [0, 0.48, 0],
      color: [0.96, 0.84, 0.64],
      power: 4.4,
      reach: 7.2,
      samplesU: 2,
      samplesV: 2,
      facing: { normal: [0, 0, -1], frontBias: 0.55, backCutoff: -0.1 },
    },
    // 5. Warm tungsten gooseneck desk lamp inside booth
    {
      kind: 'point',
      position: [dx + 0.06, dy - 0.12, dz + 0.06],
      color: [1.0, 0.68, 0.28],
      power: 3.6,
      reach: 4.8,
    },
    // 6. Rear alley sodium sconce & rear lot streetlamp (gives real bounced rim lighting to rear CCTV & prowler!)
    {
      kind: 'point',
      position: [0.0, 2.48, 1.42],
      color: [1.0, 0.52, 0.18],
      power: 9.5,
      reach: 14.0,
    },
    {
      kind: 'point',
      position: [3.2, 4.6, 5.8],
      color: [0.92, 0.48, 0.16],
      power: 14.0,
      reach: 20.0,
    },
    // 7. Cool overcast coastal storm night sky fill (gives crisp cold-blue wet clearcoat & puddle contrast!)
    {
      kind: 'rect',
      center: [0.0, 6.8, laneZ - 3.5],
      axisU: [14.0, 0, 0],
      axisV: [0, 0, 6.0],
      color: [0.22, 0.36, 0.62],
      power: 11.5,
      reach: 26.0,
      samplesU: 3,
      samplesV: 2,
      facing: { normal: [0, -1, 0], frontBias: 0.35, backCutoff: 0.0 },
    },
  ];

  const bounceScene: BounceScene = {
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
        floorAlbedo: 0.34,
        wallAlbedo: 0.28,
        bounceReach: 16.0,
      },
    },
  };

  // Calibrated tuning for moody A24 coastal rainstorm (rich directional specular & wet road sheen without washing shadows!)
  const uniforms = createBounceUniforms({
    diffuseGain: 1.45,
    ambientFloor: 0.08,
    specularGain: 0.86,
    wetSpecularBoost: 1.55,
    wetRoadSheen: 0.78,
    clearcoatGain: 1.05,
  });

  const volume = bakeBounceLight(bounceScene);
  const gpuVolume: BounceGpuVolume = installBounceVolume(uniforms, volume);
  setBounceWetness(uniforms, 0.94);

  const arrival = createBounceArrival({ seconds: 0.45 });
  const token = arrival.begin();
  arrival.markReady(token);
  let elapsedSec = 0;

  return {
    uniforms,
    stats: volume.stats,
    attach(root: THREE.Object3D) {
      applyBounceLight(root, uniforms);
    },
    update({ dt, breakerTripped, fluorFlicker, floodlightOn, lightning }) {
      elapsedSec += dt;
      const powerMult = breakerTripped ? 0.38 : 0.78 + 0.16 * fluorFlicker;
      const boost = (floodlightOn && !breakerTripped ? 0.12 : 0) + lightning * 0.22;
      const targetLight = Math.min(1.0, powerMult + boost);
      setBounceStrength(uniforms, arrival.update(targetLight, elapsedSec));
      setBounceWetness(uniforms, 0.94);
    },
    dispose() {
      clearBounceVolume(uniforms, gpuVolume);
    },
  };
}
