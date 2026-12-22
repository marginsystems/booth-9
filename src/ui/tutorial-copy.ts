import type { ShiftSim } from '../sim/shift-sim.ts';
import type { TutorialStepId } from '../sim/types.ts';
import { uiText } from './key-hints.ts';

export interface TutorialCard {
  step: string;
  title: string;
  body: string;
  action: string;
  /** Dock button to light up, or '' while there is nothing to press. */
  dockId: string;
}

type ActiveStep = Exclude<TutorialStepId, 'complete'>;

const press = (key: string, control: string) => uiText(`PRESS [${key}] OR CLICK ${control}`, `TAP ${control}`);

/** Each card confirms the last check in a few words, then asks for exactly one new one. */
const STEPS: Record<ActiveStep, TutorialCard> = {
  check_pass: {
    step: '1 / 7',
    title: 'READ THE PASS',
    body: 'It is in your tray. It must say Harbor Cove and still be in date.',
    action: press('Q', 'PASS'),
    dockId: 'dock-pass',
  },
  check_plate: {
    step: '2 / 7',
    title: 'MATCH THE PLATE',
    body: 'The pass is good. The real plate on your screen must also read 7TR-418.',
    action: press('3', 'PLATE'),
    dockId: 'dock-plate',
  },
  check_thermal: {
    step: '3 / 7',
    title: 'SCAN FOR BODY HEAT',
    body: 'If it matches, scan the car. The living glow orange. The dead are blue.',
    action: press('1', 'HEAT'),
    dockId: 'dock-flir',
  },
  check_flood: {
    step: '4 / 7',
    title: 'LIGHT UP THE CAR',
    body: 'One warm driver is normal. Now see who is really sitting in there.',
    action: press('F', 'LIGHT'),
    dockId: 'dock-flood',
  },
  check_mirror: {
    step: '5 / 7',
    title: 'CHECK THE MIRROR',
    body: 'The round mirror outside can show what the glass does not.',
    action: press('D', 'MIRROR'),
    dockId: 'dock-right',
  },
  ask_intercom: {
    step: '6 / 7',
    title: 'ASK A QUESTION',
    body: 'A normal reflection. Now hear the story, and listen for lies.',
    action: press('E', 'TALK'),
    dockId: 'dock-talk',
  },
  make_decision: {
    step: '7 / 7',
    title: 'MAKE THE CALL',
    body: 'Every check is clean, so open the gate. If one ever fails, deny the car.',
    action: press('G', 'GATE'),
    dockId: 'dock-gate',
  },
};

export function getTutorialCard(sim: ShiftSim): TutorialCard | null {
  if (!sim.tutorialEnabled || sim.tutorialStep === 'complete') return null;
  const card = STEPS[sim.tutorialStep];
  if (sim.carPhase !== 'stopped') {
    return {
      ...card,
      title: 'A CAR IS COMING',
      body: 'Check who is inside. Then open the gate, or turn them away.',
      action: 'WAIT FOR IT TO STOP',
      dockId: '',
    };
  }
  if (sim.tutorialStep === 'check_pass' && sim.passInspected) {
    return { ...card, action: uiText('PRESS [Q] TO PUT IT BACK', 'TAP PASS TO PUT IT BACK') };
  }
  if (sim.tutorialStep === 'check_flood' && sim.floodlightOn) {
    return { ...card, action: uiText('PRESS [F] AGAIN BEFORE IT OVERHEATS', 'TAP LIGHT AGAIN BEFORE IT OVERHEATS') };
  }
  return card;
}
