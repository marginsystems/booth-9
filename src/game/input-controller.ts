import * as THREE from 'three';
import type { BoothAudioEngine } from '../audio/audio-engine.ts';
import type { InteractAction } from '../render/booth-hardware.ts';
import type { ShiftSim } from '../sim/shift-sim.ts';
import type { CameraStation } from '../sim/types.ts';
import type { BoothHud } from '../ui/hud.ts';
import { TOUCH_INPUT } from '../ui/key-hints.ts';

export const STATION_ANGLES: Record<CameraStation, { yaw: number; pitch: number }> = {
  center: { yaw: 0.0, pitch: -0.15 },
  left: { yaw: 0.62, pitch: -0.22 },
  right: { yaw: -0.60, pitch: -0.18 },
  rear: { yaw: Math.PI, pitch: -0.02 },
};

/**
 * A portrait screen is too narrow to show the driver and the CRT at once, so a tapped control
 * also turns to where its result appears. Returns null when the view should stay put.
 */
export function stationForAction(action: InteractAction): CameraStation | null {
  switch (action) {
    case 'cam_thermal':
    case 'cam_rear':
    case 'cam_approach':
      return 'right';
    case 'floodlight':
    case 'intercom':
      return 'center';
    default:
      return null;
  }
}

export interface BoothInputController {
  executeAction: (action: InteractAction) => void;
  lookAt: (station: CameraStation) => void;
  /** Portrait only: the last tap asked for a camera feed, so the view should close in on the CRT. */
  isWatchingCrt: () => boolean;
  setPointerBreakerHold: (holding: boolean) => void;
  syncBreakerHoldOnTick: () => void;
  updateHoverRaycast: (camera: THREE.PerspectiveCamera) => InteractAction | null;
  getPointerNdc: () => { x: number; y: number };
}

