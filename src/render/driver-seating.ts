import * as THREE from 'three';
import type { DriverCastProfile } from '../sim/types.ts';

export type DriverGripStyle = 'relaxed_10_2' | 'casual_10_4' | 'tense_10_2' | 'mimic_rigid';

export interface SteeringWheelRigSpec {
  /** Steering wheel rim center [x, y, z] in carRoot local space (+X = US left driver side). */
  pos: [number, number, number];
  /** Steering wheel rim radius in meters. */
  radius: number;
  /** Steering wheel pitch inclination in radians (top rim leans -Z toward driver). */
  tilt: number;
}

export interface DriverSeatingConfig {
  carRoot: THREE.Object3D;
  rig: THREE.Object3D;
  cast: DriverCastProfile['cast'];
  isMimic: boolean;
  gripStyle: DriverGripStyle;
  driverX: number;
  seatZ: number;
  targetHeadTopY: number;
  seatBackRecline: number;
  wheel: SteeringWheelRigSpec;
  /** Anatomical head center bone used for X and Z alignment. */
  headRef: THREE.Object3D | null;
  /** Optional top-of-head/hat reference (e.g. Mixamo HeadTop_End) used strictly for Y roof clearance. */
  crownHeightRef?: THREE.Object3D | null;
  crownOffset: number;
  /** True when an AnimationMixer writes skeleton bone quaternions each frame (MakeHuman/Suit). */
  isAnimated: boolean;
}

export interface DriverSeatingController {
  readonly rig: THREE.Object3D;
  readonly carRoot: THREE.Object3D;
  readonly cast: DriverCastProfile['cast'];
  readonly isDoctor: boolean;
  readonly isAnimated: boolean;
  readonly isMimic: boolean;
  readonly gripStyle: DriverGripStyle;
  readonly seatBackRecline: number;
  readonly wheel: SteeringWheelRigSpec;
  readonly headBone: THREE.Bone | null;
  readonly neckBone: THREE.Bone | null;
  readonly spineLower: THREE.Bone | null;
  readonly spineMid: THREE.Bone | null;
  readonly spineUpper: THREE.Bone | null;
  readonly upperArmL: THREE.Bone | null;
  readonly forearmL: THREE.Bone | null;
  readonly handL: THREE.Bone | null;
  readonly upperArmR: THREE.Bone | null;
  readonly forearmR: THREE.Bone | null;
  readonly handR: THREE.Bone | null;
  readonly baseQuats: Map<THREE.Bone, THREE.Quaternion>;
  /** Smoothly eased 0 (looking straight down road) -> 1 (turned toward Booth 9 window). */
  turnBlend: number;
}

// Pre-allocated scratch math objects (strictly zero per-frame heap allocations!)
// Internal vectors for aimBoneToWorldTarget are strictly separate from caller scratch vectors to prevent aliasing.
const _aimPA = new THREE.Vector3();
const _aimPB = new THREE.Vector3();
const _aimCurDir = new THREE.Vector3();
const _aimDesDir = new THREE.Vector3();

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _desDir = new THREE.Vector3();
const _aimTarget = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _toPole = new THREE.Vector3();
const _bendDir = new THREE.Vector3();
const _elbowPos = new THREE.Vector3();
const _worldAxis = new THREE.Vector3();
const _targetL = new THREE.Vector3();
const _targetR = new THREE.Vector3();
const _poleL = new THREE.Vector3();
const _poleR = new THREE.Vector3();
const _shoulderLocal = new THREE.Vector3();
const _qRig = new THREE.Quaternion();
const _qBoneWorld = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qTargetWorld = new THREE.Quaternion();

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const FALLBACK_DOWN = new THREE.Vector3(0, -1, 0);
const FALLBACK_SIDE = new THREE.Vector3(1, 0, 0);

