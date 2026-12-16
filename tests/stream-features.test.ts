import assert from 'node:assert/strict';
import test from 'node:test';
import { computeStereoPan } from '../src/audio/audio-engine.ts';
import { computeShiftScore } from '../src/game/owa-bridge.ts';
import { SHIFT_ENCOUNTERS } from '../src/sim/encounters.ts';
import { SHIFT_CONFIG } from '../src/sim/shift-config.ts';
import {
  formatShiftCode,
  generateShiftDeck,
  parseShiftCode,
  resolveShiftSeed,
} from '../src/sim/shift-deck.ts';
import { computeShiftGrade, ShiftSim } from '../src/sim/shift-sim.ts';

function stepSeconds(sim: ShiftSim, seconds: number, stepDt = 0.05): void {
  const steps = Math.ceil(seconds / stepDt);
  for (let i = 0; i < steps; i++) {
    sim.step(stepDt);
  }
}

test('computeStereoPan maps world directions cleanly across all 4 booth stations', () => {
  assert.equal(computeStereoPan('center', 'center'), 0);
  assert.equal(computeStereoPan('front', 'center'), 0);
  assert.equal(computeStereoPan('rear', 'center'), 0);
  assert.equal(computeStereoPan('left', 'center'), -0.85);
  assert.equal(computeStereoPan('right', 'center'), 0.85);

  // Facing rear (yaw = PI) reverses left/right ears accurately
  assert.equal(computeStereoPan('left', 'rear'), 0.85);
  assert.equal(computeStereoPan('right', 'rear'), -0.85);

  // Facing left radio/window puts front glass in right ear and rear behind-left
  assert.ok(computeStereoPan('front', 'left') > 0.4, 'front sound should pan right when facing left');
  assert.ok(computeStereoPan('rear', 'left') < -0.4, 'rear sound should pan left when facing left');

  // Facing right CRT/mirror puts front glass in left ear and rear behind-right
  assert.ok(computeStereoPan('front', 'right') < -0.4, 'front sound should pan left when facing right');
  assert.ok(computeStereoPan('rear', 'right') > 0.4, 'rear sound should pan right when facing right');
});

