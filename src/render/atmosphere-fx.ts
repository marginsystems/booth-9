import * as THREE from 'three';
import type { BoothManifest } from '../sim/types.ts';

/**
 * Custom Fresnel edge-faded, noise-modulated volumetric light beam material
 * for oncoming car headlights and Booth 9's Overhead Floodlight (zero hard cone edges!).
 */
export function createVolumetricBeamMaterial(
  colorHex: number,
  baseOpacity: number,
  noiseSpeed = 0.45,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: baseOpacity },
      uTime: { value: 0 },
      uNoiseSpeed: { value: noiseSpeed },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uNoiseSpeed;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalWorld;

      float h21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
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
        // vUv.y = 1 near emitter tip, 0 at far wide mouth
        float along = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float edgeSoft = pow(abs(dot(normalize(vNormalWorld), viewDir)), 1.65);

        // Swirling coastal mist wisps drifting through the light cone
        vec2 mistUv = vWorldPos.xz * 0.42 + vec2(uTime * uNoiseSpeed, uTime * 0.16);
        float mist = 0.62 + 0.38 * vnoise(mistUv) * (0.7 + 0.3 * vnoise(mistUv * 2.1 - uTime * 0.25));

        float a = along * edgeSoft * mist * uOpacity;
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
}

export interface AtmosphereFxSystem {
  group: THREE.Group;
  update: (params: {
    time: number;
    dt: number;
    carX: number;
    carSpeed: number;
    carVisible: boolean;
    carLightsOn: boolean;
    floodlightOn: boolean;
    lightning: number;
    emergencyRed: number;
    emergencyBlue: number;
    breakerTripped: boolean;
  }) => void;
  dispose: () => void;
}

/**
 * Multi-layer GPU atmospheric FX for BOOTH 9:
 *   1. Drifting curl-noise coastal fog banks lit dynamically by headlights, sodium canopy, floodlight & strobes
 *   2. Instanced camera-facing wind-driven rain streaks (1 draw call, soft alpha gradient, booth-excluded)
 *   3. Instanced wet asphalt raindrop splash rings/bursts
 *   4. Cold-air car exhaust steam plumes catching brake-light crimson
 *   5. Wet tire road-spray mist when vehicles roll in/out
 *   6. Fuse-breaker ballistic electrical spark shower during blackouts
 */
