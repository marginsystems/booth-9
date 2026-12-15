import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  alignRigHeadToCar,
  computeWheelRimPoint,
  poseDoctorSeatedBase,
  setupDriverSeating,
  solveTwoBoneArmIK,
  updateDriverSeatingMotion,
} from '../src/render/driver-seating.ts';
import { VEHICLE_SPECS } from '../src/render/vehicle-controller.ts';
import type { VehicleModelId } from '../src/sim/types.ts';
import { VEHICLE_STOP_X } from '../src/sim/vehicle-layout.ts';

function buildArmChain(L1 = 0.28, L2 = 0.26): {
  root: THREE.Group;
  upper: THREE.Bone;
  forearm: THREE.Bone;
  hand: THREE.Bone;
} {
  const root = new THREE.Group();
  const upper = new THREE.Bone();
  upper.name = 'upper';
  upper.position.set(0.18, 0.92, 0.0);
  const forearm = new THREE.Bone();
  forearm.name = 'forearm';
  forearm.position.set(L1, 0, 0); // T-pose outward along +X
  const hand = new THREE.Bone();
  hand.name = 'hand';
  hand.position.set(L2, 0, 0);
  upper.add(forearm);
  forearm.add(hand);
  root.add(upper);
  root.updateMatrixWorld(true);
  return { root, upper, forearm, hand };
}

test('solveTwoBoneArmIK places hand accurately on reachable wheel target with elbow on pole side', () => {
  const { root, upper, forearm, hand } = buildArmChain(0.28, 0.26);
  const target = new THREE.Vector3(0.16, 0.86, 0.36);
  const pole = new THREE.Vector3(0.34, 0.56, 0.0);

  solveTwoBoneArmIK(upper, forearm, hand, target, pole);
  root.updateMatrixWorld(true);

  const shPos = new THREE.Vector3();
  const elPos = new THREE.Vector3();
  const haPos = new THREE.Vector3();
  upper.getWorldPosition(shPos);
  forearm.getWorldPosition(elPos);
  hand.getWorldPosition(haPos);

  assert.ok(haPos.distanceTo(target) < 0.003, `expected hand within 3mm of target, got ${haPos.distanceTo(target)}`);
  // Elbow must bend downward toward the pole (strictly below shoulder Y and target Y!)
  assert.ok(elPos.y < shPos.y - 0.03, `expected elbow below shoulder, elY=${elPos.y}, shY=${shPos.y}`);
  assert.ok(elPos.x > shPos.x, `expected elbow slightly outward (+X) on pole side, elX=${elPos.x}, shX=${shPos.x}`);
});

test('solveTwoBoneArmIK clamps unreachable and near-zero targets cleanly without NaN', () => {
  const { root, upper, forearm, hand } = buildArmChain(0.28, 0.26);
  const pole = new THREE.Vector3(0.32, 0.55, -0.05);

  // Far unreachable target
  solveTwoBoneArmIK(upper, forearm, hand, new THREE.Vector3(0.16, 0.9, 5.0), pole);
  root.updateMatrixWorld(true);
  const farHand = new THREE.Vector3();
  hand.getWorldPosition(farHand);
  assert.ok(Number.isFinite(farHand.x) && Number.isFinite(farHand.y) && Number.isFinite(farHand.z));
  assert.ok(farHand.z > 0.45, 'unreachable forward target should extend arm forward cleanly');

  // Collapsed zero-distance target at shoulder origin
  const shPos = new THREE.Vector3();
  upper.getWorldPosition(shPos);
  solveTwoBoneArmIK(upper, forearm, hand, shPos.clone(), pole);
  root.updateMatrixWorld(true);
  const closeHand = new THREE.Vector3();
  hand.getWorldPosition(closeHand);
  assert.ok(Number.isFinite(closeHand.x) && Number.isFinite(closeHand.y) && Number.isFinite(closeHand.z));
});

test('alignRigHeadToCar aligns X, Y, and Z accurately even with an offset head bone', () => {
  const carRoot = new THREE.Group();
  carRoot.rotation.y = -Math.PI / 2;
  const rig = new THREE.Group();
  rig.scale.setScalar(0.85);
  const head = new THREE.Object3D();
  head.position.set(-0.065, 1.46, -0.14);
  const crown = new THREE.Object3D();
  crown.position.set(-0.075, 1.70, -0.04);
  rig.add(head, crown);
  carRoot.add(rig);

  alignRigHeadToCar(rig, 0.40, 1.19, 0.02, head, 0.06, crown);
  carRoot.updateMatrixWorld(true);

  const headInCar = carRoot.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
  const crownInCar = carRoot.worldToLocal(crown.getWorldPosition(new THREE.Vector3()));
  assert.ok(Math.abs(headInCar.x - 0.40) < 1e-4, `head X should align to 0.40, got ${headInCar.x}`);
  assert.ok(Math.abs(headInCar.z - 0.02) < 1e-4, `head Z should align to 0.02, got ${headInCar.z}`);
  assert.ok(
    Math.abs(crownInCar.y + 0.06 * 0.85 - 1.19) < 1e-4,
    `crown top Y should align to 1.19, got ${crownInCar.y + 0.06 * 0.85}`,
  );
});