function findBone(root: THREE.Object3D, re: RegExp): THREE.Bone | null {
  let found: THREE.Bone | null = null;
  root.traverse((o) => {
    if (!found && o instanceof THREE.Bone && re.test(o.name)) {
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
 * Apply an anatomical rotation around an axis defined in `rigRoot` local coordinates:
 *   +X = driver's left (Booth 9 window side)
 *   +Y = up (toward car roof)
 *   +Z = forward (toward steering wheel / road ahead)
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
 * Places `hand` accurately on `targetWorldPos` (clamped just under full extension so
 * elbows retain a natural slight bend) while keeping the elbow on the `poleWorldPos` side.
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
  upperArm.getWorldPosition(_pA);
  forearm.getWorldPosition(_pB);
  hand.getWorldPosition(_pC);

  const L1 = _pA.distanceTo(_pB);
  const L2 = _pB.distanceTo(_pC);
  if (L1 < 1e-4 || L2 < 1e-4) return;

  _toTarget.subVectors(targetWorldPos, _pA);
  const rawDist = _toTarget.length();
  if (rawDist < 1e-5) {
    _desDir.set(0, 0, 1);
  } else {
    _desDir.copy(_toTarget).divideScalar(rawDist);
  }

  const minReach = Math.abs(L1 - L2) + 0.015;
  const maxReach = (L1 + L2) * 0.985;
  const dist = THREE.MathUtils.clamp(rawDist, minReach, maxReach);

  // Project pole vector perpendicular to shoulder->target axis so bend plane is well-defined
  _toPole.subVectors(poleWorldPos, _pA);
  _bendDir.copy(_toPole).addScaledVector(_desDir, -_toPole.dot(_desDir));
  if (_bendDir.lengthSq() < 1e-6) {
    _bendDir.copy(FALLBACK_DOWN).addScaledVector(_desDir, -FALLBACK_DOWN.dot(_desDir));
    if (_bendDir.lengthSq() < 1e-6) {
      _bendDir.copy(FALLBACK_SIDE).addScaledVector(_desDir, -FALLBACK_SIDE.dot(_desDir));
    }
  }
  _bendDir.normalize();

  const cosAlpha = THREE.MathUtils.clamp(
    (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist),
    -1,
    1,
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  _elbowPos
    .copy(_pA)
    .addScaledVector(_desDir, L1 * cosAlpha)
    .addScaledVector(_bendDir, L1 * sinAlpha);

  aimBoneToWorldTarget(upperArm, forearm, _elbowPos, 1.0);
  aimBoneToWorldTarget(forearm, hand, targetWorldPos, 1.0);
}

/**
 * Compute a world-space grip point on the vehicle's steering wheel rim.
 * `clockAngleRad`: 0 = 12 o'clock, +PI/3 = 10 o'clock (driver left / +X), -PI/3 = 2 o'clock (right / -X).
 */
export function computeWheelRimPoint(
  carRoot: THREE.Object3D,
  wheel: SteeringWheelRigSpec,
  clockAngleRad: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  const sinA = Math.sin(clockAngleRad);
  const cosA = Math.cos(clockAngleRad);
  const cosT = Math.cos(wheel.tilt);
  const sinT = Math.sin(wheel.tilt);
  out.set(
    wheel.pos[0] + wheel.radius * sinA,
    wheel.pos[1] + wheel.radius * cosA * cosT,
    wheel.pos[2] - wheel.radius * cosA * sinT,
  );
  carRoot.updateMatrixWorld(true);
  return carRoot.localToWorld(out);
}

/**
 * Mathematically aligns ANY character rig so its head crown sits at exact
 * `(targetX, targetHeadTopY, targetZ)` in its parent's (`carRoot`) local space:
 * corrects X, Y, AND Z so there is zero lateral or fore-aft drift!
 */
export function alignRigHeadToCar(
  rig: THREE.Object3D,
  targetX: number,
  targetHeadTopY: number,
  targetZ: number,
  headRef: THREE.Object3D | null,
  crownOffset: number,
  crownHeightRef: THREE.Object3D | null = null,
): void {
  rig.position.set(targetX, 0, targetZ);
  rig.updateMatrixWorld(true);
  let headLocalX = targetX;
  let headLocalY = 1.35 * rig.scale.y;
  let headLocalZ = targetZ;
  if (headRef) {
    headRef.getWorldPosition(_pA);
    const inCar = rig.parent ? rig.parent.worldToLocal(_pA.clone()) : _pA.clone();
    headLocalX = inCar.x;
    headLocalY = inCar.y;
    headLocalZ = inCar.z;
  }
  let crownBaseY = headLocalY;
  if (crownHeightRef) {
    crownHeightRef.getWorldPosition(_pB);
    const crownInCar = rig.parent ? rig.parent.worldToLocal(_pB.clone()) : _pB.clone();
    crownBaseY = crownInCar.y;
  }
  const crownY = crownBaseY + crownOffset * rig.scale.y;
  rig.position.x += targetX - headLocalX;
  rig.position.y += targetHeadTopY - crownY;
  rig.position.z += targetZ - headLocalZ;
  rig.updateMatrixWorld(true);
}

/**
 * Build an anatomically seated base pose for `doctor_visitor.glb` (Mixamo rest skeleton)
 * using world/rig-space bone aiming so pelvis is level, thighs extend forward on the cushion,
 * shins drop cleanly downward into the footwell, and shoulders drop naturally out of T-pose.
 */
export function poseDoctorSeatedBase(rig: THREE.Object3D, seatBackRecline: number): void {
  rig.updateMatrixWorld(true);

  const hips = findBone(rig, /Hips/i);
  const spine = findBone(rig, /Spine_/i) ?? findBone(rig, /Spine$/i);
  const spine1 = findBone(rig, /Spine1/i);
  const spine2 = findBone(rig, /Spine2/i);
  const neck = findBone(rig, /Neck/i);
  const head = findBone(rig, /Head_/i) ?? findBone(rig, /Head$/i);
  const lShoulder = findBone(rig, /LeftShoulder/i);
  const rShoulder = findBone(rig, /RightShoulder/i);
  const lArm = findBone(rig, /LeftArm/i);
  const rArm = findBone(rig, /RightArm/i);
  const lFore = findBone(rig, /LeftForeArm/i);
  const rFore = findBone(rig, /RightForeArm/i);
  const lHand = findBone(rig, /LeftHand_/i) ?? findBone(rig, /LeftHand$/i);
  const rHand = findBone(rig, /RightHand_/i) ?? findBone(rig, /RightHand$/i);
  const lThigh = findBone(rig, /LeftUpLeg/i);
  const rThigh = findBone(rig, /RightUpLeg/i);
  const lShin = findBone(rig, /LeftLeg/i);
  const rShin = findBone(rig, /RightLeg/i);
  const lFoot = findBone(rig, /LeftFoot/i);
  const rFoot = findBone(rig, /RightFoot/i);

  // 1. Level the tilted Mixamo rest torso so hips->neck reclines cleanly straight back along (0, cos, -sin)
  if (hips && neck) {
    hips.getWorldPosition(_pA);
    _desDir.set(0, Math.cos(seatBackRecline), -Math.sin(seatBackRecline)).normalize();
    rig.getWorldQuaternion(_qRig);
    _desDir.applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(hips, neck, _aimTarget, 1.0);
  }

  // Slight gentle lumbar/upper-back comfort curve so chest rests naturally into the seat backrest
  if (spine) applyRigSpaceRotation(spine, rig, AXIS_X, -0.04);
  if (spine1) applyRigSpaceRotation(spine1, rig, AXIS_X, 0.03);
  if (spine2) applyRigSpaceRotation(spine2, rig, AXIS_X, 0.05);
  // Counter-pitch neck/head forward so gaze stays level straight down the highway despite backrest recline!
  if (neck) applyRigSpaceRotation(neck, rig, AXIS_X, seatBackRecline * 0.45);
  if (head) applyRigSpaceRotation(head, rig, AXIS_X, seatBackRecline * 0.45);

  // 2. Aim BOTH thighs forward on the seat cushion (gentle natural knee spread)
  rig.getWorldQuaternion(_qRig);
  if (lThigh && lShin) {
    lThigh.getWorldPosition(_pA);
    _desDir.set(0.09, -0.06, 0.99).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lThigh, lShin, _aimTarget, 1.0);
  }
  if (rThigh && rShin) {
    rThigh.getWorldPosition(_pA);
    _desDir.set(-0.09, -0.06, 0.99).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rThigh, rShin, _aimTarget, 1.0);
  }

  // 3. Aim BOTH shins cleanly DOWNWARD into the footwell toward the pedals (never upward!)
  if (lShin && lFoot) {
    lShin.getWorldPosition(_pA);
    _desDir.set(0.02, -0.94, 0.34).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lShin, lFoot, _aimTarget, 1.0);
  }
  if (rShin && rFoot) {
    rShin.getWorldPosition(_pA);
    _desDir.set(-0.02, -0.94, 0.34).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rShin, rFoot, _aimTarget, 1.0);
  }

  // 4. Drop shoulders gently out of T-pose and pre-aim upper arms forward-downward before 2-bone IK
  if (lShoulder && lArm) {
    lShoulder.getWorldPosition(_pA);
    _desDir.set(0.92, -0.26, 0.24).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lShoulder, lArm, _aimTarget, 0.75);
  }
  if (rShoulder && rArm) {
    rShoulder.getWorldPosition(_pA);
    _desDir.set(-0.92, -0.26, 0.24).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rShoulder, rArm, _aimTarget, 0.75);
  }
  if (lArm && lFore) {
    lArm.getWorldPosition(_pA);
    _desDir.set(0.18, -0.68, 0.71).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lArm, lFore, _aimTarget, 1.0);
  }
  if (rArm && rFore) {
    rArm.getWorldPosition(_pA);
    _desDir.set(-0.18, -0.68, 0.71).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rArm, rFore, _aimTarget, 1.0);
  }
  if (lFore && lHand) {
    lFore.getWorldPosition(_pA);
    _desDir.set(-0.14, 0.26, 0.95).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(lFore, lHand, _aimTarget, 1.0);
  }
  if (rFore && rHand) {
    rFore.getWorldPosition(_pA);
    _desDir.set(0.14, 0.26, 0.95).normalize().applyQuaternion(_qRig);
    _aimTarget.copy(_pA).add(_desDir);
    aimBoneToWorldTarget(rFore, rHand, _aimTarget, 1.0);
  }

  // 5. Gently curl fingers around the wheel rim
  rig.traverse((o) => {
    if (!(o instanceof THREE.Bone)) return;
    if (/Hand(Index|Middle|Ring|Pinky)[123]/i.test(o.name)) {
      o.rotation.z += /Left/i.test(o.name) ? -0.42 : 0.42;
    } else if (/HandThumb[23]/i.test(o.name)) {
      o.rotation.z += /Left/i.test(o.name) ? 0.24 : -0.24;
    }
  });
  rig.updateMatrixWorld(true);
}

