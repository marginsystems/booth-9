import assert from 'node:assert/strict';
import test from 'node:test';
import { SHIFT_ENCOUNTERS } from '../src/sim/encounters.ts';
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
