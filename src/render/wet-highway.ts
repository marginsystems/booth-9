import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BoothManifest } from '../sim/types.ts';

export interface WetHighwaySystem {
  group: THREE.Group;
  gateArmPivot: THREE.Group;
  shutterMesh: THREE.Mesh;
  laneSignMat: THREE.MeshBasicMaterial;
  setLaneSign: (mode: 'open' | 'stop' | 'closed') => void;
  update: (params: {
    time: number;
    gateAngle: number;
    shutterPos: number;
    lightning: number;
    carX: number;
    carLightsOn: boolean;
    floodlightOn: boolean;
  }) => void;
}

function makeLaneSignTexture(mode: 'open' | 'stop' | 'closed'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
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

function makeBoothNumberSign(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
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

function makeShutterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2e3336';
  ctx.fillRect(0, 0, 512, 512);
  // Horizontal corrugated steel ribs
  for (let y = 0; y < 512; y += 24) {
    const g = ctx.createLinearGradient(0, y, 0, y + 24);
    g.addColorStop(0.0, '#171a1c');
    g.addColorStop(0.32, '#4c5256');
    g.addColorStop(0.62, '#2d3235');
    g.addColorStop(1.0, '#111315');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 512, 24);
  }
  // Warning hazard stripes along bottom slat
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
  // Stenciled emergency stamp
  ctx.fillStyle = 'rgba(220, 212, 195, 0.55)';
  ctx.font = '800 32px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('EMERGENCY LOCKDOWN', 256, 260);
  ctx.font = '700 20px monospace';
  ctx.fillText('DO NOT RELEASE UNTIL ALL-CLEAR', 256, 294);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function createWetHighwaySystem(
  manifest: BoothManifest,
  loader: GLTFLoader,
  texLoader: THREE.TextureLoader,
): Promise<WetHighwaySystem> {
  const group = new THREE.Group();
  group.name = 'WetHighwaySystem';

  // 1. Rainline-Grade Wet Coastal Asphalt Road with Dynamic Rain-Ripple Puddle Reflections!
  const [asphDiff, asphNor, asphRough] = await Promise.all([
    texLoader.loadAsync('./textures/asphalt_diff.jpg'),
    texLoader.loadAsync('./textures/asphalt_nor_gl.jpg'),
    texLoader.loadAsync('./textures/asphalt_rough.jpg'),
  ]);
  asphDiff.colorSpace = THREE.SRGBColorSpace;
  for (const t of [asphDiff, asphNor, asphRough]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(22, 6);
    t.anisotropy = 8;
  }

  const roadUniforms = {
    uTime: { value: 0 },
    uCarX: { value: 36.0 },
    uCarLights: { value: 0.0 },
    uLightning: { value: 0.0 },
  };

  const roadMat = new THREE.MeshStandardMaterial({
    map: asphDiff,
    normalMap: asphNor,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: asphRough,
    roughness: 0.36,
    metalness: 0.14,
    color: new THREE.Color(0x282d33),
    envMapIntensity: 1.35,
  });

  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = roadUniforms.uTime;
    shader.uniforms.uCarX = roadUniforms.uCarX;
    shader.uniforms.uCarLights = roadUniforms.uCarLights;
    shader.uniforms.uLightning = roadUniforms.uLightning;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoadWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRoadWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uCarX;
        uniform float uCarLights;
        uniform float uLightning;
        varying vec3 vRoadWorld;
        float rHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.5);
          return fract(p.x * p.y);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // Rain-slicked puddles catching sodium lamps & oncoming car headlights!
        float pNoise = sin(vRoadWorld.x * 0.42 + cos(vRoadWorld.z * 0.72)) * cos(vRoadWorld.z * 0.55 - vRoadWorld.x * 0.25);
        float puddle = smoothstep(-0.18, 0.52, pNoise);
        // Subtle animated raindrop ring ripples inside puddles
        vec2 rCell = floor(vRoadWorld.xz * 2.2);
        vec2 rUv = fract(vRoadWorld.xz * 2.2) - 0.5;
        float rPhase = fract(uTime * 1.45 + rHash(rCell));
        float ring = smoothstep(0.06, 0.0, abs(length(rUv) - rPhase * 0.48)) * (1.0 - rPhase);
        roughnessFactor = clamp(mix(roughnessFactor * 0.78, 0.08 + ring * 0.14, puddle), 0.07, 0.92);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Elongated wet-asphalt reflections from sodium canopy, headlights & lane stripes!
        float laneDist = abs(vRoadWorld.z + 2.55);
        float canopyPool = exp(-vRoadWorld.x * vRoadWorld.x * 0.045) * exp(-laneDist * laneDist * 0.14);
        totalEmissiveRadiance += vec3(0.42, 0.22, 0.06) * canopyPool * (0.48 + 0.52 * smoothstep(-0.2, 0.5, sin(vRoadWorld.x * 0.42 + cos(vRoadWorld.z * 0.72))));
        // Approaching car wet headlight smear ahead of bumper (-X direction!)
        float dxCar = (uCarX - 2.3) - vRoadWorld.x;
        float inFront = smoothstep(-0.5, 2.0, dxCar) * exp(-max(0.0, dxCar) * 0.095);
        float headCone = exp(-laneDist * laneDist * 0.34);
        totalEmissiveRadiance += vec3(0.95, 0.88, 0.72) * inFront * headCone * uCarLights * 0.55;
        // Double yellow highway centerline & crisp white toll stop bar!
        float stopBar = smoothstep(0.16, 0.04, abs(vRoadWorld.x + 2.15)) * smoothstep(1.35, 1.05, laneDist);
        float edgeLine1 = smoothstep(0.07, 0.02, abs(vRoadWorld.z + 1.32));
        float edgeLine2 = smoothstep(0.07, 0.02, abs(vRoadWorld.z + 3.78));
        totalEmissiveRadiance += vec3(0.18, 0.17, 0.14) * (stopBar * 0.75 + (edgeLine1 + edgeLine2) * 0.28);`,
      );
  };

  const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(130, 34), roadMat);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, -0.02, -4.0);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Dark wet gravel shoulder / coastal embankment beyond road
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x0b1012,
    roughness: 0.94,
    metalness: 0.02,
  });
  const embankment = new THREE.Mesh(new THREE.PlaneGeometry(160, 110), groundMat);
  embankment.rotation.x = -Math.PI / 2;
  embankment.position.set(0, -0.06, -16);
  group.add(embankment);

  // 2. Hydraulic Red-and-White Striped Barrier Gate Arm!
  const gateArmPivot = new THREE.Group();
  const [gx, gy, gz] = manifest.anchors.gatePivot;
  gateArmPivot.position.set(gx, gy, gz);

  const armCanvas = document.createElement('canvas');
  armCanvas.width = 256;
  armCanvas.height = 32;
  const actx = armCanvas.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    actx.fillStyle = i % 2 === 0 ? '#cc1f1a' : '#e4e8e6';
    actx.fillRect(i * 32, 0, 32, 32);
  }
  const armTex = new THREE.CanvasTexture(armCanvas);
  armTex.colorSpace = THREE.SRGBColorSpace;
  const armMat = new THREE.MeshStandardMaterial({
    map: armTex,
    roughness: 0.34,
    metalness: 0.25,
    emissive: new THREE.Color(0x240908),
    emissiveIntensity: 0.35,
  });
  const armBeam = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 2.72), armMat);
  armBeam.position.set(0, 0, -1.36);
  gateArmPivot.add(armBeam);

  // Glowing red barrier tip LED
  const tipLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.18, 0.12) }),
  );
  tipLed.position.set(0, 0.06, -1.4);
  gateArmPivot.add(tipLed);
  group.add(gateArmPivot);

  // 3. Overhead Canopy LED Lane Sign & Route 1 Booth 9 Signboard!
  const signTexOpen = makeLaneSignTexture('open');
  const signTexStop = makeLaneSignTexture('stop');
  const signTexClosed = makeLaneSignTexture('closed');
  const laneSignMat = new THREE.MeshBasicMaterial({ map: signTexOpen });

  const laneSignHousing = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.44, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x181c1e, roughness: 0.5, metalness: 0.7 }),
  );
  laneSignHousing.position.set(-2.2, 3.62, -2.55);
  laneSignHousing.rotation.y = Math.PI / 2;
  group.add(laneSignHousing);

  const laneSignFace = new THREE.Mesh(new THREE.PlaneGeometry(1.64, 0.36), laneSignMat);
  laneSignFace.position.set(-2.12, 3.62, -2.55);
  laneSignFace.rotation.y = Math.PI / 2;
  group.add(laneSignFace);

  // Exterior Booth 9 Header Sign visible from road & approach cam + Interior mini placard
  const routeSignMat = new THREE.MeshStandardMaterial({
    map: makeBoothNumberSign(),
    roughness: 0.42,
    metalness: 0.18,
    emissiveMap: makeBoothNumberSign(),
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.28,
  });
  const canopySign = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.68), routeSignMat);
  canopySign.position.set(0.0, 3.55, -4.38);
  group.add(canopySign);

  // 4. Heavy Corrugated Emergency Steel Shutter inside front booth rails!
  const shutterTex = makeShutterTexture();
  const shutterMat = new THREE.MeshStandardMaterial({
    map: shutterTex,
    roughness: 0.48,
    metalness: 0.72,
    color: 0xa6adb2,
  });
  // Slides smoothly from Y = 2.68 (tucked inside soffit) down to Y = 1.54 (sealing window!)
  const shutterMesh = new THREE.Mesh(new THREE.BoxGeometry(1.98, 1.20, 0.036), shutterMat);
  shutterMesh.position.set(0.0, 2.74, -0.87);
  shutterMesh.castShadow = true;
  shutterMesh.receiveShadow = true;
  group.add(shutterMesh);

  // 5. Dense Coastal Pine Forest + Cones + Delineators (from Rainline CC BY 4.0 scenery!)
  const loadScenery = async (url: string) => {
    try {
      const g = await loader.loadAsync(url);
      return g.scene;
    } catch {
      return null;
    }
  };
  const [pineProto, pondProto, coneProto, delinProto] = await Promise.all([
    loadScenery('./models/scenery/pine.glb'),
    loadScenery('./models/scenery/ponderosa-mature.glb'),
    loadScenery('./models/scenery/cone.glb'),
    loadScenery('./models/scenery/delineator.glb'),
  ]);

  const placeClone = (
    proto: THREE.Object3D | null,
    x: number,
    y: number,
    z: number,
    scale: number,
    yaw = 0,
  ) => {
    if (!proto) return;
    const c = proto.clone(true);
    c.position.set(x, y, z);
    c.scale.setScalar(scale);
    c.rotation.y = yaw;
    group.add(c);
  };

  // Fog-shrouded coastal pines lining the far side of Route 1 AND rear alley pine line!
  const treeSpots: Array<[number, number, number, boolean]> = [
    [-16, -9.8, 5.2, true], [-10.5, -10.6, 5.8, false], [-5.2, -9.4, 4.9, true],
    [0.8, -11.0, 6.1, false], [5.8, -9.6, 5.4, true], [11.5, -10.2, 5.9, false],
    [17.5, -9.4, 5.3, true], [23.0, -10.8, 6.2, false], [-22.0, -10.4, 5.8, false],
    // Rear alley treeline (visible through rear peephole & CAM-02!)
    [-7.5, 8.2, 5.2, true], [-2.8, 9.4, 5.9, false], [2.4, 8.8, 5.5, true], [7.8, 9.0, 5.4, false],
  ];
  for (let i = 0; i < treeSpots.length; i++) {
    const [tx, tz, sc, usePine] = treeSpots[i];
    placeClone(usePine ? pineProto : pondProto, tx, -0.28, tz, sc, i * 1.17);
  }

  // Reflective traffic cones & highway delineators along toll apron
  for (const [cx, cz] of [
    [4.4, -1.15], [6.2, -1.15], [8.0, -1.15],
    [-4.6, -1.15], [-6.8, -1.15],
    [3.8, -4.05], [-4.2, -4.05],
  ]) {
    placeClone(coneProto, cx, -0.02, cz, 0.42, cx);
  }
  for (let dx = -14; dx <= 20; dx += 4.5) {
    if (Math.abs(dx) < 4.5) continue;
    placeClone(delinProto, dx, -0.02, -4.25, 0.85, 0);
  }

  // Distant coastal red radio tower blinking in the deep fog across Route 1!
  const towerPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.14, 18, 8),
    new THREE.MeshBasicMaterial({ color: 0x0c1116 }),
  );
  towerPole.position.set(14, 8.5, -26);
  group.add(towerPole);
  const towerBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.18, 0.10) }),
  );
  towerBeacon.position.set(14, 17.5, -26);
  group.add(towerBeacon);

  // 6. GPU-Animated Volumetric Falling Coastal Rain Streaks!
  const rainCount = 950;
  const rainPos = new Float32Array(rainCount * 6);
  for (let i = 0; i < rainCount; i++) {
    const rx = (Math.random() - 0.5) * 26;
    const ry = Math.random() * 6.5;
    let rz = (Math.random() - 0.5) * 16 - 2.8;
    // Keep rain strictly outside the enclosed booth!
    if (Math.abs(rx) < 1.38 && rz > -1.12 && rz < 1.22) {
      rz = -1.6 - Math.random() * 4.5;
    }
    const len = 0.24 + Math.random() * 0.22;
    const windX = -0.05;
    rainPos[i * 6 + 0] = rx;
    rainPos[i * 6 + 1] = ry;
    rainPos[i * 6 + 2] = rz;
    rainPos[i * 6 + 3] = rx + windX;
    rainPos[i * 6 + 4] = ry - len;
    rainPos[i * 6 + 5] = rz;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uBrightness: { value: 0.42 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float speed = 9.8;
        p.y = mod(p.y - uTime * speed, 6.4) - 0.2;
        p.x = mod(p.x - uTime * 0.8 + 13.0, 26.0) - 13.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = length(mv.xyz);
        vAlpha = smoothstep(18.0, 2.0, dist) * smoothstep(0.6, 1.4, dist);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uBrightness;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(0.72, 0.80, 0.88, vAlpha * uBrightness);
      }
    `,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  group.add(rainLines);

  // Subtle exterior sodium & storm fill lights for wet asphalt, trees & approaching vehicles
  const canopySodium = new THREE.PointLight(0xff9b3d, 8.5, 16, 1.6);
  canopySodium.position.set(0.0, 3.55, -2.55);
  group.add(canopySodium);

  const rearSconceLight = new THREE.PointLight(0xff8a30, 4.2, 10, 1.6);
  rearSconceLight.position.set(0.0, 2.38, 1.55);
  group.add(rearSconceLight);

  const stormFlashLight = new THREE.DirectionalLight(0x88b4ff, 0.0);
  stormFlashLight.position.set(8, 14, -18);
  group.add(stormFlashLight);

  return {
    group,
    gateArmPivot,
    shutterMesh,
    laneSignMat,
    setLaneSign(mode) {
      laneSignMat.map = mode === 'open' ? signTexOpen : mode === 'stop' ? signTexStop : signTexClosed;
      laneSignMat.needsUpdate = true;
    },
    update({ time, gateAngle, shutterPos, lightning, carX, carLightsOn, floodlightOn }) {
      roadUniforms.uTime.value = time;
      roadUniforms.uCarX.value = carX;
      roadUniforms.uCarLights.value = carLightsOn ? 1.0 : 0.0;
      roadUniforms.uLightning.value = lightning;

      rainMat.uniforms.uTime.value = time;
      rainMat.uniforms.uBrightness.value = 0.34 + (floodlightOn ? 0.24 : 0) + lightning * 0.45;

      // Lift hydraulic barrier arm cleanly upward along Z-X plane
      gateArmPivot.rotation.x = gateAngle;

      // Drop corrugated steel emergency shutter cleanly over front service window
      shutterMesh.position.y = THREE.MathUtils.lerp(2.74, 1.54, shutterPos);

      // Blink distant radio tower beacon
      towerBeacon.visible = Math.sin(time * 2.4) > 0.25;
      stormFlashLight.intensity = lightning * 5.2;
    },
  };
}
