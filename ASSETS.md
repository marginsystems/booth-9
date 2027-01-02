# Assets & Attribution

All shipped assets under `public/` are CC0 1.0 (Poly Haven), CC BY 4.0 (attributed below), or authored specifically for **BOOTH 9** (MIT). Automated tests in `tests/assets.test.ts` verify that every file under `public/` is actively used and attributed here.

`public/phone/` holds a smaller copy of every model and texture below for phones and tablets, under the same licence as its original. `node scripts/make_phone_assets.mjs` makes them; run it again after changing an original.

`node scripts/pack_models.mjs` packs the models under `public/models/` for a smaller download: shapes with meshopt, pictures with the same pixels. Run it after adding or changing a model, before making the phone copy.

`public/shared/` holds pictures that two or more of those models show, such as the sedan's and the police car's paint. Each file is named after one of its models and has the same licence. The same script makes them.

## Architecture, Props & PBR Textures (Poly Haven - CC0 1.0)

Baked into `public/models/booth_world.glb`, `public/textures/lm_booth_int.webp`, `public/textures/lm_booth_ext.webp`, and `public/hdr/env_booth.hdr` via `blender/build_and_bake.py`:

- **Models (CC0 1.0, Poly Haven):** `television_02`, `vintage_radio_transceiver`, `desk_lamp_arm_01`, `clipboard`, `plastic_thermos`, `cigarette_pack`, `vintage_lighter`, `vintage_flashlight`, `alarm_clock_01`, `binder_notebook`, `metal_toolbox`, `industrial_caged_sconce`, `medical_box`, `korean_fire_extinguisher_01`, `metal_trash_can`, `wall_clock`, `fire_alarm`, `utility_box_01`, `security_camera_01`, `security_light`, `concrete_road_barrier_02`, `street_lamp_01`, `caged_hanging_light`.
- **Textures (CC0 1.0, Poly Haven):** `asphalt_04` (`public/textures/asphalt_*.jpg`), `forest_ground_04` (`public/textures/forest_*.webp` via `marginsystems/the-lost-storm@2ead84dc`), plus `old_linoleum_flooring_01`, `green_metal_rust`, `rusty_painted_metal`, `painted_metal_shutter`, `concrete_wall_008`, `painted_plaster_wall`, and `rust_coarse_01` baked into `booth_world.glb`.

## Vehicles & Coastal Highway Scenery (CC BY 4.0 & CC0 1.0)

Reused from `marginsystems/rainline`, `marginsystems/coastline`, and `marginsystems/the-lost-storm` (fictional makes, no real car brands):

