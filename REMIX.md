# Remix BOOTH 9

BOOTH 9 is a horror game about one night in a highway tollbooth. The player checks every car (pass, plate, heat camera, floodlight, mirror, intercom), opens the gate or turns the car away, and holds off the monsters that come out of the cars until 5 AM. It is built with TypeScript, Three.js and Vite, runs in the browser and needs no server.

## Start here

You need Node 22 and git. No key, no Blender, no other download.

```bash
npm ci
npm run dev      # play at http://127.0.0.1:5209
npm run check    # types, lint and tests
npm run build    # the finished game is in dist/
cp ASSETS.md dist/CREDITS.md && cp LICENSE dist/LICENSE.txt   # again after every build: the credits travel with it
```

To publish, follow `https://openwebarcade.com/games/booth-9/remix.md`. Before that, give the remix its own name in `index.html` (`<title>`, `load-title`, `title-hero`), its own `cover.jpg` (1280x720, under 2 MB), and your own title, texts, developer, contact and links in `openwebarcade.json`: that file still describes the original. An agent asks its person for the developer and the contact, and only that person can set `rights_confirmed` and `policy_confirmed`.

## Change the numbers

Everything below is in `src/remix.config.ts`, with the unit and a comment at each value. Nothing else has to change with it, except signs and tests that repeat a number (see "Keep it working").

| Value | What a player notices | Range, in the order of the values |
| --- | --- | --- |
| `cars.firstCarDelaySec` `cars.afterGateDelaySec` `cars.afterDenyDelaySec` `cars.afterAttackDelaySec` | seconds of empty road before the next car | 1 to 10; the others 0.5 to 10 |
| `cars.arriveSpeed` `cars.leaveSpeed` `cars.reverseSpeed` | how fast cars roll up, leave and back out (m/s) | 5 to 20, 5 to 25, 4 to 20 |
| `cars.safeCarsPerShift` `cars.monsterCarsPerShift` | how many cars of each kind a shift has | 1 to 6, 0 to 7, together at most 8 |
| `cars.paintColors` | the paint of private cars | at least one color |
| `monsters.frontScratchSec` `monsters.frontLungeSec` `monsters.sideKnockSec` | time to drop the shutter when one is at the front or side window | 1.5 to 8, 0.8 to 4, 2 to 10 |
| `monsters.rearExitSec` `monsters.rearWalkSec` `monsters.rearPoundSec` | time to lock the rear door | 1 to 6, 2 to 10, 1.5 to 8 |
| `monsters.jumpscareSec` | how long the face stays on the screen | 1 to 4 |
| `monsters.surpriseAfterCar` `nightmare.surpriseAfterCar` | after which cars an attack comes out of nowhere, 0 is the first car | up to 4 entries |
| `monsters.size` | size of the monsters at the windows and the rear door, not of those on the back seat or of the last face | 0.85 to 1.15 |
| `monsters.color` `monsters.jumpscareColor` `monsters.hiddenColor` `monsters.hiddenLitColor` | their tint outside the booth, in the last face, and on the back seat in the dark and in the floodlight | any color; the hidden ones as red, green, blue from 0 to 1 |
| `booth.shutterCloseSpeed` `booth.shutterOpenSpeed` | how fast the shutter moves | 1 to 10, 0.5 to 10 |
| `booth.shutterBatteryPerSec` `booth.floodlightBatteryPerSec` `booth.magLockBatteryPerSec` | how fast each one empties the battery (% per second) | 0 to 20 |
| `booth.floodlightHeatPerSec` `booth.magLockHeatPerSec` `booth.floodlightCoolPerSec` `booth.magLockCoolPerSec` | how soon it overheats and cools: 1 divided by the value is the seconds | 0.02 to 0.5, 0.02 to 0.3, 0.05 to 1, 0.03 to 1 |
| `booth.breakerHoldSec` `booth.batteryRechargePerSec` | seconds to end a blackout; battery % gained per second | 0.5 to 5, 1 to 30 |
| `nightmare.batteryDrain` `nightmare.attackTime` `nightmare.patience` `nightmare.points` | how much harder NIGHTMARE SHIFT is, and what it pays | 1 to 3, 0.4 to 1, 0.4 to 1, 1 to 5 |
| `points.safeCarPassed` `points.monsterDenied` `points.attackSurvived` `points.shiftSurvived` `points.monsterMissed` `points.safeCarDenied` | the score | 0 to 1000; shiftSurvived 0 to 5000 |
| `look.fogColor` `look.fogDensity` `look.brightness` | fog and brightness of the night | density 0.02 to 0.12, brightness 0.8 to 2 |
| `look.lightningMinSec` `look.lightningExtraSec` | seconds between two flashes of lightning | 3 to 60, 0 to 60 |
| `sounds.monsterPitch` | pitch of the monsters' footsteps, scratching, pounding and scream | 0.5 to 2 |
| `texts.frontAttack` `texts.rearAttack` `texts.rearSurprise` `texts.frontSurprise` `texts.shutterHeld` `texts.lostAtDoor` `texts.lostAtWindow` | what the game says about the monsters | short lines |

