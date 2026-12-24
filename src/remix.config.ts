/**
 * The numbers, colors and texts that are fun to change. Edit a value, save, and the game uses it:
 * nothing else has to change with it unless its comment says so. REMIX.md explains the rest.
 *
 * Plain values only, no logic and no imports, because the rules in src/sim/ read this file too.
 * Colors are 0xRRGGBB unless the comment says otherwise. Seconds are real seconds.
 */
export const REMIX = {
  /** The cars: how many, how fast, how soon. */
  cars: {
    /** Seconds before the first car of a shift that has no training car. 1 to 10. */
    firstCarDelaySec: 4.2,
    /** Seconds of empty road after a car you let through. 0.5 to 10. */
    afterGateDelaySec: 3.2,
    /** Seconds of empty road after a car you turned away. 0.5 to 10. */
    afterDenyDelaySec: 3.0,
    /** Seconds of empty road after an attack. 0.5 to 10. */
    afterAttackDelaySec: 2.6,
    /** Top speed of a car rolling up to the booth, meters per second. 5 to 20. */
    arriveSpeed: 11.0,
    /** Top speed of a car leaving through the gate, meters per second. 5 to 25. */
    leaveSpeed: 13.0,
    /** Top speed of a car backing out, meters per second. 4 to 20. */
    reverseSpeed: 8.5,
    /** Harmless cars in a normal shift, the training car included. 1 to 6; with monsterCarsPerShift at most 8. */
    safeCarsPerShift: 4,
    /** Cars to turn away in a normal shift. The last visitor always comes on top. 0 to 7. */
    monsterCarsPerShift: 4,
    /** Paint picked at random for private cars. At least one color; dark ones suit the night. */
    paintColors: [
      0x3b4856, 0x2f4438, 0x5c2b29, 0x3b5968, 0x4f473e, 0x2b3648, 0x624531, 0x374942, 0x72787d, 0x4b2f45,
    ],
  },

  /** The monsters: how long each attack gives you, and how they look. Shorter is harder. */
  monsters: {
    /** Front window: seconds of scratching before the lunge. 1.5 to 8. */
    frontScratchSec: 3.2,
    /** Front window: seconds of lunge before the glass breaks. The shutter must be down by then. 0.8 to 4. */
    frontLungeSec: 1.55,
    /** Rear door: seconds to climb out of the car. 1 to 6. */
    rearExitSec: 2.6,
    /** Rear door: seconds of walking up behind the booth. 2 to 10. */
    rearWalkSec: 4.6,
    /** Rear door: seconds of pounding before it opens. The mag-lock must hold by then. 1.5 to 8. */
    rearPoundSec: 3.2,
    /** Side window: seconds of knocking before the glass breaks. 2 to 10. */
    sideKnockSec: 4.4,
    /** Seconds the face stays on the screen when you lose. 1 to 4. */
    jumpscareSec: 1.65,
    /** Surprise attacks on an empty road come after these cars: 0 is the first car. Up to 4 entries, [] for none. */
    surpriseAfterCar: [1, 3, 5],
    /** Size of the monsters at the windows and the rear door, 1 is 1.65 m tall. 0.85 to 1.15, or heads leave the windows. */
    size: 1.04,
    /** Tint of the monsters outside the booth and in the mirror. */
    color: 0x6b6560,
    /** Tint of the face that ends the shift. */
    jumpscareColor: 0x706964,
    /** Tint of the ones hidden on the back seat, floodlight off. Red, green, blue from 0 to 1. Keep it dark. */
    hiddenColor: [0.13, 0.12, 0.115],
    /** Tint of the same ones with the floodlight on. Red, green, blue from 0 to 1. */
    hiddenLitColor: [0.42, 0.39, 0.37],
  },

  /** The booth's equipment. Heat and battery decide how long each thing can stay on. */
  booth: {
    /** Shutter closing speed: 1 divided by this is the seconds it takes. 1 to 10. */
    shutterCloseSpeed: 5.2,
    /** Shutter opening speed, same unit. 0.5 to 10. */
    shutterOpenSpeed: 1.9,
    /** Battery percent per second while the shutter is down. 0 to 20. */
    shutterBatteryPerSec: 5.8,
    /** Floodlight heat per second: it cuts out at 1, so 0.16 is about 6 seconds. 0.02 to 0.5. */
    floodlightHeatPerSec: 0.16,
    /** Floodlight cooling per second while off. 0.05 to 1. */
    floodlightCoolPerSec: 0.19,
    /** Battery percent per second while the floodlight is on. 0 to 20. */
    floodlightBatteryPerSec: 2.4,
    /** Mag-lock heat per second: it pops open at 1, so 0.072 is about 14 seconds. 0.02 to 0.3. */
    magLockHeatPerSec: 0.072,
    /** Mag-lock cooling per second while released. 0.03 to 1. */
    magLockCoolPerSec: 0.085,
    /** Battery percent per second while the mag-lock holds. 0 to 20. */
    magLockBatteryPerSec: 2.8,
    /** Seconds to hold the breaker in a blackout. Signs in the booth say 1.6s. 0.5 to 5. */
    breakerHoldSec: 1.6,
    /** Battery percent gained per second while everything is off. 1 to 30. */
    batteryRechargePerSec: 4.8,
  },

  /** What NIGHTMARE SHIFT does to the numbers above. */
  nightmare: {
    /** Battery drain is multiplied by this. 1 to 3. */
    batteryDrain: 1.35,
    /** Attack times are multiplied by this. 0.4 to 1. */
    attackTime: 0.78,
    /** The patience of each monster's car is multiplied by this. 0.4 to 1. */
    patience: 0.80,
    /** Surprise attacks, like surpriseAfterCar above. Up to 4 entries. */
    surpriseAfterCar: [1, 2, 4, 6],
    /** Points are multiplied by this. 1 to 5. */
    points: 1.5,
  },

  /** Points of a shift. Whole numbers. The total never drops below 0. */
  points: {
    /** For each harmless car let through. 0 to 1000. */
    safeCarPassed: 150,
    /** For each monster's car turned away. 0 to 1000. */
    monsterDenied: 250,
    /** For each attack held off. 0 to 1000. */
    attackSurvived: 400,
    /** For lasting until 5 AM. 0 to 5000. */
    shiftSurvived: 1000,
    /** Taken away for each monster's car let through. 0 to 1000. */
    monsterMissed: 300,
    /** Taken away for each harmless car turned away. 0 to 1000. */
    safeCarDenied: 100,
  },

  /** The night outside. The sky and the clouds are drawn by a shader: see REMIX.md. */
  look: {
    /** Fog color: what the road and the trees fade into. */
    fogColor: 0x142333,
    /** Fog thickness. 0.02 is a clear night, 0.12 hides the cars until they stop. */
    fogDensity: 0.056,
    /** Brightness of the whole picture. 0.8 to 2. */
    brightness: 1.18,
    /** Shortest time between two lightning flashes, seconds. 3 to 60. */
    lightningMinSec: 19,
    /** Up to this many seconds more, a different wait each time. 0 to 60. */
    lightningExtraSec: 16,
  },

  /** The sound files are in public/audio/. */
  sounds: {
    /** Pitch and speed of the monsters' sounds: footsteps, scratching, pounding, the scream. 0.5 to 2. */
    monsterPitch: 1.0,
  },

  /**
   * What the game says about the monsters. Words in [brackets] are keys and disappear on a touch screen.
   * A message turns red when it contains BREACH, SHUTTER, LOCK, POWER, BACKSEAT, CITATION, EMPTY,
   * VIOLATION or BOLO, in capitals or not.
   */
  texts: {
    /** One goes for the front window. */
    frontAttack: 'FRONT BREACH! SLAM THE STEEL SHUTTER [SPACE] NOW!',
    /** One leaves the car and walks around the booth. */
    rearAttack: 'REAR BREACH! CHECK REAR CAM [2] & ENGAGE MAG-LOCK [L]!',
    /** One is behind the booth and there is no car. */
    rearSurprise: 'WET FOOTSTEPS BEHIND BOOTH 9... NO CAR IN LANE!',
    /** One jumps at the front window and there is no car. */
    frontSurprise: 'SOMETHING SPRUNG OUT OF THE FOG AT THE FRONT GLASS!',
    /** The shutter stopped one that came without a car. */
    shutterHeld: '3-SIDED SHUTTER HELD! ENTITY RETREATING INTO FOG...',
    /** Report after one that came without a car got in at the rear door. */
    lostAtDoor: 'Something crept out of the dark between cars and forced the unbolted rear steel door.',
    /** Report after one that came without a car got in at the front window. */
    lostAtWindow:
      'Something rushed out of the empty fog and shattered the front service glass before the 3-Sided Blast Shutter closed.',
  },
};