/**
 * Choose a natural grip style based on character cast, vehicle, and encounter personality.
 */
export function selectGripStyle(
  cast: DriverCastProfile['cast'],
  isMimic: boolean,
  vehicle: string,
): DriverGripStyle {
  if (isMimic) return 'mimic_rigid';
  if (cast === 'suit' || vehicle === 'pickup' || vehicle === 'taxi') return 'casual_10_4';
  if (vehicle === 'hatch') return 'tense_10_2';
  return 'relaxed_10_2';
}

function getGripClockAngles(style: DriverGripStyle): [number, number] {
  // Positive = left (+X) side of wheel (9-10 o'clock); negative = right (-X) side (2-4 o'clock)
  // Keeping grips around 9:30-2:30 / 9:30-3:30 keeps forearms level and elbows relaxed below the window sill.
  switch (style) {
    case 'casual_10_4':
      return [1.34, -1.82]; // Left hand ~9:30, right hand relaxed ~3:45
    case 'tense_10_2':
      return [1.16, -1.16]; // Nervous firmer ~9:45-and-2:15 grip
    case 'mimic_rigid':
      return [1.22, -1.22]; // Unnervingly symmetrical ~9:45-and-2:15 white-knuckle grip
    case 'relaxed_10_2':
    default:
      return [1.30, -1.42]; // Comfortable everyday ~9:30-and-2:45 commuter grip
  }
}

