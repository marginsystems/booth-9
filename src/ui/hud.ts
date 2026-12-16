import type { ShiftSim } from '../sim/shift-sim.ts';
import type { CameraStation, ShiftRuleEntry, TutorialStepId } from '../sim/types.ts';
import type { InteractAction } from '../render/booth-hardware.ts';

export interface HudCallbacks {
  onStart: (endless: boolean, guidedTutorial: boolean) => void;
  onStation: (station: CameraStation) => void;
  onAction: (action: InteractAction) => void;
  onBreakerHold: (holding: boolean) => void;
  onToggleMute: () => boolean;
  onSkipTutorial: () => void;
  onToggleHelp: () => void;
}

interface TutorialCopy {
  stepNum: number;
  title: string;
  body: string;
  action: string;
  dockId: string;
}

const TUTORIAL_COPY: Record<Exclude<TutorialStepId, 'complete'>, TutorialCopy> = {
  open_rules: {
    stepNum: 1,
    title: 'OPEN THE 5 SHIFT RULES',
    body: 'Route 1 North is CLOSED past Mile 52. Before clearing Vehicle #1, open your Shift Manual to read the 5 Rules separating safe Harbor Cove commuters from anomalies.',
    action: 'PRESS [C] OR CLICK RULES (THEN CLOSE TO CONTINUE)',
    dockId: 'dock-rules',
  },
  check_pass: {
    stepNum: 2,
    title: 'INSPECT THE TRANSIT PASS',
    body: 'Clara Reyes pulled up to your left window and slid her laminated pass into the silver tray. Open it to verify her Name, Plate (7TR-418), Harbor Cove destination, and Expiry.',
    action: 'PRESS [Q] OR CLICK PASS IN TRAY (THEN CLOSE)',
    dockId: 'dock-pass',
  },
  check_plate: {
    stepNum: 3,
    title: 'VERIFY REAL PLATE ON CAM-03',
    body: 'Rule 2: Never trust paperwork alone. Switch the CRT monitor to CAM-03 PLATE using [3] and confirm her physical front bumper plate reads 7TR-418.',
    action: 'PRESS [3] OR CLICK PLATE CAM',
    dockId: 'dock-plate',
  },
  check_thermal: {
    stepNum: 4,
    title: 'SCAN BODY HEAT ON CAM-01 FLIR',
    body: 'Rule 3: Switch to overhead Thermal FLIR. Living humans glow warm ORANGE/YELLOW. Clara shows 1 normal warm driver. Later tonight, watch for FREEZING BLUE drivers or EXTRA HIDDEN figures!',
    action: 'PRESS [1] OR CLICK FLIR CAM',
    dockId: 'dock-flir',
  },
  check_flood_mirror: {
    stepNum: 5,
    title: 'FLASH FLOODLIGHT & CHECK SIDE MIRROR',
    body: 'Rule 4: Flash the Overhead Floodlight [F] to inspect the cabin and backseat (turn it off before heat fills), AND look right [D] to check the round Exterior Convex Mirror for reflection anomalies.',
    action: 'PRESS [F] FLOODLIGHT AND [D] CRT/MIRROR',
    dockId: 'dock-flood',
  },
  ask_intercom: {
    stepNum: 6,
    title: 'QUESTION DRIVER ON INTERCOM',
    body: 'Rule 5: Press the red Intercom handset to ask Clara her story. Listen carefully for lies or contradictions with Dispatch radio bulletins.',
    action: 'PRESS [E] OR CLICK TALK',
    dockId: 'dock-talk',
  },
  make_decision: {
    stepNum: 7,
    title: 'MAKE YOUR CALL (AND BREACH DEFENSE)',
    body: 'Clara passes ALL 5 RULES: valid pass, matching plate 7TR-418, 1 warm signature, clean mirror, honest story. Press [G] OPEN GATE! Later, press [X] DENY on anomalies, then slam [SPACE] SHUTTER (front) or [TAB -> L] BOLT (rear) if they attack.',
    action: 'PRESS [G] OR CLICK GATE TO CLEAR CLARA',
    dockId: 'dock-gate',
  },
};

function renderRuleCardHtml(r: ShiftRuleEntry): string {
  const boloCls = r.isBolo ? ' bolo' : '';
  return `<div class="rule-card${boloCls}">
    <div class="rule-card-head">
      <span class="rule-code">${r.code} &middot; ${r.title}</span>
      <span class="rule-tool">${r.toolHint}</span>
    </div>
    <div class="rule-line"><span class="rule-tag-pass">${r.isBolo ? 'ALERT:' : 'PASS:'}</span> ${r.passRule}</div>
    <div class="rule-line"><span class="rule-tag-deny">${r.isBolo ? 'ACTION:' : 'DENY:'}</span> ${r.denyRule}</div>
  </div>`;
}

