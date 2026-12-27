import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { PHONE, screenPixelRatio } from './device-look.ts';

/**
 * BOOTH 9 - A24 Coastal Rain-Noir Horror AgX Post-Processing Pass:
 * - Calibrated AgX filmic tone mapping preserving headlight bloom & wet sodium speculars
 * - Cool coastal slate shadows paired with warm 2600K interior desk lamp contrast
 * - Tightening claustrophobic vignette, dread chromatic edge split, 35mm dark grain
 * - Lightning storm flash wash & visceral VHS trauma horizontal tear on jumpscare!
 */
class BoothFilmPass extends Pass {
  private readonly fsQuad: FullScreenQuad;
  readonly material: THREE.ShaderMaterial;

  constructor() {
    super();
    this.needsSwap = false;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uExposure: { value: 1.15 },
        uDread: { value: 0 },
        uScare: { value: 0 },
        uLightning: { value: 0 },
        uBlackout: { value: 0 },
        uStrobe: { value: 0 },
        uSignalLoss: { value: 0 },
        uGrain: { value: 0.030 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uExposure;
        uniform float uDread;
        uniform float uScare;
        uniform float uLightning;
        uniform float uBlackout;
        uniform float uStrobe;
        uniform float uSignalLoss;
        uniform float uGrain;
        varying vec2 vUv;

        vec3 agxDefaultContrastApprox(vec3 x) {
          vec3 x2 = x * x;
          vec3 x4 = x2 * x2;
          return + 15.5     * x4 * x2
                 - 40.14    * x4 * x
                 + 31.96    * x4
                 - 6.868    * x2 * x
                 + 0.4298   * x2
                 + 0.1191   * x
                 - 0.00232;
        }

        vec3 agxToneMapping(vec3 color) {
          const mat3 agx_mat = mat3(
            0.842479062253094, 0.0423282422610123, 0.0423756549057051,
            0.0784335999999992, 0.878468636469772, 0.0784336,
            0.0792237451477643, 0.0791661274605434, 0.879142973793104
          );
          const mat3 agx_mat_inv = mat3(
            1.19687900512017, -0.0528968517574562, -0.0529716355144438,
            -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
            -0.0990297440797205, -0.0989611768448433, 1.15107367264116
          );
          const float min_ev = -12.47393;
          const float max_ev = 4.026069;

          vec3 val = max(color, vec3(1e-6));
          val = agx_mat * val;
          val = clamp(log2(val), min_ev, max_ev);
          val = (val - min_ev) / (max_ev - min_ev);
          val = agxDefaultContrastApprox(val);
          val = agx_mat_inv * val;

          vec3 lumaW = vec3(0.2126, 0.7152, 0.0722);
          float luma = dot(val, lumaW);
          val = pow(max(val, vec3(0.0)), vec3(1.06));
          val = mix(vec3(luma), val, 0.94);
          // Moody wet coastal teal-slate shadow push
          float shadowMask = 1.0 - smoothstep(0.0, 0.36, luma);
          val = mix(val, val * vec3(0.86, 0.96, 1.09), shadowMask * 0.38);
          return clamp(val, 0.0, 1.0);
        }

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        void main() {
          vec2 uv = vUv;

          // Visceral horizontal analog glitch tear during jumpscare + impact strobe
          if (uScare > 0.01 || uSignalLoss > 0.01) {
            float band = floor(uv.y * 54.0);
            float tearAmp = 0.016 * uScare + 0.032 * uStrobe + 0.055 * uSignalLoss;
            float tear = (hash12(vec2(band, floor(uTime * 42.0))) - 0.5) * tearAmp;
            uv.x = clamp(uv.x + tear, 0.001, 0.999);
          }

          vec2 fromCenter = uv - 0.5;
          float r2 = dot(fromCenter, fromCenter);

          float caAmount = 0.0014 + uDread * 0.0075 + uScare * 0.024 + uStrobe * 0.028;
          vec2 caOff = fromCenter * r2 * caAmount * 3.4;
          float r = texture2D(tDiffuse, clamp(uv + caOff, 0.001, 0.999)).r;
          float g = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).g;
          float b = texture2D(tDiffuse, clamp(uv - caOff, 0.001, 0.999)).b;

          float expMult = uExposure * mix(1.0, 0.72, uBlackout) + uLightning * 0.34;
          vec3 hdr = vec3(r, g, b) * expMult;
          hdr += vec3(0.05, 0.10, 0.22) * uLightning * 0.42;
          hdr += vec3(0.92, 0.26, 0.20) * uStrobe * 1.05;
          vec3 col = agxToneMapping(hdr);

          // Claustrophobic darkroom vignette tightening with dread
          float vigStrength = 1.08 + uDread * 0.68 + uScare * 0.92;
          float vig = clamp(1.0 - r2 * vigStrength, 0.16, 1.0);
          col *= vig;

          // Pulsing dark crimson dread rim
          float edgeMask = smoothstep(0.14, 0.52, r2);
          float pulse = 0.65 + 0.35 * sin(uTime * (4.0 + uDread * 5.0));
          col = mix(col, col * 0.35 + vec3(0.46, 0.02, 0.03) * 0.52, edgeMask * clamp(uDread * 0.75 * pulse + uScare * 0.9, 0.0, 1.0));

          // 35mm dark-room coastal film grain
          float n = hash12(gl_FragCoord.xy + fract(uTime * 29.17) * 100.0) - 0.5;
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          float gw = (uGrain + uDread * 0.028 + uScare * 0.075) * (1.0 - smoothstep(0.68, 1.0, luma));
          col = clamp(col + n * gw, 0.0, 1.0);

          // CRT "NO SIGNAL" static collapse cut at the tail of a fatal jumpscare
          if (uSignalLoss > 0.01) {
            float snow = hash12(floor(gl_FragCoord.xy * 0.5) + fract(uTime * 53.7) * 190.0);
            float scan = 0.78 + 0.22 * sin(vUv.y * 420.0 + uTime * 35.0);
            float rollBar = smoothstep(0.09, 0.0, abs(fract(vUv.y - uTime * 1.9) - 0.5));
            vec3 staticCol = vec3(snow * 0.52 * scan + rollBar * 0.22) * vec3(0.86, 0.96, 0.92);
            float collapse = smoothstep(0.62, 1.0, uSignalLoss);
            float bandMask = smoothstep(0.015, 0.002, abs(vUv.y - 0.5) - (1.0 - collapse) * 0.52);
            col = mix(col, staticCol, smoothstep(0.0, 0.68, uSignalLoss));
            col *= mix(1.0, bandMask * 0.45, collapse);
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(null);
    this.fsQuad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

const BLOOM_INPUT_TAP = 'vec4 texel = texture2D( tDiffuse, vUv );';

/**
 * Bloom blurs its input over hundreds of pixels, so one NaN/Inf texel in the scene
 * turns a window-sized block black. Drop invalid texels before the blur sees them.
 */
export function guardBloomInput(fragmentShader: string): string {
  if (!fragmentShader.includes(BLOOM_INPUT_TAP)) {
    throw new Error('Three.js bloom high-pass shader has no input tap to guard');
  }
  return fragmentShader.replace(
    BLOOM_INPUT_TAP,
    `${BLOOM_INPUT_TAP}
			if ( any( isnan( texel ) ) || any( isinf( texel ) ) ) texel = vec4( 0.0 );`,
  );
}

/**
 * Computes UnrealBloomPass target dimensions. Phones run bloom at half resolution
 * (1/4 pixels and memory) while desktop keeps full render-target resolution.
 */
export function bloomSize(width: number, height: number, phone: boolean): [number, number] {
  const w = Math.max(2, Math.floor(width));
  const h = Math.max(2, Math.floor(height));
  if (!phone) return [w, h];
  return [Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2))];
}

export interface BoothPostPipeline {
  /** The picture the scene is drawn into. */
  target: THREE.WebGLRenderTarget;
  /** One mesh for each material that makes the glow and the smooth edges, to prepare their shaders one by one. */
  effects: THREE.Scene;
  render: (params: {
    time: number;
    dread: number;
    scare: number;
    lightning: number;
    blackout: number;
    strobe?: number;
    signalLoss?: number;
    exposure?: number;
  }) => void;
  setSize: (w: number, h: number, pr: number) => void;
  dispose: () => void;
}

export function createBoothPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  lowPowerSoftwareGl = false,
  phone = PHONE,
): BoothPostPipeline {
  const pr = lowPowerSoftwareGl ? 0.5 : screenPixelRatio();
  const w = Math.max(2, Math.floor(window.innerWidth * pr));
  const h = Math.max(2, Math.floor(window.innerHeight * pr));

  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: lowPowerSoftwareGl ? THREE.UnsignedByteType : THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
  });

  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(pr);
  composer.setSize(window.innerWidth, window.innerHeight);

  const renderPass = new RenderPass(scene, camera);
  const [bw, bh] = bloomSize(w, h, phone);
  const bloomPass = lowPowerSoftwareGl ? null : new UnrealBloomPass(new THREE.Vector2(bw, bh), 0.24, 0.42, 1.25);
  if (bloomPass) {
    bloomPass.materialHighPassFilter.fragmentShader = guardBloomInput(bloomPass.materialHighPassFilter.fragmentShader);
  }
  const smaaPass = lowPowerSoftwareGl ? null : new SMAAPass();
  if (phone && smaaPass) {
    // Its edge masks fit in 8 bits; three.js gives them 16
    const { _edgesRT, _weightsRT } = smaaPass as unknown as Record<'_edgesRT' | '_weightsRT', THREE.WebGLRenderTarget>;
    for (const mask of [_edgesRT, _weightsRT]) mask.texture.type = THREE.UnsignedByteType;
  }
  const filmPass = new BoothFilmPass();

  composer.addPass(renderPass);
  if (bloomPass) {
    composer.addPass(bloomPass);
    // EffectComposer.addPass resets pass size to full buffer dimensions; re-apply bloomSize for phone half-res
    bloomPass.setSize(bw, bh);
  }
  if (smaaPass) composer.addPass(smaaPass);
  composer.addPass(filmPass);

  const glow = bloomPass as unknown as {
    separableBlurMaterials: THREE.Material[];
    compositeMaterial: THREE.Material;
    blendMaterial: THREE.Material;
  } | null;
  const edges = smaaPass as unknown as Record<'_materialEdges' | '_materialWeights' | '_materialBlend', THREE.Material> | null;
  const effectGeo = new THREE.PlaneGeometry();
  const effects = new THREE.Scene();
  for (const material of [
    ...(bloomPass ? [bloomPass.materialHighPassFilter] : []),
    ...(glow ? [...glow.separableBlurMaterials, glow.compositeMaterial, glow.blendMaterial] : []),
    ...(edges ? [edges._materialEdges, edges._materialWeights, edges._materialBlend] : []),
  ]) {
    effects.add(new THREE.Mesh(effectGeo, material));
  }

  return {
    target: composer.readBuffer,
    effects,
    render({ time, dread, scare, lightning, blackout, strobe = 0, signalLoss = 0, exposure = 1.15 }) {
      filmPass.material.uniforms.uTime.value = time;
      filmPass.material.uniforms.uDread.value = dread;
      filmPass.material.uniforms.uScare.value = scare;
      filmPass.material.uniforms.uLightning.value = lightning;
      filmPass.material.uniforms.uBlackout.value = blackout;
      filmPass.material.uniforms.uStrobe.value = strobe;
      filmPass.material.uniforms.uSignalLoss.value = signalLoss;
      filmPass.material.uniforms.uExposure.value = exposure;
      composer.render();
    },
    setSize(width, height, pixelRatio) {
      const eff = lowPowerSoftwareGl ? 0.5 : pixelRatio;
      const rw = Math.max(2, Math.floor(width * eff));
      const rh = Math.max(2, Math.floor(height * eff));
      const [nextBw, nextBh] = bloomSize(rw, rh, phone);
      composer.setPixelRatio(eff);
      composer.setSize(width, height);
      bloomPass?.setSize(nextBw, nextBh);
    },
    dispose() {
      effectGeo.dispose();
      bloomPass?.materialHighPassFilter.dispose();
      bloomPass?.dispose();
      smaaPass?.dispose();
      filmPass.dispose();
      rt.dispose();
      composer.dispose();
    },
  };
}
