import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXTRA_ANOMALY_ENCOUNTERS,
  EXTRA_SAFE_ENCOUNTERS,
  SHIFT_ENCOUNTERS,
} from '../src/sim/encounters.ts';
import { SHIFT_CONFIG } from '../src/sim/shift-config.ts';
import { generateShiftDeck } from '../src/sim/shift-deck.ts';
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
  // Dual siege trips the breaker (dropping Mag-Lock power): turn rear, hold [B] for 1.6s, then engage Mag-Lock!
  assert.equal(sim.breakerTripped, true);
  sim.setStation('rear');
  sim.setBreakerResetHolding(true);
  advance(sim, 1.8);
  sim.setBreakerResetHolding(false);
  assert.equal(sim.breakerTripped, false);
  sim.toggleRearDeadbolt(true);
  assert.equal(sim.rearDeadboltLocked, true);
  // Wait out rear siege (3.4 + 4.8 + 3.2 = 11.4s total, 1.8s elapsed -> 10.0s more reaches scratching_front)
  advance(sim, 10.0);
  assert.equal(sim.breachPhase, 'scratching_front');
  sim.toggleRearDeadbolt(false);
  sim.toggleShutter(true);
  advance(sim, 8.5);
  sim.toggleShutter(false);
  advance(sim, 10.0);
  assert.equal(sim.mode, 'victory');
  assert.equal(sim.getClockDisplay(), '05:00 AM');
});

test('Guided first shift: Car #1 rolls in at once and each step teaches exactly one check', () => {
  const sim = new ShiftSim();
  sim.startShift(false, true);
  assert.equal(sim.tutorialEnabled, true);
  assert.equal(sim.tutorialStep, 'check_pass', 'The rules page must not be the first task');
  assert.equal(sim.clipboardOpen, false);
  assert.equal(sim.drainEvents().some((ev) => ev.type === 'dispatch_voice'), false, 'Nobody talks over Car #1');

  advance(sim, 0.5);
  assert.equal(sim.carPhase, 'approaching', 'Car #1 must be on the road within half a second');
  advance(sim, 5.5);
  assert.equal(sim.carPhase, 'stopped', 'Car #1 must be at the window within 6 seconds');
  assert.equal(sim.passInTray, true);

  sim.togglePassInspect(true);
  assert.equal(sim.tutorialStep, 'check_pass', 'The pass must be put back before moving on');
  sim.togglePassInspect(false);
  assert.equal(sim.tutorialStep, 'check_plate');

  sim.setCrtChannel('approach');
  assert.equal(sim.tutorialStep, 'check_thermal');

  sim.setCrtChannel('thermal');
  assert.equal(sim.tutorialStep, 'check_flood');

  sim.toggleFloodlight(true);
  assert.equal(sim.tutorialStep, 'check_flood', 'The light must go off again before moving on');
  sim.toggleFloodlight(false);
  assert.equal(sim.tutorialStep, 'check_mirror');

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

  sim.pressIntercomTalk();
  assert.equal(sim.tutorialStep, 'make_decision');

  sim.drainEvents();
  sim.approveVehicle();
  assert.equal(sim.tutorialStep, 'complete');
  assert.equal(sim.tutorialEnabled, false);
  assert.equal(sim.stats.correctApprovals, 1);
  assert.equal(
    sim.drainEvents().filter((ev) => ev.type === 'dispatch_voice' && ev.id === 'disp_intro').length,
    1,
    'Dispatch briefs the player once Car #1 is judged',
  );
  assert.ok(sim.unreadBoloCount > 0, 'The RULES button lights up for the cars that follow');
});

test('Guided first car never blocks on order: early checks count and it can be judged at any step', () => {
  const sim = new ShiftSim();
  sim.startShift(false, true);
  advance(sim, 6);
  sim.pressIntercomTalk();
  sim.setCrtChannel('approach');
  assert.equal(sim.tutorialStep, 'check_pass');
  sim.togglePassInspect(true);
  sim.togglePassInspect(false);
  assert.equal(sim.tutorialStep, 'check_thermal', 'A plate already checked is not asked for again');
  sim.setCrtChannel('thermal');
  sim.toggleFloodlight(true);
  advance(sim, 8);
  assert.equal(sim.floodOverheated || !sim.floodlightOn, true);
  assert.equal(sim.tutorialStep, 'check_mirror', 'An overheated light must not strand the guide');
  sim.setStation('right');
  assert.equal(sim.tutorialStep, 'make_decision');

  const quick = new ShiftSim();
  quick.startShift(false, true);
  advance(quick, 6);
  quick.approveVehicle();
  assert.equal(quick.stats.correctApprovals, 1);
  assert.equal(quick.tutorialStep, 'complete');
});

