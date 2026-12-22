import { CORE_SHIFT_RULES, SHIFT_ENCOUNTERS } from './encounters.ts';
import { SHIFT_CONFIG } from './shift-config.ts';
import { formatShiftCode, generateShiftDeck } from './shift-deck.ts';
import { VEHICLE_STOP_X } from './vehicle-layout.ts';
import type {
  BreachPhase,
  CameraStation,
  CarInspectionChecks,
  CarPhase,
  CrtChannel,
  DeadAirTwistKind,
  EncounterSpec,
  GameMode,
  ShiftDecisionRecord,
  ShiftGrade,
  ShiftRuleEntry,
  ShiftStats,
  SideWindowSide,
  SimEvent,
  TutorialStepId,
} from './types.ts';

export function computeShiftGrade(stats: ShiftStats, survived: boolean): ShiftGrade {
  if (!survived) {
    return { letter: 'F', label: 'FATAL BREACH - POST LOST' };
  }
  if (stats.anomaliesMissed === 0 && stats.civiliansDenied === 0) {
    return { letter: 'S', label: 'FLAWLESS NIGHT WATCH' };
  }
  if (stats.anomaliesMissed === 0 && stats.civiliansDenied <= 1) {
    return { letter: 'A', label: 'ZERO ANOMALIES CLEARED' };
  }
  if (stats.anomaliesMissed === 0) {
    return { letter: 'B', label: 'PERIMETER SECURED WITH CITATIONS' };
  }
  if (stats.anomaliesMissed === 1) {
    return { letter: 'C', label: 'SURVIVED WITH BREACH RISK' };
  }
  return { letter: 'C', label: 'CRITICAL CONTAINMENT FAILURE' };
}

/** Guided first car: one check per step, in the order a new player should learn them. */
const TUTORIAL_STEPS: readonly TutorialStepId[] = [
  'check_pass',
  'check_plate',
  'check_thermal',
  'check_flood',
  'check_mirror',
  'ask_intercom',
  'make_decision',
];

export class ShiftSim {
  mode: GameMode = 'title';
  endless = false;
  nightmare = false;
  shiftSeed = 0;
  shiftCode = 'B9-2222';
  elapsed = 0;

  // Interactive First-Shift Guided Tutorial state
  tutorialEnabled = false;
  tutorialStep: TutorialStepId = 'complete';
  private briefingPending = false;
  private briefingHold = 0;

  // Encounter progression
  private deck: EncounterSpec[] = SHIFT_ENCOUNTERS;
  private autoRandomizeEndless = false;
  private endlessWave = 0;
  encounterIndex = -1;
  currentEncounter: EncounterSpec | null = null;
  nextCarDelay = 0;
  encounterTimer = 0;
  structuredRules: ShiftRuleEntry[] = [...CORE_SHIFT_RULES];
  unreadBoloCount = 0;
  askedIntercom = false;
  thermalSpottedThisCar = false;
  floodRevealedThisCar = false;
  rearDecoySpottedThisCar = false;
  decisionMade: 'none' | 'approved' | 'denied' = 'none';
  checks: CarInspectionChecks = {
    pass: false,
    plate: false,
    thermal: false,
    flood: false,
    intercom: false,
    mirror: false,
  };

  // Vehicle motion along highway X axis (approaches from +X -> stops at vehicle stopX -> exits -X)
  carPhase: CarPhase = 'idle';
  carX = 36.0;
  carSpeed = 0;
  carLightsOn = true;

  // Breach / Horror Entity & Unscripted Dead-Air Twist state
  breachPhase: BreachPhase = 'none';
  breachTimer = 0;
  breachStage = 0; // Used for multi-phase dual siege (Car 9)
  prowlerProgress = 0; // 0 = far pine line, 1 = pressed right against rear steel door
  frontLungeProgress = 0; // 0 = inside car, 1 = slammed against front window glass
  sideBreachSide: SideWindowSide = 'left';
  sideLungeProgress = 0; // 0 = outside fog, 1 = knuckles slammed against left/right side glass
  activeTwist: DeadAirTwistKind = 'none';
  private scheduledTwists = new Map<number, DeadAirTwistKind>();
  private pendingRetributionTwist = false;
  pendingFinalRetribution = false;

  // Booth hardware state
  station: CameraStation = 'center';
  crtChannel: CrtChannel = 'thermal';
  floodlightOn = false;
  floodHeat = 0; // 0..1
  floodOverheated = false;
  shutterClosed = false;
  shutterPos = 0; // 0 open .. 1 closed (3-sided wrap-around blast shutters!)
  rearDeadboltLocked = false;
  deadboltHeat = 0; // 0..1 electromagnetic Mag-Lock coil heat (~14s max continuous hold)
  deadboltOverheated = false;
  gateOpen = false;
  gateAngle = 0; // 0 closed .. 1.32 rad open
  denyLampTimer = 0;
  backupBattery = 100; // 0..100
  breakerTripped = false;
  breakerTripsCount = 0;
  breakerResetProgress = 0; // 0..1 physical 1.6s hold-to-reset progress on rear fuse box
  breakerResetHolding = false;
  passInTray = false;
  passInspected = false;
  clipboardOpen = false;
  helpOpen = false;

  // Atmosphere & cinematic horror dynamics
  dread = 0; // 0..1 continuous terror/heartbeat intensity
  scareIntensity = 0; // 0..1 jumpscare glitch trauma
  cameraShake = 0; // 0..1 recoil impulse
  lightning = 0; // 0..1 flash brightness
  nextLightningTimer = 14;
  private lightningSecondaryTimer = 0;
  fluorFlicker = 1; // 0..1 brightness multiplier
  subtitleText = '';
  subtitleTimer = 0;
  deathCause = '';
  deathDetail = '';
  jumpscareTimer = 0;
  jumpscareOrigin: 'front' | 'rear' = 'front';
  decisionLog: ShiftDecisionRecord[] = [];

  stats: ShiftStats = {
    vehiclesProcessed: 0,
    correctApprovals: 0,
    correctDenials: 0,
    anomaliesMissed: 0,
    civiliansDenied: 0,
    breachesSurvived: 0,
    anomaliesSpottedThermal: 0,
    anomaliesSpottedFlood: 0,
  };

  private eventQueue: SimEvent[] = [];

