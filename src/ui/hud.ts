import type { ShiftSim } from '../sim/shift-sim.ts';
import type { CameraStation } from '../sim/types.ts';
import type { InteractAction } from '../render/booth-hardware.ts';

export interface HudCallbacks {
  onStart: (endless: boolean) => void;
  onStation: (station: CameraStation) => void;
  onAction: (action: InteractAction) => void;
  onToggleMute: () => boolean;
}

export class BoothHud {
  private readonly loadingEl = document.getElementById('loading-screen')!;
  private readonly loadBar = document.getElementById('load-bar')!;
  private readonly loadSub = document.getElementById('load-sub')!;
  private readonly titleEl = document.getElementById('title-overlay')!;
  private readonly playBtn = document.getElementById('play-btn') as HTMLButtonElement;
  private readonly endlessBtn = document.getElementById('endless-btn') as HTMLButtonElement;

  private readonly hudEl = document.getElementById('hud')!;
  private readonly clockEl = document.getElementById('hud-clock')!;
  private readonly vehEl = document.getElementById('hud-veh')!;
  private readonly barBat = document.getElementById('bar-bat')!;
  private readonly txtBat = document.getElementById('txt-bat')!;
  private readonly barHeat = document.getElementById('bar-heat')!;
  private readonly pillRear = document.getElementById('pill-rear')!;
  private readonly camLabel = document.getElementById('hud-cam-label')!;
  private readonly muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
  private readonly toastEl = document.getElementById('toast-bar')!;
  private readonly subEl = document.getElementById('subtitle-box')!;
  private readonly hoverTip = document.getElementById('hover-tip')!;
  private readonly dockPass = document.getElementById('dock-pass')!;
  private readonly dockRules = document.getElementById('dock-rules')!;
  private readonly dockBreaker = document.getElementById('dock-breaker')!;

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

  private readonly reportEl = document.getElementById('report-overlay')!;
  private readonly reportStamp = document.getElementById('report-stamp')!;
  private readonly reportTitle = document.getElementById('report-title')!;
  private readonly reportDetail = document.getElementById('report-detail')!;
  private readonly stProc = document.getElementById('st-proc')!;
  private readonly stDen = document.getElementById('st-den')!;
  private readonly stBr = document.getElementById('st-br')!;

  private toastTimer = 0;
  private lastRulesCount = -1;
  private lastPassId = '';

  constructor(cb: HudCallbacks) {
    this.playBtn.addEventListener('click', () => cb.onStart(false));
    this.endlessBtn.addEventListener('click', () => cb.onStart(true));
    document.getElementById('retry-btn')!.addEventListener('click', () => cb.onStart(false));
    document.getElementById('report-endless-btn')!.addEventListener('click', () => cb.onStart(true));

    this.muteBtn.addEventListener('click', () => {
      const muted = cb.onToggleMute();
      this.muteBtn.textContent = muted ? 'AUDIO: MUTED' : 'AUDIO: ON';
    });

    document.getElementById('pass-close')!.addEventListener('click', () => cb.onAction('pass'));
    document.getElementById('clip-close')!.addEventListener('click', () => cb.onAction('clipboard'));

    document.querySelectorAll<HTMLButtonElement>('[data-station]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cb.onStation(btn.dataset.station as CameraStation);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cb.onAction(btn.dataset.action as InteractAction);
      });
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
    this.toastTimer = 3.8;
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
      return;
    }

    // Status meters
    this.clockEl.textContent = sim.getClockDisplay();
    const curNum = Math.max(0, sim.encounterIndex + 1);
    this.vehEl.textContent = sim.endless ? `VEH #${curNum}` : `VEH ${Math.min(9, curNum)}/9`;
    const bat = Math.round(sim.backupBattery);
    this.txtBat.textContent = `${bat}%`;
    this.barBat.style.width = `${bat}%`;
    this.barBat.style.background = bat < 25 ? '#ff382e' : bat < 55 ? '#f5a642' : '#58f29e';

    const heatPct = Math.round(sim.floodHeat * 100);
    this.barHeat.style.width = `${heatPct}%`;
    this.barHeat.style.background = sim.floodOverheated ? '#ff382e' : heatPct > 65 ? '#f5a642' : '#58f29e';

    this.pillRear.textContent = sim.rearDeadboltLocked ? 'REAR: BOLTED' : 'REAR: UNLOCKED';
    this.pillRear.style.color = sim.rearDeadboltLocked ? '#58f29e' : '#ff9a94';

    this.camLabel.textContent = sim.breakerTripped
      ? 'NO SIGNAL - BREAKER TRIPPED'
      : sim.crtChannel === 'thermal'
        ? 'CAM-01 · FLIR THERMAL'
        : sim.crtChannel === 'rear'
          ? 'CAM-02 · REAR ALLEY IR'
          : 'CAM-03 · PLATE / APPROACH';

    this.dockBreaker.style.display = sim.breakerTripped ? '' : 'none';
    this.dockBreaker.classList.toggle('danger-pulse', sim.breakerTripped);
    this.dockPass.classList.toggle('pulse-amber', sim.passInTray && !sim.passInspected);
    this.dockRules.classList.toggle('pulse-amber', sim.activeRules.length > 5 && !sim.clipboardOpen);

    // Subtitle display
    if (sim.subtitleText) {
      this.subEl.textContent = sim.subtitleText;
      this.subEl.classList.add('visible');
    } else {
      this.subEl.classList.remove('visible');
    }

    // Active dock states
    document.querySelectorAll<HTMLButtonElement>('[data-station]').forEach((b) => {
      b.classList.toggle('active', b.dataset.station === sim.station);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((b) => {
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
    });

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

    // Clipboard Rules & Live BOLO List sync
    if (sim.clipboardOpen) {
      if (this.lastRulesCount !== sim.activeRules.length) {
        this.lastRulesCount = sim.activeRules.length;
        this.clipList.innerHTML = '';
        for (const r of sim.activeRules) {
          const li = document.createElement('li');
          if (r.startsWith('BOLO')) li.className = 'bolo';
          li.textContent = r;
          this.clipList.appendChild(li);
        }
      }
      this.clipModal.classList.remove('hidden');
    } else {
      this.clipModal.classList.add('hidden');
    }
  }
}
