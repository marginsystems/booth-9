import type { AudioBusName, AudioMixerVolumes } from '../audio/audio-engine.ts';
import { openLinkThroughArcade } from '../game/owa-bridge.ts';
import type { InteractAction } from '../render/booth-hardware.ts';
import { computeShiftGrade, type ShiftSim } from '../sim/shift-sim.ts';
import type { CameraStation, ShiftDecisionRecord, ShiftRuleEntry } from '../sim/types.ts';
import { FadeSwap } from './fade-swap.ts';
import { stripKeyHintsIn, TOUCH_INPUT, uiText } from './key-hints.ts';
import { getTutorialCard } from './tutorial-copy.ts';

export interface StartShiftRequest {
  endless: boolean;
  guidedTutorial: boolean;
  nightmare: boolean;
  seedCode?: string;
}

export interface HudCallbacks {
  onStart: (req: StartShiftRequest) => void;
  onStation: (station: CameraStation) => void;
  onAction: (action: InteractAction) => void;
  onBreakerHold: (holding: boolean) => void;
  onGetMuted: () => boolean;
  onSetMuted: (muted: boolean) => void;
  onGetAudioVolumes: () => AudioMixerVolumes;
  onSetAudioVolume: (bus: AudioBusName, value: number) => void;
  onSkipTutorial: () => void;
  onToggleHelp: () => void;
}

const STREAM_HUD_STORAGE_KEY = 'booth9.streamHud';
const VEIL_MS = 260;

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderAutopsyRowHtml(rec: ShiftDecisionRecord): string {
  const pillText = rec.correct
    ? rec.decision === 'approved'
      ? 'CLEAR'
      : 'CAUGHT'
    : rec.isAnomaly
      ? rec.decision === 'approved'
        ? 'MISSED'
        : 'TIMEOUT'
      : 'CITATION';
  const pillCls = rec.correct ? 'ok' : 'bad';
  return `<div class="autopsy-row">
    <span class="autopsy-time">${escapeHtml(rec.hourLabel)}</span>
    <span class="autopsy-plate">${escapeHtml(rec.actualPlate)}</span>
    <div class="autopsy-info">${escapeHtml(rec.driverName)}<small>${escapeHtml(uiText(rec.summary))}</small></div>
    <span class="autopsy-pill ${pillCls}">${pillText}</span>
  </div>`;
}

function renderRuleCardHtml(r: ShiftRuleEntry): string {
  const boloCls = r.isBolo ? ' bolo' : '';
  return `<div class="rule-card${boloCls}">
    <div class="rule-card-head">
      <span class="rule-code">${r.code} &middot; ${r.title}</span>
      <span class="rule-tool">${uiText(r.toolHint)}</span>
    </div>
    <div class="rule-line"><span class="rule-tag-pass">${r.isBolo ? 'ALERT:' : 'PASS:'}</span> ${uiText(r.passRule)}</div>
    <div class="rule-line"><span class="rule-tag-deny">${r.isBolo ? 'ACTION:' : 'DENY:'}</span> ${uiText(r.denyRule)}</div>
  </div>`;
}

function mustEl<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required HUD element #${id}`);
  }
  return el as T;
}

export class BoothHud {
  private readonly cb: HudCallbacks;
  private readonly veilEl = mustEl('shift-veil');
  private readonly loadingEl = mustEl('loading-screen');
  private readonly loadBar = mustEl('load-bar');
  private readonly loadSub = mustEl('load-sub');
  private readonly titleEl = mustEl('title-overlay');
  private readonly playBtn = mustEl<HTMLButtonElement>('play-btn');
  private readonly playDirectBtn = mustEl<HTMLButtonElement>('play-direct-btn');
  private readonly nightmareBtn = mustEl<HTMLButtonElement>('nightmare-btn');
  private readonly endlessBtn = mustEl<HTMLButtonElement>('endless-btn');
  private readonly seedInput = mustEl<HTMLInputElement>('shift-seed-input');

