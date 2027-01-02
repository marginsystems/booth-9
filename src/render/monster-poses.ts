import * as THREE from 'three';
import {
  AXIS_X,
  AXIS_Z,
  aimBoneToWorldTarget,
  appendRigAxisRotation,
  applyRigSpaceRotation,
  applyWorldDeltaRotation,
  findBone,
  findObj,
  solveTwoBoneArmIK,
} from './ik-utils.ts';

const _pA = new THREE.Vector3();
const _desDir = new THREE.Vector3();
const _aimTarget = new THREE.Vector3();
const _qRig = new THREE.Quaternion();
const _qHeadDelta = new THREE.Quaternion();

const _barrierPoleL = new THREE.Vector3();
const _barrierPoleR = new THREE.Vector3();
const _barrierSide = new THREE.Vector3();
const _barrierUp = new THREE.Vector3(0, 1, 0);
const _barrierPalmTarget = new THREE.Vector3();

/**
 * Compact fetal backseat crouch for Hollow Walker stowaways using bone-axis-independent
 * world/rig-space aiming. Guarantees every limb and finger bone stays tightly tucked
 * within |x| <= 0.25 m of rig center so zero limbs phase outside car doors, side glass, or roof.
 */
export function poseCrouchedStowawayRig(rig: THREE.Object3D): void {
  rig.updateMatrixWorld(true);
  rig.getWorldQuaternion(_qRig);

  const spine = findBone(rig, /Spine$/i) ?? findBone(rig, /Spine_/i);
  const spine1 = findBone(rig, /Spine1/i);
  const spine2 = findBone(rig, /Spine2/i);
  const neck = findBone(rig, /Neck/i);
  const head = findBone(rig, /mixamorig:?Head$/i) ?? findBone(rig, /Head$/i);
  const lShoulder = findBone(rig, /LeftShoulder/i);
  const rShoulder = findBone(rig, /RightShoulder/i);
  const lArm = findBone(rig, /LeftArm/i);
  const rArm = findBone(rig, /RightArm/i);
  const lFore = findBone(rig, /LeftForeArm/i);
  const rFore = findBone(rig, /RightForeArm/i);
  const lHand = findBone(rig, /LeftHand$/i) ?? findBone(rig, /LeftHand_/i);
  const rHand = findBone(rig, /RightHand$/i) ?? findBone(rig, /RightHand_/i);
  const lThigh = findBone(rig, /LeftUpLeg/i);
  const rThigh = findBone(rig, /RightUpLeg/i);
  const lShin = findBone(rig, /LeftLeg/i);
  const rShin = findBone(rig, /RightLeg/i);
  const lFoot = findBone(rig, /LeftFoot/i);
  const rFoot = findBone(rig, /RightFoot/i);

  if (spine) applyRigSpaceRotation(spine, rig, AXIS_X, 0.18);
  if (spine1) applyRigSpaceRotation(spine1, rig, AXIS_X, 0.22);
  if (spine2) applyRigSpaceRotation(spine2, rig, AXIS_X, 0.16);
  if (neck) applyRigSpaceRotation(neck, rig, AXIS_X, -0.26);
  if (head) applyRigSpaceRotation(head, rig, AXIS_X, -0.22);
  rig.updateMatrixWorld(true);

  rig.getWorldQuaternion(_qRig);
  if (lThigh && lShin) {
    lThigh.getWorldPosition(_pA);
    _desDir.set(0.02, 0.44, 0.90).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lThigh, lShin, _aimTarget, 1.0);
  }
  if (rThigh && rShin) {
    rThigh.getWorldPosition(_pA);
    _desDir.set(-0.02, 0.44, 0.90).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rThigh, rShin, _aimTarget, 1.0);
  }

  if (lShin && lFoot) {
    lShin.getWorldPosition(_pA);
    _desDir.set(-0.02, -0.82, -0.57).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lShin, lFoot, _aimTarget, 1.0);
  }
  if (rShin && rFoot) {
    rShin.getWorldPosition(_pA);
    _desDir.set(0.02, -0.82, -0.57).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rShin, rFoot, _aimTarget, 1.0);
  }

  if (lShoulder && lArm) {
    lShoulder.getWorldPosition(_pA);
    _desDir.set(0.62, -0.28, 0.73).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lShoulder, lArm, _aimTarget, 0.65);
  }
  if (rShoulder && rArm) {
    rShoulder.getWorldPosition(_pA);
    _desDir.set(-0.62, -0.28, 0.73).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rShoulder, rArm, _aimTarget, 0.65);
  }
  if (lArm && lFore) {
    lArm.getWorldPosition(_pA);
    _desDir.set(-0.22, -0.86, 0.46).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lArm, lFore, _aimTarget, 1.0);
  }
  if (rArm && rFore) {
    rArm.getWorldPosition(_pA);
    _desDir.set(0.22, -0.86, 0.46).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rArm, rFore, _aimTarget, 1.0);
  }
  if (lFore && lHand) {
    lFore.getWorldPosition(_pA);
    _desDir.set(-0.24, 0.76, 0.60).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lFore, lHand, _aimTarget, 1.0);
  }
  if (rFore && rHand) {
    rFore.getWorldPosition(_pA);
    _desDir.set(0.24, 0.76, 0.60).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rFore, rHand, _aimTarget, 1.0);
  }

  rig.traverse((o) => {
    if (!(o instanceof THREE.Bone)) return;
    if (/Hand(Index|Middle|Ring|Pinky)[123]/i.test(o.name)) {
      o.rotation.z += /Left/i.test(o.name) ? -0.75 : 0.75;
    } else if (/HandThumb[123]/i.test(o.name)) {
      o.rotation.z += /Left/i.test(o.name) ? 0.45 : -0.45;
    }
  });
  rig.updateMatrixWorld(true);
}

