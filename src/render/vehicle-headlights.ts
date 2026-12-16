import * as THREE from 'three';
import { getCanvas2d } from './canvas-utils.ts';

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = getCanvas2d(canvas);
  return { canvas, ctx };
}

/** Soft dark elliptical underbody contact shadow grounding every vehicle onto wet black asphalt. */
function createContactShadowTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 256);
  ctx.save();
  ctx.translate(64, 128);
  ctx.scale(0.5, 1.0);
  const grad = ctx.createRadialGradient(0, 0, 22, 0, 0, 122);
  grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.92)');
  grad.addColorStop(0.54, 'rgba(0, 0, 0, 0.68)');
  grad.addColorStop(0.82, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(-128, -128, 256, 256);
  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

/** Feathered twin overlapping halogen headlight beam throw across wet coastal asphalt. */
function createHeadlightBeamTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const { canvas, ctx } = makeCanvas(w, h);
  for (const cx of [0.35, 0.65]) {
    ctx.save();
    ctx.translate(w * cx, h * 0.97);
    ctx.scale(0.24, 1.0);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, h * 0.95);
    grad.addColorStop(0.0, 'rgba(255, 248, 232, 0.72)');
    grad.addColorStop(0.24, 'rgba(255, 242, 214, 0.36)');
    grad.addColorStop(0.58, 'rgba(255, 234, 198, 0.12)');
    grad.addColorStop(1.0, 'rgba(255, 226, 180, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-w * 4, -h, w * 8, h);
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'destination-in';
  const startFade = ctx.createLinearGradient(0, h, 0, h * 0.84);
  startFade.addColorStop(0.0, 'rgba(255,255,255,0)');
  startFade.addColorStop(1.0, 'rgba(255,255,255,1)');
  ctx.fillStyle = startFade;
  ctx.fillRect(0, 0, w, h);

  const sideFade = ctx.createLinearGradient(0, 0, w, 0);
  sideFade.addColorStop(0.0, 'rgba(255,255,255,0)');
  sideFade.addColorStop(0.18, 'rgba(255,255,255,1)');
  sideFade.addColorStop(0.82, 'rgba(255,255,255,1)');
  sideFade.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = sideFade;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

/** Dual-source crimson rear taillight / brake-light wet-asphalt reflection splash. */
function createTailGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = makeCanvas(size, size);
  const radius = size * 0.36;
  for (const cx of [0.30, 0.70]) {
    ctx.save();
    ctx.translate(size * cx, size * 0.38);
    ctx.scale(0.60, 1.65);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.64)');
    grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.32)');
    grad.addColorStop(0.72, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'destination-in';
  const feather = ctx.createLinearGradient(0, 0, 0, size);
  feather.addColorStop(0.0, 'rgba(255,255,255,0)');
  feather.addColorStop(0.24, 'rgba(255,255,255,1)');
  feather.addColorStop(0.76, 'rgba(255,255,255,1)');
  feather.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = feather;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Camera-facing dual-exponential optical lamp halo with optional view-angle
 * anamorphic horizontal wet-lens streak (zero flat geometric cards!).
 */
function createOpticalHaloMaterial(
  colorRgb: readonly [number, number, number],
  gain: number,
  anamorphic = 0.0,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Vector3(...colorRgb) },
      uGain: { value: gain },
      uAnamorphic: { value: anamorphic },
      uAimBias: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sx = length(vec3(modelMatrix[0].xyz));
        float sy = length(vec3(modelMatrix[1].xyz));
        centre.xy += position.xy * vec2(sx, sy);
        gl_Position = projectionMatrix * centre;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uGain;
      uniform float uAnamorphic;
      uniform float uAimBias;
      varying vec2 vLocal;

      void main() {
        float r2 = dot(vLocal, vLocal);
        if (r2 > 1.0) discard;
        // Authentic dual-exponential optical lens scatter (tight incandescent core + misty corona)
        float core = exp(-36.0 * r2);
        float corona = 0.28 * exp(-5.4 * r2);
        // Subtle horizontal anamorphic rain-lens streak when facing headlights!
        float streak = exp(-abs(vLocal.y) * 28.0) * exp(-vLocal.x * vLocal.x * 2.6) * uAnamorphic;
        float edge = smoothstep(1.0, 0.55, sqrt(r2));
        float energy = (core + corona + streak * 0.42) * edge * uGain * uAimBias;
        if (energy < 0.002) discard;
        vec3 col = mix(uColor, vec3(1.0, 0.99, 0.95), clamp(core * 0.65, 0.0, 1.0));
        gl_FragColor = vec4(col * energy, 1.0);
      }
    `,
  });
}

/**
 * Coastline-grade ultra-soft volumetric fog cone shader:
 * `along^2 * (1 - along * 0.6) * facing^2` modulated by swirling mist wisps (zero hard edges!).
 */
export function createSoftFogBeamMaterial(colorRgb: readonly [number, number, number], strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Vector3(...colorRgb) },
      uStrength: { value: strength },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying float vFacing;
      varying vec3 vWorldPos;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec3 outward = normalize(mat3(modelMatrix) * normal);
        vFacing = abs(dot(outward, normalize(cameraPosition - world.xyz)));
        vAlong = uv.y;
        vWorldPos = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      uniform float uTime;
      varying float vAlong;
      varying float vFacing;
      varying vec3 vWorldPos;

      float h21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vn(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
          mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float along = clamp(vAlong, 0.0, 1.0);
        float facing = clamp(vFacing, 0.0, 1.0);
        float shape = along * along * (1.0 - along * 0.62) * smoothstep(1.0, 0.88, along) * facing * facing;
        vec2 mUv = vWorldPos.xz * 0.36 + vec2(uTime * 0.34, uTime * 0.14);
        float mist = 0.68 + 0.32 * vn(mUv);
        float a = shape * mist * uStrength;
        if (a < 0.0015) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
}

/**
 * Coastline-style multiplicative/additive wet-asphalt lamp pool (`DstColorFactor + OneFactor`)
 * that enriches wet pavement under sodium canopy bulbs and streetlamps with ZERO raw PointLights!
 */
export function createLampPoolMesh(
  width: number,
  depth: number,
  colorRgb: readonly [number, number, number],
  gain: number,
): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Vector3(...colorRgb) },
      uGain: { value: gain },
    },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uGain;
      varying vec2 vLocal;
      void main() {
        float r2 = dot(vLocal, vLocal);
        if (r2 > 1.0) discard;
        float edge = 1.0 - smoothstep(0.45, 1.0, sqrt(r2));
        vec3 radiance = uColor * uGain * edge / (1.0 + r2 * 6.5);
        gl_FragColor = vec4(radiance, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2), mat);
  mesh.renderOrder = 1;
  return mesh;
}

/** Camera-facing optical sodium fixture halo (streetlamp / canopy bulb glow without harsh bloom cubes). */
export function createLampHaloMesh(
  size: number,
  colorRgb: readonly [number, number, number],
  gain: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    createOpticalHaloMaterial(colorRgb, gain, 0.14),
  );
  mesh.scale.set(size, size, 1);
  mesh.renderOrder = 3;
  return mesh;
}

/** Build one sculpted 3D dual-optic headlamp bezel + chrome reflector + warm halogen lens + amber marker. */
function buildHeadlampHousingUnit(): { group: THREE.Group; lensMat: THREE.MeshBasicMaterial; amberMat: THREE.MeshBasicMaterial } {
  const group = new THREE.Group();
  const bezelMat = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.42, metalness: 0.72 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xb8c0c8, roughness: 0.18, metalness: 0.92 });
  const lensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.25, 1.65) });
  const amberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.96, 0.14) });

  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.055), bezelMat);
  const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.024), chromeMat);
  reflector.position.z = 0.022;
  const opticInner = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.044, 0.026, 14), lensMat);
  opticInner.rotation.x = Math.PI / 2;
  opticInner.position.set(-0.068, 0, 0.028);
  const opticOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.046, 0.026, 14), lensMat);
  opticOuter.rotation.x = Math.PI / 2;
  opticOuter.position.set(0.068, 0, 0.028);
  const amberMarker = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.13, 0.030), amberMat);
  amberMarker.position.set(0.185, -0.005, 0.014);

  group.add(bezel, reflector, opticInner, opticOuter, amberMarker);
  return { group, lensMat, amberMat };
}

export interface VehicleOpticsConfig {
  head: [number, number, number];
  tail: [number, number, number];
  hasNativeOptics: boolean;
  shadowWidth: number;
  shadowLength: number;
}

export interface VehicleOpticsAssembly {
  readonly root: THREE.Group;
  configure: (cfg: VehicleOpticsConfig) => void;
  update: (params: {
    time: number;
    carVisible: boolean;
    headlightsOn: boolean;
    braking: boolean;
    reversing: boolean;
    carWorldPos: THREE.Vector3;
    cameraWorldPos: THREE.Vector3;
  }) => void;
  dispose: () => void;
}

/**
 * Complete AAA optical headlight, taillight, volumetric mist beam, wet-asphalt projection,
 * and contact-shadow assembly mounted to `carRoot` (zero flat white PlaneGeometry rectangles!).
 */
export function createVehicleOpticsAssembly(): VehicleOpticsAssembly {
  const root = new THREE.Group();
  root.name = 'VehicleOpticsAssembly';

  // 1. Soft underbody ground contact shadow
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.006, 0);
  contactShadow.renderOrder = 0;
  root.add(contactShadow);

  // 2. Feathered dual-beam wet-asphalt ground headlight throw (22m ahead of bumper!)
  const beamTex = createHeadlightBeamTexture();
  const groundBeamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: new THREE.Color(1.0, 0.91, 0.74),
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });
  const groundBeamGeo = new THREE.PlaneGeometry(6.8, 22.0).rotateX(-Math.PI / 2).rotateY(Math.PI);
  const groundBeam = new THREE.Mesh(groundBeamGeo, groundBeamMat);
  groundBeam.position.set(0, 0.010, 13.3);
  groundBeam.renderOrder = 1;
  root.add(groundBeam);

  // 3. Rear crimson taillight & brake-light wet-asphalt reflection splash
  const tailSplashTex = createTailGlowTexture();
  const tailSplashMat = new THREE.MeshBasicMaterial({
    map: tailSplashTex,
    color: new THREE.Color(1.0, 0.08, 0.03),
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });
  const tailSplashGeo = new THREE.PlaneGeometry(2.65, 5.2).rotateX(-Math.PI / 2);
  const tailSplash = new THREE.Mesh(tailSplashGeo, tailSplashMat);
  tailSplash.position.set(0, 0.010, -4.4);
  tailSplash.renderOrder = 1;
  root.add(tailSplash);

  // 4. Sculpted 3D recessed dual-optic headlamp housings (shown on legacy traffic cars lacking recessed optics)
  const housingL = buildHeadlampHousingUnit();
  const housingR = buildHeadlampHousingUnit();
  housingL.group.scale.x = -1;
  root.add(housingL.group, housingR.group);

  // 5. Camera-facing dual-exponential optical lens halos + anamorphic wet-lens streak
  const haloPlaneGeo = new THREE.PlaneGeometry(1, 1);
  const headHaloMat = createOpticalHaloMaterial([1.0, 0.90, 0.70], 1.15, 0.85);
  const headHaloL = new THREE.Mesh(haloPlaneGeo, headHaloMat);
  const headHaloR = new THREE.Mesh(haloPlaneGeo, headHaloMat);
  headHaloL.scale.set(1.28, 0.82, 1);
  headHaloR.scale.set(1.28, 0.82, 1);
  headHaloL.renderOrder = 3;
  headHaloR.renderOrder = 3;

  const tailHaloMat = createOpticalHaloMaterial([1.0, 0.10, 0.04], 0.62, 0.25);
  const tailHaloL = new THREE.Mesh(haloPlaneGeo, tailHaloMat);
  const tailHaloR = new THREE.Mesh(haloPlaneGeo, tailHaloMat);
  tailHaloL.scale.set(0.68, 0.56, 1);
  tailHaloR.scale.set(0.68, 0.56, 1);
  tailHaloL.renderOrder = 3;
  tailHaloR.renderOrder = 3;

  const revHaloMat = createOpticalHaloMaterial([0.96, 0.98, 1.0], 0.55, 0.15);
  const revHaloL = new THREE.Mesh(haloPlaneGeo, revHaloMat);
  const revHaloR = new THREE.Mesh(haloPlaneGeo, revHaloMat);
  revHaloL.scale.set(0.42, 0.36, 1);
  revHaloR.scale.set(0.42, 0.36, 1);
  revHaloL.renderOrder = 3;
  revHaloR.renderOrder = 3;

  root.add(headHaloL, headHaloR, tailHaloL, tailHaloR, revHaloL, revHaloR);

  // 6. Ultra-soft Coastline-grade volumetric fog beam cones (zero hard geometric cone silhouette!)
  const fogConeGeo = new THREE.ConeGeometry(1.75, 11.5, 24, 1, true);
  fogConeGeo.translate(0, -5.75, 0);
  fogConeGeo.rotateX(-Math.PI / 2);
  const fogConeMat = createSoftFogBeamMaterial([1.0, 0.90, 0.70], 0.088);
  const fogConeL = new THREE.Mesh(fogConeGeo, fogConeMat);
  const fogConeR = new THREE.Mesh(fogConeGeo, fogConeMat);
  fogConeL.rotation.x = 0.04;
  fogConeR.rotation.x = 0.04;
  fogConeL.renderOrder = 2;
  fogConeR.renderOrder = 2;
  root.add(fogConeL, fogConeR);

  let showHousings = true;
  const tmpToCam = new THREE.Vector3();

  return {
    root,
    configure(cfg) {
      const [hx, hy, hz] = cfg.head;
      const [tx, ty, tz] = cfg.tail;
      showHousings = !cfg.hasNativeOptics;

      contactShadow.scale.set(cfg.shadowWidth, 1, cfg.shadowLength);
      groundBeam.position.set(0, 0.010, hz + 10.6);
      tailSplash.position.set(0, 0.010, tz - 2.25);

      housingL.group.position.set(-hx, hy, hz + 0.01);
      housingR.group.position.set(hx, hy, hz + 0.01);
      housingL.group.visible = showHousings;
      housingR.group.visible = showHousings;

      headHaloL.position.set(-hx, hy, hz + 0.09);
      headHaloR.position.set(hx, hy, hz + 0.09);
      tailHaloL.position.set(-tx, ty, tz - 0.07);
      tailHaloR.position.set(tx, ty, tz - 0.07);
      revHaloL.position.set(-tx * 0.72, ty - 0.02, tz - 0.07);
      revHaloR.position.set(tx * 0.72, ty - 0.02, tz - 0.07);

      fogConeL.position.set(-hx, hy, hz - 0.15);
      fogConeR.position.set(hx, hy, hz - 0.15);
    },
    update({ time, carVisible, headlightsOn, braking, reversing, carWorldPos, cameraWorldPos }) {
      const showHead = carVisible && headlightsOn;
      contactShadow.visible = carVisible;
      groundBeam.visible = showHead;
      tailSplash.visible = carVisible;
      tailSplashMat.opacity = braking ? 0.34 : 0.14;

      housingL.group.visible = carVisible && showHousings;
      housingR.group.visible = carVisible && showHousings;
      if (showHousings) {
        const lMul = showHead ? 1.0 : 0.06;
        housingL.lensMat.color.setRGB(2.6 * lMul, 2.25 * lMul, 1.65 * lMul);
        housingR.lensMat.color.setRGB(2.6 * lMul, 2.25 * lMul, 1.65 * lMul);
        housingL.amberMat.color.setRGB(2.2 * lMul, 0.90 * lMul, 0.12 * lMul);
        housingR.amberMat.color.setRGB(2.2 * lMul, 0.90 * lMul, 0.12 * lMul);
      }

      // Modulate optical flare intensity by how directly the headlights point toward Booth 9's eye!
      // Car faces world -X: forward = (-1, 0, 0), so facing factor peaks while approaching from +X!
      tmpToCam.subVectors(cameraWorldPos, carWorldPos).normalize();
      const headFacing = THREE.MathUtils.clamp(-tmpToCam.x * 0.85 + 0.25, 0.18, 1.0);
      headHaloL.visible = showHead;
      headHaloR.visible = showHead;
      headHaloMat.uniforms.uAimBias.value = showHead ? 0.38 + 0.82 * headFacing * headFacing : 0.0;
      headHaloMat.uniforms.uAnamorphic.value = 0.25 + 0.85 * headFacing;

      tailHaloL.visible = carVisible;
      tailHaloR.visible = carVisible;
      tailHaloMat.uniforms.uGain.value = braking ? 0.92 : 0.42;

      revHaloL.visible = carVisible && reversing;
      revHaloR.visible = carVisible && reversing;

      fogConeL.visible = showHead;
      fogConeR.visible = showHead;
      fogConeMat.uniforms.uTime.value = time;
      fogConeMat.uniforms.uStrength.value = showHead ? 0.088 : 0.0;
    },
    dispose() {
      shadowTex.dispose();
      shadowMat.dispose();
      shadowGeo.dispose();
      beamTex.dispose();
      groundBeamMat.dispose();
      groundBeamGeo.dispose();
      tailSplashTex.dispose();
      tailSplashMat.dispose();
      tailSplashGeo.dispose();
      haloPlaneGeo.dispose();
      headHaloMat.dispose();
      tailHaloMat.dispose();
      revHaloMat.dispose();
      fogConeGeo.dispose();
      fogConeMat.dispose();
    },
  };
}