  private readonly hudEl = mustEl('hud');
  private readonly clock = new FadeSwap(mustEl('hud-clock'));
  private readonly modeBadge = mustEl('hud-mode-badge');
  private readonly veh = new FadeSwap(mustEl('hud-veh'));
  private readonly barBat = mustEl('bar-bat');
  private readonly txtBat = mustEl('txt-bat');
  private readonly barHeat = mustEl('bar-heat');
  private readonly barBolt = mustEl('bar-bolt');
  private readonly pillLock = mustEl('pill-lock');
  private readonly lockState = new FadeSwap(mustEl('pill-rear'));
  private readonly breakerHoldLabel = new FadeSwap(mustEl('breaker-hold-label'));
  private readonly barBreakerReset = mustEl('bar-breaker-reset');
  private readonly camLabel = new FadeSwap(mustEl('hud-cam-label'));
  private readonly streamHudBtn = mustEl<HTMLButtonElement>('btn-stream-hud');
  private readonly streamHudLabel = new FadeSwap(mustEl('stream-hud-label'));
  private readonly helpBtn = mustEl<HTMLButtonElement>('btn-help');
  private readonly mixerBtn = mustEl<HTMLButtonElement>('btn-mixer');
  private readonly mixerPopover = mustEl('audio-mixer-popover');
  private readonly volVoiceInput = mustEl<HTMLInputElement>('vol-voice');
  private readonly volVoiceVal = mustEl('vol-voice-val');
  private readonly volSfxInput = mustEl<HTMLInputElement>('vol-sfx');
  private readonly volSfxVal = mustEl('vol-sfx-val');
  private readonly volAmbInput = mustEl<HTMLInputElement>('vol-ambience');
  private readonly volAmbVal = mustEl('vol-ambience-val');
  private readonly muteLabel = new FadeSwap(mustEl('mute-label'));
  private readonly toastEl = mustEl('toast-bar');
  private readonly toast = new FadeSwap(this.toastEl);
  private readonly subEl = mustEl('subtitle-box');
  private readonly subtitle = new FadeSwap(this.subEl);
  private readonly hoverTip = mustEl('hover-tip');

  private readonly checkStrip = mustEl('check-strip');
  private readonly chkPass = mustEl('chk-pass');
  private readonly chkPlate = mustEl('chk-plate');
  private readonly chkFlir = mustEl('chk-flir');
  private readonly chkFlood = mustEl('chk-flood');
  private readonly chkTalk = mustEl('chk-talk');

  private readonly tutCard = mustEl('tutorial-card');
  private readonly tutStep = new FadeSwap(mustEl('tut-step-label'));
  private readonly tutContent = new FadeSwap(mustEl('tut-content'));
  private readonly tutTitle = mustEl('tut-title');
  private readonly tutBody = mustEl('tut-body');
  private readonly tutAction = mustEl('tut-action');

  private readonly dockBreaker = mustEl('dock-breaker');
  private readonly dockShutter = mustEl('dock-shutter');
  private readonly dockBolt = mustEl('dock-bolt');
  private readonly dockRear = mustEl('dock-rear');

  private readonly passModal = mustEl('pass-modal');
  private readonly passStamp = mustEl('pass-stamp');
  private readonly passPhoto = mustEl('pass-photo');
  private readonly passName = mustEl('pass-name');
  private readonly passPlate = mustEl('pass-plate');
  private readonly passVeh = mustEl('pass-veh');
  private readonly passDest = mustEl('pass-dest');
  private readonly passExp = mustEl('pass-exp');

  private readonly clipModal = mustEl('clipboard-modal');
  private readonly clipList = mustEl('clip-list');
  private readonly helpModal = mustEl('help-modal');

  private readonly reportEl = mustEl('report-overlay');
  private readonly reportStamp = mustEl('report-stamp');
  private readonly reportGradeBadge = mustEl('report-grade-badge');
  private readonly reportSeedCode = mustEl('report-seed-code');
  private readonly copySeedBtn = mustEl<HTMLButtonElement>('copy-seed-btn');
  private readonly reportTitle = mustEl('report-title');
  private readonly reportDetail = mustEl('report-detail');
  private readonly reportAutopsyWrap = mustEl('report-autopsy-wrap');
  private readonly reportAutopsy = mustEl('report-autopsy');
  private readonly stProc = mustEl('st-proc');
  private readonly stDen = mustEl('st-den');
  private readonly stBr = mustEl('st-br');

  private readonly dockButtons: HTMLButtonElement[];
  private readonly stationButtons: HTMLButtonElement[];
  private readonly actionButtons: HTMLButtonElement[];

  private toastTimer = 0;
  private lastRulesCount = -1;
  private lastPassId = '';
  private lastReportSig = '';
  private activeShiftCode = 'B9-2222';
  private copyResetTimer: number | null = null;
  private streamHud = false;
  private veilBusy = false;
  private mixerOpen = false;
  private hoverTipVisible = false;
  private lastHoverHtml = '';
  private lastHoverLeft = '';
  private lastHoverTop = '';
  private cachedHoverTipW = 220;
  private cachedHoverTipH = 28;

