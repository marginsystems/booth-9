# BOOTH 9

**Play it now:** [booth-9.openwebarcade.com](https://booth-9.openwebarcade.com) · [Open Web Arcade listing](https://openwebarcade.com/games/booth-9)

[![Listed on Open Web Arcade](https://openwebarcade.com/badge.svg)](https://openwebarcade.com/games/booth-9)

**A Cycles-baked photorealistic first-person night-shift highway tollbooth horror game in Three.js - *Papers, Please* meets *Fears to Fathom*.**

![BOOTH 9 - Backseat Stowaways on Live Thermal FLIR](docs/cover.jpg)

| Live Thermal FLIR vs. Rain-Streaked Glass | Emergency Steel Shutter Slam |
| --- | --- |
| ![Thermal stowaways](docs/thermal-stowaways.jpg) | ![Shutter slam](docs/shutter-breach.jpg) |

| Live CAM-03 License Plate Inspection | Live CAM-02 Rear Alley Night Vision |
| --- | --- |
| ![Plate cam](docs/plate-cam.jpg) | ![Rear CCTV prowler](docs/rear-cctv.jpg) |

## Premise

12:00 AM to 5:00 AM at **Route 1 Coastal Fogway, Milepost 47**. A rockslide has closed Route 1 North past Mile 52, leaving you alone inside **BOOTH 9** to screen every car rolling out of the coastal rain and fog.

Most drivers are exhausted locals heading into Harbor Cove. Some are not.

## Core Systems & Rendering

- **Blender 4.4 Cycles Metal GPU Baked GI:** Dual 2048x2048 HDR WebP multi-bounce lightmaps (`lm_booth_int.webp`, `lm_booth_ext.webp`), a 360-degree Cycles indoor reflection probe (`env_booth.hdr`), Poly Haven CC0 photogrammetry desk props, and a custom AgX filmic post-processing pipeline locked at **60 FPS** in WebGL2.
- **Custom GLSL Wet Coastal Storm:** Vertically streaked rain-on-glass shader catching approaching headlights, sodium-vapor canopy glow, and red/blue emergency strobes; wet rain-ripple asphalt reflections; volumetric falling rain streaks; and rolling coastal lightning.
- **Real GPU Multi-Camera CRT & Convex Mirror:**
  - **`1` CAM-01 (FLIR Thermal):** Overhead canopy thermal camera rendering live Ironbow heat signatures - catching **3 white-hot stowaways** crammed behind headrests or **dead-cold impostors** with zero body heat.
  - **`2` CAM-02 (Rear Alley IR):** Monochrome night-vision CCTV watching your rear steel door as denied anomalies exit their vehicles and stalk around the booth.
  - **`3` CAM-03 (Plate / Approach):** Tight gate-bollard security camera letting you read each vehicle's physical front license plate against their Transit Pass and Dispatch BOLO alerts.
  - **Live Exterior Convex Mirror:** Mounted outside the front-right glass using Three.js camera layers to reveal mirror-only anomalies (empty driver seats, bent necks, and looming rear silhouettes).
- **ElevenLabs Voice Cast & Horror Foley:** 23 spoken voice clips (Highway Patrol Dispatch + 9 unique drivers routed through live WebAudio VHF radio / toll intercom bandpass DSP) and 18 bespoke horror foley & ambience tracks.
- **Tactile Defense & Escalation:** Blast the **Overhead Floodlight** (manages real heat capacitor), slam the **Corrugated Steel Shutter** (drains backup battery), swivel to lock the **Rear Steel Deadbolt**, and reset the sparking **Fuse Breaker** during witching-hour blackouts.

## Controls

Click directly on any physical 3D switch, CRT button, Transit Pass, clipboard, deadbolt, or fuse breaker - or use keyboard hotkeys:

| Key | Action |
| --- | --- |
| `A` / `W` / `D` / `Tab` | Look Left (Radio/Rules) / Center (Window) / Right (CRT & Mirror) / Rear (Steel Door & Breaker) |
| `1` / `2` / `3` | Switch CRT Feed: `1` FLIR Thermal / `2` Rear Alley IR / `3` Plate Cam |
| `F` | Toggle Exterior Overhead Floodlight |
| `E` | Push-to-Talk Intercom (question driver) |
| `Q` | Inspect Driver Transit Pass in Pass-Through Tray |
| `C` | Read Night-Shift Rules & Live Dispatch BOLO Clipboard |
| `G` | Approve & Lift Hydraulic Gate |
| `X` | Deny & Flash Stop Sign |
| `Space` | Slam / Release Emergency Steel Shutter |
| `L` | Lock / Unlock Rear Steel Door Deadbolt |
| `B` | Reset Tripped Fuse Breaker |
| `M` | Mute / Unmute Audio |

## Run Locally

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5209`.

## Tests & Build

```bash
npm run typecheck
npm test
npm run build
```

## License

Code and authored assets are MIT licensed ([LICENSE](LICENSE)). Third-party CC0 / CC BY 4.0 models and textures are attributed in [ASSETS.md](ASSETS.md).