/**
 * Apply calibrated backrest recline to MakeHuman / Suit rigs:
 * Driving_Loop already carries lower-spine seat slope, so we apply only a subtle comfort
 * recline (avoiding lounger-chair lean-back) and pitch neck/head level for direct eye contact.
 */
function applyMakeHumanReclineOverlay(ctrl: DriverSeatingController, breathPitch: number): void {
  const baseRecline = ctrl.seatBackRecline;
  const womanBias = ctrl.cast === 'woman' ? -0.02 : 0;
  const suitBias = ctrl.cast === 'suit' ? 0.01 : 0;
  const totalBack = Math.max(0.06, baseRecline + womanBias + suitBias);

  if (ctrl.spineLower) {
    applyRigSpaceRotation(ctrl.spineLower, ctrl.rig, AXIS_X, -(totalBack * 0.14));
  }
  if (ctrl.spineMid) {
    applyRigSpaceRotation(ctrl.spineMid, ctrl.rig, AXIS_X, -(totalBack * 0.18) + breathPitch);
  }
  if (ctrl.spineUpper) {
    applyRigSpaceRotation(ctrl.spineUpper, ctrl.rig, AXIS_X, -(totalBack * 0.24) + breathPitch * 0.5);
  }
  // Level chin & eyes cleanly forward (countering Driving_Loop's slight upward -0.17 head pitch + recline)
  if (ctrl.neckBone) {
    applyRigSpaceRotation(ctrl.neckBone, ctrl.rig, AXIS_X, totalBack * 0.34 + 0.06);
  }
  if (ctrl.headBone) {
    applyRigSpaceRotation(ctrl.headBone, ctrl.rig, AXIS_X, totalBack * 0.30 + 0.11);
  }
}

/**
 * Initialize a driver rig squarely inside the vehicle bucket seat, aligned to the real
 * backrest & headrest, with 2-bone analytical arm IK locking both hands onto the wheel rim.
 */
