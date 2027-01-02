import * as THREE from 'three';
import { uiText } from '../ui/key-hints.ts';
import { getCanvas2d } from './canvas-utils.ts';

function makeGaugeDialTexture(title: string, unit: string, invertedDanger = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = getCanvas2d(c);

  // Warm dark vintage instrument dial face
  const bg = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  bg.addColorStop(0, '#1e221e');
  bg.addColorStop(0.82, '#111512');
  bg.addColorStop(1, '#080a09');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle amber inner perimeter ring
  ctx.strokeStyle = 'rgba(245, 192, 108, 0.32)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 110, 0, Math.PI * 2);
  ctx.stroke();

  // Arc zones (-135 deg to +135 deg)
  const startA = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  const drawZone = (t0: number, t1: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(128, 128, 86, startA + sweep * t0, startA + sweep * t1);
    ctx.stroke();
  };
  if (invertedDanger) {
    // Battery: low = red, mid = amber, high = emerald
    drawZone(0.0, 0.28, '#dc2626');
    drawZone(0.28, 0.56, '#d97706');
    drawZone(0.56, 1.0, '#16a34a');
  } else {
    // Heat / Coil: low = emerald, mid = amber, high = red
    drawZone(0.0, 0.55, '#16a34a');
    drawZone(0.55, 0.78, '#d97706');
    drawZone(0.78, 1.0, '#dc2626');
  }

  // Crisp radial graduation ticks
  for (let i = 0; i <= 12; i++) {
    const a = startA + (sweep * i) / 12;
    const major = i % 3 === 0;
    const r0 = major ? 66 : 74;
    const r1 = 96;
    ctx.strokeStyle = major ? '#f3e7c8' : 'rgba(235, 224, 196, 0.55)';
    ctx.lineWidth = major ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    ctx.lineTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#efe2c0';
  ctx.font = '900 26px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 186);
  ctx.fillStyle = '#d4a352';
  ctx.font = '700 20px monospace';
  ctx.fillText(unit, 128, 212);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWarningPlacardTexture(
  header: string,
  sub: string,
  stripeColor: string,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = getCanvas2d(c);

  ctx.fillStyle = '#181a1c';
  ctx.fillRect(0, 0, 256, 96);

  // Industrial diagonal hazard stripes along top & bottom borders
  ctx.fillStyle = stripeColor;
  for (let x = -32; x < 288; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 14, 0);
    ctx.lineTo(x + 4, 14);
    ctx.lineTo(x - 10, 14);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x, 82);
    ctx.lineTo(x + 14, 82);
    ctx.lineTo(x + 4, 96);
    ctx.lineTo(x - 10, 96);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#ece6d4';
  ctx.font = '900 24px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(header, 128, 48);
  ctx.fillStyle = stripeColor;
  ctx.font = '700 15px monospace';
  ctx.fillText(sub, 128, 70);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface AnalogGaugeBinnacle {
  group: THREE.Group;
  dynamicObjects: readonly THREE.Object3D[];
  update: (params: {
    battery01: number;
    floodHeat: number;
    deadboltHeat: number;
    breakerTripped: boolean;
  }) => void;
}

/**
 * Brushed dark-anodized silkscreened industrial faceplate + auxiliary chrome toggle switches,
 * perforated speaker louver & serial tag mounted flush onto the 32.8-degree sloped console deck.
 */
export function createConsoleFaceplateDeck(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ConsoleFaceplateDeck';

  const c = document.createElement('canvas');
  // 1024x316 matches PlaneGeometry(0.752, 0.232) at exact 3.24:1 aspect (zero horizontal stretch!)
  c.width = 1024;
  c.height = 316;
  const ctx = getCanvas2d(c);

  // Brushed dark charcoal anodized-aluminum base
  const bg = ctx.createLinearGradient(0, 0, 0, 316);
  bg.addColorStop(0, '#22282d');
  bg.addColorStop(0.5, '#191e22');
  bg.addColorStop(1, '#13171a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 316);

  // Subtle horizontal brushed-metal grain lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
  for (let y = 0; y < 316; y += 2) {
    ctx.fillRect(0, y, 1024, 1);
  }

  // Machined outer panel border & recessed technical section frames
  ctx.strokeStyle = 'rgba(180, 194, 202, 0.28)';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, 1004, 296);

  // Left-margin perforated intercom speaker grille slots
  ctx.fillStyle = '#090c0e';
  for (let row = 0; row < 9; row++) {
    ctx.fillRect(34, 112 + row * 10, 62, 4);
  }
  ctx.fillStyle = 'rgba(210, 222, 226, 0.55)';
  ctx.font = '700 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('SPKR', 65, 104);

  // Riveted brushed-aluminum CALTRANS serial badge on upper-right flank
  ctx.fillStyle = '#8b949b';
  ctx.fillRect(904, 106, 88, 44);
  ctx.fillStyle = '#14181b';
  ctx.fillRect(908, 110, 80, 36);
  ctx.fillStyle = '#d7e0e4';
  ctx.font = '800 12px monospace';
  ctx.fillText('BOOTH 09', 948, 125);
  ctx.fillStyle = '#e69b28';
  ctx.font = '700 11px monospace';
  ctx.fillText('TB-94', 948, 140);

  // Silkscreened section labels separating telemetry, auxiliary switches, and lane disposition
  ctx.strokeStyle = 'rgba(210, 220, 224, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(116, 94);
  ctx.lineTo(892, 94);
  ctx.moveTo(116, 208);
  ctx.lineTo(892, 208);
  ctx.stroke();

  ctx.fillStyle = 'rgba(222, 232, 228, 0.62)';
  ctx.font = '800 13px monospace';
  ctx.fillText('FLOOD TEMP', 228, 84);
  ctx.fillText('INTERCOM VU', 512, 84);
  ctx.fillStyle = '#ef4444';
  ctx.fillText('LOCKDOWN GUARD', 792, 84);

  // Diagonal hazard caution border framing the [SPACE] SHUTTER switch bay!
  ctx.save();
  ctx.beginPath();
  ctx.rect(658, 102, 240, 96);
  ctx.clip();
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 8;
  for (let x = 630; x < 1010; x += 22) {
    ctx.beginPath();
    ctx.moveTo(x, 96);
    ctx.lineTo(x - 104, 204);
    ctx.stroke();
  }
  ctx.fillStyle = '#181c20';
  ctx.fillRect(668, 110, 220, 80);
  ctx.restore();

  ctx.fillStyle = 'rgba(218, 226, 222, 0.56)';
  ctx.font = '800 12px monospace';
  ctx.fillText('ROUTE 1 · LANE DISPOSITION', 512, 223);

  // Auxiliary toggle labels on right lower flank
  ctx.font = '700 11px monospace';
  ctx.fillText('HEAT', 948, 188);
  ctx.fillText('AUX', 948, 244);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.752, 0.232),
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.44,
      metalness: 0.64,
    }),
  );
  plate.rotation.x = -Math.PI / 2;
  plate.position.set(0, 0.002, 0);
  group.add(plate);

  // 2 physical brushed-chrome toggle switches & glowing amber 24V bus pilot jewel on console right flank
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ac, roughness: 0.22, metalness: 0.94 });
  const nutGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.005, 6);
  const stalkGeo = new THREE.CylinderGeometry(0.0024, 0.0032, 0.020, 8);
  const tipGeo = new THREE.SphereGeometry(0.0042, 8, 8);
  for (const [tz, tilt] of [[0.012, -0.32], [0.056, 0.28]] as const) {
    const tg = new THREE.Group();
    tg.position.set(0.326, 0.004, tz);
    const nut = new THREE.Mesh(nutGeo, chromeMat);
    const lever = new THREE.Group();
    lever.rotation.x = tilt;
    const stalk = new THREE.Mesh(stalkGeo, chromeMat);
    stalk.position.y = 0.010;
    const tip = new THREE.Mesh(tipGeo, chromeMat);
    tip.position.y = 0.020;
    lever.add(stalk, tip);
    tg.add(nut, lever);
    group.add(tg);
  }

  // Amber 24V power pilot jewel & 6 brushed stainless panel fasteners
  const pilotRing = new THREE.Mesh(new THREE.TorusGeometry(0.007, 0.0018, 8, 12), chromeMat);
  pilotRing.rotation.x = Math.PI / 2;
  pilotRing.position.set(-0.326, 0.005, 0.072);
  const pilotLens = new THREE.Mesh(
    new THREE.SphereGeometry(0.0055, 10, 8),
    new THREE.MeshStandardMaterial({
      color: 0x5c3608,
      emissive: new THREE.Color(0xffaa2b),
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  );
  pilotLens.position.set(-0.326, 0.004, 0.072);
  group.add(pilotRing, pilotLens);

  const screwGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 0.004, 6);
  for (const sx of [-0.362, 0.0, 0.362]) {
    for (const sz of [-0.106, 0.106]) {
      const sc = new THREE.Mesh(screwGeo, chromeMat);
      sc.position.set(sx, 0.004, sz);
      group.add(sc);
    }
  }

  return group;
}

