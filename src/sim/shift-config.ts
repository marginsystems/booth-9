import { REMIX } from '../remix.config.ts';

/**
 * Centralized gameplay tuning constants for ShiftSim (pure sim layer, zero DOM/Three.js).
 * The values that are fun to change live in src/remix.config.ts.
 */
export const SHIFT_CONFIG = {
  maxStepDt: 0.05,
  minStepDt: 0.001,
  initialCarDelaySec: REMIX.cars.firstCarDelaySec,
  departCarDelaySec: REMIX.cars.afterGateDelaySec,
  reverseCarDelaySec: REMIX.cars.afterDenyDelaySec,
  retreatCarDelaySec: REMIX.cars.afterAttackDelaySec,
  carSpawnX: 34.0,
  carIdleX: 36.0,
  carApproachSpeed: 10.5,
  carApproachTopSpeed: REMIX.cars.arriveSpeed,
  carDepartTopSpeed: REMIX.cars.leaveSpeed,
  carReverseTopSpeed: REMIX.cars.reverseSpeed,

  // Guided first shift: Car #1 is already rolling in, and Dispatch's briefing plays once it is judged.
  guidedFirstCarDelaySec: 0.3,
  guidedFirstCarSpawnX: 24.0,
  guidedBriefingHoldSec: 11.0,
  carDepartExitX: -34.0,
  carGateCloseX: -6.0,
  carReverseExitX: 34.0,

  shutterCloseRate: REMIX.booth.shutterCloseSpeed,
  shutterOpenRate: REMIX.booth.shutterOpenSpeed,
  shutterBlockThreshold: 0.72,
  shutterBatteryDrainPerSec: REMIX.booth.shutterBatteryPerSec,
  shutterMinBattery: 2,

  gateOpenAngleRad: 1.3,
  gateActuationRate: 1.85,

  floodHeatRisePerSec: REMIX.booth.floodlightHeatPerSec,
  floodHeatCoolPerSec: REMIX.booth.floodlightCoolPerSec,
  floodRecoverHeat: 0.4,
  floodBatteryDrainPerSec: REMIX.booth.floodlightBatteryPerSec,

  magLockHeatRisePerSec: REMIX.booth.magLockHeatPerSec,
  magLockHeatCoolPerSec: REMIX.booth.magLockCoolPerSec,
  magLockRecoverHeat: 0.45,
  magLockBatteryDrainPerSec: REMIX.booth.magLockBatteryPerSec,

  breakerHoldDurationSec: REMIX.booth.breakerHoldSec,
  breakerHoldDecayPerSec: 2.2,

  batteryRechargePerSec: REMIX.booth.batteryRechargePerSec,
  batteryDepletedCutoff: 0.1,
  batteryActionMin: 1,

  jumpscareDurationSec: REMIX.monsters.jumpscareSec,
  jumpscareStrobeSec: 0.22,
  jumpscareSignalLossSec: 0.38,
  lightningDoubleDelaySec: 0.14,
  lightningDoublePeak: 0.68,
  denyLampDurationSec: 3.2,
  lightningMinSec: REMIX.look.lightningMinSec,
  lightningExtraSec: REMIX.look.lightningExtraSec,
  deadAirTwistSlots: REMIX.monsters.surpriseAfterCar as readonly number[],

  nightmare: {
    batteryDrainMult: REMIX.nightmare.batteryDrain,
    breachTimeMult: REMIX.nightmare.attackTime,
    patienceMult: REMIX.nightmare.patience,
    deadAirTwistSlots: REMIX.nightmare.surpriseAfterCar as readonly number[],
  },

  breach: {
    frontScratchSec: REMIX.monsters.frontScratchSec,
    frontLungeSec: REMIX.monsters.frontLungeSec,
    rearExitingSec: REMIX.monsters.rearExitSec,
    rearStalkingSec: REMIX.monsters.rearWalkSec,
    rearPoundingSec: REMIX.monsters.rearPoundSec,
    rearDecoyStalkingSec: 3.8,
    dualExitingSec: 3.4,
    dualStalkingSec: 4.8,
    retreatRearFrontSec: 2.6,
    retreatSideSec: 2.4,
    twistRearIntruderSec: 5.4,
    twistSideKnockerSec: REMIX.monsters.sideKnockSec,
    twistBlackoutStalkSec: 6.8,
    twistFalseHeadlightsSec: 3.5,
  },
} as const;