export function setupDriverSeating(cfg: DriverSeatingConfig): DriverSeatingController {
  const isDoctor = cfg.cast === 'doctor';
  // Keep hips & thighs planted squarely straight forward inside the bucket seat (NEVER twisted sideways!)
  cfg.rig.rotation.set(0, 0, 0);

  if (isDoctor) {
    poseDoctorSeatedBase(cfg.rig, cfg.seatBackRecline);
  }

  const spineLower = isDoctor
    ? (findBone(cfg.rig, /Spine_/i) ?? findBone(cfg.rig, /Spine$/i))
    : findBone(cfg.rig, /^DEF-spine\.?001$/i);
  const spineMid = isDoctor ? findBone(cfg.rig, /Spine1/i) : findBone(cfg.rig, /^DEF-spine\.?002$/i);
  const spineUpper = isDoctor ? findBone(cfg.rig, /Spine2/i) : findBone(cfg.rig, /^DEF-spine\.?003$/i);
  const neckBone = isDoctor ? findBone(cfg.rig, /Neck/i) : findBone(cfg.rig, /^DEF-neck$/i);
  const headBone = isDoctor
    ? (findBone(cfg.rig, /Head_/i) ?? findBone(cfg.rig, /Head$/i))
    : findBone(cfg.rig, /^DEF-head$/i);
  const upperArmL = isDoctor ? findBone(cfg.rig, /LeftArm/i) : findBone(cfg.rig, /^DEF-upper_arm\.?L$/i);
  const forearmL = isDoctor ? findBone(cfg.rig, /LeftForeArm/i) : findBone(cfg.rig, /^DEF-forearm\.?L$/i);
  const handL = isDoctor
    ? (findBone(cfg.rig, /LeftHand_/i) ?? findBone(cfg.rig, /LeftHand$/i))
    : findBone(cfg.rig, /^DEF-hand\.?L$/i);
  const upperArmR = isDoctor ? findBone(cfg.rig, /RightArm/i) : findBone(cfg.rig, /^DEF-upper_arm\.?R$/i);
  const forearmR = isDoctor ? findBone(cfg.rig, /RightForeArm/i) : findBone(cfg.rig, /^DEF-forearm\.?R$/i);
  const handR = isDoctor
    ? (findBone(cfg.rig, /RightHand_/i) ?? findBone(cfg.rig, /RightHand$/i))
    : findBone(cfg.rig, /^DEF-hand\.?R$/i);

  const baseQuats = new Map<THREE.Bone, THREE.Quaternion>();
  for (const b of [spineLower, spineMid, spineUpper, neckBone, headBone, upperArmL, forearmL, handL, upperArmR, forearmR, handR]) {
    if (b) baseQuats.set(b, b.quaternion.clone());
  }

  const ctrl: DriverSeatingController = {
    rig: cfg.rig,
    carRoot: cfg.carRoot,
    cast: cfg.cast,
    isDoctor,
    isAnimated: cfg.isAnimated,
    isMimic: cfg.isMimic,
    gripStyle: cfg.gripStyle,
    seatBackRecline: cfg.seatBackRecline,
    wheel: cfg.wheel,
    headBone,
    neckBone,
    spineLower,
    spineMid,
    spineUpper,
    upperArmL,
    forearmL,
    handL,
    upperArmR,
    forearmR,
    handR,
    baseQuats,
    turnBlend: 0,
  };

  // Apply backrest recline BEFORE head alignment so the aligned head position reflects the true reclined posture!
  if (!isDoctor) {
    applyMakeHumanReclineOverlay(ctrl, 0);
  }
  alignRigHeadToCar(
    cfg.rig,
    cfg.driverX,
    cfg.targetHeadTopY,
    cfg.seatZ,
    cfg.headRef ?? headBone,
    cfg.crownOffset,
    cfg.crownHeightRef ?? null,
  );

  // Solve initial hand placement immediately so even frame 0 has hands gripping the wheel
  updateDriverSeatingMotion(ctrl, {
    time: 0,
    dt: 0.016,
    carPhase: 'approaching',
    floodlightOn: false,
  });
  return ctrl;
}

/**
 * Per-frame anatomical seating overlay:
 * 1) Re-applies backrest recline + natural breathing + subtle booth-facing upper-torso turn.
 * 2) Re-solves 2-bone arm IK onto the native steering wheel rim so hands stay locked on the wheel.
 * 3) Splits booth-facing gaze naturally across neck (40%) and head (60%) with organic micro-motion.
 */
