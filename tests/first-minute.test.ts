import assert from 'node:assert/strict';
import test from 'node:test';
import { BoothAudioEngine } from '../src/audio/audio-engine.ts';
import {
  computeShiftScore,
  reportEndlessVehicles,
  reportShiftScore,
  resetOwaReporter,
} from '../src/game/owa-bridge.ts';
import { ShiftSim } from '../src/sim/shift-sim.ts';
import { stripKeyHints } from '../src/ui/key-hints.ts';
import { getTutorialCard } from '../src/ui/tutorial-copy.ts';

interface SentScore {
  value: number;
  board?: string;
  checkpoint?: boolean;
}

function captureScores(): SentScore[] {
  const sent: SentScore[] = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      OWA: {
        score: (value: number, opts?: { board?: string; checkpoint?: boolean }) => {
          sent.push({ value, board: opts?.board, checkpoint: opts?.checkpoint });
        },
      },
    },
  });
  resetOwaReporter();
  return sent;
}

function stubStorage(value: unknown): void {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value });
}

function blocked(): never {
  throw new Error('blocked');
}

test('Scores during play are checkpoints and the shift ends with one final score, even when equal', () => {
  const sent = captureScores();
  const board = 'shift-score';
  for (const score of [0, 150, 150, 400]) reportShiftScore(score, false);
  for (let frame = 0; frame < 3; frame++) reportShiftScore(400, true);
  assert.deepEqual(sent, [
    { value: 150, board, checkpoint: true },
    { value: 400, board, checkpoint: true },
    { value: 400, board, checkpoint: undefined },
  ]);

  resetOwaReporter();
  reportShiftScore(400, false);
  assert.deepEqual(sent[3], { value: 400, board, checkpoint: true }, 'A new shift starts with checkpoints again');
});

test('Endless vehicle counts follow the same checkpoint and final rule on their own board', () => {
  const sent = captureScores();
  reportEndlessVehicles(1, false);
  reportEndlessVehicles(2, false);
  reportShiftScore(300, true);
  reportEndlessVehicles(2, true);
  const board = 'endless-vehicles';
  assert.deepEqual(
    sent.filter((s) => s.board === board),
    [
      { value: 1, board, checkpoint: true },
      { value: 2, board, checkpoint: true },
      { value: 2, board, checkpoint: undefined },
    ],
  );
});

test('Judging the guided first car correctly gives a first score', () => {
  const sent = captureScores();
  const sim = new ShiftSim();
  sim.startShift(false, true);
  while (sim.carPhase !== 'stopped') sim.step(0.05);
  sim.approveVehicle();
  reportShiftScore(computeShiftScore({ ...sim.stats, survived: false }), false);
  assert.deepEqual(sent, [{ value: 150, board: 'shift-score', checkpoint: true }]);
});

test('Mute is remembered between visits, and blocked storage never breaks it', () => {
  const store = new Map<string, string>();
  stubStorage({
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });

  assert.equal(new BoothAudioEngine().muted, false, 'Sound is on for a first visit');
  new BoothAudioEngine().setMuted(true);
  assert.equal(new BoothAudioEngine().muted, true);
  new BoothAudioEngine().setMuted(false);
  assert.equal(new BoothAudioEngine().muted, false);

  stubStorage({ getItem: blocked, setItem: blocked });
  const engine = new BoothAudioEngine();
  engine.setMuted(true);
  assert.equal(engine.muted, true);
});

test('Touch wording drops every key hint and keeps in-world brackets', () => {
  const cases: Array<[string, string]> = [
    ['FRONT BREACH! SLAM THE STEEL SHUTTER [SPACE] NOW!', 'FRONT BREACH! SLAM THE STEEL SHUTTER NOW!'],
    ['TURN REAR [TAB], HOLD [B] TO RESTORE POWER', 'TURN REAR, HOLD BREAKER TO RESTORE POWER'],
    ['Lock Rear Deadbolt [TAB]+[L].', 'Lock Rear Deadbolt.'],
    ['time Rear MAG-LOCK [TAB -> L] (~14s hold)', 'time Rear MAG-LOCK (~14s hold)'],
    ['RESET BREAKER ON REAR RIGHT WALL (TAB -> B)', 'RESET BREAKER ON REAR RIGHT WALL'],
    ['[F] FLOODLIGHT \u00b7 [D] MIRROR', 'FLOODLIGHT \u00b7 MIRROR'],
    ['PUT BACK IN TRAY [Q / ESC]', 'PUT BACK IN TRAY'],
    [' - Turn to the REAR [TAB] and hold', ' - Turn to the REAR and hold'],
    ['RADIO [STATIC]: "...Booth Nine..."', 'RADIO [STATIC]: "...Booth Nine..."'],
  ];
  for (const [input, expected] of cases) assert.equal(stripKeyHints(input), expected);
});

test('Every guide card is short and points at one control once the car has stopped', () => {
  const sim = new ShiftSim();
  sim.startShift(false, true);
  assert.equal(getTutorialCard(sim)?.dockId, '', 'Nothing to press while the car rolls in');
  while (sim.carPhase !== 'stopped') sim.step(0.05);

  const steps: Array<[string, () => void]> = [
    ['dock-pass', () => [true, false].forEach((open) => sim.togglePassInspect(open))],
    ['dock-plate', () => sim.setCrtChannel('approach')],
    ['dock-flir', () => sim.setCrtChannel('thermal')],
    ['dock-flood', () => [true, false].forEach((on) => sim.toggleFloodlight(on))],
    ['dock-right', () => sim.setStation('right')],
    ['dock-talk', () => sim.pressIntercomTalk()],
    ['dock-gate', () => sim.approveVehicle()],
  ];
  for (const [dockId, act] of steps) {
    const card = getTutorialCard(sim);
    assert.equal(card?.dockId, dockId);
    assert.ok((card?.body.length ?? 99) <= 84, `Card copy must fit two lines: ${card?.body}`);
    act();
  }
  assert.equal(getTutorialCard(sim), null);
});