  startShift(
    endless = false,
    guidedTutorial = false,
    deck?: EncounterSpec[],
    opts?: { nightmare?: boolean; seed?: number; shiftCode?: string },
  ): void {
    this.mode = 'playing';
    this.endless = endless;
    this.nightmare = Boolean(opts?.nightmare);
    this.shiftSeed = opts?.seed ?? 0;
    this.shiftCode = opts?.shiftCode ?? formatShiftCode(this.shiftSeed);
    this.elapsed = 0;
    this.deck = deck && deck.length > 0 ? deck : SHIFT_ENCOUNTERS;
    this.autoRandomizeEndless = endless && deck !== undefined;
    this.endlessWave = 0;

    this.tutorialEnabled = !endless && !this.nightmare && guidedTutorial;
    this.tutorialStep = this.tutorialEnabled ? TUTORIAL_STEPS[0] : 'complete';
    this.briefingPending = this.tutorialEnabled;
    this.briefingHold = 0;

    this.encounterIndex = -1;
    this.currentEncounter = null;
    this.nextCarDelay = this.tutorialEnabled ? SHIFT_CONFIG.guidedFirstCarDelaySec : SHIFT_CONFIG.initialCarDelaySec;
    this.encounterTimer = 0;
    this.structuredRules = [...CORE_SHIFT_RULES];
    this.unreadBoloCount = 0;
    this.askedIntercom = false;
    this.thermalSpottedThisCar = false;
    this.floodRevealedThisCar = false;
    this.rearDecoySpottedThisCar = false;
    this.decisionMade = 'none';
    this.resetCarChecks();

    this.carPhase = 'idle';
    this.carX = SHIFT_CONFIG.carIdleX;
    this.carSpeed = 0;
    this.carLightsOn = true;

    this.breachPhase = 'none';
    this.breachTimer = 0;
    this.breachStage = 0;
    this.prowlerProgress = 0;
    this.frontLungeProgress = 0;
    this.sideBreachSide = 'left';
    this.sideLungeProgress = 0;
    this.activeTwist = 'none';
    this.pendingRetributionTwist = false;
    this.pendingFinalRetribution = false;
    this.scheduleShiftTwists();

    this.station = 'center';
    this.crtChannel = 'thermal';
    this.floodlightOn = false;
    this.floodHeat = 0;
    this.floodOverheated = false;
    this.shutterClosed = false;
    this.shutterPos = 0;
    this.rearDeadboltLocked = false;
    this.deadboltHeat = 0;
    this.deadboltOverheated = false;
    this.gateOpen = false;
    this.gateAngle = 0;
    this.denyLampTimer = 0;
    this.backupBattery = 100;
    this.breakerTripped = false;
    this.breakerTripsCount = 0;
    this.breakerResetProgress = 0;
    this.breakerResetHolding = false;
    this.passInTray = false;
    this.passInspected = false;
    this.clipboardOpen = false;
    this.helpOpen = false;

    this.dread = 0.08;
    this.scareIntensity = 0;
    this.cameraShake = 0;
    this.lightning = 0;
    this.nextLightningTimer = 16;
    this.lightningSecondaryTimer = 0;
    this.fluorFlicker = 1;
    this.subtitleText = '';
    this.subtitleTimer = 0;
    this.deathCause = '';
    this.deathDetail = '';
    this.jumpscareTimer = 0;
    this.decisionLog = [];

    this.stats = {
      vehiclesProcessed: 0,
      correctApprovals: 0,
      correctDenials: 0,
      anomaliesMissed: 0,
      civiliansDenied: 0,
      breachesSurvived: 0,
      anomaliesSpottedThermal: 0,
      anomaliesSpottedFlood: 0,
    };

    if (!this.briefingPending) this.playDispatchBriefing();
  }

  private playDispatchBriefing(): void {
    const intro = SHIFT_ENCOUNTERS[0].preDispatch;
    if (!intro) return;
    this.emit({ type: 'sfx', id: 'radio_squelch' });
    this.emit({ type: 'dispatch_voice', id: intro.audio, text: intro.subtitle, speaker: 'DISPATCH' });
    this.setSubtitle(intro.subtitle, 10.5);
  }

  /** Ends the guided first car. Dispatch briefs the player now, so it never talks over the first driver. */
  private finishFirstCar(): void {
    this.tutorialEnabled = false;
    this.tutorialStep = 'complete';
    if (!this.briefingPending) return;
    this.briefingPending = false;
    this.briefingHold = SHIFT_CONFIG.guidedBriefingHoldSec;
    this.playDispatchBriefing();
    this.unreadBoloCount++; // Lights the RULES button until the manual is opened
  }

  private isTutorialStepDone(step: TutorialStepId): boolean {
    switch (step) {
      case 'check_pass':
        return this.checks.pass && !this.passInspected;
      case 'check_plate':
        return this.checks.plate;
      case 'check_thermal':
        return this.checks.thermal && this.crtChannel === 'thermal';
      case 'check_flood':
        return this.checks.flood && !this.floodlightOn;
      case 'check_mirror':
        return this.checks.mirror && this.station === 'right';
      case 'ask_intercom':
        return this.checks.intercom;
      default:
        return false;
    }
  }

  /** Moves past every step already done, so checking the car in another order never blocks the guide. */
  private advanceTutorial(): void {
    if (!this.tutorialEnabled) return;
    while (this.isTutorialStepDone(this.tutorialStep)) {
      this.tutorialStep = TUTORIAL_STEPS[TUTORIAL_STEPS.indexOf(this.tutorialStep) + 1];
    }
  }

  private scheduleShiftTwists(): void {
    this.scheduledTwists.clear();
    // Pick 3 distinct unscripted "Dead-Air" twists in randomized order for empty-road gaps after Cars #2, #4, and #6!
    const pool: DeadAirTwistKind[] = ['side_knocker', 'rear_intruder', 'blackout_stalk', 'false_headlights'];
    let hash = (this.endlessWave + 1) * 2654435761;
    for (const enc of this.deck) {
      for (let i = 0; i < enc.id.length; i++) {
        hash = (Math.imul(hash, 31) + enc.id.charCodeAt(i)) >>> 0;
      }
    }
    for (let i = pool.length - 1; i > 0; i--) {
      hash = (Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d) + 12345) >>> 0;
      const j = hash % (i + 1);
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    // Never fire during Car #1 guided tutorial (slot 0 -> 1 stays calm)
    const slots = this.nightmare ? SHIFT_CONFIG.nightmare.deadAirTwistSlots : ([1, 3, 5] as const);
    for (let i = 0; i < slots.length && i < pool.length; i++) {
      this.scheduledTwists.set(slots[i], pool[i]);
    }
  }

  private scaleBreachSec(baseSec: number): number {
    return this.nightmare ? baseSec * SHIFT_CONFIG.nightmare.breachTimeMult : baseSec;
  }

  private recordDecision(
    enc: EncounterSpec,
    decision: 'approved' | 'denied',
    correct: boolean,
    summary: string,
  ): void {
    this.decisionLog.push({
      index: this.decisionLog.length + 1,
      hourLabel: enc.hourLabel,
      driverName: enc.driverName,
      vehicle: enc.vehicle,
      actualPlate: enc.actualPlate,
      isAnomaly: enc.isAnomaly,
      decision,
      correct,
      summary,
    });
  }

  private resetCarChecks(): void {
    this.checks = {
      pass: false,
      plate: false,
      thermal: false,
      flood: false,
      intercom: false,
      mirror: false,
    };
  }

  skipTutorial(): void {
    if (!this.tutorialEnabled && this.tutorialStep === 'complete') return;
    this.tutorialEnabled = false;
    this.tutorialStep = 'complete';
    this.emit({ type: 'toast', text: 'TRAINING SKIPPED - OPEN RULES [C] OR GUIDE [H] ANYTIME' });
  }

  toggleHelp(force?: boolean): void {
    if (this.mode !== 'playing') return;
    const want = force !== undefined ? force : !this.helpOpen;
    this.helpOpen = want;
    if (want) {
      this.passInspected = false;
      this.clipboardOpen = false;
    }
  }

  drainEvents(): SimEvent[] {
    if (this.eventQueue.length === 0) return [];
    const out = this.eventQueue;
    this.eventQueue = [];
    return out;
  }

  private emit(ev: SimEvent): void {
    this.eventQueue.push(ev);
  }

  setSubtitle(text: string, duration = 6.5): void {
    this.subtitleText = text;
    this.subtitleTimer = duration;
  }