/**
 * Tilted cast-steel upper instrument binnacle integrated cleanly at the top brow of the
 * 32.8-degree sloped console (100% unobstructed above all switches!), housing 3 live backlit
 * analog dial gauges (BATTERY 24V, FLOOD C, MAG COIL) with rotating needles.
 */
export function createAnalogGaugeBinnacle(): AnalogGaugeBinnacle {
  const group = new THREE.Group();
  // Sleek low-profile instrument pod tucked seamlessly along the upper console brow (leaves pass slot 100% visible!)
  group.position.set(0.0, 0.024, -0.095);
  group.rotation.x = -0.26;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1b2126,
    roughness: 0.38,
    metalness: 0.84,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x4b555d,
    roughness: 0.26,
    metalness: 0.90,
  });
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x6c7780,
    roughness: 0.22,
    metalness: 0.92,
  });
  const needleMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.36, 0.14) });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdce8ee,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.16,
  });

  // Compact factory-integrated metal instrument pod + machined brushed top trim & anti-glare visor
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.326, 0.060, 0.038), steelMat);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.336, 0.005, 0.052), steelMat);
  visor.position.set(0, 0.031, 0.008);
  const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(0.336, 0.0028, 0.004), trimMat);
  frontTrim.position.set(0, 0.031, 0.034);
  group.add(body, visor, frontTrim);

  const specs: Array<{ x: number; title: string; unit: string; inv: boolean }> = [
    { x: -0.104, title: 'BATT', unit: '24V DC', inv: true },
    { x: 0.0, title: 'FLOOD', unit: 'TEMP C', inv: false },
    { x: 0.104, title: 'COIL', unit: 'MAG C', inv: false },
  ];

  const dials: Array<{ needlePivot: THREE.Group; faceMat: THREE.MeshStandardMaterial; curAngle: number }> = [];
  const bezelGeo = new THREE.TorusGeometry(0.0255, 0.0035, 10, 24);
  const faceGeo = new THREE.CircleGeometry(0.0242, 24);
  const glassGeo = new THREE.CircleGeometry(0.0252, 20);
  const pinGeo = new THREE.CylinderGeometry(0.0034, 0.0034, 0.005, 10);
  const needleGeo = new THREE.BoxGeometry(0.0020, 0.018, 0.0016);

  for (const sp of specs) {
    const dialGroup = new THREE.Group();
    dialGroup.position.set(sp.x, 0.0, 0.022);

    const tex = makeGaugeDialTexture(sp.title, sp.unit, sp.inv);
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(0xffbe66),
      emissiveIntensity: 0.56,
      roughness: 0.58,
      metalness: 0.05,
    });
    const face = new THREE.Mesh(faceGeo, faceMat);
    const bezel = new THREE.Mesh(bezelGeo, bezelMat);
    bezel.position.z = 0.002;

    const needlePivot = new THREE.Group();
    needlePivot.position.z = 0.004;
    const needle = new THREE.Mesh(needleGeo, needleMat);
    needle.position.y = 0.0085;
    needlePivot.add(needle);

    const pin = new THREE.Mesh(pinGeo, bezelMat);
    pin.rotation.x = Math.PI / 2;
    pin.position.z = 0.005;

    const glass = new THREE.Mesh(glassGeo, glassMat);
    glass.position.z = 0.0065;

    dialGroup.add(face, bezel, needlePivot, pin, glass);
    group.add(dialGroup);
    dials.push({ needlePivot, faceMat, curAngle: 0 });
  }

  return {
    group,
    dynamicObjects: dials.map((d) => d.needlePivot),
    update({ battery01, floodHeat, deadboltHeat, breakerTripped }) {
      const vals = [
        breakerTripped ? 0.04 : Math.max(0, Math.min(1, battery01)),
        breakerTripped ? 0.0 : Math.max(0, Math.min(1, floodHeat)),
        breakerTripped ? 0.0 : Math.max(0, Math.min(1, deadboltHeat)),
      ];
      for (let i = 0; i < dials.length; i++) {
        const d = dials[i];
        // Map 0..1 across -135 deg (+2.35 rad CCW) to +135 deg (-2.35 rad CW)
        const target = THREE.MathUtils.lerp(2.25, -2.25, vals[i]);
        d.curAngle = THREE.MathUtils.lerp(d.curAngle, target, 0.18);
        d.needlePivot.rotation.z = d.curAngle;
        d.faceMat.emissiveIntensity = breakerTripped ? 0.04 : 0.60;
      }
    },
  };
}

