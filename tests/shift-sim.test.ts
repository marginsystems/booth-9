import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXTRA_ANOMALY_ENCOUNTERS,
  EXTRA_SAFE_ENCOUNTERS,
  generateShiftDeck,
  SHIFT_ENCOUNTERS,
} from '../src/sim/encounters.ts';
import { ShiftSim } from '../src/sim/shift-sim.ts';

function advance(sim: ShiftSim, seconds: number, step = 0.05): void {
  const steps = Math.ceil(seconds / step);
  for (let i = 0; i < steps; i++) {
    sim.step(step);
  }
}

test('Safe commuter approval clears lane and increments stats', () => {
  const sim = new ShiftSim();
  sim.startShift(false);
  advance(sim, 12.0); // Wait for Clara (Car 1) to arrive and stop
  assert.equal(sim.carPhase, 'stopped');
  assert.equal(sim.currentEncounter?.id, 'c1_clara');
  assert.equal(sim.passInTray, true);

  sim.approveVehicle();
  assert.equal(sim.gateOpen, true);
  assert.equal(sim.stats.correctApprovals, 1);
  assert.equal(sim.stats.anomaliesMissed, 0);
});

test('Backseat stowaway anomaly triggers front lunge blocked by Steel Shutter', () => {
  const sim = new ShiftSim();
  sim.startShift(false);
  // Fast forward to Car 3 (Maya Lin stowaways)
  sim.encounterIndex = 1;
  sim.nextCarDelay = 0.05;
  advance(sim, 10.0);
  assert.equal(sim.currentEncounter?.id, 'c3_maya_stowaway');
  assert.equal(sim.carPhase, 'stopped');

  // Thermal Cam + Floodlight reveal discoveries
  sim.setCrtChannel('thermal');
  sim.toggleFloodlight(true);
  advance(sim, 0.2);
  assert.equal(sim.stats.anomaliesSpottedThermal, 1);
  assert.equal(sim.stats.anomaliesSpottedFlood, 1);

  // Deny -> triggers front lunge! Slam shutter to survive!
  sim.denyVehicle();
  assert.equal(sim.breachPhase, 'scratching_front');
  sim.toggleShutter(true);
  advance(sim, 6.0);
  assert.equal(sim.mode, 'playing');
  assert.equal(sim.stats.breachesSurvived, 1);
  assert.equal(sim.stats.correctDenials, 1);
});

test('Failing to drop Steel Shutter during front lunge causes Jumpscare -> Game Over', () => {
  const sim = new ShiftSim();
  sim.startShift(false);
  sim.encounterIndex = 1;
  sim.nextCarDelay = 0.05;
  advance(sim, 10.0);
  sim.denyVehicle();
  assert.equal(sim.breachPhase, 'scratching_front');
  // Do NOT drop shutter
  advance(sim, 5.5);
  assert.equal(sim.mode, 'jumpscare');
  advance(sim, 2.2);
  assert.equal(sim.mode, 'gameover');
  assert.equal(sim.deathCause, 'SERVICE WINDOW BREACHED');
});

test('Cold Impostor Cop stalks Rear Door - locking Rear Deadbolt blocks breach', () => {
  const sim = new ShiftSim();
  sim.startShift(false);
  sim.encounterIndex = 3; // Next is c5_cold_cop
  sim.nextCarDelay = 0.05;
  advance(sim, 10.0);
  assert.equal(sim.currentEncounter?.id, 'c5_cold_cop');

  sim.denyVehicle();
  assert.equal(sim.breachPhase, 'exiting_car');
  sim.toggleRearDeadbolt(true);
  advance(sim, 14.0);
  assert.equal(sim.mode, 'playing');
  assert.equal(sim.stats.breachesSurvived, 1);
});

test('Floodlight overheats if left on continuously and recovers cleanly', () => {
  const sim = new ShiftSim();
  sim.startShift(false);
  sim.toggleFloodlight(true);
  advance(sim, 7.0);
  assert.equal(sim.floodOverheated, true);
  assert.equal(sim.floodlightOn, false);
  advance(sim, 4.0);
  assert.equal(sim.floodOverheated, false);
});

test('Full 9-encounter shift culminates in 05:00 AM Victory', () => {
  const sim = new ShiftSim();
  sim.startShift(false);
  sim.encounterIndex = SHIFT_ENCOUNTERS.length - 2; // Final encounter next
  sim.nextCarDelay = 0.05;
  advance(sim, 10.0);
  assert.equal(sim.currentEncounter?.id, 'c9_final_mimic');

  sim.denyVehicle();
  // Survive dual siege: lock rear deadbolt + slam front shutter when stage 2 begins!
  sim.toggleRearDeadbolt(true);
  advance(sim, 11.5);
  assert.equal(sim.breachPhase, 'scratching_front');
  sim.toggleShutter(true);
  advance(sim, 8.5);
  sim.toggleShutter(false);
  advance(sim, 10.0);
  assert.equal(sim.mode, 'victory');
  assert.equal(sim.getClockDisplay(), '05:00 AM');
});

