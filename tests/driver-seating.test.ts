import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  alignRigHeadToCar,
  cacheMonsterBarrierBones,
  computeWheelRimPoint,
  poseCrouchedStowawayRig,
  poseDoctorSeatedBase,
  poseMonsterAgainstBarrier,
  setupDriverSeating,
  solveTwoBoneArmIK,
  updateDriverSeatingMotion,
} from '../src/render/driver-seating.ts';
import {
  AXIS_X,
  AXIS_Y,
  AXIS_Z,
  applyRigSpaceRotation,
} from '../src/render/ik-utils.ts';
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

function buildHollowWalkerSkeleton(): { rig: THREE.Group; bones: THREE.Object3D[] } {
  const rig = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'mixamorig:Hips'; hips.position.set(0, 0.96, 0);
  const spine = new THREE.Bone(); spine.name = 'mixamorig:Spine'; spine.position.set(0, 0.14, 0);
  const spine1 = new THREE.Bone(); spine1.name = 'mixamorig:Spine1'; spine1.position.set(0, 0.16, 0);
  const spine2 = new THREE.Bone(); spine2.name = 'mixamorig:Spine2'; spine2.position.set(0, 0.18, 0);
  const neck = new THREE.Bone(); neck.name = 'mixamorig:Neck'; neck.position.set(0, 0.18, 0);
  const head = new THREE.Bone(); head.name = 'mixamorig:Head'; head.position.set(0, 0.08, 0);

  // Lanky Hollow Walker arm + claw lengths (~0.46 m upper, 0.46 m forearm, 0.30 m claws!)
  const lSh = new THREE.Bone(); lSh.name = 'mixamorig:LeftShoulder'; lSh.position.set(0.06, 0.14, 0);
  const lArm = new THREE.Bone(); lArm.name = 'mixamorig:LeftArm'; lArm.position.set(0.14, 0, 0);
  const lFore = new THREE.Bone(); lFore.name = 'mixamorig:LeftForeArm'; lFore.position.set(0.46, 0, 0);
  const lHand = new THREE.Bone(); lHand.name = 'mixamorig:LeftHand'; lHand.position.set(0.46, 0, 0);
  const lMid1 = new THREE.Bone(); lMid1.name = 'mixamorig:LeftHandMiddle1'; lMid1.position.set(0.10, 0, 0);
  const lMid4 = new THREE.Bone(); lMid4.name = 'mixamorig:LeftHandMiddle4'; lMid4.position.set(0.20, 0, 0);

  const rSh = new THREE.Bone(); rSh.name = 'mixamorig:RightShoulder'; rSh.position.set(-0.06, 0.14, 0);
  const rArm = new THREE.Bone(); rArm.name = 'mixamorig:RightArm'; rArm.position.set(-0.14, 0, 0);
  const rFore = new THREE.Bone(); rFore.name = 'mixamorig:RightForeArm'; rFore.position.set(-0.46, 0, 0);
  const rHand = new THREE.Bone(); rHand.name = 'mixamorig:RightHand'; rHand.position.set(-0.46, 0, 0);
  const rMid1 = new THREE.Bone(); rMid1.name = 'mixamorig:RightHandMiddle1'; rMid1.position.set(-0.10, 0, 0);
  const rMid4 = new THREE.Bone(); rMid4.name = 'mixamorig:RightHandMiddle4'; rMid4.position.set(-0.20, 0, 0);

  const lThigh = new THREE.Bone(); lThigh.name = 'mixamorig:LeftUpLeg'; lThigh.position.set(0.10, -0.06, 0);
  const lShin = new THREE.Bone(); lShin.name = 'mixamorig:LeftLeg'; lShin.position.set(0, -0.46, 0);
  const lFoot = new THREE.Bone(); lFoot.name = 'mixamorig:LeftFoot'; lFoot.position.set(0, -0.46, 0);

  const rThigh = new THREE.Bone(); rThigh.name = 'mixamorig:RightUpLeg'; rThigh.position.set(-0.10, -0.06, 0);
  const rShin = new THREE.Bone(); rShin.name = 'mixamorig:RightLeg'; rShin.position.set(0, -0.46, 0);
  const rFoot = new THREE.Bone(); rFoot.name = 'mixamorig:RightFoot'; rFoot.position.set(0, -0.46, 0);

  rig.add(hips);
  hips.add(spine, lThigh, rThigh);
  spine.add(spine1);
  spine1.add(spine2);
  spine2.add(neck, lSh, rSh);
  neck.add(head);
  lSh.add(lArm); lArm.add(lFore); lFore.add(lHand); lHand.add(lMid1); lMid1.add(lMid4);
  rSh.add(rArm); rArm.add(rFore); rFore.add(rHand); rHand.add(rMid1); rMid1.add(rMid4);
  lThigh.add(lShin); lShin.add(lFoot);
  rThigh.add(rShin); rShin.add(rFoot);

  const bones: THREE.Object3D[] = [
    hips, spine, spine1, spine2, neck, head,
    lSh, lArm, lFore, lHand, lMid1, lMid4,
    rSh, rArm, rFore, rHand, rMid1, rMid4,
    lThigh, lShin, lFoot, rThigh, rShin, rFoot,
  ];
  rig.updateMatrixWorld(true);
  return { rig, bones };
}