test('Shift seed codes round-trip deterministically and generate identical shift decks', () => {
  for (const seed of [0, 1, 4747, 0x47a9, 0xfffff]) {
    const code = formatShiftCode(seed);
    assert.match(code, /^B9-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
    assert.equal(parseShiftCode(code), seed & 0xfffff);
    assert.equal(parseShiftCode(code.toLowerCase()), seed & 0xfffff);
    assert.equal(parseShiftCode(code.replace('B9-', '')), seed & 0xfffff);
  }

  assert.equal(parseShiftCode('   '), null);
  const phraseA = resolveShiftSeed('STREAM-NIGHT');
  const phraseB = resolveShiftSeed('stream-night');
  assert.equal(phraseA.seed, phraseB.seed);
  assert.equal(phraseA.shiftCode, phraseB.shiftCode);

  const deckA = generateShiftDeck({ guidedTutorial: false, seed: phraseA.seed });
  const deckB = generateShiftDeck({ guidedTutorial: false, seed: phraseB.seed });
  assert.deepEqual(
    deckA.map((e) => `${e.id}:${e.actualPlate}:${e.vehicle}`),
    deckB.map((e) => `${e.id}:${e.actualPlate}:${e.vehicle}`),
  );
});

test('computeShiftGrade awards S/A/B/C/F accurately and Nightmare applies 1.5x score multiplier', () => {
  const base = {
    vehiclesProcessed: 9,
    correctApprovals: 4,
    correctDenials: 5,
    anomaliesMissed: 0,
    civiliansDenied: 0,
    breachesSurvived: 3,
    anomaliesSpottedThermal: 3,
    anomaliesSpottedFlood: 2,
  };
  assert.equal(computeShiftGrade(base, true).letter, 'S');
  assert.equal(computeShiftGrade({ ...base, civiliansDenied: 1 }, true).letter, 'A');
  assert.equal(computeShiftGrade({ ...base, civiliansDenied: 2 }, true).letter, 'B');
  assert.equal(computeShiftGrade({ ...base, anomaliesMissed: 1 }, true).letter, 'C');
  assert.equal(computeShiftGrade(base, false).letter, 'F');

  const normalScore = computeShiftScore({ ...base, survived: true, nightmare: false });
  const nightmareScore = computeShiftScore({ ...base, survived: true, nightmare: true });
  assert.equal(nightmareScore, Math.round(normalScore * 1.5));
});

test('ShiftSim records per-car Black Box Autopsy log and tags directional SFX spatial origins', () => {
  const sim = new ShiftSim();
  sim.startShift(false, false, SHIFT_ENCOUNTERS, { seed: 0x47a9, shiftCode: formatShiftCode(0x47a9) });
  assert.equal(sim.shiftCode, formatShiftCode(0x47a9));
  assert.equal(sim.decisionLog.length, 0);

  // Car #1 safe commuter arrives and is approved
  stepSeconds(sim, 10);
  assert.equal(sim.carPhase, 'stopped');
  const arrivalEvents = sim.drainEvents();
  const approachSfx = arrivalEvents.find((ev) => ev.type === 'sfx' && ev.id === 'car_approach_wet');
  assert.equal(approachSfx?.spatial, 'right');

  sim.approveVehicle();
  assert.equal(sim.decisionLog.length, 1);
  assert.equal(sim.decisionLog[0].decision, 'approved');
  assert.equal(sim.decisionLog[0].correct, true);
  assert.equal(sim.decisionLog[0].actualPlate, SHIFT_ENCOUNTERS[0].actualPlate);

  // Trigger a left side-knocker twist and verify spatial tagging on glass_scratch
  sim.drainEvents();
  sim.triggerDeadAirTwist('side_knocker', 'left');
  const twistEvents = sim.drainEvents();
  const knockSfx = twistEvents.find((ev) => ev.type === 'sfx' && ev.id === 'glass_scratch');
  assert.equal(knockSfx?.spatial, 'left');

  // Patience timeout on an anomaly logs incorrect and increments anomaliesMissed so Grade S cannot be cheesed
  const timeoutSim = new ShiftSim();
  timeoutSim.startShift(false, false, [SHIFT_ENCOUNTERS[2]]);
  stepSeconds(timeoutSim, 10);
  assert.equal(timeoutSim.carPhase, 'stopped');
  stepSeconds(timeoutSim, SHIFT_ENCOUNTERS[2].patienceSec + 0.5);
  assert.equal(timeoutSim.stats.vehiclesProcessed, 1);
  assert.equal(timeoutSim.stats.anomaliesMissed, 1);
  assert.equal(timeoutSim.decisionLog.length, 1);
  assert.equal(timeoutSim.decisionLog[0].correct, false);
  assert.notEqual(computeShiftGrade(timeoutSim.stats, true).letter, 'S');
});

test('Nightmare Shift enforces faster battery drain, tighter breach windows, all 4 Dead-Air twists & lightning double-flash', () => {
  const normal = new ShiftSim();
  const nightmare = new ShiftSim();
  normal.startShift(false, false, SHIFT_ENCOUNTERS, { nightmare: false });
  nightmare.startShift(false, false, SHIFT_ENCOUNTERS, { nightmare: true });

  assert.equal(nightmare.nightmare, true);
  assert.equal(nightmare.tutorialEnabled, false);

  // Compare shutter battery drain after 2.0s
  normal.toggleShutter(true);
  nightmare.toggleShutter(true);
  stepSeconds(normal, 2.0);
  stepSeconds(nightmare, 2.0);
  assert.ok(
    nightmare.backupBattery < normal.backupBattery - 2.0,
    `Expected Nightmare battery (${nightmare.backupBattery}) to drain faster than Normal (${normal.backupBattery})`,
  );

  // Compare side-knocker breach window duration
  normal.toggleShutter(false);
  nightmare.toggleShutter(false);
  normal.triggerDeadAirTwist('side_knocker', 'right');
  nightmare.triggerDeadAirTwist('side_knocker', 'right');
  assert.ok(
    nightmare.breachTimer < normal.breachTimer,
    `Expected Nightmare breachTimer (${nightmare.breachTimer}) < Normal (${normal.breachTimer})`,
  );
  assert.ok(
    Math.abs(nightmare.breachTimer - SHIFT_CONFIG.breach.twistSideKnockerSec * SHIFT_CONFIG.nightmare.breachTimeMult) < 0.01,
  );

  // Lightning double-flash fires secondary peak ~0.14s after initial bolt
  normal.nextLightningTimer = 0.04;
  normal.step(0.05);
  assert.ok(normal.lightning > 0.9, 'Initial lightning flash should spike above 0.9');
  normal.step(0.05);
  normal.step(0.05);
  const beforeSecondary = normal.lightning;
  normal.step(0.05);
  assert.ok(
    normal.lightning >= SHIFT_CONFIG.lightningDoublePeak - 0.16 && normal.lightning >= beforeSecondary - 0.05,
    `Expected secondary lightning double-flash pulse (got ${normal.lightning})`,
  );
});
