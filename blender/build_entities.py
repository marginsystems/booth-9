#!/usr/bin/env python3
"""
BOOTH 9 - Blender 4.4 Voxel-Sculpted Nightmare Horror Entities & Commuter Driver Rig Builder.

Uses Blender Voxel Remesh + multi-octave Perlin surface erosion + gnarled multi-jointed claws
+ wet pleated raincoats/hoods to create genuinely terrifying, photorealistic low-light horror rigs:
  1. public/models/driver_normal.glb  - Grounded late-night coastal commuter silhouette
  2. public/models/entity_mimic.glb   - Gaunt hollow-eyed raincoat mimic with unhinging jagged jaw
  3. public/models/entity_crawler.glb - Shrouded backseat stowaway with sunken eyes & crooked talons

Convention: Built in Blender Z-up facing -Y so glTF Y-up export faces +Z cleanly in Three.js!
"""
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "models"


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, hex_rgb, roughness=0.65, metallic=0.0, coat=0.0, emis_hex=None, emis_str=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]

    def hex_to_lin(h):
        srgb = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
        return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]

    bsdf.inputs["Base Color"].default_value = (*hex_to_lin(hex_rgb), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.16
    if emis_hex and emis_str > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*hex_to_lin(emis_hex), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emis_str
    return mat


def bm_to_obj(bm, mat, name="part"):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def xform(loc, rot=None, scale=(1.0, 1.0, 1.0)):
    r = Euler(rot or (0.0, 0.0, 0.0), "XYZ").to_matrix().to_4x4()
    return Matrix.Translation(Vector(loc)) @ r @ Matrix.Diagonal((*scale, 1.0))


def aim_z(direction):
    d = Vector(direction)
    if d.length < 1e-6:
        return Matrix.Identity(4)
    return Vector((0.0, 0.0, 1.0)).rotation_difference(d.normalized()).to_matrix().to_4x4()


def ellipsoid(center, radii, mat, rot=None, seg=18, rings=12):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    bm.transform(xform(center, rot, radii))
    return bm_to_obj(bm, mat)


def limb(start, end, r1, r2, mat, seg=10):
    s, e = Vector(start), Vector(end)
    d = e - s
    if d.length < 1e-5:
        return ellipsoid(start, (r1, r1, r1), mat)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=d.length)
    bm.transform(Matrix.Translation((s + e) * 0.5) @ aim_z(d))
    for pt, rad in ((s, r1), (e, r2)):
        cap = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=6, radius=rad)
        bmesh.ops.transform(bm, matrix=Matrix.Translation(pt) @ aim_z(d), verts=cap["verts"])
    return bm_to_obj(bm, mat)


def tooth(base, direction, r, length, mat):
    d = Vector(direction).normalized()
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=r, radius2=r * 0.14, depth=length)
    bm.transform(Matrix.Translation(Vector(base) + d * (length * 0.5)) @ aim_z(d))
    return bm_to_obj(bm, mat)