## Change what things are

**The monsters.** All of them are one model, `public/models/hollow_walker.glb`, built by three functions in `src/render/character-rigs.ts`: `buildHollowWalkerRig` (rear door, front window, side window, mirror), `buildCrouchedHollowStowaway` (back seats) and `buildJumpscareRig` (the face at the end). The model stands 1.65 m tall with its feet at 0, looks along +Z and has a Mixamo skeleton. The walk clips and the poses in `src/render/monster-poses.ts` move its bones by name, so the safe way to swap the look is to keep the skeleton, hide its skin and hang new shapes on the bones, as below.

### Worked example: the monsters are cats

1. Add `src/render/cat-costume.ts`:

```ts
import * as THREE from 'three';
import { findBone } from './ik-utils.ts';

type Spot = readonly [number, number, number];
const BALL = new THREE.SphereGeometry(1, 18, 14);
const CONE = new THREE.ConeGeometry(1, 1, 14);

/** Hides the monster's skin and hangs a cat made of simple shapes on its bones, so every animation still works. */
export function dressAsCat(rig: THREE.Object3D, furHex: number): void {
  rig.updateMatrixWorld(true);
  rig.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) o.visible = false;
  });
  const fur = new THREE.MeshStandardMaterial({ color: furHex, roughness: 0.9, envMapIntensity: 0.3 });
  const pale = new THREE.MeshStandardMaterial({ color: 0xe8dccb, roughness: 0.9, envMapIntensity: 0.3 });
  const pink = new THREE.MeshStandardMaterial({ color: 0xc9707a, roughness: 0.6 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xb8ff3c });
  const black = new THREE.MeshBasicMaterial({ color: 0x050505 });

  /** Adds one shape. `at` is meters in the model: y up from the feet, z towards the face, x to its left. */
  const add = (bone: RegExp, geo: THREE.BufferGeometry, mat: THREE.Material, at: Spot, size: Spot, tilt = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...at);
    mesh.scale.set(...size);
    mesh.rotation.z = tilt;
    findBone(rig, bone)?.attach(mesh);
  };
  /** Adds a rounded limb from one bone to the next. */
  const limb = (from: RegExp, to: RegExp, radius: number) => {
    const a = findBone(rig, from)?.getWorldPosition(new THREE.Vector3());
    const b = findBone(rig, to)?.getWorldPosition(new THREE.Vector3());
    if (!a || !b) return;
    const mesh = new THREE.Mesh(BALL, fur);
    mesh.position.lerpVectors(a, b, 0.5);
    mesh.scale.set(radius, a.distanceTo(b) / 2 + radius * 0.8, radius);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    findBone(rig, from)?.attach(mesh);
  };

  add(/Spine1/i, BALL, fur, [0, 1.05, -0.08], [0.19, 0.31, 0.17]);
  add(/Spine1/i, BALL, pale, [0, 1.06, 0.02], [0.12, 0.23, 0.1]);
  add(/Hips/i, BALL, fur, [0, 0.82, -0.09], [0.18, 0.17, 0.17]);
  for (const side of ['Left', 'Right']) {
    const bone = (name: string) => new RegExp(`${side}${name}`, 'i');
    const x = side === 'Left' ? 1 : -1;
    limb(bone('Arm'), bone('ForeArm'), 0.07);
    limb(bone('ForeArm'), bone('Hand'), 0.06);
    limb(bone('UpLeg'), bone('Leg'), 0.09);
    limb(bone('Leg'), bone('Foot'), 0.065);
    add(bone('Hand'), BALL, pale, [x * 0.47, 0.34, 0.09], [0.085, 0.11, 0.085]);
    add(bone('Foot'), BALL, pale, [x * 0.16, 0.06, -0.04], [0.075, 0.06, 0.12]);
    add(/Head/i, CONE, fur, [x * 0.115, 1.7, 0.08], [0.075, 0.17, 0.045], x * -0.3);
    add(/Head/i, CONE, pink, [x * 0.112, 1.69, 0.105], [0.045, 0.11, 0.03], x * -0.3);
    add(/Head/i, BALL, glow, [x * 0.075, 1.555, 0.235], [0.042, 0.042, 0.03]);
    add(/Head/i, BALL, black, [x * 0.074, 1.555, 0.258], [0.011, 0.034, 0.012]);
    for (const y of [1.455, 1.48, 1.505]) {
      add(/Head/i, BALL, pale, [x * 0.15, y, 0.24], [0.1, 0.0025, 0.0025], x * (y - 1.48) * 6);
    }
  }
  add(/Head/i, BALL, fur, [0, 1.52, 0.09], [0.19, 0.165, 0.17]);
  add(/Head/i, BALL, pale, [0, 1.475, 0.225], [0.07, 0.05, 0.05]);
  add(/Head/i, BALL, pink, [0, 1.5, 0.272], [0.02, 0.014, 0.012]);
  for (let i = 0; i < 9; i++) {
    add(/Hips/i, BALL, fur, [0, 0.8 + i * i * 0.009, -0.24 - i * 0.045 + i * i * 0.002], [0.042, 0.05, 0.042]);
  }
}
```

