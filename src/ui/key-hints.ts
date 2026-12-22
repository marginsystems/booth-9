/** True on phones and tablets, where keyboard hints are noise and controls need finger-sized targets. */
export const TOUCH_INPUT = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const KEY = '(?:[A-Z]|[1-3]|TAB|SPACE|ESC)';
const KEY_GROUP = `(?:\\[${KEY}(?:\\s*(?:/|->)\\s*${KEY})*\\]|\\(${KEY}\\s*->\\s*${KEY}\\))`;
const KEY_HINTS = `${KEY_GROUP}(?:\\+${KEY_GROUP})*`;
const KEY_HINT = new RegExp(`^${KEY_HINTS}\\s*|\\s${KEY_HINTS}`, 'g');

/** Removes key hints such as `[SPACE]`, `[TAB -> L]` or `[TAB]+[L]`, leaving wording that works for a tap. */
export function stripKeyHints(text: string): string {
  return text.replaceAll('HOLD [B]', 'HOLD BREAKER').replace(KEY_HINT, '');
}

/** In-game wording for the current input: keyboard text as written, or its touch version. */
export function uiText(text: string, touchText = stripKeyHints(text)): string {
  return TOUCH_INPUT ? touchText : text;
}

/** Applies the touch wording to static markup once at boot. */
export function stripKeyHintsIn(root: HTMLElement): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.nodeValue ?? '';
    if (text.includes('[')) node.nodeValue = stripKeyHints(text);
  }
}