def voxel_fuse(parts, mat, voxel=0.011, lumps=0.0035, decimate=0.35, smooth_iters=5):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    rem = obj.modifiers.new("Remesh", "REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = voxel
    bpy.ops.object.modifier_apply(modifier=rem.name)
    sm = obj.modifiers.new("Smooth", "SMOOTH")
    sm.factor = 0.58
    sm.iterations = smooth_iters
    bpy.ops.object.modifier_apply(modifier=sm.name)
    if lumps > 0:
        for v in obj.data.vertices:
            b = noise.noise(v.co * 16.0) + 0.45 * noise.noise(v.co * 34.0)
            v.co += v.normal * lumps * b
    if decimate < 0.99:
        dec = obj.modifiers.new("Dec", "DECIMATE")
        dec.ratio = decimate
        bpy.ops.object.modifier_apply(modifier=dec.name)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return obj


def join_part(name, parts, pivot, parent=None, parent_world_pivot=(0.0, 0.0, 0.0)):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    obj.data.transform(Matrix.Translation(-Vector(pivot)))
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if parent is not None:
        obj.parent = parent
        obj.location = Vector(pivot) - Vector(parent_world_pivot)
    else:
        obj.location = Vector(pivot)
    return obj


def draped_hood_or_coat(r_bot, r_top, z_bot, z_top, mat, folds=16, dome_hood=False):
    """Draped weathered dark coat or smoothly domed cloth hood (NEVER flat bucket top!)."""
    bm = bmesh.new()
    count = folds * 2
    rows = 12
    grid = []
    for row in range(rows + 1):
        t = row / rows
        ring_v = []
        for i in range(count):
            ang = math.tau * i / count
            fold = 1.0 - 0.09 * (1.0 - t) * (0.5 + 0.5 * math.sin(ang * folds * 0.5 + t * 2.4))
            if dome_hood:
                # Smooth arched cloth hood rounding organically over top of cranium!
                dome = math.cos(max(0.0, (t - 0.55) / 0.45) * (math.pi * 0.48))
                r = (r_bot + (r_top - r_bot) * t) * dome * fold
                x = r * math.cos(ang)
                y = r * math.sin(ang)
                # Open arched hood frame in front (-Y) revealing the gaunt sunken skull!
                if y < -0.015 and t > 0.12 and t < 0.88:
                    y *= 0.25
                    x *= 1.06
            else:
                # Sloped hunched coat shoulders narrowing organically into collar
                taper = (1.0 - t) ** 1.1
                shoulder_pinch = 1.0 - 0.35 * max(0.0, (t - 0.82) / 0.18)
                r = (r_top + (r_bot - r_top) * taper) * shoulder_pinch * fold
                x = r * math.cos(ang)
                y = r * math.sin(ang) * 0.72
            z = z_bot + (z_top - z_bot) * t
            ring_v.append(bm.verts.new((x, y, z)))
        grid.append(ring_v)
    for row in range(rows):
        for i in range(count):
            j = (i + 1) % count
            bm.faces.new((grid[row][i], grid[row][j], grid[row + 1][j], grid[row + 1][i]))
    if dome_hood:
        # Close rounded cloth crown apex cleanly
        apex = bm.verts.new((0.0, 0.01, z_top + 0.012))
        for i in range(count):
            j = (i + 1) % count
            bm.faces.new((grid[rows][i], grid[rows][j], apex))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.010)
    return bm_to_obj(bm, mat)


def build_crooked_hand(wrist, dir_vec, side_sign, mat_skin, mat_nail):
    """Multi-jointed gnarled horror hand curving inward (zero fork-hand silhouette!)."""
    w = Vector(wrist)
    d = Vector(dir_vec).normalized()
    ref = Vector((0, 0, 1)) if abs(d.z) < 0.85 else Vector((1, 0, 0))
    side = d.cross(ref).normalized() * side_sign
    curl_dir = side.cross(d).normalized()
    parts = [ellipsoid(w + d * 0.042, (0.032, 0.024, 0.044), mat_skin)]
    specs = [(-0.028, 0.055, 0.25), (-0.014, 0.078, 0.40), (0.0, 0.088, 0.48), (0.014, 0.078, 0.42), (0.026, 0.062, 0.35)]
    for s_off, f_len, curl in specs:
        knuckle = w + d * 0.072 + side * s_off
        mid = knuckle + d * (f_len * 0.52) + curl_dir * (f_len * curl * 0.45) + side * (s_off * 0.25)
        tip = mid + d * (f_len * 0.45) + curl_dir * (f_len * curl * 0.95)
        parts.append(limb(knuckle, mid, 0.0085, 0.0062, mat_skin, seg=7))
        parts.append(limb(mid, tip, 0.0060, 0.0038, mat_skin, seg=7))
        parts.append(tooth(tip, (tip - mid).normalized() + curl_dir * 0.45, 0.0034, 0.016, mat_nail))
    return parts


