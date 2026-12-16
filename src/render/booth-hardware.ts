import * as THREE from 'three';
import type { BoothManifest, CameraStation, CrtChannel } from '../sim/types.ts';
import { createSoftFogBeamMaterial } from './vehicle-headlights.ts';
import {
  LAYER_HIDE_IN_MIRROR,
  LAYER_MAIN,
  LAYER_MIRROR_ONLY,
  LAYER_THERMAL,
} from './vehicle-controller.ts';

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

export interface InteractiveTarget {
  mesh: THREE.Object3D;
  action: InteractAction;
  label: string;
  hotkey: string;
}

export interface BoothHardwareSystem {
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
    params: {
      channel: CrtChannel;
      station: CameraStation;
      breakerTripped: boolean;
      time: number;
      carX: number;
      carVisible: boolean;
      clockLabel: string;
      mirrorAnomalyActive: boolean;
      cabinFocusY: number;
      driverWindowLocalZ: number;
      driverLocalX: number;
      withBounceSuspended?: <T>(work: () => T) => T;
    },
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
    fluorFlicker: number;
    dispatchActive: boolean;
    hoveredAction: InteractAction | null;
  }) => void;
  dispose: () => void;
}

function makeButtonLabelTexture(text: string, sub: string, accent: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Weathered dark anodized 1980s industrial steel switch cap!
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#1c2124');
  grad.addColorStop(1, '#101315');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  // Recessed beveled metal border
  ctx.strokeStyle = '#333b40';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 120);
  // Illuminated jewel indicator bar along top edge of switch
  ctx.fillStyle = accent;
  ctx.fillRect(24, 16, 208, 12);
  // Crisp stenciled industrial legend
  ctx.fillStyle = fg;
  ctx.font = '800 32px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 66);
  ctx.font = '700 20px "Courier New", monospace';
  ctx.fillStyle = 'rgba(214,224,220,0.62)';
  ctx.fillText(sub, 128, 102);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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

  // ===========================================================================
  // 2. LIVE MULTI-FEED CRT MONITOR (Thermal FLIR + Rear Alley IR + Plate Cam!)
  // ===========================================================================
  const crtRT = new THREE.WebGLRenderTarget(320, 240, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });

  // Dedicated Live Cameras
  // CAM-01: Overhead Canopy Thermal FLIR Cam looking down into stopped car cab & backseat!
  const thermalCam = new THREE.PerspectiveCamera(48, 4 / 3, 0.2, 24);
  thermalCam.position.set(0.45, 3.85, manifest.anchors.laneZ + 0.85);
  thermalCam.lookAt(0.35, 0.65, manifest.anchors.laneZ - 0.15);
  thermalCam.layers.set(LAYER_THERMAL);

  // CAM-02: Rear Alley IR Night-Vision CCTV monitoring Booth 9 Rear Steel Door & Pine Line!
  const rearCam = new THREE.PerspectiveCamera(64, 4 / 3, 0.2, 28);
  rearCam.position.set(1.75, 2.68, 1.52);
  rearCam.lookAt(0.15, 0.85, 4.4);
  rearCam.layers.enable(LAYER_MAIN);
  rearCam.layers.enable(LAYER_HIDE_IN_MIRROR);

  // CAM-03: Tight Front License Plate & Approach Inspection Cam mounted on Gate Bollard!
  const approachCam = new THREE.PerspectiveCamera(24, 4 / 3, 0.2, 48);
  approachCam.position.set(-3.65, 0.64, manifest.anchors.laneZ + 0.16);
  approachCam.lookAt(0.35, 0.56, manifest.anchors.laneZ);
  approachCam.layers.enable(LAYER_MAIN);
  approachCam.layers.enable(LAYER_HIDE_IN_MIRROR);

  // Dynamic Diegetic CRT On-Screen HUD Canvas (REC dot, CAM title, clock, FLIR temperature scale, NO SIGNAL!)
  const crtHudCanvas = document.createElement('canvas');
  crtHudCanvas.width = 320;
  crtHudCanvas.height = 240;
  const crtHudCtx = crtHudCanvas.getContext('2d')!;
  const crtHudTex = new THREE.CanvasTexture(crtHudCanvas);
  crtHudTex.colorSpace = THREE.SRGBColorSpace;
  let lastCrtHudKey = '';

  const redrawCrtHud = (channel: CrtChannel, clockLabel: string, breakerTripped: boolean, recOn: boolean) => {
    const key = `${channel}|${clockLabel}|${breakerTripped ? 1 : 0}|${recOn ? 1 : 0}`;
    if (key === lastCrtHudKey) return;
    lastCrtHudKey = key;
    const ctx = crtHudCtx;
    ctx.clearRect(0, 0, 320, 240);

    if (breakerTripped) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fillRect(52, 92, 216, 56);
      ctx.strokeStyle = 'rgba(255, 68, 56, 0.9)';
      ctx.lineWidth = 2;
      ctx.strokeRect(52, 92, 216, 56);
      ctx.fillStyle = '#ff5448';
      ctx.font = '800 22px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO SIGNAL', 160, 118);
      ctx.font = '700 12px "Courier New", monospace';
      ctx.fillStyle = '#f5d0cc';
      ctx.fillText('RESET BREAKER [TAB]', 160, 138);
      crtHudTex.needsUpdate = true;
      return;
    }

    // Top-left REC indicator & camera label
    if (recOn) {
      ctx.fillStyle = '#ff3329';
      ctx.beginPath();
      ctx.arc(22, 22, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = channel === 'rear' ? '#8cffb0' : '#f2f7f4';
    ctx.font = '800 13px "Courier New", monospace';
    ctx.textAlign = 'left';
    const tag = channel === 'thermal' ? 'CAM-01 FLIR' : channel === 'rear' ? 'CAM-02 REAR IR' : 'CAM-03 PLATE';
    ctx.fillText(tag, 34, 26);

    // Top-right timestamp
    ctx.textAlign = 'right';
    ctx.fillText(clockLabel, 304, 26);

    // Corner framing ticks
    ctx.strokeStyle = 'rgba(235, 245, 240, 0.55)';
    ctx.lineWidth = 2;
    const m = 12;
    const l = 14;
    ctx.beginPath();
    ctx.moveTo(m, m + l); ctx.lineTo(m, m); ctx.lineTo(m + l, m);
    ctx.moveTo(320 - m - l, m); ctx.lineTo(320 - m, m); ctx.lineTo(320 - m, m + l);
    ctx.moveTo(m, 240 - m - l); ctx.lineTo(m, 240 - m); ctx.lineTo(m + l, 240 - m);
    ctx.moveTo(320 - m - l, 240 - m); ctx.lineTo(320 - m, 240 - m); ctx.lineTo(320 - m, 240 - m - l);
    ctx.stroke();

    // Authentic Ironbow temperature scale bar on FLIR Thermal mode!
    if (channel === 'thermal') {
      const gx = 294;
      const grad = ctx.createLinearGradient(0, 52, 0, 194);
      grad.addColorStop(0.0, '#ffffff');
      grad.addColorStop(0.22, '#fff09c');
      grad.addColorStop(0.50, '#fa8610');
      grad.addColorStop(0.75, '#a81845');
      grad.addColorStop(1.0, '#0c0e3a');
      ctx.fillStyle = grad;
      ctx.fillRect(gx, 52, 10, 142);
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1;
      ctx.strokeRect(gx, 52, 10, 142);
      ctx.fillStyle = '#fff5cc';
      ctx.font = '700 10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText('42C', 290, 60);
      ctx.fillText('12C', 290, 193);
    }

    crtHudTex.needsUpdate = true;
  };

  // Custom CRT Phosphor Display Shader (Scanlines + Curvature + Mode Grading + Diegetic HUD + Blackout Snow!)
  const crtScreenMat = new THREE.ShaderMaterial({
    uniforms: {
      tFeed: { value: crtRT.texture },
      tHud: { value: crtHudTex },
      uTime: { value: 0 },
      uMode: { value: 0 }, // 0=thermal, 1=rear IR, 2=approach cam
      uStatic: { value: 0 }, // 0..1 snow static when breaker tripped or glitching
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tFeed;
      uniform sampler2D tHud;
      uniform float uTime;
      uniform float uMode;
      uniform float uStatic;
      varying vec2 vUv;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        // Subtle barrel CRT curvature
        vec2 cUv = vUv * 2.0 - 1.0;
        cUv *= 1.0 + dot(cUv, cUv) * 0.065;
        vec2 uv = cUv * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
          gl_FragColor = vec4(0.01, 0.015, 0.015, 1.0);
          return;
        }

        vec3 col = texture2D(tFeed, uv).rgb;

        if (uMode > 0.5 && uMode < 1.5) {
          // CAM-02 Rear Alley Monochrome Green-IR Night Vision!
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          l = pow(clamp(l * 2.7 + 0.05, 0.0, 1.0), 0.78);
          col = vec3(l * 0.42, l * 1.18, l * 0.58);
        } else if (uMode >= 1.5) {
          // CAM-03 Approach & License Plate High-Contrast Security Cam!
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(l), col, 0.42) * 1.55 + vec3(0.02, 0.04, 0.05);
        } else {
          // CAM-01 FLIR Thermal boost + crisp reticle!
          col = pow(max(col, vec3(0.0)), vec3(0.92)) * 1.18;
          vec2 d = abs(uv - 0.5);
          float crossH = step(d.y, 0.005) * step(0.02, d.x) * step(d.x, 0.09);
          float crossV = step(d.x, 0.005) * step(0.02, d.y) * step(d.y, 0.11);
          col = mix(col, vec3(0.95, 1.0, 0.95), max(crossH, crossV) * 0.72);
        }

        // Authentic CRT scanlines + horizontal rolling hum bar
        float scan = 0.85 + 0.15 * sin(uv.y * 240.0 * 3.14159);
        float hum = 0.94 + 0.06 * sin(uv.y * 6.0 - uTime * 3.2);
        col *= scan * hum;

        // Analog snow & static interference during breaker trips or anomalies
        float snow = hash12(floor(uv * vec2(160.0, 120.0)) + floor(uTime * 30.0) * 17.3);
        col = mix(col, vec3(snow * 0.85, snow * 0.92, snow * 0.88), clamp(uStatic + 0.05, 0.0, 0.92));

        // Composite diegetic phosphor CRT HUD graphics on top!
        vec4 hud = texture2D(tHud, uv);
        col = mix(col, hud.rgb * 1.15, hud.a * 0.92);

        // Corner CRT bezel vignette
        float vig = smoothstep(1.40, 0.45, length(cUv));
        col *= vig;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  // Fit Live CRT Screen Mesh 100% flush onto the actual +Z front bezel of Poly Haven television_02!
  const crtGroup = new THREE.Group();
  // Exact front-bezel measurements from booth_world.glb:
  // Prop_CRTMonitor front glass spans X: 0.605..0.878, Y: 1.028..1.228, Z apex = -0.268 facing +Z (yaw = 0)!
  crtGroup.position.set(0.742, 1.128, -0.265);
  crtGroup.rotation.y = 0.0;

  // Curved pillowed CRT glass geometry matching television_02 convex tube with zero clipping!
  const crtGeo = new THREE.PlaneGeometry(0.256, 0.188, 12, 10);
  const posAttr = crtGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const ux = posAttr.getX(i) / 0.128;
    const uy = posAttr.getY(i) / 0.094;
    const bulge = Math.max(0, 1.0 - (ux * ux * 0.55 + uy * uy * 0.55)) * 0.014;
    posAttr.setZ(i, bulge);
  }
  crtGeo.computeVertexNormals();

  // Slim matte-black CRT shadow bezel frame sealing the screen edges cleanly
  const bezelFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.270, 0.202, 0.010),
    new THREE.MeshStandardMaterial({ color: 0x0b0e10, roughness: 0.65, metalness: 0.2 }),
  );
  bezelFrame.position.set(0, 0, -0.005);
  crtGroup.add(bezelFrame);

  const crtScreenMesh = new THREE.Mesh(crtGeo, crtScreenMat);
  crtScreenMesh.position.set(0.0, 0.0, 0.002);
  crtGroup.add(crtScreenMesh);

  // Sleek dark anodized steel CCTV Switcher Strip tucked neatly beneath CRT bezel!
  const switcherBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.258, 0.036, 0.026),
    new THREE.MeshStandardMaterial({ color: 0x0e1114, roughness: 0.48, metalness: 0.72 }),
  );
  switcherBar.position.set(0.0, -0.196, 0.008);
  crtGroup.add(switcherBar);

  const crtBtnDefs: Array<{ action: InteractAction; x: number; text: string; key: string; col: string }> = [
    { action: 'cam_thermal', x: -0.082, text: 'FLIR', key: '1', col: '#f59e0b' },
    { action: 'cam_rear', x: 0.0, text: 'REAR', key: '2', col: '#22c55e' },
    { action: 'cam_approach', x: 0.082, text: 'PLATE', key: '3', col: '#38bdf8' },
  ];
  const crtButtonMeshes = new Map<InteractAction, THREE.Mesh>();
  for (const b of crtBtnDefs) {
    const mat = new THREE.MeshStandardMaterial({
      map: makeButtonLabelTexture(b.text, `[${b.key}]`, b.col, '#d8e2dc'),
      emissive: new THREE.Color(b.col),
      emissiveIntensity: 0.08,
      roughness: 0.46,
      metalness: 0.62,
    });
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.028, 0.016), mat);
    m.position.set(b.x, -0.196, 0.018);
    crtGroup.add(m);
    crtButtonMeshes.set(b.action, m);
    register(m, b.action, `CRT ${b.text} CAM`, b.key);
  }
  group.add(crtGroup);

  // ===========================================================================
  // 3. LIVE EXTERIOR CONVEX INSPECTION MIRROR (Reveals Layer 2 Mirror-Only Anomalies!)
  // ===========================================================================
  const mirrorRT = new THREE.WebGLRenderTarget(256, 256, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });
  const mirrorCam = new THREE.PerspectiveCamera(56, 1.0, 0.15, 22);
  const mx = 0.90;
  const my = 1.66;
  const mz = -1.36;
  mirrorCam.position.set(mx, my, mz);
  mirrorCam.lookAt(0.22, 1.08, manifest.anchors.laneZ + 0.12);

  const mirrorShaderMat = new THREE.ShaderMaterial({
    uniforms: {
      tMirror: { value: mirrorRT.texture },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tMirror;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        // Authentic spherical convex mirror barrel distortion + horizontal mirror flip!
        vec2 warped = p * (0.76 + 0.28 * r2);
        vec2 uv = vec2(1.0 - (warped.x * 0.5 + 0.5), warped.y * 0.5 + 0.5);
        vec3 col = texture2D(tMirror, clamp(uv, 0.01, 0.99)).rgb;
        // Slight metallic silvered mirror tint & wet edge rim
        col = col * vec3(0.92, 0.96, 1.04) * 1.45 + vec3(0.03, 0.04, 0.05);
        float rim = smoothstep(0.76, 0.99, sqrt(r2));
        col = mix(col, vec3(0.28, 0.34, 0.38), rim * 0.55);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mirrorHousing = new THREE.Group();
  mirrorHousing.position.set(mx, my, mz);
  // Angle dish cleanly toward player eye so it's readable right outside the front-right glass!
  mirrorHousing.lookAt(0.0, 1.44, 0.50);

  const mirrorRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.19, 0.018, 12, 28),
    new THREE.MeshStandardMaterial({ color: 0x1d2124, roughness: 0.35, metalness: 0.8 }),
  );
  const mirrorBack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.195, 0.16, 0.045, 24),
    new THREE.MeshStandardMaterial({ color: 0x16191c, roughness: 0.55, metalness: 0.65 }),
  );
  mirrorBack.rotation.x = Math.PI / 2;
  mirrorBack.position.z = -0.025;
  const mirrorGlass = new THREE.Mesh(new THREE.CircleGeometry(0.184, 28), mirrorShaderMat);
  mirrorGlass.position.z = 0.006;
  mirrorHousing.add(mirrorRim, mirrorBack, mirrorGlass);
  group.add(mirrorHousing);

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
  const clipPaperCtx = clipPaperCanvas.getContext('2d')!;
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

  let frameTicker = 0;
  // Pre-allocated background color for FLIR thermal pass (zero per-frame GC allocation!)
  const thermalBgColor = new THREE.Color(0x030414);

  return {
    group,
    interactables,
    floodSpot,
    floodCone,
    deskLampLight,
    crtBounceLight,
    warmupFeeds(renderer, mainScene, withBounceSuspended) {
      const prevBg = mainScene.background;
      const prevFog = mainScene.fog;
      const prevTarget = renderer.getRenderTarget();
      // Pre-compile & warm all 3 CRT channels + Exterior Convex Mirror once at boot!
      renderer.setRenderTarget(crtRT);
      const renderThermal = () => {
        mainScene.background = thermalBgColor;
        mainScene.fog = null;
        renderer.render(mainScene, thermalCam);
      };
      if (withBounceSuspended) withBounceSuspended(renderThermal);
      else renderThermal();
      mainScene.background = prevBg;
      mainScene.fog = prevFog;

      renderer.render(mainScene, rearCam);
      renderer.render(mainScene, approachCam);

      mirrorHousing.visible = false;
      renderer.setRenderTarget(mirrorRT);
      mirrorCam.layers.disableAll();
      mirrorCam.layers.enable(LAYER_MAIN);
      mirrorCam.layers.enable(LAYER_HIDE_IN_MIRROR);
      renderer.render(mainScene, mirrorCam);
      mirrorCam.layers.disable(LAYER_HIDE_IN_MIRROR);
      mirrorCam.layers.enable(LAYER_MIRROR_ONLY);
      renderer.render(mainScene, mirrorCam);
      mirrorHousing.visible = true;
      renderer.setRenderTarget(prevTarget);
    },
    renderLiveFeeds(
      renderer,
      mainScene,
      {
        channel,
        station,
        breakerTripped,
        time,
        carX,
        carVisible,
        clockLabel,
        mirrorAnomalyActive,
        cabinFocusY,
        driverWindowLocalZ,
        driverLocalX,
        withBounceSuspended,
      },
    ) {
      frameTicker++;
      crtScreenMat.uniforms.uTime.value = time;
      crtScreenMat.uniforms.uMode.value = channel === 'thermal' ? 0 : channel === 'rear' ? 1 : 2;
      crtScreenMat.uniforms.uStatic.value = breakerTripped ? 0.90 : 0.0;
      mirrorShaderMat.uniforms.uTime.value = time;
      redrawCrtHud(channel, clockLabel, breakerTripped, Math.floor(time * 2) % 2 === 0);

      // Aim Floodlight & Mirror dynamically at the US LEFT driver cabin window (+driverLocalX -> Booth 9 side)!
      // Remember car rotates -PI/2 around Y -> local +Z points along -X, local +X points along +Z!
      const driverWorldX = carX - driverWindowLocalZ;
      const driverWorldZ = manifest.anchors.laneZ + driverLocalX;
      floodTarget.position.set(THREE.MathUtils.clamp(driverWorldX + 0.38, -0.8, 1.35), cabinFocusY - 0.10, driverWorldZ - 0.26);
      floodCone.lookAt(floodTarget.position);
      floodCone.rotateX(Math.PI / 2);

      const prevBg = mainScene.background;
      const prevFog = mainScene.fog;
      const prevTarget = renderer.getRenderTarget();

      // Skip CRT feed render only when power is out or player is turned 180 deg away facing rear door
      if (!breakerTripped && station !== 'rear' && frameTicker % 2 === 0) {
        renderer.setRenderTarget(crtRT);
        if (channel === 'thermal') {
          const doThermal = () => {
            mainScene.background = thermalBgColor;
            mainScene.fog = null;
            const lookX = carVisible ? THREE.MathUtils.clamp(carX, -6, 8) : 0.35;
            thermalCam.position.set(lookX + 0.25, 4.15, manifest.anchors.laneZ + 0.95);
            thermalCam.lookAt(lookX, 0.65, manifest.anchors.laneZ - 0.05);
            renderer.render(mainScene, thermalCam);
          };
          if (withBounceSuspended) withBounceSuspended(doThermal);
          else doThermal();
        } else if (channel === 'rear') {
          renderer.render(mainScene, rearCam);
        } else {
          const plateLookX = carVisible ? THREE.MathUtils.clamp(carX - 2.45, -2.8, 14.0) : 4.0;
          approachCam.position.set(Math.min(-3.65, plateLookX - 1.55), 0.58, manifest.anchors.laneZ + 0.12);
          approachCam.lookAt(plateLookX, 0.48, manifest.anchors.laneZ);
          renderer.render(mainScene, approachCam);
        }
        mainScene.background = prevBg;
        mainScene.fog = prevFog;
      }

      // Skip exterior front mirror render when looking straight at rear steel door
      if (station !== 'rear' && frameTicker % 2 === 1) {
        mirrorCam.position.set(mx, Math.max(my, cabinFocusY + 0.22), mz);
        mirrorCam.lookAt(
          carVisible ? THREE.MathUtils.clamp(driverWorldX, -1.4, 1.4) : 0.25,
          cabinFocusY,
          driverWorldZ,
        );
        mirrorCam.layers.disableAll();
        mirrorCam.layers.enable(LAYER_MAIN);
        if (mirrorAnomalyActive) {
          mirrorCam.layers.enable(LAYER_MIRROR_ONLY);
        } else {
          mirrorCam.layers.enable(LAYER_HIDE_IN_MIRROR);
        }
        mirrorHousing.visible = false;
        renderer.setRenderTarget(mirrorRT);
        renderer.render(mainScene, mirrorCam);
        mirrorHousing.visible = true;
      }

      renderer.setRenderTarget(prevTarget);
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
      fluorFlicker,
      dispatchActive,
      hoveredAction,
    }) {
      redrawClipPaper(boloCount);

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
      crtRT.dispose();
      mirrorRT.dispose();
    },
  };
}
