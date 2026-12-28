import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_PORTRAIT_FOV, portraitFov } from '../src/render/camera-fov.ts';
import { ShiftSim } from '../src/sim/shift-sim.ts';
import { BoothHud, type HudCallbacks } from '../src/ui/hud.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function isReplaySelector(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 128;
}

function isReplayPoint(v: unknown): v is [number, number] {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    Number.isInteger(v[0]) &&
    v[0] >= 0 &&
    v[0] < 360 &&
    Number.isInteger(v[1]) &&
    v[1] >= 0 &&
    v[1] < 640
  );
}

function isReplayGesture(g: unknown): boolean {
  if (isReplaySelector(g) || isReplayPoint(g)) return true;
  if (Array.isArray(g)) return g.length === 4 && isReplayPoint(g.slice(0, 2)) && isReplayPoint(g.slice(2));
  if (g && typeof g === 'object' && 'from' in g && 'by' in g) {
    const drag = g as { from: unknown; by: unknown };
    return (
      isReplaySelector(drag.from) &&
      Array.isArray(drag.by) &&
      drag.by.length === 2 &&
      drag.by.every((v) => Number.isInteger(v) && Math.abs(v) <= 320)
    );
  }
  return false;
}

interface WriteCounters {
  textContent: number;
  innerHTML: number;
  inert: number;
  classOps: number;
  style: Record<string, number>;
}

class SpyClassList {
  private readonly set = new Set<string>();
  private readonly counters: WriteCounters;

  constructor(counters: WriteCounters, initial: string[] = []) {
    this.counters = counters;
    for (const cls of initial) this.set.add(cls);
  }

  add(...tokens: string[]): void {
    this.counters.classOps++;
    for (const t of tokens) this.set.add(t);
  }

  remove(...tokens: string[]): void {
    this.counters.classOps++;
    for (const t of tokens) this.set.delete(t);
  }

  toggle(token: string, force?: boolean): boolean {
    this.counters.classOps++;
    if (force === undefined) {
      if (this.set.has(token)) {
        this.set.delete(token);
        return false;
      }
      this.set.add(token);
      return true;
    }
    if (force) {
      this.set.add(token);
      return true;
    }
    this.set.delete(token);
    return false;
  }

  contains(token: string): boolean {
    return this.set.has(token);
  }
}

class SpyStyle {
  private readonly values = new Map<string, string>();
  private readonly counters: WriteCounters;

  constructor(counters: WriteCounters) {
    this.counters = counters;
  }

  private getProp(name: string): string {
    return this.values.get(name) ?? '';
  }

  private setProp(name: string, value: string): void {
    this.counters.style[name] = (this.counters.style[name] ?? 0) + 1;
    this.values.set(name, value);
  }

  setProperty(name: string, value: string): void {
    this.setProp(name, value);
  }

  get width(): string {
    return this.getProp('width');
  }
  set width(v: string) {
    this.setProp('width', v);
  }

  get background(): string {
    return this.getProp('background');
  }
  set background(v: string) {
    this.setProp('background', v);
  }

  get color(): string {
    return this.getProp('color');
  }
  set color(v: string) {
    this.setProp('color', v);
  }

  get left(): string {
    return this.getProp('left');
  }
  set left(v: string) {
    this.setProp('left', v);
  }

  get top(): string {
    return this.getProp('top');
  }
  set top(v: string) {
    this.setProp('top', v);
  }

  get display(): string {
    return this.getProp('display');
  }
  set display(v: string) {
    this.setProp('display', v);
  }

  get transform(): string {
    return this.getProp('transform');
  }
  set transform(v: string) {
    this.setProp('transform', v);
  }
}

class SpyElement {
  readonly id: string;
  readonly dataset: Record<string, string>;
  readonly counters: WriteCounters = {
    textContent: 0,
    innerHTML: 0,
    inert: 0,
    classOps: 0,
    style: {},
  };
  readonly classList: SpyClassList;
  readonly style: SpyStyle;
  disabled = false;
  value = '';
  className = '';
  offsetWidth = 100;
  offsetHeight = 28;
  private _textContent = '';
  private _innerHTML = '';
  private _inert = false;

  constructor(id: string, opts?: { dataset?: Record<string, string>; classes?: string[]; disabled?: boolean }) {
    this.id = id;
    this.dataset = opts?.dataset ?? {};
    this.classList = new SpyClassList(this.counters, opts?.classes);
    this.style = new SpyStyle(this.counters);
    this.disabled = opts?.disabled ?? false;
  }