test('poseCrouchedStowawayRig tucks every Hollow Walker limb & claw within |x| <= 0.25m', () => {
  const { rig, bones } = buildHollowWalkerSkeleton();
  rig.scale.setScalar(0.66);
  poseCrouchedStowawayRig(rig);
  rig.updateMatrixWorld(true);

  const p = new THREE.Vector3();
  let maxAbsX = 0;
  for (const b of bones) {
    b.getWorldPosition(p);
    maxAbsX = Math.max(maxAbsX, Math.abs(p.x));
    assert.ok(
      Math.abs(p.x) <= 0.25,
      `bone ${b.name} exceeded lateral cabin tuck |x| <= 0.25m: x=${p.x.toFixed(3)}`,
    );
  }
  assert.ok(maxAbsX > 0.05 && maxAbsX <= 0.25, `unexpected crouched width: ${maxAbsX.toFixed(3)}`);
});

test('poseMonsterAgainstBarrier keeps all arm & claw bones strictly outside Rear, Front, and Side barriers', () => {
  const p = new THREE.Vector3();

  // 1. Rear Steel Door (barrier plane z = 1.04, outward normal +Z)
  {
    const { rig, bones } = buildHollowWalkerSkeleton();
    const cache = cacheMonsterBarrierBones(rig);
    rig.position.set(0.02, 0.28, 1.72);
    rig.rotation.y = Math.PI;
    poseMonsterAgainstBarrier(cache, {
      rig,
      targetHandL: new THREE.Vector3(-0.24, 1.52, 1.20),
      targetHandR: new THREE.Vector3(0.24, 1.56, 1.20),
      outwardNormal: new THREE.Vector3(0, 0, 1),
    });
    for (const b of bones) {
      b.getWorldPosition(p);
      assert.ok(p.z >= 1.10, `rear door penetration by ${b.name}: z=${p.z.toFixed(3)} (barrier z=1.04)`);
    }
  }

  // 2. Front Service Window (barrier plane z = -0.95, outward normal -Z)
  {
    const { rig, bones } = buildHollowWalkerSkeleton();
    const cache = cacheMonsterBarrierBones(rig);
    rig.position.set(0.02, 0.16, -1.64);
    rig.rotation.y = 0;
    poseMonsterAgainstBarrier(cache, {
      rig,
      targetHandL: new THREE.Vector3(0.32, 1.48, -1.11),
      targetHandR: new THREE.Vector3(-0.32, 1.44, -1.11),
      outwardNormal: new THREE.Vector3(0, 0, -1),
    });
    for (const b of bones) {
      b.getWorldPosition(p);
      assert.ok(p.z <= -1.00, `front glass penetration by ${b.name}: z=${p.z.toFixed(3)} (barrier z=-0.95)`);
    }
  }

  // 3. Left Side Window (barrier plane x = -1.20, outward normal -X)
  {
    const { rig, bones } = buildHollowWalkerSkeleton();
    const cache = cacheMonsterBarrierBones(rig);
    rig.position.set(-1.88, 0.18, -0.34);
    rig.rotation.y = Math.PI / 2;
    poseMonsterAgainstBarrier(cache, {
      rig,
      targetHandL: new THREE.Vector3(-1.36, 1.48, -0.56),
      targetHandR: new THREE.Vector3(-1.36, 1.50, -0.12),
      outwardNormal: new THREE.Vector3(-1, 0, 0),
    });
    for (const b of bones) {
      b.getWorldPosition(p);
      assert.ok(p.x <= -1.25, `left side glass penetration by ${b.name}: x=${p.x.toFixed(3)} (barrier x=-1.20)`);
    }
  }

  // 4. Right Side Window (barrier plane x = +1.20, outward normal +X)
  {
    const { rig, bones } = buildHollowWalkerSkeleton();
    const cache = cacheMonsterBarrierBones(rig);
    rig.position.set(1.88, 0.18, -0.34);
    rig.rotation.y = -Math.PI / 2;
    poseMonsterAgainstBarrier(cache, {
      rig,
      targetHandL: new THREE.Vector3(1.36, 1.48, -0.12),
      targetHandR: new THREE.Vector3(1.36, 1.50, -0.56),
      outwardNormal: new THREE.Vector3(1, 0, 0),
    });
    for (const b of bones) {
      b.getWorldPosition(p);
      assert.ok(p.x >= 1.25, `right side glass penetration by ${b.name}: x=${p.x.toFixed(3)} (barrier x=+1.20)`);
    }
  }
});