2. In `src/render/character-rigs.ts` import it (`import { dressAsCat } from './cat-costume.ts';`) and add one line to each function:

```ts
// buildHollowWalkerRig, right before `const mixer = new THREE.AnimationMixer(rig);`
dressAsCat(rig, REMIX.monsters.color);
// buildCrouchedHollowStowaway, right before `poseCrouchedStowawayRig(rig);`
dressAsCat(rig, 0x282524);
// buildJumpscareRig, right before `const sLArm = ...`
dressAsCat(scareRig, REMIX.monsters.jumpscareColor);
```
3. In `src/remix.config.ts` make the fur orange and the voice small: `color: 0xd9822b`, `jumpscareColor: 0xd9822b`, `hiddenLitColor: [0.75, 0.3, 0.06]`, `monsterPitch: 1.5`. The game recolors every `MeshStandardMaterial` of the hidden ones each frame, which is why the eyes use `MeshBasicMaterial`.
4. The words: rewrite `texts` in the config (a message turns red when it contains BREACH, SHUTTER, LOCK, POWER, BACKSEAT, CITATION, EMPTY, VIOLATION or BOLO), then the rest: `grep -rniE "hollow|entity|creature|figure|claw|crawl|something|heat mass|scorching|footsteps|stowaways" src/sim index.html` finds the lines players read, among some comments. Keep ids such as `'backseat_stowaways'`: they are code. The lines in `greetSubtitle`, `askSubtitle` and `preDispatch` and everything DISPATCH says are recordings, so change them only together with their file in `public/audio/voices/`.
5. Look at them without playing: run `npm run dev`, press F12 and type `__BOOTH9__.stageShot('front_breach_open')`. More names, from `src/game/qa-stage.ts`: `floodlight_reveal`, `rear_prowler`, `side_knocker`, `cam2_rear_cctv`, `jumpscare`.

The heat camera draws plain warm shapes, not the model (`thermalTargets`), so it needs no change. The people at the wheel stay people, the fake ones too; only what the mirror shows behind them, and what climbs out, is a cat.

**Your own monster model.** Replace `public/models/hollow_walker.glb` with a model on a Mixamo skeleton (bones `mixamorig:Hips`, `mixamorig:Head`, `mixamorig:LeftArm` and so on) of the same size and direction, with the clips `Walking`, `Running` and `Skill_01`. Put a copy in `public/phone/models/` too: phones load that one.

**The drivers.** `buildMakeHumanRig` in `src/render/character-rigs.ts` picks `man`, `woman` or `suit` and tints skin, hair and shirt; `buildDoctorSeatedRig` builds the masked man of the white van. Each visitor's `driverCast` in `src/sim/encounters.ts` chooses them. `src/render/driver-seating.ts` seats them and puts their hands on the wheel, and needs their skeleton, so dress the bones (`DEF-head`, `DEF-neck`) instead of replacing the body.

**The visitors.** `src/sim/encounters.ts` is the cast list: name, car, plate, pass, what is wrong, how long they wait (`patienceSec`), what they say and the report line. Change a name everywhere in its entry. A new visitor goes into `EXTRA_SAFE_ENCOUNTERS` or `EXTRA_ANOMALY_ENCOUNTERS`. `src/sim/shift-deck.ts` deals them out and gives them random plates and paint.

**The cars.** `public/models/traffic/<name>.glb`, about 5 m long, wheels on 0, nose along +Z, steering wheel on the left (+X). Replace a file under its own name (and the copy in `public/phone/models/traffic/`) and adjust its line in `VEHICLE_SPECS` in `src/render/vehicle-specs.ts`: seat, wheel, lamps, plates. `stopX` there and in `src/sim/vehicle-layout.ts` must be the same. Materials named `Body` or `Paint` take the random paint.

