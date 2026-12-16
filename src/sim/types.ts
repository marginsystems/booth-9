export type VehicleModelId =
  | 'sedan'
  | 'wagon'
  | 'pickup'
  | 'van'
  | 'police'
  | 'taxi'
  | 'ambulance'
  | 'hatch'
  | 'coupe'
  | 'suv';

export type CrtChannel = 'thermal' | 'rear' | 'approach';

export type CameraStation = 'center' | 'left' | 'right' | 'rear';

export type SpatialOrigin = 'center' | 'front' | 'rear' | 'left' | 'right';

export type ShiftGradeLetter = 'S' | 'A' | 'B' | 'C' | 'F';

export interface ShiftGrade {
  letter: ShiftGradeLetter;
  label: string;
}

export interface ShiftDecisionRecord {
  index: number;
  hourLabel: string;
  driverName: string;
  vehicle: VehicleModelId;
  actualPlate: string;
  isAnomaly: boolean;
  decision: 'approved' | 'denied';
  correct: boolean;
  summary: string;
}

export type AnomalyKind =
  | 'none'
  | 'backseat_stowaways'   // 3 searing white-hot crouched figures behind headrests, driver denies it
  | 'cold_impostor_cop'    // Zero body heat + BOLO no patrol on Route 1 + mirror head-tilt + stalks rear door
  | 'bolo_white_van'       // Matches BOLO plate 4KX-809 + towering folded thermal mass in cargo bay
  | 'dead_ambulance'       // Expired 1989 pass + 5 ice-cold bodies + massive moving heat mass + breaches
  | 'plate_forger'         // Physical front plate on CAM-03 contradicts Transit Pass + empty seat in Convex Mirror
  | 'expired_northbound'   // Expired/void permit or closed Mile 52+ route + floodlight photophobic flinch
  | 'rear_decoy_stalker'   // Decoy stalls at front window while Hollow Walker creeps up on CAM-02 Rear IR!
  | 'final_mimic';         // Headlights off, no plate, mimics Booth 9 dispatch, multi-angle siege!

export type DriverCastKind = 'woman' | 'man' | 'suit' | 'doctor';

export interface DriverCastProfile {
  cast: DriverCastKind;
  hair: 'short01' | 'short02' | 'short03' | 'short04' | 'ponytail01' | 'braid01' | 'none';
  shirtHex: number;
  skinHex: number;
  hairHex: number;
  /** Pale/hollow corrupted facial eyes for uncanny mimics */
  corruptedEyes?: boolean;
  /** Mounts a visible sleeping human passenger in the rear right seat (e.g. Lou's taxi fare) */
  hasSleepingPassenger?: boolean;
}

export interface ShiftRuleEntry {
  id: string;
  code: string;
  title: string;
  toolHint: string;
  passRule: string;
  denyRule: string;
  isBolo?: boolean;
}

export type TutorialStepId =
  | 'open_rules'
  | 'check_pass'
  | 'check_plate'
  | 'check_thermal'
  | 'check_flood_mirror'
  | 'ask_intercom'
  | 'make_decision'
  | 'complete';

export interface CarInspectionChecks {
  pass: boolean;
  plate: boolean;
  thermal: boolean;
  flood: boolean;
  intercom: boolean;
  mirror: boolean;
}

export interface ThermalTargetSpec {
  /** Local car offset (+x = US LEFT DRIVER SIDE next to Booth 9, y = height, +z = front bumper) */
  x: number;
  y: number;
  z: number;
  /** Thermal heat normalized: 0.08 = ice cold / dead corpse, 0.35 = cool box, 0.92 = normal warm human, 1.0 = scorching anomaly */
  heat: number;
  scale: [number, number, number];
  kind: 'human' | 'crawler' | 'mass' | 'icebox';
}

export interface TransitPassData {
  holderName: string;
  passId: string;
  vehicleDesc: string;
  plateOnPass: string;
  destination: string;
  expiry: string;
  passType: 'RESIDENT PASS' | 'COMMERCIAL' | 'EMERGENCY' | 'EXPIRED / VOID' | 'ILLEGIBLE';
  photoTint: string;
  anomalyNote?: string;
}