test('computeWheelRimPoint and updateDriverSeatingMotion avoid full-subtree updateMatrixWorld(true) cascades', () => {
  const carRoot = new THREE.Group();
  carRoot.position.set(0.12, 0.02, -2.55);
  carRoot.rotation.y = -Math.PI / 2;

  const rig = new THREE.Group();
  rig.scale.setScalar(0.85);

  const hips = new THREE.Bone(); hips.name = 'DEF-spine'; hips.position.set(0, 0.85, 0);
  const spineLower = new THREE.Bone(); spineLower.name = 'DEF-spine.001'; spineLower.position.set(0, 0.12, 0);
  const spineMid = new THREE.Bone(); spineMid.name = 'DEF-spine.002'; spineMid.position.set(0, 0.14, 0);
  const spineUpper = new THREE.Bone(); spineUpper.name = 'DEF-spine.003'; spineUpper.position.set(0, 0.15, 0);
  const neck = new THREE.Bone(); neck.name = 'DEF-neck'; neck.position.set(0, 0.16, 0);
  const head = new THREE.Bone(); head.name = 'DEF-head'; head.position.set(0, 0.08, 0);

  const lSh = new THREE.Bone(); lSh.name = 'DEF-shoulder.L'; lSh.position.set(0.06, 0.13, 0);
  const lArm = new THREE.Bone(); lArm.name = 'DEF-upper_arm.L'; lArm.position.set(0.13, 0, 0);
  const lFore = new THREE.Bone(); lFore.name = 'DEF-forearm.L'; lFore.position.set(0.28, 0, 0);
  const lHand = new THREE.Bone(); lHand.name = 'DEF-hand.L'; lHand.position.set(0.26, 0, 0);
  const lFinger = new THREE.Bone(); lFinger.name = 'DEF-f_index.01.L'; lFinger.position.set(0.08, 0, 0);

  const rSh = new THREE.Bone(); rSh.name = 'DEF-shoulder.R'; rSh.position.set(-0.06, 0.13, 0);
  const rArm = new THREE.Bone(); rArm.name = 'DEF-upper_arm.R'; rArm.position.set(-0.13, 0, 0);
  const rFore = new THREE.Bone(); rFore.name = 'DEF-forearm.R'; rFore.position.set(-0.28, 0, 0);
  const rHand = new THREE.Bone(); rHand.name = 'DEF-hand.R'; rHand.position.set(-0.26, 0, 0);

  rig.add(hips);
  hips.add(spineLower);
  spineLower.add(spineMid);
  spineMid.add(spineUpper);
  spineUpper.add(neck, lSh, rSh);
  neck.add(head);
  lSh.add(lArm); lArm.add(lFore); lFore.add(lHand); lHand.add(lFinger);
  rSh.add(rArm); rArm.add(rFore); rFore.add(rHand);
  carRoot.add(rig);

  const spec = VEHICLE_SPECS.sedan;
  const ctrl = setupDriverSeating({
    carRoot,
    rig,
    cast: 'man',
    isMimic: false,
    gripStyle: 'relaxed_10_2',
    driverX: spec.driverX,
    seatZ: spec.seatZ,
    targetHeadTopY: spec.targetHeadTopY,
    seatBackRecline: spec.seatBackRecline,
    wheel: spec.wheel,
    headRef: head,
    crownOffset: 0.165,
    isAnimated: true,
  });

  let subtreeWalks = 0;
  let fingerUpdates = 0;
  const origCarUpdate = carRoot.updateMatrixWorld.bind(carRoot);
  carRoot.updateMatrixWorld = (force?: boolean) => {
    subtreeWalks++;
    origCarUpdate(force);
  };
  const origRigUpdate = rig.updateMatrixWorld.bind(rig);
  rig.updateMatrixWorld = (force?: boolean) => {
    subtreeWalks++;
    origRigUpdate(force);
  };
  const origFingerWorld = lFinger.updateWorldMatrix.bind(lFinger);
  lFinger.updateWorldMatrix = (updateParents: boolean, updateChildren: boolean) => {
    fingerUpdates++;
    origFingerWorld(updateParents, updateChildren);
  };

  const outRim = new THREE.Vector3();
  computeWheelRimPoint(carRoot, spec.wheel, 1.30, outRim);
  updateDriverSeatingMotion(ctrl, { time: 1.25, dt: 0.016, carPhase: 'stopped', floodlightOn: false });

  assert.equal(subtreeWalks, 0, 'per-frame driver seating and rim lookup must not call updateMatrixWorld(true)');
  assert.equal(fingerUpdates, 0, 'per-frame arm IK must not recurse into distal finger bones');

  // Verify hand positions still accurately reach the steering wheel rim
  const rimL = computeWheelRimPoint(carRoot, spec.wheel, 1.30 + Math.sin(1.25 * 0.7) * 0.012, new THREE.Vector3());
  const rimR = computeWheelRimPoint(carRoot, spec.wheel, -1.42 + Math.sin(1.25 * 0.7) * 0.012, new THREE.Vector3());
  const handPosL = lHand.getWorldPosition(new THREE.Vector3());
  const handPosR = rHand.getWorldPosition(new THREE.Vector3());
  assert.ok(handPosL.distanceTo(rimL) < 0.01, `left hand IK error too high: ${handPosL.distanceTo(rimL)}`);
  assert.ok(handPosR.distanceTo(rimR) < 0.01, `right hand IK error too high: ${handPosR.distanceTo(rimR)}`);
});

