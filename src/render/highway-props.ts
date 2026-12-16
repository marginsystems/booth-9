import * as THREE from 'three';
import { getCanvas2d } from './canvas-utils.ts';

/**
 * Deterministic sculpted Pacific Northwest coastal hillside & cliff embankment elevation.
 * Shared verbatim by the terrain mesh vertices and every tree/rock/root placement so no
 * tree trunk or boulder can ever float above flat asphalt.
 */
export function embankmentHeight(x: number, z: number): number {
  if (z < -5.8) {
    const d = -(z + 5.8);
    // Retained coastal earth shelf behind Route 1 concrete retaining wall (z = -5.92, coping y = 1.68 m)
    const baseShelf = 1.46;
    const slope = Math.min(3.8, Math.pow(d * 0.20, 1.12) * 1.15);
    const ridge =
      0.24 * Math.sin(x * 0.16 + z * 0.14) +
      0.14 * Math.cos(x * 0.37 - z * 0.27) +
      0.08 * Math.sin(x * 0.72 + z * 0.52);
    const blend = Math.min(1.0, d / 2.6);
    return baseShelf + slope + ridge * blend;
  }
  if (z > 4.8) {
    const d = z - 4.8;
    const slope = Math.min(3.3, Math.pow(d * 0.22, 1.12) * 1.28);
    const ridge = 0.28 * Math.sin(x * 0.21 - z * 0.19) + 0.16 * Math.cos(x * 0.44 + z * 0.31);
    const blend = Math.min(1.0, d / 2.0);
    return -0.05 + (slope + ridge * blend) * blend;
  }
  return -0.04;
}

export function makeLaneSignTexture(mode: 'open' | 'stop' | 'closed'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = getCanvas2d(c);
  ctx.fillStyle = '#090b0c';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#2b3236';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 120);

  const color = mode === 'open' ? '#3bff86' : mode === 'stop' ? '#ff2a1f' : '#ffaa22';
  const label = mode === 'open' ? 'LANE 9  ●  OPEN' : mode === 'stop' ? 'STOP  -  DO NOT ENTER' : 'ROUTE 1  -  BOOTH 9';
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.font = '700 42px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeBoothNumberSign(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = getCanvas2d(c);
  ctx.fillStyle = '#15382a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#d4d8ce';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#e8ece2';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ROUTE 1  ·  BOOTH 9', 256, 48);
  ctx.fillStyle = '#c8aa52';
  ctx.font = '700 24px monospace';
  ctx.fillText('MILEPOST 47  -  COASTAL FOGWAY', 256, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeRockslideWarningSign(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = getCanvas2d(c);
  ctx.fillStyle = '#c78c18';
  ctx.fillRect(0, 0, 256, 192);
  ctx.fillStyle = 'rgba(18, 22, 18, 0.24)';
  ctx.fillRect(0, 0, 256, 26);
  ctx.fillRect(0, 166, 256, 26);
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 236, 172);
  ctx.fillStyle = '#111214';
  ctx.textAlign = 'center';
  ctx.font = '900 30px sans-serif';
  ctx.fillText('MILE 52 CLOSED', 128, 66);
  ctx.font = '800 24px monospace';
  ctx.fillText('ROCKSLIDE AHEAD', 128, 108);
  ctx.font = '700 20px monospace';
  ctx.fillText('LOCAL PERMIT ONLY', 128, 148);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeChevronTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 160;
  const ctx = getCanvas2d(c);
  ctx.fillStyle = '#c98c16';
  ctx.fillRect(0, 0, 128, 160);
  ctx.strokeStyle = '#121314';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(84, 24);
  ctx.lineTo(36, 80);
  ctx.lineTo(84, 136);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeShutterTexture(
  heading = 'EMERGENCY LOCKDOWN',
  subheading = 'DO NOT RELEASE UNTIL ALL-CLEAR',
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = getCanvas2d(c);
  ctx.fillStyle = '#2e3336';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 24) {
    const g = ctx.createLinearGradient(0, y, 0, y + 24);
    g.addColorStop(0.0, '#171a1c');
    g.addColorStop(0.32, '#4c5256');
    g.addColorStop(0.62, '#2d3235');
    g.addColorStop(1.0, '#111315');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 512, 24);
  }
  ctx.fillStyle = '#a67414';
  ctx.fillRect(0, 444, 512, 68);
  ctx.fillStyle = '#141516';
  for (let x = -64; x < 560; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 444);
    ctx.lineTo(x + 32, 444);
    ctx.lineTo(x + 6, 512);
    ctx.lineTo(x - 26, 512);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(220, 212, 195, 0.55)';
  ctx.font = '800 32px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(heading, 256, 260);
  ctx.font = '700 20px monospace';
  ctx.fillText(subheading, 256, 294);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildEmbankmentMesh(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  segX: number,
  segZ: number,
  material: THREE.MeshStandardMaterial,
): THREE.Mesh {
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + cx;
    const wz = pos.getZ(i) + cz;
    const wy = embankmentHeight(wx, wz);
    pos.setXYZ(i, wx, wy, wz);
    uv.setXY(i, wx * 0.48, wz * 0.48);

    const edgeDist = wz < 0 ? Math.max(0, -(wz + 5.8)) : Math.max(0, wz - 4.8);
    const ditchAo = THREE.MathUtils.clamp(0.22 + edgeDist * 0.14, 0.22, 0.82);
    const mossMix = THREE.MathUtils.clamp((wy - 0.35) * 0.28, 0, 1);
    const r = THREE.MathUtils.lerp(0.42, 0.30, mossMix) * ditchAo;
    const g = THREE.MathUtils.lerp(0.44, 0.38, mossMix) * ditchAo;
    const b = THREE.MathUtils.lerp(0.42, 0.34, mossMix) * ditchAo;
    colors[i * 3 + 0] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

export function tuneMoodyScenery(
  root: THREE.Object3D | null,
  colorScale: number,
  roughnessOverride: number,
  envScale = 0.55,
  isFoliage = false,
): void {
  if (!root) return;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const raw of mats) {
      if (raw instanceof THREE.MeshStandardMaterial) {
        raw.color.multiplyScalar(colorScale);
        raw.roughness = Math.min(raw.roughness, roughnessOverride);
        raw.metalness = Math.min(raw.metalness, 0.08);
        raw.envMapIntensity = envScale;
        if (isFoliage) {
          raw.side = THREE.DoubleSide;
          if (raw.transparent || raw.alphaMap || raw.map) {
            raw.alphaTest = Math.max(raw.alphaTest, 0.42);
            raw.transparent = false;
            raw.depthWrite = true;
          }
        }
      }
    }
  });
}

