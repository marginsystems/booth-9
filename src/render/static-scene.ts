import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface SceneryPlacement {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  yaw: number;
  tiltX: number;
  tiltZ: number;
}

const _pos = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _placeMatrix = new THREE.Matrix4();
const _instMatrix = new THREE.Matrix4();

interface PrototypeMeshPart {
  mesh: THREE.Mesh;
  relMatrix: THREE.Matrix4;
}

function collectPrototypeMeshParts(proto: THREE.Object3D): PrototypeMeshPart[] {
  proto.updateMatrixWorld(true);
  const invProtoWorld = proto.matrixWorld.clone().invert();
  const parts: PrototypeMeshPart[] = [];
  proto.traverseVisible((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const relMatrix = new THREE.Matrix4().multiplyMatrices(invProtoWorld, obj.matrixWorld);
    parts.push({ mesh: obj, relMatrix });
  });
  return parts;
}

function buildInstancedBucket(
  protoName: string,
  bucketLabel: 'front' | 'rear',
  parts: readonly PrototypeMeshPart[],
  placements: readonly SceneryPlacement[],
): THREE.InstancedMesh[] {
  if (placements.length === 0 || parts.length === 0) return [];
  const out: THREE.InstancedMesh[] = [];
  for (const { mesh, relMatrix } of parts) {
    const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, placements.length);
    const partName = protoName || mesh.name || 'scenery';
    inst.name = `${partName}_${bucketLabel}`;
    inst.castShadow = mesh.castShadow;
    inst.receiveShadow = mesh.receiveShadow;
    inst.layers.mask = mesh.layers.mask;
    inst.frustumCulled = true;

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      _pos.set(p.x, p.y, p.z);
      _euler.set(p.tiltX, p.yaw, p.tiltZ, 'XYZ');
      _quat.setFromEuler(_euler);
      _scale.set(p.scaleX, p.scaleY, p.scaleZ);
      _placeMatrix.compose(_pos, _quat, _scale);
      _instMatrix.multiplyMatrices(_placeMatrix, relMatrix);
      inst.setMatrixAt(i, _instMatrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingBox();
    inst.computeBoundingSphere();
    out.push(inst);
  }
  return out;
}

/**
 * Replaces repeated static prototype clones with `THREE.InstancedMesh` batches per child mesh,
 * split cleanly into front (`z < 0`) and rear (`z >= 0`) groups with tight bounding spheres
 * so front/rear frustum culling stays exact and world-space bounce-light (`USE_INSTANCING`) matches.
 */
export function buildInstancedScenery(
  proto: THREE.Object3D,
  placements: readonly SceneryPlacement[],
): THREE.InstancedMesh[] {
  if (placements.length === 0) return [];
  const parts = collectPrototypeMeshParts(proto);
  if (parts.length === 0) return [];

  const front: SceneryPlacement[] = [];
  const rear: SceneryPlacement[] = [];
  for (const p of placements) {
    if (p.z < 0) front.push(p);
    else rear.push(p);
  }

  return [
    ...buildInstancedBucket(proto.name, 'front', parts, front),
    ...buildInstancedBucket(proto.name, 'rear', parts, rear),
  ];
}

/**
 * Merges static compatible geometries (e.g. catenary power-line tubes) into a single shared
 * `BufferGeometry` and disposes all source geometries on success.
 */
export function mergeStaticGeometries(geometries: readonly THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geometries.length === 0) return null;
  const merged = mergeGeometries([...geometries], false);
  if (!merged) return null;
  for (const geo of geometries) {
    geo.dispose();
  }
  return merged;
}

/**
 * Bakes final world matrices once and disables per-frame local/world matrix recomputation
 * across pure-static subtrees while keeping `dynamicRoots` (and their descendants) live.
 * Ancestors of `dynamicRoots` keep `matrixWorldAutoUpdate = true` (with `matrixAutoUpdate = false`)
 * so Three.js `scene.updateMatrixWorld()` still descends to reach animated children, while every
 * pure-static subtree sets `matrixWorldAutoUpdate = false` so Three.js skips it in O(1).
 */
export function freezeStaticSubtree(
  root: THREE.Object3D,
  dynamicRoots: ReadonlySet<THREE.Object3D> = new Set(),
): void {
  root.updateMatrixWorld(true);

  const dynamicAncestors = new Set<THREE.Object3D>();
  for (const dyn of dynamicRoots) {
    let parent = dyn.parent;
    while (parent) {
      dynamicAncestors.add(parent);
      if (parent === root) break;
      parent = parent.parent;
    }
  }

  const visit = (node: THREE.Object3D): void => {
    if (dynamicRoots.has(node)) return;
    node.matrixAutoUpdate = false;
    node.matrixWorldAutoUpdate = dynamicAncestors.has(node);
    for (const child of node.children) {
      visit(child);
    }
  };
  visit(root);
}