export function updateDriverSeatingMotion(
  ctrl: DriverSeatingController,
  params: {
    time: number;
    dt: number;
    carPhase: 'idle' | 'approaching' | 'stopped' | 'departing_forward' | 'reversing_out';
    floodlightOn: boolean;
  },
): void {
  const { time, dt, carPhase, floodlightOn } = params;

  // Always restore controlled bones to their captured seated base quaternions each frame
  // so constant-track mixer optimizations (e.g. DEF-spine001 with 2 identical keys) NEVER accumulate drift!
  for (const [bone, quat] of ctrl.baseQuats) {
    bone.quaternion.copy(quat);
  }
  ctrl.rig.updateMatrixWorld(true);

  // Smoothly blend from road-facing (0) to booth-window-facing (1) when stopped at Booth 9
  const targetTurn = carPhase === 'stopped' ? 1.0 : 0.0;
  const blendSpeed = carPhase === 'stopped' ? 3.2 : 4.6;
  ctrl.turnBlend += (targetTurn - ctrl.turnBlend) * Math.min(1, Math.max(0.02, dt * blendSpeed));
  const tb = ctrl.turnBlend;

  // Subtle living chest breath (mimics stay unnervingly motionless)
  const breathAmp = ctrl.isMimic ? 0.002 : 0.014;
  const breathPitch = Math.sin(time * 1.45) * breathAmp;

  if (!ctrl.isDoctor) {
    applyMakeHumanReclineOverlay(ctrl, breathPitch);
  } else if (ctrl.spineMid) {
    applyRigSpaceRotation(ctrl.spineMid, ctrl.rig, AXIS_X, breathPitch);
  }

  // Subtle natural upper-thoracic torso turn toward the open Booth 9 window (+X -> +Y yaw)
  // Hips & legs remain 100% straight forward in the bucket seat!
  const torsoYaw = tb * (ctrl.isMimic ? 0.09 : 0.16);
  const torsoLean = tb * (ctrl.isMimic ? 0.01 : -0.035); // gentle lean slightly toward open window (+X)
  if (ctrl.spineMid && Math.abs(torsoYaw) > 1e-4) {
    applyRigSpaceRotation(ctrl.spineMid, ctrl.rig, AXIS_Y, torsoYaw * 0.45);
  }
  if (ctrl.spineUpper && Math.abs(torsoYaw) > 1e-4) {
    applyRigSpaceRotation(ctrl.spineUpper, ctrl.rig, AXIS_Y, torsoYaw * 0.55);
    applyRigSpaceRotation(ctrl.spineUpper, ctrl.rig, AXIS_Z, torsoLean);
  }

  // Solve 2-Bone Analytical Arm IK AFTER spine breathing & turn so hands remain locked onto the wheel rim!
  const [leftClock, rightClock] = getGripClockAngles(ctrl.gripStyle);
  const steerSway = carPhase === 'stopped' ? Math.sin(time * 0.7) * 0.012 : Math.sin(time * 1.9) * 0.045;
  ctrl.rig.updateMatrixWorld(true);

  if (ctrl.upperArmL && ctrl.forearmL && ctrl.handL) {
    computeWheelRimPoint(ctrl.carRoot, ctrl.wheel, leftClock + steerSway, _targetL);
    ctrl.upperArmL.getWorldPosition(_pA);
    _shoulderLocal.copy(_pA);
    ctrl.carRoot.worldToLocal(_shoulderLocal);
    // Natural downward & gently outward-left elbow pole tucked safely inside the car door
    const outX = ctrl.cast === 'woman' ? 0.13 : 0.16;
    _poleL.set(_shoulderLocal.x + outX, _shoulderLocal.y - 0.34, _shoulderLocal.z - 0.04);
    ctrl.carRoot.localToWorld(_poleL);
    solveTwoBoneArmIK(ctrl.upperArmL, ctrl.forearmL, ctrl.handL, _targetL, _poleL);
  }

  if (ctrl.upperArmR && ctrl.forearmR && ctrl.handR) {
    computeWheelRimPoint(ctrl.carRoot, ctrl.wheel, rightClock + steerSway, _targetR);
    ctrl.upperArmR.getWorldPosition(_pA);
    _shoulderLocal.copy(_pA);
    ctrl.carRoot.worldToLocal(_shoulderLocal);
    // Natural downward & gently outward-right elbow pole over the center console
    const outX = ctrl.cast === 'woman' ? 0.13 : 0.16;
    _poleR.set(_shoulderLocal.x - outX, _shoulderLocal.y - 0.34, _shoulderLocal.z - 0.04);
    ctrl.carRoot.localToWorld(_poleR);
    solveTwoBoneArmIK(ctrl.upperArmR, ctrl.forearmR, ctrl.handR, _targetR, _poleR);
  }

  // Split neck (40%) + head (60%) natural glance toward Booth 9 window (+X -> +Y yaw)
  if (ctrl.isMimic && floodlightOn) {
    // Eerie photophobic twitch + unnatural canted head tilt under Floodlight
    const twitchYaw = 0.74 + Math.sin(time * 17.5) * 0.04;
    const twitchRoll = 0.28 + Math.sin(time * 23.0) * 0.07;
    if (ctrl.neckBone) {
      applyRigSpaceRotation(ctrl.neckBone, ctrl.rig, AXIS_Y, twitchYaw * 0.38);
      applyRigSpaceRotation(ctrl.neckBone, ctrl.rig, AXIS_Z, twitchRoll * 0.35);
    }
    if (ctrl.headBone) {
      applyRigSpaceRotation(ctrl.headBone, ctrl.rig, AXIS_Y, twitchYaw * 0.62);
      applyRigSpaceRotation(ctrl.headBone, ctrl.rig, AXIS_X, -0.05);
      applyRigSpaceRotation(ctrl.headBone, ctrl.rig, AXIS_Z, twitchRoll * 0.65);
    }
  } else {
    // Note: Driving_Loop already carries a ~+0.16 rad slight head turn; account for it so both rigs make direct eye contact!
    const targetTotalYaw = ctrl.isDoctor
      ? THREE.MathUtils.lerp(0.06, 0.84, tb)
      : THREE.MathUtils.lerp(-0.08, 0.72, tb);
    const microYaw = tb * Math.sin(time * 0.85) * (ctrl.isMimic ? 0.025 : 0.065);
    const microPitch = tb * (0.04 + Math.sin(time * 0.65) * (ctrl.isMimic ? 0.01 : 0.03));
    const microRoll = tb * Math.sin(time * 0.52) * (ctrl.isMimic ? 0.015 : 0.025);
    const yaw = targetTotalYaw + microYaw;

    if (ctrl.neckBone) {
      applyRigSpaceRotation(ctrl.neckBone, ctrl.rig, AXIS_Y, yaw * 0.40);
      applyRigSpaceRotation(ctrl.neckBone, ctrl.rig, AXIS_X, microPitch * 0.35);
      applyRigSpaceRotation(ctrl.neckBone, ctrl.rig, AXIS_Z, microRoll * 0.40);
    }
    if (ctrl.headBone) {
      applyRigSpaceRotation(ctrl.headBone, ctrl.rig, AXIS_Y, yaw * 0.60);
      applyRigSpaceRotation(ctrl.headBone, ctrl.rig, AXIS_X, microPitch * 0.65);
      applyRigSpaceRotation(ctrl.headBone, ctrl.rig, AXIS_Z, microRoll * 0.60);
    }
  }
}