test('Guided first-shift tutorial steps cleanly through all 7 inspection actions', () => {
  const sim = new ShiftSim();
  sim.startShift(false, true);
  assert.equal(sim.tutorialEnabled, true);
  assert.equal(sim.tutorialStep, 'open_rules');

  // Step 1: Open and close rules manual
  sim.toggleClipboard(true);
  assert.equal(sim.clipboardOpen, true);
  sim.toggleClipboard(false);
  assert.equal(sim.tutorialStep, 'check_pass');

  // Wait for Car 1 (Clara) to stop and slide pass
  advance(sim, 12.0);
  assert.equal(sim.carPhase, 'stopped');
  assert.equal(sim.passInTray, true);

  // Step 2: Inspect and put back Transit Pass
  sim.togglePassInspect(true);
  assert.equal(sim.checks.pass, true);
  sim.togglePassInspect(false);
  assert.equal(sim.tutorialStep, 'check_plate');

  // Step 3: Check Plate Cam (Cam 3)
  sim.setCrtChannel('approach');
  assert.equal(sim.checks.plate, true);
  assert.equal(sim.tutorialStep, 'check_thermal');

  // Step 4: Check Thermal FLIR (Cam 1)
  sim.setCrtChannel('thermal');
  assert.equal(sim.checks.thermal, true);
  assert.equal(sim.tutorialStep, 'check_flood_mirror');

  // Step 5: Flash Floodlight AND check Side Mirror (D -> right station)
  sim.toggleFloodlight(true);
  assert.equal(sim.checks.flood, true);
  assert.equal(sim.tutorialStep, 'check_flood_mirror');
  sim.toggleFloodlight(false);
  sim.setStation('right');
  assert.equal(sim.checks.mirror, true);
  assert.equal(sim.tutorialStep, 'ask_intercom');
  sim.setStation('center');

  // Verify thermal/plate checks are NOT falsely set when breaker is tripped
  sim.breakerTripped = true;
  sim.checks.thermal = false;
  sim.setCrtChannel('thermal');
  assert.equal(sim.checks.thermal, false);
  sim.breakerTripped = false;

  // Step 6: Question on Intercom
  sim.pressIntercomTalk();
  assert.equal(sim.checks.intercom, true);
  assert.equal(sim.tutorialStep, 'make_decision');

  // Step 7: Approve Clara -> completes guided tutorial cleanly!
  sim.approveVehicle();
  assert.equal(sim.tutorialStep, 'complete');
  assert.equal(sim.tutorialEnabled, false);
  assert.equal(sim.stats.correctApprovals, 1);
});

test('All encounters place US left-hand driver on booth side (+X) and log structured BOLO rules', () => {
  for (const enc of SHIFT_ENCOUNTERS) {
    assert.ok(enc.thermalTargets.length >= 1, `${enc.id} has thermal targets`);
    assert.ok(enc.thermalTargets[0].x > 0, `${enc.id} primary driver must be on US left side (+X)`);
    if (enc.isAnomaly) {
      assert.ok(enc.violatedRules.length >= 1, `${enc.id} anomaly lists violated rules`);
    }
  }
  const sim = new ShiftSim();
  sim.startShift(false, false);
  assert.equal(sim.structuredRules.length, 5);
  // Pre-selecting right/mirror station during approach still credits checks.mirror on stop
  sim.setStation('right');
  sim.encounterIndex = 3; // Next is c5_cold_cop with BOLO 02:20
  sim.nextCarDelay = 0.05;
  advance(sim, 10.0);
  assert.equal(sim.structuredRules.length, 6);
  assert.equal(sim.unreadBoloCount, 1);
  assert.equal(sim.carPhase, 'stopped');
  assert.equal(sim.checks.mirror, true);
});

