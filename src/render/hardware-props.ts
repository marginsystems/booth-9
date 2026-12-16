import * as THREE from 'three';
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
  update: (params: {
    battery01: number;
    floodHeat: number;
    deadboltHeat: number;
    breakerTripped: boolean;
  }) => void;
}

/**
 * Tilted cast-steel upper instrument binnacle mounted behind the console switches,
 * housing 3 live backlit analog dial gauges (BATTERY V, FLOOD C, MAG COIL) with rotating needles.
 */
export function createAnalogGaugeBinnacle(): AnalogGaugeBinnacle {
  const group = new THREE.Group();
  group.position.set(0.0, 0.046, -0.108);
  group.rotation.x = 0.24;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x161a1d,
    roughness: 0.44,
    metalness: 0.78,
  });
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x4b5258,
    roughness: 0.28,
    metalness: 0.88,
  });
  const needleMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.36, 0.14) });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xdce8ee,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.16,
  });

  // Main angled metal instrument hood + side wings + visor lip
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.095, 0.052), steelMat);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.008, 0.072), steelMat);
  visor.position.set(0, 0.048, 0.012);
  group.add(body, visor);

  const specs: Array<{ x: number; title: string; unit: string; inv: boolean }> = [
    { x: -0.145, title: 'BATT', unit: '24V DC', inv: true },
    { x: 0.0, title: 'FLOOD', unit: 'TEMP C', inv: false },
    { x: 0.145, title: 'COIL', unit: 'MAG C', inv: false },
  ];

  const dials: Array<{ needlePivot: THREE.Group; faceMat: THREE.MeshStandardMaterial; curAngle: number }> = [];
  const bezelGeo = new THREE.TorusGeometry(0.036, 0.0045, 10, 24);
  const faceGeo = new THREE.CircleGeometry(0.034, 24);
  const glassGeo = new THREE.CircleGeometry(0.035, 20);
  const pinGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.006, 10);
  const needleGeo = new THREE.BoxGeometry(0.0026, 0.026, 0.0018);

  for (const sp of specs) {
    const dialGroup = new THREE.Group();
    dialGroup.position.set(sp.x, 0.0, 0.027);

    const tex = makeGaugeDialTexture(sp.title, sp.unit, sp.inv);
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(0xffbe66),
      emissiveIntensity: 0.52,
      roughness: 0.6,
      metalness: 0.05,
    });
    const face = new THREE.Mesh(faceGeo, faceMat);
    const bezel = new THREE.Mesh(bezelGeo, bezelMat);
    bezel.position.z = 0.002;

    const needlePivot = new THREE.Group();
    needlePivot.position.z = 0.004;
    const needle = new THREE.Mesh(needleGeo, needleMat);
    needle.position.y = 0.011;
    needlePivot.add(needle);

    const pin = new THREE.Mesh(pinGeo, bezelMat);
    pin.rotation.x = Math.PI / 2;
    pin.position.z = 0.005;

    const glass = new THREE.Mesh(glassGeo, glassMat);
    glass.position.z = 0.007;

    dialGroup.add(face, bezel, needlePivot, pin, glass);
    group.add(dialGroup);
    dials.push({ needlePivot, faceMat, curAngle: 0 });
  }

  return {
    group,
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
        d.faceMat.emissiveIntensity = breakerTripped ? 0.04 : 0.56;
      }
    },
  };
}

/**
 * Builds a tactile 3D helical coiled black rubber handset cord snaking from the desk
 * control console's left cheek across the counter to the vintage VHF dispatch radio.
 */
export function createCoiledHandsetCord(): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  const start = new THREE.Vector3(-0.39, 0.942, -0.45);
  const mid = new THREE.Vector3(-0.56, 0.916, -0.35);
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
 * bolted cast-iron chassis, 4 hex lag bolts, stenciled 240V placard, ribbed copper-wound
 * solenoid coil housing (glows orange-red when hot!), machined brass sliding bolt & keeper,
 * armored conduit riser, and caged dual-color status jewel lamp.
 */