export function createBoothInputController(params: {
  canvas: HTMLCanvasElement;
  sim: ShiftSim;
  audio: BoothAudioEngine;
  hud: BoothHud;
  interactMeshes: THREE.Object3D[];
  onRetryShift: () => void;
  touchInput?: boolean;
}): BoothInputController {
  const { canvas, sim, audio, hud, interactMeshes, onRetryShift } = params;
  const isTouchInput = params.touchInput ?? TOUCH_INPUT;

  const raycaster = new THREE.Raycaster();
  const pointerVec = new THREE.Vector2();
  let pointerNdcX = 0;
  let pointerNdcY = 0;
  let clientMouseX = window.innerWidth * 0.5;
  let clientMouseY = window.innerHeight * 0.5;
  let hoveredAction: InteractAction | null = null;
  let lastCursor = '';
  let bKeyHeld = false;
  let bPointerHeld = false;
  let watchingCrt = false;
  let lastCamera: THREE.PerspectiveCamera | null = null;

  const lookAt = (station: CameraStation) => {
    watchingCrt = false;
    sim.setStation(station);
  };

  const executeAction = (action: InteractAction) => {
    const look = window.innerWidth < window.innerHeight && !sim.breakerTripped ? stationForAction(action) : null;
    if (look) {
      sim.setStation(look);
      watchingCrt = look === 'right';
    }
    switch (action) {
      case 'approve':
        sim.approveVehicle();
        break;
      case 'deny':
        sim.denyVehicle();
        break;
      case 'floodlight':
        sim.toggleFloodlight();
        break;
      case 'intercom':
        sim.pressIntercomTalk();
        break;
      case 'shutter':
        sim.toggleShutter();
        break;
      case 'cam_thermal':
        sim.setCrtChannel('thermal');
        break;
      case 'cam_rear':
        sim.setCrtChannel('rear');
        break;
      case 'cam_approach':
        sim.setCrtChannel('approach');
        break;
      case 'pass':
        sim.togglePassInspect();
        break;
      case 'clipboard':
        sim.toggleClipboard();
        break;
      case 'deadbolt':
        sim.toggleRearDeadbolt();
        break;
      case 'breaker':
        sim.resetFuseBreaker();
        break;
    }
  };

  const setCursor = (cursor: string) => {
    if (cursor === lastCursor) return;
    lastCursor = cursor;
    canvas.style.cursor = cursor;
  };

  const raycastHitObject = (camera: THREE.PerspectiveCamera): THREE.Object3D | null => {
    if (sim.mode !== 'playing' || sim.passInspected || sim.clipboardOpen || sim.helpOpen) {
      return null;
    }
    pointerVec.set(pointerNdcX, pointerNdcY);
    raycaster.setFromCamera(pointerVec, camera);
    const hits = raycaster.intersectObjects(interactMeshes, false);
    if (hits.length === 0) return null;
    const hitObj = hits[0].object;
    return hitObj.userData.interactAction ? hitObj : null;
  };

  const updateHoverRaycast = (camera: THREE.PerspectiveCamera): InteractAction | null => {
    lastCamera = camera;
    if (isTouchInput) {
      hoveredAction = null;
      return null;
    }
    const hitObj = raycastHitObject(camera);
    hoveredAction = hitObj ? (hitObj.userData.interactAction as InteractAction) : null;
    if (hitObj && hoveredAction) {
      hud.setHoverTip(
        true,
        String(hitObj.userData.interactLabel || ''),
        String(hitObj.userData.interactHotkey || ''),
        clientMouseX,
        clientMouseY,
      );
      setCursor('pointer');
    } else {
      hud.setHoverTip(false, '', '', 0, 0);
      setCursor('default');
    }
    return hoveredAction;
  };

  const setPointerBreakerHold = (holding: boolean) => {
    bPointerHeld = holding;
    if (holding) {
      sim.setBreakerResetHolding(true);
    } else if (!bKeyHeld) {
      sim.setBreakerResetHolding(false);
    }
  };

  const trackPointer = (e: PointerEvent) => {
    clientMouseX = e.clientX;
    clientMouseY = e.clientY;
    pointerNdcX = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNdcY = -(e.clientY / window.innerHeight) * 2 + 1;
  };
  window.addEventListener('pointermove', trackPointer);

  canvas.addEventListener('pointerdown', (e) => {
    if (sim.mode !== 'playing' || e.button !== 0) return;
    void audio.unlock();
    // A finger lands without hovering first, so aim at the touched spot before acting on it
    if ((e.pointerType === 'touch' || isTouchInput) && lastCamera) {
      trackPointer(e);
      const hitObj = raycastHitObject(lastCamera);
      hoveredAction = hitObj ? (hitObj.userData.interactAction as InteractAction) : null;
    }
    if (hoveredAction === 'breaker') {
      bPointerHeld = true;
      sim.setBreakerResetHolding(true);
    } else if (hoveredAction) {
      executeAction(hoveredAction);
    }
  });

  const releasePointerBreakerHold = () => {
    if (!bPointerHeld) return;
    bPointerHeld = false;
    if (!bKeyHeld) {
      sim.setBreakerResetHolding(false);
    }
  };
  window.addEventListener('pointerup', releasePointerBreakerHold);
  window.addEventListener('pointercancel', releasePointerBreakerHold);
  canvas.addEventListener('lostpointercapture', releasePointerBreakerHold);
  const releaseBreaker = () => {
    bKeyHeld = false;
    bPointerHeld = false;
    sim.setBreakerResetHolding(false);
  };
  window.addEventListener('blur', releaseBreaker);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseBreaker();
  });
  // A sheet opens while the finger is still down; without this, lifting it would press the button that is now under it
  canvas.addEventListener('touchend', (e) => e.preventDefault());
  // A long press on the booth is a hold, not a request for the browser's menu
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    // Ignore global hotkeys while typing in the Title screen Shift Code input or any editable field
    const target = e.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    ) {
      return;
    }
    if (e.code === 'KeyM') {
      hud.toggleMute();
      return;
    }
    if (e.code === 'KeyR' && (sim.mode === 'gameover' || sim.mode === 'victory')) {
      onRetryShift();
      return;
    }
    if (sim.mode !== 'playing') return;

    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        lookAt('center');
        break;
      case 'KeyA':
      case 'ArrowLeft':
        lookAt(sim.station === 'right' ? 'center' : sim.station === 'rear' ? 'right' : 'left');
        break;
      case 'KeyD':
      case 'ArrowRight':
        lookAt(sim.station === 'left' ? 'center' : sim.station === 'rear' ? 'left' : 'right');
        break;
      case 'KeyS':
      case 'ArrowDown':
      case 'Tab':
        e.preventDefault();
        lookAt(sim.station === 'rear' ? 'center' : 'rear');
        break;
      case 'Digit1':
        sim.setCrtChannel('thermal');
        break;
      case 'Digit2':
        sim.setCrtChannel('rear');
        break;
      case 'Digit3':
        sim.setCrtChannel('approach');
        break;
      case 'KeyF':
        sim.toggleFloodlight();
        break;
      case 'KeyE':
        sim.pressIntercomTalk();
        break;
      case 'KeyG':
        sim.approveVehicle();
        break;
      case 'KeyX':
        sim.denyVehicle();
        break;
      case 'Space':
        e.preventDefault();
        sim.toggleShutter();
        break;
      case 'KeyQ':
        sim.togglePassInspect();
        break;
      case 'KeyC':
        sim.toggleClipboard();
        break;
      case 'KeyH':
      case 'Slash':
        sim.toggleHelp();
        break;
      case 'KeyL':
        sim.toggleRearDeadbolt();
        break;
      case 'KeyV': {
        const streamOn = hud.toggleStreamHud();
        hud.showToast(streamOn ? 'STREAM HUD ON - PRESS [V] FOR FULL DOCK' : 'FULL HUD RESTORED');
        break;
      }
      case 'KeyB':
        bKeyHeld = true;
        sim.setBreakerResetHolding(true);
        break;
      case 'Escape':
        sim.togglePassInspect(false);
        sim.toggleClipboard(false);
        sim.toggleHelp(false);
        hud.closeAudioMixer();
        break;
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyB') {
      bKeyHeld = false;
      if (!bPointerHeld) {
        sim.setBreakerResetHolding(false);
      }
    }
  });

  return {
    executeAction,
    lookAt,
    isWatchingCrt: () => watchingCrt,
    setPointerBreakerHold,
    syncBreakerHoldOnTick() {
      if (
        (bKeyHeld || bPointerHeld) &&
        sim.mode === 'playing' &&
        sim.breakerTripped &&
        sim.station === 'rear' &&
        !sim.breakerResetHolding
      ) {
        sim.setBreakerResetHolding(true);
      }
    },
    updateHoverRaycast,
    getPointerNdc() {
      return { x: pointerNdcX, y: pointerNdcY };
    },
  };
}
