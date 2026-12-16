#!/usr/bin/env python3
"""
Downloads curated CC0 Poly Haven 1K models and PBR textures into assets_raw/ for BOOTH 9.
Idempotent: skips any file already present.
"""
import concurrent.futures
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "assets_raw"

MODELS = [
    "vintage_radio_transceiver",
    "television_02",
    "desk_lamp_arm_01",
    "clipboard",
    "plastic_thermos",
    "security_camera_01",
    "security_light",
    "utility_box_01",
    "fire_alarm",
    "caged_hanging_light",
    "concrete_road_barrier_02",
    "street_lamp_01",
    "metal_trash_can",
    "wall_clock",
    "cigarette_pack",
    "vintage_lighter",
    "vintage_flashlight",
    "alarm_clock_01",
    "industrial_caged_sconce",
    "medical_box",
    "korean_fire_extinguisher_01",
    "binder_notebook",
    "metal_toolbox",
    "coastal_cliff_01",
    "rock_moss_set_01",
    "fern_02",
    "shrub_02",
    "fir_sapling",
    "modular_electricity_poles",
]

TEXTURES = [
    "old_linoleum_flooring_01",
    "green_metal_rust",
    "rusty_painted_metal",
    "painted_metal_shutter",
    "concrete_wall_008",
    "painted_plaster_wall",
    "rust_coarse_01",
]

HEADERS = {"User-Agent": "booth-9-asset-builder/1.0"}


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.loads(r.read().decode())


def download_file(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 200:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=45) as r:
        dest.write_bytes(r.read())


def fetch_model(asset_id: str) -> str:
    data = fetch_json(f"https://api.polyhaven.com/files/{asset_id}")
    gltf = data.get("gltf", {})
    res = "1k" if "1k" in gltf else next(iter(gltf.keys()))
    entry = gltf[res]["gltf"]
    base_dir = RAW / "models" / asset_id
    download_file(entry["url"], base_dir / f"{asset_id}_{res}.gltf")
    for rel, info in entry.get("include", {}).items():
        download_file(info["url"], base_dir / rel)
    return f"model:{asset_id} ({res})"


def fetch_texture(asset_id: str) -> str:
    data = fetch_json(f"https://api.polyhaven.com/files/{asset_id}")
    base_dir = RAW / "textures" / asset_id
    downloaded = []
    for map_key, out_name in [("Diffuse", "Diffuse"), ("arm", "arm"), ("nor_gl", "nor_gl")]:
        m = data.get(map_key, {})
        if not m:
            continue
        res = "1k" if "1k" in m else next(iter(m.keys()))
        fmts = m[res]
        ext = "jpg" if "jpg" in fmts else ("png" if "png" in fmts else next(iter(fmts.keys())))
        download_file(fmts[ext]["url"], base_dir / f"{out_name}.{ext}")
        downloaded.append(map_key)
    return f"tex:{asset_id} ({','.join(downloaded)})"


def main():
    tasks = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        for mid in MODELS:
            tasks.append(ex.submit(fetch_model, mid))
        for tid in TEXTURES:
            tasks.append(ex.submit(fetch_texture, tid))
        for fut in concurrent.futures.as_completed(tasks):
            try:
                print("[ok]", fut.result())
            except Exception as e:
                print("[err]", e)


if __name__ == "__main__":
    main()