  get textContent(): string {
    return this._textContent;
  }
  set textContent(v: string) {
    this.counters.textContent++;
    this._textContent = v;
  }

  get innerHTML(): string {
    return this._innerHTML;
  }
  set innerHTML(v: string) {
    this.counters.innerHTML++;
    this._innerHTML = v;
  }

  get inert(): boolean {
    return this._inert;
  }
  set inert(v: boolean) {
    this.counters.inert++;
    this._inert = v;
  }

  addEventListener(_type: string, _listener: unknown): void {
    // No-op in headless unit test
  }
}

function createFakeHudDom(): {
  elements: Map<string, SpyElement>;
  documentObj: {
    getElementById: (id: string) => SpyElement | null;
    querySelectorAll: (selector: string) => SpyElement[];
    documentElement: SpyElement;
    body: SpyElement;
  };
} {
  const elements = new Map<string, SpyElement>();
  const add = (id: string, opts?: { dataset?: Record<string, string>; classes?: string[]; disabled?: boolean }) => {
    const el = new SpyElement(id, opts);
    elements.set(id, el);
    return el;
  };

  const simpleIds = [
    'shift-veil',
    'loading-screen',
    'load-bar',
    'load-sub',
    'shift-seed-input',
    'maker',
    'hud',
    'hud-clock',
    'hud-mode-badge',
    'hud-veh',
    'bar-bat',
    'txt-bat',
    'bar-heat',
    'bar-bolt',
    'pill-lock',
    'pill-rear',
    'breaker-hold-label',
    'bar-breaker-reset',
    'hud-cam-label',
    'btn-stream-hud',
    'stream-hud-label',
    'btn-help',
    'btn-mixer',
    'mixer-close',
    'vol-voice',
    'vol-voice-val',
    'vol-sfx',
    'vol-sfx-val',
    'vol-ambience',
    'vol-ambience-val',
    'mute-label',
    'btn-mute',
    'toast-bar',
    'subtitle-box',
    'hover-tip',
    'check-strip',
    'chk-pass',
    'chk-plate',
    'chk-flir',
    'chk-flood',
    'chk-talk',
    'tutorial-card',
    'tut-step-label',
    'tut-content',
    'tut-title',
    'tut-body',
    'tut-action',
    'tut-skip-btn',
    'pass-modal',
    'pass-stamp',
    'pass-photo',
    'pass-name',
    'pass-plate',
    'pass-veh',
    'pass-dest',
    'pass-exp',
    'pass-close',
    'clipboard-modal',
    'clip-list',
    'clip-close',
    'help-modal',
    'help-close',
    'report-overlay',
    'report-stamp',
    'report-grade-badge',
    'report-seed-code',
    'copy-seed-btn',
    'report-title',
    'report-detail',
    'report-autopsy-wrap',
    'report-autopsy',
    'st-proc',
    'st-den',
    'st-br',
    'retry-btn',
    'report-nightmare-btn',
    'report-endless-btn',
  ];
  for (const id of simpleIds) add(id);

  add('title-overlay', { classes: ['hidden'] });
  add('audio-mixer-popover', { classes: ['hidden'] });
  add('play-btn', { disabled: true });
  add('play-direct-btn', { disabled: true });
  add('nightmare-btn', { disabled: true });
  add('endless-btn', { disabled: true });

  const stationButtons = [
    add('dock-left', { dataset: { station: 'left' } }),
    add('dock-center', { dataset: { station: 'center' } }),
    add('dock-right', { dataset: { station: 'right' } }),
    add('dock-rear', { dataset: { station: 'rear' } }),
  ];

  const actionButtons = [
    add('dock-rules', { dataset: { action: 'clipboard' } }),
    add('dock-pass', { dataset: { action: 'pass' } }),
    add('dock-plate', { dataset: { action: 'cam_approach' } }),
    add('dock-flir', { dataset: { action: 'cam_thermal' } }),
    add('dock-flood', { dataset: { action: 'floodlight' } }),
    add('dock-talk', { dataset: { action: 'intercom' } }),
    add('dock-gate', { dataset: { action: 'approve' } }),
    add('dock-deny', { dataset: { action: 'deny' } }),
    add('dock-cam-rear', { dataset: { action: 'cam_rear' } }),
    add('dock-shutter', { dataset: { action: 'shutter' } }),
    add('dock-bolt', { dataset: { action: 'deadbolt' } }),
    add('dock-breaker', { dataset: { action: 'breaker' } }),
  ];

  const dockButtons = [...stationButtons, ...actionButtons.filter((b) => b.id !== 'dock-breaker')];

  return {
    elements,
    documentObj: {
      getElementById: (id: string) => elements.get(id) ?? null,
      querySelectorAll: (selector: string) => {
        if (selector === '#hud-dock .dock-btn') return dockButtons;
        if (selector === '[data-station]') return stationButtons;
        if (selector === '[data-action]') return actionButtons;
        return [];
      },
      documentElement: new SpyElement('html'),
      body: new SpyElement('body'),
    },
  };
}