function makeSpineTestRig() {
  const carRoot = new THREE.Group();
  carRoot.position.set(0.12, 0.02, -2.55);
  carRoot.rotation.y = -Math.PI / 2;
  const rig = new THREE.Group();
  rig.scale.setScalar(0.85);
  const hips = new THREE.Bone(); hips.name = 'DEF-spine'; hips.position.set(0, 0.85, 0);
  const spineLower = new THREE.Bone(); spineLower.name = 'DEF-spine.001'; spineLower.position.set(0, 0.12, 0);
  const spineMid = new THREE.Bone(); spineMid.name = 'DEF-spine.002'; spineMid.position.set(0, 0.14, 0);
  const spineUpper = new THREE.Bone(); spineUpper.name = 'DEF-spine.003'; spineUpper.position.set(0, 0.15, 0);
  const neck = new THREE.Bone(); neck.name = 'DEF-neck'; neck.position.set(0, 0.16, 0);
  const head = new THREE.Bone(); head.name = 'DEF-head'; head.position.set(0, 0.08, 0);
  hips.rotation.set(0.05, -0.04, 0.02);
  spineLower.rotation.set(-0.08, 0.03, 0.01);
  spineMid.rotation.set(0.04, -0.02, 0.03);
  spineUpper.rotation.set(-0.05, 0.06, -0.02);
  neck.rotation.set(0.10, -0.03, 0.02);
  head.rotation.set(-0.14, 0.16, -0.01);
  rig.add(hips);
  hips.add(spineLower);
  spineLower.add(spineMid);
  spineMid.add(spineUpper);
  spineUpper.add(neck);
  neck.add(head);
  carRoot.add(rig);
  return { carRoot, rig, bones: [spineLower, spineMid, spineUpper, neck, head] as const };
}

