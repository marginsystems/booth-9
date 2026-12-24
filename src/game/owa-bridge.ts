import { REMIX } from '../remix.config.ts';

declare global {
  interface Window {
    OWA?: {
      score?: (value: number, opts?: { unit?: string; board?: string; checkpoint?: boolean }) => void;
      open?: (url: string) => boolean;
    };
  }
}

const lastCheckpoint = new Map<string, number>();
const finalSent = new Set<string>();

const { points } = REMIX;

export function computeShiftScore(stats: {
  correctApprovals: number;
  correctDenials: number;
  breachesSurvived: number;
  anomaliesMissed: number;
  civiliansDenied: number;
  survived: boolean;
  nightmare?: boolean;
}): number {
  const raw =
    stats.correctApprovals * points.safeCarPassed +
    stats.correctDenials * points.monsterDenied +
    stats.breachesSurvived * points.attackSurvived +
    (stats.survived ? points.shiftSurvived : 0) -
    stats.anomaliesMissed * points.monsterMissed -
    stats.civiliansDenied * points.safeCarDenied;
  const clamped = Math.max(0, raw);
  return stats.nightmare ? Math.round(clamped * REMIX.nightmare.points) : clamped;
}

function report(value: number, unit: string, board: string, final: boolean): void {
  if (value <= 0 || finalSent.has(board)) return;
  if (final) {
    finalSent.add(board);
  } else {
    if (lastCheckpoint.get(board) === value) return;
    lastCheckpoint.set(board, value);
  }
  try {
    window.OWA?.score?.(value, final ? { unit, board } : { unit, board, checkpoint: true });
  } catch {
    // Offline or standalone browser mode
  }
}

/**
 * While the shift runs, each new score is a checkpoint. The one final report goes out even if it equals the last.
 * A shift that ends on 0 has no final report: the arcade SDK rejects scores below 1 and saves the held checkpoint itself.
 */
export function reportShiftScore(score: number, final: boolean): void {
  report(score, 'pts', 'shift-score', final);
}

export function reportEndlessVehicles(count: number, final: boolean): void {
  report(count, 'cars', 'endless-vehicles', final);
}

/** The arcade's frame may not open tabs, so there the page around the game opens the link. */
export function openLinkThroughArcade(link: HTMLAnchorElement): void {
  link.addEventListener('click', (e) => {
    if (window.OWA?.open?.(link.href)) e.preventDefault();
  });
}

export function resetOwaReporter(): void {
  lastCheckpoint.clear();
  finalSent.clear();
}