def build_sculpted_horror_head(pivot_z, mat_skin, mat_cavity, mat_eye, mat_teeth, mat_hood=None):
    """Voxel-sculpted gaunt skull-faced horror head + separate JawPivot facing -Y (Three.js +Z)."""
    # Cranium + sunken cheek ridges + brow + pinched nose bridge fused organically!
    base_parts = [
        ellipsoid((0, 0.012, pivot_z + 0.145), (0.078, 0.095, 0.108), mat_skin),
        # Prominent overhanging brow ridge casting real shadow over sockets!
        ellipsoid((0, -0.076, pivot_z + 0.172), (0.068, 0.028, 0.022), mat_skin),
        # Sharp gaunt cheekbones
        ellipsoid((-0.052, -0.062, pivot_z + 0.122), (0.028, 0.030, 0.024), mat_skin),
        ellipsoid((0.052, -0.062, pivot_z + 0.122), (0.028, 0.030, 0.024), mat_skin),
        # Pinched skeletal nose ridge
        ellipsoid((0, -0.088, pivot_z + 0.138), (0.012, 0.024, 0.026), mat_skin),
        # Upper maxilla / gum arch
        ellipsoid((0, -0.066, pivot_z + 0.092), (0.044, 0.038, 0.026), mat_skin),
        # Elongated sinewy neck
        limb((0, 0.012, pivot_z - 0.01), (0, 0.005, pivot_z + 0.088), 0.040, 0.034, mat_skin, seg=10),
    ]
    skull = voxel_fuse(base_parts, mat_skin, voxel=0.009, lumps=0.0028, decimate=0.38, smooth_iters=4)

    head_parts = [skull]
    # Deep pitch-black recessed eye sockets + tiny eerie wet tapetum catchlights!
    head_parts.append(ellipsoid((-0.030, -0.074, pivot_z + 0.148), (0.023, 0.020, 0.019), mat_cavity))
    head_parts.append(ellipsoid((0.030, -0.074, pivot_z + 0.148), (0.023, 0.020, 0.019), mat_cavity))
    head_parts.append(ellipsoid((-0.030, -0.088, pivot_z + 0.148), (0.0055, 0.0055, 0.0055), mat_eye))
    head_parts.append(ellipsoid((0.030, -0.088, pivot_z + 0.148), (0.0055, 0.0055, 0.0055), mat_eye))
    # Hollow dark nasal & mouth interior cavity
    head_parts.append(ellipsoid((0, -0.084, pivot_z + 0.118), (0.010, 0.014, 0.015), mat_cavity))
    head_parts.append(ellipsoid((0, -0.056, pivot_z + 0.068), (0.038, 0.038, 0.042), mat_cavity))

    # Jagged upper teeth
    for tx in (-0.028, -0.017, -0.006, 0.006, 0.017, 0.028):
        head_parts.append(tooth((tx, -0.086, pivot_z + 0.082), (0, -0.08, -1.0), 0.0042, 0.020, mat_teeth))

    if mat_hood is not None:
        hood = draped_hood_or_coat(0.145, 0.112, pivot_z + 0.01, pivot_z + 0.270, mat_hood, folds=16, dome_hood=True)
        hood.location = Vector((0, 0.022, 0))
        bpy.ops.object.select_all(action="DESELECT")
        hood.select_set(True)
        bpy.context.view_layer.objects.active = hood
        bpy.ops.object.transform_apply(location=True)
        head_parts.append(hood)

    # Articulated Jaw Pivot!
    jaw_parts = [
        voxel_fuse([
            ellipsoid((0, -0.052, pivot_z + 0.048), (0.046, 0.046, 0.028), mat_skin),
            ellipsoid((0, -0.072, pivot_z + 0.038), (0.034, 0.028, 0.024), mat_skin),
        ], mat_skin, voxel=0.009, lumps=0.0022, decimate=0.45, smooth_iters=3),
    ]
    for tx in (-0.024, -0.014, -0.004, 0.005, 0.015, 0.024):
        jaw_parts.append(tooth((tx, -0.082, pivot_z + 0.055), (0, -0.08, 1.0), 0.0038, 0.018, mat_teeth))

    return head_parts, jaw_parts


