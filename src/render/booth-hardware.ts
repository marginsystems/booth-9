import * as THREE from 'three';
import type { BoothManifest, CrtChannel } from '../sim/types.ts';
import { uiText } from '../ui/key-hints.ts';
import { getCanvas2d } from './canvas-utils.ts';
import {
  createBoothLiveFeeds,
  type LiveFeedsRenderParams,
  makeButtonLabelTexture,
} from './crt-feeds.ts';
import {
  createAnalogGaugeBinnacle,
  createCoiledHandsetCord,
  createConsoleFaceplateDeck,
  createMachinedBreakerAssembly,
  createMachinedMagLockAssembly,
  createRearDoorSignage,
} from './hardware-props.ts';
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
  dynamicObjects: readonly THREE.Object3D[];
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
    backupBattery: number;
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
  // 4. MACHINED 32.8-DEG SLOPED INDUSTRIAL 3D CONTROL CONSOLE (Backlit Keys + Gauges + Coiled Cord!)
  // ===========================================================================
  const consoleGroup = new THREE.Group();
  // Centered flush on the 32.8-degree sloped Blender wedge deck (y=0.928..1.062, z=-0.282..-0.490)
  consoleGroup.position.set(0.0, 0.996, -0.386);
  consoleGroup.rotation.x = 0.573;
  group.add(consoleGroup);

  // Silkscreened brushed-anodized faceplate, unobstructed upper analog gauge pod & coiled handset cord!
  consoleGroup.add(createConsoleFaceplateDeck());
  const gaugeBinnacle = createAnalogGaugeBinnacle();
  consoleGroup.add(gaugeBinnacle.group);
  group.add(createCoiledHandsetCord());

  const consoleBtns = new Map<InteractAction, { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; baseY: number }>();
  const bezelCollarMat = new THREE.MeshStandardMaterial({ color: 0x0f1317, roughness: 0.38, metalness: 0.86 });
  const screwMat = new THREE.MeshStandardMaterial({ color: 0x828c94, roughness: 0.24, metalness: 0.94 });
  const screwGeo = new THREE.CylinderGeometry(0.0034, 0.0034, 0.004, 6);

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
    const tex = makeButtonLabelTexture(label, uiText(sub), accentHex, '#eef5f1');
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(emissiveHex),
      emissiveIntensity: 0.34,
      roughness: 0.22,
      metalness: 0.18,
    });
    const moduleGroup = new THREE.Group();
    moduleGroup.position.set(x, 0.004, z);
    // Strict flush alignment with consoleGroup (0.573 rad) - zero stacked switch tilt!
    moduleGroup.rotation.x = 0;
    consoleGroup.add(moduleGroup);

    // Cast-aluminum recessed switch collar bezel + brushed inner trim lip + 4 stainless corner hex screws
    const housing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.018, 0.014, d + 0.016), bezelCollarMat);
    moduleGroup.add(housing);
    for (const sx of [-(w * 0.5 + 0.0045), w * 0.5 + 0.0045]) {
      for (const sz of [-(d * 0.5 + 0.0038), d * 0.5 + 0.0038]) {
        const sc = new THREE.Mesh(screwGeo, screwMat);
        sc.position.set(sx, 0.0085, sz);
        moduleGroup.add(sc);
      }
    }

    // Sculpted backlit acrylic push-switch plunger cap
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.019, d), mat);
    mesh.position.set(0, 0.011, 0);
    moduleGroup.add(mesh);
    consoleBtns.set(action, { mesh, mat, baseY: 0.011 });
    register(mesh, action, fullName, hotkey);
  };

  // Row 1 (Mid sloped deck): FLOODLIGHT | INTERCOM | EMERGENCY STEEL SHUTTER
  addConsoleButton('floodlight', -0.205, -0.002, 0.162, 0.056, 'FLOOD', '[F]', '#f59e0b', 0xffaa33, 'TOGGLE FLOODLIGHT', 'F');
  addConsoleButton('intercom', 0.0, -0.002, 0.162, 0.056, 'INTERCOM', '[E]', '#38bdf8', 0x38bdf8, 'QUESTION DRIVER (INTERCOM)', 'E');
  addConsoleButton('shutter', 0.205, -0.002, 0.162, 0.056, 'SHUTTER', '[SPACE]', '#ef4444', 0xff2b22, 'EMERGENCY STEEL SHUTTER', 'SPACE');

  // Hinged translucent crimson acrylic safety flip-cover guarding the [SPACE] SHUTTER switch!
  const shutterGuardPivot = new THREE.Group();
  shutterGuardPivot.position.set(0.205, 0.018, -0.036);
  consoleGroup.add(shutterGuardPivot);
  const guardLidMat = new THREE.MeshStandardMaterial({
    color: 0xe12d24,
    emissive: new THREE.Color(0x5a0806),
    emissiveIntensity: 0.28,
    roughness: 0.14,
    metalness: 0.10,
    transparent: true,
    opacity: 0.42,
  });
  const guardTop = new THREE.Mesh(new THREE.BoxGeometry(0.174, 0.004, 0.066), guardLidMat);
  guardTop.position.set(0, 0.014, 0.033);
  const guardSideL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.018, 0.066), guardLidMat);
  guardSideL.position.set(-0.085, 0.006, 0.033);
  const guardSideR = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.018, 0.066), guardLidMat);
  guardSideR.position.set(0.085, 0.006, 0.033);
  const guardHinge = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.178, 10), screwMat);
  guardHinge.rotation.z = Math.PI / 2;
  shutterGuardPivot.add(guardTop, guardSideL, guardSideR, guardHinge);

  // Row 2 (Lower sloped deck - primary lane disposition pads): APPROVE / OPEN GATE | DENY LANE
  addConsoleButton('approve', -0.132, 0.072, 0.236, 0.060, 'OPEN GATE', '[G]', '#22c55e', 0x22c55e, 'APPROVE & LIFT GATE', 'G');
  addConsoleButton('deny', 0.132, 0.072, 0.236, 0.060, 'DENY LANE', '[X]', '#f97316', 0xf97316, 'DENY & TURN BACK', 'X');

  // Physical Floodlight Heat Bar LED strip cleanly framed above [F] FLOOD
  const heatBarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.9, 0.35) });
  const heatBarMesh = new THREE.Mesh(new THREE.BoxGeometry(0.156, 0.007, 0.009), heatBarMat);
  heatBarMesh.position.set(-0.205, 0.008, -0.048);
  consoleGroup.add(heatBarMesh);

  // Live 6-segment 3D Intercom Audio VU LED Bar cleanly framed above [E] INTERCOM!
  const vuSegments: Array<{ mat: THREE.MeshBasicMaterial; threshold: number; color: [number, number, number] }> = [];
  const vuGeo = new THREE.BoxGeometry(0.020, 0.007, 0.009);
  for (let i = 0; i < 6; i++) {
    const color: [number, number, number] =
      i < 3 ? [0.22, 2.2, 1.05] : i < 5 ? [2.6, 1.55, 0.2] : [3.1, 0.25, 0.16];
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.06, 0.09, 0.08) });
    const seg = new THREE.Mesh(vuGeo, mat);
    seg.position.set(-0.0625 + i * 0.025, 0.008, -0.048);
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
  const EMPTY_NOTES: readonly string[] = [];
  let lastStickyKey = '__init__';
  let lastStickyNotesRef: readonly string[] | null = null;
  const redrawStickyNote = (notes: readonly string[]) => {
    if (notes === lastStickyNotesRef) return;
    const key = notes.join('|');
    if (key === lastStickyKey) {
      lastStickyNotesRef = notes;
      return;
    }
    lastStickyNotesRef = notes;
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
      ctx.fillText(uiText('[C] FULL MANUAL'), 18, 228);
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
      ctx.fillText(uiText('CLICK / [C] DETAILS', 'TAP FOR DETAILS'), 18, 240);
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
      emissiveMap: stickyTex,
      roughness: 0.86,
      metalness: 0.02,
      emissive: new THREE.Color(0xffeeb5),
      emissiveIntensity: 0.36,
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
  // 5. CLICKABLE TRANSIT PASS IN STAINLESS WINDOW RECEIVER SLOT + CLIPBOARD HITBOX
  // ===========================================================================
  const passCanvas = document.createElement('canvas');
  passCanvas.width = 512;
  passCanvas.height = 320;
  const pCtx = getCanvas2d(passCanvas);
  pCtx.fillStyle = '#ece3c8';
  pCtx.fillRect(0, 0, 512, 320);
  pCtx.fillStyle = '#18364a';
  pCtx.fillRect(0, 0, 512, 82);
  pCtx.fillStyle = '#f2c14e';
  pCtx.fillRect(0, 82, 512, 10);
  pCtx.strokeStyle = '#18364a';
  pCtx.lineWidth = 10;
  pCtx.strokeRect(8, 8, 496, 304);
  pCtx.fillStyle = '#f8f5ea';
  pCtx.font = '800 38px monospace';
  pCtx.textAlign = 'center';
  pCtx.fillText('ROUTE 1 PASS', 256, 54);
  pCtx.fillStyle = '#1b2833';
  pCtx.font = '900 44px monospace';
  pCtx.fillText('TRANSIT PASS', 256, 174);
  pCtx.fillStyle = '#c4581a';
  pCtx.fillRect(118, 210, 276, 62);
  pCtx.fillStyle = '#fff9ee';
  pCtx.font = '800 34px monospace';
  pCtx.fillText(uiText('CLICK [Q]', 'TAP'), 256, 253);
  const passTex = new THREE.CanvasTexture(passCanvas);
  passTex.colorSpace = THREE.SRGBColorSpace;
  passTex.anisotropy = 8;
  const passMat = new THREE.MeshStandardMaterial({
    map: passTex,
    emissiveMap: passTex,
    roughness: 0.42,
    metalness: 0.04,
    emissive: new THREE.Color(0xfff1cc),
    emissiveIntensity: 0.24,
  });
  const [px, py, pz] = manifest.anchors.passTrayPos;
  // Brushed stainless angled pass-receiver caddy + upright easel clip on window sill left of the gauge pod
  const caddyMat = new THREE.MeshStandardMaterial({ color: 0x7e8890, roughness: 0.28, metalness: 0.88 });
  const passCaddy = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.016, 0.115), caddyMat);
  passCaddy.position.set(px - 0.305, py + 0.008, pz + 0.075);
  passCaddy.rotation.set(0.14, 0.16, 0);
  const passClip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.055, 0.008), caddyMat);
  passClip.position.set(px - 0.308, py + 0.038, pz + 0.048);
  passClip.rotation.set(-0.26, 0.16, 0);
  group.add(passCaddy, passClip);

  const passCardMesh = new THREE.Mesh(new THREE.BoxGeometry(0.162, 0.008, 0.098), passMat);
  passCardMesh.position.set(px - 0.302, py + 0.072, pz + 0.068);
  passCardMesh.rotation.set(1.22, 0.16, 0);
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
  // 6. MACHINED REAR ELECTROMAGNETIC MAG-LOCK, DOOR SIGNAGE & INDUSTRIAL 240V FUSE BREAKER!
  // ===========================================================================
  group.add(createRearDoorSignage());
  const magLock = createMachinedMagLockAssembly();
  group.add(magLock.group);
  for (const m of magLock.hitMeshes) {
    register(m, 'deadbolt', 'ENGAGE REAR MAG-LOCK (TIMED)', 'L');
  }

  const [bx, by, bz] = manifest.anchors.fuseBoxPos;
  const breakerPos = new THREE.Vector3(bx - 0.14, by + 0.02, bz + 0.04);
  if (fuseBoxProp) {
    const fb = new THREE.Box3().setFromObject(fuseBoxProp);
    const fc = new THREE.Vector3();
    fb.getCenter(fc);
    // Hug the front -X face of the flipped utility_box_01 cabinet cleanly inside the TAB view!
    breakerPos.set(fb.min.x - 0.018, fc.y + 0.02, fc.z + 0.04);
  }
  const breakerFaultLight = new THREE.PointLight(0xff2218, 0, 3.8);
  const breakerAsm = createMachinedBreakerAssembly(breakerPos, breakerFaultLight);
  group.add(breakerAsm.group);
  for (const m of breakerAsm.hitMeshes) {
    register(m, 'breaker', 'HOLD TO RESET FUSE BREAKER', 'HOLD B');
  }

  const dynamicObjects: THREE.Object3D[] = [
    floodTarget,
    floodCone,
    shutterGuardPivot,
    heatBarMesh,
    ...[...consoleBtns.values()].map((b) => b.mesh),
    ...gaugeBinnacle.dynamicObjects,
    ...magLock.dynamicObjects,
    ...breakerAsm.dynamicObjects,
  ];

  return {
    group,
    interactables,
    dynamicObjects,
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
      backupBattery,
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
      redrawStickyNote(boloNotes ?? EMPTY_NOTES);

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

      // Live 3-dial analog instrument gauges + backlit console switch travel + hinged shutter guard!
      gaugeBinnacle.update({
        battery01: backupBattery / 100,
        floodHeat,
        deadboltHeat,
        breakerTripped,
      });

      const guardOpen = shutterClosed || hoveredAction === 'shutter' || breachActive;
      shutterGuardPivot.rotation.x = THREE.MathUtils.lerp(
        shutterGuardPivot.rotation.x,
        guardOpen ? -1.18 : 0.14,
        0.22,
      );

      for (const [act, btn] of consoleBtns) {
        const isHovered = hoveredAction === act;
        const pressed =
          (act === 'floodlight' && floodlightOn) ||
          (act === 'shutter' && shutterClosed) ||
          (act === 'approve' && gateOpen) ||
          (act === 'deny' && denyFlash > 0);
        btn.mesh.position.y = THREE.MathUtils.lerp(btn.mesh.position.y, btn.baseY - (pressed ? 0.006 : 0), 0.25);
        const baseGlow = breakerTripped ? 0.05 : pressed ? 0.92 : 0.28;
        btn.mat.emissiveIntensity = baseGlow + (isHovered ? 0.36 : 0);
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

      // Machined Rear Electromagnetic Mag-Lock & Industrial 240V Fuse Breaker Throw Lever!
      magLock.update({
        time,
        locked: rearDeadboltLocked,
        heat: deadboltHeat,
        overheated: deadboltOverheated,
        breakerTripped,
      });
      breakerAsm.update({
        time,
        breakerTripped,
        breakerResetProgress,
      });
    },
    dispose() {
      liveFeeds.dispose();
    },
  };
}