test('Unguided shifts keep the opening briefing and the original first-car timing', () => {
  const sim = new ShiftSim();
  sim.startShift(false, false);
  assert.ok(sim.drainEvents().some((ev) => ev.type === 'dispatch_voice' && ev.id === 'disp_intro'));
  advance(sim, SHIFT_CONFIG.initialCarDelaySec - 0.2);
  assert.equal(sim.carPhase, 'idle');
  advance(sim, 0.4);
  assert.equal(sim.carPhase, 'approaching');
  assert.ok(sim.carX > SHIFT_CONFIG.guidedFirstCarSpawnX);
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
  const decoy = EXTRA_ANOMALY_ENCOUNTERS.find((e) => e.anomaly === 'rear_decoy_stalker');
  const expired = EXTRA_ANOMALY_ENCOUNTERS.find((e) => e.anomaly === 'expired_northbound');
  const forger = EXTRA_ANOMALY_ENCOUNTERS.find((e) => e.anomaly === 'plate_forger');
  assert.ok(decoy && expired && forger, 'expected decoy, expired, and forger anomaly fixtures');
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

test('Rear Mag-Lock heats up, drains battery, overheats & releases after ~14s, and drops immediately on blackout', () => {
  const sim = new ShiftSim();
  sim.startShift(false, false);
  const startBattery = sim.backupBattery;

  sim.toggleRearDeadbolt(true);
  assert.equal(sim.rearDeadboltLocked, true);

  // Hold Mag-Lock for 14.5 seconds -> coil overheats and pops unlocked!
  advance(sim, 14.5);
  assert.equal(sim.deadboltOverheated, true);
  assert.equal(sim.rearDeadboltLocked, false);
  assert.ok(sim.backupBattery < startBattery - 30, `expected battery drain while locked, got ${sim.backupBattery}`);

  // Cannot re-engage while overheated
  sim.toggleRearDeadbolt(true);
  assert.equal(sim.rearDeadboltLocked, false);

  // Cool down below 0.45 -> Mag-Lock can re-engage cleanly
  advance(sim, 7.0);
  assert.equal(sim.deadboltOverheated, false);
  sim.toggleRearDeadbolt(true);
  assert.equal(sim.rearDeadboltLocked, true);

  // Blackout drops 240V AC Mag-Lock immediately and prevents re-locking until power returns
  sim.triggerDeadAirTwist('blackout_stalk');
  assert.equal(sim.breakerTripped, true);
  assert.equal(sim.rearDeadboltLocked, false);
  sim.toggleRearDeadbolt(true);
  assert.equal(sim.rearDeadboltLocked, false);
});

test('Fuse Breaker requires 1.6s continuous hold at rear station and decays if released early', () => {
  const sim = new ShiftSim();
  sim.startShift(false, false);
  sim.triggerDeadAirTwist('blackout_stalk');
  assert.equal(sim.breakerTripped, true);

  // Holding while facing center must NOT charge the rear fuse lever
  sim.setStation('center');
  sim.setBreakerResetHolding(true);
  advance(sim, 1.0);
  assert.equal(sim.breakerResetProgress, 0);
  assert.equal(sim.breakerTripped, true);

  // Facing rear and holding for 0.8s partially charges, then releasing decays back to 0
  sim.setStation('rear');
  sim.setBreakerResetHolding(true);
  advance(sim, 0.8);
  assert.ok(sim.breakerResetProgress > 0.4 && sim.breakerResetProgress < 0.7);
  assert.equal(sim.breakerTripped, true);

  sim.setBreakerResetHolding(false);
  advance(sim, 0.5);
  assert.equal(sim.breakerResetProgress, 0);
  assert.equal(sim.breakerTripped, true);

  // Continuous 1.7s hold at rear station restores full power cleanly!
  sim.setBreakerResetHolding(true);
  advance(sim, 1.7);
  assert.equal(sim.breakerTripped, false);
  assert.equal(sim.breakerResetProgress, 0);
});

test('All 4 Dead-Air horror twists work cleanly when defended and kill when undefended', () => {
  // 1. side_knocker defended by 3-sided blast shutter
  {
    const sim = new ShiftSim();
    sim.startShift(false, false);
    sim.triggerDeadAirTwist('side_knocker', 'left');
    assert.equal(sim.breachPhase, 'side_knocking');
    assert.equal(sim.sideBreachSide, 'left');
    sim.toggleShutter(true);
    advance(sim, 8.0);
    assert.equal(sim.mode, 'playing');
    assert.equal(sim.stats.breachesSurvived, 1);
    assert.equal(sim.activeTwist, 'none');
  }

  // 2. side_knocker undefended -> LEFT SIDE WINDOW BREACHED
  {
    const sim = new ShiftSim();
    sim.startShift(false, false);
    sim.triggerDeadAirTwist('side_knocker', 'left');
    advance(sim, 6.0);
    assert.equal(sim.mode, 'jumpscare');
    assert.equal(sim.deathCause, 'LEFT SIDE WINDOW BREACHED');
  }

  // 3. rear_intruder defended by Mag-Lock
  {
    const sim = new ShiftSim();
    sim.startShift(false, false);
    sim.triggerDeadAirTwist('rear_intruder');
    assert.equal(sim.breachPhase, 'stalking_rear');
    sim.toggleRearDeadbolt(true);
    advance(sim, 12.0);
    assert.equal(sim.mode, 'playing');
    assert.equal(sim.stats.breachesSurvived, 1);
  }

  // 4. blackout_stalk requires holding breaker at rear station THEN locking Mag-Lock
  {
    const sim = new ShiftSim();
    sim.startShift(false, false);
    sim.triggerDeadAirTwist('blackout_stalk');
    assert.equal(sim.breakerTripped, true);
    assert.equal(sim.breachPhase, 'stalking_rear');
    sim.setStation('rear');
    sim.setBreakerResetHolding(true);
    advance(sim, 1.8);
    sim.setBreakerResetHolding(false);
    assert.equal(sim.breakerTripped, false);
    sim.toggleRearDeadbolt(true);
    advance(sim, 14.0);
    assert.equal(sim.mode, 'playing');
    assert.equal(sim.stats.breachesSurvived, 1);
  }

  // 5. false_headlights front rush defended by 3-sided blast shutter
  {
    const sim = new ShiftSim();
    sim.startShift(false, false);
    sim.triggerDeadAirTwist('false_headlights');
    assert.equal(sim.breachPhase, 'scratching_front');
    sim.toggleShutter(true);
    advance(sim, 9.0);
    assert.equal(sim.mode, 'playing');
    assert.equal(sim.stats.breachesSurvived, 1);
  }

  // 6. Missed anomaly queues retribution Dead-Air twist before the next car arrives
  {
    const sim = new ShiftSim();
    sim.startShift(false, false);
    sim.encounterIndex = 1;
    sim.nextCarDelay = 0.05;
    advance(sim, 10.0);
    assert.equal(sim.currentEncounter?.isAnomaly, true);
    sim.approveVehicle();
    assert.equal(sim.stats.anomaliesMissed, 1);
    advance(sim, 8.0);
    assert.ok(
      sim.activeTwist === 'side_knocker' || sim.activeTwist === 'blackout_stalk',
      `expected retribution Dead-Air twist after missed anomaly, got activeTwist=${sim.activeTwist}`,
    );
    assert.notEqual(sim.breachPhase, 'none');
  }

  // 7. Scheduled Dead-Air twist fires automatically during real empty-lane gap after Car #2 departs
  {
    const sim = new ShiftSim();
    sim.startShift(false, false);
    advance(sim, 12.0); // Car #1 (Clara)
    assert.equal(sim.carPhase, 'stopped');
    sim.approveVehicle();
    advance(sim, 18.0); // Car #2 (Dale) arrives & stops (no twist in gap 0)
    assert.equal(sim.carPhase, 'stopped');
    assert.equal(sim.encounterIndex, 1);
    sim.approveVehicle();
    advance(sim, 9.0); // Gap after Car #2 triggers scheduled Dead-Air twist before Car #3!
    assert.notEqual(sim.activeTwist, 'none', 'expected scheduled Dead-Air twist in empty gap after Car #2');
    assert.notEqual(sim.breachPhase, 'none');
  }
});
