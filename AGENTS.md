# BOOTH 9

A Cycles-baked first-person night-shift highway tollbooth horror game in Three.js and TypeScript (*Papers, Please* meets *Fears to Fathom*). Runs entirely in the browser with zero backend.

## Architecture Map

```
index.html                     Semantic HUD & modal DOM shell (CSS lives in src/ui/styles.css)
src/
  main.ts                      Boot sequence, asset preload, warmup compile, render loop
  remix.config.ts              The values that are fun to change, one copy each (read REMIX.md)
  sim/                         Pure TypeScript simulation (NO Three.js, NO DOM, tested in Node)
    types.ts                   Core domain types & union definitions
    shift-config.ts            `SHIFT_CONFIG` for the simulation: internal numbers plus the values of remix.config.ts
    encounters.ts              Core 5 Shift Rules & static encounter catalog
    shift-deck.ts              Deterministic PRNG deck generator & plate randomization
    shift-sim.ts               State machine: tutorial, Mag-Lock heat, hold-breaker, Dead-Air twists, breaches
    vehicle-layout.ts          Shared vehicle stopX table (parity tested with VEHICLE_SPECS)
  render/                      Three.js WebGL2 rendering & procedural rigs
    device-look.ts             What a phone gets instead of the full game (`?phone=1` / `?phone=0` to test)
    asset-loaders.ts           Model & texture loaders; phones download public/phone/ at once and unpack it in turns
    load-progress.ts           Loading bar by bytes; a phone counts the sizes of its own copies
    booth-bounce-light.ts      @marginsystems/bounce-light scene setup & dynamic probe strength
    booth-hardware.ts          Booth lights, backlit desk control console, pass/clipboard & BOLO sticky note
    hardware-props.ts          Machined 3D analog gauge binnacle, coiled cord, copper-coil Mag-Lock & knife breaker
    canvas-utils.ts            Typed `getCanvas2d()` helper (zero `!` assertions)
    character-rigs.ts          MakeHuman, Suit, Doctor, Hollow Walker, crouched stowaway & jumpscare rigs
    crt-feeds.ts               Live GPU Thermal FLIR (Layer 3), Rear IR, Plate Cam & Exterior Convex Mirror
    dark-light-skip.ts         Color-gated shader patch skipping intensity-0 point/spot lights cleanly
    driver-seating.ts          US left-hand driver seating, 2-bone steering-wheel IK & sleeping passenger
    highway-props.ts           Storm sky dome, `embankmentHeight`, and procedural sign/shutter textures
    ik-utils.ts                Zero-cycle shared bone search, world-aim, rig-space rotation & 2-bone IK
    lightmap-material.ts       Cycles HDR WebP multi-bounce GI patching & GLSL rain-on-glass shader
    load-times.ts              What the boot spends its time on: `__BOOTH9__.loadTimes`, on the page with `?times=1`
    monster-poses.ts           Fetal backseat stowaway crouch (`|x| <= 0.25 m`) & 4-barrier claw IK
    post-pipeline.ts           EffectComposer, selective bloom, AgX film grade & dread trauma pass
    vehicle-controller.ts      Encounter vehicle lifecycle, breach rigs & per-frame animation
    vehicle-headlights.ts      Optical headlight halos, ground throw pools, contact shadow & soft fog cones
    vehicle-specs.ts           Layer constants, calibrated `VEHICLE_SPECS`, thermal/plate/paint shaders & kits
    warm-up.ts                 Phones: shaders made a few at a time, with a drawn frame in between
    wet-highway.ts             Wet ripple asphalt, hydraulic gate, 3-sided blast shutters & coastal forest
  game/
    input-controller.ts        Keyboard hotkeys, raycast desk interaction, station angles & rear breaker hold
    owa-bridge.ts              Open Web Arcade: checkpoint scores in play, one final score per shift, and links out
    qa-stage.ts                Deterministic `window.__BOOTH9__.stageShot(preset)` visual QA catalog
  audio/
    audio-engine.ts            WebAudio voice DSP (VHF dispatch & toll intercom) + foley & ambience loops
  ui/
    hud.ts                     DOM HUD controller (`mustEl()` typed lookups, zero `!` assertions)
    fade-swap.ts               Fades text and panels when their content changes (no one-frame jumps)
    key-hints.ts               Touch detection & `uiText()`, which drops `[KEY]` hints on touch screens
    tutorial-copy.ts           Guided first-car cards: one check per step
    styles.css                 Extracted HUD, clipboard, pass modal, tutorial & debrief styling
  three-kit/bounce-light/      Vendored @marginsystems/bounce-light runtime (do not hand-edit; sync upstream)
tests/
  shift-sim.test.ts            Gameplay rules, tutorial, Mag-Lock, hold-breaker & Dead-Air twists
  driver-seating.test.ts       2-bone IK, driver seating, vehicle parity, stowaway tuck & barrier clearance
  bounce-light.test.ts         Shader anchors, bounce-light bake/sample/suspend, dark-light skip & terrain
  assets.test.ts               Guardrails: zero dead `public/` files, `ASSETS.md` parity, relative `./` URLs
  architecture.test.ts         Guardrails: pure `src/sim/`, zero `/Users/` paths, muted browser scripts
  first-minute.test.ts         First score, checkpoint/final reports, remembered mute, touch wording & guide cards
  remix-kit.test.ts            REMIX.md names real files and every value of remix.config.ts
  stream-features.test.ts      Stereo pan math, shift seed round-trip, Black Box autopsy, grades & Nightmare mode
scripts/
  make_phone_assets.mjs        Makes public/phone/, the smaller models & textures for phones (needs `basisu`)
  pack_models.mjs              Packs new or changed public/models/ files in place for the same picture in fewer bytes
  model_steps.mjs              Steps those two scripts share
  share_pictures.mjs           Last step of pack_models: a picture several models show is kept once, in public/shared/
  qa_capture.mjs               Muted Chrome Metal WebGL2 visual QA (29 shots + tutorial E2E + breach bench)
  playtest_e2e.mjs             Muted Chrome Metal WebGL2 interactive playtest script
blender/                       Headless Blender 4.4 Cycles lightmap & entity optimization pipelines
```

