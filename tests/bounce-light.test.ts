import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderChunk, ShaderLib } from 'three';
import { buildBoothBounceScene, createBoothBounceLightSystem } from '../src/render/booth-bounce-light.ts';
import { COLOR_GATED_DIRECT_CALL, DIRECT_LIGHT_CALL, skipDarkLights } from '../src/render/dark-light-skip.ts';
import { embankmentHeight } from '../src/render/wet-highway.ts';
import { VEHICLE_STOP_X } from '../src/sim/vehicle-layout.ts';
import type { BoothManifest } from '../src/sim/types.ts';
import { bakeBounceLight, sampleBounceVolume } from '../src/three-kit/bounce-light/index.ts';
import {
  BOUNCE_THREE,
  createBounceUniforms,
  patchBounceShader,
  patchStandardMaterial,
  type BounceShaderTarget,
} from '../src/three-kit/bounce-light/three-adapter.ts';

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

test('Three.js standard shader exposes every anchor bounce-light splices into', () => {
  const vertex = ShaderLib.standard.vertexShader;
  const fragment = ShaderLib.standard.fragmentShader;
  assert.ok(vertex.includes(BOUNCE_THREE.vertexCommon));
  assert.ok(vertex.includes(BOUNCE_THREE.vertexProject));
  assert.ok(fragment.includes(BOUNCE_THREE.fragmentCommon));
  assert.ok(fragment.includes(BOUNCE_THREE.fragmentTotalDiffuse));

  const uniforms = createBounceUniforms();
  const shader: BounceShaderTarget = { vertexShader: vertex, fragmentShader: fragment, uniforms: {} };
  patchBounceShader(shader, uniforms);
  assert.ok(shader.vertexShader.includes('vBounceWorld'));
  assert.ok(shader.fragmentShader.includes('sampleBounceVolumeGpu('));
  assert.equal(shader.uniforms['uBounceStrength'], uniforms.uBounceStrength);
});

test('Booth 9 precomputed bounce-light bakes once off-thread/sliced, samples warm toll-lane light, and suspends cleanly', async () => {
  const scene = buildBoothBounceScene(TEST_MANIFEST);
  const volume = bakeBounceLight(scene);
  assert.ok(volume.stats.pageCount > 0, 'expected active probe pages');
  assert.ok(volume.stats.patchCount > 0, 'expected auto-bounce patches');

  // Verify warm sodium bounce irradiance right at the stopped car cabin position
  const sample = sampleBounceVolume(volume, 0.35, 1.15, TEST_MANIFEST.anchors.laneZ);
  assert.ok(sample.irradiance[0] > 0.1, 'expected warm red sodium irradiance in toll lane');
  assert.ok(sample.irradiance[0] > sample.irradiance[2], 'expected warm sodium tint over blue in toll lane');

  // Verify async precompute system installs once, eases smoothly, and suspends/restores cleanly
  const sys = createBoothBounceLightSystem(TEST_MANIFEST, { useWorker: false });
  const stats = await sys.ready;
  assert.ok(stats !== null);
  assert.equal(sys.stats()?.pageCount, volume.stats.pageCount);

  // Idempotent material patching keeps one stable |bounce-light cache key
  const mat = new MeshStandardMaterial();
  const baseKey = mat.customProgramCacheKey();
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), mat);
  const grp = new Group();
  grp.add(mesh);
  sys.attach(grp);
  patchStandardMaterial(mat, sys.uniforms);
  assert.equal(mat.customProgramCacheKey(), `${baseKey}|bounce-light`);

  // Arrival eases from 0 up to active strength across frames without rebaking
  sys.update({ dt: 0.016, breakerTripped: false, fluorFlicker: 1, floodlightOn: false, lightning: 0 });
  sys.update({ dt: 0.75, breakerTripped: false, fluorFlicker: 1, floodlightOn: false, lightning: 0 });
  const activeStrength = sys.uniforms.uBounceStrength.value;
  assert.ok(activeStrength > 0.5, `expected positive bounce strength after arrival, got ${activeStrength}`);

  // Suspension zeroes strength for FLIR render then restores verbatim
  const inside = sys.withSuspended(() => sys.uniforms.uBounceStrength.value);
  assert.equal(inside, 0);
  assert.equal(sys.uniforms.uBounceStrength.value, activeStrength);

  mesh.geometry.dispose();
  mat.dispose();
  sys.dispose();
  assert.equal(sys.stats(), null);
});

test('Color-gated dark-light skip guards every RE_Direct site idempotently for intensity-0 lights', () => {
  const original = ShaderChunk.lights_fragment_begin;
  assert.ok(original.includes(DIRECT_LIGHT_CALL), 'Three.js lights_fragment_begin must expose RE_Direct');
  const patched = skipDarkLights(original);
  assert.ok(patched.includes(COLOR_GATED_DIRECT_CALL), 'patched chunk must gate RE_Direct on light color radiance');
  assert.equal(skipDarkLights(patched), patched, 'skipDarkLights must be idempotent');
  assert.throws(() => skipDarkLights('void main() {}'), /no RE_Direct call/);
});

test('embankmentHeight grounds highway flat corridor and raises front/rear coastal hillsides for trees', () => {
  assert.equal(embankmentHeight(0, -2.55), -0.04);
  assert.equal(embankmentHeight(8, 1.5), -0.04);
  assert.ok(embankmentHeight(0, -10) > 0.6, 'front coastal hillside must rise behind highway guardrail');
  assert.ok(embankmentHeight(0, -18) > embankmentHeight(0, -10), 'hillside must continue rising into forest ridge');
  assert.ok(embankmentHeight(0, 10) > 0.4, 'rear alley wooded berm must rise behind booth apron');
  assert.ok(Number.isFinite(VEHICLE_STOP_X.coupe) && Number.isFinite(VEHICLE_STOP_X.suv));
});
