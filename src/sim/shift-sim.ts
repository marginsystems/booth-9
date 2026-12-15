import { BASE_SHIFT_RULES, CORE_SHIFT_RULES, generateShiftDeck, SHIFT_ENCOUNTERS } from './encounters.ts';
import { VEHICLE_STOP_X } from './vehicle-layout.ts';
import type {
  BreachPhase,
  CameraStation,
  CarInspectionChecks,
  CarPhase,
  CrtChannel,
  EncounterSpec,
  GameMode,
  ShiftRuleEntry,
  ShiftStats,
  SimEvent,
  TutorialStepId,
} from './types.ts';

export class ShiftSim {
  mode: GameMode = 'title';
  endless = false;
  elapsed = 0;

  // Interactive First-Shift Guided Tutorial state
  tutorialEnabled = false;
  tutorialStep: TutorialStepId = 'complete';
  private tutorialSawRulesOpen = false;
  private tutorialSawPassOpen = false;

  // Encounter progression
  private deck: EncounterSpec[] = SHIFT_ENCOUNTERS;
  private autoRandomizeEndless = false;
  private endlessWave = 0;
  encounterIndex = -1;
  currentEncounter: EncounterSpec | null = null;
  nextCarDelay = 0;
  encounterTimer = 0;
  activeRules: string[] = [...BASE_SHIFT_RULES];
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

  // Breach / Horror Entity state
  breachPhase: BreachPhase = 'none';
  breachTimer = 0;
  breachStage = 0; // Used for multi-phase dual siege (Car 9)
  prowlerProgress = 0; // 0 = far pine line, 1 = pressed right against rear steel door
  frontLungeProgress = 0; // 0 = inside car, 1 = slammed against front window glass
  pendingFinalRetribution = false;

  // Booth hardware state
  station: CameraStation = 'center';
  crtChannel: CrtChannel = 'thermal';
  floodlightOn = false;
  floodHeat = 0; // 0..1
  floodOverheated = false;
  shutterClosed = false;
  shutterPos = 0; // 0 open .. 1 closed
  rearDeadboltLocked = false;
  gateOpen = false;
  gateAngle = 0; // 0 closed .. 1.32 rad open
  denyLampTimer = 0;
  backupBattery = 100; // 0..100
  breakerTripped = false;
  breakerTripsCount = 0;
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
  fluorFlicker = 1; // 0..1 brightness multiplier
  subtitleText = '';
  subtitleTimer = 0;
  deathCause = '';
  deathDetail = '';
  jumpscareTimer = 0;
  jumpscareOrigin: 'front' | 'rear' = 'front';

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

