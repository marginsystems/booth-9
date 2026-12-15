#!/usr/bin/env python3
"""
BOOTH 9 - Optimize CC BY 4.0 High-Fidelity Horror Cast GLBs for WebGL2.
Converts embedded PNG/JPEG textures to crisp 1024px WebP and exports:
  1. public/models/hollow_walker.glb  (The Hollow Walker by Dreadworks, CC BY 4.0)
  2. public/models/doctor_visitor.glb (The Doctor/Torturer by Tony Flanagan, CC BY 4.0 - briefcase hidden for seated driving)
"""
import os
import sys
from pathlib import Path
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "models"
SRC_HOLLOW = Path(
    os.environ.get(
        "BOOTH9_SRC_HOLLOW",
        sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 1 else str(ROOT / "assets_raw" / "hollow_walker_src.glb"),
    )
)
SRC_DOCTOR = Path(
    os.environ.get(
        "BOOTH9_SRC_DOCTOR",
        sys.argv[sys.argv.index("--") + 2] if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 2 else str(ROOT / "assets_raw" / "doctor_visitor_src.glb"),
    )
)


def downscale_images(max_dim=1024):
    for img in bpy.data.images:
        w, h = img.size[0], img.size[1]
        if w == 0 or h == 0:
            continue
        if max(w, h) > max_dim:
            scale = max_dim / max(w, h)
            nw = max(64, int(round(w * scale)))
            nh = max(64, int(round(h * scale)))
            img.scale(nw, nh)
            img.pack()


def measure_bounds():
    deps = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        eo = obj.evaluated_get(deps)
        me = eo.to_mesh()
        for v in me.vertices:
            w = obj.matrix_world @ v.co
            p3 = Vector((w.x, w.z, -w.y))
            for i in range(3):
                mn[i] = min(mn[i], p3[i])
                mx[i] = max(mx[i], p3[i])
        eo.to_mesh_clear()
    return mn, mx


def strip_bone_shapes():
    # Blender glTF importer creates an orphan 'Icosphere' mesh for bone custom shapes; remove it!
    for obj in list(bpy.data.objects):
        if obj.name.startswith("Icosphere") or (obj.type == "MESH" and obj.name not in bpy.context.scene.objects):
            bpy.data.objects.remove(obj, do_unlink=True)


def decimate_skinned(target_polys):
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    total = sum(len(o.data.polygons) for o in meshes)
    if total <= target_polys or total <= 0:
        return
    ratio = max(0.01, target_polys / total)
    for obj in meshes:
        cur = len(obj.data.polygons)
        if cur < 32:
            continue
        mod = obj.modifiers.new("Decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = obj
        # Move Decimate ahead of any Armature modifier before applying so bind-pose weights stay clean
        bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    final_total = sum(len(o.data.polygons) for o in meshes)
    print(f"  decimated total polys: {total} -> {final_total} (target {target_polys})")


def process_hollow():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC_HOLLOW))
    strip_bone_shapes()
    decimate_skinned(13500)
    # Keep only essential clips (Walking, Running, Skill_01) to keep bundle tight
    keep = {"Walking", "Running", "Skill_01"}
    for act in list(bpy.data.actions):
        if act.name not in keep:
            bpy.data.actions.remove(act)
    # Remove unused NLA tracks referencing dropped clips
    for obj in bpy.context.scene.objects:
        if obj.animation_data and obj.animation_data.nla_tracks:
            for tr in list(obj.animation_data.nla_tracks):
                if all(st.action is None or st.action.name not in keep for st in tr.strips):
                    obj.animation_data.nla_tracks.remove(tr)
    downscale_images(1024)
    mn, mx = measure_bounds()
    print(f"[Hollow] bounds X:[{mn.x:.2f},{mx.x:.2f}] Y:[{mn.y:.2f},{mx.y:.2f}] Z:[{mn.z:.2f},{mx.z:.2f}] actions:{[a.name for a in bpy.data.actions]}")
    out_path = OUT / "hollow_walker.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=84,
        export_yup=True,
        use_visible=True,
        export_animations=True,
        export_skins=True,
        export_normals=True,
    )
    print(f"[Hollow] wrote {out_path.name} ({out_path.stat().st_size // 1024} KB)")


def process_doctor():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SRC_DOCTOR))
    strip_bone_shapes()
    # Remove briefcase mesh so he sits cleanly inside vehicles without clipping the door!
    for obj in list(bpy.context.scene.objects):
        if obj.type == "MESH":
            mats = [m.name for m in obj.data.materials if m]
            if any(m.lower() == "case" for m in mats) or "case" in obj.name.lower():
                print(f"[Doctor] removing briefcase object: {obj.name} ({mats})")
                bpy.data.objects.remove(obj, do_unlink=True)
    decimate_skinned(7500)
    # Keep only Idle clip (drastically trims keyframes & size while keeping full skeletal rig!)
    keep = {"Idle"}
    for act in list(bpy.data.actions):
        if act.name not in keep:
            bpy.data.actions.remove(act)
    for obj in bpy.context.scene.objects:
        if obj.animation_data and obj.animation_data.nla_tracks:
            for tr in list(obj.animation_data.nla_tracks):
                if all(st.action is None or st.action.name not in keep for st in tr.strips):
                    obj.animation_data.nla_tracks.remove(tr)
    downscale_images(1024)
    mn, mx = measure_bounds()
    print(f"[Doctor] bounds X:[{mn.x:.2f},{mx.x:.2f}] Y:[{mn.y:.2f},{mx.y:.2f}] Z:[{mn.z:.2f},{mx.z:.2f}] actions:{[a.name for a in bpy.data.actions]}")
    out_path = OUT / "doctor_visitor.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=84,
        export_yup=True,
        use_visible=True,
        export_animations=True,
        export_skins=True,
        export_normals=True,
    )
    print(f"[Doctor] wrote {out_path.name} ({out_path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    process_hollow()
    process_doctor()
