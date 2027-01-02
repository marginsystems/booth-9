import * as THREE from 'three';
import type { BoothManifest, CameraStation, CrtChannel } from '../sim/types.ts';
import { uiText } from '../ui/key-hints.ts';
import { getCanvas2d } from './canvas-utils.ts';
import { LOOK, PHONE } from './device-look.ts';
import {
  LAYER_HIDE_IN_MIRROR,
  LAYER_MAIN,
  LAYER_MIRROR_ONLY,
  LAYER_THERMAL,
} from './vehicle-specs.ts';

export type CrtButtonAction = 'cam_thermal' | 'cam_rear' | 'cam_approach';

export interface LiveFeedsRenderParams {
  camera: THREE.Camera;
  channel: CrtChannel;
  station: CameraStation;
  breakerTripped: boolean;
  shutterPos?: number;
  time: number;
  carX: number;
  carVisible: boolean;
  clockLabel: string;
  mirrorAnomalyActive: boolean;
  cabinFocusY: number;
  driverWindowLocalZ: number;
  driverLocalX: number;
  withBounceSuspended?: <T>(work: () => T) => T;
}

export interface BoothLiveFeedsSystem {
  crtGroup: THREE.Group;
  mirrorHousing: THREE.Group;
  crtButtonMeshes: Map<CrtButtonAction, THREE.Mesh>;
  warmupFeeds: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    withBounceSuspended?: <T>(work: () => T) => T,
  ) => void;
  renderLiveFeeds: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    params: LiveFeedsRenderParams,
  ) => { driverWorldX: number; driverWorldZ: number };
  dispose: () => void;
}