/**
 * Builds a tactile 3D helical coiled black rubber handset cord snaking from the sloped
 * control console's left cheek across the counter to the vintage VHF dispatch radio.
 */
export function createCoiledHandsetCord(): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  const start = new THREE.Vector3(-0.408, 0.962, -0.39);
  const mid = new THREE.Vector3(-0.57, 0.918, -0.32);
  const end = new THREE.Vector3(-0.73, 0.945, -0.28);
  const spine = new THREE.QuadraticBezierCurve3(start, mid, end);

  const turns = 15;
  const totalSteps = turns * 8;
  const coilRadius = 0.0095;
  const tmpP = new THREE.Vector3();
  const tmpT = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const normal = new THREE.Vector3();

  for (let i = 0; i <= totalSteps; i++) {
    const t = i / totalSteps;
    spine.getPoint(t, tmpP);
    spine.getTangent(t, tmpT).normalize();
    side.crossVectors(tmpT, up).normalize();
    normal.crossVectors(side, tmpT).normalize();
    // Taper coil cleanly into straight plugs at both ends
    const env = Math.sin(Math.min(1, t * 7) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - t) * 7) * Math.PI * 0.5);
    const angle = t * turns * Math.PI * 2;
    const p = tmpP
      .clone()
      .addScaledVector(side, Math.cos(angle) * coilRadius * env)
      .addScaledVector(normal, Math.sin(angle) * coilRadius * env);
    p.y = Math.max(0.913, p.y);
    pts.push(p);
  }

  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, totalSteps, 0.0028, 6, false);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x111315,
    roughness: 0.55,
    metalness: 0.14,
  });
  return new THREE.Mesh(geo, mat);
}

