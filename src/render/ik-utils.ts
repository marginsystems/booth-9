import * as THREE from 'three';

export const AXIS_X = new THREE.Vector3(1, 0, 0);
export const AXIS_Y = new THREE.Vector3(0, 1, 0);
export const AXIS_Z = new THREE.Vector3(0, 0, 1);

const FALLBACK_DOWN = new THREE.Vector3(0, -1, 0);
const FALLBACK_SIDE = new THREE.Vector3(1, 0, 0);

// Internal scratch vectors for aimBoneToWorldTarget & solveTwoBoneArmIK (strictly zero per-frame allocations)
const _aimPA = new THREE.Vector3();
const _aimPB = new THREE.Vector3();
const _aimCurDir = new THREE.Vector3();
const _aimDesDir = new THREE.Vector3();

const _ikPA = new THREE.Vector3();
const _ikPB = new THREE.Vector3();
const _ikPC = new THREE.Vector3();
const _ikToTarget = new THREE.Vector3();
const _ikDesDir = new THREE.Vector3();
const _ikToPole = new THREE.Vector3();
const _ikBendDir = new THREE.Vector3();
const _ikElbowPos = new THREE.Vector3();

const _worldAxis = new THREE.Vector3();
const _qRig = new THREE.Quaternion();
const _qBoneWorld = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qTargetWorld = new THREE.Quaternion();

export function findBone(root: THREE.Object3D, re: RegExp): THREE.Bone | null {
  let found: THREE.Bone | null = null;
  root.traverse((o) => {
    if (!found && o instanceof THREE.Bone && re.test(o.name)) {
      found = o;
    }
  });
  return found;
}

export function findObj(root: THREE.Object3D, re: RegExp): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!found && re.test(o.name)) {
      found = o;
    }
  });
  return found;
}

/**
 * Rotate a bone in world space via minimal-angle swing so the ray from `bone` to
 * `childPointObj` points cleanly toward `targetWorldPos`. Works identically on
 * Rigify DEF-* and Mixamo skeletons regardless of local bone roll conventions.
 */
export function aimBoneToWorldTarget(
  bone: THREE.Bone,
  childPointObj: THREE.Object3D,
  targetWorldPos: THREE.Vector3,
  weight = 1.0,
): void {
  if (!bone.parent) return;
  bone.parent.updateMatrixWorld(true);
  bone.getWorldPosition(_aimPA);
  childPointObj.getWorldPosition(_aimPB);

  _aimCurDir.subVectors(_aimPB, _aimPA);
  _aimDesDir.subVectors(targetWorldPos, _aimPA);
  if (_aimCurDir.lengthSq() < 1e-8 || _aimDesDir.lengthSq() < 1e-8) return;
  _aimCurDir.normalize();
  _aimDesDir.normalize();

  _qDelta.setFromUnitVectors(_aimCurDir, _aimDesDir);
  if (weight < 0.999) {
    _qTargetWorld.identity().slerp(_qDelta, THREE.MathUtils.clamp(weight, 0, 1));
    _qDelta.copy(_qTargetWorld);
  }

  bone.getWorldQuaternion(_qBoneWorld);
  bone.parent.getWorldQuaternion(_qParentWorld);
  _qParentInv.copy(_qParentWorld).invert();
  _qTargetWorld.multiplyQuaternions(_qDelta, _qBoneWorld);
  bone.quaternion.multiplyQuaternions(_qParentInv, _qTargetWorld).normalize();
  bone.updateMatrixWorld(true);
}

/**
 * Apply an anatomical rotation around an axis defined in `rigRoot` local coordinates.
 */
export function applyRigSpaceRotation(
  bone: THREE.Bone,
  rigRoot: THREE.Object3D,
  axisInRig: THREE.Vector3,
  angleRad: number,
): void {
  if (!bone.parent || Math.abs(angleRad) < 1e-6) return;
  rigRoot.getWorldQuaternion(_qRig);
  _worldAxis.copy(axisInRig).applyQuaternion(_qRig).normalize();
  _qDelta.setFromAxisAngle(_worldAxis, angleRad);

  bone.getWorldQuaternion(_qBoneWorld);
  bone.parent.getWorldQuaternion(_qParentWorld);
  _qParentInv.copy(_qParentWorld).invert();
  _qTargetWorld.multiplyQuaternions(_qDelta, _qBoneWorld);
  bone.quaternion.multiplyQuaternions(_qParentInv, _qTargetWorld).normalize();
  bone.updateMatrixWorld(true);
}

/**
 * Analytical 2-bone arm IK solver (Law of Cosines + pole plane).
 * Places `hand` accurately on `targetWorldPos` while keeping the elbow on the `poleWorldPos` side.
 */
export function solveTwoBoneArmIK(
  upperArm: THREE.Bone,
  forearm: THREE.Bone,
  hand: THREE.Bone,
  targetWorldPos: THREE.Vector3,
  poleWorldPos: THREE.Vector3,
): void {
  if (!upperArm.parent) return;
  upperArm.parent.updateMatrixWorld(true);
  upperArm.getWorldPosition(_ikPA);
  forearm.getWorldPosition(_ikPB);
  hand.getWorldPosition(_ikPC);

  const L1 = _ikPA.distanceTo(_ikPB);
  const L2 = _ikPB.distanceTo(_ikPC);
  if (L1 < 1e-4 || L2 < 1e-4) return;

  _ikToTarget.subVectors(targetWorldPos, _ikPA);
  const rawDist = _ikToTarget.length();
  if (rawDist < 1e-5) {
    _ikDesDir.set(0, 0, 1);
  } else {
    _ikDesDir.copy(_ikToTarget).divideScalar(rawDist);
  }

  const minReach = Math.abs(L1 - L2) + 0.015;
  const maxReach = (L1 + L2) * 0.985;
  const dist = THREE.MathUtils.clamp(rawDist, minReach, maxReach);

  _ikToPole.subVectors(poleWorldPos, _ikPA);
  _ikBendDir.copy(_ikToPole).addScaledVector(_ikDesDir, -_ikToPole.dot(_ikDesDir));
  if (_ikBendDir.lengthSq() < 1e-6) {
    _ikBendDir.copy(FALLBACK_DOWN).addScaledVector(_ikDesDir, -FALLBACK_DOWN.dot(_ikDesDir));
    if (_ikBendDir.lengthSq() < 1e-6) {
      _ikBendDir.copy(FALLBACK_SIDE).addScaledVector(_ikDesDir, -FALLBACK_SIDE.dot(_ikDesDir));
    }
  }
  _ikBendDir.normalize();

  const cosAlpha = THREE.MathUtils.clamp(
    (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist),
    -1,
    1,
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  _ikElbowPos
    .copy(_ikPA)
    .addScaledVector(_ikDesDir, L1 * cosAlpha)
    .addScaledVector(_ikBendDir, L1 * sinAlpha);

  aimBoneToWorldTarget(upperArm, forearm, _ikElbowPos, 1.0);
  aimBoneToWorldTarget(forearm, hand, targetWorldPos, 1.0);
}