function getEl(map: Map<string, SpyElement>, id: string): SpyElement {
  const el = map.get(id);
  assert.ok(el, `Missing fake element #${id}`);
  return el;
}

function snapshotTotals(elements: Map<string, SpyElement>): Record<string, number> {
  let textContent = 0;
  let innerHTML = 0;
  let inert = 0;
  let classOps = 0;
  let styleOps = 0;
  for (const el of elements.values()) {
    textContent += el.counters.textContent;
    innerHTML += el.counters.innerHTML;
    inert += el.counters.inert;
    classOps += el.counters.classOps;
    for (const n of Object.values(el.counters.style)) styleOps += n;
  }
  return { textContent, innerHTML, inert, classOps, styleOps };
}

test('portraitFov keeps desktop/landscape at 60 deg, widens portrait smoothly <= 80 deg, and handles invalid aspects', () => {
  // Desktop and square aspects must stay exact baseFov (60)
  for (const aspect of [1, 4 / 3, 16 / 10, 16 / 9, 21 / 9, 3]) {
    assert.equal(portraitFov(60, aspect), 60, `aspect ${aspect} must keep baseFov 60`);
  }

  // Portrait aspects widen monotonically and clamp cleanly <= 80
  const aspects = [0.99, 0.9, 0.8, 0.75, 360 / 640, 390 / 844, 430 / 932, 0.3, 0.1];
  let prev = 60;
  for (const aspect of aspects) {
    const fov = portraitFov(60, aspect);
    assert.ok(fov > 60, `portrait aspect ${aspect} should widen above 60 (got ${fov})`);
    assert.ok(fov <= MAX_PORTRAIT_FOV, `portrait aspect ${aspect} must clamp <= ${MAX_PORTRAIT_FOV} (got ${fov})`);
    assert.ok(fov >= prev, `portrait FOV should be monotonic as aspect narrows (${fov} < ${prev})`);
    prev = fov;
  }

  // Smooth transition near aspect = 1 and exact clamp on narrow phones
  assert.ok(portraitFov(60, 0.999) < 60.2, 'FOV should transition smoothly just below aspect = 1');
  assert.equal(portraitFov(60, 360 / 640), 80, '9:16 portrait should reach the 80 deg ceiling');
  assert.equal(portraitFov(60, 0.2), 80, 'extreme narrow portrait must stay clamped at 80 deg');

  // Invalid / non-positive aspects and invalid baseFov are safe
  for (const badAspect of [0, -0.5, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(portraitFov(60, badAspect), 60, `invalid aspect ${badAspect} must safely return baseFov`);
  }
  assert.equal(portraitFov(0, 0.5), 0);
  assert.equal(portraitFov(180, 0.5), 180);
});

test('BoothHud.sync dirty-checks all meter styles, text, and classes across unchanged 60 Hz frames', () => {
  const prevDocDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevWinDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  const { elements, documentObj } = createFakeHudDom();
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: documentObj });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      innerWidth: 360,
      innerHeight: 640,
      setTimeout: (fn: () => void) => {
        fn();
        return 1;
      },
      clearTimeout: () => {},
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: () => null,
      setItem: () => {},
    },
  });

  try {
    const cb: HudCallbacks = {
      onStart: () => {},
      onStation: () => {},
      onAction: () => {},
      onBreakerHold: () => {},
      onGetMuted: () => false,
      onSetMuted: () => {},
      onGetAudioVolumes: () => ({ voice: 1, sfx: 0.85, ambience: 0.78 }),
      onSetAudioVolume: () => {},
      onSkipTutorial: () => {},
      onToggleHelp: () => {},
    };

    const hud = new BoothHud(cb);
    hud.markReady();
    assert.equal(getEl(elements, 'play-btn').disabled, false);
    assert.equal(getEl(elements, 'play-direct-btn').disabled, false);
    assert.equal(getEl(elements, 'nightmare-btn').disabled, false);
    assert.equal(getEl(elements, 'endless-btn').disabled, false);

    const sim = new ShiftSim();
    sim.startShift(false, false);

    // First sync writes initial values once
    hud.sync(sim, 1 / 60);

    const txtBat = getEl(elements, 'txt-bat');
    const barBat = getEl(elements, 'bar-bat');
    const barHeat = getEl(elements, 'bar-heat');
    const barBolt = getEl(elements, 'bar-bolt');
    const pillLock = getEl(elements, 'pill-lock');
    const barBreaker = getEl(elements, 'bar-breaker-reset');

    assert.equal(txtBat.textContent, '100%');
    assert.equal(barBat.style.width, '100%');
    assert.equal(barBat.style.background, '#58f29e');
    assert.equal(barHeat.style.width, '0%');
    assert.equal(barHeat.style.background, '#58f29e');
    assert.equal(barBolt.style.width, '0%');
    assert.equal(pillLock.style.color, '#ff9a94');

    assert.equal(txtBat.counters.textContent, 1);
    assert.equal(barBat.counters.style.width, 1);
    assert.equal(barBat.counters.style.background, 1);
    assert.equal(barHeat.counters.style.width, 1);
    assert.equal(barHeat.counters.style.background, 1);
    assert.equal(barBolt.counters.style.width, 1);
    assert.equal(barBolt.counters.style.background, 1);
    assert.equal(pillLock.counters.style.color, 1);

    // 60 repeated frames with unchanged state must cause ZERO DOM mutations
    const beforeSteady = snapshotTotals(elements);
    for (let i = 0; i < 60; i++) {
      hud.sync(sim, 1 / 60);
    }
    const afterSteady = snapshotTotals(elements);
    assert.deepEqual(afterSteady, beforeSteady, 'Unchanged state across 60 sync() frames must perform zero DOM writes');

    // Mutate battery, flood heat, bolt heat/lock, and blackout breaker progress
    sim.backupBattery = 40;
    sim.floodHeat = 0.72;
    sim.rearDeadboltLocked = true;
    sim.deadboltHeat = 0.5;
    sim.breakerTripped = true;
    sim.breakerResetProgress = 0.65;

    hud.sync(sim, 1 / 60);

    assert.equal(txtBat.textContent, '40%');
    assert.equal(barBat.style.width, '40%');
    assert.equal(barBat.style.background, '#f5a642');
    assert.equal(barHeat.style.width, '72%');
    assert.equal(barHeat.style.background, '#f5a642');
    assert.equal(barBolt.style.width, '50%');
    assert.equal(barBolt.style.background, '#58f29e');
    assert.equal(pillLock.style.color, '#ff382e');
    assert.equal(barBreaker.style.width, '65%');
    assert.equal(barBreaker.counters.style.width, 1);

    // Steady frames during blackout must also cause ZERO DOM mutations
    const beforeBlackoutSteady = snapshotTotals(elements);
    for (let i = 0; i < 20; i++) {
      hud.sync(sim, 1 / 60);
    }
    assert.deepEqual(
      snapshotTotals(elements),
      beforeBlackoutSteady,
      'Unchanged blackout state must perform zero DOM writes including barBreakerReset.style.width',
    );
  } finally {
    if (prevDocDesc) Object.defineProperty(globalThis, 'document', prevDocDesc);
    else Reflect.deleteProperty(globalThis, 'document');
    if (prevWinDesc) Object.defineProperty(globalThis, 'window', prevWinDesc);
    else Reflect.deleteProperty(globalThis, 'window');
    if (prevStorageDesc) Object.defineProperty(globalThis, 'localStorage', prevStorageDesc);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('index.html #owa-portrait JSON matches the local schema mirror and real window/CRT DOM ids', () => {
  // Validates structure locally against a mirror of OWA's replay schema and booth-9's DOM ids
  // (does not import OWA's parseReplay across repos).
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const match = html.match(/<script\s+type="application\/json"\s+id="owa-portrait">([\s\S]*?)<\/script>/);
  assert.ok(match, 'index.html must include <script type="application/json" id="owa-portrait">');

  const raw = match[1];
  assert.ok(raw.length <= 2048, `owa-portrait JSON must be <= 2048 chars (got ${raw.length})`);

  const data: unknown = JSON.parse(raw);
  assert.ok(data && typeof data === 'object' && !Array.isArray(data), 'owa-portrait must be a JSON object');
  const record = data as Record<string, unknown>;

  const allowedKeys = new Set(['setup', 'ready', 'play', 'changed']);
  for (const key of Object.keys(record)) {
    assert.ok(allowedKeys.has(key), `Unexpected key "${key}" in owa-portrait`);
  }

  if (record.setup !== undefined) {
    assert.ok(Array.isArray(record.setup), 'setup must be an array');
    assert.ok(record.setup.length <= 12, 'setup must have <= 12 steps');
    for (const step of record.setup) {
      const valid =
        isReplaySelector(step) ||
        isReplayPoint(step) ||
        (typeof step === 'number' && Number.isInteger(step) && step >= 0 && step <= 15000);
      assert.ok(valid, `Invalid setup step: ${JSON.stringify(step)}`);
    }
  }
  if (record.ready !== undefined) assert.ok(isReplaySelector(record.ready), 'ready must be a valid selector');
  if (record.changed !== undefined) assert.ok(isReplaySelector(record.changed), 'changed must be a valid selector');

  assert.ok(Array.isArray(record.play), 'play must be an array');
  assert.ok(record.play.length >= 1 && record.play.length <= 6, 'play must have 1..6 gestures');
  for (const g of record.play) {
    assert.ok(isReplayGesture(g), `Invalid play gesture: ${JSON.stringify(g)}`);
  }

  // Every #id referenced in selectors must exist in index.html
  const domIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const selectorStrings: string[] = [];
  if (Array.isArray(record.setup)) {
    for (const s of record.setup) if (typeof s === 'string') selectorStrings.push(s);
  }
  if (typeof record.ready === 'string') selectorStrings.push(record.ready);
  if (typeof record.changed === 'string') selectorStrings.push(record.changed);
  for (const g of record.play) {
    if (typeof g === 'string') selectorStrings.push(g);
    else if (g && typeof g === 'object' && 'from' in g && typeof (g as { from: unknown }).from === 'string') {
      selectorStrings.push((g as { from: string }).from);
    }
  }
  for (const sel of selectorStrings) {
    for (const idMatch of sel.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
      assert.ok(domIds.has(idMatch[1]), `Selector "${sel}" references missing DOM id "#${idMatch[1]}"`);
    }
  }

  // Starts via #play-direct-btn:enabled (which begins disabled until ready) and checks window/CRT tools without #dock-rear
  assert.match(html, /<button id="play-direct-btn"[^>]*\bdisabled\b/, '#play-direct-btn must begin disabled until markReady()');
  assert.ok(
    Array.isArray(record.setup) && record.setup.includes('#play-direct-btn:enabled'),
    'setup must launch via #play-direct-btn:enabled',
  );
  assert.ok(record.play.includes('#dock-flood'), 'play should showcase #dock-flood');
  assert.ok(record.play.includes('#dock-flir'), 'play should showcase #dock-flir');
  assert.ok(record.play.includes('#dock-plate'), 'play should showcase #dock-plate');
  assert.ok(!record.play.includes('#dock-rear'), 'play must stay at window/CRT instead of spinning to #dock-rear');
  assert.match(html, /<meta\s+name="viewport"[^>]*viewport-fit=cover/, 'viewport meta should include viewport-fit=cover');
});

test('src/ui/styles.css provides upright portrait safe-area 100dvh layout without removing inline box rules', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'styles.css'), 'utf8');
  const portraitIdx = css.indexOf('@media (max-width: 640px) and (orientation: portrait)');
  const inlineIdx = css.indexOf('@media (max-height: 300px) and (max-width: 699px)');
  assert.ok(portraitIdx !== -1, 'styles.css must define @media (max-width: 640px) and (orientation: portrait)');
  assert.ok(inlineIdx !== -1, 'styles.css must preserve @media (max-height: 300px) and (max-width: 699px)');
  assert.ok(portraitIdx < inlineIdx, 'portrait media query must precede the <=300px inline box override');

  const portraitBlock = css.substring(portraitIdx, inlineIdx);
  for (const token of [
    '100dvh',
    'env(safe-area-inset-top)',
    'env(safe-area-inset-bottom)',
    'env(safe-area-inset-left)',
    'env(safe-area-inset-right)',
    'touch-action: none',
    '#btn-mixer',
  ]) {
    assert.notEqual(portraitBlock.indexOf(token), -1, `portrait layout must include ${token}`);
  }
});