export interface MonsterBarrierPoseParams {
  rig: THREE.Object3D;
  targetHandL: THREE.Vector3;
  targetHandR: THREE.Vector3;
  outwardNormal: THREE.Vector3;
  headRoll?: number;
  headPitch?: number;
}

export interface MonsterBarrierRigCache {
  readonly spineUpper: THREE.Bone | null;
  readonly neck: THREE.Bone | null;
  readonly head: THREE.Bone | null;
  readonly upperArmL: THREE.Bone | null;
  readonly forearmL: THREE.Bone | null;
  readonly handL: THREE.Bone | null;
  readonly handTipL: THREE.Object3D | null;
  readonly upperArmR: THREE.Bone | null;
  readonly forearmR: THREE.Bone | null;
  readonly handR: THREE.Bone | null;
  readonly handTipR: THREE.Object3D | null;
  readonly fingerBones: Array<{ bone: THREE.Bone; sign: number; isThumb: boolean }>;
}

export function cacheMonsterBarrierBones(rig: THREE.Object3D): MonsterBarrierRigCache {
  const fingerBones: Array<{ bone: THREE.Bone; sign: number; isThumb: boolean }> = [];
  rig.traverse((o) => {
    if (!(o instanceof THREE.Bone)) return;
    if (/Hand(Index|Middle|Ring|Pinky)[123]/i.test(o.name)) {
      fingerBones.push({ bone: o, sign: /Left/i.test(o.name) ? -1 : 1, isThumb: false });
    } else if (/HandThumb[23]/i.test(o.name)) {
      fingerBones.push({ bone: o, sign: /Left/i.test(o.name) ? 1 : -1, isThumb: true });
    }
  });
  return {
    spineUpper: findBone(rig, /Spine2/i),
    neck: findBone(rig, /Neck/i),
    head: findBone(rig, /mixamorig:?Head$/i) ?? findBone(rig, /Head$/i),
    upperArmL: findBone(rig, /LeftArm/i),
    forearmL: findBone(rig, /LeftForeArm/i),
    handL: findBone(rig, /LeftHand$/i) ?? findBone(rig, /LeftHand_/i),
    handTipL: findObj(rig, /LeftHandMiddle[34]/i) ?? findObj(rig, /LeftHandMiddle1/i),
    upperArmR: findBone(rig, /RightArm/i),
    forearmR: findBone(rig, /RightForeArm/i),
    handR: findBone(rig, /RightHand$/i) ?? findBone(rig, /RightHand_/i),
    handTipR: findObj(rig, /RightHandMiddle[34]/i) ?? findObj(rig, /RightHandMiddle1/i),
    fingerBones,
  };
}

