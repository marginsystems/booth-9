import * as THREE from 'three';
import type { BoothManifest, CrtChannel } from '../sim/types.ts';
import { getCanvas2d } from './canvas-utils.ts';
import {
  createBoothLiveFeeds,
  type LiveFeedsRenderParams,
  makeButtonLabelTexture,
} from './crt-feeds.ts';
import { createSoftFogBeamMaterial } from './vehicle-headlights.ts';

export type InteractAction =
  | 'approve'
  | 'deny'
  | 'floodlight'
  | 'intercom'
  | 'shutter'
  | 'cam_thermal'
  | 'cam_rear'
  | 'cam_approach'
  | 'pass'
  | 'clipboard'
  | 'deadbolt'
  | 'breaker';

interface InteractiveTarget {
  mesh: THREE.Object3D;
  action: InteractAction;
  label: string;
  hotkey: string;
}

interface BoothHardwareSystem {
  group: THREE.Group;
  interactables: InteractiveTarget[];
  floodSpot: THREE.SpotLight;
  floodCone: THREE.Mesh;
  deskLampLight: THREE.PointLight;
  crtBounceLight: THREE.PointLight;
  warmupFeeds: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, withBounceSuspended?: <T>(work: () => T) => T) => void;
  renderLiveFeeds: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    params: LiveFeedsRenderParams,
  ) => void;
  update: (params: {
    time: number;
    gateOpen: boolean;
    denyFlash: number;
    floodlightOn: boolean;
    floodHeat: number;
    floodOverheated: boolean;
    shutterClosed: boolean;
    crtChannel: CrtChannel;
    passInTray: boolean;
    rearDeadboltLocked: boolean;
    deadboltHeat: number;
    deadboltOverheated: boolean;
    breakerTripped: boolean;
    breakerResetProgress: number;
    breachActive: boolean;
    boloCount: number;
    boloNotes?: string[];
    voiceLevel?: number;
    fluorFlicker: number;
    dispatchActive: boolean;
    hoveredAction: InteractAction | null;
  }) => void;
  dispose: () => void;
}