  startShift(endless = false, guidedTutorial = false, deck?: EncounterSpec[]): void {
    this.mode = 'playing';
    this.endless = endless;
    this.elapsed = 0;
    this.deck = deck && deck.length > 0 ? deck : SHIFT_ENCOUNTERS;
    this.autoRandomizeEndless = endless && deck !== undefined;
    this.endlessWave = 0;

    this.tutorialEnabled = !endless && guidedTutorial;
    this.tutorialStep = this.tutorialEnabled ? 'open_rules' : 'complete';
    this.tutorialSawRulesOpen = false;
    this.tutorialSawPassOpen = false;

    this.encounterIndex = -1;
    this.currentEncounter = null;
    this.nextCarDelay = 4.2;
    this.encounterTimer = 0;
    this.activeRules = [...BASE_SHIFT_RULES];
    this.structuredRules = [...CORE_SHIFT_RULES];
    this.unreadBoloCount = 0;
    this.askedIntercom = false;
    this.thermalSpottedThisCar = false;
    this.floodRevealedThisCar = false;
    this.rearDecoySpottedThisCar = false;
    this.decisionMade = 'none';
    this.resetCarChecks();

    this.carPhase = 'idle';
    this.carX = 36.0;
    this.carSpeed = 0;
    this.carLightsOn = true;

    this.breachPhase = 'none';
    this.breachTimer = 0;
    this.breachStage = 0;
    this.prowlerProgress = 0;
    this.frontLungeProgress = 0;
    this.pendingFinalRetribution = false;

    this.station = 'center';
    this.crtChannel = 'thermal';
    this.floodlightOn = false;
    this.floodHeat = 0;
    this.floodOverheated = false;
    this.shutterClosed = false;
    this.shutterPos = 0;
    this.rearDeadboltLocked = false;
    this.gateOpen = false;
    this.gateAngle = 0;
    this.denyLampTimer = 0;
    this.backupBattery = 100;
    this.breakerTripped = false;
    this.breakerTripsCount = 0;
    this.passInTray = false;
    this.passInspected = false;
    this.clipboardOpen = false;
    this.helpOpen = false;

    this.dread = 0.08;
    this.scareIntensity = 0;
    this.cameraShake = 0;
    this.lightning = 0;
    this.nextLightningTimer = 16;
    this.fluorFlicker = 1;
    this.subtitleText = '';
    this.subtitleTimer = 0;
    this.deathCause = '';
    this.deathDetail = '';
    this.jumpscareTimer = 0;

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

    const intro = SHIFT_ENCOUNTERS[0].preDispatch;
    if (intro) {
      this.emit({ type: 'sfx', id: 'radio_squelch' });
      this.emit({ type: 'dispatch_voice', id: intro.audio, text: intro.subtitle, speaker: 'DISPATCH' });
      this.setSubtitle(intro.subtitle, 10.5);
    }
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
      if (next !== 'center') {
        this.passInspected = false;
      }
      if (next !== 'left') {
        this.clipboardOpen = false;
      }
    }
    if (next === 'right' && this.carPhase === 'stopped') {
      this.checks.mirror = true;
      if (this.tutorialEnabled && this.tutorialStep === 'check_flood_mirror' && this.checks.flood) {
        this.tutorialStep = 'ask_intercom';
      }
    }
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