export interface MachinedMagLockSystem {
  group: THREE.Group;
  hitMeshes: THREE.Object3D[];
  dynamicObjects: readonly THREE.Object3D[];
  update: (params: {
    time: number;
    locked: boolean;
    heat: number;
    overheated: boolean;
    breakerTripped: boolean;
  }) => void;
}

/**
 * Heavy-duty industrial electromagnetic rear door deadbolt assembly:
 * bolted hammered-steel chassis, 4 hex lag bolts, stenciled 240V placard, ribbed copper-wound
 * solenoid coil housing (glows orange-red when hot!), machined brass sliding bolt & pocket keeper,
 * armored conduit feeding into Rear_JunctionBox_Mag, and caged Fresnel pilot jewel lamp.
 */
export function createMachinedMagLockAssembly(): MachinedMagLockSystem {
  const group = new THREE.Group();
  // Flush with the recessed armored rear steel door (interior face at z = 1.024)
  group.position.set(-0.26, 1.24, 1.016);

  const castIronMat = new THREE.MeshStandardMaterial({ color: 0x262c32, roughness: 0.44, metalness: 0.80 });
  const darkRecessMat = new THREE.MeshStandardMaterial({ color: 0x0b0e11, roughness: 0.78, metalness: 0.35 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x6c757d, roughness: 0.28, metalness: 0.90 });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc99a38,
    roughness: 0.26,
    metalness: 0.88,
    emissive: new THREE.Color(0x221404),
    emissiveIntensity: 0.16,
  });
  const coilCopperMat = new THREE.MeshStandardMaterial({
    color: 0x9b4b24,
    roughness: 0.34,
    metalness: 0.82,
    emissive: new THREE.Color(0xff420a),
    emissiveIntensity: 0.0,
  });

  // Main bolted chassis plate + brushed perimeter flange + steel jamb strike pocket on door frame
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.150, 0.026), castIronMat);
  const flange = new THREE.Mesh(new THREE.BoxGeometry(0.292, 0.162, 0.010), steelMat);
  flange.position.z = 0.008;

  const keeper = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.104, 0.056), castIronMat);
  keeper.position.set(-0.162, -0.012, -0.018);
  const keeperPocket = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.044, 0.036), darkRecessMat);
  keeperPocket.position.set(-0.128, -0.012, -0.026);
  const keeperTrim = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.110, 0.010), steelMat);
  keeperTrim.position.set(-0.162, -0.012, 0.006);

  // 4 stainless corner hex lag bolts
  const boltGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.014, 6);
  for (const bx of [-0.118, 0.118]) {
    for (const by of [-0.056, 0.056]) {
      const bolt = new THREE.Mesh(boltGeo, steelMat);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(bx, by, -0.017);
      group.add(bolt);
    }
  }

  // Stenciled 240V MAG-LOCK warning placard
  const placardTex = makeWarningPlacardTexture('240V MAG-LOCK', uiText('THERMAL HOLD [L]'), '#e69b28');
  const placard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.184, 0.054),
    new THREE.MeshStandardMaterial({
      map: placardTex,
      emissiveMap: placardTex,
      emissive: new THREE.Color(0xffd28a),
      emissiveIntensity: 0.24,
      roughness: 0.48,
      metalness: 0.18,
    }),
  );
  placard.position.set(0.012, 0.038, -0.0145);
  placard.rotation.y = Math.PI;

  // Ribbed copper solenoid coil cylinder + steel cooling fins
  const solenoidGroup = new THREE.Group();
  solenoidGroup.position.set(0.068, -0.022, -0.030);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.102, 16), coilCopperMat);
  core.rotation.z = Math.PI / 2;
  solenoidGroup.add(core);
  const finGeo = new THREE.CylinderGeometry(0.033, 0.033, 0.006, 16);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(finGeo, castIronMat);
    fin.rotation.z = Math.PI / 2;
    fin.position.x = i * 0.019;
    solenoidGroup.add(fin);
  }

  // Brushed-steel sliding deadbolt guide rails + machined brass bolt bar & knurled grip
  const guideT = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.008, 0.032), steelMat);
  guideT.position.set(-0.04, 0.002, -0.024);
  const guideB = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.008, 0.032), steelMat);
  guideB.position.set(-0.04, -0.046, -0.024);

  const slideGroup = new THREE.Group();
  slideGroup.position.set(0.02, -0.022, -0.030);
  const slideBar = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.032, 0.028), brassMat);
  const knobStem = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.026, 10), steelMat);
  knobStem.rotation.x = Math.PI / 2;
  knobStem.position.set(0.024, 0.0, -0.020);
  const knobHead = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.042, 12), brassMat);
  knobHead.position.set(0.024, 0.0, -0.034);
  slideGroup.add(slideBar, knobStem, knobHead);

  // Armored horizontal flex-conduit coupling into Rear_JunctionBox_Mag (world x=-0.50, y=1.28)
  const conduitCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.14, 0.048, -0.012),
    new THREE.Vector3(-0.20, 0.068, -0.034),
    new THREE.Vector3(-0.24, 0.040, -0.040),
  );
  const conduit = new THREE.Mesh(new THREE.TubeGeometry(conduitCurve, 12, 0.0075, 8, false), steelMat);

  // Recessed dark-steel caged industrial Fresnel pilot jewel lamp (no flat unshaded circle!)
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-0.095, 0.044, -0.018);
  const lampCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.020, 14), castIronMat);
  lampCollar.rotation.x = Math.PI / 2;
  const lampBezel = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0038, 8, 16), steelMat);
  lampBezel.position.z = -0.011;
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x3b1210,
    emissive: new THREE.Color(0xff2a1a),
    emissiveIntensity: 1.5,
    roughness: 0.22,
    metalness: 0.12,
  });
  const ledLens = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), ledMat);
  ledLens.scale.set(1, 1, 0.72);
  ledLens.position.z = -0.010;
  const cageBarH = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.003, 0.003), steelMat);
  cageBarH.position.z = -0.020;
  const cageBarV = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.038, 0.003), steelMat);
  cageBarV.position.z = -0.020;
  lampGroup.add(lampCollar, lampBezel, ledLens, cageBarH, cageBarV);

  group.add(
    chassis,
    flange,
    keeper,
    keeperPocket,
    keeperTrim,
    placard,
    solenoidGroup,
    guideT,
    guideB,
    slideGroup,
    conduit,
    lampGroup,
  );

  return {
    group,
    hitMeshes: [chassis, slideBar, core, knobHead],
    dynamicObjects: [slideGroup],
    update({ time, locked, heat, overheated, breakerTripped }) {
      slideGroup.position.x = THREE.MathUtils.lerp(slideGroup.position.x, locked ? -0.068 : 0.022, 0.24);
      const glowHeat = breakerTripped ? 0 : Math.max(0, (heat - 0.35) / 0.65);
      coilCopperMat.emissiveIntensity = glowHeat * glowHeat * 1.9 + (overheated ? 0.55 : 0);

      if (breakerTripped) {
        ledMat.emissive.setRGB(0.18, 0.08, 0.06);
        ledMat.emissiveIntensity = 0.25;
      } else if (overheated) {
        const flash = Math.sin(time * 18) > 0 ? 1 : 0.2;
        ledMat.emissive.setRGB(1.0, 0.36, 0.06);
        ledMat.emissiveIntensity = 2.6 * flash;
      } else if (locked) {
        if (heat > 0.65) {
          ledMat.emissive.setRGB(1.0, 0.52, 0.08);
          ledMat.emissiveIntensity = 2.1;
        } else {
          ledMat.emissive.setRGB(0.14, 1.0, 0.34);
          ledMat.emissiveIntensity = 1.85;
        }
      } else {
        ledMat.emissive.setRGB(1.0, 0.16, 0.10);
        ledMat.emissiveIntensity = 1.65;
      }
    },
  };
}