test('poseDoctorSeatedBase and setupDriverSeating seat Mixamo-style rig with feet down, hands on wheel, and zero drift', () => {
  const carRoot = new THREE.Group();
  carRoot.rotation.y = -Math.PI / 2;
  const rig = new THREE.Group();
  rig.scale.setScalar(0.84);

  // Build synthetic tilted Mixamo-like rest skeleton matching doctor_visitor.glb bone names
  const hips = new THREE.Bone();
  hips.name = 'mixamorigHips_65';
  hips.position.set(0, 0.86, 0);
  hips.rotation.set(-0.12, 0.08, 0.08);
  const spine = new THREE.Bone();
  spine.name = 'mixamorigSpine_54';
  spine.position.set(0, 0.12, 0);
  const spine1 = new THREE.Bone();
  spine1.name = 'mixamorigSpine1_53';
  spine1.position.set(0, 0.14, 0);
  const spine2 = new THREE.Bone();
  spine2.name = 'mixamorigSpine2_52';
  spine2.position.set(0, 0.15, 0);
  const neck = new THREE.Bone();
  neck.name = 'mixamorigNeck_2';
  neck.position.set(0, 0.16, 0);
  const head = new THREE.Bone();
  head.name = 'mixamorigHead_1';
  head.position.set(0, 0.07, 0);
  const crown = new THREE.Object3D();
  crown.name = 'mixamorigHeadTop_End_0';
  crown.position.set(0, 0.24, 0.06);

  const lSh = new THREE.Bone(); lSh.name = 'mixamorigLeftShoulder_26'; lSh.position.set(0.06, 0.13, 0);
  const lArm = new THREE.Bone(); lArm.name = 'mixamorigLeftArm_25'; lArm.position.set(0.13, 0, 0);
  const lFore = new THREE.Bone(); lFore.name = 'mixamorigLeftForeArm_24'; lFore.position.set(0.28, 0, 0);
  const lHand = new THREE.Bone(); lHand.name = 'mixamorigLeftHand_23'; lHand.position.set(0.26, 0, 0);

  const rSh = new THREE.Bone(); rSh.name = 'mixamorigRightShoulder_51'; rSh.position.set(-0.06, 0.13, 0);
  const rArm = new THREE.Bone(); rArm.name = 'mixamorigRightArm_50'; rArm.position.set(-0.13, 0, 0);
  const rFore = new THREE.Bone(); rFore.name = 'mixamorigRightForeArm_49'; rFore.position.set(-0.28, 0, 0);
  const rHand = new THREE.Bone(); rHand.name = 'mixamorigRightHand_48'; rHand.position.set(-0.26, 0, 0);

  const lThigh = new THREE.Bone(); lThigh.name = 'mixamorigLeftUpLeg_59'; lThigh.position.set(0.09, -0.06, 0);
  const lShin = new THREE.Bone(); lShin.name = 'mixamorigLeftLeg_58'; lShin.position.set(0, -0.40, 0);
  const lFoot = new THREE.Bone(); lFoot.name = 'mixamorigLeftFoot_57'; lFoot.position.set(0, -0.38, 0);

  const rThigh = new THREE.Bone(); rThigh.name = 'mixamorigRightUpLeg_64'; rThigh.position.set(-0.09, -0.06, 0);
  const rShin = new THREE.Bone(); rShin.name = 'mixamorigRightLeg_63'; rShin.position.set(0, -0.40, 0);
  const rFoot = new THREE.Bone(); rFoot.name = 'mixamorigRightFoot_62'; rFoot.position.set(0, -0.38, 0);

  rig.add(hips);
  hips.add(spine, lThigh, rThigh);
  spine.add(spine1);
  spine1.add(spine2);
  spine2.add(neck, lSh, rSh);
  neck.add(head);
  head.add(crown);
  lSh.add(lArm); lArm.add(lFore); lFore.add(lHand);
  rSh.add(rArm); rArm.add(rFore); rFore.add(rHand);
  lThigh.add(lShin); lShin.add(lFoot);
  rThigh.add(rShin); rShin.add(rFoot);
  carRoot.add(rig);

  // Sanity-check standalone poseDoctorSeatedBase before setupDriverSeating
  poseDoctorSeatedBase(rig, 0.20);
  const wheel = VEHICLE_SPECS.sedan.wheel;
  const ctrl = setupDriverSeating({
    carRoot,
    rig,
    cast: 'doctor',
    isMimic: true,
    gripStyle: 'mimic_rigid',
    driverX: VEHICLE_SPECS.sedan.driverX,
    seatZ: VEHICLE_SPECS.sedan.seatZ,
    targetHeadTopY: VEHICLE_SPECS.sedan.targetHeadTopY,
    seatBackRecline: VEHICLE_SPECS.sedan.seatBackRecline,
    wheel,
    headRef: head,
    crownHeightRef: crown,
    crownOffset: 0.06,
    isAnimated: false,
  });

  // Advance 90 frames in stopped phase to prove zero quaternion drift/accumulation
  for (let i = 0; i < 90; i++) {
    updateDriverSeatingMotion(ctrl, { time: i * 0.05, dt: 0.05, carPhase: 'stopped', floodlightOn: false });
  }
  carRoot.updateMatrixWorld(true);

  const inCar = (obj: THREE.Object3D) => carRoot.worldToLocal(obj.getWorldPosition(new THREE.Vector3()));
  const hipsP = inCar(hips);
  const headP = inCar(head);
  const lKneeP = inCar(lShin);
  const lFootP = inCar(lFoot);
  const lHandP = inCar(lHand);
  const rHandP = inCar(rHand);

  // Legs forward on seat cushion, feet strictly downward in footwell (never pointing up into dashboard!)
  assert.ok(lKneeP.z > hipsP.z + 0.25, `knee should extend forward of hips, kneeZ=${lKneeP.z}, hipsZ=${hipsP.z}`);
  assert.ok(lFootP.y < lKneeP.y - 0.20, `foot must drop below knee, footY=${lFootP.y}, kneeY=${lKneeP.y}`);
  // Head remains upright above hips with zero runaway accumulation
  assert.ok(headP.y > hipsP.y + 0.42, `head must remain upright above hips after 90 ticks, headY=${headP.y}, hipsY=${hipsP.y}`);
  // Both hands sit forward on the native steering wheel rim (never behind the torso!)
  assert.ok(lHandP.z > headP.z + 0.25, `left hand must reach forward to wheel, handZ=${lHandP.z}, headZ=${headP.z}`);
  assert.ok(rHandP.z > headP.z + 0.25, `right hand must reach forward to wheel, handZ=${rHandP.z}, headZ=${headP.z}`);

  const rimL = carRoot.worldToLocal(computeWheelRimPoint(carRoot, wheel, 1.22, new THREE.Vector3()));
  const rimR = carRoot.worldToLocal(computeWheelRimPoint(carRoot, wheel, -1.22, new THREE.Vector3()));
  assert.ok(lHandP.distanceTo(rimL) < 0.015, `left hand should grip wheel rim, err=${lHandP.distanceTo(rimL)}`);
  assert.ok(rHandP.distanceTo(rimR) < 0.015, `right hand should grip wheel rim, err=${rHandP.distanceTo(rimR)}`);
});