export interface EncounterSpec {
  id: string;
  hourLabel: string;          // e.g. '12:14 AM'
  vehicle: VehicleModelId;
  paintHex: number;
  actualPlate: string;        // Rendered physically on the car's front & rear plates
  hasHeadlights: boolean;
  hasEmergencyLights: boolean;
  driverName: string;
  driverType: 'normal' | 'mimic';
  /** High-fidelity rigged character appearance inside the US left driver seat */
  driverCast: DriverCastProfile;
  anomaly: AnomalyKind;
  isAnomaly: boolean;
  /** Which numbered Booth 9 rules this vehicle violates (empty for safe commuters) */
  violatedRules: string[];
  /** Whether the exterior convex mirror shows something impossible (empty seat / twisted neck / staring figure) */
  mirrorAnomaly: 'none' | 'empty_seat' | 'neck_tilt' | 'looming_shadow';
  /** Whether floodlight causes a visible backseat/cab horror reveal & shock sting */
  floodlightReveal: boolean;
  /** Whether denying or stalling causes the entity to exit the car and stalk/attack Booth 9 */
  breachBehavior: 'none' | 'front_lunge' | 'rear_stalk' | 'dual_siege';
  /** How many seconds before an aggressive anomaly loses patience and triggers a breach if ignored */
  patienceSec: number;
  /** Dispatch bulletin played just before this car arrives (optional) */
  preDispatch?: {
    audio: string;
    subtitle: string;
    boloEntry?: ShiftRuleEntry;
  };
  /** Spoken intercom greeting when car stops at window */
  greetAudio: string;
  greetSubtitle: string;
  /** Spoken intercom reply when player questions / presses Intercom Talk */
  askAudio: string;
  askSubtitle: string;
  /** Subtle playback rate variation (0.91..1.09) so randomized visitors have distinct voice timbres */
  voiceRate?: number;
  /** Thermal signatures inside the vehicle cab / cargo */
  thermalTargets: ThermalTargetSpec[];
  /** Physical pass slid into the stainless steel pass-through tray */
  pass: TransitPassData;
  /** Explanation shown on the Incident Report if player made the wrong call */
  debriefReason: string;
}

export interface BoothManifest {
  lightmapScale: number;
  lightmaps: Record<string, string>;
  meshAtlasMap: Record<string, string>;
  anchors: {
    eye: [number, number, number];
    laneZ: number;
    carStopX: number;
    gatePivot: [number, number, number];
    crtCenter: [number, number, number];
    crtYawDeg: number;
    convexMirror: [number, number, number];
    floodlightPos: [number, number, number];
    deskLampPos: [number, number, number];
    fluorPos: [number, number, number];
    passTrayPos: [number, number, number];
    rearDoorCenter: [number, number, number];
    fuseBoxPos: [number, number, number];
  };
}

export type GameMode = 'title' | 'playing' | 'jumpscare' | 'gameover' | 'victory';

export type CarPhase = 'idle' | 'approaching' | 'stopped' | 'departing_forward' | 'reversing_out';

export type SideWindowSide = 'left' | 'right';

export type DeadAirTwistKind =
  | 'none'
  | 'rear_intruder'
  | 'side_knocker'
  | 'blackout_stalk'
  | 'false_headlights';

export type BreachPhase =
  | 'none'
  | 'exiting_car'      // Car door opens, wet boots step onto asphalt
  | 'stalking_rear'    // Visible on CAM-02 walking toward rear steel door
  | 'pounding_rear'    // Slamming on rear steel door - Mag-Lock MUST be locked!
  | 'scratching_front' // Nails scraping front window - 3-sided shutter MUST be slammed!
  | 'front_lunge'      // Violent lunge against front glass!
  | 'side_knocking'    // Knuckles tapping & scraping Left or Right side window - 3-sided shutter MUST be slammed!
  | 'retreating';      // Blocked! Entity recedes into fog

export interface ShiftStats {
  vehiclesProcessed: number;
  correctApprovals: number;
  correctDenials: number;
  anomaliesMissed: number;
  civiliansDenied: number;
  breachesSurvived: number;
  anomaliesSpottedThermal: number;
  anomaliesSpottedFlood: number;
}

export interface SimEvent {
  type:
    | 'dispatch_voice'
    | 'driver_voice'
    | 'sfx'
    | 'horror_sting'
    | 'breaker_trip'
    | 'lightning'
    | 'breach_start'
    | 'breach_blocked'
    | 'jumpscare'
    | 'toast';
  id?: string;
  text?: string;
  speaker?: string;
  distorted?: boolean;
  spatial?: SpatialOrigin;
}