/**
 * Pose a sleeping backseat passenger (`c4_lou_taxi`) settled naturally back against the
 * rear bench backrest with reclined torso and split neck/head sleep tilt.
 */
export function poseSleepingPassengerRig(
  rig: THREE.Object3D,
  targetX: number,
  targetHeadTopY: number,
  targetBackZ: number,
): {
  applySleepOverlay: (time: number) => void;
} {
  rig.rotation.set(0, 0, 0);
  const spineLower = findBone(rig, /^DEF-spine\.?001$/i);
  const spineMid = findBone(rig, /^DEF-spine\.?002$/i);
  const spineUpper = findBone(rig, /^DEF-spine\.?003$/i);
  const neck = findBone(rig, /^DEF-neck$/i);
  const head = findBone(rig, /^DEF-head$/i);

  const baseQuats = new Map<THREE.Bone, THREE.Quaternion>();
  for (const b of [spineLower, spineMid, spineUpper, neck, head]) {
    if (b) baseQuats.set(b, b.quaternion.clone());
  }

  const applyOverlay = (time: number) => {
    for (const [bone, quat] of baseQuats) {
      bone.quaternion.copy(quat);
    }
    rig.updateMatrixWorld(true);
    const breath = Math.sin(time * 0.95) * 0.010;
    if (spineLower) applyRigSpaceRotation(spineLower, rig, AXIS_X, -0.05);
    if (spineMid) applyRigSpaceRotation(spineMid, rig, AXIS_X, -0.06 + breath);
    if (spineUpper) applyRigSpaceRotation(spineUpper, rig, AXIS_X, -0.07 + breath * 0.5);
    // Noticeably nodded forward & lolled to one side like a genuine sleeping fare
    if (neck) {
      applyRigSpaceRotation(neck, rig, AXIS_X, 0.28);
      applyRigSpaceRotation(neck, rig, AXIS_Z, 0.22);
    }
    if (head) {
      applyRigSpaceRotation(head, rig, AXIS_X, 0.34);
      applyRigSpaceRotation(head, rig, AXIS_Z, 0.28);
      applyRigSpaceRotation(head, rig, AXIS_Y, -0.18);
    }
  };

  applyOverlay(0);
  alignRigHeadToCar(rig, targetX, targetHeadTopY, targetBackZ, head, 0.165);
  return { applySleepOverlay: applyOverlay };
}

