import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BoothManifest } from '../sim/types.ts';
import type { TextureSource } from './asset-loaders.ts';
import { getCanvas2d } from './canvas-utils.ts';
import { LOOK } from './device-look.ts';
import { timeStep } from './load-times.ts';
import { disposeObjectResources } from './render-lifecycle.ts';
import { letPageDraw } from './warm-up.ts';
import {
  buildEmbankmentMesh,
  createStormSkyDome,
  embankmentHeight,
  makeBoothNumberSign,
  makeChevronTexture,
  makeLaneSignTexture,
  makeRockslideWarningSign,
  makeShutterTexture,
  tuneMoodyScenery,
} from './highway-props.ts';
import {
  buildInstancedScenery,
  mergeStaticGeometries,
  type SceneryPlacement,
} from './static-scene.ts';
import { createLampHaloMesh, createLampPoolMesh } from './vehicle-headlights.ts';

export { embankmentHeight } from './highway-props.ts';

interface WetHighwaySystem {
  group: THREE.Group;
  gateArmPivot: THREE.Group;
  shutterMesh: THREE.Mesh;
  sideShutterLeftMesh: THREE.Mesh;
  sideShutterRightMesh: THREE.Mesh;
  dynamicObjects: readonly THREE.Object3D[];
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
  dispose: () => void;
}

