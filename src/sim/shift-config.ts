/**
 * Centralized gameplay tuning constants for ShiftSim (pure sim layer, zero DOM/Three.js).
 */
export const SHIFT_CONFIG = {
  maxStepDt: 0.05,
  minStepDt: 0.001,
  initialCarDelaySec: 4.2,
  departCarDelaySec: 3.2,
  reverseCarDelaySec: 3.0,
  retreatCarDelaySec: 2.6,
  carSpawnX: 34.0,
  carIdleX: 36.0,
  carApproachSpeed: 10.5,

  // Guided first shift: Car #1 is already rolling in, and Dispatch's briefing plays once it is judged.
  guidedFirstCarDelaySec: 0.3,
  guidedFirstCarSpawnX: 24.0,
  guidedBriefingHoldSec: 11.0,
  carDepartExitX: -34.0,
  carGateCloseX: -6.0,
  carReverseExitX: 34.0,

  shutterCloseRate: 5.2,
  shutterOpenRate: 1.9,
  shutterBlockThreshold: 0.72,
  shutterBatteryDrainPerSec: 5.8,
  shutterMinBattery: 2,

  gateOpenAngleRad: 1.3,
  gateActuationRate: 1.85,

  floodHeatRisePerSec: 0.16,
  floodHeatCoolPerSec: 0.19,
  floodRecoverHeat: 0.4,
  floodBatteryDrainPerSec: 2.4,

  magLockHeatRisePerSec: 0.072,
  magLockHeatCoolPerSec: 0.085,
  magLockRecoverHeat: 0.45,
  magLockBatteryDrainPerSec: 2.8,

  breakerHoldDurationSec: 1.6,
  breakerHoldDecayPerSec: 2.2,

  batteryRechargePerSec: 4.8,
  batteryDepletedCutoff: 0.1,
  batteryActionMin: 1,

  jumpscareDurationSec: 1.65,
  jumpscareStrobeSec: 0.22,
  jumpscareSignalLossSec: 0.38,
  lightningDoubleDelaySec: 0.14,
  lightningDoublePeak: 0.68,
  denyLampDurationSec: 3.2,

  nightmare: {
    batteryDrainMult: 1.35,
    breachTimeMult: 0.78,
    patienceMult: 0.80,
    deadAirTwistSlots: [1, 2, 4, 6] as readonly number[],
    scoreMult: 1.5,
  },

  breach: {
    frontScratchSec: 3.2,
    frontLungeSec: 1.55,
    rearExitingSec: 2.6,
    rearStalkingSec: 4.6,
    rearPoundingSec: 3.2,
    rearDecoyStalkingSec: 3.8,
    dualExitingSec: 3.4,
    dualStalkingSec: 4.8,
    retreatRearFrontSec: 2.6,
    retreatSideSec: 2.4,
    twistRearIntruderSec: 5.4,
    twistSideKnockerSec: 4.4,
    twistBlackoutStalkSec: 6.8,
    twistFalseHeadlightsSec: 3.5,
  },
} as const;