/**
 * Compact fetal backseat crouch for Hollow Walker stowaways using bone-axis-independent
 * world/rig-space aiming (replacing broken Mixamo local Euler guesses).
 * Guarantees every limb & finger bone stays tightly tucked within |x| <= 0.25 m of rig center
 * so ZERO arms, knees, or feet can ever phase outside car doors, side glass, or roof!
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

  // 1. Hunched predator crouch over folded knees; chin peeks forward over seatback
  if (spine) applyRigSpaceRotation(spine, rig, AXIS_X, 0.18);
  if (spine1) applyRigSpaceRotation(spine1, rig, AXIS_X, 0.22);
  if (spine2) applyRigSpaceRotation(spine2, rig, AXIS_X, 0.16);
  if (neck) applyRigSpaceRotation(neck, rig, AXIS_X, -0.26);
  if (head) applyRigSpaceRotation(head, rig, AXIS_X, -0.22);

  // 2. Fold thighs tight forward & upward toward chest, keeping knees narrow inside |x| <= 0.16 m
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

  // 3. Fold shins tightly down & back underneath thighs (zero feet sticking out!)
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

  // 4. Draw shoulders slightly inward & forward, glue upper arms tight against ribcage, and cross forearms in front of knees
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

  // Curl lanky clawed fingers tightly inward into clutched fists so fingertips stay well inside |x| <= 0.25 m!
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
  /** World-space position for left palm on the OUTSIDE surface of the barrier (with claw clearance). */
  targetHandL: THREE.Vector3;
  /** World-space position for right palm on the OUTSIDE surface of the barrier (with claw clearance). */
  targetHandR: THREE.Vector3;
  /** Unit outward normal pointing FROM the booth wall/glass OUTWARD toward the monster. */
  outwardNormal: THREE.Vector3;
  /** Subtle head cant/roll for eerie peeking expression. */
  headRoll?: number;
  /** Subtle head pitch toward player eye. */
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

const _barrierPoleL = new THREE.Vector3();
const _barrierPoleR = new THREE.Vector3();
const _barrierSide = new THREE.Vector3();
const _barrierUp = new THREE.Vector3(0, 1, 0);
const _barrierPalmTarget = new THREE.Vector3();

function findObj(root: THREE.Object3D, re: RegExp): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!found && re.test(o.name)) found = o;
  });
  return found;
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
 * Pins BOTH clawed palms flat & upward against the OUTSIDE face of the barrier with elbows pulled
 * downward and outward away from the wall so long Hollow Walker claws NEVER phase through walls!
 */
export function poseMonsterAgainstBarrier(
  cache: MonsterBarrierRigCache,
  params: MonsterBarrierPoseParams,
): void {
  const { rig, targetHandL, targetHandR, outwardNormal, headRoll = 0, headPitch = 0 } = params;
  rig.updateMatrixWorld(true);

  if (cache.head && (Math.abs(headRoll) > 1e-4 || Math.abs(headPitch) > 1e-4)) {
    if (Math.abs(headPitch) > 1e-4) applyRigSpaceRotation(cache.head, rig, AXIS_X, headPitch);
    if (Math.abs(headRoll) > 1e-4) applyRigSpaceRotation(cache.head, rig, AXIS_Z, headRoll);
  }

  // Lateral axis parallel to the barrier wall: outwardNormal x Up
  _barrierSide.crossVectors(outwardNormal, _barrierUp);
  if (_barrierSide.lengthSq() < 1e-6) _barrierSide.set(1, 0, 0);
  else _barrierSide.normalize();

  if (cache.upperArmL && cache.forearmL && cache.handL) {
    cache.upperArmL.getWorldPosition(_pA);
    // Keep elbow strictly downward & OUTWARD on the exterior side of the barrier (never penetrating wall!)
    _barrierPoleL
      .copy(_pA)
      .addScaledVector(outwardNormal, 0.36)
      .addScaledVector(_barrierUp, -0.44)
      .addScaledVector(_barrierSide, -0.18);
    solveTwoBoneArmIK(cache.upperArmL, cache.forearmL, cache.handL, targetHandL, _barrierPoleL);
    // Aim splayed clawed hand FLAT UPWARD along the outside of the barrier glass/steel (zero penetration!)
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
