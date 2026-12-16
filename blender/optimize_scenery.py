#!/usr/bin/env python3
"""
Optimizes CC0 1.0 Poly Haven photogrammetry coastal landscape assets into compact
1K WebP PBR GLBs under public/models/scenery/ for BOOTH 9 (locked 60 FPS).
"""
from pathlib import Path
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "assets_raw" / "models"
OUT = ROOT / "public" / "models" / "scenery"
OUT.mkdir(parents=True, exist_ok=True)


def downscale_images(max_dim: int = 1024) -> None:
    for img in list(bpy.data.images):
        if img.size[0] == 0 or img.size[1] == 0:
            continue
        w, h = img.size
        if max(w, h) > max_dim:
            s = max_dim / max(w, h)
            try:
                img.scale(max(16, int(w * s)), max(16, int(h * s)))
            except Exception as e:
                print(f"  [Warn] image scale failed on {img.name}: {e}")
        try:
            img.pack()
        except Exception:
            pass


def optimize_asset(
    asset_id: str,
    out_name: str,
    keep_prefixes: tuple[str, ...] | None = None,
    decimate_ratio: float | None = None,
    target_height: float | None = None,
    target_width: float | None = None,
    max_tex_dim: int = 1024,
    webp_quality: int = 84,
) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src_dir = RAW / asset_id
    gltfs = list(src_dir.glob("*.gltf")) + list(src_dir.glob("*.glb"))
    if not gltfs:
        raise FileNotFoundError(f"Missing raw Poly Haven glTF for {asset_id} in {src_dir}")

    bpy.ops.import_scene.gltf(filepath=str(gltfs[0]))
    all_objs = list(bpy.data.objects)
    meshes = [o for o in all_objs if o.type == "MESH"]
    extra_names = [o.name for o in all_objs if o.type != "MESH"]

    if keep_prefixes:
        keep = [m for m in meshes if any(m.name.startswith(p) for p in keep_prefixes)]
        if not keep:
            raise RuntimeError(f"No meshes matched {keep_prefixes} in {asset_id}")
        for dm in meshes:
            if dm not in keep:
                md = dm.data
                bpy.data.objects.remove(dm, do_unlink=True)
                if md and md.users == 0:
                    bpy.data.meshes.remove(md)
        meshes = keep

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = out_name.replace(".glb", "")

    for ename in extra_names:
        eo = bpy.data.objects.get(ename)
        if eo and eo != joined:
            bpy.data.objects.remove(eo, do_unlink=True)

    # Decimate high-poly scans cleanly while preserving silhouette & UVs
    if decimate_ratio is not None and decimate_ratio < 0.99:
        dec = joined.modifiers.new("Decimate", type="DECIMATE")
        dec.ratio = decimate_ratio
        dec.use_collapse_triangulate = True
        bpy.ops.object.select_all(action="DESELECT")
        joined.select_set(True)
        bpy.context.view_layer.objects.active = joined
        bpy.ops.object.modifier_apply(modifier="Decimate")

    # Normalize pivot: center X/Y, ground bottom at Z = 0 in Blender space
    bpy.context.view_layer.update()
    corners = [joined.matrix_world @ Vector(b) for b in joined.bound_box]
    min_x = min(c.x for c in corners)
    max_x = max(c.x for c in corners)
    min_y = min(c.y for c in corners)
    max_y = max(c.y for c in corners)
    min_z = min(c.z for c in corners)
    max_z = max(c.z for c in corners)

    offset = Vector((-(min_x + max_x) * 0.5, -(min_y + max_y) * 0.5, -min_z))
    joined.data.transform(Matrix.Translation(offset))

    cur_w = max(1e-4, max_x - min_x)
    cur_h = max(1e-4, max_z - min_z)
    scale = 1.0
    if target_height is not None:
        scale = target_height / cur_h
    elif target_width is not None:
        scale = target_width / cur_w
    if abs(scale - 1.0) > 1e-4:
        joined.data.transform(Matrix.Scale(scale, 4))

    joined.location = (0, 0, 0)
    joined.rotation_mode = "XYZ"
    joined.rotation_euler = (0, 0, 0)
    joined.scale = (1, 1, 1)

    # Ensure foliage cards render cleanly from both sides with alpha clip
    if asset_id in ("fern_02", "shrub_02", "fir_sapling"):
        for mat in joined.data.materials:
            if mat:
                mat.use_backface_culling = False

    downscale_images(max_tex_dim)

    bpy.ops.object.select_all(action="DESELECT")
    joined.select_set(True)
    out_path = OUT / out_name
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=webp_quality,
        export_draco_mesh_compression_enable=False,
        export_cameras=False,
        export_lights=False,
        export_yup=True,
    )
    tris = len(joined.data.polygons)
    kb = out_path.stat().st_size // 1024
    print(f"[Scenery] {out_name:22s} <- {asset_id:26s} | tris={tris:6d} | size={kb:5d} KB | scale={scale:.3f}")


def main() -> None:
    # 1. Scanned Pacific coastal basalt cliff wall (~42 m span x 5 m tall, ~14k tris)
    optimize_asset(
        "coastal_cliff_01",
        "coastal_cliff.glb",
        decimate_ratio=0.032,
        target_width=44.0,
        max_tex_dim=1024,
        webp_quality=84,
    )
    # 2. High-detail mossy forest boulder (rock04: dramatic vertical mossy rock outcrop)
    optimize_asset(
        "rock_moss_set_01",
        "rock_moss_set.glb",
        keep_prefixes=("rock_moss_set_01_rock04",),
        decimate_ratio=0.55,
        target_height=1.55,
        max_tex_dim=1024,
        webp_quality=84,
    )
    # 3. Lush Pacific Northwest coastal sword fern clump
    optimize_asset(
        "fern_02",
        "coastal_fern.glb",
        keep_prefixes=("fern_02_b",),
        decimate_ratio=None,
        target_height=0.62,
        max_tex_dim=1024,
        webp_quality=84,
    )
    # 4. Dense coastal roadside shrub
    optimize_asset(
        "shrub_02",
        "coastal_shrub.glb",
        keep_prefixes=("shrub_02_b",),
        decimate_ratio=0.75,
        target_height=1.45,
        max_tex_dim=1024,
        webp_quality=84,
    )
    # 5. High-detail volumetric Poly Haven coastal fir evergreen (normalized to height=1.0 for clean 6-9m scaling!)
    optimize_asset(
        "fir_sapling",
        "coastal_fir.glb",
        keep_prefixes=("fir_sapling_a",),
        decimate_ratio=0.11,
        target_height=1.0,
        max_tex_dim=1024,
        webp_quality=82,
    )
    # 6. Weathered timber coastal highway utility pole with crossarms, ceramic insulators & pole transformer!
    optimize_asset(
        "modular_electricity_poles",
        "utility_pole.glb",
        keep_prefixes=("preset_01_",),
        decimate_ratio=0.55,
        target_height=7.2,
        max_tex_dim=1024,
        webp_quality=84,
    )


if __name__ == "__main__":
    main()