export function createStormSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: { uTime: { value: number }; uLightning: { value: number } };
} {
  const uniforms = {
    uTime: { value: 0 },
    uLightning: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uLightning;
      varying vec3 vDir;

      float h21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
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
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 4; i++) {
          v += a * vn(p);
          p = p * 2.04 + vec2(9.2, 5.1);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        float elev = clamp(vDir.y, 0.0, 1.0);
        // Luminous linear-HDR nocturnal slate horizon backdrop so distant evergreen silhouettes & power lines pop!
        vec3 horizon = vec3(0.052, 0.082, 0.118);
        vec3 zenith = vec3(0.010, 0.018, 0.032);
        vec3 col = mix(horizon, zenith, pow(elev, 0.56));

        vec2 cloudUv = vDir.xz / (elev + 0.24) * 1.45 + vec2(uTime * 0.014, uTime * 0.006);
        float c1 = fbm(cloudUv);
        float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.022, 0.0));
        float clouds = smoothstep(0.28, 0.82, c1 * 0.68 + c2 * 0.32);
        float cloudVis = smoothstep(0.02, 0.24, elev);

        col += vec3(0.048, 0.074, 0.112) * clouds * cloudVis;
        float flashMask = smoothstep(0.36, 0.84, c1) * cloudVis;
        col += vec3(0.48, 0.66, 0.98) * flashMask * uLightning * 0.98;

        float plazaGlow = exp(-pow(elev * 5.2, 2.0)) * 0.42;
        col += vec3(0.095, 0.056, 0.024) * plazaGlow;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(86, 24, 16), mat);
  return { mesh, uniforms };
}