export async function createWetHighwaySystem(
  manifest: BoothManifest,
  loader: GLTFLoader,
  texLoader: TextureSource,
): Promise<WetHighwaySystem> {
  const group = new THREE.Group();
  group.name = 'WetHighwaySystem';

  // 0. Moody Coastal Storm-Cloud Sky Dome (illuminates brooding clouds behind pine ridge during lightning!)
  const skyDome = createStormSkyDome();
  group.add(skyDome.mesh);

  // 1. Rainline-Grade Wet Coastal Asphalt Road trimmed cleanly to real highway width (z = -5.8 .. +4.8)!
  const loadTexSafe = async (url: string) => {
    try {
      return await texLoader.loadAsync(url);
    } catch {
      return null;
    }
  };
  const [asphDiff, asphNor, asphRough, forestDiff, forestNor] = await Promise.all([
    texLoader.loadAsync('./textures/asphalt_diff.jpg'),
    texLoader.loadAsync('./textures/asphalt_nor_gl.jpg'),
    texLoader.loadAsync('./textures/asphalt_rough.jpg'),
    loadTexSafe('./textures/forest_color.webp'),
    loadTexSafe('./textures/forest_normal.webp'),
  ]);
  asphDiff.colorSpace = THREE.SRGBColorSpace;
  for (const t of [asphDiff, asphNor, asphRough]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(22, 2.4);
    t.anisotropy = LOOK.anisotropy;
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
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: asphRough,
    roughness: 0.34,
    metalness: 0.16,
    color: new THREE.Color(0x1f242a),
    envMapIntensity: 1.42,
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
        // Rain-slicked puddles with animated circular raindrop ripples!
        float pNoise = sin(vRoadWorld.x * 0.42 + cos(vRoadWorld.z * 0.72)) * cos(vRoadWorld.z * 0.55 - vRoadWorld.x * 0.25);
        float puddle = smoothstep(-0.18, 0.52, pNoise);
        vec2 rCell = floor(vRoadWorld.xz * 2.2);
        vec2 rUv = fract(vRoadWorld.xz * 2.2) - 0.5;
        float rPhase = fract(uTime * 1.45 + rHash(rCell));
        float ring = smoothstep(0.06, 0.0, abs(length(rUv) - rPhase * 0.48)) * (1.0 - rPhase);
        roughnessFactor = clamp(mix(roughnessFactor * 0.74, 0.07 + ring * 0.14, puddle), 0.06, 0.90);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Wet-asphalt sodium puddle specular + subtle oncoming twin-beam ripple reflection + lane paint!
        float laneDist = abs(vRoadWorld.z + 2.55);
        float puddleMask = 0.42 + 0.58 * smoothstep(-0.2, 0.5, sin(vRoadWorld.x * 0.42 + cos(vRoadWorld.z * 0.72)));
        float canopyPool = exp(-vRoadWorld.x * vRoadWorld.x * 0.055) * exp(-laneDist * laneDist * 0.18);
        totalEmissiveRadiance += vec3(0.32, 0.16, 0.04) * canopyPool * puddleMask;
        // Modulated wet puddle shimmer ahead of oncoming vehicle headlights
        float dxCar = (uCarX - 2.2) - vRoadWorld.x;
        float inFront = smoothstep(-0.4, 2.2, dxCar) * exp(-max(0.0, dxCar) * 0.11);
        float headCone = exp(-laneDist * laneDist * 0.42);
        totalEmissiveRadiance += vec3(0.95, 0.86, 0.68) * inFront * headCone * puddleMask * uCarLights * 0.34;
        // Crisp weathered stop bar & coastal fog-line highway markings
        float stopBar = smoothstep(0.16, 0.04, abs(vRoadWorld.x + 2.15)) * smoothstep(1.35, 1.05, laneDist);
        float edgeLine1 = smoothstep(0.06, 0.02, abs(vRoadWorld.z + 1.32));
        float edgeLine2 = smoothstep(0.06, 0.02, abs(vRoadWorld.z + 3.78));
        totalEmissiveRadiance += vec3(0.15, 0.14, 0.12) * (stopBar * 0.72 + (edgeLine1 + edgeLine2) * 0.24);`,
      );
  };

  // Trimmed to real highway & rear lot width (z = -5.8..+4.8) so forest embankment rises right behind guardrail!
  const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(130, 10.6), roadMat);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, -0.02, -0.5);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Weathered concrete highway shoulder curb & wet drainage border flush against retaining wall gutter
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x202428, roughness: 0.68, metalness: 0.08 });
  const farCurb = new THREE.Mesh(new THREE.BoxGeometry(92, 0.18, 0.28), curbMat);
  farCurb.position.set(0, 0.02, -5.52);
  group.add(farCurb);

  // Continuous sculpted coastal hillside behind the Cycles-baked concrete retaining wall (high-detail wet basalt/earth!)
  if (forestDiff) {
    forestDiff.colorSpace = THREE.SRGBColorSpace;
    forestDiff.wrapS = THREE.RepeatWrapping;
    forestDiff.wrapT = THREE.RepeatWrapping;
    forestDiff.anisotropy = LOOK.anisotropy;
  }
  if (forestNor) {
    forestNor.wrapS = THREE.RepeatWrapping;
    forestNor.wrapT = THREE.RepeatWrapping;
    forestNor.anisotropy = LOOK.anisotropy;
  }
  const hillsideMat = new THREE.MeshStandardMaterial({
    map: forestDiff ?? undefined,
    normalMap: forestNor ?? undefined,
    normalScale: new THREE.Vector2(1.85, 1.85),
    color: new THREE.Color(0x28302a),
    roughness: 0.64,
    metalness: 0.06,
    vertexColors: true,
    envMapIntensity: 0.46,
  });
  const frontHill = buildEmbankmentMesh(-46, 46, -34, -5.95, 96, 42, hillsideMat);
  const rearHill = buildEmbankmentMesh(-26, 26, 4.65, 22, 48, 20, hillsideMat);
  group.add(frontHill, rearHill);

  // 1b. Coastline-style multiplicative sodium road pools + dual-exp optical fixture halos (ZERO extra PointLights!)
  const canopyPool = createLampPoolMesh(12.5, 7.2, [1.0, 0.66, 0.30], 2.2);
  canopyPool.position.set(0.0, -0.012, manifest.anchors.laneZ);
  const lampPoolR = createLampPoolMesh(11.5, 7.6, [1.0, 0.62, 0.26], 1.9);
  lampPoolR.position.set(9.2, -0.012, -3.2);
  const lampPoolL = createLampPoolMesh(11.5, 7.6, [1.0, 0.62, 0.26], 1.8);
  lampPoolL.position.set(-9.8, -0.012, -3.2);
  const rearPool = createLampPoolMesh(7.6, 6.2, [1.0, 0.60, 0.25], 1.6);
  rearPool.position.set(0.0, -0.012, 2.35);
  group.add(canopyPool, lampPoolR, lampPoolL, rearPool);

  // Camera-facing dual-exponential optical halos on streetlamps & canopy sodium fixtures
  const haloCanopyL = createLampHaloMesh(2.2, [1.0, 0.62, 0.22], 0.32);
  haloCanopyL.position.set(-1.6, 3.68, manifest.anchors.laneZ);
  const haloCanopyR = createLampHaloMesh(2.2, [1.0, 0.62, 0.22], 0.32);
  haloCanopyR.position.set(1.6, 3.68, manifest.anchors.laneZ);
  const haloLampR = createLampHaloMesh(3.4, [1.0, 0.58, 0.20], 0.52);
  haloLampR.position.set(9.2, 4.88, -4.3);
  const haloLampL = createLampHaloMesh(3.4, [1.0, 0.58, 0.20], 0.48);
  haloLampL.position.set(-9.8, 4.88, -4.3);
  const haloRear = createLampHaloMesh(1.9, [1.0, 0.56, 0.20], 0.34);
  haloRear.position.set(0.0, 2.38, 1.46);
  group.add(haloCanopyL, haloCanopyR, haloLampR, haloLampL, haloRear);

  // 2. Hydraulic Red-and-White Striped Barrier Gate Arm!
  const gateArmPivot = new THREE.Group();
  const [gx, gy, gz] = manifest.anchors.gatePivot;
  gateArmPivot.position.set(gx, gy, gz);

  const armCanvas = document.createElement('canvas');
  armCanvas.width = 256;
  armCanvas.height = 32;
  const actx = getCanvas2d(armCanvas);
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

  const tipLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.18, 0.12) }),
  );
  tipLed.position.set(0, 0.06, -1.4);
  gateArmPivot.add(tipLed);
  group.add(gateArmPivot);

  // 3. Overhead Canopy LED Lane Sign, Route 1 Header Sign & Weathered Highway Warning Signs!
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

  const routeSignTex = makeBoothNumberSign();
  const routeSignMat = new THREE.MeshStandardMaterial({
    map: routeSignTex,
    roughness: 0.42,
    metalness: 0.18,
    emissiveMap: routeSignTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.24,
  });
  const canopySign = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.68), routeSignMat);
  canopySign.position.set(0.0, 3.55, -4.38);
  group.add(canopySign);

  // Roadside "MILE 52 CLOSED - ROCKSLIDE" warning sign & reflective curve chevrons catching headlights!
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3b4044, roughness: 0.62, metalness: 0.68 });
  const warnTex = makeRockslideWarningSign();
  const warnSign = new THREE.Group();
  const warnPost = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 2.35, 8), postMat);
  warnPost.position.y = 1.15;
  const warnBoard = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.88, 0.03),
    new THREE.MeshStandardMaterial({ map: warnTex, roughness: 0.36, metalness: 0.18 }),
  );
  warnBoard.position.set(0, 2.05, 0.02);
  warnSign.add(warnPost, warnBoard);
  warnSign.position.set(-5.6, embankmentHeight(-5.6, -5.9) - 0.1, -5.9);
  warnSign.rotation.y = 0.28;
  group.add(warnSign);

  const chevTex = makeChevronTexture();
  const chevMat = new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.32, metalness: 0.22 });
  for (const [cx, yaw] of [[6.8, -0.34], [12.4, -0.22], [-11.8, 0.26]] as const) {
    const cg = new THREE.Group();
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 1.55, 6), postMat);
    p.position.y = 0.75;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.024), chevMat);
    b.position.set(0, 1.38, 0.02);
    cg.add(p, b);
    cg.position.set(cx, embankmentHeight(cx, -5.85) - 0.08, -5.85);
    cg.rotation.y = yaw;
    group.add(cg);
  }

  // 4. Synchronized 3-Sided Wrap-Around Corrugated Emergency Steel Blast Shutters (Front + Left + Right)!
  const shutterTex = makeShutterTexture('EMERGENCY LOCKDOWN', 'DO NOT RELEASE UNTIL ALL-CLEAR');
  const shutterMat = new THREE.MeshStandardMaterial({
    map: shutterTex,
    roughness: 0.48,
    metalness: 0.72,
    color: 0xa6adb2,
  });
  const shutterSideTex = makeShutterTexture('SIDE BLAST SHUTTER', 'PERIMETER SEALED');
  const shutterSideMat = new THREE.MeshStandardMaterial({
    map: shutterSideTex,
    roughness: 0.50,
    metalness: 0.72,
    color: 0x9aa2a8,
  });
  const shutterFrameMat = new THREE.MeshStandardMaterial({
    color: 0x22262a,
    roughness: 0.58,
    metalness: 0.78,
  });

  // Front service window shutter (x: -1.01..1.01, y: 0.97..2.11, z = -0.87)
  const shutterMesh = new THREE.Mesh(new THREE.BoxGeometry(1.98, 1.20, 0.036), shutterMat);
  shutterMesh.position.set(0.0, 2.74, -0.87);
  shutterMesh.visible = false;
  shutterMesh.castShadow = true;
  shutterMesh.receiveShadow = true;
  group.add(shutterMesh);

  // Left side window blast shutter + overhead steel roller housing + vertical guide rails (Glass_LeftSide x = -1.20, z: -0.88..0.24)
  const sideShutterLeftMesh = new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.20, 0.036), shutterSideMat);
  sideShutterLeftMesh.rotation.y = Math.PI / 2;
  sideShutterLeftMesh.position.set(-1.115, 2.74, -0.32);
  sideShutterLeftMesh.visible = false;
  sideShutterLeftMesh.receiveShadow = true;
  const sideHousingL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.19, 1.26), shutterFrameMat);
  sideHousingL.position.set(-1.115, 2.21, -0.32);
  const sideRailLF = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.20, 0.05), shutterFrameMat);
  sideRailLF.position.set(-1.115, 1.54, -0.90);
  const sideRailLR = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.20, 0.05), shutterFrameMat);
  sideRailLR.position.set(-1.115, 1.54, 0.26);
  group.add(sideShutterLeftMesh, sideHousingL, sideRailLF, sideRailLR);

  // Right side window blast shutter + overhead steel roller housing + vertical guide rails (Glass_RightSide x = +1.20, z: -0.88..0.20)
  const sideShutterRightMesh = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.20, 0.036), shutterSideMat);
  sideShutterRightMesh.rotation.y = -Math.PI / 2;
  sideShutterRightMesh.position.set(1.115, 2.74, -0.34);
  sideShutterRightMesh.visible = false;
  sideShutterRightMesh.receiveShadow = true;
  const sideHousingR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.19, 1.22), shutterFrameMat);
  sideHousingR.position.set(1.115, 2.21, -0.34);
  const sideRailRF = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.20, 0.05), shutterFrameMat);
  sideRailRF.position.set(1.115, 1.54, -0.90);
  const sideRailRR = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.20, 0.05), shutterFrameMat);
  sideRailRR.position.set(1.115, 1.54, 0.22);
  group.add(sideShutterRightMesh, sideHousingR, sideRailRF, sideRailRR);

  // 5. High-Fidelity Photogrammetry Coastal Basalt Cliffs, Sword Ferns, Mossy Boulders, Poly Haven Firs & Utility Poles!
  const loadScenery = async (url: string) => {
    try {
      const g = await loader.loadAsync(url);
      return g.scene;
    } catch {
      return null;
    }
  };
  const [
    pineProto,
    pondProto,
    firProto,
    coneProto,
    delinProto,
    logProto,
    barrelProto,
    binProto,
    coastalCliff,
    rockFaceA,
    rockFaceB,
    boulderLarge,
    rockMossSet,
    coastalFern,
    coastalShrub,
    earthRootsA,
    earthRootsB,
    deadTreeA,
    utilityPole,
  ] = await Promise.all([
    loadScenery('./models/scenery/pine.glb'),
    loadScenery('./models/scenery/ponderosa-mature.glb'),
    loadScenery('./models/scenery/coastal_fir.glb'),
    loadScenery('./models/scenery/cone.glb'),
    loadScenery('./models/scenery/delineator.glb'),
    loadScenery('./models/scenery/fallen-log.glb'),
    loadScenery('./models/scenery/trash-barrel.glb'),
    loadScenery('./models/scenery/refuse-bin.glb'),
    loadScenery('./models/scenery/coastal_cliff.glb'),
    loadScenery('./models/scenery/rock_face_a.glb'),
    loadScenery('./models/scenery/rock_face_b.glb'),
    loadScenery('./models/scenery/boulder_large.glb'),
    loadScenery('./models/scenery/rock_moss_set.glb'),
    loadScenery('./models/scenery/coastal_fern.glb'),
    loadScenery('./models/scenery/coastal_shrub.glb'),
    loadScenery('./models/scenery/earth_roots_a.glb'),
    loadScenery('./models/scenery/earth_roots_b.glb'),
    loadScenery('./models/scenery/dead_tree_a.glb'),
    loadScenery('./models/scenery/utility_pole.glb'),
  ]);

  const sceneryProtos = [
    pineProto,
    pondProto,
    firProto,
    coneProto,
    delinProto,
    logProto,
    barrelProto,
    binProto,
    coastalCliff,
    rockFaceA,
    rockFaceB,
    boulderLarge,
    rockMossSet,
    coastalFern,
    coastalShrub,
    earthRootsA,
    earthRootsB,
    deadTreeA,
    utilityPole,
  ];

  await letPageDraw();
  const built = timeStep('build highway');
  // Mood-tune all photogrammetry cliffs, rocks, ferns, shrubs & coastal firs for rain-slicked nocturnal atmosphere!
  tuneMoodyScenery(pineProto, 0.42, 0.72, 0.42, true);
  tuneMoodyScenery(pondProto, 0.40, 0.74, 0.40, true);
  tuneMoodyScenery(firProto, 0.48, 0.68, 0.46, true);
  tuneMoodyScenery(coastalFern, 0.58, 0.50, 0.64, true);
  tuneMoodyScenery(coastalShrub, 0.48, 0.60, 0.50, true);
  tuneMoodyScenery(coastalCliff, 0.46, 0.40, 0.84);
  tuneMoodyScenery(rockFaceA, 0.48, 0.42, 0.80);
  tuneMoodyScenery(rockFaceB, 0.48, 0.42, 0.80);
  tuneMoodyScenery(boulderLarge, 0.48, 0.44, 0.74);
  tuneMoodyScenery(rockMossSet, 0.52, 0.46, 0.72);
  tuneMoodyScenery(earthRootsA, 0.52, 0.64, 0.44);
  tuneMoodyScenery(earthRootsB, 0.52, 0.64, 0.44);
  tuneMoodyScenery(logProto, 0.50, 0.62, 0.42);
  tuneMoodyScenery(deadTreeA, 0.48, 0.64, 0.42);
  tuneMoodyScenery(utilityPole, 0.62, 0.72, 0.44);

  const sceneryPlacements = new Map<THREE.Object3D, SceneryPlacement[]>();
  const queueScenery = (
    proto: THREE.Object3D | null,
    x: number,
    y: number,
    z: number,
    scaleX: number,
    scaleY: number,
    scaleZ: number,
    yaw = 0,
    tiltX = 0,
    tiltZ = 0,
  ) => {
    if (!proto) return;
    let list = sceneryPlacements.get(proto);
    if (!list) {
      list = [];
      sceneryPlacements.set(proto, list);
    }
    list.push({ x, y, z, scaleX, scaleY, scaleZ, yaw, tiltX, tiltZ });
  };
  const placeClone = (
    proto: THREE.Object3D | null,
    x: number,
    y: number,
    z: number,
    scale: number,
    yaw = 0,
    tiltX = 0,
    tiltZ = 0,
  ) => {
    queueScenery(proto, x, y, z, scale, scale, scale, yaw, tiltX, tiltZ);
  };

  // A. Continuous Photogrammetry Coastal Basalt Road-Cut Cliff Wall cleanly behind the Route 1 concrete retaining wall!
  //    Single seamless 48 m hero cliff centered at x=0, z=-10.6 (frontmost edge z=-8.2 > 2.2 m behind retaining wall z=-5.92 -> ZERO clipping!)
  //    Natural road-cut height (crest ~y=4.2 m) so utility poles, sagging power lines & dense misty evergreens tower cleanly above!
  if (coastalCliff) {
    queueScenery(coastalCliff, 0.0, 0.58, -10.6, 1.12, 0.74, 0.92);
    queueScenery(coastalCliff, -14.0, 1.65, -15.4, 0.95, 0.95, 0.95, 0.06);
    queueScenery(coastalCliff, 16.0, 1.55, -15.8, 0.95, 0.95, 0.95, -0.05);

    // Rear alley cliff framing CAM-02 & rear door peephole
    placeClone(coastalCliff, 0.0, 0.25, 11.4, 0.78, Math.PI, 0.0, 0.0);
  }
  // Secondary staggered outer cliff crags tucked well behind retaining wall (z <= -9.8, zero protrusion!)
  const cliffPlacements: Array<[THREE.Object3D | null, number, number, number, number]> = [
    [rockFaceA, -15.2, -10.4, 1.15, 0.22],
    [rockFaceB, -7.8, -9.8, 1.12, 1.15],
    [rockFaceB, 7.6, -9.9, 1.12, 0.65],
    [rockFaceA, 15.6, -10.5, 1.18, 2.50],
    // Rear alley scanned cliff ledges framing CAM-02 & barred rear door peephole
    [rockFaceB, -5.8, 7.6, 1.30, 2.80],
    [rockFaceA, 5.2, 7.8, 1.30, 3.40],
  ];
  for (const [proto, rx, rz, sc, yaw] of cliffPlacements) {
    placeClone(proto, rx, embankmentHeight(rx, rz) + (rz < 0 ? 0.35 : -0.45), rz, sc, yaw);
  }

  // B. Lush Photogrammetry Mossy Boulders, Cascading Pacific Northwest Sword Ferns, Coastal Shrubs & Gnarled Roots
  //    grounded directly onto the retained embankmentHeight(x, z) shelf strictly behind the retaining wall coping!
  const ledgeBoulders: Array<[THREE.Object3D | null, number, number, number, number, number]> = [
    [rockMossSet, -7.8, -0.22, -7.35, 0.88, 0.45],
    [rockMossSet, -3.9, -0.20, -7.25, 0.76, 2.15],
    [rockMossSet, 0.6, -0.22, -7.35, 0.80, 1.10],
    [rockMossSet, 4.8, -0.20, -7.28, 0.84, 3.05],
    [rockMossSet, 9.6, -0.22, -7.40, 0.92, 0.85],
    [boulderLarge, -11.4, -0.26, -7.65, 1.05, 1.60],
    [boulderLarge, 14.2, -0.26, -7.75, 1.08, 2.40],
    [earthRootsA, -5.8, -0.24, -7.95, 0.92, 0.35],
    [earthRootsB, 2.9, -0.18, -7.85, 0.95, 1.95],
    [earthRootsA, 8.6, -0.24, -8.10, 0.92, -0.55],
    [logProto, -8.6, -0.10, -7.25, 1.18, 0.28],
    [deadTreeA, 7.4, -0.24, -8.45, 0.95, -0.48],
    // Rear alley ground dressings
    [rockMossSet, -3.4, -0.12, 6.6, 0.92, 2.85],
    [rockMossSet, 3.6, -0.12, 6.8, 0.88, 1.45],
    [logProto, 4.4, -0.15, 6.4, 1.10, 0.85],
  ];
  for (const [proto, bx, yOff, bz, sc, yaw] of ledgeBoulders) {
    placeClone(proto, bx, embankmentHeight(bx, bz) + yOff, bz, sc, yaw);
  }

  // Dense lush Pacific Northwest sword ferns gently cascading along the retaining wall coping & cliff edge!
  const fernSpots: Array<[number, number, number, number, number]> = [
    [-9.6, 0.02, -6.42, 1.28, 0.4], [-7.8, 0.02, -6.38, 1.20, 1.7], [-6.1, 0.02, -6.35, 1.32, 2.8],
    [-4.5, 0.02, -6.38, 1.22, 0.9], [-2.9, 0.02, -6.36, 1.34, 2.1], [-1.4, 0.02, -6.38, 1.26, 3.6],
    [0.1, 0.02, -6.35, 1.38, 1.1], [1.6, 0.02, -6.38, 1.24, 2.4], [3.1, 0.02, -6.36, 1.32, 0.5],
    [4.6, 0.02, -6.38, 1.28, 1.9], [6.2, 0.02, -6.40, 1.34, 3.1], [8.1, 0.02, -6.42, 1.26, 0.8],
    [10.2, 0.02, -6.45, 1.36, 2.5], [12.4, 0.02, -6.48, 1.28, 1.3],
    // Mid-slope cliff-ledge fern clusters
    [-4.2, 0.16, -8.35, 1.45, 1.4], [-0.4, 0.18, -8.45, 1.52, 2.9], [3.4, 0.16, -8.40, 1.45, 0.6],
    [7.2, 0.16, -8.50, 1.42, 2.2],
  ];
  for (const [fx, yOff, fz, sc, yaw] of fernSpots) {
    placeClone(coastalFern, fx, embankmentHeight(fx, fz) + yOff, fz, sc, yaw, 0.12);
  }

  // Dense wet coastal shrubs framing the cliff shoulder & highway flanks
  const shrubSpots: Array<[number, number, number, number, number]> = [
    [-11.2, -0.14, -7.15, 1.20, 0.7], [-6.8, -0.12, -7.10, 1.10, 2.2], [-3.8, -0.12, -7.25, 1.02, 1.3],
    [-0.9, -0.12, -7.35, 1.08, 3.1], [2.4, -0.12, -7.25, 1.12, 0.4], [5.4, -0.12, -7.15, 1.08, 2.6],
    [9.4, -0.14, -7.20, 1.22, 1.8], [13.8, -0.14, -7.30, 1.26, 0.9],
    [-4.2, -0.10, 6.9, 1.15, 1.5],
    [3.8, -0.10, 7.1, 1.20, 2.8],
  ];
  for (const [sx, yOff, sz, sc, yaw] of shrubSpots) {
    placeClone(coastalShrub, sx, embankmentHeight(sx, sz) + yOff, sz, sc, yaw);
  }

  // C. Weathered Coastal Wooden Highway Utility Poles + Sagging Catenary Wet Power Lines framed cleanly in upper window mist!
  const poleXs = [-14.2, -3.55, 4.95, 15.2];
  const poleZ = -7.05;
  const poleScale = 0.62;
  const poleBaseYs = poleXs.map((px) => embankmentHeight(px, poleZ) - 0.36);
  for (let i = 0; i < poleXs.length; i++) {
    placeClone(utilityPole, poleXs[i], poleBaseYs[i], poleZ, poleScale, i % 2 === 0 ? 0.03 : -0.03);
  }
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x090e14 });
  const wireGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < poleXs.length - 1; i++) {
    const x0 = poleXs[i];
    const x1 = poleXs[i + 1];
    const y0 = poleBaseYs[i];
    const y1 = poleBaseYs[i + 1];
    for (const [dz, dy, sag] of [[-0.44, 3.96, 0.44], [0.0, 4.08, 0.38], [0.44, 3.96, 0.46]] as const) {
      const midX = (x0 + x1) * 0.5;
      const midY = (y0 + y1) * 0.5 + dy - sag;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x0, y0 + dy, poleZ + dz),
        new THREE.Vector3(midX, midY, poleZ + dz),
        new THREE.Vector3(x1, y1 + dy, poleZ + dz),
      );
      wireGeos.push(new THREE.TubeGeometry(curve, 16, 0.015, 4, false));
    }
  }
  const mergedWireGeo = mergeStaticGeometries(wireGeos);
  if (mergedWireGeo) {
    const wireMesh = new THREE.Mesh(mergedWireGeo, wireMat);
    wireMesh.name = 'CatenaryPowerLines';
    group.add(wireMesh);
  } else {
    for (const g of wireGeos) {
      group.add(new THREE.Mesh(g, wireMat));
    }
  }

  // D. Dense 3-Tier Pacific Northwest Evergreen Wall (Poly Haven Volumetric Coastal Firs + Tall Mist Silhouettes!)
  const frontFirs: Array<[number, number, number, number]> = [
    // Tier 1: Hero volumetric Poly Haven coastal firs crowning the basalt cliff crest (z = -9.6..-11.6)
    [-17.5, -10.2, 6.2, 0.4], [-13.0, -9.8, 6.8, 1.9], [-8.8, -10.0, 6.4, 3.1],
    [-5.0, -9.9, 6.6, 0.8], [-2.2, -10.2, 7.0, 2.3], [0.8, -10.4, 7.2, 1.2],
    [3.8, -10.0, 6.5, 2.9], [7.2, -10.1, 7.0, 0.5], [11.2, -10.2, 6.8, 2.1],
    [15.4, -10.4, 6.6, 3.5], [20.0, -10.5, 7.0, 1.4],
    // Tier 2: Dense mid-canyon coastal fir & pine canopy wall silhouetted cleanly in luminous coastal mist (z = -13.2..-16.2)
    [-20.5, -13.8, 8.2, 1.1], [-15.5, -13.5, 8.8, 2.7], [-11.0, -14.0, 8.4, 0.6],
    [-6.8, -13.6, 9.0, 2.0], [-3.2, -14.2, 9.2, 3.3], [0.4, -13.8, 8.8, 1.5],
    [3.9, -14.3, 9.0, 0.3], [7.5, -13.7, 8.5, 2.4], [11.5, -14.1, 8.9, 1.0],
    [16.0, -13.9, 8.4, 2.8], [21.0, -14.4, 8.8, 0.9],
  ];
  for (let i = 0; i < frontFirs.length; i++) {
    const [tx, tz, sc, yaw] = frontFirs[i];
    const ty = embankmentHeight(tx, tz) - 0.35;
    const useFir = tz > -12.0 || i % 2 === 0;
    const proto = useFir ? (firProto ?? pondProto) : (pondProto ?? pineProto);
    // Normalize ponderosa (1.47 m native) vs coastal_fir (1.0 m native) so canopy crown heights interlock naturally
    const adjScale = useFir ? sc : sc * 0.72;
    placeClone(proto, tx, ty, tz, adjScale, yaw, 0.015 * Math.sin(i), 0.015 * Math.cos(i));
  }

  // Tier 3: Towering dark coastal ridge treeline looming out of storm fog behind lightning flashes (z = -18.5..-22.0)
  const ridgeTrees: Array<[number, number, number, boolean]> = [
    [-19.0, -19.0, 7.6, true], [-12.5, -18.6, 8.4, false], [-6.2, -19.2, 8.0, true],
    [-0.8, -18.8, 8.6, false], [5.0, -19.4, 8.2, true], [11.2, -19.0, 8.4, false],
    [17.8, -19.6, 7.8, true],
  ];
  for (let i = 0; i < ridgeTrees.length; i++) {
    const [tx, tz, sc, usePine] = ridgeTrees[i];
    placeClone(usePine ? (pineProto ?? firProto) : (pondProto ?? firProto), tx, embankmentHeight(tx, tz) - 0.45, tz, sc, i * 1.43);
  }

  // E. Dense Grounded Rear Alley Evergreen Wall (framing CAM-02 & Rear Door Peephole!)
  const rearTrees: Array<[number, number, number, boolean]> = [
    [-10.2, 8.4, 6.4, false], [-6.4, 8.2, 6.8, true], [-2.8, 8.8, 7.2, false],
    [0.8, 9.4, 7.4, true], [3.8, 8.8, 6.8, false], [7.4, 8.6, 6.9, true],
    [10.8, 9.2, 6.5, false], [-7.8, 13.0, 8.2, true], [-1.8, 13.6, 8.6, false],
    [4.4, 13.4, 8.4, true], [9.2, 13.6, 7.9, false],
  ];
  for (let i = 0; i < rearTrees.length; i++) {
    const [tx, tz, sc, useFir] = rearTrees[i];
    placeClone(useFir ? (firProto ?? pondProto) : (pondProto ?? pineProto), tx, embankmentHeight(tx, tz) - 0.50, tz, sc, i * 1.61);
  }

  // Weathered 2K toll-plaza utility drums & refuse bin grounding Booth 9 exterior & rear alley!
  placeClone(barrelProto, -2.15, -0.02, 1.72, 1.0, 0.7);
  placeClone(barrelProto, 3.15, -0.02, -4.52, 1.0, 2.1);
  placeClone(binProto, 2.35, -0.02, 1.95, 0.95, -0.45);

  // Reflective 2K traffic cones & highway delineators along toll apron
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

  for (const [proto, placements] of sceneryPlacements) {
    const batches = buildInstancedScenery(proto, placements);
    if (batches.length > 0) {
      group.add(...batches);
    }
  }

  // Distant coastal red radio tower blinking high above the dark mountain pine ridge!
  const towerPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.15, 22, 8),
    new THREE.MeshBasicMaterial({ color: 0x090d12 }),
  );
  towerPole.position.set(14, 11.5, -28);
  group.add(towerPole);
  const towerBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.16, 0.08) }),
  );
  towerBeacon.position.set(14, 22.4, -28);
  group.add(towerBeacon);

  // Single lightning flash DirectionalLight (intensity === 0 normally -> skipped cleanly by installDarkLightSkip!)
  const stormFlashLight = new THREE.DirectionalLight(0x88b4ff, 0.0);
  stormFlashLight.position.set(8, 16, -20);
  group.add(stormFlashLight);

  let lastLaneMode: 'open' | 'stop' | 'closed' = 'open';

  built();
  return {
    group,
    gateArmPivot,
    shutterMesh,
    sideShutterLeftMesh,
    sideShutterRightMesh,
    dynamicObjects: [gateArmPivot, shutterMesh, sideShutterLeftMesh, sideShutterRightMesh, towerBeacon],
    laneSignMat,
    setLaneSign(mode) {
      if (mode === lastLaneMode) return;
      lastLaneMode = mode;
      laneSignMat.map = mode === 'open' ? signTexOpen : mode === 'stop' ? signTexStop : signTexClosed;
      laneSignMat.needsUpdate = true;
    },
    update({ time, gateAngle, shutterPos, lightning, carX, carLightsOn }) {
      roadUniforms.uTime.value = time;
      roadUniforms.uCarX.value = carX;
      roadUniforms.uCarLights.value = carLightsOn ? 1.0 : 0.0;
      roadUniforms.uLightning.value = lightning;
      skyDome.uniforms.uTime.value = time;
      skyDome.uniforms.uLightning.value = lightning;

      gateArmPivot.rotation.x = gateAngle;

      // Synchronized 3-window lockdown drop with subtle mechanical stagger across front, left & right steel panels
      const pFront = THREE.MathUtils.clamp(shutterPos, 0, 1);
      const pLeft = THREE.MathUtils.clamp((shutterPos - 0.06) / 0.94, 0, 1);
      const pRight = THREE.MathUtils.clamp((shutterPos - 0.10) / 0.90, 0, 1);
      shutterMesh.visible = pFront > 0.012;
      shutterMesh.position.y = THREE.MathUtils.lerp(2.74, 1.54, pFront);
      sideShutterLeftMesh.visible = pLeft > 0.012;
      sideShutterLeftMesh.position.y = THREE.MathUtils.lerp(2.74, 1.54, pLeft);
      sideShutterRightMesh.visible = pRight > 0.012;
      sideShutterRightMesh.position.y = THREE.MathUtils.lerp(2.74, 1.54, pRight);

      towerBeacon.visible = Math.sin(time * 2.4) > 0.25;
      stormFlashLight.intensity = lightning * 5.8;
    },
    dispose() {
      signTexOpen.dispose();
      signTexStop.dispose();
      signTexClosed.dispose();
      disposeObjectResources(group);
      for (const proto of sceneryProtos) {
        if (proto) disposeObjectResources(proto);
      }
    },
  };
}