export function createMachinedMagLockAssembly(): MachinedMagLockSystem {
  const group = new THREE.Group();
  group.position.set(-0.32, 1.28, 0.992);

  const castIronMat = new THREE.MeshStandardMaterial({ color: 0x1d2226, roughness: 0.48, metalness: 0.82 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x565e65, roughness: 0.30, metalness: 0.90 });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc99a38,
    roughness: 0.28,
    metalness: 0.88,
    emissive: new THREE.Color(0x221404),
    emissiveIntensity: 0.15,
  });
  const coilCopperMat = new THREE.MeshStandardMaterial({
    color: 0x8f4522,
    roughness: 0.36,
    metalness: 0.82,
    emissive: new THREE.Color(0xff420a),
    emissiveIntensity: 0.0,
  });

  // Main bolted chassis plate + keeper strike collar on left door jamb
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.145, 0.026), castIronMat);
  const keeper = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.095, 0.056), castIronMat);
  keeper.position.set(-0.145, -0.01, -0.018);

  // 4 stainless corner hex lag bolts
  const boltGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.014, 6);
  for (const bx of [-0.115, 0.115]) {
    for (const by of [-0.052, 0.052]) {
      const bolt = new THREE.Mesh(boltGeo, steelMat);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(bx, by, -0.017);
      group.add(bolt);
    }
  }

  // Stenciled 240V MAG-LOCK warning placard
  const placardTex = makeWarningPlacardTexture('240V MAG-LOCK', 'THERMAL HOLD [L]', '#e69b28');
  const placard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.18, 0.052),
    new THREE.MeshStandardMaterial({
      map: placardTex,
      emissiveMap: placardTex,
      emissive: new THREE.Color(0xffd28a),
      emissiveIntensity: 0.22,
      roughness: 0.5,
      metalness: 0.2,
    }),
  );
  placard.position.set(0.015, 0.038, -0.0145);
  placard.rotation.y = Math.PI;

  // Ribbed copper solenoid coil cylinder + cooling fins
  const solenoidGroup = new THREE.Group();
  solenoidGroup.position.set(0.068, -0.02, -0.032);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.105, 16), coilCopperMat);
  core.rotation.z = Math.PI / 2;
  solenoidGroup.add(core);
  const finGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.006, 16);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(finGeo, castIronMat);
    fin.rotation.z = Math.PI / 2;
    fin.position.x = i * 0.019;
    solenoidGroup.add(fin);
  }

  // Sliding machined brass deadbolt bar + knurled grip handle
  const slideGroup = new THREE.Group();
  slideGroup.position.set(0.02, -0.02, -0.032);
  const slideBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.034, 0.030), brassMat);
  const knobStem = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.028, 10), steelMat);
  knobStem.rotation.x = Math.PI / 2;
  knobStem.position.set(0.025, 0.0, -0.022);
  const knobHead = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.044, 12), brassMat);
  knobHead.position.set(0.025, 0.0, -0.036);
  slideGroup.add(slideBar, knobStem, knobHead);

  // Armored conduit pipe feeding power down from header
  const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.56, 10), steelMat);
  conduit.position.set(0.105, 0.34, -0.010);

  // Caged industrial status jewel lamp mounted atop chassis
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.020, 14), castIronMat);
  lampBase.position.set(-0.072, 0.088, -0.020);
  lampBase.rotation.x = Math.PI / 2;
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.22, 0.14) });
  const ledLens = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), ledMat);
  ledLens.position.set(-0.072, 0.088, -0.032);
  const cageRing = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.0025, 8, 16), steelMat);
  cageRing.position.set(-0.072, 0.088, -0.032);

  group.add(chassis, keeper, placard, solenoidGroup, slideGroup, conduit, lampBase, ledLens, cageRing);

  return {
    group,
    hitMeshes: [chassis, slideBar, core, knobHead],
    update({ time, locked, heat, overheated, breakerTripped }) {
      slideGroup.position.x = THREE.MathUtils.lerp(slideGroup.position.x, locked ? -0.068 : 0.022, 0.24);
      const glowHeat = breakerTripped ? 0 : Math.max(0, (heat - 0.35) / 0.65);
      coilCopperMat.emissiveIntensity = glowHeat * glowHeat * 1.9 + (overheated ? 0.55 : 0);

      if (breakerTripped) {
        ledMat.color.setRGB(0.16, 0.12, 0.12);
      } else if (overheated) {
        const flash = Math.sin(time * 18) > 0 ? 1 : 0.2;
        ledMat.color.setRGB(3.0 * flash, 0.65 * flash, 0.10);
      } else if (locked) {
        if (heat > 0.65) {
          ledMat.color.setRGB(2.6, 1.35, 0.18);
        } else {
          ledMat.color.setRGB(0.22, 2.4, 0.52);
        }
      } else {
        ledMat.color.setRGB(2.4, 0.22, 0.14);
      }
    },
  };
}

