import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { LAYER_THERMAL } from '../src/render/vehicle-specs.ts';
import {
  encounterShaderFeatures,
  selectWarmupEncounters,
  warmUpInParts,
} from '../src/render/warm-up.ts';
import {
  EXTRA_ANOMALY_ENCOUNTERS,
  EXTRA_SAFE_ENCOUNTERS,
  SHIFT_ENCOUNTERS,
} from '../src/sim/encounters.ts';

function setup(fail?: 'compile' | 'draw') {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(810, 1440);
  target.viewport.set(1, 2, 800, 1400);
  target.scissor.set(3, 4, 700, 1300);
  const previous = new THREE.WebGLRenderTarget();
  const root = new THREE.Group();
  const light = new THREE.PointLight();
  const outside = new THREE.Mesh();
  const thermal = new THREE.Mesh();
  thermal.layers.set(LAYER_THERMAL);
  const meshes = Array.from({ length: 43 }, () => new THREE.Mesh());
  meshes[0].layers.set(2);
  meshes[0].frustumCulled = false;
  root.add(...meshes, light, thermal);
  scene.add(root, outside);

  const programs: object[] = [];
  const compiled: THREE.Object3D[] = [];
  const drawn: THREE.Mesh[][] = [];
  let current = previous;
  let bindings = 0;
  const renderer = {
    info: { programs },
    getRenderTarget: () => current,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget(next: THREE.WebGLRenderTarget) {
      current = next;
      if (next === target) bindings++;
    },
    compileAsync(object: THREE.Object3D, view: THREE.Camera, world: THREE.Scene) {
      assert.equal(current, target);
      assert.equal(view, camera);
      assert.equal(world, scene);
      if (fail === 'compile') throw new Error('compile');
      compiled.push(object);
      if (compiled.length <= 2) programs.push({});
      return Promise.resolve(object);
    },
    render(world: THREE.Scene, view: THREE.Camera) {
      assert.equal(world, scene);
      assert.equal(view, camera);
      assert.equal(current, target);
      assert.deepEqual(target.viewport.toArray(), [0, 0, 16, 16]);
      assert.equal(target.scissorTest, true);
      assert.ok(target.scissor.equals(target.viewport));
      assert.equal(light.layers.mask, 1);
      assert.equal(outside.layers.mask, 0);
      assert.equal(thermal.layers.mask, 0);
      const visible = meshes.filter((mesh) => mesh.layers.test(camera.layers));
      assert.ok(visible.every((mesh) => !mesh.frustumCulled));
      drawn.push(visible);
      if (fail === 'draw') throw new Error('draw');
    },
  } as unknown as THREE.WebGLRenderer;
  function checkTarget() {
    assert.equal(current, previous);
    assert.equal(target.width, 810);
    assert.equal(target.height, 1440);
    assert.deepEqual(target.viewport.toArray(), [1, 2, 800, 1400]);
    assert.deepEqual(target.scissor.toArray(), [3, 4, 700, 1300]);
    assert.equal(target.scissorTest, false);
  }
  function checkRestored() {
    checkTarget();
    assert.equal(outside.layers.mask, 1);
    assert.equal(thermal.layers.mask, 1 << LAYER_THERMAL);
    for (const [i, mesh] of meshes.entries()) {
      assert.equal(mesh.layers.mask, i === 0 ? 4 : 1);
      assert.equal(mesh.frustumCulled, i !== 0);
    }
  }
  const run = () => warmUpInParts({ renderer, scene, camera, target, root, onPart: checkTarget });
  return { run, checkRestored, meshes, compiled, drawn, bindings: () => bindings };
}

test('phone warm-up draws every object in the original shader batches and restores the full view between them', async () => {
  const boot = setup();
  await boot.run();
  assert.deepEqual(boot.compiled, boot.meshes);
  assert.deepEqual(boot.drawn.map((batch) => batch.length), [2, 40, 1]);
  assert.deepEqual(boot.drawn.flat(), boot.meshes);
  assert.equal(boot.bindings(), 2 * boot.drawn.length);
  boot.checkRestored();
});

for (const failure of ['compile', 'draw'] as const) {
  test(`phone warm-up restores the target and scene after a ${failure} failure`, async () => {
    const boot = setup(failure);
    await assert.rejects(boot.run, { message: failure });
    boot.checkRestored();
  });
}

test('selectWarmupEncounters covers every runtime shader-affecting feature while skipping redundant encounters', () => {
  const initial = SHIFT_ENCOUNTERS[0];
  const candidates = [
    ...SHIFT_ENCOUNTERS.slice(1),
    ...EXTRA_SAFE_ENCOUNTERS,
    ...EXTRA_ANOMALY_ENCOUNTERS,
  ];
  const selected = selectWarmupEncounters(initial, candidates);

  assert.ok(
    selected.length < candidates.length,
    `expected deduplicated subset (${selected.length}) < full candidates (${candidates.length})`,
  );

  // Every shader-affecting feature present in ANY catalog encounter must be covered by [initial, ...selected]
  const allFeatures = new Set<string>();
  for (const enc of [initial, ...candidates]) {
    for (const f of encounterShaderFeatures(enc)) allFeatures.add(f);
  }
  const coveredFeatures = new Set<string>();
  for (const enc of [initial, ...selected]) {
    for (const f of encounterShaderFeatures(enc)) coveredFeatures.add(f);
  }
  assert.deepEqual([...coveredFeatures].toSorted(), [...allFeatures].toSorted());

  // Dynamically picks up a synthetic encounter with a novel feature combination
  const novel = {
    ...SHIFT_ENCOUNTERS[0],
    id: 'synthetic_novel_hair',
    driverCast: { ...SHIFT_ENCOUNTERS[0].driverCast, hair: 'short03' as const },
  };
  const withNovel = selectWarmupEncounters(initial, [...candidates, novel]);
  assert.ok(withNovel.some((e) => e.id === 'synthetic_novel_hair'));
});