test('generateShiftDeck randomizes non-guided shifts while preserving guided Car #1 tutorial safety', () => {
  const guided = generateShiftDeck({ guidedTutorial: true, endless: false, seed: 101 });
  assert.equal(guided.length, 9);
  assert.equal(guided[0].driverName, 'Clara Reyes');
  assert.equal(guided[0].actualPlate, '7TR-418');
  assert.equal(guided[0].isAnomaly, false);

  const deckA = generateShiftDeck({ guidedTutorial: false, endless: false, seed: 42 });
  const deckB = generateShiftDeck({ guidedTutorial: false, endless: false, seed: 999123 });
  assert.equal(deckA.length, 9);
  assert.equal(deckB.length, 9);
  const sigA = deckA.map((e) => `${e.driverName}:${e.vehicle}:${e.actualPlate}`).join('|');
  const sigB = deckB.map((e) => `${e.driverName}:${e.vehicle}:${e.actualPlate}`).join('|');
  assert.notEqual(sigA, sigB, 'different seeds must produce distinct randomized shifts');

  for (const enc of [...deckA, ...deckB, ...EXTRA_SAFE_ENCOUNTERS, ...EXTRA_ANOMALY_ENCOUNTERS]) {
    assert.ok(enc.thermalTargets.length >= 1, `${enc.id} has thermal targets`);
    assert.ok(enc.thermalTargets[0].x > 0, `${enc.id} primary driver must be on US left side (+X)`);
    if (enc.isAnomaly) {
      assert.ok(enc.violatedRules.length >= 1, `${enc.id} anomaly lists violated rules`);
    }
  }

  // Random plates must never collide with the live 4KX BOLO prefix on non-BOLO cars
  // and rewritten plates must stay synchronized across subtitles and debrief text
  for (let s = 1; s <= 40; s++) {
    const deck = generateShiftDeck({ guidedTutorial: false, endless: true, seed: s * 7919, wave: s });
    for (const enc of deck) {
      if (enc.anomaly !== 'bolo_white_van') {
        assert.ok(!enc.actualPlate.startsWith('4KX'), `unexpected 4KX BOLO plate collision on ${enc.id}: ${enc.actualPlate}`);
        assert.ok(!enc.pass.plateOnPass.startsWith('4KX'), `unexpected 4KX BOLO pass plate collision on ${enc.id}: ${enc.pass.plateOnPass}`);
      } else if (enc.actualPlate !== '4KX-809') {
        assert.ok(!enc.debriefReason.includes('4KX-809'), `stale 4KX-809 left in debriefReason: ${enc.debriefReason}`);
        assert.ok(enc.debriefReason.includes(enc.actualPlate), `debriefReason missing randomized plate ${enc.actualPlate}`);
      }
      if (enc.driverName === 'Nina Kowalski' && enc.actualPlate !== '3DN-741') {
        assert.ok(!enc.askSubtitle.includes('3DN-741'), `stale 3DN-741 left in Nina askSubtitle: ${enc.askSubtitle}`);
        assert.ok(enc.askSubtitle.includes(enc.actualPlate), `Nina askSubtitle missing randomized plate ${enc.actualPlate}`);
      }
    }
  }
});

test('New anomaly mechanics: rear_decoy_stalker creeps on CAM-02 before Deny & expired_northbound reacts to Floodlight', () => {
  const decoy = EXTRA_ANOMALY_ENCOUNTERS.find((e) => e.anomaly === 'rear_decoy_stalker')!;
  const expired = EXTRA_ANOMALY_ENCOUNTERS.find((e) => e.anomaly === 'expired_northbound')!;
  const forger = EXTRA_ANOMALY_ENCOUNTERS.find((e) => e.anomaly === 'plate_forger')!;
  assert.notEqual(forger.actualPlate, forger.pass.plateOnPass, 'plate_forger must mismatch physical plate vs pass');

  const sim = new ShiftSim();
  sim.startShift(false, false, [decoy, expired]);
  advance(sim, 12.0);
  assert.equal(sim.carPhase, 'stopped');
  assert.equal(sim.currentEncounter?.anomaly, 'rear_decoy_stalker');
  // While decoy stalls at window, Hollow Walker creeps closer in rear alley!
  advance(sim, 4.0);
  assert.ok(sim.prowlerProgress > 0.15, `expected rear decoy prowler to creep forward, got ${sim.prowlerProgress}`);
  sim.setCrtChannel('rear');
  assert.equal(sim.rearDecoySpottedThisCar, true);

  // Denying triggers rear breach seamlessly; Rear Deadbolt blocks it
  sim.denyVehicle();
  assert.equal(sim.breachPhase, 'stalking_rear');
  sim.toggleRearDeadbolt(true);
  advance(sim, 12.0);
  assert.equal(sim.mode, 'playing');
  assert.equal(sim.stats.breachesSurvived, 1);

  // Advance to expired_northbound & verify floodlight reveal
  advance(sim, 16.0);
  assert.equal(sim.currentEncounter?.anomaly, 'expired_northbound');
  assert.equal(sim.carPhase, 'stopped');
  sim.toggleFloodlight(true);
  advance(sim, 0.2);
  assert.equal(sim.stats.anomaliesSpottedFlood, 1);
});