  getCurrentStopX(): number {
    if (!this.currentEncounter) return 0.28;
    return VEHICLE_STOP_X[this.currentEncounter.vehicle];
  }

  getDeckLength(): number {
    return this.deck.length;
  }

  getClockDisplay(): string {
    if (this.mode === 'victory') return '05:00 AM';
    if (this.currentEncounter) return this.currentEncounter.hourLabel;
    if (this.encounterIndex < 0) return '12:00 AM';
    const nextIdx = Math.min(this.deck.length - 1, this.encounterIndex + 1);
    return this.deck[nextIdx].hourLabel;
  }

  setStation(next: CameraStation): void {
    if (this.mode !== 'playing') return;
    if (this.station !== next) {
      this.station = next;
      if (next !== 'rear') {
        this.breakerResetHolding = false;
      }
      if (next !== 'center') {
        this.passInspected = false;
      }
      if (next !== 'left') {
        this.clipboardOpen = false;
      }
    }
    if (next === 'right' && this.carPhase === 'stopped') {
      this.checks.mirror = true;
    }
    this.advanceTutorial();
  }

  setCrtChannel(ch: CrtChannel): void {
    if (this.mode !== 'playing') return;
    const changed = this.crtChannel !== ch;
    this.crtChannel = ch;
    if (changed) {
      this.emit({ type: 'sfx', id: 'switch_click' });
    }
    if (this.carPhase === 'stopped' && !this.breakerTripped) {
      if (ch === 'approach') this.checks.plate = true;
      if (ch === 'thermal') this.checks.thermal = true;
      if (ch === 'rear') this.checkRearDecoyDiscovery();
    }
    this.checkThermalDiscovery();
    this.advanceTutorial();
  }

  toggleFloodlight(force?: boolean): void {
    if (this.mode !== 'playing') return;
    if (this.breakerTripped) {
      this.emit({ type: 'toast', text: 'POWER OFFLINE - RESET BREAKER ON REAR RIGHT WALL (TAB -> B)' });
      this.emit({ type: 'sfx', id: 'switch_click' });
      return;
    }
    const want = force !== undefined ? force : !this.floodlightOn;
    if (want && (this.floodOverheated || this.backupBattery <= SHIFT_CONFIG.batteryActionMin)) {
      this.emit({ type: 'toast', text: this.floodOverheated ? 'FLOODLIGHT OVERHEATED - COOLING...' : 'BACKUP BATTERY DEPLETED' });
      this.emit({ type: 'sfx', id: 'switch_click' });
      return;
    }
    if (want !== this.floodlightOn) {
      this.floodlightOn = want;
      this.emit({ type: 'sfx', id: want ? 'floodlight_clunk' : 'switch_click' });
      if (want) {
        if (this.carPhase === 'stopped') this.checks.flood = true;
        this.checkFloodlightDiscovery();
      }
      this.advanceTutorial();
    }
  }

  toggleShutter(force?: boolean): void {
    if (this.mode !== 'playing') return;
    const want = force !== undefined ? force : !this.shutterClosed;
    if (want && this.backupBattery <= SHIFT_CONFIG.shutterMinBattery) {
      this.emit({ type: 'toast', text: 'BATTERY TOO LOW TO HOLD SHUTTER!' });
      return;
    }
    if (want !== this.shutterClosed) {
      this.shutterClosed = want;
      if (want) {
        this.passInspected = false;
        this.cameraShake = Math.max(this.cameraShake, 0.45);
        this.emit({ type: 'sfx', id: 'shutter_slam' });
      } else {
        this.emit({ type: 'sfx', id: 'shutter_open' });
      }
    }
  }

  toggleRearDeadbolt(force?: boolean): void {
    if (this.mode !== 'playing') return;
    const want = force !== undefined ? force : !this.rearDeadboltLocked;
    if (want) {
      if (this.breakerTripped) {
        this.emit({ type: 'sfx', id: 'switch_click' });
        this.emit({ type: 'toast', text: 'MAG-LOCK OFFLINE - TURN REAR [TAB] & HOLD [B] TO RESTORE POWER!' });
        return;
      }
      if (this.deadboltOverheated) {
        this.emit({ type: 'sfx', id: 'switch_click' });
        this.emit({ type: 'toast', text: 'REAR MAG-LOCK OVERHEATED - COOLING COIL...' });
        return;
      }
      if (this.backupBattery <= SHIFT_CONFIG.batteryActionMin) {
        this.emit({ type: 'sfx', id: 'switch_click' });
        this.emit({ type: 'toast', text: 'BATTERY DEPLETED - CANNOT ENGAGE MAG-LOCK' });
        return;
      }
    }
    if (want !== this.rearDeadboltLocked) {
      this.rearDeadboltLocked = want;
      this.emit({ type: 'sfx', id: 'switch_click' });
      this.emit({
        type: 'toast',
        text: want ? 'REAR MAG-LOCK ENGAGED (THERMAL HOLD ACTIVE)' : 'REAR MAG-LOCK RELEASED',
      });
    }
  }

  /**
   * Physical hold-to-reset on the Rear Wall Fuse Breaker (`1.6 s` continuous hold while facing rear).
   * Releasing early decays progress so blackouts require genuine presence under pressure.
   */
  setBreakerResetHolding(holding: boolean): void {
    if (this.mode !== 'playing' || !this.breakerTripped) {
      this.breakerResetHolding = false;
      return;
    }
    if (holding && this.station !== 'rear') {
      this.breakerResetHolding = false;
      this.emit({ type: 'toast', text: 'TURN AROUND [TAB] TO REACH THE REAR FUSE BREAKER' });
      return;
    }
    if (holding && !this.breakerResetHolding) {
      this.emit({ type: 'sfx', id: 'switch_click' });
    }
    this.breakerResetHolding = holding;
  }

  resetFuseBreaker(): void {
    if (this.mode !== 'playing') return;
    if (!this.breakerTripped) {
      this.emit({ type: 'sfx', id: 'switch_click' });
      return;
    }
    this.breakerTripped = false;
    this.breakerResetProgress = 0;
    this.breakerResetHolding = false;
    this.fluorFlicker = 0.2;
    this.emit({ type: 'sfx', id: 'floodlight_clunk' });
    this.emit({ type: 'toast', text: 'BOOTH POWER RESTORED - MAG-LOCK & CAMS ONLINE' });
  }