export function createBoothHardware(
  scene: THREE.Scene,
  manifest: BoothManifest,
  _crtProp: THREE.Object3D | null,
  clipboardProp: THREE.Object3D | null,
  fuseBoxProp: THREE.Object3D | null,
): BoothHardwareSystem {
  const group = new THREE.Group();
  group.name = 'BoothHardwareSystem';
  scene.add(group);

  const interactables: InteractiveTarget[] = [];
  const register = (mesh: THREE.Object3D, action: InteractAction, label: string, hotkey: string) => {
    mesh.userData.interactAction = action;
    mesh.userData.interactLabel = label;
    mesh.userData.interactHotkey = hotkey;
    interactables.push({ mesh, action, label, hotkey });
  };

  // ===========================================================================
  // 1. DISCIPLINED DYNAMIC LIGHTS (Cycles GI + precomputed bounce-light carry ambient/fluorescent;
  //    only compact interactive accent lights & Floodlight remain live, all color-gated!)
  // ===========================================================================
  const [dx, dy, dz] = manifest.anchors.deskLampPos;
  const deskLampLight = new THREE.PointLight(0xffa84c, 1.35, 2.8, 2.0);
  deskLampLight.position.set(dx + 0.08, dy - 0.12, dz + 0.06);
  group.add(deskLampLight);

  const crtBounceLight = new THREE.PointLight(0x52d6a0, 0.42, 1.8, 2.1);
  crtBounceLight.position.set(0.56, 1.12, -0.24);
  group.add(crtBounceLight);

  // Overhead Crimson Breach / Blackout Emergency Strobe inside Booth 9!
  const emergencyBoothLight = new THREE.PointLight(0xff2218, 0.0, 4.6, 1.8);
  emergencyBoothLight.position.set(0.0, 2.34, 0.15);
  group.add(emergencyBoothLight);
  const emergencyDomeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.04, 0.03) });
  const emergencyDome = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), emergencyDomeMat);
  emergencyDome.position.set(0.76, 2.24, -0.76);
  group.add(emergencyDome);

  // High-Wattage Exterior Overhead Floodlight angled cleanly into cab & backseat (reveals backseat stowaways!)
  const [flx, fly, flz] = manifest.anchors.floodlightPos;
  const floodSpot = new THREE.SpotLight(0xf2f8ff, 0, 20, Math.PI / 3.0, 0.80, 1.30);
  floodSpot.position.set(flx + 0.52, fly + 0.30, flz + 0.08);
  const floodTarget = new THREE.Object3D();
  floodTarget.position.set(0.35, 0.92, manifest.anchors.laneZ);
  floodSpot.target = floodTarget;
  group.add(floodSpot, floodTarget);

  const floodConeGeo = new THREE.ConeGeometry(1.65, 4.2, 24, 1, true);
  floodConeGeo.translate(0, -2.1, 0);
  const floodConeMat = createSoftFogBeamMaterial([0.84, 0.93, 1.0], 0.0);
  const floodCone = new THREE.Mesh(floodConeGeo, floodConeMat);
  floodCone.position.copy(floodSpot.position);
  floodCone.lookAt(floodTarget.position);
  floodCone.rotateX(Math.PI / 2);
  group.add(floodCone);

  // 2 & 3. Live Multi-Feed CRT Monitor & Exterior Convex Inspection Mirror
  const liveFeeds = createBoothLiveFeeds(manifest, register);
  group.add(liveFeeds.crtGroup, liveFeeds.mirrorHousing);
  const { crtButtonMeshes } = liveFeeds;

  // ===========================================================================
  // 4. PHYSICAL TACTILE 3D DESK CONTROL CONSOLE (Directly Clickable + Glowing LEDs!)
  // ===========================================================================
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(0.0, 0.995, -0.45);
  group.add(consoleGroup);

  const consoleBtns = new Map<InteractAction, { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; baseY: number }>();

  const addConsoleButton = (
    action: InteractAction,
    x: number,
    z: number,
    w: number,
    d: number,
    label: string,
    sub: string,
    accentHex: string,
    emissiveHex: number,
    fullName: string,
    hotkey: string,
  ) => {
    const tex = makeButtonLabelTexture(label, sub, accentHex, '#dce5e0');
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(emissiveHex),
      emissiveIntensity: 0.14,
      roughness: 0.42,
      metalness: 0.55,
    });
    // Beveled dark-steel switch housing bezel + recessed key cap
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.016, 0.018, d + 0.014),
      new THREE.MeshStandardMaterial({ color: 0x0c0f11, roughness: 0.52, metalness: 0.78 }),
    );
    housing.position.set(x, 0.004, z);
    housing.rotation.x = 0.14;
    consoleGroup.add(housing);

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.022, d), mat);
    mesh.position.set(x, 0.014, z);
    mesh.rotation.x = 0.14;
    consoleGroup.add(mesh);
    consoleBtns.set(action, { mesh, mat, baseY: 0.014 });
    register(mesh, action, fullName, hotkey);
  };

  // Row 1 (Back of console): FLOODLIGHT | INTERCOM | STEEL SHUTTER
  addConsoleButton('floodlight', -0.235, -0.048, 0.185, 0.068, 'FLOOD', '[F]', '#e69b28', 0xffaa33, 'TOGGLE FLOODLIGHT', 'F');
  addConsoleButton('intercom', 0.0, -0.048, 0.185, 0.068, 'INTERCOM', '[E]', '#38bdf8', 0x38bdf8, 'QUESTION DRIVER (INTERCOM)', 'E');
  addConsoleButton('shutter', 0.235, -0.048, 0.185, 0.068, 'SHUTTER', '[SPACE]', '#e02d24', 0xff2b22, 'EMERGENCY STEEL SHUTTER', 'SPACE');

  // Row 2 (Front of console): APPROVE / LIFT GATE (Green) | DENY / TURNBACK (Amber-Red)
  addConsoleButton('approve', -0.145, 0.046, 0.255, 0.070, 'OPEN GATE', '[G]', '#22c55e', 0x22c55e, 'APPROVE & LIFT GATE', 'G');
  addConsoleButton('deny', 0.145, 0.046, 0.255, 0.070, 'DENY LANE', '[X]', '#ea580c', 0xf97316, 'DENY & TURN BACK', 'X');

  // Physical Floodlight Heat Bar LED strip along console top rim
  const heatBarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.9, 0.35) });
  const heatBarMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.008, 0.012), heatBarMat);
  heatBarMesh.position.set(-0.24, 0.032, -0.094);
  consoleGroup.add(heatBarMesh);

  // Live 6-segment 3D Intercom Audio VU LED Bar above center Intercom button (0 Three.js lights!)
  const vuSegments: Array<{ mat: THREE.MeshBasicMaterial; threshold: number; color: [number, number, number] }> = [];
  const vuGeo = new THREE.BoxGeometry(0.022, 0.008, 0.012);
  for (let i = 0; i < 6; i++) {
    const color: [number, number, number] =
      i < 3 ? [0.22, 2.2, 1.05] : i < 5 ? [2.6, 1.55, 0.2] : [3.1, 0.25, 0.16];
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.06, 0.09, 0.08) });
    const seg = new THREE.Mesh(vuGeo, mat);
    seg.position.set(-0.0675 + i * 0.027, 0.032, -0.094);
    consoleGroup.add(seg);
    vuSegments.push({ mat, threshold: 0.06 + i * 0.15, color });
  }

  // Diegetic 3D BOLO Sticky Note taped onto the upper-left booth window frame!
  const stickyCanvas = document.createElement('canvas');
  stickyCanvas.width = 256;
  stickyCanvas.height = 256;
  const stickyCtx = getCanvas2d(stickyCanvas);
  const stickyTex = new THREE.CanvasTexture(stickyCanvas);
  stickyTex.colorSpace = THREE.SRGBColorSpace;
  let lastStickyKey = '';
  const redrawStickyNote = (notes: string[]) => {
    const key = notes.join('|');
    if (key === lastStickyKey) return;
    lastStickyKey = key;
    const ctx = stickyCtx;
    ctx.fillStyle = '#e7cf6e';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, 0, 256, 26);
    ctx.fillStyle = '#1d1c16';
    ctx.font = '900 20px monospace';
    ctx.fillText('BOOTH 9 BOLO', 18, 52);
    ctx.fillRect(18, 60, 220, 3);
    ctx.font = '700 16px monospace';
    ctx.fillText('MILE 52+ CLOSED', 18, 86);
    ctx.fillText('HARBOR COVE ONLY', 18, 108);
    if (notes.length === 0) {
      ctx.fillStyle = '#474332';
      ctx.font = '700 15px monospace';
      ctx.fillText('NO ACTIVE BOLOS', 18, 152);
      ctx.fillText('[C] FULL MANUAL', 18, 228);
    } else {
      ctx.fillStyle = '#9e1110';
      ctx.font = '900 16px monospace';
      notes.slice(0, 2).forEach((line, idx) => {
        const y = 144 + idx * 46;
        const compact = line
          .replace(/^BOLO:\s*/i, '')
          .replace(/ABANDONED WHITE VAN/i, 'WHITE VAN 4KX-809')
          .replace(/NO POLICE UNITS.*/i, 'NO CHP ON ROUTE 1')
          .toUpperCase();
        const words = compact.split(/\s+/);
        let l1 = '';
        let l2 = '';
        for (const w of words) {
          if ((l1 ? `${l1} ${w}` : w).length <= 18) {
            l1 = l1 ? `${l1} ${w}` : w;
          } else if ((l2 ? `${l2} ${w}` : w).length <= 18) {
            l2 = l2 ? `${l2} ${w}` : w;
          }
        }
        ctx.fillText(`! ${l1}`, 14, y);
        if (l2) ctx.fillText(`  ${l2}`, 14, y + 18);
        ctx.fillRect(14, y + (l2 ? 23 : 7), 224, 2);
      });
      ctx.fillStyle = '#2d281e';
      ctx.font = '700 14px monospace';
      ctx.fillText('CLICK / [C] DETAILS', 18, 240);
    }
    stickyTex.needsUpdate = true;
  };
  redrawStickyNote([]);

  const stickyGroup = new THREE.Group();
  stickyGroup.position.set(-0.78, 1.66, -0.84);
  stickyGroup.rotation.set(0.02, 0.34, -0.04);
  const stickyMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.21, 0.21),
    new THREE.MeshStandardMaterial({
      map: stickyTex,
      roughness: 0.88,
      metalness: 0.02,
      emissive: new THREE.Color(0x282008),
      emissiveIntensity: 0.18,
    }),
  );
  const tapeMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.085, 0.028),
    new THREE.MeshStandardMaterial({
      color: 0xd8dfd4,
      transparent: true,
      opacity: 0.58,
      roughness: 0.4,
    }),
  );
  tapeMesh.position.set(0, 0.102, 0.002);
  tapeMesh.rotation.z = 0.08;
  stickyGroup.add(stickyMesh, tapeMesh);
  group.add(stickyGroup);
  register(stickyMesh, 'clipboard', 'READ SHIFT RULES & BOLO LOG', 'C');

  // Dispatch Radio Glowing TX LED perched beside Prop_DispatchRadio
  const radioLedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.04, 0.03) });
  const radioLed = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 10), radioLedMat);
  radioLed.position.set(-0.68, 1.07, -0.24);
  group.add(radioLed);

  // ===========================================================================
  // 5. CLICKABLE TRANSIT PASS IN STAINLESS TRAY + CLIPBOARD HITBOX
  // ===========================================================================
  const passTex = makeButtonLabelTexture('TRANSIT PASS', 'CLICK [Q]', '#d8d2be', '#18242e');
  const passMat = new THREE.MeshStandardMaterial({
    map: passTex,
    roughness: 0.72,
    metalness: 0.04,
    emissive: new THREE.Color(0xffe8b0),
    emissiveIntensity: 0.14,
  });
  const passCardMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.105), passMat);
  const [px, py, pz] = manifest.anchors.passTrayPos;
  passCardMesh.position.set(px, py + 0.008, pz + 0.02);
  passCardMesh.rotation.y = 0.08;
  passCardMesh.visible = false;
  group.add(passCardMesh);
  register(passCardMesh, 'pass', 'INSPECT TRANSIT PASS', 'Q');

  // Printed physical Rules/BOLO Sheet lying flush on top of Poly Haven clipboard!
  const clipPaperCanvas = document.createElement('canvas');
  clipPaperCanvas.width = 256;
  clipPaperCanvas.height = 320;
  const clipPaperCtx = getCanvas2d(clipPaperCanvas);
  const clipPaperTex = new THREE.CanvasTexture(clipPaperCanvas);
  clipPaperTex.colorSpace = THREE.SRGBColorSpace;
  let lastBoloDrawn = -1;
  const redrawClipPaper = (boloCount: number) => {
    if (boloCount === lastBoloDrawn) return;
    lastBoloDrawn = boloCount;
    const ctx = clipPaperCtx;
    ctx.fillStyle = '#ddd4bc';
    ctx.fillRect(0, 0, 256, 320);
    ctx.fillStyle = '#202624';
    ctx.font = '800 18px monospace';
    ctx.fillText('BOOTH 9 LOG', 22, 42);
    ctx.fillRect(22, 50, 212, 3);
    ctx.fillStyle = '#3b4240';
    for (let i = 0; i < 8; i++) {
      ctx.fillRect(22, 72 + i * 20, 185 - (i % 3) * 28, 5);
    }
    if (boloCount > 0) {
      ctx.strokeStyle = '#a81b15';
      ctx.lineWidth = 4;
      ctx.strokeRect(24, 240, 208, 52);
      ctx.fillStyle = '#a81b15';
      ctx.font = '900 22px monospace';
      ctx.fillText(`BOLO ALERT (${boloCount})`, 36, 273);
    }
    clipPaperTex.needsUpdate = true;
  };
  redrawClipPaper(0);

  const clipPaperMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.185, 0.255),
    new THREE.MeshStandardMaterial({ map: clipPaperTex, roughness: 0.85, metalness: 0.02 }),
  );
  clipPaperMesh.rotation.x = -Math.PI / 2;
  clipPaperMesh.rotation.z = THREE.MathUtils.degToRad(18);
  clipPaperMesh.position.set(-0.58, 0.922, -0.46);
  group.add(clipPaperMesh);

  // Clipboard clickable hitbox (clean invisible pad hugging the Poly Haven clipboard!)
  const clipHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.08, 0.38),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  if (clipboardProp) {
    const b = new THREE.Box3().setFromObject(clipboardProp);
    b.getCenter(clipHit.position);
  } else {
    clipHit.position.set(-0.58, 0.93, -0.46);
  }
  group.add(clipHit);
  register(clipHit, 'clipboard', 'READ SHIFT RULES & BOLO LOG', 'C');

  // ===========================================================================
  // 6. REAR STEEL DOOR SLIDING DEADBOLT & SPARKING FUSE BREAKER LEVER!
  // ===========================================================================
  // Positioned cleanly at Y = 1.28 so it sits prominently beside the peephole when looking Rear!
  const deadboltGroup = new THREE.Group();
  deadboltGroup.position.set(-0.34, 1.28, 0.985);
  group.add(deadboltGroup);

  const boltPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.11, 0.022),
    new THREE.MeshStandardMaterial({ color: 0x24292c, roughness: 0.45, metalness: 0.8 }),
  );
  const boltSlide = new THREE.Mesh(
    new THREE.BoxGeometry(0.17, 0.040, 0.048),
    new THREE.MeshStandardMaterial({ color: 0xc2902e, roughness: 0.32, metalness: 0.85, emissive: new THREE.Color(0x281804) }),
  );
  boltSlide.position.set(0.03, 0, -0.024);
  const boltLedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.22, 0.14) });
  const boltLed = new THREE.Mesh(new THREE.SphereGeometry(0.020, 10, 10), boltLedMat);
  boltLed.position.set(0.0, 0.082, -0.015);
  deadboltGroup.add(boltPlate, boltSlide, boltLed);
  register(boltPlate, 'deadbolt', 'ENGAGE REAR MAG-LOCK (TIMED)', 'L');
  register(boltSlide, 'deadbolt', 'ENGAGE REAR MAG-LOCK (TIMED)', 'L');

  // Fuse Breaker Box Reset Lever & Red Fault Strobe clearly framed on rear-left wall when facing Rear!
  const breakerGroup = new THREE.Group();
  const [bx, by, bz] = manifest.anchors.fuseBoxPos;
  breakerGroup.position.set(bx - 0.14, by + 0.04, bz + 0.14);
  if (fuseBoxProp) {
    const fb = new THREE.Box3().setFromObject(fuseBoxProp);
    const fc = new THREE.Vector3();
    fb.getCenter(fc);
    breakerGroup.position.set(fc.x - 0.16, fc.y + 0.06, fc.z + 0.12);
  }
  const breakerBackplate = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.26, 0.20),
    new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.5, metalness: 0.7 }),
  );
  const breakerHandle = new THREE.Mesh(
    new THREE.BoxGeometry(0.10, 0.16, 0.12),
    new THREE.MeshStandardMaterial({ color: 0xd62418, roughness: 0.38, metalness: 0.5, emissive: new THREE.Color(0x660a06) }),
  );
  const breakerFaultLight = new THREE.PointLight(0xff2218, 0, 3.8);
  breakerFaultLight.position.set(-0.14, 0.12, 0);
  const breakerLedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.8, 0.4) });
  const breakerLed = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), breakerLedMat);
  breakerLed.position.set(-0.04, 0.16, 0);
  breakerGroup.add(breakerBackplate, breakerHandle, breakerLed, breakerFaultLight);
  group.add(breakerGroup);
  register(breakerBackplate, 'breaker', 'HOLD TO RESET FUSE BREAKER', 'HOLD B');
  register(breakerHandle, 'breaker', 'HOLD TO RESET FUSE BREAKER', 'HOLD B');

  return {
    group,
    interactables,
    floodSpot,
    floodCone,
    deskLampLight,
    crtBounceLight,
    warmupFeeds(renderer, mainScene, withBounceSuspended) {
      liveFeeds.warmupFeeds(renderer, mainScene, withBounceSuspended);
    },
    renderLiveFeeds(renderer, mainScene, params) {
      const { driverWorldX, driverWorldZ } = liveFeeds.renderLiveFeeds(renderer, mainScene, params);
      floodTarget.position.set(
        THREE.MathUtils.clamp(driverWorldX + 0.38, -0.8, 1.35),
        params.cabinFocusY - 0.10,
        driverWorldZ - 0.26,
      );
      floodCone.lookAt(floodTarget.position);
      floodCone.rotateX(Math.PI / 2);
    },
    update({
      time,
      gateOpen,
      denyFlash,
      floodlightOn,
      floodHeat,
      floodOverheated,
      shutterClosed,
      crtChannel,
      passInTray,
      rearDeadboltLocked,
      deadboltHeat,
      deadboltOverheated,
      breakerTripped,
      breakerResetProgress,
      breachActive,
      boloCount,
      boloNotes,
      voiceLevel = 0,
      fluorFlicker,
      dispatchActive,
      hoveredAction,
    }) {
      redrawClipPaper(boloCount);
      redrawStickyNote(boloNotes ?? []);

      // Subtle interactive interior accents (Cycles lightmap + bounce-light carry primary booth GI)
      void fluorFlicker;
      deskLampLight.intensity = breakerTripped ? 0.08 : 1.35;
      crtBounceLight.intensity = breakerTripped
        ? 0.14 + Math.random() * 0.18
        : crtChannel === 'thermal'
          ? 0.48
          : 0.38;
      crtBounceLight.color.setHex(
        crtChannel === 'thermal' ? 0xff7c2e : crtChannel === 'rear' ? 0x45e082 : 0x56a8e8,
      );

      if (breachActive) {
        const strobe = Math.sin(time * 16) > 0 ? 1.0 : 0.12;
        emergencyBoothLight.intensity = 2.2 * strobe;
        emergencyDomeMat.color.setRGB(3.5 * strobe, 0.18 * strobe, 0.12 * strobe);
      } else if (breakerTripped) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 4.5);
        emergencyBoothLight.intensity = 1.15 * pulse;
        emergencyDomeMat.color.setRGB(2.4 * pulse, 0.12 * pulse, 0.08 * pulse);
      } else {
        emergencyBoothLight.intensity = 0.0;
        emergencyDomeMat.color.setRGB(0.22, 0.04, 0.03);
      }

      // Exterior Floodlight intensity & soft Coastline-grade volumetric mist beam (illuminates driver + backseat!)
      floodSpot.intensity = floodlightOn && !breakerTripped ? 6.4 : 0.0;
      floodConeMat.uniforms.uTime.value = time;
      floodConeMat.uniforms.uStrength.value = floodlightOn && !breakerTripped ? 0.072 : 0.0;

      // Floodlight physical heat gauge bar
      heatBarMesh.scale.x = Math.max(0.05, floodHeat);
      if (floodOverheated) {
        heatBarMat.color.setRGB(3.0, 0.18, 0.12);
      } else if (floodHeat > 0.65) {
        heatBarMat.color.setRGB(2.6, 0.95, 0.15);
      } else {
        heatBarMat.color.setRGB(0.25, 1.6, 0.55);
      }

      // Console button tactile travel & active LED emissive glow
      for (const [act, btn] of consoleBtns) {
        const isHovered = hoveredAction === act;
        const pressed =
          (act === 'floodlight' && floodlightOn) ||
          (act === 'shutter' && shutterClosed) ||
          (act === 'approve' && gateOpen) ||
          (act === 'deny' && denyFlash > 0);
        btn.mesh.position.y = THREE.MathUtils.lerp(btn.mesh.position.y, btn.baseY - (pressed ? 0.007 : 0), 0.25);
        btn.mat.emissiveIntensity = (pressed ? 0.72 : 0.11) + (isHovered ? 0.35 : 0);
      }

      // CRT channel buttons subtle jewel indicator highlight
      for (const [act, m] of crtButtonMeshes) {
        const active =
          (act === 'cam_thermal' && crtChannel === 'thermal') ||
          (act === 'cam_rear' && crtChannel === 'rear') ||
          (act === 'cam_approach' && crtChannel === 'approach');
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = (active ? 0.58 : 0.06) + (hoveredAction === act ? 0.28 : 0);
      }

      // Dispatch radio blinking TX LED
      const radioBlink = dispatchActive && Math.sin(time * 14) > 0;
      radioLedMat.color.setRGB(radioBlink ? 3.2 : 0.25, radioBlink ? 0.28 : 0.04, 0.04);

      // 6-segment 3D Intercom Audio VU LED Bar synced to live voice RMS amplitude
      const activeLevel = breakerTripped ? 0 : Math.max(0, Math.min(1, voiceLevel));
      for (const seg of vuSegments) {
        if (activeLevel >= seg.threshold) {
          seg.mat.color.setRGB(seg.color[0], seg.color[1], seg.color[2]);
        } else {
          seg.mat.color.setRGB(0.05, 0.08, 0.07);
        }
      }

      // Transit Pass slides smoothly into tray
      passCardMesh.visible = passInTray;
      if (passInTray) {
        passMat.emissiveIntensity = hoveredAction === 'pass' ? 0.65 : 0.18 + Math.sin(time * 4) * 0.06;
      }

      // Rear Electromagnetic Mag-Lock slide & thermal coil LED
      boltSlide.position.x = THREE.MathUtils.lerp(boltSlide.position.x, rearDeadboltLocked ? -0.045 : 0.045, 0.24);
      if (breakerTripped) {
        boltLedMat.color.setRGB(0.18, 0.14, 0.14);
      } else if (deadboltOverheated) {
        const flash = Math.sin(time * 18) > 0 ? 1 : 0.2;
        boltLedMat.color.setRGB(3.0 * flash, 0.65 * flash, 0.10);
      } else if (rearDeadboltLocked) {
        if (deadboltHeat > 0.65) {
          boltLedMat.color.setRGB(2.6, 1.35, 0.18);
        } else {
          boltLedMat.color.setRGB(0.22, 2.4, 0.52);
        }
      } else {
        boltLedMat.color.setRGB(2.4, 0.22, 0.14);
      }

      // Fuse Breaker tripped strobe & physical hold-to-reset lever crank!
      const targetHandleAngle = breakerTripped
        ? THREE.MathUtils.lerp(-0.55, 0.35, breakerResetProgress)
        : 0.35;
      breakerHandle.rotation.z = THREE.MathUtils.lerp(breakerHandle.rotation.z, targetHandleAngle, 0.26);
      if (breakerTripped) {
        const pulse = Math.sin(time * (breakerResetProgress > 0.01 ? 22 : 12)) > 0 ? 1 : 0.15;
        breakerLedMat.color.setRGB(
          THREE.MathUtils.lerp(3.2 * pulse, 2.6, breakerResetProgress),
          THREE.MathUtils.lerp(0.12, 1.8, breakerResetProgress),
          0.08,
        );
        breakerFaultLight.intensity = 3.2 * pulse;
      } else {
        breakerLedMat.color.setRGB(0.22, 1.8, 0.42);
        breakerFaultLight.intensity = 0;
      }
    },
    dispose() {
      liveFeeds.dispose();
    },
  };
}