export interface MachinedBreakerSystem {
  group: THREE.Group;
  hitMeshes: THREE.Object3D[];
  update: (params: {
    time: number;
    breakerTripped: boolean;
    breakerResetProgress: number;
  }) => void;
}

/**
 * Heavy-duty industrial 240V fuse breaker throw-lever switch & caged fault beacon mounted
 * directly on the rear-right utility box (`Prop_FuseBreakerBox`).
 */
export function createMachinedBreakerAssembly(
  basePos: THREE.Vector3,
  faultLight: THREE.PointLight,
): MachinedBreakerSystem {
  const group = new THREE.Group();
  group.position.copy(basePos);

  const castMat = new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.46, metalness: 0.80 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x626b72, roughness: 0.28, metalness: 0.90 });
  const rubberRedMat = new THREE.MeshStandardMaterial({
    color: 0xcc2218,
    roughness: 0.42,
    metalness: 0.15,
    emissive: new THREE.Color(0x550805),
    emissiveIntensity: 0.35,
  });

  // Heavy bolted backplate + recessed throw track channel
  const backplate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.32, 0.24), castMat);
  const trackSlot = new THREE.Mesh(
    new THREE.BoxGeometry(0.012, 0.19, 0.044),
    new THREE.MeshStandardMaterial({ color: 0x07090b, roughness: 0.8, metalness: 0.3 }),
  );
  trackSlot.position.set(-0.018, -0.02, 0);

  // Stenciled 240V BREAKER placard on the -X face facing into the booth
  const placardTex = makeWarningPlacardTexture('240V BREAKER', 'HOLD [B] 1.6s', '#dc2626');
  const placard = new THREE.Mesh(
    new THREE.PlaneGeometry(0.20, 0.068),
    new THREE.MeshStandardMaterial({
      map: placardTex,
      emissiveMap: placardTex,
      emissive: new THREE.Color(0xffb4a2),
      emissiveIntensity: 0.26,
      roughness: 0.5,
      metalness: 0.15,
    }),
  );
  placard.position.set(-0.020, 0.108, 0);
  placard.rotation.y = -Math.PI / 2;

  // Articulated pivot yoke + dual steel throw arms + crimson insulated cylindrical crossbar handle!
  const leverPivot = new THREE.Group();
  leverPivot.position.set(-0.016, -0.015, 0);
  const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.095, 12), castMat);
  yoke.rotation.x = Math.PI / 2;
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.014), steelMat);
  armL.position.set(-0.055, 0, -0.042);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.014), steelMat);
  armR.position.set(-0.055, 0, 0.042);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.135, 16), rubberRedMat);
  grip.rotation.x = Math.PI / 2;
  grip.position.set(-0.112, 0, 0);
  leverPivot.add(yoke, armL, armR, grip);

  // Caged industrial fault beacon dome mounted on top of the breaker plate
  const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.026, 14), castMat);
  beaconBase.position.set(-0.024, 0.172, 0);
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.8, 0.4) });
  const beaconDome = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.046, 14), ledMat);
  beaconDome.position.set(-0.024, 0.205, 0);
  const guardRing = new THREE.Mesh(new THREE.TorusGeometry(0.030, 0.003, 8, 16), steelMat);
  guardRing.rotation.x = Math.PI / 2;
  guardRing.position.set(-0.024, 0.212, 0);

  faultLight.position.set(-0.14, 0.18, 0);
  group.add(backplate, trackSlot, placard, leverPivot, beaconBase, beaconDome, guardRing, faultLight);

  return {
    group,
    hitMeshes: [backplate, grip, armL, armR],
    update({ time, breakerTripped, breakerResetProgress }) {
      const targetAngle = breakerTripped
        ? THREE.MathUtils.lerp(-0.68, 0.58, breakerResetProgress)
        : 0.58;
      leverPivot.rotation.z = THREE.MathUtils.lerp(leverPivot.rotation.z, targetAngle, 0.26);

      if (breakerTripped) {
        const pulse = Math.sin(time * (breakerResetProgress > 0.01 ? 22 : 12)) > 0 ? 1 : 0.15;
        ledMat.color.setRGB(
          THREE.MathUtils.lerp(3.2 * pulse, 2.6, breakerResetProgress),
          THREE.MathUtils.lerp(0.12, 1.8, breakerResetProgress),
          0.08,
        );
        faultLight.intensity = 3.2 * pulse;
      } else {
        ledMat.color.setRGB(0.22, 1.85, 0.45);
        faultLight.intensity = 0;
      }
    },
  };
}