    // Advance guided tutorial steps when player tries Plate Cam (3) then Thermal FLIR (1)
    if (this.tutorialEnabled) {
      if (this.tutorialStep === 'check_plate' && ch === 'approach') {
        this.tutorialStep = 'check_thermal';
      } else if (this.tutorialStep === 'check_thermal' && ch === 'thermal') {
        this.tutorialStep = 'check_flood_mirror';
      }
    }
  }

  toggleFloodlight(force?: boolean): void {
    if (this.mode !== 'playing') return;
    if (this.breakerTripped) {
      this.emit({ type: 'toast', text: 'POWER OFFLINE - RESET BREAKER ON REAR RIGHT WALL (TAB -> B)' });
      this.emit({ type: 'sfx', id: 'switch_click' });
      return;
    }
    const want = force !== undefined ? force : !this.floodlightOn;
    if (want && (this.floodOverheated || this.backupBattery <= 1)) {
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
        if (this.tutorialEnabled && this.tutorialStep === 'check_flood_mirror' && this.checks.mirror) {
          this.tutorialStep = 'ask_intercom';
        }
      }
    }
  }

  toggleShutter(force?: boolean): void {
    if (this.mode !== 'playing') return;
    const want = force !== undefined ? force : !this.shutterClosed;
    if (want && this.backupBattery <= 2) {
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
    if (want !== this.rearDeadboltLocked) {
      this.rearDeadboltLocked = want;
      this.emit({ type: 'sfx', id: 'switch_click' });
      this.emit({
        type: 'toast',
        text: want ? 'REAR STEEL DEADBOLT ENGAGED' : 'REAR STEEL DEADBOLT UNLOCKED',
      });
    }
  }

  resetFuseBreaker(): void {
    if (this.mode !== 'playing') return;
    if (!this.breakerTripped) {
      this.emit({ type: 'sfx', id: 'switch_click' });
      return;
    }
    this.breakerTripped = false;
    this.fluorFlicker = 0.2;
    this.emit({ type: 'sfx', id: 'floodlight_clunk' });
    this.emit({ type: 'toast', text: 'BOOTH POWER RESTORED' });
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
      if (this.tutorialEnabled && this.tutorialStep === 'check_pass') {
        this.tutorialSawPassOpen = true;
      }
    } else if (this.tutorialEnabled && this.tutorialStep === 'check_pass' && this.tutorialSawPassOpen) {
      this.tutorialStep = 'check_plate';
    }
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
      if (this.tutorialEnabled && this.tutorialStep === 'open_rules') {
        this.tutorialSawRulesOpen = true;
      }
    } else if (this.tutorialEnabled && this.tutorialStep === 'open_rules' && this.tutorialSawRulesOpen) {
      this.tutorialStep = 'check_pass';
    }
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
    if (this.tutorialEnabled && this.tutorialStep === 'ask_intercom') {
      this.tutorialStep = 'make_decision';
    }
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
    this.emit({ type: 'sfx', id: 'gate_lift' });
    this.emit({ type: 'sfx', id: 'car_depart_wet' });

    if (this.tutorialEnabled && this.encounterIndex === 0) {
      this.tutorialEnabled = false;
      this.tutorialStep = 'complete';
    }

    if (!enc.isAnomaly) {
      this.stats.correctApprovals++;
      this.dread = Math.max(0.08, this.dread - 0.12);
      this.emit({ type: 'toast', text: `LANE CLEARED - ${enc.driverName.toUpperCase()} PASSED ALL 5 RULES` });
    } else {
      this.stats.anomaliesMissed++;
      this.dread = Math.min(1.0, this.dread + 0.42);
      this.cameraShake = Math.max(this.cameraShake, 0.35);
      this.emit({ type: 'horror_sting' });
      const ruleHit = enc.violatedRules[0] ?? 'ANOMALY CLEARED';
      this.emit({ type: 'toast', text: `VIOLATION: ${ruleHit.toUpperCase()}` });
      this.emit({ type: 'dispatch_voice', id: 'disp_breach_warn', text: 'DISPATCH: "Booth 9! Our sensor shows you just cleared an unregistered vehicle! Lock your back door right now!"', speaker: 'DISPATCH' });
      this.setSubtitle('DISPATCH: "Booth 9! You just let an anomaly past the gate! Lock your back door!"', 6.5);
      if (this.stats.anomaliesMissed >= 2 || enc.anomaly === 'final_mimic') {
        this.pendingFinalRetribution = true;
      }
    }
  }

  denyVehicle(): void {
    if (this.mode !== 'playing') return;
    const enc = this.currentEncounter;
    if (!enc || this.carPhase !== 'stopped' || this.decisionMade !== 'none') return;

    this.decisionMade = 'denied';
    this.denyLampTimer = 3.2;
    this.passInTray = false;
    this.passInspected = false;
    this.stats.vehiclesProcessed++;
    this.emit({ type: 'sfx', id: 'switch_click' });

    if (this.tutorialEnabled && this.encounterIndex === 0) {
      this.tutorialEnabled = false;
      this.tutorialStep = 'complete';
    }

    if (!enc.isAnomaly) {
      this.stats.civiliansDenied++;
      this.carPhase = 'reversing_out';
      this.carSpeed = 0;
      this.emit({ type: 'sfx', id: 'car_depart_wet' });
      this.emit({ type: 'toast', text: `CITATION: ${enc.driverName.toUpperCase()} PASSED ALL 5 RULES (VALID RESIDENT)` });
    } else {
      this.stats.correctDenials++;
      if (enc.breachBehavior === 'none') {
        this.carPhase = 'reversing_out';
        this.carSpeed = 0;
        this.emit({ type: 'sfx', id: 'car_depart_wet' });
        this.emit({ type: 'toast', text: 'ANOMALY DENIED - VEHICLE REVERSING' });
      } else {
        this.beginBreach(enc);
      }
    }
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
      this.emit({ type: 'toast', text: 'CAM-02 ALERT: ENTITY STALKING REAR ALLEY WHILE DRIVER STALLS - DENY [X] & BOLT DOOR [TAB -> L]!' });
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
        this.emit({ type: 'toast', text: 'RULE 3 & 4 VIOLATION: STOWAWAYS IN BACKSEAT - DENY [X] & SLAM SHUTTER [SPACE]!' });
      } else if (enc.anomaly === 'expired_northbound') {
        this.emit({ type: 'toast', text: 'RULE 4 VIOLATION: PHOTOPHOBIC FLINCH UNDER FLOODLIGHT - DENY [X] NOW!' });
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
      this.breachTimer = 3.2;
      this.emit({ type: 'breach_start', text: 'front' });
      this.emit({ type: 'sfx', id: 'glass_scratch' });
      this.emit({ type: 'toast', text: 'FRONT BREACH! SLAM THE STEEL SHUTTER [SPACE] NOW!' });
    } else if (enc.breachBehavior === 'rear_stalk') {
      this.carLightsOn = false;
      // If a rear_decoy_stalker was already creeping up on CAM-02, continue seamlessly from its current distance!
      const alreadyCreeping = enc.anomaly === 'rear_decoy_stalker' && priorProwlerProgress > 0.15;
      this.prowlerProgress = alreadyCreeping ? priorProwlerProgress : 0;
      this.breachPhase = alreadyCreeping ? 'stalking_rear' : 'exiting_car';
      this.breachTimer = alreadyCreeping ? 3.8 : 2.6;
      this.emit({ type: 'breach_start', text: 'rear' });
      this.emit({ type: 'sfx', id: 'wet_footsteps_prowl' });
      this.emit({ type: 'toast', text: 'REAR BREACH! CHECK CAM-02 [2] & LOCK REAR DEADBOLT [TAB -> L]!' });
    } else if (enc.breachBehavior === 'dual_siege') {
      this.tripBreaker();
      this.breachPhase = 'exiting_car';
      this.breachTimer = 2.8;
      this.breachStage = 1;
      this.emit({ type: 'breach_start', text: 'dual' });
      this.emit({ type: 'sfx', id: 'wet_footsteps_prowl' });
      this.emit({ type: 'toast', text: 'DUAL SIEGE! LOCK REAR DOOR [TAB -> L] THEN PREPARE SHUTTER [SPACE]!' });
    }
  }

  private tripBreaker(): void {
    if (this.breakerTripped) return;
    this.breakerTripped = true;
    this.breakerTripsCount++;
    this.floodlightOn = false;
    this.cameraShake = Math.max(this.cameraShake, 0.30);
    this.emit({ type: 'breaker_trip' });
    this.emit({ type: 'sfx', id: 'breaker_trip' });
  }

  private triggerJumpscare(origin: 'front' | 'rear', cause: string, detail: string): void {
    this.mode = 'jumpscare';
    this.jumpscareOrigin = origin;
    this.jumpscareTimer = 1.65;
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
      this.deck = generateShiftDeck({ endless: true, wave: this.endlessWave });
      this.encounterIndex = 0;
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
    this.carX = 34.0;
    this.carSpeed = 10.5;
    this.carLightsOn = spec.hasHeadlights;

    // Dramatic mid-shift breaker trip right before an abandoned van BOLO (or 5th/6th late-night vehicle!)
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
      if (spec.preDispatch.ruleAdd && !this.activeRules.includes(spec.preDispatch.ruleAdd)) {
        this.activeRules.push(spec.preDispatch.ruleAdd);
      }
      if (
        spec.preDispatch.boloEntry &&
        !this.structuredRules.some((r) => r.id === spec.preDispatch!.boloEntry!.id)
      ) {
        this.structuredRules.push(spec.preDispatch.boloEntry);
        this.unreadBoloCount++;
        this.emit({ type: 'toast', text: `NEW DISPATCH BOLO LOGGED - OPEN RULES [C]` });
      }
    }

    this.emit({ type: 'sfx', id: 'car_approach_wet' });
  }

  step(rawDt: number): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.9);
    this.lightning = Math.max(0, this.lightning - dt * 2.8);
    this.denyLampTimer = Math.max(0, this.denyLampTimer - dt);
    if (this.subtitleTimer > 0) {
      this.subtitleTimer = Math.max(0, this.subtitleTimer - dt);
      if (this.subtitleTimer === 0) this.subtitleText = '';
    }

    this.nextLightningTimer -= dt;
    if (this.nextLightningTimer <= 0) {
      this.nextLightningTimer = 19 + ((Math.sin(this.elapsed * 3.7) * 0.5 + 0.5) * 16);
      this.lightning = 0.92;
      this.emit({ type: 'lightning' });
      this.emit({ type: 'sfx', id: 'thunder_coastal' });
    }

    if (this.mode === 'jumpscare') {
      this.jumpscareTimer -= dt;
      this.scareIntensity = Math.max(0.35, this.jumpscareTimer / 1.65);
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
    const shutterRate = this.shutterClosed ? 5.2 : 1.9;
    this.shutterPos += Math.sign(shutterTarget - this.shutterPos) * Math.min(Math.abs(shutterTarget - this.shutterPos), dt * shutterRate);

    const gateTarget = this.gateOpen ? 1.30 : 0.0;
    this.gateAngle += Math.sign(gateTarget - this.gateAngle) * Math.min(Math.abs(gateTarget - this.gateAngle), dt * 1.85);

    // Floodlight thermal capacitor & Backup Battery dynamics
    if (this.floodlightOn && !this.breakerTripped) {
      this.floodHeat = Math.min(1, this.floodHeat + dt * 0.16);
      this.backupBattery = Math.max(0, this.backupBattery - dt * 2.4);
      if (this.floodHeat >= 1) {
        this.floodOverheated = true;
        this.floodlightOn = false;
        this.emit({ type: 'sfx', id: 'breaker_trip' });
        this.emit({ type: 'toast', text: 'FLOODLIGHT OVERHEATED - COOLING DOWN' });
      }
    } else {
      this.floodHeat = Math.max(0, this.floodHeat - dt * 0.19);
      if (this.floodOverheated && this.floodHeat < 0.40) {
        this.floodOverheated = false;
      }
    }

    if (this.shutterClosed) {
      this.backupBattery = Math.max(0, this.backupBattery - dt * 5.8);
      if (this.backupBattery <= 0.1) {
        this.shutterClosed = false;
        this.emit({ type: 'sfx', id: 'shutter_open' });
        this.emit({ type: 'toast', text: 'BACKUP BATTERY EMPTY - SHUTTER RELEASED!' });
      }
    } else if (!this.floodlightOn && !this.breakerTripped) {
      this.backupBattery = Math.min(100, this.backupBattery + dt * 4.8);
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
        this.breachPhase = 'stalking_rear';
        this.breachTimer = 4.2;
        this.prowlerProgress = 0.2;
        this.emit({ type: 'breach_start', text: 'rear' });
        this.emit({ type: 'sfx', id: 'wet_footsteps_prowl' });
        this.emit({ type: 'toast', text: 'IT CAME BACK FOR BOOTH 9 - CHECK CAM-02 [2] & LOCK REAR DOOR [TAB -> L]!' });
        return;
      }
      this.nextCarDelay -= dt;
      if (this.nextCarDelay <= 0) {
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
        const enc = this.currentEncounter!;
        this.emit({ type: 'sfx', id: 'radio_squelch' });
        this.emit({
          type: 'driver_voice',
          id: enc.greetAudio,
          text: enc.greetSubtitle,
          speaker: enc.driverName,
          distorted: enc.anomaly === 'final_mimic',
        });
        this.setSubtitle(enc.greetSubtitle, 7.5);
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

        if (enc.isAnomaly && enc.breachBehavior !== 'none' && this.encounterTimer >= enc.patienceSec) {
          this.decisionMade = 'denied';
          this.passInTray = false;
          this.passInspected = false;
          this.beginBreach(enc);
        }
      }
    } else if (this.carPhase === 'departing_forward') {
      this.carSpeed = Math.min(13.0, this.carSpeed + dt * 5.2);
      this.carX -= this.carSpeed * dt;
      if (this.carX < -6.0 && this.gateOpen) {
        this.gateOpen = false;
      }
      if (this.carX < -34.0) {
        this.carPhase = 'idle';
        this.nextCarDelay = 3.2;
      }
    } else if (this.carPhase === 'reversing_out') {
      this.carSpeed = Math.min(8.5, this.carSpeed + dt * 4.2);
      this.carX += this.carSpeed * dt;
      if (this.carX > 34.0) {
        this.carPhase = 'idle';
        this.nextCarDelay = 3.0;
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
        this.breachTimer = 4.6;
        this.emit({ type: 'sfx', id: 'wet_footsteps_prowl' });
        this.emit({ type: 'toast', text: 'FOOTSTEPS BEHIND BOOTH 9 - CHECK CAM-02 [2] & LOCK REAR DEADBOLT [TAB -> L]!' });
      }
    } else if (this.breachPhase === 'stalking_rear') {
      this.prowlerProgress = Math.min(1.0, this.prowlerProgress + dt * 0.18);
      if (this.breachTimer <= 0) {
        this.breachPhase = 'pounding_rear';
        this.breachTimer = 3.0;
        this.cameraShake = Math.max(this.cameraShake, 0.52);
        this.emit({ type: 'sfx', id: 'door_pound_steel' });
      }
    } else if (this.breachPhase === 'pounding_rear') {
      this.prowlerProgress = 1.0;
      if (this.breachTimer <= 0) {
        if (!this.rearDeadboltLocked) {
          this.triggerJumpscare(
            'rear',
            'REAR STEEL DOOR BREACHED',
            enc
              ? `${enc.driverName} circled behind Booth 9 while the rear deadbolt was unlocked. ${enc.debriefReason}`
              : 'An anomaly entered through the unlocked rear steel door.',
          );
          return;
        }
        this.cameraShake = Math.max(this.cameraShake, 0.65);
        this.stats.breachesSurvived++;
        this.emit({ type: 'breach_blocked', text: 'rear' });
        this.emit({ type: 'sfx', id: 'door_pound_steel' });
        if (this.breachStage === 1) {
          this.breachStage = 2;
          this.breachPhase = 'scratching_front';
          this.breachTimer = 3.2;
          this.emit({ type: 'sfx', id: 'glass_scratch' });
          this.emit({ type: 'toast', text: 'REAR DOOR HELD! IT IS MOVING TO THE FRONT WINDOW - SLAM SHUTTER [SPACE]!' });
        } else {
          this.breachPhase = 'retreating';
          this.breachTimer = 2.6;
          this.emit({ type: 'toast', text: 'REAR DEADBOLT HELD - ENTITY RETREATING INTO FOG' });
        }
      }
    } else if (this.breachPhase === 'scratching_front') {
      this.frontLungeProgress = Math.min(0.65, this.frontLungeProgress + dt * 0.24);
      if (this.breachTimer <= 0) {
        this.breachPhase = 'front_lunge';
        this.breachTimer = 1.55;
        this.cameraShake = Math.max(this.cameraShake, 0.45);
        this.emit({ type: 'horror_sting' });
      }
    } else if (this.breachPhase === 'front_lunge') {
      this.frontLungeProgress = Math.min(1.0, this.frontLungeProgress + dt * 0.65);
      if (this.breachTimer <= 0) {
        if (this.shutterPos < 0.72) {
          this.triggerJumpscare(
            'front',
            'SERVICE WINDOW BREACHED',
            enc
              ? `The entity shattered the service glass before the steel shutter dropped. ${enc.debriefReason}`
              : 'The service glass failed before the emergency shutter closed.',
          );
          return;
        }
        this.cameraShake = Math.max(this.cameraShake, 0.75);
        this.stats.breachesSurvived++;
        this.emit({ type: 'breach_blocked', text: 'front' });
        this.emit({ type: 'sfx', id: 'door_pound_steel' });
        this.breachPhase = 'retreating';
        this.breachTimer = 2.6;
        this.emit({ type: 'toast', text: 'STEEL SHUTTER HELD! VEHICLE REVERSING INTO FOG...' });
      }
    } else if (this.breachPhase === 'retreating') {
      this.prowlerProgress = Math.max(0, this.prowlerProgress - dt * 0.55);
      this.frontLungeProgress = Math.max(0, this.frontLungeProgress - dt * 0.85);
      if (this.breachTimer <= 0) {
        this.breachPhase = 'none';
        this.breachStage = 0;
        this.prowlerProgress = 0;
        this.frontLungeProgress = 0;
        if (this.carPhase === 'stopped') {
          this.carPhase = 'reversing_out';
          this.carSpeed = 0;
          this.emit({ type: 'sfx', id: 'car_depart_wet' });
        } else {
          this.carPhase = 'idle';
          this.nextCarDelay = 3.2;
        }
      }
    }
  }
}
