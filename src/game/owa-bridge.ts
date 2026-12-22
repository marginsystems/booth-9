declare global {
  interface Window {
    OWA?: {
      score?: (value: number, opts?: { unit?: string; board?: string; checkpoint?: boolean }) => void;
    };
  }
}

const lastCheckpoint = new Map<string, number>();
const finalSent = new Set<string>();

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
    stats.correctApprovals * 150 +
    stats.correctDenials * 250 +
    stats.breachesSurvived * 400 +
    (stats.survived ? 1000 : 0) -
    stats.anomaliesMissed * 300 -
    stats.civiliansDenied * 100;
  const clamped = Math.max(0, raw);
  return stats.nightmare ? Math.round(clamped * 1.5) : clamped;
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

export function resetOwaReporter(): void {
  lastCheckpoint.clear();
  finalSent.clear();
}