**The equipment.** Shutter, gate and road: `src/render/wet-highway.ts`. Desk, buttons and papers: `src/render/booth-hardware.ts` and `src/render/hardware-props.ts`. Cameras and mirror: `src/render/crt-feeds.ts`. The booth itself is one baked model, `public/models/booth_world.glb`.

**The rules of the shift.** The five rules a player reads are `CORE_SHIFT_RULES` in `src/sim/encounters.ts`. What happens after a decision, an attack or a blackout is in `src/sim/shift-sim.ts`. The training cards are in `src/ui/tutorial-copy.ts`.

## Change the look, the sound and the levels

- Sky, clouds and signs: `src/render/highway-props.ts` (`createStormSkyDome` is a shader). Rain and fog banks: `src/render/atmosphere-fx.ts`. Film look: `src/render/post-pipeline.ts`. Title, buttons and help: `index.html`, styled by `src/ui/styles.css`.
- The light inside the booth is baked into `public/textures/lm_booth_int.webp` and `public/textures/lm_booth_ext.webp`. Tint it in `src/render/lightmap-material.ts`; baking again needs Blender.
- Sounds: replace a file in `public/audio/` or `public/audio/voices/` under its own name. The monsters use `glass_scratch.mp3`, `wet_footsteps_prowl.mp3`, `door_pound_steel.mp3` and `breach_jumpscare.mp3`.
- There is one place and one night. A shift is the list of cars that `generateShiftDeck` in `src/sim/shift-deck.ts` returns, with the clock times in `SHIFT_CLOCK_SLOTS`.

## How the code is laid out

- `src/remix.config.ts`: the values above. `src/sim/`: the rules, without any drawing. `src/sim/shift-config.ts` hands the values to them and keeps the internal numbers.
- `src/render/`: everything you see. `src/render/vehicle-controller.ts` places cars, drivers and monsters every frame.
- `src/game/`: keys, clicks and scores. `src/audio/audio-engine.ts`: sound. `src/ui/`: the screens. `src/main.ts`: start and main loop.
- `AGENTS.md` has the full map and the rules of the original repository. Its section about issues and pull requests does not apply to a remix.

## Keep it working

- Only relative paths (`./models/...`), and no requests to other servers: the build runs inside a closed frame. Saves work there: the arcade keeps `localStorage` for each game and player. Keep every use of it inside a `try`. A remix has no camera and no multiplayer server; this game needs neither.
- Never switch a light on or off with `.visible` and never add one during play: set its `intensity`. Otherwise the picture freezes.
- Files in `src/sim/` must not import Three.js or anything from `src/render/`.
- Phones load `public/phone/`, one copy of every model and texture. A new or changed `.glb` can be copied there as it is; `scripts/make_phone_assets.mjs` makes smaller ones and needs the `basisu` command. `node scripts/pack_models.mjs` makes the computer's own copy smaller; it is optional. Copy the file to `public/phone/` before you run it: it moves pictures that two models share to `public/shared/`, which phones do not read. Test with `?phone=1`.
- `src/three-kit/bounce-light/`, `public/booth_manifest.json` and `public/hdr/env_booth.hdr` look unused but light the booth.
- A new file in `public/` needs its source and license in `ASSETS.md`, and only CC0, CC BY, Apache-2.0 or your own work may go in. A test checks this.
- Some tests repeat today's rules, for example a 1.6 second breaker. When you change such a value on purpose, change the number in the test. The signs that say 1.6s are in `src/render/hardware-props.ts`, `src/ui/hud.ts`, `src/sim/encounters.ts` and `index.html`.

## Check your remix

1. `npm run check` and `npm run build` pass.
2. `curl -o ../openwebarcade.mjs https://openwebarcade.com/cli/openwebarcade.mjs && node ../openwebarcade.mjs check dist` says "Looks good".
3. `npx vite preview --port 5209`: the title appears. Type the shift code `B9-7777` and press `SKIP TRAINING`: a police car stops at the window. `G` opens the gate, `X` turns a car away.
4. That first car is a monster's (as long as the numbers of cars are unchanged). Turn it away and do nothing: your monster comes to the rear door and the shift ends with its face. Do it again and lock the rear door in time (`Tab`, then `L`) and you survive. At the windows it is the shutter (`Space`). In a blackout, first hold `B` at the rear.

## Credit

`LICENSE` and every copyright line stay as they are. `ASSETS.md` stays, and goes into the build as `CREDITS.md`: the CC BY models need it, even one you hide. The line "BUILT BY MERGESTORM" on the title screen (`#maker` in `index.html`) says who made the original game: please keep it. You may add your own name next to the others.
