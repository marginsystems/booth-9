/** How long each part of the boot took, and each time the page stood still, in ms since the page opened. */
export const loadTimes: Array<{ step: string; at: number; ms: number }> = [];

const FREEZE = 'PAGE STOOD STILL';

/** Starts timing a part; call the result when it is done. */
export function timeStep(step: string): () => void {
  const from = performance.now();
  return () => {
    loadTimes.push({ step, at: Math.round(from), ms: Math.round(performance.now() - from) });
  };
}

/** Notes every gap of over 100 ms between two frames until the result is called. */
export function watchFreezes(): () => void {
  let last = performance.now();
  let frame = 0;
  const watch = () => {
    const now = performance.now();
    if (now - last > 100) loadTimes.push({ step: FREEZE, at: Math.round(last), ms: Math.round(now - last) });
    last = now;
    frame = requestAnimationFrame(watch);
  };
  frame = requestAnimationFrame(watch);
  return () => {
    watch();
    cancelAnimationFrame(frame);
  };
}

/** `?times=1` writes the list over the title screen, to read it on a phone without a debugger. A tap removes it. */
export function showLoadTimes(): void {
  if (!new URLSearchParams(location.search).has('times')) return;
  const freezes = loadTimes.filter(({ step }) => step === FREEZE).toSorted((a, b) => b.ms - a.ms);
  const lines = loadTimes
    .filter((entry) => entry.step !== FREEZE || freezes.indexOf(entry) < 12)
    .toSorted((a, b) => a.at - b.at)
    .map(({ step, at, ms }) => `${String(at).padStart(6)} +${String(ms).padEnd(6)} ${step}`);
  const list = document.createElement('pre');
  list.style.cssText =
    'position:fixed;left:8px;right:8px;bottom:8px;z-index:90;margin:0;padding:8px;max-height:60vh;overflow:auto;background:#0b0f12;color:#d6e0dc;font:10px/1.4 monospace';
  list.textContent = [
    `ready after ${Math.round(performance.now())} ms, longest freeze ${freezes[0]?.ms ?? 0} ms`,
    'start + length in ms, with the 12 longest freezes',
    ...lines,
  ].join('\n');
  list.addEventListener('click', () => list.remove());
  document.body.append(list);
}