export function createAtmosphereFxSystem(
  manifest: BoothManifest,
  lowPowerSoftwareGl = false,
): AtmosphereFxSystem {
  const group = new THREE.Group();
  group.name = 'AtmosphereFxSystem';
  const laneZ = manifest.anchors.laneZ;
  const [bx, by, bz] = manifest.anchors.fuseBoxPos;

  const disposables: Array<{ dispose: () => void }> = [];

  // Shared deterministic PRNG so layout is lush & repeatable with zero clumping
  let rngState = 0x9b0079;
  const rand = (): number => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 0xffffffff;
  };

  // ===========================================================================
  // 1. DRIFTING VOLUMETRIC COASTAL FOG BANKS (Instanced Soft Billboards!)
  // ===========================================================================
  const fogCount = lowPowerSoftwareGl ? 18 : 54;
  const fogBaseGeo = new THREE.PlaneGeometry(1, 1);
  const fogGeo = new THREE.InstancedBufferGeometry();
  fogGeo.index = fogBaseGeo.index;
  fogGeo.attributes.position = fogBaseGeo.attributes.position;
  fogGeo.attributes.uv = fogBaseGeo.attributes.uv;
  fogGeo.instanceCount = fogCount;

  const fogCenters = new Float32Array(fogCount * 3);
  const fogSizes = new Float32Array(fogCount * 2);
  const fogSeeds = new Float32Array(fogCount * 3); // x=seed, y=driftSpeed, z=baseAlpha

  for (let i = 0; i < fogCount; i++) {
    const isRear = i >= Math.floor(fogCount * 0.78);
    let fx: number;
    let fz: number;
    let fy: number;
    let fw: number;
    let fh: number;
    let alpha: number;
    if (isRear) {
      // Rear alley drifting coastal mist visible on CAM-02 & Rear Door peephole!
      fx = (rand() - 0.5) * 14.0;
      fz = 2.8 + rand() * 6.5;
      fy = 0.85 + rand() * 1.25;
      fw = 4.2 + rand() * 3.4;
      fh = 1.9 + rand() * 1.2;
      alpha = 0.10 + rand() * 0.06;
    } else {
      // Layered low-lying road wisps & deep pine-treeline coastal fog banks (keeps wet black asphalt visible!)
      const band = i % 3;
      fx = (rand() - 0.5) * 44.0;
      fz = band === 0
        ? laneZ - 1.2 - rand() * 2.2
        : band === 1
          ? laneZ - 3.8 - rand() * 4.5
          : laneZ - 7.4 - rand() * 6.5;
      // Keep direct booth-window sightline & foreground wet asphalt crisp (frame approach from flanks/distance!)
      if (Math.abs(fx) < 4.5 && fz > laneZ - 2.6) {
        fx = fx >= 0 ? 4.8 + rand() * 9.0 : -4.8 - rand() * 9.0;
      }
      fy = band === 0 ? 0.45 + rand() * 0.65 : 1.05 + rand() * 1.95;
      fw = band === 0 ? 4.4 + rand() * 4.2 : 5.6 + rand() * 6.0;
      fh = band === 0 ? 1.35 + rand() * 0.85 : 2.3 + rand() * 1.9;
      alpha = band === 0 ? 0.055 + rand() * 0.035 : 0.085 + rand() * 0.055;
    }
    fogCenters[i * 3 + 0] = fx;
    fogCenters[i * 3 + 1] = fy;
    fogCenters[i * 3 + 2] = fz;
    fogSizes[i * 2 + 0] = fw;
    fogSizes[i * 2 + 1] = fh;
    fogSeeds[i * 3 + 0] = rand() * 100.0;
    fogSeeds[i * 3 + 1] = 0.35 + rand() * 0.55;
    fogSeeds[i * 3 + 2] = alpha;
  }

  fogGeo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(fogCenters, 3));
  fogGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(fogSizes, 2));
  fogGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(fogSeeds, 3));

  const fogUniforms = {
    uTime: { value: 0 },
    uCarX: { value: 36.0 },
    uCarLights: { value: 0.0 },
    uFlood: { value: 0.0 },
    uLightning: { value: 0.0 },
    uEmergRed: { value: 0.0 },
    uEmergBlue: { value: 0.0 },
    uLaneZ: { value: laneZ },
  };

  const fogMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: fogUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      attribute vec2 aSize;
      attribute vec3 aSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vSeed;
      varying float vCamDist;

      void main() {
        vUv = uv;
        vSeed = aSeed;
        vec3 center = aCenter;
        // Drift lazily across the coastal highway along -X with subtle vertical bob
        float span = center.z > 1.5 ? 16.0 : 46.0;
        center.x = mod(center.x - uTime * aSeed.y + span * 0.5, span) - span * 0.5;
        center.y += sin(uTime * 0.35 + aSeed.x) * 0.14;

        // Cylindrical Y-axis billboard facing camera horizontally for stable depth layering
        vec3 toCam = cameraPosition - center;
        toCam.y = 0.0;
        float len = max(length(toCam), 0.001);
        vec3 fwd = toCam / len;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        vec3 wp = center + right * (position.x * aSize.x) + vec3(0.0, position.y * aSize.y, 0.0);
        vWorldPos = wp;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        vCamDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uCarX;
      uniform float uCarLights;
      uniform float uFlood;
      uniform float uLightning;
      uniform float uEmergRed;
      uniform float uEmergBlue;
      uniform float uLaneZ;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vSeed;
      varying float vCamDist;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p = p * 2.07 + vec2(13.1, 7.7);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float radial = smoothstep(1.0, 0.14, length(centered));
        float groundFade = smoothstep(-0.08, 0.45, vWorldPos.y);
        float nearFade = smoothstep(1.35, 3.6, vCamDist);
        if (radial * groundFade * nearFade < 0.005) discard;

        // Animated billowing coastal mist wisps
        vec2 nUv = vUv * 2.6 + vec2(vSeed.x * 0.13 + uTime * 0.055, -uTime * 0.018);
        float wisp = fbm(nUv);
        float density = smoothstep(0.24, 0.86, wisp) * radial * groundFade * nearFade;
        if (density < 0.004) discard;

        // Base nocturnal storm mist color (deep coastal slate-indigo, never milky gray wash!)
        vec3 col = vec3(0.035, 0.065, 0.11) * (0.85 + uLightning * 2.0);

        // Overhead sodium canopy pool + approach/exit streetlamp volumetric glow
        float dCanopy = length(vec2(vWorldPos.x * 0.24, (vWorldPos.z - uLaneZ) * 0.42));
        float sodiumGlow = exp(-dCanopy * dCanopy * 0.72);
        float dLampR = length(vWorldPos.xz - vec2(9.2, -4.3));
        float dLampL = length(vWorldPos.xz - vec2(-9.8, -4.3));
        float dRear = length(vWorldPos.xz - vec2(0.0, 2.2));
        sodiumGlow += exp(-dLampR * dLampR * 0.038) * 0.78 + exp(-dLampL * dLampL * 0.038) * 0.72 + exp(-dRear * dRear * 0.09) * 0.45;
        col += vec3(0.84, 0.42, 0.12) * sodiumGlow * 0.30;

        // Dynamic oncoming car headlight forward-scatter cone illuminating fog banks!
        float ahead = (uCarX - 2.1) - vWorldPos.x;
        float beamLong = smoothstep(-0.6, 2.0, ahead) * exp(-max(0.0, ahead) * 0.14);
        float beamLat = exp(-pow((vWorldPos.z - uLaneZ) * 0.56, 2.0)) * exp(-pow((vWorldPos.y - 0.85) * 0.78, 2.0));
        col += vec3(1.0, 0.90, 0.68) * beamLong * beamLat * uCarLights * 0.62;

        // Booth 9 Overhead Floodlight scatter in wet fog
        float dFlood = length(vec3(vWorldPos.x - 0.2, (vWorldPos.y - 1.35) * 0.8, vWorldPos.z - uLaneZ));
        col += vec3(0.76, 0.88, 1.0) * exp(-dFlood * dFlood * 0.20) * uFlood * 0.28;

        // Police / Emergency roof strobe volumetric fog wash!
        float dEmerg = length(vWorldPos.xz - vec2(uCarX, uLaneZ));
        float emergFall = exp(-dEmerg * dEmerg * 0.048);
        col += vec3(1.0, 0.10, 0.08) * emergFall * uEmergRed * 0.52;
        col += vec3(0.12, 0.38, 1.0) * emergFall * uEmergBlue * 0.52;

        gl_FragColor = vec4(col, clamp(density * vSeed.z, 0.0, 0.18));
      }
    `,
  });

  const fogMesh = new THREE.Mesh(fogGeo, fogMat);
  fogMesh.frustumCulled = false;
  fogMesh.renderOrder = 2;
  group.add(fogMesh);
  disposables.push(fogBaseGeo, fogGeo, fogMat);

  // ===========================================================================
  // 2. INSTANCED WIND-DRIVEN COASTAL RAIN STREAKS (Soft Anti-Aliased Quads!)
  // ===========================================================================
  const rainCount = lowPowerSoftwareGl ? 420 : 1450;
  const rainBase = new THREE.PlaneGeometry(1, 1);
  const rainGeo = new THREE.InstancedBufferGeometry();
  rainGeo.index = rainBase.index;
  rainGeo.attributes.position = rainBase.attributes.position;
  rainGeo.attributes.uv = rainBase.attributes.uv;
  rainGeo.instanceCount = rainCount;

  const rainStart = new Float32Array(rainCount * 3);
  const rainParams = new Float32Array(rainCount * 3); // x=speed, y=len, z=width

  for (let i = 0; i < rainCount; i++) {
    let rx = (rand() - 0.5) * 28.0;
    const ry = rand() * 7.2;
    let rz = (rand() - 0.5) * 18.0 - 2.2;
    // Strictly outside Booth 9 interior box ([-1.42..1.42], [-1.18..1.28])
    if (Math.abs(rx) < 1.48 && rz > -1.24 && rz < 1.32) {
      rz = rz < 0 ? -1.55 - rand() * 5.0 : 1.55 + rand() * 4.5;
    }
    rainStart[i * 3 + 0] = rx;
    rainStart[i * 3 + 1] = ry;
    rainStart[i * 3 + 2] = rz;
    rainParams[i * 3 + 0] = 9.5 + rand() * 4.2;
    rainParams[i * 3 + 1] = 0.24 + rand() * 0.28;
    rainParams[i * 3 + 2] = 0.0065 + rand() * 0.0055;
  }

  rainGeo.setAttribute('aStart', new THREE.InstancedBufferAttribute(rainStart, 3));
  rainGeo.setAttribute('aParam', new THREE.InstancedBufferAttribute(rainParams, 3));

  const rainUniforms = {
    uTime: { value: 0 },
    uCarX: { value: 36.0 },
    uCarLights: { value: 0.0 },
    uFlood: { value: 0.0 },
    uLightning: { value: 0.0 },
    uEmergRed: { value: 0.0 },
    uEmergBlue: { value: 0.0 },
    uLaneZ: { value: laneZ },
  };

  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: rainUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aStart;
      attribute vec3 aParam;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vDistAlpha;

      void main() {
        vUv = uv;
        vec3 p = aStart;
        float windX = -1.65;
        p.y = mod(p.y - uTime * aParam.x, 7.2) - 0.15;
        p.x = mod(p.x + uTime * windX + 14.0, 28.0) - 14.0;

        // If drifted over Booth 9 roof/interior footprint, push smoothly outward
        if (abs(p.x) < 1.36 && p.z > -1.10 && p.z < 1.20) {
          p.z -= 2.45;
        }

        // Streak velocity tangent vector (tilted by coastal wind)
        vec3 streakDir = normalize(vec3(windX * 0.16, -1.0, 0.0));
        vec3 viewDir = normalize(cameraPosition - p);
        vec3 sideDir = normalize(cross(viewDir, streakDir));

        vec3 wp = p + sideDir * (position.x * aParam.z) + streakDir * (position.y * aParam.y);
        vWorldPos = wp;

        vec4 mv = viewMatrix * vec4(wp, 1.0);
        float dist = -mv.z;
        vDistAlpha = smoothstep(22.0, 2.2, dist) * smoothstep(0.65, 1.45, dist);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uCarX;
      uniform float uCarLights;
      uniform float uFlood;
      uniform float uLightning;
      uniform float uEmergRed;
      uniform float uEmergBlue;
      uniform float uLaneZ;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vDistAlpha;

      void main() {
        // Soft elliptical streak shape (thick droplet head at bottom, tapered tail upward!)
        float across = smoothstep(0.5, 0.08, abs(vUv.x - 0.5));
        float along = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float shape = across * along;
        if (shape < 0.01) discard;

        // Physically motivated illumination on raindrops
        vec3 col = vec3(0.32, 0.42, 0.54) * (0.42 + uLightning * 1.15);
        float canopy = exp(-vWorldPos.x * vWorldPos.x * 0.055) * exp(-pow(vWorldPos.z - uLaneZ, 2.0) * 0.12);
        col += vec3(0.95, 0.58, 0.22) * canopy * 0.72;

        float dxHead = (uCarX - 2.1) - vWorldPos.x;
        float inHead = smoothstep(-0.4, 1.5, dxHead) * exp(-max(0.0, dxHead) * 0.13) * exp(-pow(vWorldPos.z - uLaneZ, 2.0) * 0.25);
        col += vec3(1.0, 0.94, 0.80) * inHead * uCarLights * 1.15;

        float dFlood = length(vec2(vWorldPos.x - 0.2, vWorldPos.z - uLaneZ));
        col += vec3(0.88, 0.95, 1.0) * exp(-dFlood * dFlood * 0.22) * uFlood * 0.95;

        float dEmerg = length(vWorldPos.xz - vec2(uCarX, uLaneZ));
        float eFall = exp(-dEmerg * dEmerg * 0.08);
        col += vec3(1.0, 0.15, 0.10) * eFall * uEmergRed * 0.85;
        col += vec3(0.16, 0.45, 1.0) * eFall * uEmergBlue * 0.85;

        gl_FragColor = vec4(col, shape * vDistAlpha * 0.48);
      }
    `,
  });

  const rainMesh = new THREE.Mesh(rainGeo, rainMat);
  rainMesh.frustumCulled = false;
  rainMesh.renderOrder = 3;
  group.add(rainMesh);
  disposables.push(rainBase, rainGeo, rainMat);

  // ===========================================================================
  // 3. INSTANCED WET ASPHALT RAINDROP SPLASH RINGS & CROWN PUFFS!
  // ===========================================================================
  const splashCount = lowPowerSoftwareGl ? 60 : 210;
  const splashBase = new THREE.PlaneGeometry(1, 1);
  splashBase.rotateX(-Math.PI / 2);
  const splashGeo = new THREE.InstancedBufferGeometry();
  splashGeo.index = splashBase.index;
  splashGeo.attributes.position = splashBase.attributes.position;
  splashGeo.attributes.uv = splashBase.attributes.uv;
  splashGeo.instanceCount = splashCount;

  const splashPos = new Float32Array(splashCount * 3);
  const splashPhase = new Float32Array(splashCount * 2); // x=offset, y=rate
  for (let i = 0; i < splashCount; i++) {
    splashPos[i * 3 + 0] = (rand() - 0.5) * 20.0;
    splashPos[i * 3 + 1] = 0.015;
    splashPos[i * 3 + 2] = laneZ + (rand() - 0.5) * 4.8;
    splashPhase[i * 2 + 0] = rand() * 10.0;
    splashPhase[i * 2 + 1] = 1.6 + rand() * 1.4;
  }
  splashGeo.setAttribute('aPos', new THREE.InstancedBufferAttribute(splashPos, 3));
  splashGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(splashPhase, 2));

  const splashUniforms = {
    uTime: { value: 0 },
    uCarX: { value: 36.0 },
    uCarLights: { value: 0.0 },
    uFlood: { value: 0.0 },
    uLaneZ: { value: laneZ },
  };

  const splashMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: splashUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 aPos;
      attribute vec2 aPhase;
      uniform float uTime;
      varying vec2 vUv;
      varying float vLife;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        float t = fract(uTime * aPhase.y + aPhase.x);
        vLife = t;
        float radius = 0.04 + t * 0.22;
        vec3 wp = aPos + position * radius;
        vWorldPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uCarX;
      uniform float uCarLights;
      uniform float uFlood;
      uniform float uLaneZ;
      varying vec2 vUv;
      varying float vLife;
      varying vec3 vWorldPos;
      void main() {
        float d = length((vUv - 0.5) * 2.0);
        float ring = smoothstep(0.16, 0.0, abs(d - 0.72)) * (1.0 - vLife);
        if (ring < 0.01) discard;
        float canopy = exp(-vWorldPos.x * vWorldPos.x * 0.055);
        float ahead = (uCarX - 2.0) - vWorldPos.x;
        float head = smoothstep(-0.3, 1.4, ahead) * exp(-max(0.0, ahead) * 0.14) * uCarLights;
        vec3 col = vec3(0.45, 0.56, 0.70) * 0.35 + vec3(1.0, 0.60, 0.22) * canopy * 0.55 + vec3(1.0, 0.94, 0.78) * head * 0.85 + vec3(0.85, 0.94, 1.0) * uFlood * canopy * 0.45;
        gl_FragColor = vec4(col, ring * 0.42);
      }
    `,
  });

  const splashMesh = new THREE.Mesh(splashGeo, splashMat);
  splashMesh.frustumCulled = false;
  splashMesh.renderOrder = 2;
  group.add(splashMesh);
  disposables.push(splashBase, splashGeo, splashMat);

  // ===========================================================================
  // 4. COLD-AIR CAR EXHAUST STEAM PLUMES + WET TIRE ROAD SPRAY MIST!
  // ===========================================================================
  const plumeCount = lowPowerSoftwareGl ? 24 : 68;
  const plumeBase = new THREE.PlaneGeometry(1, 1);
  const plumeGeo = new THREE.InstancedBufferGeometry();
  plumeGeo.index = plumeBase.index;
  plumeGeo.attributes.position = plumeBase.attributes.position;
  plumeGeo.attributes.uv = plumeBase.attributes.uv;
  plumeGeo.instanceCount = plumeCount;

  const plumeMeta = new Float32Array(plumeCount * 4); // x=offset, y=kind (0=exhaust, 1=tireSpray), z=jitterX, w=jitterZ
  for (let i = 0; i < plumeCount; i++) {
    const isSpray = i >= Math.floor(plumeCount * 0.48);
    plumeMeta[i * 4 + 0] = rand();
    plumeMeta[i * 4 + 1] = isSpray ? 1.0 : 0.0;
    plumeMeta[i * 4 + 2] = (rand() - 0.5) * 0.9;
    plumeMeta[i * 4 + 3] = (rand() - 0.5) * 1.45;
  }
  plumeGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(plumeMeta, 4));

  const plumeUniforms = {
    uTime: { value: 0 },
    uCarX: { value: 36.0 },
    uCarSpeed: { value: 0.0 },
    uCarVisible: { value: 0.0 },
    uLaneZ: { value: laneZ },
  };

  const plumeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: plumeUniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aMeta;
      uniform float uTime;
      uniform float uCarX;
      uniform float uCarSpeed;
      uniform float uCarVisible;
      uniform float uLaneZ;
      varying vec2 vUv;
      varying float vLife;
      varying float vKind;
      varying float vVis;

      void main() {
        vUv = uv;
        vKind = aMeta.y;
        float speedFactor = clamp(uCarSpeed / 6.5, 0.0, 1.0);
        float rate = vKind < 0.5 ? 0.58 : 1.15;
        float t = fract(uTime * rate + aMeta.x);
        vLife = t;

        vec3 center;
        float size;
        if (vKind < 0.5) {
          // Rising cold-air exhaust steam behind car's rear bumper (+X side since car faces -X!)
          center = vec3(
            uCarX + 2.38 + t * (0.95 + speedFactor * 1.4) + aMeta.z * 0.16,
            0.30 + t * 0.92 + sin(uTime * 2.1 + aMeta.x * 12.0) * 0.06,
            uLaneZ + 0.52 + aMeta.w * 0.12 * t
          );
          size = mix(0.22, 0.95, t);
          vVis = uCarVisible;
        } else {
          // Wet asphalt tire-spray mist kicked up behind wheels while rolling
          center = vec3(
            uCarX + 1.55 + t * (1.8 + speedFactor * 2.8) + aMeta.z * 0.4,
            0.18 + t * 0.65,
            uLaneZ + sign(aMeta.w) * 0.78 + aMeta.w * 0.18
          );
          size = mix(0.32, 1.35, t);
          vVis = uCarVisible * smoothstep(0.08, 0.55, speedFactor);
        }

        // Full camera-facing billboard
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = center + right * (position.x * size) + up * (position.y * size);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vLife;
      varying float vKind;
      varying float vVis;
      void main() {
        if (vVis < 0.01) discard;
        float r = length((vUv - 0.5) * 2.0);
        float soft = smoothstep(1.0, 0.12, r);
        float env = smoothstep(0.0, 0.20, vLife) * smoothstep(1.0, 0.25, vLife);
        // Exhaust catches warm crimson brake-light glow near tailpipe; spray is cold misty slate
        vec3 col = vKind < 0.5
          ? mix(vec3(0.55, 0.20, 0.16), vec3(0.26, 0.30, 0.36), vLife)
          : vec3(0.24, 0.30, 0.38);
        float alpha = soft * env * vVis * (vKind < 0.5 ? 0.22 : 0.20);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const plumeMesh = new THREE.Mesh(plumeGeo, plumeMat);
  plumeMesh.frustumCulled = false;
  plumeMesh.renderOrder = 3;
  group.add(plumeMesh);
  disposables.push(plumeBase, plumeGeo, plumeMat);

  // ===========================================================================
  // 5. FUSE BREAKER BALLISTIC ELECTRICAL SPARK SHOWER (During Blackouts!)
  // ===========================================================================
  const sparkCount = 44;
  const sparkBase = new THREE.PlaneGeometry(0.014, 0.085);
  const sparkGeo = new THREE.InstancedBufferGeometry();
  sparkGeo.index = sparkBase.index;
  sparkGeo.attributes.position = sparkBase.attributes.position;
  sparkGeo.attributes.uv = sparkBase.attributes.uv;
  sparkGeo.instanceCount = sparkCount;

  const sparkVel = new Float32Array(sparkCount * 4); // xyz=vel, w=phase
  for (let i = 0; i < sparkCount; i++) {
    sparkVel[i * 4 + 0] = -0.35 - rand() * 1.15; // spray inward into booth (-X from right wall)
    sparkVel[i * 4 + 1] = 0.25 + rand() * 1.15;
    sparkVel[i * 4 + 2] = (rand() - 0.5) * 1.05;
    sparkVel[i * 4 + 3] = rand();
  }
  sparkGeo.setAttribute('aVel', new THREE.InstancedBufferAttribute(sparkVel, 4));

  const sparkUniforms = {
    uTime: { value: 0 },
    uActive: { value: 0 },
    uOrigin: { value: new THREE.Vector3(bx - 0.14, by + 0.06, bz + 0.10) },
  };

  const sparkMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: sparkUniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aVel;
      uniform float uTime;
      uniform float uActive;
      uniform vec3 uOrigin;
      varying vec2 vUv;
      varying float vLife;
      void main() {
        vUv = uv;
        // Intermittent crackling spark bursts when fuse breaker is tripped
        float burst = step(0.35, sin(uTime * 4.5 + floor(aVel.w * 3.0) * 2.1));
        float t = fract(uTime * 1.85 + aVel.w);
        vLife = t * uActive * burst;
        vec3 vel = aVel.xyz;
        vec3 pos = uOrigin + vel * t + vec3(0.0, -2.45 * t * t, 0.0);
        vec3 curDir = normalize(vel + vec3(0.0, -4.9 * t, 0.0));
        vec3 viewDir = normalize(cameraPosition - pos);
        vec3 side = normalize(cross(viewDir, curDir));
        vec3 wp = pos + side * position.x + curDir * position.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vLife;
      void main() {
        if (vLife < 0.01) discard;
        float glow = smoothstep(0.5, 0.0, abs(vUv.x - 0.5)) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float fade = 1.0 - vLife;
        vec3 col = mix(vec3(1.0, 0.96, 0.72), vec3(1.0, 0.42, 0.08), vLife) * 2.4;
        gl_FragColor = vec4(col, glow * fade);
      }
    `,
  });

  const sparkMesh = new THREE.Mesh(sparkGeo, sparkMat);
  sparkMesh.frustumCulled = false;
  sparkMesh.renderOrder = 5;
  group.add(sparkMesh);
  disposables.push(sparkBase, sparkGeo, sparkMat);

  return {
    group,
    update({
      time,
      carX,
      carSpeed,
      carVisible,
      carLightsOn,
      floodlightOn,
      lightning,
      emergencyRed,
      emergencyBlue,
      breakerTripped,
    }) {
      const lightsVal = carVisible && carLightsOn ? 1.0 : 0.0;
      const floodVal = floodlightOn ? 1.0 : 0.0;

      fogUniforms.uTime.value = time;
      fogUniforms.uCarX.value = carX;
      fogUniforms.uCarLights.value = lightsVal;
      fogUniforms.uFlood.value = floodVal;
      fogUniforms.uLightning.value = lightning;
      fogUniforms.uEmergRed.value = emergencyRed;
      fogUniforms.uEmergBlue.value = emergencyBlue;

      rainUniforms.uTime.value = time;
      rainUniforms.uCarX.value = carX;
      rainUniforms.uCarLights.value = lightsVal;
      rainUniforms.uFlood.value = floodVal;
      rainUniforms.uLightning.value = lightning;
      rainUniforms.uEmergRed.value = emergencyRed;
      rainUniforms.uEmergBlue.value = emergencyBlue;

      splashUniforms.uTime.value = time;
      splashUniforms.uCarX.value = carX;
      splashUniforms.uCarLights.value = lightsVal;
      splashUniforms.uFlood.value = floodVal;

      plumeUniforms.uTime.value = time;
      plumeUniforms.uCarX.value = carX;
      plumeUniforms.uCarSpeed.value = carSpeed;
      plumeUniforms.uCarVisible.value = carVisible ? 1.0 : 0.0;

      sparkUniforms.uTime.value = time;
      sparkUniforms.uActive.value = breakerTripped ? 1.0 : 0.0;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
