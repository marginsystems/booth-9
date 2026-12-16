declare global {
  interface Window {
    OWA?: {
      score?: (value: number, opts?: { unit?: string; board?: string }) => void;
    };
  }
}

let lastReportedScore = -1;
let lastReportedEndless = -1;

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

export function reportShiftScore(score: number): void {
  if (score <= 0 || score === lastReportedScore) return;
  lastReportedScore = score;
  try {
    window.OWA?.score?.(score, { unit: 'pts', board: 'shift-score' });
  } catch {
    // Offline or standalone browser mode
  }
}

export function reportEndlessVehicles(count: number): void {
  if (count <= 0 || count === lastReportedEndless) return;
  lastReportedEndless = count;
  try {
    window.OWA?.score?.(count, { unit: 'cars', board: 'endless-vehicles' });
  } catch {
    // Offline or standalone browser mode
  }
}

export function resetOwaReporter(): void {
  lastReportedScore = -1;
  lastReportedEndless = -1;
}