export interface MachinedBreakerSystem {
  group: THREE.Group;
  hitMeshes: THREE.Object3D[];
  dynamicObjects: readonly THREE.Object3D[];
  update: (params: {
    time: number;
    breakerTripped: boolean;
    breakerResetProgress: number;
  }) => void;
}

function makeBreakerTrackScaleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = getCanvas2d(c);
  ctx.fillStyle = '#1f252a';
  ctx.fillRect(0, 0, 128, 256);
  ctx.strokeStyle = '#525b63';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 248);

  // Etched ON (green) top & TRIPPED (red) bottom status bands flanking central lever channel
  ctx.fillStyle = '#14532d';
  ctx.fillRect(10, 12, 108, 36);
  ctx.fillStyle = '#86efac';
  ctx.font = '900 22px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ON', 64, 38);

  ctx.fillStyle = '#7f1d1d';
  ctx.fillRect(10, 208, 108, 36);
  ctx.fillStyle = '#fca5a5';
  ctx.font = '900 18px monospace';
  ctx.fillText('TRIPPED', 64, 232);

  // Fine industrial graduation ticks along side edges
  ctx.strokeStyle = 'rgba(216, 224, 228, 0.45)';
  ctx.lineWidth = 2;
  for (let y = 64; y <= 192; y += 16) {
    ctx.beginPath();
    ctx.moveTo(12, y);
    ctx.lineTo(28, y);
    ctx.moveTo(100, y);
    ctx.lineTo(116, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Heavy-duty industrial 240V fuse breaker throw-lever switch & caged Fresnel fault beacon
 * mounted cleanly on the front face of `Prop_FuseBreakerBox` (`utility_box_01`).
 */
export function createMachinedBreakerAssembly(
  basePos: THREE.Vector3,
  faultLight: THREE.PointLight,
): MachinedBreakerSystem {
  const group = new THREE.Group();
  group.position.copy(basePos);

  const castMat = new THREE.MeshStandardMaterial({ color: 0x2b3238, roughness: 0.42, metalness: 0.78 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x5c666f, roughness: 0.30, metalness: 0.88 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x7b858e, roughness: 0.26, metalness: 0.92 });
  const darkSlotMat = new THREE.MeshStandardMaterial({ color: 0x090b0d, roughness: 0.82, metalness: 0.30 });
  const rubberRedMat = new THREE.MeshStandardMaterial({
    color: 0xb82218,
    roughness: 0.44,
    metalness: 0.14,
    emissive: new THREE.Color(0x3a0704),
    emissiveIntensity: 0.25,
  });
  const rubberDarkMat = new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.68, metalness: 0.15 });

  // Hammered gunmetal housing + beveled brushed-steel outer door flange + 4 hex corner lag bolts
  const backplate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.31, 0.22), castMat);
  const frameFlange = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.326, 0.236), trimMat);
  frameFlange.position.x = 0.014;

  const boltGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.012, 6);
  for (const by of [-0.132, 0.132]) {
    for (const bz of [-0.088, 0.088]) {
      const bolt = new THREE.Mesh(boltGeo, steelMat);
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(-0.020, by, bz);
      group.add(bolt);
    }
  }

  // Etched ON / TRIPPED steel indicator plate & recessed lever channel slot
  const scaleTex = makeBreakerTrackScaleTexture();
  const scalePlate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.088, 0.168),
    new THREE.MeshStandardMaterial({
      map: scaleTex,
      emissiveMap: scaleTex,
      emissive: new THREE.Color(0xd8e2e6),
      emissiveIntensity: 0.16,
      roughness: 0.42,
      metalness: 0.45,
    }),
  );
  scalePlate.position.set(-0.0195, -0.032, 0);
  scalePlate.rotation.y = -Math.PI / 2;

  const trackSlot = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.118, 0.036), darkSlotMat);
  trackSlot.position.set(-0.020, -0.032, 0);

  // Stamped lower ventilation louver bars
  for (let i = 0; i < 3; i++) {
    const louver = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.007, 0.13), trimMat);
    louver.position.set(-0.020, -0.126 - i * 0.011, 0);
    group.add(louver);
  }

  // Stenciled 240V BREAKER placard on the -X face facing cleanly into the booth
  const placardTex = makeWarningPlacardTexture('240V BREAKER', uiText('HOLD [B] 1.6s', 'HOLD 1.6s'), '#dc2626');
  const placard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.186, 0.062),
    new THREE.MeshStandardMaterial({
      map: placardTex,
      emissiveMap: placardTex,
      emissive: new THREE.Color(0xffb4a2),
      emissiveIntensity: 0.24,
      roughness: 0.48,
      metalness: 0.16,
    }),
  );
  placard.position.set(-0.020, 0.102, 0);
  placard.rotation.y = -Math.PI / 2;

  // Articulated pivot yoke + dual steel throw arms + insulated crimson crossbar grip with dark rubber collars!
  const leverPivot = new THREE.Group();
  leverPivot.position.set(-0.018, -0.032, 0);
  const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.092, 12), castMat);
  yoke.rotation.x = Math.PI / 2;
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.014, 0.012), steelMat);
  armL.position.set(-0.049, 0, -0.040);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.014, 0.012), steelMat);
  armR.position.set(-0.049, 0, 0.040);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.118, 16), rubberRedMat);
  grip.rotation.x = Math.PI / 2;
  grip.position.set(-0.098, 0, 0);
  for (const gz of [-0.056, 0.056]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.012, 14), rubberDarkMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(-0.098, 0, gz);
    leverPivot.add(cap);
  }
  leverPivot.add(yoke, armL, armR, grip);

  // Ribbed Caged Industrial Fresnel Fault Beacon mounted atop the breaker panel!
  const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.035, 0.022, 14), castMat);
  beaconBase.position.set(-0.020, 0.168, 0);
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x10381e,
    emissive: new THREE.Color(0x22e564),
    emissiveIntensity: 1.4,
    roughness: 0.24,
    metalness: 0.08,
  });
  const beaconDome = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.023, 0.046, 14), ledMat);
  beaconDome.position.set(-0.020, 0.200, 0);
  const beaconCap = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.024, 0.010, 14), castMat);
  beaconCap.position.set(-0.020, 0.226, 0);
  const guardRingBot = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0026, 8, 16), steelMat);
  guardRingBot.rotation.x = Math.PI / 2;
  guardRingBot.position.set(-0.020, 0.192, 0);
  const guardRingTop = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.0026, 8, 16), steelMat);
  guardRingTop.rotation.x = Math.PI / 2;
  guardRingTop.position.set(-0.020, 0.214, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.052, 6), steelMat);
    strut.position.set(-0.020 + Math.cos(a) * 0.027, 0.202, Math.sin(a) * 0.027);
    group.add(strut);
  }

  faultLight.position.set(-0.14, 0.18, 0);
  group.add(
    backplate,
    frameFlange,
    scalePlate,
    trackSlot,
    placard,
    leverPivot,
    beaconBase,
    beaconDome,
    beaconCap,
    guardRingBot,
    guardRingTop,
    faultLight,
  );

  return {
    group,
    hitMeshes: [backplate, grip, armL, armR],
    dynamicObjects: [leverPivot],
    update({ time, breakerTripped, breakerResetProgress }) {
      const targetAngle = breakerTripped
        ? THREE.MathUtils.lerp(-0.68, 0.58, breakerResetProgress)
        : 0.58;
      leverPivot.rotation.z = THREE.MathUtils.lerp(leverPivot.rotation.z, targetAngle, 0.26);

      if (breakerTripped) {
        const pulse = Math.sin(time * (breakerResetProgress > 0.01 ? 22 : 12)) > 0 ? 1 : 0.15;
        ledMat.emissive.setRGB(
          THREE.MathUtils.lerp(1.0, 1.0, breakerResetProgress),
          THREE.MathUtils.lerp(0.08, 0.65, breakerResetProgress),
          0.05,
        );
        ledMat.emissiveIntensity = 2.8 * pulse;
        faultLight.intensity = 3.2 * pulse;
      } else {
        ledMat.emissive.setRGB(0.14, 0.95, 0.34);
        ledMat.emissiveIntensity = 1.45;
        faultLight.intensity = 0;
      }
    },
  };
}

function makeDoorSafetyPlateTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = getCanvas2d(c);

  // Weathered brushed aluminum plate with subtle dark oil vignette
  const bg = ctx.createLinearGradient(0, 0, 512, 256);
  bg.addColorStop(0, '#c8c4b4');
  bg.addColorStop(0.5, '#b6b2a2');
  bg.addColorStop(1, '#989486');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  // Double industrial border
  ctx.strokeStyle = '#1b1f22';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 236);

  // Crimson WARNING / SECURITY header band
  ctx.fillStyle = '#8f1b16';
  ctx.fillRect(20, 20, 472, 62);
  ctx.fillStyle = '#f3eee2';
  ctx.font = '900 30px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BOOTH 09 · REAR ACCESS', 256, 61);

  // Crisp regulatory stencil copy
  ctx.fillStyle = '#171b1e';
  ctx.font = '900 26px monospace';
  ctx.fillText('AUTHORIZED PERSONNEL ONLY', 256, 122);
  ctx.font = '700 20px monospace';
  ctx.fillText(uiText('ENGAGE 240V MAG-LOCK [L] AFTER 00:00'), 256, 162);
  ctx.fillStyle = '#5c1410';
  ctx.font = '800 18px monospace';
  ctx.fillText('DO NOT OPEN FOR UNIDENTIFIED KNOCKING', 256, 198);

  // Subtle weathered corner scuffing
  ctx.fillStyle = 'rgba(20, 22, 24, 0.14)';
  ctx.fillRect(0, 226, 512, 30);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCorkFlyerTexture(title: string, lines: string[], accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = getCanvas2d(c);
  ctx.fillStyle = '#dcd4bc';
  ctx.fillRect(0, 0, 256, 320);
  ctx.fillStyle = accent;
  ctx.fillRect(14, 16, 228, 38);
  ctx.fillStyle = '#f6f2e8';
  ctx.font = '900 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 42);
  ctx.fillStyle = '#1f2322';
  ctx.font = '700 15px monospace';
  ctx.textAlign = 'left';
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, 18, 86 + idx * 28);
  });
  // Pushpin head at top center
  ctx.fillStyle = '#b91c1c';
  ctx.beginPath();
  ctx.arc(128, 12, 8, 0, Math.PI * 2);
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Diegetic bolted aluminum rear-door safety placard & printed corkboard shift notices
 * so the TAB rear booth view reads like a lived-in coastal highway security post.
 */