test('updateDriverSeatingMotion matches original sequential recline -> torso turn -> gaze quaternions exactly', () => {
  for (const scenario of [
    { isMimic: false, floodlightOn: false, time: 1.75 },
    { isMimic: true, floodlightOn: true, time: 2.35 },
  ]) {
    const opt = makeSpineTestRig();
    const ref = makeSpineTestRig();
    const spec = VEHICLE_SPECS.sedan;
    const ctrl = setupDriverSeating({
      carRoot: opt.carRoot,
      rig: opt.rig,
      cast: 'man',
      isMimic: scenario.isMimic,
      gripStyle: 'relaxed_10_2',
      driverX: spec.driverX,
      seatZ: spec.seatZ,
      targetHeadTopY: spec.targetHeadTopY,
      seatBackRecline: spec.seatBackRecline,
      wheel: spec.wheel,
      headRef: opt.bones[4],
      crownOffset: 0.165,
      isAnimated: true,
    });
    // Align ref rig root identically and capture same base quaternions
    ref.rig.position.copy(opt.rig.position);
    ref.rig.quaternion.copy(opt.rig.quaternion);
    ref.rig.scale.copy(opt.rig.scale);
    const refBase = ref.bones.map((b) => b.quaternion.clone());

    ctrl.turnBlend = 0.85;
    const dt = 0.016;
    const expectedTb = ctrl.turnBlend + (1.0 - ctrl.turnBlend) * Math.min(1, Math.max(0.02, dt * 3.2));
    updateDriverSeatingMotion(ctrl, {
      time: scenario.time,
      dt,
      carPhase: 'stopped',
      floodlightOn: scenario.floodlightOn,
    });
    opt.carRoot.updateMatrixWorld(true);

    // Apply exact original sequential order to ref: recline -> torso turn -> gaze
    for (let i = 0; i < ref.bones.length; i++) ref.bones[i].quaternion.copy(refBase[i]);
    ref.rig.updateMatrixWorld(true);
    const totalBack = Math.max(0.06, spec.seatBackRecline);
    const breathPitch = Math.sin(scenario.time * 1.45) * (scenario.isMimic ? 0.002 : 0.014);
    const [rLow, rMid, rUp, rNeck, rHead] = ref.bones;

    applyRigSpaceRotation(rLow, ref.rig, AXIS_X, -(totalBack * 0.14));
    applyRigSpaceRotation(rMid, ref.rig, AXIS_X, -(totalBack * 0.18) + breathPitch);
    applyRigSpaceRotation(rUp, ref.rig, AXIS_X, -(totalBack * 0.24) + breathPitch * 0.5);
    applyRigSpaceRotation(rNeck, ref.rig, AXIS_X, totalBack * 0.34 + 0.06);
    applyRigSpaceRotation(rHead, ref.rig, AXIS_X, totalBack * 0.30 + 0.11);

    const torsoYaw = expectedTb * (scenario.isMimic ? 0.09 : 0.16);
    const torsoLean = expectedTb * (scenario.isMimic ? 0.01 : -0.035);
    applyRigSpaceRotation(rMid, ref.rig, AXIS_Y, torsoYaw * 0.45);
    applyRigSpaceRotation(rUp, ref.rig, AXIS_Y, torsoYaw * 0.55);
    applyRigSpaceRotation(rUp, ref.rig, AXIS_Z, torsoLean);

    if (scenario.isMimic && scenario.floodlightOn) {
      const twitchYaw = 0.74 + Math.sin(scenario.time * 17.5) * 0.04;
      const twitchRoll = 0.28 + Math.sin(scenario.time * 23.0) * 0.07;
      applyRigSpaceRotation(rNeck, ref.rig, AXIS_Y, twitchYaw * 0.38);
      applyRigSpaceRotation(rNeck, ref.rig, AXIS_Z, twitchRoll * 0.35);
      applyRigSpaceRotation(rHead, ref.rig, AXIS_Y, twitchYaw * 0.62);
      applyRigSpaceRotation(rHead, ref.rig, AXIS_X, -0.05);
      applyRigSpaceRotation(rHead, ref.rig, AXIS_Z, twitchRoll * 0.65);
    } else {
      const yaw =
        THREE.MathUtils.lerp(-0.08, 0.72, expectedTb) +
        expectedTb * Math.sin(scenario.time * 0.85) * (scenario.isMimic ? 0.025 : 0.065);
      const microPitch = expectedTb * (0.04 + Math.sin(scenario.time * 0.65) * (scenario.isMimic ? 0.01 : 0.03));
      const microRoll = expectedTb * Math.sin(scenario.time * 0.52) * (scenario.isMimic ? 0.015 : 0.025);
      applyRigSpaceRotation(rNeck, ref.rig, AXIS_Y, yaw * 0.40);
      applyRigSpaceRotation(rNeck, ref.rig, AXIS_X, microPitch * 0.35);
      applyRigSpaceRotation(rNeck, ref.rig, AXIS_Z, microRoll * 0.40);
      applyRigSpaceRotation(rHead, ref.rig, AXIS_Y, yaw * 0.60);
      applyRigSpaceRotation(rHead, ref.rig, AXIS_X, microPitch * 0.65);
      applyRigSpaceRotation(rHead, ref.rig, AXIS_Z, microRoll * 0.60);
    }
    ref.carRoot.updateMatrixWorld(true);

    const qOpt = new THREE.Quaternion();
    const qRef = new THREE.Quaternion();
    for (let i = 0; i < opt.bones.length; i++) {
      opt.bones[i].getWorldQuaternion(qOpt);
      ref.bones[i].getWorldQuaternion(qRef);
      const angErr = qOpt.angleTo(qRef);
      assert.ok(
        angErr < 1e-5,
        `${opt.bones[i].name} (mimic=${scenario.isMimic}) world quat differed from sequential order by ${angErr} rad`,
      );
    }
  }
});