export function makeButtonLabelTexture(text: string, sub: string, accent: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = getCanvas2d(c);

  // Sculpted backlit industrial acrylic lens cap base gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#272e34');
  grad.addColorStop(0.18, '#1a2025');
  grad.addColorStop(0.84, '#111519');
  grad.addColorStop(1, '#090c0e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Inner machined chamfer bevel highlight
  ctx.strokeStyle = 'rgba(220, 232, 238, 0.22)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 236);
  ctx.strokeStyle = '#07090b';
  ctx.lineWidth = 10;
  ctx.strokeRect(4, 4, 504, 248);

  // Glowing top LED diffuser light-pipe bar with soft bloom halo
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = 22;
  ctx.fillStyle = accent;
  ctx.fillRect(42, 26, 428, 22);
  ctx.restore();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.fillRect(48, 29, 416, 6);

  // Subtle translucent acrylic radial backlight pool behind legend
  const pool = ctx.createRadialGradient(256, 134, 18, 256, 134, 210);
  pool.addColorStop(0, `${accent}30`);
  pool.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = pool;
  ctx.fillRect(16, 52, 480, 184);

  // High-contrast engraved legend text
  ctx.fillStyle = fg;
  ctx.font = '900 58px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 128);

  // Crisp framed hotkey badge along lower deck (blank on touch screens)
  if (sub) {
    const badgeW = Math.max(138, sub.length * 24 + 44);
    const bx = 256 - badgeW * 0.5;
    ctx.fillStyle = 'rgba(8, 11, 14, 0.82)';
    ctx.fillRect(bx, 174, badgeW, 46);
    ctx.strokeStyle = `${accent}cc`;
    ctx.lineWidth = 3;
    ctx.strokeRect(bx, 174, badgeW, 46);
    ctx.font = '800 30px "Courier New", monospace';
    ctx.fillStyle = accent;
    ctx.fillText(sub, 256, 198);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createBoothLiveFeeds(
  manifest: BoothManifest,
  registerButton: (mesh: THREE.Object3D, action: CrtButtonAction, label: string, hotkey: string) => void,
): BoothLiveFeedsSystem {
  // A shader is finished per kind of picture it draws into: on phones these are the kind the game itself draws into
  const type = PHONE ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const crtRT = new THREE.WebGLRenderTarget(320, 240, {
    type,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });

  const thermalCam = new THREE.PerspectiveCamera(48, 4 / 3, 0.2, 24);
  thermalCam.position.set(0.45, 3.85, manifest.anchors.laneZ + 0.85);
  thermalCam.lookAt(0.35, 0.65, manifest.anchors.laneZ - 0.15);
  thermalCam.layers.set(LAYER_THERMAL);

  const rearCam = new THREE.PerspectiveCamera(64, 4 / 3, 0.2, 28);
  rearCam.position.set(1.75, 2.68, 1.52);
  rearCam.lookAt(0.15, 0.85, 4.4);
  rearCam.layers.enable(LAYER_MAIN);
  rearCam.layers.enable(LAYER_HIDE_IN_MIRROR);

  const approachCam = new THREE.PerspectiveCamera(24, 4 / 3, 0.2, 48);
  approachCam.position.set(-3.65, 0.64, manifest.anchors.laneZ + 0.16);
  approachCam.lookAt(0.35, 0.56, manifest.anchors.laneZ);
  approachCam.layers.enable(LAYER_MAIN);
  approachCam.layers.enable(LAYER_HIDE_IN_MIRROR);

  const crtHudCanvas = document.createElement('canvas');
  crtHudCanvas.width = 320;
  crtHudCanvas.height = 240;
  const crtHudCtx = getCanvas2d(crtHudCanvas);
  const crtHudTex = new THREE.CanvasTexture(crtHudCanvas);
  crtHudTex.colorSpace = THREE.SRGBColorSpace;
  crtHudTex.generateMipmaps = false;
  crtHudTex.minFilter = THREE.LinearFilter;
  crtHudTex.magFilter = THREE.LinearFilter;
  let lastCrtHudKey = '';

  const redrawCrtHud = (channel: CrtChannel, clockLabel: string, breakerTripped: boolean) => {
    const key = `${channel}|${clockLabel}|${breakerTripped ? 1 : 0}`;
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
      ctx.fillText(uiText('RESET BREAKER [TAB]'), 160, 138);
      crtHudTex.needsUpdate = true;
      return;
    }

    ctx.fillStyle = channel === 'rear' ? '#8cffb0' : '#f2f7f4';
    ctx.font = '800 13px "Courier New", monospace';
    ctx.textAlign = 'left';
    const tag = channel === 'thermal' ? 'CAM-01 FLIR' : channel === 'rear' ? 'CAM-02 REAR IR' : 'CAM-03 PLATE';
    ctx.fillText(tag, 34, 26);

    ctx.textAlign = 'right';
    ctx.fillText(clockLabel, 304, 26);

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

  const crtScreenMat = new THREE.ShaderMaterial({
    uniforms: {
      tFeed: { value: crtRT.texture },
      tHud: { value: crtHudTex },
      uTime: { value: 0 },
      uMode: { value: 0 },
      uStatic: { value: 0 },
      uRecEnabled: { value: 1 },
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
      uniform float uRecEnabled;
      varying vec2 vUv;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        vec2 cUv = vUv * 2.0 - 1.0;
        cUv *= 1.0 + dot(cUv, cUv) * 0.065;
        vec2 uv = cUv * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
          gl_FragColor = vec4(0.01, 0.015, 0.015, 1.0);
          return;
        }

        vec3 col = clamp(texture2D(tFeed, uv).rgb, 0.0, 1.0);

        if (uMode > 0.5 && uMode < 1.5) {
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          l = pow(clamp(l * 2.7 + 0.05, 0.0, 1.0), 0.78);
          col = vec3(l * 0.42, l * 1.18, l * 0.58);
        } else if (uMode >= 1.5) {
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(l), col, 0.42) * 1.55 + vec3(0.02, 0.04, 0.05);
        } else {
          col = pow(max(col, vec3(0.0)), vec3(0.92)) * 1.18;
          vec2 d = abs(uv - 0.5);
          float crossH = step(d.y, 0.005) * step(0.02, d.x) * step(d.x, 0.09);
          float crossV = step(d.x, 0.005) * step(0.02, d.y) * step(d.y, 0.11);
          col = mix(col, vec3(0.95, 1.0, 0.95), max(crossH, crossV) * 0.72);
        }

        float scan = 0.85 + 0.15 * sin(uv.y * 240.0 * 3.14159);
        float hum = 0.94 + 0.06 * sin(uv.y * 6.0 - uTime * 3.2);
        col *= scan * hum;

        float snow = hash12(floor(uv * vec2(160.0, 120.0)) + floor(uTime * 30.0) * 17.3);
        col = mix(col, vec3(snow * 0.85, snow * 0.92, snow * 0.88), clamp(uStatic + 0.05, 0.0, 0.92));

        vec4 hud = texture2D(tHud, uv);
        col = mix(col, hud.rgb * 1.15, hud.a * 0.92);

        // Render blinking red REC indicator directly in GLSL to avoid 2 Hz CanvasTexture uploads
        vec2 hudPx = vec2(uv.x * 320.0, (1.0 - uv.y) * 240.0);
        float recBlink = 1.0 - step(1.0, mod(floor(uTime * 2.0), 2.0));
        float recAlpha = (1.0 - smoothstep(4.2, 5.2, length(hudPx - vec2(22.0, 22.0)))) * recBlink * uRecEnabled;
        col = mix(col, vec3(1.0, 0.033, 0.022) * 1.15, recAlpha * 0.92);

        float vig = smoothstep(1.40, 0.45, length(cUv));
        col *= vig;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const crtGroup = new THREE.Group();
  crtGroup.position.set(0.742, 1.128, -0.265);
  crtGroup.rotation.y = 0.0;

  const crtGeo = new THREE.PlaneGeometry(0.256, 0.188, 12, 10);
  const posAttr = crtGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const ux = posAttr.getX(i) / 0.128;
    const uy = posAttr.getY(i) / 0.094;
    const bulge = Math.max(0, 1.0 - (ux * ux * 0.55 + uy * uy * 0.55)) * 0.014;
    posAttr.setZ(i, bulge);
  }
  crtGeo.computeVertexNormals();

  const bezelFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.270, 0.202, 0.010),
    new THREE.MeshStandardMaterial({ color: 0x0b0e10, roughness: 0.65, metalness: 0.2 }),
  );
  bezelFrame.position.set(0, 0, -0.005);
  crtGroup.add(bezelFrame);

  const crtScreenMesh = new THREE.Mesh(crtGeo, crtScreenMat);
  crtScreenMesh.position.set(0.0, 0.0, 0.002);
  crtGroup.add(crtScreenMesh);

  const switcherBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.258, 0.036, 0.026),
    new THREE.MeshStandardMaterial({ color: 0x0e1114, roughness: 0.48, metalness: 0.72 }),
  );
  switcherBar.position.set(0.0, -0.196, 0.008);
  crtGroup.add(switcherBar);

  const crtBtnDefs: Array<{ action: CrtButtonAction; x: number; text: string; key: string; col: string }> = [
    { action: 'cam_thermal', x: -0.082, text: 'FLIR', key: '1', col: '#f59e0b' },
    { action: 'cam_rear', x: 0.0, text: 'REAR', key: '2', col: '#22c55e' },
    { action: 'cam_approach', x: 0.082, text: 'PLATE', key: '3', col: '#38bdf8' },
  ];
  const crtButtonMeshes = new Map<CrtButtonAction, THREE.Mesh>();
  for (const b of crtBtnDefs) {
    const mat = new THREE.MeshStandardMaterial({
      map: makeButtonLabelTexture(b.text, uiText(`[${b.key}]`), b.col, '#d8e2dc'),
      emissive: new THREE.Color(b.col),
      emissiveIntensity: 0.08,
      roughness: 0.46,
      metalness: 0.62,
    });
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.028, 0.016), mat);
    m.position.set(b.x, -0.196, 0.018);
    crtGroup.add(m);
    crtButtonMeshes.set(b.action, m);
    registerButton(m, b.action, `CRT ${b.text} CAM`, b.key);
  }

  const mirrorRT = new THREE.WebGLRenderTarget(256, 256, {
    type,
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
        vec2 warped = p * (0.76 + 0.28 * r2);
        vec2 uv = vec2(1.0 - (warped.x * 0.5 + 0.5), warped.y * 0.5 + 0.5);
        vec3 col = clamp(texture2D(tMirror, clamp(uv, 0.01, 0.99)).rgb, 0.0, 1.0);
        col = col * vec3(0.92, 0.96, 1.04) * 1.45 + vec3(0.03, 0.04, 0.05);
        float rim = smoothstep(0.76, 0.99, sqrt(r2));
        col = mix(col, vec3(0.28, 0.34, 0.38), rim * 0.55);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mirrorHousing = new THREE.Group();
  mirrorHousing.position.set(mx, my, mz);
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

  const thermalBgColor = new THREE.Color(0x030414);
  let frameTicker = 0;

  const view = new THREE.Frustum();
  const viewMatrix = new THREE.Matrix4();
  /** Each screen is the whole scene drawn once more, so a phone leaves out the one that is out of view. */
  const isSeen = (screen: THREE.Mesh, camera: THREE.Camera) =>
    !PHONE ||
    view
      .setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
      .intersectsObject(screen);

  /** The heat camera sees through the fog. Fog of density 0 looks like no fog, and needs no second set of shaders. */
  const renderHeat = (renderer: THREE.WebGLRenderer, mainScene: THREE.Scene) => {
    const { background, fog } = mainScene;
    const density = fog instanceof THREE.FogExp2 ? fog.density : 0;
    mainScene.background = thermalBgColor;
    if (fog instanceof THREE.FogExp2) fog.density = 0;
    renderer.render(mainScene, thermalCam);
    mainScene.background = background;
    if (fog instanceof THREE.FogExp2) fog.density = density;
  };

  return {
    crtGroup,
    mirrorHousing,
    crtButtonMeshes,
    warmupFeeds(renderer, mainScene, withBounceSuspended) {
      const prevTarget = renderer.getRenderTarget();

      renderer.setRenderTarget(crtRT);
      const renderThermal = () => renderHeat(renderer, mainScene);
      if (withBounceSuspended) withBounceSuspended(renderThermal);
      else renderThermal();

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
    renderLiveFeeds(renderer, mainScene, params) {
      const {
        camera,
        channel,
        station,
        breakerTripped,
        shutterPos = 0,
        time,
        carX,
        carVisible,
        clockLabel,
        mirrorAnomalyActive,
        cabinFocusY,
        driverWindowLocalZ,
        driverLocalX,
        withBounceSuspended,
      } = params;
      frameTicker++;
      crtScreenMat.uniforms.uTime.value = time;
      crtScreenMat.uniforms.uMode.value = channel === 'thermal' ? 0 : channel === 'rear' ? 1 : 2;
      crtScreenMat.uniforms.uStatic.value = breakerTripped ? 0.90 : 0.0;
      crtScreenMat.uniforms.uRecEnabled.value = breakerTripped ? 0.0 : 1.0;
      mirrorShaderMat.uniforms.uTime.value = time;
      redrawCrtHud(channel, clockLabel, breakerTripped);

      const driverWorldX = carX - driverWindowLocalZ;
      const driverWorldZ = manifest.anchors.laneZ + driverLocalX;

      const prevTarget = renderer.getRenderTarget();

      if (!breakerTripped && station !== 'rear' && frameTicker % LOOK.feedEvery === 0 && isSeen(crtScreenMesh, camera)) {
        renderer.setRenderTarget(crtRT);
        if (channel === 'thermal') {
          const doThermal = () => {
            const lookX = carVisible ? THREE.MathUtils.clamp(carX, -6, 8) : 0.35;
            thermalCam.position.set(lookX + 0.25, 4.15, manifest.anchors.laneZ + 0.95);
            thermalCam.lookAt(lookX, 0.65, manifest.anchors.laneZ - 0.05);
            renderHeat(renderer, mainScene);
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
      }

      if (
        station !== 'rear' &&
        shutterPos < 0.99 &&
        frameTicker % LOOK.feedEvery === LOOK.feedEvery / 2 &&
        isSeen(mirrorGlass, camera)
      ) {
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
      return { driverWorldX, driverWorldZ };
    },
    dispose() {
      crtRT.dispose();
      mirrorRT.dispose();
      crtHudTex.dispose();
    },
  };
}