test('All 10 vehicles keep VEHICLE_STOP_X parity, roof headroom >= 14cm, wheel forward of seatZ, and taxi backZ=-0.86', () => {
  const ids = Object.keys(VEHICLE_SPECS) as VehicleModelId[];
  assert.equal(ids.length, 10);
  for (const id of ids) {
    const spec = VEHICLE_SPECS[id];
    assert.equal(
      VEHICLE_STOP_X[id],
      spec.stopX,
      `VEHICLE_STOP_X[${id}] (${VEHICLE_STOP_X[id]}) must equal VEHICLE_SPECS[${id}].stopX (${spec.stopX})`,
    );
    const headroom = spec.roofY - spec.targetHeadTopY;
    assert.ok(headroom >= 0.139, `${id} headroom ${headroom.toFixed(3)}m must be >= 0.14m`);
    const wheelReachZ = spec.wheel.pos[2] - spec.seatZ;
    assert.ok(
      wheelReachZ >= 0.30 && wheelReachZ <= 0.44,
      `${id} wheelZ-seatZ (${wheelReachZ.toFixed(3)}m) must sit in natural reach range`,
    );
    assert.ok(spec.driverX > 0.30, `${id} US left-hand driverX must be on +X booth side`);
  }
  assert.equal(VEHICLE_SPECS.taxi.backZ, -0.86, 'taxi backZ must match calibrated rear bench backrest (-0.86)');
});