export class BoothHud {
  private readonly loadingEl = document.getElementById('loading-screen')!;
  private readonly loadBar = document.getElementById('load-bar')!;
  private readonly loadSub = document.getElementById('load-sub')!;
  private readonly titleEl = document.getElementById('title-overlay')!;
  private readonly playBtn = document.getElementById('play-btn') as HTMLButtonElement;
  private readonly playDirectBtn = document.getElementById('play-direct-btn') as HTMLButtonElement;
  private readonly endlessBtn = document.getElementById('endless-btn') as HTMLButtonElement;

  private readonly hudEl = document.getElementById('hud')!;
  private readonly clockEl = document.getElementById('hud-clock')!;
  private readonly vehEl = document.getElementById('hud-veh')!;
  private readonly barBat = document.getElementById('bar-bat')!;
  private readonly txtBat = document.getElementById('txt-bat')!;
  private readonly barHeat = document.getElementById('bar-heat')!;
  private readonly barBolt = document.getElementById('bar-bolt')!;
  private readonly pillRear = document.getElementById('pill-rear')!;
  private readonly breakerHoldBox = document.getElementById('breaker-hold-box')!;
  private readonly breakerHoldLabel = document.getElementById('breaker-hold-label')!;
  private readonly barBreakerReset = document.getElementById('bar-breaker-reset')!;
  private readonly camLabel = document.getElementById('hud-cam-label')!;
  private readonly helpBtn = document.getElementById('btn-help') as HTMLButtonElement;
  private readonly muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
  private readonly toastEl = document.getElementById('toast-bar')!;
  private readonly subEl = document.getElementById('subtitle-box')!;
  private readonly hoverTip = document.getElementById('hover-tip')!;

  private readonly checkStrip = document.getElementById('check-strip')!;
  private readonly chkPass = document.getElementById('chk-pass')!;
  private readonly chkPlate = document.getElementById('chk-plate')!;
  private readonly chkFlir = document.getElementById('chk-flir')!;
  private readonly chkFlood = document.getElementById('chk-flood')!;
  private readonly chkTalk = document.getElementById('chk-talk')!;

  private readonly tutCard = document.getElementById('tutorial-card')!;
  private readonly tutStepLabel = document.getElementById('tut-step-label')!;
  private readonly tutTitle = document.getElementById('tut-title')!;
  private readonly tutBody = document.getElementById('tut-body')!;
  private readonly tutAction = document.getElementById('tut-action')!;

  private readonly dockPass = document.getElementById('dock-pass')!;
  private readonly dockRules = document.getElementById('dock-rules')!;
  private readonly dockBreaker = document.getElementById('dock-breaker')!;
  private readonly dockShutter = document.getElementById('dock-shutter')!;
  private readonly dockBolt = document.getElementById('dock-bolt')!;
  private readonly dockRear = document.getElementById('dock-rear')!;

  private readonly passModal = document.getElementById('pass-modal')!;
  private readonly passStamp = document.getElementById('pass-stamp')!;
  private readonly passPhoto = document.getElementById('pass-photo')!;
  private readonly passName = document.getElementById('pass-name')!;
  private readonly passPlate = document.getElementById('pass-plate')!;
  private readonly passVeh = document.getElementById('pass-veh')!;
  private readonly passDest = document.getElementById('pass-dest')!;
  private readonly passExp = document.getElementById('pass-exp')!;

  private readonly clipModal = document.getElementById('clipboard-modal')!;
  private readonly clipList = document.getElementById('clip-list')!;
  private readonly helpModal = document.getElementById('help-modal')!;

  private readonly reportEl = document.getElementById('report-overlay')!;
  private readonly reportStamp = document.getElementById('report-stamp')!;
  private readonly reportTitle = document.getElementById('report-title')!;
  private readonly reportDetail = document.getElementById('report-detail')!;
  private readonly stProc = document.getElementById('st-proc')!;
  private readonly stDen = document.getElementById('st-den')!;
  private readonly stBr = document.getElementById('st-br')!;

  private readonly dockButtons: HTMLButtonElement[];
  private readonly stationButtons: HTMLButtonElement[];
  private readonly actionButtons: HTMLButtonElement[];

  private toastTimer = 0;
  private lastRulesCount = -1;
  private lastPassId = '';