## Code Quality & Linting

- Run `npm run check` (`npm run typecheck && npm run lint && npm test`) and `npm run build` before every PR.
- Strict TypeScript (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`) plus `oxlint --deny-warnings` configured in `.oxlintrc.json`.
- Zero `any`, zero `@ts-ignore` / `@ts-expect-error`, zero non-null assertions (`!`), and zero circular imports (`import/no-cycle`). Use `mustEl()` in `src/ui/hud.ts`, `getCanvas2d()` in `src/render/canvas-utils.ts`, or explicit narrowing.
- Everything under `src/sim/` MUST stay pure TypeScript with zero Three.js imports, zero render/UI/audio/game imports, and zero browser DOM globals (`window`, `document`, `localStorage`, `performance`, `requestAnimationFrame`). Enforced by both `.oxlintrc.json` and `tests/architecture.test.ts`.
- Keep gameplay tuning numbers that are fun to change in `src/remix.config.ts` (plain values, no logic) and internal ones in `src/sim/shift-config.ts` (`as const`), never the same number in both. Name every value of the config file in `REMIX.md` (`tests/remix-kit.test.ts` checks it). Keep new source modules focused and under ~750 lines.

## Rendering & Performance Budget (Locked 60 FPS)

- **Invariant Light Count:** Never dynamically toggle `.visible` on Three.js lights or add/remove lights inside `loadEncounter()` or breach handlers, because changing `NUM_POINT_LIGHTS` / `NUM_SPOT_LIGHTS` triggers WebGL2 GLSL recompilation stalls. Keep lights permanently mounted in `carLightsGroup` / `prowlerLightsGroup` / `jumpscareLightsGroup` and modulate `.intensity` (`0.0` skips PBR shading cleanly via `installDarkLightSkip()`).
- **Pre-Warm Everything:** All breach rigs, KTX2/WebP textures, CRT channels, convex mirror layers, and station orientations are pre-warmed during boot (`vehicles.warmup` + `hardware.warmupFeeds`) before `SHIFT READY`. Preserve this invariant so Deny -> Breach stays flat at ~16.7 ms/frame.
- **Cycles GI + Bounce Light:** Interior lighting relies on Cycles-baked HDR WebP lightmaps (`lm_booth_int.webp`, `lm_booth_ext.webp`) and precomputed `@marginsystems/bounce-light` probes (baked once off-thread, sampled from memory every frame). Always wrap thermal FLIR renders with `bounceLight.withSuspended(...)`.
- **Three.js Layer Contract:**
  - Layer 0 (`LAYER_MAIN`): Main reality visible to all cameras.
  - Layer 1 (`LAYER_HIDE_IN_MIRROR`): Normal meshes hidden from the Convex Mirror during mirror anomalies.
  - Layer 2 (`LAYER_MIRROR_ONLY`): Horror reflections visible ONLY in the Convex Mirror.
  - Layer 3 (`LAYER_THERMAL`): Dedicated FLIR Ironbow thermal proxies rendered ONLY by CAM-01.
- **One Shader Set:** three.js makes other shaders for the screen than for a render target, and for a scene without fog. Compile against `post.target`, and clear the fog for CAM-01 with density 0, never `scene.fog = null`.
- **No `public/basis/` Duplicate:** Three.js `0.186.1` `KTX2Loader` resolves the Vite-bundled Basis transcoder automatically via `import.meta.url`. Do not call `.setTranscoderPath('./basis/')` or commit duplicate Basis files under `public/`.
- **Phones:** Safari closes the page at a few hundred MB, so a phone or tablet must stay under 200 MB of graphics memory. An iPhone stood still for 31 s when the boot made all shaders in one go, so it makes a few between two drawn frames. Phone differences live in `device-look.ts` only; the computer version never loads `public/phone/` and never changes with it.

## Character Seating & Monster Barrier Rules

- **US Left-Hand Drive:** Every vehicle approaches with the US left driver side (`+driverX`) adjacent to Booth 9's front service window (`stopX` parity enforced between `VEHICLE_STOP_X` and `VEHICLE_SPECS`).
- **Natural Seated Drivers:** Keep hips planted squarely forward in bucket seats; apply backrest recline + split neck/head gaze via `driver-seating.ts` and lock both hands onto native steering wheel rims via `solveTwoBoneArmIK`.
- **Zero-Clipping Monsters:** Backseat stowaways MUST use `poseCrouchedStowawayRig` (`|x| <= 0.25 m` of rig center), and breaching Hollow Walkers MUST use `poseMonsterAgainstBarrier` so every arm and claw stays strictly outside the rear door (`z = 1.04`), front glass (`z = -0.95`), and side glass (`|x| = 1.20`). Enforced by `tests/driver-seating.test.ts`.

## Assets & Provenance

- This repository is MIT open source. Every file under `public/` MUST be CC0 1.0, CC BY 4.0 with attribution, Apache-2.0, or own work, actively referenced by runtime code or `booth_manifest.json`, and documented in `ASSETS.md`. `tests/assets.test.ts` enforces this on every test run.
- Always use relative `./` asset URLs in `src/` so the build runs cleanly under any subpath host (including Open Web Arcade).

## Browser QA & Shell Hygiene

- Every Playwright / Chrome visual QA or E2E script MUST pass `--mute-audio` (`tests/architecture.test.ts` enforces this) and terminate any preview server it spawns cleanly.
- Never commit hardcoded personal paths (`/Users/...`) into `src/`, `tests/`, or `scripts/`.
- Never run `rm` on a path built from a shell variable (literal paths only).

## Workflow & PRs

- Never push directly to `main`.
- Follow the Mergestorm issue-first workflow: open a GitHub issue via `mergestorm` `issue_create`, wait for Vortex approval via `issue_review_wait`, open a PR referencing `Fixes #<n>`, adopt into a Mergestorm stack (`auto_land: true`, `auto_review: true`, `auto_patch: false`), and watch until landed.