def export_glb(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format='GLB',
        use_selection=True,
        export_normals=True,
        export_materials='EXPORT',
        export_yup=True,
    )
    print(f"[Entity] Exported {path.name} ({path.stat().st_size // 1024} KB)")


def build_normal_driver():
    """Grounded weathered late-night commuter in dark rain jacket & knit beanie."""
    clear_scene()
    m_coat = make_mat("Driver_Coat", "14181e", roughness=0.68, coat=0.30)
    m_skin = make_mat("Driver_Skin", "73594a", roughness=0.66)
    m_hat = make_mat("Driver_Beanie", "1c2026", roughness=0.88)
    m_eye = make_mat("Driver_Eye", "0b0b0c", roughness=0.14)

    torso = voxel_fuse([
        ellipsoid((0, 0, 0.34), (0.21, 0.13, 0.27), m_coat),
        ellipsoid((-0.20, 0, 0.49), (0.085, 0.09, 0.08), m_coat),
        ellipsoid((0.20, 0, 0.49), (0.085, 0.09, 0.08), m_coat),
        ellipsoid((0, 0.01, 0.56), (0.12, 0.11, 0.055), m_coat),
        limb((-0.21, 0, 0.48), (-0.20, -0.18, 0.34), 0.054, 0.044, m_coat),
        limb((-0.20, -0.18, 0.34), (-0.14, -0.35, 0.39), 0.042, 0.034, m_coat),
        limb((0.21, 0, 0.48), (0.20, -0.18, 0.34), 0.054, 0.044, m_coat),
        limb((0.20, -0.18, 0.34), (0.14, -0.35, 0.39), 0.042, 0.034, m_coat),
    ], m_coat, voxel=0.014, lumps=0.002, decimate=0.35, smooth_iters=4)
    hands = [
        ellipsoid((-0.13, -0.37, 0.40), (0.036, 0.044, 0.030), m_skin),
        ellipsoid((0.13, -0.37, 0.40), (0.036, 0.044, 0.030), m_skin),
    ]
    root = join_part("DriverRoot", [torso, *hands], (0, 0, 0))

    head_mesh = voxel_fuse([
        limb((0, 0, 0.58), (0, -0.01, 0.67), 0.054, 0.048, m_skin),
        ellipsoid((0, -0.01, 0.74), (0.082, 0.094, 0.106), m_skin),
        ellipsoid((0, -0.082, 0.72), (0.013, 0.022, 0.022), m_skin),
        ellipsoid((0, -0.055, 0.665), (0.048, 0.044, 0.032), m_skin),
    ], m_skin, voxel=0.009, lumps=0.001, decimate=0.40, smooth_iters=4)
    beanie = ellipsoid((0, 0.005, 0.795), (0.089, 0.099, 0.072), m_hat)
    eyes = [
        ellipsoid((-0.030, -0.086, 0.752), (0.009, 0.008, 0.008), m_eye),
        ellipsoid((0.030, -0.086, 0.752), (0.009, 0.008, 0.008), m_eye),
    ]
    join_part("HeadPivot", [head_mesh, beanie, *eyes], (0, 0, 0.61), parent=root, parent_world_pivot=(0, 0, 0))

    export_glb(OUT_DIR / "driver_normal.glb")