export function createRearDoorSignage(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'RearDoorSignage';

  const screwMat = new THREE.MeshStandardMaterial({ color: 0x7b848c, roughness: 0.28, metalness: 0.90 });
  const screwGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.006, 6);

  // Bolted aluminum safety plate mounted cleanly on the right-center mid-rail of the armored rear door!
  const plateGroup = new THREE.Group();
  plateGroup.position.set(0.145, 1.24, 1.020);
  plateGroup.rotation.y = Math.PI;
  const plateTex = makeDoorSafetyPlateTexture();
  const plateMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.16, 0.006),
    new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.44,
      metalness: 0.46,
    }),
  );
  plateGroup.add(plateMesh);
  for (const sx of [-0.144, 0.144]) {
    for (const sy of [-0.064, 0.064]) {
      const sc = new THREE.Mesh(screwGeo, screwMat);
      sc.rotation.x = Math.PI / 2;
      sc.position.set(sx, sy, 0.004);
      plateGroup.add(sc);
    }
  }
  group.add(plateGroup);

  // Printed coastal shift notices overlaying Booth_Corkboard flyers on the -X side wall!
  const flyer1Tex = makeCorkFlyerTexture(
    'ROUTE 1 NOTICE',
    ['MILEPOST 52 CLOSED', 'COASTAL ROCKSLIDE', '----------------', 'HARBOR COVE LOCAL', 'PERMITS ONLY', '00:00 - 05:00'],
    '#8f1b16',
  );
  const flyer1 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.172, 0.222),
    new THREE.MeshStandardMaterial({ map: flyer1Tex, roughness: 0.88, metalness: 0.02 }),
  );
  flyer1.position.set(-1.097, 1.63, 0.52);
  flyer1.rotation.y = Math.PI / 2;
  group.add(flyer1);

  const flyer2Tex = makeCorkFlyerTexture(
    '240V BREAKER',
    ['IF LIGHTS DROP:', '1. CHECK REAR CAM', uiText('2. LOCK DOOR [L]'), uiText('3. HOLD [B] 1.6s', '3. HOLD 1.6s'), '   ON WEST BOX', 'DO NOT EXIT BOOTH'],
    '#b45309',
  );
  const flyer2 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.182, 0.242),
    new THREE.MeshStandardMaterial({ map: flyer2Tex, roughness: 0.88, metalness: 0.02 }),
  );
  flyer2.position.set(-1.097, 1.52, 0.74);
  flyer2.rotation.y = Math.PI / 2;
  group.add(flyer2);

  return group;
}