| File | Source | Licence |
| --- | --- | --- |
| `public/models/traffic/sedan.glb` | Fairheaven LT '80 by Daniel Zhabotinsky (Sketchfab) | CC BY 4.0 |
| `public/models/traffic/wagon.glb` | Fairheaven SW '84 by Daniel Zhabotinsky (Sketchfab) | CC BY 4.0 |
| `public/models/traffic/police.glb` | Fairheaven LT '80 Cop Cruiser by Daniel Zhabotinsky (Sketchfab) | CC BY 4.0 |
| `public/models/traffic/hatch.glb` | Kiri '86 by Daniel Zhabotinsky (Sketchfab) | CC BY 4.0 |
| `public/models/traffic/pickup.glb` | Doutrive '78 by Daniel Zhabotinsky (Sketchfab) | CC BY 4.0 |
| `public/models/traffic/taxi.glb` | Canyon '75 Taxi by Daniel Zhabotinsky (Sketchfab) | CC BY 4.0 |
| `public/models/traffic/van.glb` | Shvan '92 by Daniel Zhabotinsky (Sketchfab) | CC BY 4.0 |
| `public/models/traffic/ambulance.glb` | Shvan '92 Ambulance by Daniel Zhabotinsky (Sketchfab) | CC BY 4.0 |
| `public/models/traffic/coupe.glb` | Sculpted coupe (`car.glb` via `marginsystems/coastline@267eb87a`) | MIT |
| `public/models/traffic/suv.glb` | 2013 Harbor SRT SUV by Galaxy Car Showroom (Sketchfab, badging scrubbed via `marginsystems/coastline@267eb87a`) | CC BY 4.0 |
| `public/models/scenery/pine.glb` | Pine trees pack by LOLIPOP (Sketchfab) | CC BY 4.0 |
| `public/models/scenery/ponderosa-mature.glb` | Pine Forest at Sunset by Jagobo (Sketchfab) | CC BY 4.0 |
| `public/models/scenery/rock_face_a.glb` | Rock Face 01 (`rock_face_01`) by Dario Barresi (Poly Haven via `marginsystems/the-lost-storm@2ead84dc`) | CC0 1.0 |
| `public/models/scenery/rock_face_b.glb` | Rock Face 02 (`rock_face_02`) by Dario Barresi & Rico Cilliers (Poly Haven via `marginsystems/the-lost-storm@2ead84dc`) | CC0 1.0 |
| `public/models/scenery/boulder_large.glb` | Boulder 01 (`boulder_01`) by Rico Cilliers (Poly Haven via `marginsystems/the-lost-storm@2ead84dc`) | CC0 1.0 |
| `public/models/scenery/coastal_cliff.glb` | Coastal Cliff 01 (`coastal_cliff_01`, Poly Haven, optimized via `blender/optimize_scenery.py`) | CC0 1.0 |
| `public/models/scenery/rock_moss_set.glb` | Rock Moss Set 01 (`rock_moss_set_01`, Poly Haven, optimized via `blender/optimize_scenery.py`) | CC0 1.0 |
| `public/models/scenery/coastal_fern.glb` | Fern 02 (`fern_02`, Poly Haven, optimized via `blender/optimize_scenery.py`) | CC0 1.0 |
| `public/models/scenery/coastal_shrub.glb` | Shrub 02 (`shrub_02`, Poly Haven, optimized via `blender/optimize_scenery.py`) | CC0 1.0 |
| `public/models/scenery/coastal_fir.glb` | Fir Sapling (`fir_sapling`, Poly Haven, optimized via `blender/optimize_scenery.py`) | CC0 1.0 |
| `public/models/scenery/utility_pole.glb` | Modular Electricity Poles (`modular_electricity_poles`, Poly Haven, optimized via `blender/optimize_scenery.py`) | CC0 1.0 |
| `public/models/scenery/earth_roots_a.glb`, `earth_roots_b.glb` | Root Cluster 01 & 02 by Jenelle van Heerden & Rico Cilliers (Poly Haven via `marginsystems/the-lost-storm@2ead84dc`) | CC0 1.0 |
| `public/models/scenery/dead_tree_a.glb` | Dead Tree Trunk 02 by Jenelle van Heerden & Rico Cilliers (Poly Haven via `marginsystems/the-lost-storm@2ead84dc`) | CC0 1.0 |
| `public/models/scenery/cone.glb` | Street Asset Pack by vmatthew (Sketchfab, 2K KTX2 via `marginsystems/coastline`) | CC BY 4.0 |
| `public/models/scenery/refuse-bin.glb` | Street Asset Pack by vmatthew (Sketchfab, 2K KTX2 via `marginsystems/coastline`) | CC BY 4.0 |
| `public/models/scenery/fallen-log.glb` | Dead Tree Trunk by Rob Tuytel (Poly Haven, 2K Cycles-baked KTX2 via `marginsystems/coastline`) | CC0 1.0 |
| `public/models/scenery/trash-barrel.glb` | Dented 55-gallon drum (2K Cycles-baked KTX2 via `marginsystems/coastline`) | CC0 1.0 |
| `public/models/scenery/delineator.glb` | Road delineator (`marginsystems/rainline`) | MIT |

## Characters & Horror Entities (CC0 1.0 & CC BY 4.0)

| File | Source | Edits | Licence |
| --- | --- | --- | --- |
| `public/models/civilians.glb` | MakeHuman MPFB & system assets, Quaternius Universal Base Characters (2K KTX2 from `marginsystems/coastline`) | Adult male and female rigged characters with swappable hairstyles, eyes, brows, and 2K casual attire | CC0 1.0 |
| `public/models/character.glb` | MakeHuman MPFB & system assets, Quaternius Universal Base Characters (2K KTX2 from `marginsystems/coastline`) | Adult rigged casual-suit character (`suit` driver cast) with 2K ETC1S KTX2 textures | CC0 1.0 |
| `public/models/character-ual2-anims.glb` | Quaternius Universal Animation Library 1 & 2 Standard (from `marginsystems/coastline`) | Retargeted driving and seated clips (`Driving_Loop`, `Sitting_Idle_Loop`) | CC0 1.0 |
| `public/models/hollow_walker.glb` | The Hollow Walker by Dreadworks (Fab, generated with Meshy AI) | Decimated to 13.5k polys and compressed to 1K WebP textures in `blender/optimize_horror_cast.py`; retained `Walking`, `Running`, and `Skill_01` animations | CC BY 4.0 |
| `public/models/doctor_visitor.glb` | The Doctor/Torturer - Animated by Tony Flanagan (Fab) | Briefcase removed, decimated to 7.5k polys, and compressed to 1K WebP textures in `blender/optimize_horror_cast.py` | CC BY 4.0 |

## Real-Time Bounce Light, Transcoder & Audio

- `src/three-kit/bounce-light/*`: Synced from `@marginsystems/bounce-light` (`0.1.0@cdb8c2fb26a6`), precomputed 2.5D paged irradiance and directional probe volume baked once off-thread and sampled from GPU memory every frame.
- Basis Universal KTX2 transcoder: Bundled directly from `three` (`examples/jsm/libs/basis/basis_transcoder.{js,wasm}`) by Vite via `import.meta.url` (Apache-2.0, zero CDN fetches).
- `public/audio/*.mp3` and `public/audio/voices/*.mp3`: Generated via ElevenLabs Sound Generation and Text-to-Speech (`scripts/generate_elevenlabs_audio.mjs`).