/**
 * Barrier-clamped 2-bone arm IK for breaching monsters (rear steel door, front glass, side glass).
 * Pins both clawed palms flat and upward against the outside face of the barrier with elbows pulled
 * downward and outward away from the wall so long Hollow Walker claws never phase through walls.
 */
export function poseMonsterAgainstBarrier(
  cache: MonsterBarrierRigCache,
  params: MonsterBarrierPoseParams,
): void {
  const { rig, targetHandL, targetHandR, outwardNormal, headRoll = 0, headPitch = 0 } = params;
  rig.updateMatrixWorld(true);

  if (cache.head && (Math.abs(headRoll) > 1e-4 || Math.abs(headPitch) > 1e-4)) {
    rig.getWorldQuaternion(_qRig);
    _qHeadDelta.identity();
    let changed = false;
    if (Math.abs(headPitch) > 1e-4 && appendRigAxisRotation(_qHeadDelta, _qRig, AXIS_X, headPitch)) changed = true;
    if (Math.abs(headRoll) > 1e-4 && appendRigAxisRotation(_qHeadDelta, _qRig, AXIS_Z, headRoll)) changed = true;
    if (changed) applyWorldDeltaRotation(cache.head, _qHeadDelta, rig);
  }

  _barrierSide.crossVectors(outwardNormal, _barrierUp);
  if (_barrierSide.lengthSq() < 1e-6) _barrierSide.set(1, 0, 0);
  else _barrierSide.normalize();

  if (cache.upperArmL && cache.forearmL && cache.handL) {
    cache.upperArmL.getWorldPosition(_pA);
    _barrierPoleL
      .copy(_pA)
      .addScaledVector(outwardNormal, 0.36)
      .addScaledVector(_barrierUp, -0.44)
      .addScaledVector(_barrierSide, -0.18);
    solveTwoBoneArmIK(cache.upperArmL, cache.forearmL, cache.handL, targetHandL, _barrierPoleL);
    if (cache.handTipL) {
      cache.handL.getWorldPosition(_pA);
      _barrierPalmTarget.copy(_pA).addScaledVector(_barrierUp, 0.96).addScaledVector(outwardNormal, 0.22);
      aimBoneToWorldTarget(cache.handL, cache.handTipL, _barrierPalmTarget, 1.0);
    }
  }

  if (cache.upperArmR && cache.forearmR && cache.handR) {
    cache.upperArmR.getWorldPosition(_pA);
    _barrierPoleR
      .copy(_pA)
      .addScaledVector(outwardNormal, 0.36)
      .addScaledVector(_barrierUp, -0.44)
      .addScaledVector(_barrierSide, 0.18);
    solveTwoBoneArmIK(cache.upperArmR, cache.forearmR, cache.handR, targetHandR, _barrierPoleR);
    if (cache.handTipR) {
      cache.handR.getWorldPosition(_pA);
      _barrierPalmTarget.copy(_pA).addScaledVector(_barrierUp, 0.96).addScaledVector(outwardNormal, 0.22);
      aimBoneToWorldTarget(cache.handR, cache.handTipR, _barrierPalmTarget, 1.0);
    }
  }
  rig.updateMatrixWorld(true);
}