  /**
   * Launch an unscripted empty-highway "Dead-Air" horror twist between vehicles.
   */
  triggerDeadAirTwist(kind: DeadAirTwistKind, forcedSide?: SideWindowSide): void {
    if (this.mode !== 'playing' || kind === 'none') return;
    this.activeTwist = kind;
    this.breachStage = 0;
    this.prowlerProgress = 0;
    this.frontLungeProgress = 0;
    this.sideLungeProgress = 0;
    this.dread = Math.min(1.0, this.dread + 0.50);

    if (kind === 'rear_intruder') {
      this.breachPhase = 'stalking_rear';
      this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.twistRearIntruderSec);
      this.prowlerProgress = 0.08;
      this.emit({ type: 'breach_start', text: 'rear' });
      this.emit({ type: 'sfx', id: 'wet_footsteps_prowl', spatial: 'rear' });
      this.emit({ type: 'toast', text: 'WET FOOTSTEPS BEHIND BOOTH 9... NO CAR IN LANE!' });
    } else if (kind === 'side_knocker') {
      this.sideBreachSide = forcedSide ?? (Math.sin(this.elapsed * 11.3 + this.encounterIndex) >= 0 ? 'left' : 'right');
      this.breachPhase = 'side_knocking';
      this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.twistSideKnockerSec);
      this.sideLungeProgress = 0.16;
      this.cameraShake = Math.max(this.cameraShake, 0.28);
      this.emit({ type: 'breach_start', text: 'side' });
      this.emit({ type: 'sfx', id: 'glass_scratch', spatial: this.sideBreachSide });
      this.emit({
        type: 'toast',
        text: `SHARP KNOCKING ON THE ${this.sideBreachSide.toUpperCase()} SIDE WINDOW!`,
      });
    } else if (kind === 'blackout_stalk') {
      this.emit({ type: 'sfx', id: 'radio_squelch', spatial: 'left' });
      this.setSubtitle('RADIO [STATIC]: "...Booth Nine... we cut the line... turn around..."', 6.5);
      this.tripBreaker();
      this.breachPhase = 'stalking_rear';
      this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.twistBlackoutStalkSec);
      this.prowlerProgress = 0.05;
      this.emit({ type: 'breach_start', text: 'rear' });
      this.emit({ type: 'sfx', id: 'wet_footsteps_prowl', spatial: 'rear' });
      this.emit({ type: 'toast', text: 'BREAKER SABOTAGED! TURN REAR [TAB], HOLD [B] TO RESTORE POWER & LOCK DOOR!' });
    } else if (kind === 'false_headlights') {
      this.lightning = 0.72;
      this.cameraShake = Math.max(this.cameraShake, 0.26);
      this.emit({ type: 'sfx', id: 'car_approach_wet', spatial: 'right' });
      this.emit({ type: 'sfx', id: 'glass_scratch', spatial: 'front' });
      this.setSubtitle('...headlights vanished in the fog... something is at the front glass...', 5.0);
      this.breachPhase = 'scratching_front';
      this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.twistFalseHeadlightsSec);
      this.frontLungeProgress = 0.18;
      this.emit({ type: 'breach_start', text: 'front' });
      this.emit({ type: 'toast', text: 'SOMETHING SPRUNG OUT OF THE FOG AT THE FRONT GLASS!' });
    }
  }

  togglePassInspect(force?: boolean): void {
    if (this.mode !== 'playing') return;
    if (!this.passInTray) {
      this.emit({ type: 'toast', text: 'WAIT FOR VEHICLE TO STOP - NO PASS IN TRAY YET' });
      return;
    }
    const want = force !== undefined ? force : !this.passInspected;
    this.passInspected = want;
    if (want) {
      this.clipboardOpen = false;
      this.helpOpen = false;
      this.checks.pass = true;
      this.emit({ type: 'sfx', id: 'switch_click' });
    }
    this.advanceTutorial();
  }

  toggleClipboard(force?: boolean): void {
    if (this.mode !== 'playing') return;
    const want = force !== undefined ? force : !this.clipboardOpen;
    this.clipboardOpen = want;
    if (want) {
      this.passInspected = false;
      this.helpOpen = false;
      this.unreadBoloCount = 0;
      this.emit({ type: 'sfx', id: 'switch_click' });
    }
    this.advanceTutorial();
  }

  pressIntercomTalk(): void {
    if (this.mode !== 'playing') return;
    this.emit({ type: 'sfx', id: 'radio_squelch' });
    const enc = this.currentEncounter;
    if (!enc || this.carPhase !== 'stopped') {
      this.emit({ type: 'toast', text: 'INTERCOM: NO VEHICLE AT WINDOW' });
      return;
    }
    this.askedIntercom = true;
    this.checks.intercom = true;
    const distorted =
      enc.anomaly === 'final_mimic' ||
      enc.anomaly === 'cold_impostor_cop' ||
      enc.anomaly === 'expired_northbound';
    this.emit({
      type: 'driver_voice',
      id: enc.askAudio,
      text: enc.askSubtitle,
      speaker: enc.driverName,
      distorted,
    });
    this.setSubtitle(enc.askSubtitle, 7.5);
    if (enc.isAnomaly) {
      this.dread = Math.min(1, this.dread + 0.14);
    }
    this.advanceTutorial();
  }

  approveVehicle(): void {
    if (this.mode !== 'playing') return;
    const enc = this.currentEncounter;
    if (!enc || this.carPhase !== 'stopped' || this.decisionMade !== 'none') return;
    if (this.shutterClosed) {
      this.emit({ type: 'toast', text: 'OPEN STEEL SHUTTER FIRST TO CLEAR LANE' });
      return;
    }

    this.decisionMade = 'approved';
    this.gateOpen = true;
    this.passInTray = false;
    this.passInspected = false;
    this.carPhase = 'departing_forward';
    this.carSpeed = 0;
    this.stats.vehiclesProcessed++;
    this.emit({ type: 'sfx', id: 'gate_lift', spatial: 'left' });
    this.emit({ type: 'sfx', id: 'car_depart_wet', spatial: 'left' });

    if (!enc.isAnomaly) {
      this.stats.correctApprovals++;
      this.recordDecision(enc, 'approved', true, 'Passed all 5 rules');
      this.dread = Math.max(0.08, this.dread - 0.12);
      this.emit({ type: 'toast', text: `LANE CLEARED - ${enc.driverName.toUpperCase()} PASSED ALL 5 RULES` });
    } else {
      this.stats.anomaliesMissed++;
      const ruleHit = enc.violatedRules[0] ?? 'ANOMALY CLEARED';
      this.recordDecision(enc, 'approved', false, enc.debriefReason || ruleHit);
      this.dread = Math.min(1.0, this.dread + 0.42);
      this.cameraShake = Math.max(this.cameraShake, 0.35);
      this.emit({ type: 'horror_sting' });
      this.emit({ type: 'toast', text: `VIOLATION: ${ruleHit.toUpperCase()}` });
      this.emit({ type: 'dispatch_voice', id: 'disp_breach_warn', text: 'DISPATCH: "Booth 9! Our sensor shows you just cleared an unregistered vehicle! Watch your perimeter!"', speaker: 'DISPATCH' });
      this.setSubtitle('DISPATCH: "Booth 9! You just let an anomaly past the gate! Watch your perimeter!"', 6.5);
      // Even 1 missed anomaly returns between cars to sabotage Booth 9!
      this.pendingRetributionTwist = true;
      if (this.stats.anomaliesMissed >= 2 || enc.anomaly === 'final_mimic') {
        this.pendingFinalRetribution = true;
      }
    }
    this.finishFirstCar();
  }

  denyVehicle(): void {
    if (this.mode !== 'playing') return;
    const enc = this.currentEncounter;
    if (!enc || this.carPhase !== 'stopped' || this.decisionMade !== 'none') return;

    this.decisionMade = 'denied';
    this.denyLampTimer = SHIFT_CONFIG.denyLampDurationSec;
    this.passInTray = false;
    this.passInspected = false;
    this.stats.vehiclesProcessed++;
    this.emit({ type: 'sfx', id: 'switch_click' });

    if (!enc.isAnomaly) {
      this.stats.civiliansDenied++;
      this.recordDecision(enc, 'denied', false, 'False citation (valid Harbor Cove resident)');
      this.carPhase = 'reversing_out';
      this.carSpeed = 0;
      this.emit({ type: 'sfx', id: 'car_depart_wet', spatial: 'right' });
      this.emit({ type: 'toast', text: `CITATION: ${enc.driverName.toUpperCase()} PASSED ALL 5 RULES (VALID RESIDENT)` });
    } else {
      this.stats.correctDenials++;
      this.recordDecision(enc, 'denied', true, enc.violatedRules[0] ?? 'Anomaly rejected');
      if (enc.breachBehavior === 'none') {
        this.carPhase = 'reversing_out';
        this.carSpeed = 0;
        this.emit({ type: 'sfx', id: 'car_depart_wet', spatial: 'right' });
        this.emit({ type: 'toast', text: 'ANOMALY DENIED - VEHICLE REVERSING' });
      } else {
        this.beginBreach(enc);
      }
    }
    this.finishFirstCar();
  }

  private checkThermalDiscovery(): void {
    const enc = this.currentEncounter;
    if (!enc || this.carPhase !== 'stopped' || this.crtChannel !== 'thermal' || this.breakerTripped) return;
    this.checks.thermal = true;
    if (enc.isAnomaly && !this.thermalSpottedThisCar) {
      this.thermalSpottedThisCar = true;
      this.stats.anomaliesSpottedThermal++;
      this.dread = Math.min(1.0, this.dread + 0.24);
      if (enc.anomaly === 'backseat_stowaways' || enc.anomaly === 'bolo_white_van' || enc.anomaly === 'dead_ambulance') {
        this.emit({ type: 'horror_sting' });
        this.cameraShake = Math.max(this.cameraShake, 0.22);
      }
    }
  }

  private checkRearDecoyDiscovery(): void {
    const enc = this.currentEncounter;
    if (!enc || this.carPhase !== 'stopped' || this.breakerTripped) return;
    if (enc.anomaly === 'rear_decoy_stalker' && !this.rearDecoySpottedThisCar && this.prowlerProgress > 0.08) {
      this.rearDecoySpottedThisCar = true;
      this.dread = Math.min(1.0, this.dread + 0.34);
      this.cameraShake = Math.max(this.cameraShake, 0.28);
      this.emit({ type: 'horror_sting' });
      this.emit({ type: 'toast', text: 'MOVEMENT DETECTED IN REAR ALLEY ON CAM-02...' });
    }
  }

  private checkFloodlightDiscovery(): void {
    const enc = this.currentEncounter;
    if (!enc || this.carPhase !== 'stopped' || !this.floodlightOn || this.breakerTripped) return;
    this.checks.flood = true;
    if (enc.floodlightReveal && !this.floodRevealedThisCar) {
      this.floodRevealedThisCar = true;
      this.stats.anomaliesSpottedFlood++;
      this.dread = Math.min(1.0, this.dread + 0.30);
      this.cameraShake = Math.max(this.cameraShake, 0.32);
      this.emit({ type: 'horror_sting' });
      if (enc.anomaly === 'backseat_stowaways') {
        this.emit({ type: 'toast', text: 'SOMETHING SHIFTED BEHIND THE FRONT HEADRESTS...' });
      } else if (enc.anomaly === 'expired_northbound') {
        this.emit({ type: 'toast', text: 'THE DRIVER FLINCHED VIOLENTLY FROM THE FLOODLIGHT...' });
      }
    }
  }

  private beginBreach(enc: EncounterSpec): void {
    const priorProwlerProgress = this.prowlerProgress;
    this.dread = Math.min(1.0, this.dread + 0.45);
    this.breachStage = 0;
    this.prowlerProgress = 0;
    this.frontLungeProgress = 0;

    if (enc.breachBehavior === 'front_lunge') {
      this.breachPhase = 'scratching_front';
      this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.frontScratchSec);
      this.emit({ type: 'breach_start', text: 'front' });
      this.emit({ type: 'sfx', id: 'glass_scratch', spatial: 'front' });
      this.emit({ type: 'toast', text: 'FRONT BREACH! SLAM THE STEEL SHUTTER [SPACE] NOW!' });
    } else if (enc.breachBehavior === 'rear_stalk') {
      this.carLightsOn = false;
      const alreadyCreeping = enc.anomaly === 'rear_decoy_stalker' && priorProwlerProgress > 0.15;
      this.prowlerProgress = alreadyCreeping ? priorProwlerProgress : 0;
      this.breachPhase = alreadyCreeping ? 'stalking_rear' : 'exiting_car';
      this.breachTimer = this.scaleBreachSec(
        alreadyCreeping ? SHIFT_CONFIG.breach.rearDecoyStalkingSec : SHIFT_CONFIG.breach.rearExitingSec,
      );
      this.emit({ type: 'breach_start', text: 'rear' });
      this.emit({ type: 'sfx', id: 'wet_footsteps_prowl', spatial: 'rear' });
      this.emit({ type: 'toast', text: 'REAR BREACH! CHECK REAR CAM [2] & ENGAGE MAG-LOCK [L]!' });
    } else if (enc.breachBehavior === 'dual_siege') {
      this.tripBreaker();
      this.breachPhase = 'exiting_car';
      this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.dualExitingSec);
      this.breachStage = 1;
      this.emit({ type: 'breach_start', text: 'dual' });
      this.emit({ type: 'sfx', id: 'wet_footsteps_prowl', spatial: 'rear' });
      this.emit({ type: 'toast', text: 'DUAL SIEGE & BLACKOUT! TURN REAR [TAB], HOLD [B] FOR POWER & ENGAGE MAG-LOCK [L]!' });
    }
  }

  private tripBreaker(): void {
    if (this.breakerTripped) return;
    const hadBolt = this.rearDeadboltLocked;
    this.breakerTripped = true;
    this.breakerTripsCount++;
    this.breakerResetProgress = 0;
    this.breakerResetHolding = false;
    this.floodlightOn = false;
    // Electromagnetic Mag-Lock loses 240V AC hold immediately on blackout!
    this.rearDeadboltLocked = false;
    this.cameraShake = Math.max(this.cameraShake, 0.34);
    this.emit({ type: 'breaker_trip' });
    this.emit({ type: 'sfx', id: 'breaker_trip' });
    if (hadBolt) {
      this.emit({ type: 'toast', text: 'POWER LOST - REAR MAG-LOCK POPPED UNLOCKED!' });
    }
  }

  private triggerJumpscare(origin: 'front' | 'rear', cause: string, detail: string): void {
    this.mode = 'jumpscare';
    this.jumpscareOrigin = origin;
    this.jumpscareTimer = SHIFT_CONFIG.jumpscareDurationSec;
    this.scareIntensity = 1.0;
    this.cameraShake = 1.0;
    this.deathCause = cause;
    this.deathDetail = detail;
    this.passInspected = false;
    this.clipboardOpen = false;
    this.helpOpen = false;
    this.emit({ type: 'jumpscare', text: origin });
    this.emit({ type: 'sfx', id: 'breach_jumpscare' });
  }

  private spawnNextEncounter(): void {
    this.encounterIndex++;
    if (!this.endless && this.encounterIndex >= this.deck.length) {
      this.mode = 'victory';
      this.dread = 0.0;
      this.emit({ type: 'dispatch_voice', id: 'disp_dawn', text: 'DISPATCH: "Booth 9, it is 05:00 AM. Morning relief is pulling onto the ramp. You made it through the night."', speaker: 'DISPATCH' });
      this.setSubtitle('DISPATCH: "Booth 9, it is 05:00 AM. Morning relief is pulling onto the ramp. You made it through the night."', 9.0);
      return;
    }

    if (this.endless && this.autoRandomizeEndless && this.encounterIndex >= this.deck.length) {
      this.endlessWave++;
      const waveSeed = this.shiftSeed > 0 ? (this.shiftSeed + this.endlessWave * 7919) >>> 0 : undefined;
      this.deck = generateShiftDeck({ endless: true, wave: this.endlessWave, seed: waveSeed });
      this.encounterIndex = 0;
      this.scheduleShiftTwists();
    }

    const spec = this.deck[this.encounterIndex % this.deck.length];
    this.currentEncounter = spec;
    this.encounterTimer = 0;
    this.askedIntercom = false;
    this.thermalSpottedThisCar = false;
    this.floodRevealedThisCar = false;
    this.rearDecoySpottedThisCar = false;
    this.prowlerProgress = 0;
    this.frontLungeProgress = 0;
    this.decisionMade = 'none';
    this.gateOpen = false;
    this.passInTray = false;
    this.passInspected = false;
    this.resetCarChecks();

    this.carPhase = 'approaching';
    this.carX = this.briefingPending ? SHIFT_CONFIG.guidedFirstCarSpawnX : SHIFT_CONFIG.carSpawnX;
    this.carSpeed = SHIFT_CONFIG.carApproachSpeed;
    this.carLightsOn = spec.hasHeadlights;

    if (
      (spec.anomaly === 'bolo_white_van' || this.encounterIndex === 5) &&
      this.breakerTripsCount === 0
    ) {
      this.tripBreaker();
      this.emit({ type: 'toast', text: 'POWER OUT! TURN AROUND [TAB] & RESET FUSE BREAKER [B]!' });
    }

    const isFirstIntro = this.encounterIndex === 0 && spec.preDispatch?.audio === 'disp_intro';
    if (spec.preDispatch && !isFirstIntro) {
      this.emit({ type: 'sfx', id: 'radio_squelch' });
      this.emit({
        type: 'dispatch_voice',
        id: spec.preDispatch.audio,
        text: spec.preDispatch.subtitle,
        speaker: 'DISPATCH',
      });
      this.setSubtitle(spec.preDispatch.subtitle, 9.0);
      const boloEntry = spec.preDispatch.boloEntry;
      if (boloEntry && !this.structuredRules.some((r) => r.id === boloEntry.id)) {
        this.structuredRules.push(boloEntry);
        this.unreadBoloCount++;
        this.emit({ type: 'toast', text: `NEW DISPATCH BOLO LOGGED - OPEN RULES [C]` });
      }
    }

    this.emit({ type: 'sfx', id: 'car_approach_wet', spatial: 'right' });
  }

  step(rawDt: number): void {
    const dt = Math.min(SHIFT_CONFIG.maxStepDt, Math.max(SHIFT_CONFIG.minStepDt, rawDt));
    this.elapsed += dt;

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.9);
    this.lightning = Math.max(0, this.lightning - dt * 3.1);
    this.denyLampTimer = Math.max(0, this.denyLampTimer - dt);
    this.briefingHold = Math.max(0, this.briefingHold - dt);
    if (this.subtitleTimer > 0) {
      this.subtitleTimer = Math.max(0, this.subtitleTimer - dt);
      if (this.subtitleTimer === 0) this.subtitleText = '';
    }

    if (this.lightningSecondaryTimer > 0) {
      this.lightningSecondaryTimer -= dt;
      if (this.lightningSecondaryTimer <= 0) {
        this.lightningSecondaryTimer = 0;
        this.lightning = Math.max(this.lightning, SHIFT_CONFIG.lightningDoublePeak);
      }
    }

    this.nextLightningTimer -= dt;
    if (this.nextLightningTimer <= 0) {
      this.nextLightningTimer = 19 + ((Math.sin(this.elapsed * 3.7) * 0.5 + 0.5) * 16);
      this.lightning = 0.96;
      this.lightningSecondaryTimer = SHIFT_CONFIG.lightningDoubleDelaySec;
      this.emit({ type: 'lightning' });
      this.emit({ type: 'sfx', id: 'thunder_coastal', spatial: 'front' });
    }

    if (this.mode === 'jumpscare') {
      this.jumpscareTimer -= dt;
      this.scareIntensity = Math.max(0.35, this.jumpscareTimer / SHIFT_CONFIG.jumpscareDurationSec);
      this.cameraShake = 0.85;
      if (this.jumpscareTimer <= 0) {
        this.mode = 'gameover';
        this.scareIntensity = 0;
      }
      return;
    }

    if (this.mode !== 'playing') {
      this.fluorFlicker = 0.92 + 0.08 * Math.sin(this.elapsed * 29.0);
      return;
    }

    // Hardware physics: Steel Shutter & Hydraulic Gate smooth actuation
    const shutterTarget = this.shutterClosed ? 1 : 0;
    const shutterRate = this.shutterClosed ? SHIFT_CONFIG.shutterCloseRate : SHIFT_CONFIG.shutterOpenRate;
    this.shutterPos += Math.sign(shutterTarget - this.shutterPos) * Math.min(Math.abs(shutterTarget - this.shutterPos), dt * shutterRate);

    const gateTarget = this.gateOpen ? SHIFT_CONFIG.gateOpenAngleRad : 0.0;
    this.gateAngle += Math.sign(gateTarget - this.gateAngle) * Math.min(Math.abs(gateTarget - this.gateAngle), dt * SHIFT_CONFIG.gateActuationRate);

    const batMult = this.nightmare ? SHIFT_CONFIG.nightmare.batteryDrainMult : 1.0;

    // Floodlight thermal capacitor & Backup Battery dynamics
    if (this.floodlightOn && !this.breakerTripped) {
      this.floodHeat = Math.min(1, this.floodHeat + dt * SHIFT_CONFIG.floodHeatRisePerSec);
      this.backupBattery = Math.max(0, this.backupBattery - dt * SHIFT_CONFIG.floodBatteryDrainPerSec * batMult);
      if (this.floodHeat >= 1) {
        this.floodOverheated = true;
        this.floodlightOn = false;
        this.emit({ type: 'sfx', id: 'breaker_trip' });
        this.emit({ type: 'toast', text: 'FLOODLIGHT OVERHEATED - COOLING DOWN' });
        this.advanceTutorial();
      }
    } else {
      this.floodHeat = Math.max(0, this.floodHeat - dt * SHIFT_CONFIG.floodHeatCoolPerSec);
      if (this.floodOverheated && this.floodHeat < SHIFT_CONFIG.floodRecoverHeat) {
        this.floodOverheated = false;
      }
    }

    // Electromagnetic Rear Mag-Lock thermal coil & battery draw (~14s max continuous hold)
    if (this.rearDeadboltLocked && !this.breakerTripped) {
      this.deadboltHeat = Math.min(1, this.deadboltHeat + dt * SHIFT_CONFIG.magLockHeatRisePerSec);
      this.backupBattery = Math.max(0, this.backupBattery - dt * SHIFT_CONFIG.magLockBatteryDrainPerSec * batMult);
      if (this.deadboltHeat >= 1 || this.backupBattery <= SHIFT_CONFIG.batteryDepletedCutoff) {
        this.rearDeadboltLocked = false;
        if (this.deadboltHeat >= 1) this.deadboltOverheated = true;
        this.emit({ type: 'sfx', id: 'breaker_trip' });
        this.emit({
          type: 'toast',
          text: this.deadboltOverheated
            ? 'MAG-LOCK COIL OVERHEATED - REAR DOOR POPPED UNLOCKED!'
            : 'BACKUP BATTERY EMPTY - REAR MAG-LOCK RELEASED!',
        });
      }
    } else {
      this.deadboltHeat = Math.max(0, this.deadboltHeat - dt * SHIFT_CONFIG.magLockHeatCoolPerSec);
      if (this.deadboltOverheated && this.deadboltHeat <= SHIFT_CONFIG.magLockRecoverHeat) {
        this.deadboltOverheated = false;
      }
    }

    // Physical Hold-to-Reset Fuse Breaker on rear wall (1.6 s continuous hold while facing rear)
    if (this.breakerTripped) {
      if (this.breakerResetHolding && this.station === 'rear') {
        this.breakerResetProgress = Math.min(1, this.breakerResetProgress + dt / SHIFT_CONFIG.breakerHoldDurationSec);
        if (this.breakerResetProgress >= 1) {
          this.resetFuseBreaker();
        }
      } else {
        this.breakerResetProgress = Math.max(0, this.breakerResetProgress - dt * SHIFT_CONFIG.breakerHoldDecayPerSec);
      }
    } else {
      this.breakerResetProgress = 0;
      this.breakerResetHolding = false;
    }

    if (this.shutterClosed) {
      this.backupBattery = Math.max(0, this.backupBattery - dt * SHIFT_CONFIG.shutterBatteryDrainPerSec * batMult);
      if (this.backupBattery <= SHIFT_CONFIG.batteryDepletedCutoff) {
        this.shutterClosed = false;
        this.emit({ type: 'sfx', id: 'shutter_open' });
        this.emit({ type: 'toast', text: 'BACKUP BATTERY EMPTY - 3-SIDED SHUTTER RELEASED!' });
      }
    } else if (!this.floodlightOn && !this.rearDeadboltLocked && !this.breakerTripped) {
      this.backupBattery = Math.min(100, this.backupBattery + dt * SHIFT_CONFIG.batteryRechargePerSec);
    }

    // Fluorescent light flicker reacts strongly to nearby anomalies & breaches
    if (this.breakerTripped) {
      this.fluorFlicker = 0.0;
    } else {
      const anomalyNear =
        this.breachPhase !== 'none' ||
        (this.currentEncounter?.isAnomaly && this.carPhase === 'stopped');
      const jitter = Math.sin(this.elapsed * 43.0) * Math.sin(this.elapsed * 19.7);
      if (anomalyNear && jitter > 0.62) {
        this.fluorFlicker = 0.22 + (1 - this.dread) * 0.35;
      } else {
        this.fluorFlicker = 0.94 + 0.06 * Math.sin(this.elapsed * 24.0);
      }
    }

    const targetDread =
      this.breachPhase !== 'none'
        ? 0.92
        : this.breakerTripped
          ? 0.68
          : this.currentEncounter?.isAnomaly && this.carPhase === 'stopped'
            ? 0.38
            : 0.10;
    this.dread += (targetDread - this.dread) * Math.min(1, dt * 1.4);

    if (this.breachPhase !== 'none') {
      this.stepBreach(dt);
      return;
    }

    if (this.carPhase === 'idle') {
      if (this.pendingFinalRetribution) {
        this.pendingFinalRetribution = false;
        this.pendingRetributionTwist = false;
        this.triggerDeadAirTwist('blackout_stalk');
        return;
      }
      this.nextCarDelay -= dt;
      if (this.nextCarDelay <= 0) {
        // Unscripted Dead-Air twists strike while the highway is completely empty!
        if (!this.tutorialEnabled && this.pendingRetributionTwist) {
          this.pendingRetributionTwist = false;
          this.triggerDeadAirTwist(this.encounterIndex % 2 === 0 ? 'side_knocker' : 'blackout_stalk');
          return;
        }
        const scheduled =
          !this.tutorialEnabled && this.stats.vehiclesProcessed > 0
            ? this.scheduledTwists.get(this.encounterIndex)
            : undefined;
        if (scheduled) {
          this.scheduledTwists.delete(this.encounterIndex);
          this.triggerDeadAirTwist(scheduled);
          return;
        }
        this.spawnNextEncounter();
      }
    } else if (this.carPhase === 'approaching') {
      const stopX = this.getCurrentStopX();
      const dist = this.carX - stopX;
      const desiredSpeed = Math.max(1.1, Math.min(11.0, dist * 0.85));
      this.carSpeed += (desiredSpeed - this.carSpeed) * Math.min(1, dt * 4.0);
      this.carX -= this.carSpeed * dt;
      if (this.currentEncounter?.anomaly === 'final_mimic' && this.carX < stopX + 5.2 && !this.carLightsOn) {
        this.carLightsOn = true;
        this.cameraShake = Math.max(this.cameraShake, 0.25);
        this.emit({ type: 'horror_sting' });
      }
      if (this.carX <= stopX) {
        this.carX = stopX;
        this.carSpeed = 0;
        this.carPhase = 'stopped';
        this.passInTray = true;
        const enc = this.currentEncounter;
        if (enc) {
          this.emit({ type: 'sfx', id: 'radio_squelch' });
          this.emit({
            type: 'driver_voice',
            id: enc.greetAudio,
            text: enc.greetSubtitle,
            speaker: enc.driverName,
            distorted: enc.anomaly === 'final_mimic',
          });
          this.setSubtitle(enc.greetSubtitle, 7.5);
        }
        if (this.station === 'right') {
          this.checks.mirror = true;
        }
        this.checkThermalDiscovery();
        this.checkFloodlightDiscovery();
      }
    } else if (this.carPhase === 'stopped') {
      const enc = this.currentEncounter;
      if (enc) {
        this.encounterTimer += dt;
        this.checkThermalDiscovery();
        this.checkFloodlightDiscovery();

        // Proactive rear-alley stalker decoy: creeps visibly toward rear door on CAM-02 while driver stalls!
        if (enc.anomaly === 'rear_decoy_stalker' && this.decisionMade === 'none') {
          this.prowlerProgress = Math.min(0.68, 0.12 + this.encounterTimer * 0.022);
          if (this.crtChannel === 'rear' || this.station === 'rear') {
            this.checkRearDecoyDiscovery();
          }
        }

        const effPatience = this.nightmare ? enc.patienceSec * SHIFT_CONFIG.nightmare.patienceMult : enc.patienceSec;
        if (enc.isAnomaly && enc.breachBehavior !== 'none' && this.encounterTimer >= effPatience) {
          this.decisionMade = 'denied';
          this.passInTray = false;
          this.passInspected = false;
          this.stats.vehiclesProcessed++;
          this.stats.anomaliesMissed++;
          this.recordDecision(
            enc,
            'denied',
            false,
            `Failed to deny in time - ${enc.violatedRules[0] ?? 'Anomaly attacked'}`,
          );
          this.beginBreach(enc);
        }
      }
    } else if (this.carPhase === 'departing_forward') {
      this.carSpeed = Math.min(13.0, this.carSpeed + dt * 5.2);
      this.carX -= this.carSpeed * dt;
      if (this.carX < SHIFT_CONFIG.carGateCloseX && this.gateOpen) {
        this.gateOpen = false;
      }
      if (this.carX < SHIFT_CONFIG.carDepartExitX) {
        this.carPhase = 'idle';
        this.nextCarDelay = Math.max(SHIFT_CONFIG.departCarDelaySec, this.briefingHold);
      }
    } else if (this.carPhase === 'reversing_out') {
      this.carSpeed = Math.min(8.5, this.carSpeed + dt * 4.2);
      this.carX += this.carSpeed * dt;
      if (this.carX > SHIFT_CONFIG.carReverseExitX) {
        this.carPhase = 'idle';
        this.nextCarDelay = Math.max(SHIFT_CONFIG.reverseCarDelaySec, this.briefingHold);
      }
    }
  }

  private stepBreach(dt: number): void {
    const enc = this.currentEncounter;
    this.breachTimer -= dt;

    if (this.breachPhase === 'exiting_car') {
      this.prowlerProgress = Math.min(0.25, this.prowlerProgress + dt * 0.10);
      if (this.breachTimer <= 0) {
        this.breachPhase = 'stalking_rear';
        this.breachTimer = this.scaleBreachSec(
          this.breachStage === 1 ? SHIFT_CONFIG.breach.dualStalkingSec : SHIFT_CONFIG.breach.rearStalkingSec,
        );
        this.emit({ type: 'sfx', id: 'wet_footsteps_prowl', spatial: 'rear' });
        this.emit({ type: 'toast', text: 'FOOTSTEPS BEHIND BOOTH 9 - CHECK REAR CAM [2] & ENGAGE MAG-LOCK [L]!' });
      }
    } else if (this.breachPhase === 'stalking_rear') {
      this.prowlerProgress = Math.min(1.0, this.prowlerProgress + dt * 0.16);
      if (this.breachTimer <= 0) {
        this.breachPhase = 'pounding_rear';
        this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.rearPoundingSec);
        this.cameraShake = Math.max(this.cameraShake, 0.52);
        this.emit({ type: 'sfx', id: 'door_pound_steel', spatial: 'rear' });
      }
    } else if (this.breachPhase === 'pounding_rear') {
      this.prowlerProgress = 1.0;
      if (this.breachTimer <= 0) {
        if (!this.rearDeadboltLocked || this.breakerTripped) {
          this.triggerJumpscare(
            'rear',
            'REAR STEEL DOOR BREACHED',
            this.activeTwist !== 'none'
              ? 'Something crept out of the dark between cars and forced the unbolted rear steel door.'
              : enc
                ? `${enc.driverName} circled behind Booth 9 while the rear Mag-Lock was off. ${enc.debriefReason}`
                : 'An anomaly entered through the unlocked rear steel door.',
          );
          return;
        }
        this.cameraShake = Math.max(this.cameraShake, 0.65);
        this.stats.breachesSurvived++;
        this.emit({ type: 'breach_blocked', text: 'rear' });
        this.emit({ type: 'sfx', id: 'door_pound_steel', spatial: 'rear' });
        if (this.breachStage === 1) {
          this.breachStage = 2;
          this.breachPhase = 'scratching_front';
          this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.frontScratchSec);
          this.emit({ type: 'sfx', id: 'glass_scratch', spatial: 'front' });
          this.emit({ type: 'toast', text: 'REAR DOOR HELD! IT IS MOVING TO THE FRONT WINDOW - SLAM 3-SIDED SHUTTER [SPACE]!' });
        } else {
          this.breachPhase = 'retreating';
          this.breachTimer = SHIFT_CONFIG.breach.retreatRearFrontSec;
          this.emit({ type: 'toast', text: 'MAG-LOCK HELD - RELEASE [L] TO COOL COIL AS IT RETREATS' });
        }
      }
    } else if (this.breachPhase === 'side_knocking') {
      this.sideLungeProgress = Math.min(1.0, this.sideLungeProgress + dt * 0.30);
      if (this.breachTimer <= 0) {
        if (this.shutterPos < SHIFT_CONFIG.shutterBlockThreshold) {
          this.triggerJumpscare(
            'front',
            `${this.sideBreachSide.toUpperCase()} SIDE WINDOW BREACHED`,
            `An entity crawled out of the fog and smashed through the ${this.sideBreachSide} side glass before the 3-Sided Blast Shutter [SPACE] dropped.`,
          );
          return;
        }
        this.cameraShake = Math.max(this.cameraShake, 0.72);
        this.stats.breachesSurvived++;
        this.emit({ type: 'breach_blocked', text: 'side' });
        this.emit({ type: 'sfx', id: 'door_pound_steel', spatial: this.sideBreachSide });
        this.breachPhase = 'retreating';
        this.breachTimer = SHIFT_CONFIG.breach.retreatSideSec;
        this.emit({ type: 'toast', text: '3-SIDED BLAST SHUTTER HELD - SIDE WINDOW CLEAR!' });
      }
    } else if (this.breachPhase === 'scratching_front') {
      this.frontLungeProgress = Math.min(0.65, this.frontLungeProgress + dt * 0.24);
      if (this.breachTimer <= 0) {
        this.breachPhase = 'front_lunge';
        this.breachTimer = this.scaleBreachSec(SHIFT_CONFIG.breach.frontLungeSec);
        this.cameraShake = Math.max(this.cameraShake, 0.45);
        this.emit({ type: 'horror_sting' });
      }
    } else if (this.breachPhase === 'front_lunge') {
      this.frontLungeProgress = Math.min(1.0, this.frontLungeProgress + dt * 0.65);
      if (this.breachTimer <= 0) {
        if (this.shutterPos < SHIFT_CONFIG.shutterBlockThreshold) {
          this.triggerJumpscare(
            'front',
            'SERVICE WINDOW BREACHED',
            this.activeTwist !== 'none'
              ? 'Something rushed out of the empty fog and shattered the front service glass before the 3-Sided Blast Shutter closed.'
              : enc
                ? `The entity shattered the service glass before the steel shutter dropped. ${enc.debriefReason}`
                : 'The service glass failed before the emergency shutter closed.',
          );
          return;
        }
        this.cameraShake = Math.max(this.cameraShake, 0.75);
        this.stats.breachesSurvived++;
        this.emit({ type: 'breach_blocked', text: 'front' });
        this.emit({ type: 'sfx', id: 'door_pound_steel', spatial: 'front' });
        this.breachPhase = 'retreating';
        this.breachTimer = SHIFT_CONFIG.breach.retreatRearFrontSec;
        this.emit({
          type: 'toast',
          text: this.activeTwist !== 'none' ? '3-SIDED SHUTTER HELD! ENTITY RETREATING INTO FOG...' : 'STEEL SHUTTER HELD! VEHICLE REVERSING INTO FOG...',
        });
      }
    } else if (this.breachPhase === 'retreating') {
      this.prowlerProgress = Math.max(0, this.prowlerProgress - dt * 0.55);
      this.frontLungeProgress = Math.max(0, this.frontLungeProgress - dt * 0.85);
      this.sideLungeProgress = Math.max(0, this.sideLungeProgress - dt * 0.85);
      if (this.breachTimer <= 0) {
        this.breachPhase = 'none';
        this.breachStage = 0;
        this.activeTwist = 'none';
        this.prowlerProgress = 0;
        this.frontLungeProgress = 0;
        this.sideLungeProgress = 0;
        if (this.carPhase === 'stopped') {
          this.carPhase = 'reversing_out';
          this.carSpeed = 0;
          this.emit({ type: 'sfx', id: 'car_depart_wet', spatial: 'right' });
        } else {
          this.carPhase = 'idle';
          this.nextCarDelay = SHIFT_CONFIG.retreatCarDelaySec;
        }
      }
    }
  }
}