  // Cached per-frame HUD DOM state to avoid 60 Hz style/text/class churn
  private lastTitleHidden: boolean | null = null;
  private lastHudHidden: boolean | null = null;
  private lastReportVisible: boolean | null = null;
  private lastModeBadgeHidden: boolean | null = null;
  private lastBatText = '';
  private lastBatWidth = '';
  private lastBatBg = '';
  private lastHeatWidth = '';
  private lastHeatBg = '';
  private lastBoltWidth = '';
  private lastBoltBg = '';
  private lastLockColor = '';
  private lastBlackout: boolean | null = null;
  private lastBreakerWidth = '';
  private lastShowChecks: boolean | null = null;
  private lastCheckMask = -1;
  private lastTutHidden: boolean | null = null;
  private lastDockPulseKey = '';
  private lastDangerMask = -1;
  private lastSubVisible: boolean | null = null;
  private lastStation: CameraStation | null = null;
  private lastActionMask = -1;
  private lastPassModalHidden: boolean | null = null;
  private lastClipModalHidden: boolean | null = null;
  private lastHelpModalHidden: boolean | null = null;

  constructor(cb: HudCallbacks) {
    this.cb = cb;
    if (TOUCH_INPUT) {
      document.documentElement.classList.add('touch');
      stripKeyHintsIn(document.body);
    }
    this.dockButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#hud-dock .dock-btn'));
    this.stationButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-station]'));
    this.actionButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-action]'));

    const readSeed = () => this.seedInput.value.trim() || undefined;
    this.playBtn.addEventListener('click', () =>
      cb.onStart({ endless: false, guidedTutorial: true, nightmare: false, seedCode: readSeed() }),
    );
    this.playDirectBtn.addEventListener('click', () =>
      cb.onStart({ endless: false, guidedTutorial: false, nightmare: false, seedCode: readSeed() }),
    );
    this.nightmareBtn.addEventListener('click', () =>
      cb.onStart({ endless: false, guidedTutorial: false, nightmare: true, seedCode: readSeed() }),
    );
    this.endlessBtn.addEventListener('click', () =>
      cb.onStart({ endless: true, guidedTutorial: false, nightmare: false, seedCode: readSeed() }),
    );
    mustEl('retry-btn').addEventListener('click', () =>
      cb.onStart({ endless: false, guidedTutorial: false, nightmare: false, seedCode: this.activeShiftCode }),
    );
    mustEl('report-nightmare-btn').addEventListener('click', () =>
      cb.onStart({ endless: false, guidedTutorial: false, nightmare: true, seedCode: this.activeShiftCode }),
    );
    mustEl('report-endless-btn').addEventListener('click', () =>
      cb.onStart({ endless: true, guidedTutorial: false, nightmare: false, seedCode: this.activeShiftCode }),
    );
    mustEl('tut-skip-btn').addEventListener('click', () => cb.onSkipTutorial());
    openLinkThroughArcade(mustEl<HTMLAnchorElement>('maker'));

    // Stream HUD toggle persisted cleanly in localStorage
    try {
      this.streamHud = localStorage.getItem(STREAM_HUD_STORAGE_KEY) === '1';
    } catch {
      this.streamHud = false;
    }
    this.applyStreamHudClass();
    this.streamHudBtn.addEventListener('click', () => {
      this.toggleStreamHud();
    });

    this.helpBtn.addEventListener('click', () => {
      this.closeAudioMixer();
      cb.onToggleHelp();
    });
    mustEl('help-close').addEventListener('click', () => cb.onToggleHelp());

    // Stream Audio Mixer Popover
    const initVols = cb.onGetAudioVolumes();
    const bindSlider = (
      input: HTMLInputElement,
      valEl: HTMLElement,
      bus: AudioBusName,
      initial: number,
    ) => {
      const pct = Math.round(initial * 100);
      input.value = String(pct);
      input.style.setProperty('--fill', `${pct}%`);
      valEl.textContent = `${pct}%`;
      input.addEventListener('input', () => {
        const nextPct = Number.parseInt(input.value, 10);
        valEl.textContent = `${nextPct}%`;
        input.style.setProperty('--fill', `${nextPct}%`);
        cb.onSetAudioVolume(bus, nextPct / 100);
      });
    };
    bindSlider(this.volVoiceInput, this.volVoiceVal, 'voice', initVols.voice);
    bindSlider(this.volSfxInput, this.volSfxVal, 'sfx', initVols.sfx);
    bindSlider(this.volAmbInput, this.volAmbVal, 'ambience', initVols.ambience);

    this.mixerBtn.addEventListener('click', () => {
      this.mixerOpen = !this.mixerOpen;
      this.mixerPopover.classList.toggle('hidden', !this.mixerOpen);
    });
    mustEl('mixer-close').addEventListener('click', () => this.closeAudioMixer());

    const setCopyFeedback = (label: string) => {
      this.copySeedBtn.textContent = label;
      if (this.copyResetTimer !== null) {
        window.clearTimeout(this.copyResetTimer);
      }
      this.copyResetTimer = window.setTimeout(() => {
        this.copySeedBtn.textContent = 'COPY';
        this.copyResetTimer = null;
      }, 1500);
    };

    this.copySeedBtn.addEventListener('click', () => {
      const code = this.activeShiftCode;
      if (!navigator.clipboard?.writeText) {
        setCopyFeedback('FAILED');
        return;
      }
      navigator.clipboard
        .writeText(code)
        .then(() => setCopyFeedback('COPIED'))
        .catch(() => setCopyFeedback('FAILED'));
    });

    this.syncMuteLabel();
    mustEl('btn-mute').addEventListener('click', () => this.toggleMute());

    mustEl('pass-close').addEventListener('click', () => cb.onAction('pass'));
    mustEl('clip-close').addEventListener('click', () => cb.onAction('clipboard'));

    this.stationButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        cb.onStation(btn.dataset.station as CameraStation);
      });
    });

    this.actionButtons.forEach((btn) => {
      const action = btn.dataset.action as InteractAction;
      if (action === 'breaker') {
        btn.addEventListener('pointerdown', () => cb.onBreakerHold(true));
        btn.addEventListener('pointerup', () => cb.onBreakerHold(false));
        btn.addEventListener('pointerleave', () => cb.onBreakerHold(false));
        btn.addEventListener('pointercancel', () => cb.onBreakerHold(false));
        btn.addEventListener('lostpointercapture', () => cb.onBreakerHold(false));
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
      } else {
        btn.addEventListener('click', () => {
          cb.onAction(action);
        });
      }
    });
  }

  setLoadProgress(pct: number, text: string): void {
    this.loadBar.classList.remove('settling');
    this.loadBar.style.transform = `scaleX(${pct / 100})`;
    this.loadSub.textContent = text;
  }

  /** Lets the bar drift towards full while the page is too busy to report, once this has been drawn. */
  settleLoad(text: string): Promise<void> {
    this.loadBar.classList.add('settling');
    this.loadBar.style.transform = 'scaleX(0.97)';
    this.loadSub.textContent = text;
    return new Promise((resolve) => {
      window.setTimeout(resolve, 60);
    });
  }

  markReady(): void {
    this.playBtn.disabled = false;
    this.playDirectBtn.disabled = false;
    this.endlessBtn.disabled = false;
    this.nightmareBtn.disabled = false;
    this.loadingEl.classList.add('hidden');
    this.titleEl.classList.remove('hidden');
    this.titleEl.inert = false;
    this.lastTitleHidden = false;
  }

  /** Fades to black, runs `swap` while nothing is visible, then fades back in. */
  fadeThroughBlack(swap: () => void): void {
    if (this.veilBusy) return;
    this.veilBusy = true;
    this.veilEl.classList.add('visible');
    window.setTimeout(() => {
      swap();
      this.veilBusy = false;
      this.veilEl.classList.remove('visible');
    }, VEIL_MS);
  }

  toggleMute(): void {
    this.cb.onSetMuted(!this.cb.onGetMuted());
    this.syncMuteLabel();
  }

  private syncMuteLabel(): void {
    this.muteLabel.text(this.cb.onGetMuted() ? 'AUDIO OFF' : 'AUDIO ON');
  }

  showToast(text: string, isAlert = false): void {
    this.toast.set(`${isAlert}:${text}`, () => {
      this.toastEl.textContent = uiText(text);
      this.toastEl.classList.toggle('alert', isAlert);
    });
    this.toastEl.classList.add('visible');
    this.toastTimer = 4.2;
  }

  clearToast(): void {
    this.toastTimer = 0;
    this.toastEl.classList.remove('visible');
  }

  setHoverTip(visible: boolean, label: string, hotkey: string, x: number, y: number): void {
    if (!visible || TOUCH_INPUT) {
      if (this.hoverTipVisible) {
        this.hoverTipVisible = false;
        this.hoverTip.classList.remove('visible');
      }
      return;
    }
    const html = `<b>[${hotkey}]</b> ${label}`;
    if (html !== this.lastHoverHtml) {
      this.lastHoverHtml = html;
      this.hoverTip.innerHTML = html;
      this.cachedHoverTipW = this.hoverTip.offsetWidth || 220;
      this.cachedHoverTipH = this.hoverTip.offsetHeight || 28;
    }
    const clampedX = Math.max(12, Math.min(x, window.innerWidth - this.cachedHoverTipW - 26));
    const clampedY = Math.max(36, Math.min(y, window.innerHeight - this.cachedHoverTipH - 54));
    const left = `${clampedX}px`;
    const top = `${clampedY}px`;
    if (left !== this.lastHoverLeft) {
      this.lastHoverLeft = left;
      this.hoverTip.style.left = left;
    }
    if (top !== this.lastHoverTop) {
      this.lastHoverTop = top;
      this.hoverTip.style.top = top;
    }
    if (!this.hoverTipVisible) {
      this.hoverTipVisible = true;
      this.hoverTip.classList.add('visible');
    }
  }

  private applyStreamHudClass(): void {
    this.hudEl.classList.toggle('stream-hud', this.streamHud);
    this.streamHudLabel.text(this.streamHud ? 'HUD MIN' : 'HUD FULL');
  }

  toggleStreamHud(force?: boolean): boolean {
    this.streamHud = force !== undefined ? force : !this.streamHud;
    this.applyStreamHudClass();
    try {
      localStorage.setItem(STREAM_HUD_STORAGE_KEY, this.streamHud ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
    return this.streamHud;
  }

  closeAudioMixer(): void {
    if (!this.mixerOpen) return;
    this.mixerOpen = false;
    this.mixerPopover.classList.add('hidden');
  }

  setHudVisibleForCover(visible: boolean): void {
    this.hudEl.style.display = visible ? '' : 'none';
    this.titleEl.style.display = visible ? '' : 'none';
    this.reportEl.style.display = visible ? '' : 'none';
    this.passModal.style.display = visible ? '' : 'none';
    this.clipModal.style.display = visible ? '' : 'none';
    this.helpModal.style.display = visible ? '' : 'none';
    if (!visible) this.closeAudioMixer();
  }

  sync(sim: ShiftSim, dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.remove('visible');
      }
    }

    const playing = sim.mode === 'playing';
    const titleHidden = sim.mode !== 'title';
    if (titleHidden !== this.lastTitleHidden) {
      this.lastTitleHidden = titleHidden;
      this.titleEl.classList.toggle('hidden', titleHidden);
      this.titleEl.inert = titleHidden;
    }
    const hudHidden = !playing;
    if (hudHidden !== this.lastHudHidden) {
      this.lastHudHidden = hudHidden;
      this.hudEl.classList.toggle('hidden', hudHidden);
    }

    const showReport = sim.mode === 'gameover' || sim.mode === 'victory';
    if (showReport) {
      if (this.lastReportVisible !== true) {
        this.lastReportVisible = true;
        this.reportEl.classList.remove('hidden');
      }
      this.closeAudioMixer();
      const reportSig = `${sim.mode}:${sim.shiftCode}:${sim.decisionLog.length}:${sim.stats.breachesSurvived}:${sim.deathCause}`;
      if (reportSig !== this.lastReportSig) {
        this.lastReportSig = reportSig;
        const win = sim.mode === 'victory';
        const grade = computeShiftGrade(sim.stats, win);
        this.activeShiftCode = sim.shiftCode;
        this.reportSeedCode.textContent = sim.shiftCode;
        this.reportGradeBadge.textContent = grade.letter;
        this.reportGradeBadge.className = `grade-badge grade-${grade.letter.toLowerCase()}`;
        this.reportStamp.className = `report-stamp ${win ? 'clear' : 'fatal'}`;
        this.reportStamp.textContent = win
          ? `${sim.nightmare ? 'NIGHTMARE ' : ''}05:00 AM - SHIFT RELIEF COMPLETE`
          : `${sim.nightmare ? 'NIGHTMARE ' : ''}INCIDENT REPORT #09 - FATAL BREACH`;
        this.reportTitle.textContent = win ? 'YOU SURVIVED BOOTH 9' : sim.deathCause || 'BOOTH BREACHED';
        this.reportDetail.textContent = win
          ? `GRADE ${grade.letter} - ${grade.label}. Morning coastal patrol relieved Booth 9 at 05:00 AM. Correct approvals: ${sim.stats.correctApprovals}, anomalies caught: ${sim.stats.correctDenials}, citations: ${sim.stats.civiliansDenied}.`
          : uiText(sim.deathDetail);
        this.stProc.textContent = String(sim.stats.vehiclesProcessed);
        this.stDen.textContent = String(sim.stats.correctDenials);
        this.stBr.textContent = String(sim.stats.breachesSurvived);
        const hasLog = sim.decisionLog.length > 0;
        this.reportAutopsyWrap.classList.toggle('hidden', !hasLog);
        if (hasLog) {
          this.reportAutopsy.innerHTML = sim.decisionLog.map(renderAutopsyRowHtml).join('');
        }
      }
    } else {
      if (this.lastReportVisible !== false) {
        this.lastReportVisible = false;
        this.reportEl.classList.add('hidden');
      }
      this.lastReportSig = '';
    }

    if (!playing) {
      if (this.lastPassModalHidden !== true) {
        this.lastPassModalHidden = true;
        this.passModal.classList.add('hidden');
      }
      if (this.lastClipModalHidden !== true) {
        this.lastClipModalHidden = true;
        this.clipModal.classList.add('hidden');
      }
      if (this.lastHelpModalHidden !== true) {
        this.lastHelpModalHidden = true;
        this.helpModal.classList.add('hidden');
      }
      if (this.lastTutHidden !== true) {
        this.lastTutHidden = true;
        this.tutCard.classList.add('hidden');
        this.hudEl.classList.remove('has-tut');
      }
      if (this.lastShowChecks !== false) {
        this.lastShowChecks = false;
        this.checkStrip.classList.remove('visible');
      }
      this.closeAudioMixer();
      return;
    }

    // Status meters
    this.clock.text(sim.getClockDisplay());
    const modeBadgeHidden = !sim.nightmare;
    if (modeBadgeHidden !== this.lastModeBadgeHidden) {
      this.lastModeBadgeHidden = modeBadgeHidden;
      this.modeBadge.classList.toggle('hidden', modeBadgeHidden);
    }
    const curNum = Math.max(0, sim.encounterIndex + 1);
    const total = sim.getDeckLength();
    const inLane = sim.carPhase === 'approaching' || sim.carPhase === 'stopped';
    this.veh.text(
      sim.endless
        ? `VEH #${Math.max(1, sim.stats.vehiclesProcessed + (inLane ? 1 : 0))}`
        : `VEH ${Math.min(total, curNum)}/${total}`,
    );
    const bat = Math.round(sim.backupBattery);
    const batPct = `${bat}%`;
    if (batPct !== this.lastBatText) {
      this.lastBatText = batPct;
      this.txtBat.textContent = batPct;
    }
    if (batPct !== this.lastBatWidth) {
      this.lastBatWidth = batPct;
      this.barBat.style.width = batPct;
    }
    const batBg = bat < 25 ? '#ff382e' : bat < 55 ? '#f5a642' : '#58f29e';
    if (batBg !== this.lastBatBg) {
      this.lastBatBg = batBg;
      this.barBat.style.background = batBg;
    }

    const heatPct = Math.round(sim.floodHeat * 100);
    const heatWidth = `${heatPct}%`;
    if (heatWidth !== this.lastHeatWidth) {
      this.lastHeatWidth = heatWidth;
      this.barHeat.style.width = heatWidth;
    }
    const heatBg = sim.floodOverheated ? '#ff382e' : heatPct > 65 ? '#f5a642' : '#58f29e';
    if (heatBg !== this.lastHeatBg) {
      this.lastHeatBg = heatBg;
      this.barHeat.style.background = heatBg;
    }

    const boltHeatPct = Math.round(sim.deadboltHeat * 100);
    const boltWidth = `${boltHeatPct}%`;
    if (boltWidth !== this.lastBoltWidth) {
      this.lastBoltWidth = boltWidth;
      this.barBolt.style.width = boltWidth;
    }
    const boltBg = sim.deadboltOverheated
      ? '#ff382e'
      : boltHeatPct > 65
        ? '#f5a642'
        : sim.rearDeadboltLocked
          ? '#58f29e'
          : 'rgba(214, 224, 220, 0.35)';
    if (boltBg !== this.lastBoltBg) {
      this.lastBoltBg = boltBg;
      this.barBolt.style.background = boltBg;
    }

    let lockText = 'OFF';
    let lockColor = '#ff9a94';
    if (sim.breakerTripped || sim.deadboltOverheated) {
      lockText = sim.breakerTripped ? 'NO POWER' : 'TOO HOT';
      lockColor = '#ff382e';
    } else if (sim.rearDeadboltLocked) {
      lockText = boltHeatPct > 65 ? 'HOT' : 'ON';
      lockColor = boltHeatPct > 65 ? '#f5a642' : '#58f29e';
    }
    this.lockState.text(lockText);
    if (lockColor !== this.lastLockColor) {
      this.lastLockColor = lockColor;
      this.pillLock.style.color = lockColor;
    }

    // Physical Hold-to-Reset Fuse Breaker progress overlay during blackouts
    if (sim.breakerTripped !== this.lastBlackout) {
      this.lastBlackout = sim.breakerTripped;
      this.hudEl.classList.toggle('blackout', sim.breakerTripped);
    }
    if (sim.breakerTripped) {
      const breakerWidth = `${Math.round(sim.breakerResetProgress * 100)}%`;
      if (breakerWidth !== this.lastBreakerWidth) {
        this.lastBreakerWidth = breakerWidth;
        this.barBreakerReset.style.width = breakerWidth;
      }
      this.breakerHoldLabel.text(
        sim.station !== 'rear'
          ? uiText('POWER TRIPPED - TURN REAR [TAB] & HOLD [B]')
          : sim.breakerResetHolding
            ? 'CRANKING BREAKER...'
            : uiText('HOLD [B] OR HOLD FUSE LEVER (1.6s) TO RESTORE POWER', 'HOLD THE BREAKER TO RESTORE POWER'),
      );
    }

    this.camLabel.text(
      sim.breakerTripped
        ? 'NO SIGNAL'
        : sim.crtChannel === 'thermal'
          ? 'CAM-01 · HEAT'
          : sim.crtChannel === 'rear'
            ? 'CAM-02 · REAR ALLEY'
            : 'CAM-03 · PLATE',
    );

    // Live Per-Car Inspection Checklist Strip (shows while vehicle is stopped at window!)
    const showChecks = sim.carPhase === 'stopped' && sim.decisionMade === 'none';
    if (showChecks !== this.lastShowChecks) {
      this.lastShowChecks = showChecks;
      this.checkStrip.classList.toggle('visible', showChecks);
    }
    if (showChecks) {
      const checkMask =
        (sim.checks.pass ? 1 : 0) |
        (sim.checks.plate ? 2 : 0) |
        (sim.checks.thermal ? 4 : 0) |
        (sim.checks.flood ? 8 : 0) |
        (sim.checks.intercom ? 16 : 0);
      if (checkMask !== this.lastCheckMask) {
        this.lastCheckMask = checkMask;
        this.chkPass.classList.toggle('done', sim.checks.pass);
        this.chkPlate.classList.toggle('done', sim.checks.plate);
        this.chkFlir.classList.toggle('done', sim.checks.thermal);
        this.chkFlood.classList.toggle('done', sim.checks.flood);
        this.chkTalk.classList.toggle('done', sim.checks.intercom);
      }
    }

    // Guided first car: one card at a time, hidden while the guide sheet is open
    const card = sim.helpOpen ? null : getTutorialCard(sim);
    const tutHidden = !card;
    if (tutHidden !== this.lastTutHidden) {
      this.lastTutHidden = tutHidden;
      this.tutCard.classList.toggle('hidden', tutHidden);
      this.hudEl.classList.toggle('has-tut', !tutHidden);
    }
    if (card) {
      this.tutStep.text(card.step);
      this.tutContent.set(card.title + card.action, () => {
        this.tutTitle.textContent = card.title;
        this.tutBody.textContent = card.body;
        this.tutAction.textContent = card.action;
      });
    }

    const pulsePass = !card && sim.passInTray && !sim.passInspected;
    const pulseRules = !card && sim.unreadBoloCount > 0 && !sim.clipboardOpen;
    const dockPulseKey = card ? `c:${card.dockId}` : `p:${pulsePass ? 1 : 0}:${pulseRules ? 1 : 0}`;
    if (dockPulseKey !== this.lastDockPulseKey) {
      this.lastDockPulseKey = dockPulseKey;
      for (const b of this.dockButtons) {
        const lit = card
          ? b.id === card.dockId
          : (b.id === 'dock-pass' && pulsePass) || (b.id === 'dock-rules' && pulseRules);
        b.classList.toggle('pulse-amber', lit);
      }
    }

    const frontDanger =
      sim.breachPhase === 'scratching_front' ||
      sim.breachPhase === 'front_lunge' ||
      sim.breachPhase === 'side_knocking';
    const rearDanger =
      sim.breachPhase === 'exiting_car' ||
      sim.breachPhase === 'stalking_rear' ||
      sim.breachPhase === 'pounding_rear';
    const shutterDanger = frontDanger && !sim.shutterClosed;
    const rearBtnDanger = (rearDanger && !sim.rearDeadboltLocked) || sim.breakerTripped;
    const boltDanger = rearDanger && !sim.rearDeadboltLocked && !sim.breakerTripped;
    const breakerDanger = sim.breakerTripped && sim.station === 'rear';
    const dangerMask =
      (shutterDanger ? 1 : 0) |
      (rearBtnDanger ? 2 : 0) |
      (boltDanger ? 4 : 0) |
      (breakerDanger ? 8 : 0);
    if (dangerMask !== this.lastDangerMask) {
      this.lastDangerMask = dangerMask;
      this.dockShutter.classList.toggle('danger-pulse', shutterDanger);
      this.dockRear.classList.toggle('danger-pulse', rearBtnDanger);
      this.dockBolt.classList.toggle('danger-pulse', boltDanger);
      this.dockBreaker.classList.toggle('danger-pulse', breakerDanger);
    }

    // Subtitle display
    const subVisible = Boolean(sim.subtitleText);
    if (subVisible) {
      this.subtitle.text(sim.subtitleText);
    }
    if (subVisible !== this.lastSubVisible) {
      this.lastSubVisible = subVisible;
      this.subEl.classList.toggle('visible', subVisible);
    }

    // Active dock states (zero per-frame querySelectorAll or unchanged class toggles!)
    if (sim.station !== this.lastStation) {
      this.lastStation = sim.station;
      for (const b of this.stationButtons) {
        b.classList.toggle('active', b.dataset.station === sim.station);
      }
    }
    const actionMask =
      (sim.crtChannel === 'thermal' ? 1 : 0) |
      (sim.crtChannel === 'rear' ? 2 : 0) |
      (sim.crtChannel === 'approach' ? 4 : 0) |
      (sim.floodlightOn ? 8 : 0) |
      (sim.shutterClosed ? 16 : 0) |
      (sim.rearDeadboltLocked ? 32 : 0) |
      (sim.passInspected ? 64 : 0) |
      (sim.clipboardOpen ? 128 : 0);
    if (actionMask !== this.lastActionMask) {
      this.lastActionMask = actionMask;
      for (const b of this.actionButtons) {
        const a = b.dataset.action as InteractAction;
        const on =
          (a === 'cam_thermal' && sim.crtChannel === 'thermal') ||
          (a === 'cam_rear' && sim.crtChannel === 'rear') ||
          (a === 'cam_approach' && sim.crtChannel === 'approach') ||
          (a === 'floodlight' && sim.floodlightOn) ||
          (a === 'shutter' && sim.shutterClosed) ||
          (a === 'deadbolt' && sim.rearDeadboltLocked) ||
          (a === 'pass' && sim.passInspected) ||
          (a === 'clipboard' && sim.clipboardOpen);
        b.classList.toggle('active', on);
      }
    }

    // Transit Pass Modal sync
    const enc = sim.currentEncounter;
    const showPass = Boolean(sim.passInspected && enc);
    if (showPass && enc && this.lastPassId !== enc.id) {
      this.lastPassId = enc.id;
      const p = enc.pass;
      this.passStamp.textContent = p.passType;
      this.passStamp.classList.toggle('void', p.passType === 'EXPIRED / VOID' || p.passType === 'ILLEGIBLE');
      this.passPhoto.style.background = `linear-gradient(180deg, ${p.photoTint} 0%, #1c2226 100%)`;
      this.passName.textContent = p.holderName;
      this.passPlate.textContent = p.plateOnPass;
      this.passVeh.textContent = p.vehicleDesc;
      this.passDest.textContent = p.destination;
      this.passExp.textContent = `${p.passId} · ${p.expiry}`;
    }
    const passModalHidden = !showPass;
    if (passModalHidden !== this.lastPassModalHidden) {
      this.lastPassModalHidden = passModalHidden;
      this.passModal.classList.toggle('hidden', passModalHidden);
    }

    // Structured Rules & Live BOLO Clipboard Modal sync (pin active BOLOs right at the top!)
    if (sim.clipboardOpen && this.lastRulesCount !== sim.structuredRules.length) {
      this.lastRulesCount = sim.structuredRules.length;
      const bolos = sim.structuredRules.filter((r) => r.isBolo);
      const core = sim.structuredRules.filter((r) => !r.isBolo);
      this.clipList.innerHTML = [...bolos, ...core].map(renderRuleCardHtml).join('');
    }
    const clipModalHidden = !sim.clipboardOpen;
    if (clipModalHidden !== this.lastClipModalHidden) {
      this.lastClipModalHidden = clipModalHidden;
      this.clipModal.classList.toggle('hidden', clipModalHidden);
    }

    // Quick Help Modal sync
    const helpModalHidden = !sim.helpOpen;
    if (helpModalHidden !== this.lastHelpModalHidden) {
      this.lastHelpModalHidden = helpModalHidden;
      this.helpModal.classList.toggle('hidden', helpModalHidden);
    }
  }
}
