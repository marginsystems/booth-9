import type * as THREE from 'three';
import { getVehicleStopX, type VehicleSystem } from '../render/vehicle-controller.ts';
import { EXTRA_ANOMALY_ENCOUNTERS, EXTRA_SAFE_ENCOUNTERS, SHIFT_ENCOUNTERS } from '../sim/encounters.ts';
import type { ShiftSim } from '../sim/shift-sim.ts';
import type { BoothHud } from '../ui/hud.ts';

export interface StageShotCameraAccess {
  camera: THREE.PerspectiveCamera;
  setAngles: (yaw: number, pitch: number) => void;
  setOverride: (enabled: boolean) => void;
  setLoadedEncounterId: (id: string) => void;
}

/**
 * Deterministic QA, vehicle calibration, and cover-shot staging presets
 * exposed on `window.__BOOTH9__.stageShot(preset)`.
 */
export function createStageShot(
  sim: ShiftSim,
  hud: BoothHud,
  vehicles: VehicleSystem,
  cam: StageShotCameraAccess,
): (preset: string) => void {
  return (preset: string) => {
    cam.setOverride(false);
    hud.setHudVisibleForCover(true);
    hud.toggleStreamHud(false);
    hud.closeAudioMixer();
    hud.clearToast();
    sim.nightmare = false;
    sim.subtitleText = '';
    sim.subtitleTimer = 0;
    sim.passInspected = false;
    sim.clipboardOpen = false;
    sim.helpOpen = false;
    sim.tutorialEnabled = false;
    sim.tutorialStep = 'complete';
    sim.breakerTripped = false;
    sim.shutterClosed = false;
    sim.shutterPos = 0;
    sim.breachPhase = 'none';
    sim.breachTimer = 99;
    sim.prowlerProgress = 0;
    sim.frontLungeProgress = 0;
    sim.sideLungeProgress = 0;
    sim.floodlightOn = false;
    sim.dread = 0.20;
    sim.scareIntensity = 0;
    sim.cameraShake = 0;

    const loadCar = (idx: number) => {
      const enc = SHIFT_ENCOUNTERS[idx];
      sim.mode = 'playing';
      sim.encounterIndex = idx;
      sim.currentEncounter = enc;
      sim.carPhase = 'stopped';
      sim.carX = getVehicleStopX(enc.vehicle);
      sim.carLightsOn = true;
      sim.passInTray = true;
      sim.decisionMade = 'none';
      sim.thermalSpottedThisCar = true;
      sim.floodRevealedThisCar = true;
      vehicles.loadEncounter(enc);
      cam.setLoadedEncounterId(enc.id);
      return enc;
    };

    if (preset.startsWith('veh_')) {
      const idx = Number.parseInt(preset.slice(4), 10);
      if (Number.isFinite(idx) && idx >= 0 && idx < SHIFT_ENCOUNTERS.length) {
        const enc = loadCar(idx);
        sim.station = 'center';
        sim.crtChannel = 'thermal';
        sim.floodlightOn = true;
        sim.setSubtitle(`${enc.driverName} (${enc.vehicle.toUpperCase()} · ${enc.actualPlate})`, 10);
        cam.setAngles(0, -0.10);
        return;
      }
    }

    if (preset === 'title') {
      sim.mode = 'title';
      const enc = SHIFT_ENCOUNTERS[0];
      vehicles.loadEncounter(enc);
      cam.setLoadedEncounterId(enc.id);
      sim.carPhase = 'approaching';
      sim.carX = 4.2;
      sim.carLightsOn = true;
      cam.setAngles(0.04, -0.12);
      return;
    }

    if (preset === 'tutorial') {
      const enc = loadCar(0);
      sim.tutorialEnabled = true;
      sim.tutorialStep = 'check_pass';
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.setSubtitle(enc.greetSubtitle, 10);
      cam.setAngles(0, -0.13);
      return;
    }

    if (preset === 'rules_manual') {
      loadCar(0);
      sim.clipboardOpen = true;
      sim.station = 'center';
      cam.setAngles(0, -0.14);
      return;
    }

    if (preset === 'commuter') {
      const enc = loadCar(0);
      sim.station = 'center';
      sim.crtChannel = 'approach';
      sim.floodlightOn = true;
      sim.setSubtitle(enc.greetSubtitle, 10);
      cam.setAngles(0, -0.13);
      return;
    }

    if (preset === 'thermal_stowaways') {
      const enc = loadCar(2);
      sim.station = 'right';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.dread = 0.45;
      sim.setSubtitle(enc.askSubtitle, 10);
      cam.setAngles(-0.44, -0.22);
      return;
    }

    if (preset === 'floodlight_reveal') {
      loadCar(2);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.dread = 0.50;
      sim.setSubtitle('MAYA LIN: "No! Nobody is in the back! Please do not shine that light in here!"', 10);
      cam.setAngles(0.0, -0.12);
      return;
    }

    if (preset === 'cold_cop_mirror') {
      loadCar(4);
      sim.station = 'right';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.dread = 0.55;
      sim.setSubtitle('"OFFICER MILLER": "Do not look in the side mirror, Booth Nine. Open the door."', 10);
      cam.setAngles(-0.34, -0.05);
      return;
    }

    if (preset === 'cam2_rear_cctv') {
      loadCar(4);
      sim.station = 'right';
      sim.crtChannel = 'rear';
      sim.breachPhase = 'stalking_rear';
      sim.breachTimer = 99;
      sim.prowlerProgress = 0.65;
      sim.dread = 0.68;
      cam.setAngles(-0.46, -0.22);
      return;
    }

    if (preset === 'rear_clean') {
      loadCar(0);
      sim.station = 'rear';
      sim.breachPhase = 'none';
      sim.rearDeadboltLocked = true;
      sim.breakerTripped = false;
      sim.dread = 0.22;
      cam.setAngles(Math.PI, -0.02);
      return;
    }

    if (preset === 'rear_prowler') {
      loadCar(4);
      sim.station = 'rear';
      sim.breachPhase = 'pounding_rear';
      sim.breachTimer = 99;
      sim.prowlerProgress = 1.0;
      sim.rearDeadboltLocked = false;
      sim.breakerTripped = true;
      sim.dread = 0.72;
      cam.setAngles(Math.PI, -0.02);
      return;
    }

    if (preset === 'shutter_breach') {
      loadCar(2);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.breachPhase = 'front_lunge';
      sim.breachTimer = 99;
      sim.frontLungeProgress = 1.0;
      sim.shutterClosed = true;
      sim.shutterPos = 1.0;
      sim.floodlightOn = true;
      sim.dread = 0.72;
      cam.setAngles(0, -0.08);
      return;
    }

    if (preset === 'shutter_3sided_left') {
      loadCar(2);
      sim.station = 'left';
      sim.shutterClosed = true;
      sim.shutterPos = 1.0;
      sim.dread = 0.55;
      cam.setAngles(0.68, -0.10);
      return;
    }

    if (preset === 'front_breach_open') {
      loadCar(2);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.breachPhase = 'front_lunge';
      sim.breachTimer = 99;
      sim.frontLungeProgress = 1.0;
      sim.shutterClosed = false;
      sim.shutterPos = 0.0;
      sim.floodlightOn = true;
      sim.dread = 0.85;
      cam.setAngles(0, -0.06);
      return;
    }

    if (preset === 'side_knocker') {
      loadCar(0);
      sim.carPhase = 'idle';
      sim.carX = 36;
      sim.station = 'left';
      sim.breachPhase = 'side_knocking';
      sim.sideBreachSide = 'left';
      sim.breachTimer = 99;
      sim.sideLungeProgress = 1.0;
      sim.shutterClosed = false;
      sim.shutterPos = 0.0;
      sim.dread = 0.82;
      cam.setAngles(0.92, -0.04);
      return;
    }

    if (preset === 'stowaways_dark') {
      loadCar(2);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = false;
      sim.dread = 0.30;
      cam.setAngles(0.0, -0.10);
      return;
    }

    if (preset === 'pass_inspect') {
      loadCar(6);
      sim.station = 'center';
      sim.passInspected = true;
      cam.setAngles(0, -0.14);
      return;
    }

    if (preset === 'jumpscare') {
      loadCar(4);
      hud.setHudVisibleForCover(false);
      sim.mode = 'jumpscare';
      sim.jumpscareOrigin = 'front';
      sim.jumpscareTimer = 1.35;
      sim.scareIntensity = 0.78;
      sim.dread = 1.0;
      cam.setAngles(0, -0.04);
      return;
    }

    if (preset === 'gameover') {
      loadCar(2);
      sim.mode = 'gameover';
      sim.deathCause = 'SERVICE WINDOW BREACHED';
      sim.deathDetail = SHIFT_ENCOUNTERS[2].debriefReason;
      sim.stats.vehiclesProcessed = 3;
      sim.stats.correctApprovals = 2;
      sim.stats.correctDenials = 1;
      sim.stats.breachesSurvived = 1;
      return;
    }

    if (preset === 'suit_commuter' || preset === 'veh_coupe') {
      const enc = EXTRA_SAFE_ENCOUNTERS[0];
      sim.mode = 'playing';
      sim.encounterIndex = 1;
      sim.currentEncounter = enc;
      sim.carPhase = 'stopped';
      sim.carX = getVehicleStopX(enc.vehicle);
      sim.carLightsOn = true;
      sim.passInTray = true;
      sim.decisionMade = 'none';
      vehicles.loadEncounter(enc);
      cam.setLoadedEncounterId(enc.id);
      sim.station = 'center';
      sim.crtChannel = 'approach';
      sim.floodlightOn = true;
      sim.setSubtitle(enc.greetSubtitle, 10);
      cam.setAngles(0, -0.11);
      return;
    }

    if (preset === 'veh_suv') {
      const enc = EXTRA_ANOMALY_ENCOUNTERS[2];
      sim.mode = 'playing';
      sim.encounterIndex = 5;
      sim.currentEncounter = enc;
      sim.carPhase = 'stopped';
      sim.carX = getVehicleStopX(enc.vehicle);
      sim.carLightsOn = true;
      sim.passInTray = true;
      sim.decisionMade = 'none';
      vehicles.loadEncounter(enc);
      cam.setLoadedEncounterId(enc.id);
      sim.station = 'center';
      sim.crtChannel = 'rear';
      sim.floodlightOn = true;
      sim.setSubtitle(enc.greetSubtitle, 10);
      cam.setAngles(0, -0.10);
      return;
    }

    if (preset === 'rear_decoy') {
      const enc = EXTRA_ANOMALY_ENCOUNTERS[2];
      sim.mode = 'playing';
      sim.encounterIndex = 5;
      sim.currentEncounter = enc;
      sim.carPhase = 'stopped';
      sim.carX = getVehicleStopX(enc.vehicle);
      sim.carLightsOn = true;
      sim.passInTray = true;
      sim.decisionMade = 'none';
      sim.prowlerProgress = 0.56;
      vehicles.loadEncounter(enc);
      cam.setLoadedEncounterId(enc.id);
      sim.station = 'right';
      sim.crtChannel = 'rear';
      sim.dread = 0.62;
      sim.setSubtitle(enc.askSubtitle, 10);
      cam.setAngles(-0.44, -0.20);
      return;
    }

    if (preset === 'fog_approach') {
      const enc = SHIFT_ENCOUNTERS[4];
      sim.mode = 'playing';
      sim.encounterIndex = 4;
      sim.currentEncounter = enc;
      sim.carPhase = 'approaching';
      sim.carX = 4.6;
      sim.carSpeed = 5.4;
      sim.carLightsOn = true;
      vehicles.loadEncounter(enc);
      cam.setLoadedEncounterId(enc.id);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = false;
      sim.dread = 0.38;
      cam.setAngles(-0.22, -0.09);
      return;
    }

    if (preset === 'stream_hud') {
      loadCar(2);
      sim.nightmare = true;
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.setSubtitle('MAYA LIN: "No! I am alone! Please just open the gate!"', 10);
      const bolo1 = SHIFT_ENCOUNTERS[4].preDispatch?.boloEntry;
      const bolo2 = SHIFT_ENCOUNTERS[5].preDispatch?.boloEntry;
      if (bolo1 && !sim.structuredRules.some((r) => r.id === bolo1.id)) sim.structuredRules.push(bolo1);
      if (bolo2 && !sim.structuredRules.some((r) => r.id === bolo2.id)) sim.structuredRules.push(bolo2);
      hud.toggleStreamHud(true);
      cam.setAngles(0.06, -0.10);
      return;
    }

    if (preset === 'autopsy_report') {
      sim.mode = 'victory';
      sim.nightmare = true;
      sim.shiftCode = 'B9-47A9';
      sim.stats = {
        vehiclesProcessed: 9,
        correctApprovals: 4,
        correctDenials: 4,
        anomaliesMissed: 1,
        civiliansDenied: 0,
        breachesSurvived: 3,
        anomaliesSpottedThermal: 3,
        anomaliesSpottedFlood: 2,
      };
      sim.decisionLog = [
        {
          index: 1,
          hourLabel: '12:14 AM',
          driverName: 'Clara Reyes',
          vehicle: 'wagon',
          actualPlate: '7TR-418',
          isAnomaly: false,
          decision: 'approved',
          correct: true,
          summary: 'Passed all 5 rules',
        },
        {
          index: 2,
          hourLabel: '01:15 AM',
          driverName: 'Maya Lin',
          vehicle: 'sedan',
          actualPlate: '5MB-902',
          isAnomaly: true,
          decision: 'denied',
          correct: true,
          summary: 'RULE 3: 3 scorching backseat stowaways on FLIR',
        },
        {
          index: 3,
          hourLabel: '02:24 AM',
          driverName: 'Officer Miller',
          vehicle: 'police',
          actualPlate: 'COP-409',
          isAnomaly: true,
          decision: 'approved',
          correct: false,
          summary: 'Zero body heat on FLIR and CHP confirmed no patrols on Route 1',
        },
      ];
      return;
    }

    if (preset === 'cover') {
      loadCar(2);
      hud.setHudVisibleForCover(false);
      sim.station = 'center';
      sim.crtChannel = 'thermal';
      sim.floodlightOn = true;
      sim.dread = 0.28;
      cam.setOverride(true);
      cam.camera.position.set(-0.04, 1.44, 0.54);
      cam.camera.rotation.order = 'YXZ';
      cam.camera.rotation.set(-0.15, -0.08, 0.0);
    }
  };
}