def build_mimic_entity():
    """Nightmare weathered-cloth hooded coastal highway mimic (matte dead skin, sunken glowing eyes, jagged teeth!)."""
    clear_scene()
    m_coat = make_mat("Mimic_WetCoat", "101214", roughness=0.88, coat=0.0)
    m_skin = make_mat("Mimic_AshSkin", "4a4742", roughness=0.76, coat=0.0)
    m_cavity = make_mat("Mimic_Cavity", "030304", roughness=0.96)
    m_eye = make_mat("Mimic_Eye", "e6dfaa", roughness=0.05, emis_hex="e8df9e", emis_str=2.6)
    m_teeth = make_mat("Mimic_Teeth", "96896d", roughness=0.42)
    m_nail = make_mat("Mimic_Nail", "181512", roughness=0.38)

    # Full tall draped weathered dark coat silhouette (2.06m tall, sloped gaunt shoulders!)
    coat = draped_hood_or_coat(0.32, 0.24, 0.08, 1.72, m_coat, folds=18, dome_hood=False)
    legs = [
        limb((-0.10, 0, 0.0), (-0.10, 0, 0.85), 0.050, 0.062, m_coat),
        limb((0.10, 0, 0.0), (0.10, 0, 0.85), 0.050, 0.062, m_coat),
    ]
    root = join_part("MimicRoot", [coat, *legs], (0, 0, 0))

    # Articulated arms with gnarled multi-jointed dark talons!
    for side_name, sx in (("ArmLPivot", -1.0), ("ArmRPivot", 1.0)):
        sh = (sx * 0.22, 0.0, 1.65)
        elb = (sx * 0.26, -0.10, 1.32)
        wr = (sx * 0.21, -0.26, 1.08)
        arm_parts = [
            limb(sh, elb, 0.044, 0.036, m_coat),
            limb(elb, wr, 0.032, 0.022, m_skin),
            *build_crooked_hand(wr, (sx * -0.1, -0.82, -0.55), sx, m_skin, m_nail),
        ]
        join_part(side_name, arm_parts, sh, parent=root, parent_world_pivot=(0, 0, 0))

    head_piv_z = 1.72
    head_parts, jaw_parts = build_sculpted_horror_head(head_piv_z, m_skin, m_cavity, m_eye, m_teeth, mat_hood=m_coat)
    head = join_part("HeadPivot", head_parts, (0, 0, head_piv_z), parent=root, parent_world_pivot=(0, 0, 0))
    join_part("JawPivot", jaw_parts, (0, -0.02, head_piv_z + 0.075), parent=head, parent_world_pivot=(0, 0, head_piv_z))

    export_glb(OUT_DIR / "entity_mimic.glb")


def build_crawler_entity():
    """Shrouded dark backseat stowaway: huddled matte dark cloth hood + gaunt sunken eyes + crooked talons!"""
    clear_scene()
    m_shroud = make_mat("Crawler_Shroud", "101214", roughness=0.88, coat=0.0)
    m_skin = make_mat("Crawler_Skin", "43403b", roughness=0.76, coat=0.0)
    m_cavity = make_mat("Crawler_Cavity", "030304", roughness=0.96)
    m_eye = make_mat("Crawler_Eye", "ece0a0", roughness=0.04, emis_hex="f0e298", emis_str=2.8)
    m_teeth = make_mat("Crawler_Teeth", "8f8368", roughness=0.42)
    m_nail = make_mat("Crawler_Nail", "161412", roughness=0.38)

    shroud = draped_hood_or_coat(0.24, 0.16, 0.02, 0.56, m_shroud, folds=14, dome_hood=False)
    hands = [
        limb((-0.18, 0.02, 0.34), (-0.16, -0.14, 0.50), 0.028, 0.020, m_shroud),
        *build_crooked_hand((-0.16, -0.14, 0.50), (0.05, -0.78, 0.52), -1.0, m_skin, m_nail),
        limb((0.18, 0.02, 0.34), (0.16, -0.14, 0.50), 0.028, 0.020, m_shroud),
        *build_crooked_hand((0.16, -0.14, 0.50), (-0.05, -0.78, 0.52), 1.0, m_skin, m_nail),
    ]
    root = join_part("CrawlerRoot", [shroud, *hands], (0, 0, 0))

    head_piv_z = 0.50
    head_parts, jaw_parts = build_sculpted_horror_head(head_piv_z, m_skin, m_cavity, m_eye, m_teeth, mat_hood=m_shroud)
    head = join_part("HeadPivot", head_parts, (0, 0, head_piv_z), parent=root, parent_world_pivot=(0, 0, 0))
    join_part("JawPivot", jaw_parts, (0, -0.02, head_piv_z + 0.075), parent=head, parent_world_pivot=(0, 0, head_piv_z))

    export_glb(OUT_DIR / "entity_crawler.glb")


if __name__ == "__main__":
    build_normal_driver()
    build_mimic_entity()
    build_crawler_entity()