  constructor(cb: HudCallbacks) {
    this.dockButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#hud-dock .dock-btn'));
    this.stationButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-station]'));
    this.actionButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-action]'));
    this.playBtn.addEventListener('click', () => cb.onStart(false, true));
    this.playDirectBtn.addEventListener('click', () => cb.onStart(false, false));
    this.endlessBtn.addEventListener('click', () => cb.onStart(true, false));
    document.getElementById('retry-btn')!.addEventListener('click', () => cb.onStart(false, false));
    document.getElementById('report-endless-btn')!.addEventListener('click', () => cb.onStart(true, false));
    document.getElementById('tut-skip-btn')!.addEventListener('click', () => cb.onSkipTutorial());

    this.helpBtn.addEventListener('click', () => cb.onToggleHelp());
    document.getElementById('help-close')!.addEventListener('click', () => cb.onToggleHelp());

    this.muteBtn.addEventListener('click', () => {
      const muted = cb.onToggleMute();
      this.muteBtn.textContent = muted ? 'AUDIO: MUTED' : 'AUDIO: ON';
    });

    document.getElementById('pass-close')!.addEventListener('click', () => cb.onAction('pass'));
    document.getElementById('clip-close')!.addEventListener('click', () => cb.onAction('clipboard'));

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
      } else {
        btn.addEventListener('click', () => {
          cb.onAction(action);
        });
      }
    });
  }

  setLoadProgress(pct: number, text: string): void {
    this.loadBar.style.width = `${Math.round(pct)}%`;
    this.loadSub.textContent = text;
  }

  markReady(): void {
    this.playBtn.disabled = false;
    this.loadingEl.classList.add('hidden');
    this.titleEl.classList.remove('hidden');
  }

  showToast(text: string, isAlert = false): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.toggle('alert', isAlert);
    this.toastEl.classList.add('visible');
    this.toastTimer = 4.2;
  }

  clearToast(): void {
    this.toastTimer = 0;
    this.toastEl.classList.remove('visible');
  }

  setHoverTip(visible: boolean, label: string, hotkey: string, x: number, y: number): void {
    if (!visible) {
      this.hoverTip.classList.remove('visible');
      return;
    }
    this.hoverTip.innerHTML = `<b>[${hotkey}]</b> ${label}`;
    const tipW = this.hoverTip.offsetWidth || 220;
    const tipH = this.hoverTip.offsetHeight || 28;
    const clampedX = Math.max(12, Math.min(x, window.innerWidth - tipW - 26));
    const clampedY = Math.max(36, Math.min(y, window.innerHeight - tipH - 54));
    this.hoverTip.style.left = `${clampedX}px`;
    this.hoverTip.style.top = `${clampedY}px`;
    this.hoverTip.classList.add('visible');
  }

  setHudVisibleForCover(visible: boolean): void {
    this.hudEl.style.display = visible ? '' : 'none';
    this.titleEl.style.display = visible ? '' : 'none';
    this.reportEl.style.display = visible ? '' : 'none';
    this.passModal.style.display = visible ? '' : 'none';
    this.clipModal.style.display = visible ? '' : 'none';
    this.helpModal.style.display = visible ? '' : 'none';
  }

  sync(sim: ShiftSim, dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.remove('visible');
      }
    }

    const playing = sim.mode === 'playing';
    this.titleEl.classList.toggle('hidden', sim.mode !== 'title');
    this.hudEl.classList.toggle('hidden', !playing);

    if (sim.mode === 'gameover' || sim.mode === 'victory') {
      this.reportEl.classList.remove('hidden');
      const win = sim.mode === 'victory';
      this.reportStamp.className = `report-stamp ${win ? 'clear' : 'fatal'}`;
      this.reportStamp.textContent = win ? '05:00 AM - SHIFT RELIEF COMPLETE' : 'INCIDENT REPORT #09 - FATAL BREACH';
      this.reportTitle.textContent = win ? 'YOU SURVIVED BOOTH 9' : sim.deathCause || 'BOOTH BREACHED';
      const grade =
        sim.stats.anomaliesMissed === 0 && sim.stats.civiliansDenied === 0
          ? 'GRADE S - FLAWLESS NIGHT WATCH'
          : sim.stats.anomaliesMissed === 0
            ? 'GRADE A - ZERO ANOMALIES CLEARED'
            : 'GRADE B - SURVIVED WITH VIOLATIONS';
      this.reportDetail.textContent = win
        ? `${grade}. Morning coastal patrol relieved Booth 9 at 05:00 AM. Correct approvals: ${sim.stats.correctApprovals}, anomalies caught: ${sim.stats.correctDenials}, citations: ${sim.stats.civiliansDenied}.`
        : sim.deathDetail;
      this.stProc.textContent = String(sim.stats.vehiclesProcessed);
      this.stDen.textContent = String(sim.stats.correctDenials);
      this.stBr.textContent = String(sim.stats.breachesSurvived);
    } else {
      this.reportEl.classList.add('hidden');
    }

    if (!playing) {
      this.passModal.classList.add('hidden');
      this.clipModal.classList.add('hidden');
      this.helpModal.classList.add('hidden');
      this.tutCard.classList.add('hidden');
      this.checkStrip.classList.remove('visible');
      return;
    }

    // Status meters
    this.clockEl.textContent = sim.getClockDisplay();
    const curNum = Math.max(0, sim.encounterIndex + 1);
    const total = sim.getDeckLength();
    const inLane = sim.carPhase === 'approaching' || sim.carPhase === 'stopped';
    this.vehEl.textContent = sim.endless
      ? `VEH #${Math.max(1, sim.stats.vehiclesProcessed + (inLane ? 1 : 0))}`
      : `VEH ${Math.min(total, curNum)}/${total}`;
    const bat = Math.round(sim.backupBattery);
    this.txtBat.textContent = `${bat}%`;
    this.barBat.style.width = `${bat}%`;
    this.barBat.style.background = bat < 25 ? '#ff382e' : bat < 55 ? '#f5a642' : '#58f29e';

    const heatPct = Math.round(sim.floodHeat * 100);
    this.barHeat.style.width = `${heatPct}%`;
    this.barHeat.style.background = sim.floodOverheated ? '#ff382e' : heatPct > 65 ? '#f5a642' : '#58f29e';

    const boltHeatPct = Math.round(sim.deadboltHeat * 100);
    this.barBolt.style.width = `${boltHeatPct}%`;
    this.barBolt.style.background = sim.deadboltOverheated
      ? '#ff382e'
      : boltHeatPct > 65
        ? '#f5a642'
        : sim.rearDeadboltLocked
          ? '#58f29e'
          : 'rgba(214, 224, 220, 0.35)';

    if (sim.breakerTripped) {
      this.pillRear.textContent = 'MAG-LOCK: NO PWR';
      this.pillRear.style.color = '#ff382e';
    } else if (sim.deadboltOverheated) {
      this.pillRear.textContent = 'MAG-LOCK: OVERHEAT';
      this.pillRear.style.color = '#ff382e';
    } else if (sim.rearDeadboltLocked) {
      this.pillRear.textContent = boltHeatPct > 65 ? `MAG-LOCK: HOT` : 'MAG-LOCK: ON';
      this.pillRear.style.color = boltHeatPct > 65 ? '#f5a642' : '#58f29e';
    } else {
      this.pillRear.textContent = 'MAG-LOCK: OFF';
      this.pillRear.style.color = '#ff9a94';
    }

    // Physical Hold-to-Reset Fuse Breaker progress overlay during blackouts
    this.breakerHoldBox.classList.toggle('visible', sim.breakerTripped);
    if (sim.breakerTripped) {
      const pct = Math.round(sim.breakerResetProgress * 100);
      this.barBreakerReset.style.width = `${pct}%`;
      if (sim.station !== 'rear') {
        this.breakerHoldLabel.textContent = 'POWER TRIPPED - TURN REAR [TAB] & HOLD [B]';
      } else if (sim.breakerResetHolding) {
        this.breakerHoldLabel.textContent = `CRANKING BREAKER... ${pct}%`;
      } else {
        this.breakerHoldLabel.textContent = 'HOLD [B] OR HOLD FUSE LEVER (1.6s) TO RESTORE POWER';
      }
    }

    this.camLabel.textContent = sim.breakerTripped
      ? 'NO SIGNAL - BREAKER TRIPPED'
      : sim.crtChannel === 'thermal'
        ? 'CAM-01 · FLIR THERMAL'
        : sim.crtChannel === 'rear'
          ? 'CAM-02 · REAR ALLEY IR'
          : 'CAM-03 · PLATE / APPROACH';

    // Live Per-Car Inspection Checklist Strip (shows while vehicle is stopped at window!)
    const showChecks = sim.carPhase === 'stopped' && sim.decisionMade === 'none';
    this.checkStrip.classList.toggle('visible', showChecks);
    if (showChecks) {
      this.chkPass.classList.toggle('done', sim.checks.pass);
      this.chkPlate.classList.toggle('done', sim.checks.plate);
      this.chkFlir.classList.toggle('done', sim.checks.thermal);
      this.chkFlood.classList.toggle('done', sim.checks.flood);
      this.chkTalk.classList.toggle('done', sim.checks.intercom);
    }

    // Guided Interactive Tutorial Card (active on Car #1 if enabled, hidden if modal open or skipped!)
    let tutHighlightId = '';
    const showTut =
      sim.tutorialEnabled &&
      sim.tutorialStep !== 'complete' &&
      !sim.helpOpen;
    this.tutCard.classList.toggle('hidden', !showTut);
    if (showTut && sim.tutorialStep !== 'complete') {
      const step = TUTORIAL_COPY[sim.tutorialStep];
      this.tutStepLabel.textContent = `NIGHT SHIFT TRAINING · STEP ${step.stepNum} / 7`;
      this.tutTitle.textContent = step.title;
      if (sim.tutorialStep === 'check_pass' && !sim.passInTray) {
        this.tutBody.textContent = 'Vehicle #1 (Clara Reyes) is pulling up to Booth 9 right now. Watch her left driver window align beside the glass.';
        this.tutAction.textContent = 'WAITING FOR VEHICLE TO STOP...';
      } else {
        this.tutBody.textContent = step.body;
        if (sim.tutorialStep === 'check_flood_mirror' && sim.checks.flood && !sim.checks.mirror) {
          this.tutAction.textContent = 'NOW PRESS [D] TO CHECK SIDE MIRROR';
          tutHighlightId = 'dock-right';
        } else {
          this.tutAction.textContent = step.action;
          tutHighlightId = step.dockId;
        }
      }
    }

    // Clear all transient tutorial/breach pulses using cached button lists (zero per-frame querySelectorAll!)
    for (const b of this.dockButtons) {
      b.classList.remove('pulse-amber');
    }
    if (tutHighlightId) {
      document.getElementById(tutHighlightId)?.classList.add('pulse-amber');
    } else {
      this.dockPass.classList.toggle('pulse-amber', sim.passInTray && !sim.passInspected);
      this.dockRules.classList.toggle('pulse-amber', sim.unreadBoloCount > 0 && !sim.clipboardOpen);
    }

    const frontDanger =
      sim.breachPhase === 'scratching_front' ||
      sim.breachPhase === 'front_lunge' ||
      sim.breachPhase === 'side_knocking';
    const rearDanger = sim.breachPhase === 'exiting_car' || sim.breachPhase === 'stalking_rear' || sim.breachPhase === 'pounding_rear';
    this.dockShutter.classList.toggle('danger-pulse', frontDanger && !sim.shutterClosed);
    this.dockRear.classList.toggle('danger-pulse', (rearDanger && !sim.rearDeadboltLocked) || sim.breakerTripped);
    this.dockBolt.classList.toggle('danger-pulse', rearDanger && !sim.rearDeadboltLocked && !sim.breakerTripped);

    this.dockBreaker.style.display = sim.breakerTripped ? '' : 'none';
    this.dockBreaker.classList.toggle('danger-pulse', sim.breakerTripped);

    // Subtitle display
    if (sim.subtitleText) {
      this.subEl.textContent = sim.subtitleText;
      this.subEl.classList.add('visible');
    } else {
      this.subEl.classList.remove('visible');
    }

    // Active dock states (zero per-frame querySelectorAll!)
    for (const b of this.stationButtons) {
      b.classList.toggle('active', b.dataset.station === sim.station);
    }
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

    // Transit Pass Modal sync
    const enc = sim.currentEncounter;
    if (sim.passInspected && enc) {
      if (this.lastPassId !== enc.id) {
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
      this.passModal.classList.remove('hidden');
    } else {
      this.passModal.classList.add('hidden');
    }

    // Structured Rules & Live BOLO Clipboard Modal sync (pin active BOLOs right at the top!)
    if (sim.clipboardOpen) {
      if (this.lastRulesCount !== sim.structuredRules.length) {
        this.lastRulesCount = sim.structuredRules.length;
        const bolos = sim.structuredRules.filter((r) => r.isBolo);
        const core = sim.structuredRules.filter((r) => !r.isBolo);
        this.clipList.innerHTML = [...bolos, ...core].map(renderRuleCardHtml).join('');
      }
      this.clipModal.classList.remove('hidden');
    } else {
      this.clipModal.classList.add('hidden');
    }

    // Quick Help Modal sync
    this.helpModal.classList.toggle('hidden', !sim.helpOpen);
  }
}
