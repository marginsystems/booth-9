# BOOTH 9

**Play it now:** [booth-9.openwebarcade.com](https://booth-9.openwebarcade.com) · [Open Web Arcade listing](https://openwebarcade.com/games/booth-9)

[![Listed on Open Web Arcade](https://openwebarcade.com/badge.svg)](https://openwebarcade.com/games/booth-9)

Open Web Arcade also lists other [open-source horror games you can play in a browser](https://openwebarcade.com/collections/open-source-horror-games).

**A Cycles-baked photorealistic first-person night-shift highway tollbooth horror game in Three.js - *Papers, Please* meets *Fears to Fathom*.**

![BOOTH 9 - Backseat Stowaways on Live Thermal FLIR](docs/cover.jpg)

| Live Thermal FLIR vs. Rain-Streaked Glass | Emergency Steel Shutter Slam |
| --- | --- |
| ![Thermal stowaways](docs/thermal-stowaways.jpg) | ![Shutter slam](docs/shutter-breach.jpg) |

| White Cargo Van Inspection (Doctor Visitor & Mirror Anomaly) | Live CAM-02 Rear Alley Night Vision |
| --- | --- |
| ![White cargo van inspection](docs/plate-cam.jpg) | ![Rear CCTV prowler](docs/rear-cctv.jpg) |

## Premise

12:00 AM to 5:00 AM at **Route 1 Coastal Fogway, Milepost 47**. A rockslide has closed Route 1 North past Mile 52, leaving you alone inside **BOOTH 9** to screen every car rolling out of the coastal rain and fog.

Most drivers are exhausted locals heading into Harbor Cove. Some are not.

## Core Systems & Rendering

- **Blender 4.4 Cycles Metal GPU Baked GI + Real-Time Bounce Light:** Dual 2048x2048 HDR WebP multi-bounce lightmaps (`lm_booth_int.webp`, `lm_booth_ext.webp`), a 360-degree Cycles reflection probe (`env_booth.hdr`), Poly Haven CC0 desk props, and **`@marginsystems/bounce-light`** (baked 2.5D paged irradiance and directional probe volume with 3D AABB occlusion and automatic floor/wall bounce patches lighting moving vehicles, clearcoat paint, wet asphalt, and characters at locked **60 FPS** in WebGL2).
- **Interactive Guided Tutorial & 5 Structured Shift Rules:** First-time players get a live 7-step in-booth walkthrough on Vehicle #1 covering the structured 5-Rule Shift Protocol (`C`), Transit Pass (`Q`), Plate Cam (`3`), FLIR Thermal (`1`), Floodlight (`F`) & Side Mirror (`D`), Intercom (`E`), and Breach Defense (`Space` / `Tab -> L`), with a live per-car inspection checklist and 1-click Skip Guide option.
- **High-Fidelity Rigged Characters & US Left-Hand Drive:** Every vehicle approaches on the US left driver side directly beside Booth 9's service window with roof-safe seated MakeHuman drivers (`Driving_Loop`, CC0 1.0), weathered trenchcoat visitors (`The Doctor/Torturer`, CC BY 4.0), and animated `The Hollow Walker` entities (CC BY 4.0) for backseat stowaways, mirror anomalies, rear alley prowlers, front-window breaches, and jumpscares.
- **Custom GLSL Wet Coastal Storm:** Vertically streaked rain-on-glass shader catching approaching headlights, sodium-vapor canopy glow, and red/blue emergency strobes; wet rain-ripple asphalt reflections; volumetric falling rain streaks; and rolling coastal lightning.
- **Real GPU Multi-Camera CRT & Convex Mirror:**
  - **`1` CAM-01 (FLIR Thermal):** Overhead canopy thermal camera rendering live Ironbow heat signatures - catching **3 white-hot stowaways** crammed behind headrests or **dead-cold impostors** with zero body heat.
  - **`2` CAM-02 (Rear Alley IR):** Monochrome night-vision CCTV watching your rear steel door as denied anomalies exit their vehicles and stalk around the booth.
  - **`3` CAM-03 (Plate / Approach):** Tight gate-bollard security camera letting you read each vehicle's physical front license plate against their Transit Pass and Dispatch BOLO alerts.
  - **Live Exterior Convex Mirror:** Mounted outside the front-right glass using Three.js camera layers to reveal mirror-only anomalies (empty driver seats, bent necks, and looming rear silhouettes).
- **ElevenLabs Voice Cast & Horror Foley:** 23 spoken voice clips (Highway Patrol Dispatch + 9 unique drivers routed through live WebAudio VHF radio / toll intercom bandpass DSP) and 18 bespoke horror foley & ambience tracks.
- **Tactile Defense & Unscripted Dead-Air Twists:** Flash the **Overhead Floodlight** (heat capacitor) to expose stowaways hidden in backseat shadow, slam the **3-Sided Wrap-Around Steel Blast Shutters** (`Space`, sealing front, left, and right glass), time the **Electromagnetic Rear Mag-Lock** (`Tab -> L`, ~14 s thermal hold, drops immediately on blackout), continuously **hold `[B]` for 1.6 s** at the rear fuse panel to restore blackout power, and survive unscripted empty-road twists (`rear_intruder`, `side_knocker`, `blackout_stalk`, `false_headlights`).

## Controls

Click directly on any physical 3D switch, CRT button, Transit Pass, clipboard, deadbolt, or fuse breaker - or use keyboard hotkeys:

| Key | Action |
| --- | --- |
| `A` / `W` / `D` / `Tab` | Look Left (Radio/Rules) / Center (Window) / Right (CRT & Mirror) / Rear (Steel Door & Breaker) |
| `1` / `2` / `3` | Switch CRT Feed: `1` FLIR Thermal / `2` Rear Alley IR / `3` Plate Cam |
| `F` | Toggle Exterior Overhead Floodlight |
| `E` | Push-to-Talk Intercom (question driver) |
| `Q` | Inspect Driver Transit Pass in Pass-Through Tray |
| `C` | Read Structured 5-Rule Night-Shift Protocol & Live Dispatch BOLO Clipboard |
| `H` | Open Operator Quick Reference & Breach Survival Guide |
| `G` | Approve & Lift Hydraulic Gate |
| `X` | Deny & Flash Stop Sign |
| `Space` | Slam / Release 3-Sided Armored Blast Shutters (Front + Left + Right Glass) |
| `L` | Engage / Release Timed Electromagnetic Rear Mag-Lock (~14 s hold, drops on blackout) |
| `Hold B` | Hold 1.6 s at Rear Door Station to Reset Tripped Fuse Breaker |
| `M` | Mute / Unmute Audio |

## Run Locally

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5209`.

## Remix it

Make your own version: tell your agent "remix this game, but make the monsters cats". [REMIX.md](REMIX.md) explains how the game is built and how to swap things, and [src/remix.config.ts](src/remix.config.ts) holds the values that are fun to change. Publish the result as your own entry at [openwebarcade.com/games/booth-9/remix](https://openwebarcade.com/games/booth-9/remix).

## Checks, Tests & Build

```bash
npm run check   # tsc typecheck + oxlint --deny-warnings + Node unit & guardrail tests
npm run build
```

See [AGENTS.md](AGENTS.md) for architecture boundaries, rendering invariants, and QA commands.

## License

Code and authored assets are MIT licensed ([LICENSE](LICENSE)). Third-party CC0 / CC BY 4.0 models and textures are attributed in [ASSETS.md](ASSETS.md).
