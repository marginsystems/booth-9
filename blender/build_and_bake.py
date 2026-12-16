#!/usr/bin/env python3
"""
BOOTH 9 - Route 1 Coastal Fogway Tollbooth (Milepost 47)
Blender 4.4 Cycles Metal GPU Architecture, Poly Haven Prop Assembly & HDR Lightmap Baker.

Coordinate system (Three.js Y-up -> Blender Z-up via t2b(x, y, z) = (x, -z, y)):
  - Player eye:          (0.0, 1.48, 0.08) looking toward -Z (service window)
  - Booth interior:      X in [-1.20, +1.20], Z in [-0.95, +1.05], Y in [0.0, 2.55]
  - Service counter:     Y = 0.90, Z in [-0.92, -0.26] (wrapping left/right wings)
  - Front service glass: Z = -0.95, X in [-0.98, +0.98], Y in [0.96, 2.12]
  - Highway toll lane:   Z = -2.55, cars drive from +X (fog on right) -> X=0.0 -> -X (past barrier at X=-3.3)
  - Overhead canopy:     Y = 3.95, spanning X in [-4.8, +4.8], Z in [-6.8, +1.8]
  - Rear steel door:     Z = +1.05, X in [-0.46, +0.46], Y in [0.0, 2.08] with wire peephole glass

Outputs:
  - public/models/booth_world.glb   (compact ~6-10 MB GLB with UVMap + UVMap_LM)
  - public/textures/lm_booth_int.webp   (2048x2048 HDR Cycles GI lightmap)
  - public/textures/lm_booth_ext.webp   (2048x2048 HDR Cycles GI lightmap)
  - public/hdr/env_booth.hdr            (512x256 360-deg Cycles indoor/canopy reflection probe)
  - public/booth_manifest.json          (exact atlas map + 3D anchor coordinates)
"""
import argparse
import json
import math
import subprocess
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "assets_raw"
PUBLIC = ROOT / "public"
PREVIEW_DIR = ROOT / "blender" / "previews"

LIGHTMAP_SCALE = 3.8


def t2b(x, y, z):
    """Three.js Y-up (x, y, z) -> Blender Z-up (x, -z, y)."""
    return Vector((float(x), float(-z), float(y)))


def b2t(v):
    """Blender Z-up (x, y, z) -> Three.js Y-up [x, z, -y]."""
    return [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]


def setup_cycles_metal(samples=192, denoise=True):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    has_metal = False
    for d in prefs.devices:
        use = (d.type == 'METAL')
        d.use = use
        if use:
            has_metal = True
    scene.cycles.device = 'GPU' if has_metal else 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = denoise
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.sample_clamp_indirect = 8.0
    scene.view_settings.view_transform = 'AgX'
    try:
        scene.view_settings.look = 'AgX - Punchy'
    except Exception:
        scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0.0
    print(f"[Cycles] device={scene.cycles.device} samples={samples} denoise={denoise}")


def make_pbr_mat(name, tex_dir, uv_scale=(1.0, 1.0), rough_mult=1.0, metal_add=0.0, normal_str=0.85, tint=(1.0, 1.0, 1.0)):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    tc = nt.nodes.new('ShaderNodeTexCoord')
    mp = nt.nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (uv_scale[0], uv_scale[1], 1.0)
    nt.links.new(tc.outputs['UV'], mp.inputs['Vector'])

    cache_dir = Path("/tmp/booth9_tex_cache")
    cache_dir.mkdir(parents=True, exist_ok=True)

    def find_tex(prefix):
        for ext in ('jpg', 'png', 'webp'):
            p = tex_dir / f"{prefix}.{ext}"
            if p.exists():
                return p
        return None

    def load_adjusted(src_path, tag, is_non_color, max_dim=1024, tint_rgb=None, r_mult=None, m_add=0.0):
        out_p = cache_dir / f"{tex_dir.name}_{src_path.stem}_{tag}_{max_dim}.jpg"
        if not out_p.exists():
            im = bpy.data.images.load(str(src_path), check_existing=False)
            w, h = im.size
            if max(w, h) > max_dim:
                s = max_dim / max(w, h)
                im.scale(max(16, int(w * s)), max(16, int(h * s)))
                w, h = im.size
            arr = np.empty(w * h * 4, dtype=np.float32)
            im.pixels.foreach_get(arr)
            arr = arr.reshape((h, w, 4))
            if tint_rgb is not None:
                arr[:, :, 0] *= tint_rgb[0]
                arr[:, :, 1] *= tint_rgb[1]
                arr[:, :, 2] *= tint_rgb[2]
                arr[:, :, :3] = np.clip(arr[:, :, :3], 0.0, 1.0)
            if r_mult is not None:
                arr[:, :, 1] = np.clip(arr[:, :, 1] * r_mult, 0.08, 0.98)
            if m_add != 0.0:
                arr[:, :, 2] = np.clip(arr[:, :, 2] + m_add, 0.0, 1.0)
            out_im = bpy.data.images.new(f"Tmp_{tag}", width=w, height=h, alpha=False, float_buffer=False)
            out_im.colorspace_settings.name = 'Non-Color' if is_non_color else 'sRGB'
            out_im.pixels.foreach_set(arr.ravel())
            out_im.filepath_raw = str(out_p)
            out_im.file_format = 'JPEG'
            out_im.save()
            bpy.data.images.remove(out_im)
            bpy.data.images.remove(im)
        img = bpy.data.images.load(str(out_p), check_existing=True)
        img.colorspace_settings.name = 'Non-Color' if is_non_color else 'sRGB'
        return img

    diff_p = find_tex('Diffuse')
    if diff_p:
        tag = f"t{int(tint[0]*100)}_{int(tint[1]*100)}_{int(tint[2]*100)}"
        img = load_adjusted(diff_p, tag, False, max_dim=1024, tint_rgb=tint)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        nt.links.new(mp.outputs['Vector'], tex.inputs['Vector'])
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])

    arm_p = find_tex('arm')
    if arm_p:
        tag = f"r{int(rough_mult*100)}_m{int(metal_add*100)}"
        img = load_adjusted(arm_p, tag, True, max_dim=1024, r_mult=rough_mult, m_add=metal_add)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        nt.links.new(mp.outputs['Vector'], tex.inputs['Vector'])
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(tex.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    else:
        bsdf.inputs['Roughness'].default_value = min(0.95, 0.55 * rough_mult)
        bsdf.inputs['Metallic'].default_value = metal_add

    nor_p = find_tex('nor_gl')
    if nor_p:
        img = load_adjusted(nor_p, "nor", True, max_dim=1024)
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        nt.links.new(mp.outputs['Vector'], tex.inputs['Vector'])
        nmap = nt.nodes.new('ShaderNodeNormalMap')
        nmap.inputs['Strength'].default_value = normal_str
        nt.links.new(tex.outputs['Color'], nmap.inputs['Color'])
        nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])

    return mat


def make_solid_mat(name, rgba, rough=0.5, metal=0.0, emis=None, emis_str=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = rgba
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emis and emis_str > 0.0:
        bsdf.inputs['Emission Color'].default_value = (*emis, 1.0)
        bsdf.inputs['Emission Strength'].default_value = emis_str
    return mat


def make_box_t(name, center_t, size_t, mat, bevel=0.006, uv_density=0.8, col=None, rot_y=0.0):
    """Create beveled box directly in Three.js Y-up coordinates (cx,cy,cz), (sx,sy,sz)."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    (col or bpy.context.scene.collection).objects.link(obj)

    size_bl = Vector((float(size_t[0]), float(size_t[2]), float(size_t[1])))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size_bl, verts=bm.verts)
    if bevel > 0.0:
        segs = 2 if bevel >= 0.004 else 1
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segs, affect='EDGES', clamp_overlap=True)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_density, co.y * uv_density
            elif ax >= ay:
                u, v = co.y * uv_density, co.z * uv_density
            else:
                u, v = co.x * uv_density, co.z * uv_density
            loop[uv_layer].uv = (u, v)

    bm.to_mesh(mesh)
    bm.free()

    obj.location = t2b(*center_t)
    if rot_y != 0.0:
        obj.rotation_euler = Euler((0.0, 0.0, rot_y), 'XYZ')
    if mat:
        obj.data.materials.append(mat)
    return obj


def make_prism_x_t(name, x_center, width_x, profile_yz_t, mat, bevel=0.005, uv_density=1.2, col=None):
    """Extrude a closed 2D (y, z) Three.js profile along X to craft authentic sloped consoles & buttresses."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    (col or bpy.context.scene.collection).objects.link(obj)

    bm = bmesh.new()
    hx = float(width_x) * 0.5
    # Convert Three.js (y, z) profile vertices into Blender local (y_bl = -z_t, z_bl = y_t)
    left_verts = [bm.verts.new((-hx, -float(z_t), float(y_t))) for (y_t, z_t) in profile_yz_t]
    right_verts = [bm.verts.new((hx, -float(z_t), float(y_t))) for (y_t, z_t) in profile_yz_t]
    bm.faces.new(list(reversed(left_verts)))
    bm.faces.new(right_verts)
    n = len(profile_yz_t)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((left_verts[i], left_verts[j], right_verts[j], right_verts[i]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        fn = face.normal
        ax, ay, az = abs(fn.x), abs(fn.y), abs(fn.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_density, co.y * uv_density
            elif ax >= ay:
                u, v = co.y * uv_density, co.z * uv_density
            else:
                u, v = co.x * uv_density, co.z * uv_density
            loop[uv_layer].uv = (u, v)

    bm.to_mesh(mesh)
    bm.free()
    obj.location = Vector((float(x_center), 0.0, 0.0))
    if mat:
        obj.data.materials.append(mat)
    return obj


def make_glass_pane_t(name, center_t, size_t, mat, col=None):
    """Create thin glass pane box with exact normalized [0,1] UVs on its primary faces."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    (col or bpy.context.scene.collection).objects.link(obj)

    size_bl = Vector((float(size_t[0]), float(size_t[2]), float(size_t[1])))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size_bl, verts=bm.verts)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    sx = max(1e-4, size_bl.x)
    sy = max(1e-4, size_bl.y)
    sz = max(1e-4, size_bl.z)
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if ay >= ax and ay >= az:
                u = co.x / sx + 0.5
                v = co.z / sz + 0.5
            elif ax >= ay and ax >= az:
                u = co.y / sy + 0.5
                v = co.z / sz + 0.5
            else:
                u = co.x / sx + 0.5
                v = co.y / sy + 0.5
            loop[uv_layer].uv = (u, v)

    bm.to_mesh(mesh)
    bm.free()
    obj.location = t2b(*center_t)
    if mat:
        obj.data.materials.append(mat)
    return obj


def make_cyl_t(name, center_t, radius, height, mat, segs=24, axis='Y', col=None):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    (col or bpy.context.scene.collection).objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius, depth=height)
    if axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    elif axis == 'Z':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for loop in face.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (co.x * 1.4 + co.y * 1.4, co.z * 1.4)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = t2b(*center_t)
    if mat:
        obj.data.materials.append(mat)
    return obj


class PolyHavenCache:
    """Imports each Poly Haven glTF once and duplicates joined mesh for crisp shared-material placement."""
    def __init__(self):
        self.templates = {}

    def _load_template(self, asset_id):
        if asset_id in self.templates:
            return self.templates[asset_id]
        adir = RAW / "models" / asset_id
        gltfs = list(adir.glob("*.gltf")) + list(adir.glob("*.glb"))
        if not gltfs:
            print(f"[Warn] Missing Poly Haven model {asset_id}")
            return None
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(gltfs[0]))
        added = [o for o in bpy.data.objects if o not in before]
        extra_names = [o.name for o in added if o.type != 'MESH']
        meshes = [o for o in added if o.type == 'MESH']
        if not meshes:
            return None

        # Isolate single hero bulkhead fixture from the multi-part modular sconce kit
        if asset_id == "industrial_caged_sconce":
            keep = [m for m in meshes if m.name.startswith("industrial_caged_sconce_a")]
            if keep:
                drop_meshes = [m for m in meshes if m not in keep]
                for dm in drop_meshes:
                    md = dm.data
                    bpy.data.objects.remove(dm, do_unlink=True)
                    if md and md.users == 0:
                        bpy.data.meshes.remove(md)
                meshes = keep
        bpy.ops.object.select_all(action='DESELECT')
        for m in meshes:
            m.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if len(meshes) > 1:
            bpy.ops.object.join()
        joined = bpy.context.view_layer.objects.active

        # Clean up non-mesh empties safely by name
        for ename in extra_names:
            eo = bpy.data.objects.get(ename)
            if eo is not None and eo != joined:
                bpy.data.objects.remove(eo, do_unlink=True)

        # Remove opaque glass-cover polygons on clocks (so crisp dial faces & hands bake cleanly)
        if asset_id in ("wall_clock", "alarm_clock_01"):
            glass_slots = {
                idx for idx, m in enumerate(joined.data.materials)
                if m and "glass" in m.name.lower()
            }
            if glass_slots:
                bm = bmesh.new()
                bm.from_mesh(joined.data)
                dead_faces = [f for f in bm.faces if f.material_index in glass_slots]
                if dead_faces:
                    bmesh.ops.delete(bm, geom=dead_faces, context='FACES')
                    bm.to_mesh(joined.data)
                bm.free()

        # Normalize pivot: center X/Y, bottom Z = 0 in Blender space!
        bpy.context.view_layer.update()
        # Raised from 0.22 to 0.38 per issue #3 so booth_world.glb stays 19.1 MB (< 50 MB GitHub limit vs 52.9 MB at 0.55)
        if asset_id in (
            "concrete_road_barrier_02",
            "street_lamp_01",
            "metal_trash_can",
            "caged_hanging_light",
            "binder_notebook",
            "metal_toolbox",
            "korean_fire_extinguisher_01",
            "alarm_clock_01",
        ):
            dec = joined.modifiers.new("Decimate", type='DECIMATE')
            dec.ratio = 0.42
            bpy.ops.object.select_all(action='DESELECT')
            joined.select_set(True)
            bpy.context.view_layer.objects.active = joined
            bpy.ops.object.modifier_apply(modifier="Decimate")
        corners = [joined.matrix_world @ Vector(b) for b in joined.bound_box]
        min_x = min(c.x for c in corners)
        max_x = max(c.x for c in corners)
        min_y = min(c.y for c in corners)
        max_y = max(c.y for c in corners)
        min_z = min(c.z for c in corners)
        offset = Vector((-(min_x + max_x) * 0.5, -(min_y + max_y) * 0.5, -min_z))
        joined.data.transform(Matrix.Translation(offset))
        joined.location = (0, 0, 0)
        joined.rotation_mode = 'XYZ'
        joined.rotation_euler = (0, 0, 0)
        joined.scale = (1, 1, 1)
        joined.name = f"Tpl_{asset_id}"

        # Unlink template from scene so it doesn't render directly
        for c in list(joined.users_collection):
            c.objects.unlink(joined)
        self.templates[asset_id] = joined
        return joined

    def place(self, asset_id, name, pos_t, scale=1.0, yaw_deg=0.0, pitch_deg=0.0, roll_deg=0.0, col=None):
        tpl = self._load_template(asset_id)
        if tpl is None:
            return None
        # Share mesh data across repeated instances? Keep per-object only for lightmap UV packing,
        # but share material & image datablocks so GLB exports each texture ONCE!
        obj = tpl.copy()
        obj.data = tpl.data.copy()
        obj.name = name
        (col or bpy.context.scene.collection).objects.link(obj)
        if isinstance(scale, (int, float)):
            obj.scale = (scale, scale, scale)
        else:
            obj.scale = (scale[0], scale[2], scale[1])
        obj.rotation_mode = 'XYZ'
        obj.rotation_euler = Euler((math.radians(pitch_deg), math.radians(roll_deg), math.radians(yaw_deg)), 'XYZ')
        obj.location = t2b(*pos_t)
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        return obj


def build_world(cache, col_int, col_ext, col_glass, manifest):
    int_objs = []
    ext_objs = []

    # PBR Materials (all 100% CC0 Poly Haven)
    m_lino = make_pbr_mat("Mat_LinoleumFloor", RAW / "textures" / "old_linoleum_flooring_01", uv_scale=(2.2, 2.2), rough_mult=0.88, tint=(0.68, 0.70, 0.66))
    m_booth_wall = make_pbr_mat("Mat_BoothGreenSteel", RAW / "textures" / "green_metal_rust", uv_scale=(1.4, 1.4), rough_mult=0.84, metal_add=0.22, tint=(0.58, 0.70, 0.63))
    m_booth_upper = make_pbr_mat("Mat_BoothPlaster", RAW / "textures" / "painted_plaster_wall", uv_scale=(1.6, 1.6), rough_mult=0.88, tint=(0.60, 0.64, 0.59))
    m_door_steel = make_pbr_mat("Mat_RearDoorSteel", RAW / "textures" / "green_metal_rust", uv_scale=(1.15, 1.15), rough_mult=0.62, metal_add=0.44, tint=(0.40, 0.45, 0.49))
    m_counter = make_pbr_mat("Mat_CounterMetal", RAW / "textures" / "rusty_painted_metal", uv_scale=(1.6, 1.6), rough_mult=0.72, metal_add=0.35, tint=(0.42, 0.46, 0.45))
    m_concrete = make_pbr_mat("Mat_CoastalConcrete", RAW / "textures" / "concrete_wall_008", uv_scale=(1.2, 1.2), rough_mult=0.82, tint=(0.52, 0.54, 0.56))
    m_canopy = make_pbr_mat("Mat_CanopyMetal", RAW / "textures" / "painted_metal_shutter", uv_scale=(1.8, 1.8), rough_mult=0.75, metal_add=0.30, tint=(0.36, 0.40, 0.44))
    m_rust = make_pbr_mat("Mat_RustedSteel", RAW / "textures" / "rust_coarse_01", uv_scale=(1.5, 1.5), rough_mult=0.80, metal_add=0.48, tint=(0.48, 0.42, 0.38))

    m_trim_dark = make_solid_mat("Mat_WindowMullion", (0.11, 0.13, 0.14, 1.0), rough=0.36, metal=0.80)
    m_gunmetal = make_solid_mat("Mat_GunmetalSteel", (0.20, 0.23, 0.25, 1.0), rough=0.34, metal=0.84)
    m_stainless = make_solid_mat("Mat_StainlessTray", (0.64, 0.67, 0.69, 1.0), rough=0.22, metal=0.92)
    m_yellow_stripe = make_solid_mat("Mat_HazardYellow", (0.72, 0.50, 0.08, 1.0), rough=0.52, metal=0.05)
    m_red_metal = make_solid_mat("Mat_IndustrialRed", (0.58, 0.09, 0.07, 1.0), rough=0.38, metal=0.28)
    m_cork = make_solid_mat("Mat_Corkboard", (0.36, 0.25, 0.15, 1.0), rough=0.92, metal=0.0)
    m_paper = make_solid_mat("Mat_NotePaper", (0.76, 0.73, 0.64, 1.0), rough=0.88, metal=0.0)

    # Emissive meshes (excluded from diffuse lightmap bake, kept bright in GLB & Three.js)
    m_fluor_glow = make_solid_mat("Mat_FluorTubeGlow", (0.85, 0.96, 0.90, 1.0), rough=0.1, metal=0.0, emis=(0.72, 0.98, 0.86), emis_str=9.5)
    m_sodium_glow = make_solid_mat("Mat_SodiumLampGlow", (1.0, 0.68, 0.32, 1.0), rough=0.1, metal=0.0, emis=(1.0, 0.62, 0.22), emis_str=11.0)
    m_desk_bulb = make_solid_mat("Mat_DeskLampGlow", (1.0, 0.80, 0.48, 1.0), rough=0.1, metal=0.0, emis=(1.0, 0.68, 0.28), emis_str=11.0)
    m_rear_bulkhead_glow = make_solid_mat("Mat_RearBulkheadGlow", (1.0, 0.56, 0.28, 1.0), rough=0.15, metal=0.0, emis=(1.0, 0.42, 0.16), emis_str=10.0)
    m_rubber_mat = make_solid_mat("Mat_RubberMat", (0.06, 0.065, 0.07, 1.0), rough=0.88, metal=0.02)
    m_glass = make_solid_mat("Mat_BoothGlassPlaceholder", (0.15, 0.22, 0.28, 1.0), rough=0.08, metal=0.05)

    # =========================================================================
    # 1. BOOTH 9 INTERIOR ARCHITECTURE (X: -1.20..+1.20, Z: -0.95..+1.05, Y: 0..2.55)
    # =========================================================================
    # Floor slab & ceiling
    int_objs.append(make_box_t("Booth_Floor", (0.0, -0.04, 0.05), (2.48, 0.08, 2.12), m_lino, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Booth_Ceiling", (0.0, 2.58, 0.05), (2.64, 0.10, 2.24), m_booth_upper, bevel=0.005, col=col_int))

    # Front wall (Z = -0.95) - solid knee wall below window, header soffit above window, left/right corner pillars
    int_objs.append(make_box_t("Booth_FrontKneeWall", (0.0, 0.48, -0.95), (2.40, 0.96, 0.14), m_booth_wall, bevel=0.006, col=col_int))
    int_objs.append(make_box_t("Booth_FrontHeader", (0.0, 2.34, -0.95), (2.44, 0.44, 0.16), m_booth_wall, bevel=0.006, col=col_int))
    int_objs.append(make_box_t("Booth_Pillar_FL", (-1.12, 1.54, -0.95), (0.20, 1.20, 0.18), m_booth_wall, bevel=0.006, col=col_int))
    int_objs.append(make_box_t("Booth_Pillar_FR", (1.12, 1.54, -0.95), (0.20, 1.20, 0.18), m_booth_wall, bevel=0.006, col=col_int))

    # Aluminum service window frame, sill, vertical mullions & pass-through frame
    int_objs.append(make_box_t("Window_SillFront", (0.0, 0.965, -0.95), (2.06, 0.035, 0.22), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Window_TopTrack", (0.0, 2.12, -0.95), (2.06, 0.04, 0.18), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Window_MullionL", (-0.78, 1.54, -0.95), (0.035, 1.15, 0.07), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("Window_MullionR", (0.78, 1.54, -0.95), (0.035, 1.15, 0.07), m_trim_dark, bevel=0.002, col=col_int))
    # Shutter housing soffit box right above window inside
    int_objs.append(make_box_t("Shutter_HousingBox", (0.0, 2.22, -0.84), (2.06, 0.22, 0.18), m_rust, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Shutter_RailL", (-1.01, 1.54, -0.87), (0.05, 1.22, 0.06), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("Shutter_RailR", (1.01, 1.54, -0.87), (0.05, 1.22, 0.06), m_trim_dark, bevel=0.002, col=col_int))

    # Left wall (X = -1.20) - knee wall + side observation window (Z in [-0.78, +0.25]) + rear solid wall
    int_objs.append(make_box_t("Booth_LeftKneeWall", (-1.20, 0.48, 0.05), (0.14, 0.96, 2.10), m_booth_wall, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Booth_LeftHeader", (-1.20, 2.34, 0.05), (0.14, 0.44, 2.10), m_booth_wall, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Booth_LeftRearWall", (-1.20, 1.54, 0.68), (0.14, 1.20, 0.84), m_booth_upper, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Window_SillLeft", (-1.20, 0.965, -0.32), (0.20, 0.035, 1.16), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Window_MullionLeft", (-1.20, 1.54, 0.25), (0.08, 1.16, 0.04), m_trim_dark, bevel=0.002, col=col_int))

    # Right wall (X = +1.20) - knee wall + side observation window (Z in [-0.78, +0.20]) + rear solid wall (holds fuse breaker!)
    int_objs.append(make_box_t("Booth_RightKneeWall", (1.20, 0.48, 0.05), (0.14, 0.96, 2.10), m_booth_wall, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Booth_RightHeader", (1.20, 2.34, 0.05), (0.14, 0.44, 2.10), m_booth_wall, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Booth_RightRearWall", (1.20, 1.54, 0.65), (0.14, 1.20, 0.90), m_booth_upper, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Window_SillRight", (1.20, 0.965, -0.34), (0.20, 0.035, 1.12), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Window_MullionRight", (1.20, 1.54, 0.20), (0.08, 1.16, 0.04), m_trim_dark, bevel=0.002, col=col_int))

    # Back wall (Z = +1.05) split into two-tone lower steel wainscoting (Y<0.96) + upper weathered plaster/steel panels!
    int_objs.append(make_box_t("Booth_BackWallL_Lower", (-0.82, 0.48, 1.05), (0.76, 0.96, 0.14), m_booth_wall, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Booth_BackWallL_Upper", (-0.82, 1.76, 1.05), (0.76, 1.60, 0.14), m_booth_upper, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Booth_BackWallR_Lower", (0.82, 0.48, 1.05), (0.76, 0.96, 0.14), m_booth_wall, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Booth_BackWallR_Upper", (0.82, 1.76, 1.05), (0.76, 1.60, 0.14), m_booth_upper, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Booth_BackHeader", (0.0, 2.31, 1.05), (0.94, 0.50, 0.14), m_booth_wall, bevel=0.005, col=col_int))
    # Architectural vertical seam battens & header drip trim flanking rear wall panels
    for bx, btag in [(-0.50, "L1"), (-1.08, "L2"), (0.50, "R1"), (1.08, "R2")]:
        int_objs.append(make_box_t(f"Booth_BackBatten_{btag}", (bx, 1.74, 0.976), (0.022, 1.54, 0.014), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("Booth_BackCrownL", (-0.82, 2.51, 0.974), (0.74, 0.06, 0.026), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_BackCrownR", (0.82, 2.51, 0.974), (0.74, 0.06, 0.026), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_BackCrownC", (0.0, 2.51, 0.974), (0.92, 0.06, 0.026), m_trim_dark, bevel=0.003, col=col_int))

    # Deep Structural Steel Channel Jamb & Rubber Weatherstrip Stop framing recessed Armored Rear Door!
    int_objs.append(make_box_t("RearDoor_FrameL", (-0.455, 1.04, 1.035), (0.056, 2.10, 0.175), m_trim_dark, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("RearDoor_FrameR", (0.455, 1.04, 1.035), (0.056, 2.10, 0.175), m_trim_dark, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("RearDoor_FrameTop", (0.0, 2.065, 1.035), (0.96, 0.056, 0.175), m_trim_dark, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("RearDoor_Threshold", (0.0, 0.014, 1.03), (0.92, 0.028, 0.16), m_stainless, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("RearDoor_GasketL", (-0.425, 1.03, 1.002), (0.012, 2.04, 0.018), m_rubber_mat, bevel=0.001, col=col_int))
    int_objs.append(make_box_t("RearDoor_GasketR", (0.425, 1.03, 1.002), (0.012, 2.04, 0.018), m_rubber_mat, bevel=0.001, col=col_int))

    # Recessed Multi-Piece Armored Steel Rear Door (recessed at Z = +1.06 for crisp jamb contact shadows!)
    int_objs.append(make_box_t("RearDoor_StileL_Full", (-0.345, 1.025, 1.058), (0.165, 2.03, 0.068), m_door_steel, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("RearDoor_StileR_Full", (0.345, 1.025, 1.058), (0.165, 2.03, 0.068), m_door_steel, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("RearDoor_TopRail", (0.0, 1.945, 1.058), (0.56, 0.19, 0.068), m_door_steel, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("RearDoor_MidRail", (0.0, 1.155, 1.058), (0.56, 0.44, 0.068), m_door_steel, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("RearDoor_BotRail", (0.0, 0.16, 1.058), (0.56, 0.30, 0.068), m_door_steel, bevel=0.005, col=col_int))
    # Stamped Recessed Lower Armored Door Panel + Beveled Molding Frame + Horizontal Stiffener Ribs
    int_objs.append(make_box_t("RearDoor_LowerRecess", (0.0, 0.62, 1.072), (0.56, 0.64, 0.044), m_canopy, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("RearDoor_PanelTrimT", (0.0, 0.925, 1.032), (0.56, 0.024, 0.024), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("RearDoor_PanelTrimB", (0.0, 0.315, 1.032), (0.56, 0.024, 0.024), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("RearDoor_PanelTrimL", (-0.272, 0.62, 1.032), (0.024, 0.62, 0.024), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("RearDoor_PanelTrimR", (0.272, 0.62, 1.032), (0.024, 0.62, 0.024), m_gunmetal, bevel=0.003, col=col_int))
    for ryi, ry in enumerate((0.46, 0.62, 0.78)):
        int_objs.append(make_box_t(f"RearDoor_ArmorRib_{ryi}", (0.0, ry, 1.046), (0.50, 0.026, 0.014), m_gunmetal, bevel=0.003, col=col_int))

    # Heavy Riveted Steel Vision-Lite Window Frame + Welded Round Burglar Grille (X: -0.22..+0.22, Y: 1.38..1.84)
    int_objs.append(make_box_t("RearDoor_PeepTop", (0.0, 1.852, 1.036), (0.52, 0.044, 0.092), m_gunmetal, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("RearDoor_PeepBot", (0.0, 1.368, 1.036), (0.52, 0.044, 0.092), m_gunmetal, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("RearDoor_PeepSideL", (-0.242, 1.61, 1.036), (0.044, 0.45, 0.092), m_gunmetal, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("RearDoor_PeepSideR", (0.242, 1.61, 1.036), (0.044, 0.45, 0.092), m_gunmetal, bevel=0.004, col=col_int))
    # Welded round steel burglar grille bars (3 vertical + 1 horizontal cross-brace)
    for gxi, gx in enumerate((-0.11, 0.0, 0.11)):
        int_objs.append(make_cyl_t(f"RearDoor_GrilleV_{gxi}", (gx, 1.61, 1.036), 0.0075, 0.45, m_trim_dark, segs=10, axis='Y', col=col_int))
    int_objs.append(make_cyl_t("RearDoor_GrilleH", (0.0, 1.61, 1.036), 0.0075, 0.45, m_trim_dark, segs=10, axis='X', col=col_int))
    # 12 stainless countersunk hex carriage bolts around the vision-lite perimeter frame
    for pbx in (-0.24, -0.08, 0.08, 0.24):
        for pby in (1.368, 1.852):
            int_objs.append(make_cyl_t(f"RearDoor_PeepBolt_{int(pbx*100)}_{int(pby*100)}", (pbx, pby, 0.986), 0.007, 0.012, m_stainless, segs=6, axis='Z', col=col_int))
    for pbx in (-0.242, 0.242):
        for pby in (1.51, 1.71):
            int_objs.append(make_cyl_t(f"RearDoor_PeepSideBolt_{int(pbx*100)}_{int(pby*100)}", (pbx, pby, 0.986), 0.007, 0.012, m_stainless, segs=6, axis='Z', col=col_int))

    # Brushed Stainless Kickplate, Commercial Tapered Panic Crash Bar, Hydraulic Closer & 3-Knuckle Barrel Hinges
    int_objs.append(make_box_t("RearDoor_Kickplate", (0.0, 0.14, 1.020), (0.80, 0.23, 0.010), m_stainless, bevel=0.002, col=col_int))
    # Commercial Panic Push-Bar Assembly (slim bolted chassis + tapered stainless push-pad + crimson end accent!)
    int_objs.append(make_box_t("RearDoor_PanicBase", (0.0, 1.01, 1.016), (0.68, 0.068, 0.018), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("RearDoor_PanicCapL", (-0.31, 1.01, 0.994), (0.095, 0.074, 0.044), m_gunmetal, bevel=0.006, col=col_int))
    int_objs.append(make_box_t("RearDoor_PanicCapR", (0.31, 1.01, 0.994), (0.095, 0.074, 0.044), m_gunmetal, bevel=0.006, col=col_int))
    int_objs.append(make_box_t("RearDoor_PanicRail", (0.0, 1.01, 0.978), (0.52, 0.042, 0.024), m_stainless, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("RearDoor_PanicRedStripe", (0.0, 1.01, 0.964), (0.44, 0.016, 0.006), m_red_metal, bevel=0.001, col=col_int))
    # Sculpted Cast-Aluminum Overhead Hydraulic Door Closer + Two-Link Scissor Arm
    int_objs.append(make_box_t("RearDoor_CloserPlate", (0.20, 1.955, 1.020), (0.26, 0.068, 0.014), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("RearDoor_CloserBody", (0.21, 1.955, 0.994), (0.21, 0.052, 0.046), m_gunmetal, bevel=0.006, col=col_int))
    int_objs.append(make_cyl_t("RearDoor_CloserSpindle", (0.14, 1.988, 0.994), 0.011, 0.026, m_stainless, segs=10, axis='Y', col=col_int))
    int_objs.append(make_box_t("RearDoor_CloserArm1", (0.04, 2.005, 0.974), (0.22, 0.014, 0.014), m_stainless, bevel=0.002, col=col_int, rot_y=0.18))
    int_objs.append(make_box_t("RearDoor_CloserShoe", (-0.08, 2.045, 0.966), (0.072, 0.026, 0.026), m_trim_dark, bevel=0.002, col=col_int))
    # Heavy 3-Knuckle Barrel Hinges with mounting leaves on hinge jamb (X = +0.425)
    for hy, tag in [(0.34, "Bot"), (1.04, "Mid"), (1.76, "Top")]:
        int_objs.append(make_cyl_t(f"RearDoor_Hinge_{tag}", (0.426, hy, 1.016), 0.015, 0.115, m_gunmetal, segs=12, axis='Y', col=col_int))
        int_objs.append(make_box_t(f"RearDoor_HingeLeaf_{tag}", (0.395, hy, 1.022), (0.045, 0.095, 0.008), m_trim_dark, bevel=0.001, col=col_int))

    # Bolted Steel Utility Shelf on Booth_BackWallR (x=+0.76, y=1.15) directly below Prop_WallClock (holds Prop_MetalToolbox!)
    int_objs.append(make_box_t("RearShelf_Deck", (0.76, 1.15, 0.85), (0.48, 0.022, 0.27), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("RearShelf_BackLip", (0.76, 1.172, 0.974), (0.48, 0.048, 0.014), m_trim_dark, bevel=0.002, col=col_int))
    for sbx, stag in [(0.58, "L"), (0.94, "R")]:
        int_objs.append(make_box_t(f"RearShelf_BracketV_{stag}", (sbx, 1.07, 0.968), (0.022, 0.16, 0.018), m_trim_dark, bevel=0.002, col=col_int))
        int_objs.append(make_box_t(f"RearShelf_BracketH_{stag}", (sbx, 1.132, 0.87), (0.022, 0.020, 0.21), m_trim_dark, bevel=0.002, col=col_int))
        int_objs.append(make_box_t(f"RearShelf_Gusset_{stag}", (sbx, 1.075, 0.915), (0.014, 0.13, 0.016), m_gunmetal, bevel=0.001, col=col_int))

    # Bolted Steel Wall Cradle on Booth_BackWallL (x=-0.78, y=0.72..1.16) directly below Prop_FireAlarm (holds Prop_FireExtinguisher!)
    int_objs.append(make_box_t("ExtingCradle_Spine", (-0.78, 0.94, 0.968), (0.068, 0.48, 0.018), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("ExtingCradle_Cup", (-0.78, 0.72, 0.855), (0.24, 0.022, 0.24), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("ExtingCradle_Lip", (-0.78, 0.70, 0.92), (0.024, 0.08, 0.14), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("ExtingCradle_StrapL", (-0.865, 1.03, 0.875), (0.014, 0.032, 0.18), m_gunmetal, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("ExtingCradle_StrapR", (-0.695, 1.03, 0.875), (0.014, 0.032, 0.18), m_gunmetal, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("ExtingCradle_StrapFront", (-0.78, 1.03, 0.790), (0.18, 0.032, 0.014), m_gunmetal, bevel=0.002, col=col_int))
    # Wall cleat rails behind Prop_MedicalBox on Booth_BackWallL (x=-0.78, y=1.78)
    int_objs.append(make_box_t("MedBox_CleatT", (-0.78, 1.86, 0.972), (0.32, 0.024, 0.016), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("MedBox_CleatB", (-0.78, 1.69, 0.972), (0.32, 0.024, 0.016), m_trim_dark, bevel=0.002, col=col_int))
    # Fire Alarm recessed conduit backbox on Booth_BackWallL (x=-0.78, y=1.44)
    int_objs.append(make_box_t("FireAlarm_Backbox", (-0.78, 1.44, 0.970), (0.125, 0.178, 0.020), m_trim_dark, bevel=0.003, col=col_int))

    # Interior Structural Steel Corner Pilasters, Baseboard Skirting, Wainscoting Trim & Anti-Fatigue Floor Mat
    for cx, cz, ctag in [(-1.12, -0.87, "FL"), (1.12, -0.87, "FR"), (-1.12, 0.97, "BL"), (1.12, 0.97, "BR")]:
        int_objs.append(make_box_t(f"Booth_CornerTrim_{ctag}", (cx, 1.28, cz), (0.065, 2.52, 0.065), m_trim_dark, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Booth_BackChairRailL", (-0.82, 0.96, 0.970), (0.70, 0.048, 0.028), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_BackChairRailR", (0.82, 0.96, 0.970), (0.70, 0.048, 0.028), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_BaseboardBackL", (-0.82, 0.06, 0.972), (0.72, 0.12, 0.024), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_BaseboardBackR", (0.82, 0.06, 0.972), (0.72, 0.12, 0.024), m_trim_dark, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_LeftChairRail", (-1.12, 0.96, 0.64), (0.024, 0.045, 0.72), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_RightChairRail", (1.12, 0.96, 0.62), (0.024, 0.045, 0.74), m_gunmetal, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_FloorMat", (0.0, 0.008, 0.36), (1.18, 0.016, 0.92), m_rubber_mat, bevel=0.004, col=col_int))

    # Ceiling & Rear Wall Steel Electrical Conduit Network with Pipe-Strap Clamps & Cast Junction Boxes
    int_objs.append(make_cyl_t("Ceiling_Conduit_Main", (0.0, 2.51, 0.34), 0.015, 2.18, m_rust, segs=12, axis='X', col=col_int))
    int_objs.append(make_cyl_t("Ceiling_Conduit_Drop", (0.98, 2.51, 0.22), 0.014, 1.18, m_rust, segs=12, axis='Z', col=col_int))
    int_objs.append(make_cyl_t("Rear_Conduit_FuseDrop", (1.11, 2.02, 0.62), 0.015, 0.96, m_gunmetal, segs=12, axis='Y', col=col_int))
    int_objs.append(make_cyl_t("Rear_Conduit_HeaderBus", (0.08, 2.18, 0.962), 0.014, 1.84, m_gunmetal, segs=12, axis='X', col=col_int))
    int_objs.append(make_cyl_t("Rear_Conduit_AlarmDrop", (-0.78, 1.85, 0.964), 0.012, 0.68, m_gunmetal, segs=12, axis='Y', col=col_int))
    int_objs.append(make_cyl_t("Rear_Conduit_MagLockDrop", (-0.50, 1.72, 0.964), 0.011, 0.94, m_gunmetal, segs=12, axis='Y', col=col_int))
    int_objs.append(make_cyl_t("Rear_Conduit_RightCornerDrop", (0.98, 1.72, 0.964), 0.013, 0.94, m_gunmetal, segs=12, axis='Y', col=col_int))
    # Conduit wall mounting strap clamps casting crisp grazing shadows
    for cx_s in (-0.64, -0.34, 0.34, 0.68):
        int_objs.append(make_box_t(f"Rear_ConduitClampH_{int(cx_s*100)}", (cx_s, 2.18, 0.965), (0.022, 0.044, 0.028), m_trim_dark, bevel=0.002, col=col_int))
    for cy_s in (1.62, 1.98):
        int_objs.append(make_box_t(f"Rear_ConduitClampL_{int(cy_s*100)}", (-0.50, cy_s, 0.965), (0.042, 0.022, 0.026), m_trim_dark, bevel=0.002, col=col_int))
        int_objs.append(make_box_t(f"Rear_ConduitClampR_{int(cy_s*100)}", (0.98, cy_s, 0.965), (0.042, 0.022, 0.026), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("Ceiling_JunctionBox", (0.98, 2.48, 0.34), (0.14, 0.07, 0.14), m_trim_dark, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Rear_JunctionBox_R", (0.98, 2.18, 0.956), (0.10, 0.10, 0.056), m_gunmetal, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Rear_JunctionBox_L", (-0.78, 2.18, 0.956), (0.095, 0.095, 0.054), m_gunmetal, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Rear_JunctionBox_Mag", (-0.50, 1.28, 0.958), (0.082, 0.088, 0.048), m_gunmetal, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Booth_VentFrame", (-1.12, 2.18, 0.66), (0.03, 0.24, 0.36), m_trim_dark, bevel=0.003, col=col_int))
    for vi in range(5):
        int_objs.append(make_box_t(f"Booth_VentSlat_{vi}", (-1.105, 2.10 + vi * 0.04, 0.66), (0.016, 0.012, 0.31), m_rust, bevel=0.001, col=col_int))
    # Window Corner Gusset Brackets & Shutter Guide Bolts
    for gx, tag in [(-0.98, "L"), (0.98, "R")]:
        for gy, gtag in [(1.14, "1"), (1.54, "2"), (1.94, "3")]:
            int_objs.append(make_cyl_t(f"Shutter_Bolt_{tag}_{gtag}", (gx, gy, -0.845), 0.009, 0.018, m_stainless, segs=8, axis='Z', col=col_int))

    # Corkboard with shift notices & missing flyers on Left Rear Wall!
    int_objs.append(make_box_t("Booth_Corkboard", (-1.12, 1.56, 0.64), (0.025, 0.56, 0.64), m_cork, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Booth_CorkFrameT", (-1.11, 1.85, 0.64), (0.035, 0.03, 0.68), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("Booth_CorkFrameB", (-1.11, 1.27, 0.64), (0.035, 0.03, 0.68), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("Booth_Flyer1", (-1.102, 1.63, 0.52), (0.006, 0.22, 0.17), m_paper, bevel=0.001, col=col_int))
    int_objs.append(make_box_t("Booth_Flyer2", (-1.102, 1.52, 0.74), (0.006, 0.24, 0.18), m_paper, bevel=0.001, col=col_int))

    # =========================================================================
    # 2. WRAP-AROUND STEEL COUNTER & CONSOLE DESK (Y = 0.90)
    # =========================================================================
    # Main front desk slab
    int_objs.append(make_box_t("Desk_MainTop", (0.0, 0.885, -0.58), (2.26, 0.045, 0.62), m_counter, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Desk_FrontApron", (0.0, 0.44, -0.78), (2.22, 0.86, 0.24), m_booth_wall, bevel=0.004, col=col_int))
    # Left wing desk extension (radio + thermos + clipboard)
    int_objs.append(make_box_t("Desk_LeftWing", (-0.88, 0.885, -0.02), (0.50, 0.045, 0.58), m_counter, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Desk_LeftCabinet", (-0.92, 0.44, -0.02), (0.44, 0.86, 0.54), m_booth_wall, bevel=0.004, col=col_int))
    # Right wing desk extension (CRT monitor + channel controls)
    int_objs.append(make_box_t("Desk_RightWing", (0.88, 0.885, -0.02), (0.50, 0.045, 0.58), m_counter, bevel=0.005, col=col_int))
    int_objs.append(make_box_t("Desk_RightCabinet", (0.92, 0.44, -0.02), (0.44, 0.86, 0.54), m_booth_wall, bevel=0.004, col=col_int))

    # Recessed Stainless Steel Pass-Through Cash & ID Tray mounted cleanly under front service window!
    int_objs.append(make_box_t("Desk_PassTrayBase", (0.0, 0.935, -0.80), (0.46, 0.022, 0.28), m_stainless, bevel=0.003, col=col_int))
    int_objs.append(make_box_t("Desk_PassTrayRimL", (-0.23, 0.955, -0.80), (0.02, 0.038, 0.28), m_stainless, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("Desk_PassTrayRimR", (0.23, 0.955, -0.80), (0.02, 0.038, 0.28), m_stainless, bevel=0.002, col=col_int))

    # Sculpted 32.8-Degree Sloped Industrial Steel Operator Console Turret right in front of the player!
    # Sloped deck rises cleanly from (y=0.928, z=-0.282) up to (y=1.062, z=-0.490) -> exact 32.8 deg (0.573 rad),
    # keeping both the stainless pass-through tray (z=-0.80) and front service window 100% unobstructed!
    console_profile = [
        (0.908, -0.282),  # front bottom on desk
        (0.928, -0.282),  # front wrist-lip top
        (1.062, -0.490),  # sloped deck top (exact 32.8 deg = 0.573 rad!)
        (1.062, -0.546),  # back deck cap
        (0.908, -0.546),  # rear base on desk
    ]
    cheek_profile = [
        (0.908, -0.276),
        (0.936, -0.276),
        (1.072, -0.494),
        (1.072, -0.552),
        (0.908, -0.552),
    ]
    brow_profile = [
        (1.058, -0.490),
        (1.072, -0.486),  # slim anti-glare upper visor lip
        (1.074, -0.550),
        (1.058, -0.550),
    ]
    int_objs.append(make_prism_x_t("Desk_ControlPanelBody", 0.0, 0.78, console_profile, m_gunmetal, bevel=0.005, col=col_int))
    int_objs.append(make_prism_x_t("Desk_ConsoleCheekL", -0.402, 0.026, cheek_profile, m_trim_dark, bevel=0.004, col=col_int))
    int_objs.append(make_prism_x_t("Desk_ConsoleCheekR", 0.402, 0.026, cheek_profile, m_trim_dark, bevel=0.004, col=col_int))
    int_objs.append(make_prism_x_t("Desk_ConsoleTopBrow", 0.0, 0.79, brow_profile, m_trim_dark, bevel=0.004, col=col_int))
    # Ergonomic matte-rubber padded front wrist bolster along console lower edge
    int_objs.append(make_box_t("Desk_ConsoleWristPad", (0.0, 0.919, -0.272), (0.82, 0.022, 0.024), m_rubber_mat, bevel=0.007, col=col_int))
    # Side-cheek stainless recessed hex bolts & sleek gooseneck intercom mic on upper-left cheek!
    for sx, stag in [(-0.416, "L"), (0.416, "R")]:
        for (by, bz, btag) in [(0.926, -0.302, "F"), (1.044, -0.515, "B")]:
            int_objs.append(make_cyl_t(f"Console_CheekBolt_{stag}_{btag}", (sx, by, bz), 0.0065, 0.008, m_stainless, segs=6, axis='X', col=col_int))
    int_objs.append(make_cyl_t("Console_MicBase", (-0.365, 1.074, -0.518), 0.015, 0.024, m_trim_dark, segs=12, axis='Y', col=col_int))
    int_objs.append(make_cyl_t("Console_MicStalk", (-0.365, 1.124, -0.512), 0.005, 0.086, m_stainless, segs=10, axis='Y', col=col_int))
    int_objs.append(make_cyl_t("Console_MicHead", (-0.365, 1.164, -0.492), 0.012, 0.034, m_trim_dark, segs=12, axis='Z', col=col_int))
    int_objs.append(make_cyl_t("Console_CableConduit", (0.28, 0.922, -0.58), 0.012, 0.14, m_trim_dark, segs=10, axis='Z', col=col_int))
    # Protective steel counter bullnose molding along front edge of desk
    int_objs.append(make_box_t("Desk_FrontEdgeTrim", (0.0, 0.885, -0.268), (2.26, 0.050, 0.022), m_trim_dark, bevel=0.004, col=col_int))

    # Ceiling Louvered Fluorescent Fixture Housing, Baffle Blades & Glowing Tube
    int_objs.append(make_box_t("Ceiling_FluorHousing", (0.0, 2.50, -0.10), (1.18, 0.06, 0.20), m_counter, bevel=0.004, col=col_int))
    int_objs.append(make_box_t("Ceiling_FluorSideF", (0.0, 2.45, -0.20), (1.18, 0.075, 0.014), m_trim_dark, bevel=0.002, col=col_int))
    int_objs.append(make_box_t("Ceiling_FluorSideB", (0.0, 2.45, 0.00), (1.18, 0.075, 0.014), m_trim_dark, bevel=0.002, col=col_int))
    for bi, bx in enumerate((-0.44, -0.22, 0.0, 0.22, 0.44)):
        int_objs.append(make_box_t(f"Ceiling_FluorBaffle_{bi}", (bx, 2.435, -0.10), (0.012, 0.055, 0.19), m_trim_dark, bevel=0.001, col=col_int))
    fluor_tube = make_cyl_t("FluorTube_Glow", (0.0, 2.45, -0.10), 0.022, 1.06, m_fluor_glow, segs=16, axis='X', col=col_int)

    # =========================================================================
    # 3. POLY HAVEN CC0 PHOTOGRAMMETRY INTERIOR PROPS
    # =========================================================================
    # Vintage CRT Monitor aligned squarely with crtGroup.rotation.y=0 on Right Desk Wing!
    crt_pos = (0.74, 0.908, -0.42)
    crt_yaw = 0.0
    crt_obj = cache.place("television_02", "Prop_CRTMonitor", crt_pos, scale=0.86, yaw_deg=crt_yaw, col=col_int)
    if crt_obj:
        int_objs.append(crt_obj)

    # Dispatch Police Radio Transceiver on Left Desk Wing facing dials-forward toward player!
    radio_obj = cache.place("vintage_radio_transceiver", "Prop_DispatchRadio", (-0.82, 0.908, -0.24), scale=0.58, yaw_deg=14.0, col=col_int)
    if radio_obj:
        int_objs.append(radio_obj)

    # Desk Lamp on Front-Left Corner casting rich warm amber pool across clipboard & console!
    lamp_obj = cache.place("desk_lamp_arm_01", "Prop_DeskLamp", (-0.96, 0.908, -0.68), scale=0.66, yaw_deg=0.0, col=col_int)
    if lamp_obj:
        int_objs.append(lamp_obj)
    # Tuck warm bulb cleanly inside the lamp shade cone!
    make_cyl_t("DeskLampBulb_Glow", (-0.85, 1.47, -0.60), 0.014, 0.022, m_desk_bulb, segs=12, axis='Y', col=col_int)

    # Rules / BOLO Clipboard flat on Left-Center Desk (18 deg matches clipPaperMesh in booth-hardware.ts!)
    clip_obj = cache.place("clipboard", "Prop_Clipboard", (-0.58, 0.908, -0.46), scale=1.0, yaw_deg=18.0, col=col_int)
    if clip_obj:
        int_objs.append(clip_obj)

    # Night-Shift Desk & Rear Booth CC0 Photogrammetry Props
    # (Poly Haven native front is -Y in Blender = +Z in Three.js, so rear-wall props use yaw_deg=180.0 to face -Z into the booth!)
    for aid, nm, pt, sc, yw, pi, ro in [
        ("plastic_thermos", "Prop_Thermos", (-0.82, 0.908, -0.54), 0.85, 0.0, 0.0, 0.0),
        ("alarm_clock_01", "Prop_AlarmClock", (-0.60, 0.908, -0.70), 0.68, 18.0, 0.0, 0.0),
        ("binder_notebook", "Prop_LogBinder", (-0.78, 0.908, 0.08), 0.52, 0.0, 0.0, 0.0),
        ("cigarette_pack", "Prop_Cigarettes", (-0.42, 0.908, -0.62), 1.0, -18.0, 0.0, 0.0),
        ("vintage_lighter", "Prop_Lighter", (-0.36, 0.908, -0.58), 1.0, 22.0, 0.0, 0.0),
        ("vintage_flashlight", "Prop_Flashlight", (0.50, 0.908, -0.66), 0.82, 0.0, 0.0, 0.0),
        ("metal_trash_can", "Prop_TrashCan", (-0.88, 0.0, 0.44), 0.56, 15.0, 0.0, 0.0),
        # World left rear wall (Booth_BackWallL, x~=-0.78, screen-right in TAB): First Aid box -> red Fire Alarm -> wall-cradled Fire Extinguisher!
        ("medical_box", "Prop_MedicalBox", (-0.78, 1.78, 0.968), 0.68, 0.0, -90.0, 0.0),
        ("fire_alarm", "Prop_FireAlarm", (-0.78, 1.36, 0.955), 1.35, 180.0, 0.0, 0.0),
        ("korean_fire_extinguisher_01", "Prop_FireExtinguisher", (-0.78, 0.732, 0.865), 0.82, -16.0, 0.0, 0.0),
        # World right rear wall (Booth_BackWallR, x~=+0.76, screen-left in TAB): front-facing Wall Clock -> steel shelf holding Metal Toolbox!
        ("wall_clock", "Prop_WallClock", (0.76, 1.58, 0.962), 0.92, 180.0, 0.0, 0.0),
        ("metal_toolbox", "Prop_MetalToolbox", (0.75, 1.162, 0.855), 0.78, -10.0, 0.0, 0.0),
        # Overhead center caged industrial bulkhead sconce mounted cleanly in-frame above the rear door header (inverted cage hanging down!)
        ("industrial_caged_sconce", "Prop_RearBulkheadLamp", (0.0, 2.24, 0.926), 0.50, 180.0, 0.0, 180.0),
        # +X side wall industrial utility breaker cabinet facing -X cleanly into the booth (yaw_deg=-90.0)!
        ("utility_box_01", "Prop_FuseBreakerBox", (1.03, 0.94, 0.62), 0.56, -90.0, 0.0, 0.0),
    ]:
        o = cache.place(aid, nm, pt, scale=sc, yaw_deg=yw, pitch_deg=pi, roll_deg=ro, col=col_int)
        if o:
            int_objs.append(o)
    # Emissive warm amber-sodium incandescent bulb tucked cleanly inside Prop_RearBulkheadLamp wire cage!
    make_cyl_t("RearBulkhead_Glow", (0.0, 2.11, 0.916), 0.022, 0.056, m_rear_bulkhead_glow, segs=14, axis='Y', col=col_int)

    # =========================================================================
    # 4. GLASS PANES (normalized [0,1] UVs; excluded from bake, styled in Three.js Rain-On-Glass shader!)
    # =========================================================================
    make_glass_pane_t("Glass_FrontService", (0.0, 1.54, -0.95), (2.02, 1.14, 0.012), m_glass, col=col_glass)
    make_glass_pane_t("Glass_LeftSide", (-1.20, 1.54, -0.32), (0.012, 1.14, 1.12), m_glass, col=col_glass)
    make_glass_pane_t("Glass_RightSide", (1.20, 1.54, -0.34), (0.012, 1.14, 1.08), m_glass, col=col_glass)
    make_glass_pane_t("Glass_RearPeephole", (0.0, 1.61, 1.056), (0.44, 0.44, 0.010), m_glass, col=col_glass)

    # =========================================================================
    # 5. EXTERIOR TOLL ISLAND, OVERHEAD CANOPY, BOLLARDS & COASTAL HIGHWAY PROPS
    # =========================================================================
    # Raised Concrete Toll Island under Booth 9 (extends left/right into traffic nose cones)
    ext_objs.append(make_box_t("Ext_IslandDeck", (0.0, -0.10, 0.05), (5.8, 0.24, 2.45), m_concrete, bevel=0.025, col=col_ext))
    ext_objs.append(make_box_t("Ext_IslandCurbYellowF", (0.0, -0.06, -1.16), (5.84, 0.14, 0.08), m_yellow_stripe, bevel=0.008, col=col_ext))
    ext_objs.append(make_box_t("Ext_IslandCurbYellowB", (0.0, -0.06, 1.26), (5.84, 0.14, 0.08), m_yellow_stripe, bevel=0.008, col=col_ext))
    # Opposite Lane Island across the single active lane (Z = -4.65)
    ext_objs.append(make_box_t("Ext_FarIsland", (0.0, -0.10, -4.85), (7.6, 0.24, 1.90), m_concrete, bevel=0.025, col=col_ext))
    ext_objs.append(make_box_t("Ext_FarCurbYellow", (0.0, -0.06, -3.91), (7.64, 0.14, 0.08), m_yellow_stripe, bevel=0.008, col=col_ext))

    # Heavy Concrete Canopy Columns & Massive Cantilevered Toll Roof Canopy (Y = 3.95)
    ext_objs.append(make_box_t("Ext_CanopyRoof", (0.0, 4.18, -2.25), (8.8, 0.56, 7.6), m_canopy, bevel=0.02, col=col_ext))
    ext_objs.append(make_box_t("Ext_CanopyFascia", (0.0, 4.24, -6.08), (8.9, 0.68, 0.14), m_booth_wall, bevel=0.01, col=col_ext))
    ext_objs.append(make_box_t("Ext_CanopyCol_FL", (-2.65, 1.95, -4.70), (0.58, 3.95, 0.58), m_concrete, bevel=0.018, col=col_ext))
    ext_objs.append(make_box_t("Ext_CanopyCol_FR", (2.65, 1.95, -4.70), (0.58, 3.95, 0.58), m_concrete, bevel=0.018, col=col_ext))
    ext_objs.append(make_box_t("Ext_CanopyCol_BL", (-2.45, 1.95, 0.25), (0.46, 3.95, 0.46), m_concrete, bevel=0.018, col=col_ext))
    ext_objs.append(make_box_t("Ext_CanopyCol_BR", (2.45, 1.95, 0.25), (0.46, 3.95, 0.46), m_concrete, bevel=0.018, col=col_ext))

    # Structural Steel I-Beam Cross-Trusses, Soffit Ribs, Column Plinth Collars & Drainage Downspouts
    for bx, btag in [(-2.65, "L"), (0.0, "C"), (2.65, "R")]:
        ext_objs.append(make_box_t(f"Ext_CanopyBeam_{btag}", (bx, 3.84, -2.25), (0.20, 0.22, 6.8), m_rust, bevel=0.008, col=col_ext))
    for bz, ztag in [(-4.70, "F"), (-2.55, "M"), (0.25, "B")]:
        ext_objs.append(make_box_t(f"Ext_CanopyGirder_{ztag}", (0.0, 3.86, bz), (8.4, 0.18, 0.18), m_trim_dark, bevel=0.006, col=col_ext))
    for cx, cz, ctag in [(-2.65, -4.70, "FL"), (2.65, -4.70, "FR"), (-2.45, 0.25, "BL"), (2.45, 0.25, "BR")]:
        ext_objs.append(make_box_t(f"Ext_ColBase_{ctag}", (cx, 0.18, cz), (0.68, 0.34, 0.68), m_yellow_stripe, bevel=0.010, col=col_ext))
        ext_objs.append(make_box_t(f"Ext_ColCap_{ctag}", (cx, 3.74, cz), (0.72, 0.22, 0.72), m_trim_dark, bevel=0.008, col=col_ext))
    ext_objs.append(make_cyl_t("Ext_Downspout_FL", (-2.34, 1.95, -4.42), 0.048, 3.85, m_rust, segs=12, axis='Y', col=col_ext))
    ext_objs.append(make_cyl_t("Ext_Downspout_FR", (2.34, 1.95, -4.42), 0.048, 3.85, m_rust, segs=12, axis='Y', col=col_ext))

    # Galvanized Steel W-Beam Coastal Highway Guardrail along Far Side of Route 1!
    for gx, gspan, gtag in [(-14.5, 13.5, "Exit"), (15.5, 15.5, "Approach")]:
        ext_objs.append(make_box_t(f"Ext_GuardrailTop_{gtag}", (gx, 0.66, -4.95), (gspan, 0.24, 0.06), m_rust, bevel=0.005, col=col_ext))
        ext_objs.append(make_box_t(f"Ext_GuardrailRib_{gtag}", (gx, 0.66, -4.91), (gspan, 0.08, 0.04), m_stainless, bevel=0.003, col=col_ext))
    for px in [-20.0, -16.5, -13.0, -9.5, 9.5, 13.0, 16.5, 20.0, 23.0]:
        ext_objs.append(make_box_t(f"Ext_GuardPost_{int(px)}", (px, 0.38, -5.02), (0.12, 0.80, 0.12), m_trim_dark, bevel=0.004, col=col_ext))

    # Cycles-Baked Poured-Concrete Route 1 Coastal Cliff Retaining Wall, Buttress Piers & Storm Weep Drains (z = -5.92, buttresses z = -5.54..-5.92)!
    ext_objs.append(make_box_t("Ext_RetainingWall_Main", (0.0, 0.78, -5.92), (48.0, 1.72, 0.44), m_concrete, bevel=0.016, uv_density=0.55, col=col_ext))
    ext_objs.append(make_box_t("Ext_RetainingWall_Coping", (0.0, 1.68, -5.88), (48.2, 0.14, 0.56), m_concrete, bevel=0.014, uv_density=0.55, col=col_ext))
    ext_objs.append(make_box_t("Ext_RetainingWall_Gutter", (0.0, 0.02, -5.56), (48.0, 0.10, 0.34), m_canopy, bevel=0.008, col=col_ext))
    buttress_profile = [
        (-0.08, -5.54),
        (1.62, -5.66),
        (1.62, -5.92),
        (-0.08, -5.92),
    ]
    for bi, bx in enumerate((-20.25, -15.75, -11.25, -6.75, -2.25, 2.25, 6.75, 11.25, 15.75, 20.25)):
        ext_objs.append(make_prism_x_t(f"Ext_RetainButtress_{bi}", bx, 0.42, buttress_profile, m_concrete, bevel=0.012, uv_density=0.65, col=col_ext))
        ext_objs.append(make_cyl_t(f"Ext_RetainWeep_{bi}", (bx + 2.25, 0.28, -5.68), 0.055, 0.14, m_trim_dark, segs=10, axis='Z', col=col_ext))

    # Booth Exterior Roof Cap & Flashing
    ext_objs.append(make_box_t("Ext_BoothRoofCap", (0.0, 2.70, 0.05), (2.78, 0.16, 2.38), m_canopy, bevel=0.012, col=col_ext))

    # Overhead Canopy Sodium-Vapor Soffit Housings + Glowing Diffusers
    for lx, lz, tag in [(-1.8, -2.55, "L"), (1.8, -2.55, "R"), (0.0, -2.55, "C"), (0.0, 1.45, "Rear")]:
        ext_objs.append(make_box_t(f"Ext_SoffitFrame_{tag}", (lx, 3.86, lz), (0.64, 0.08, 0.42), m_trim_dark, bevel=0.004, col=col_ext))
        make_box_t(f"SodiumBulb_Glow_{tag}", (lx, 3.81, lz), (0.54, 0.03, 0.32), m_sodium_glow, bevel=0.002, col=col_ext)

    # Hydraulic Barrier Gate Pedestal Box (left of booth, X = -3.15, Z = -1.25)
    ext_objs.append(make_box_t("Ext_GatePedestal", (-3.15, 0.52, -1.25), (0.42, 1.04, 0.40), m_yellow_stripe, bevel=0.01, col=col_ext))
    ext_objs.append(make_box_t("Ext_GateCap", (-3.15, 1.07, -1.25), (0.46, 0.08, 0.44), m_red_metal, bevel=0.006, col=col_ext))
    # Opposite Catch Post for Gate Arm
    ext_objs.append(make_box_t("Ext_GateCatchPost", (-3.15, 0.52, -3.95), (0.16, 1.04, 0.16), m_yellow_stripe, bevel=0.006, col=col_ext))

    # Steel Crash Bollards guarding Booth 9 island nose
    for bx, bz, tag in [(2.65, -1.05, "1"), (2.65, 0.10, "2"), (2.65, 1.05, "3"), (-2.65, -1.05, "4")]:
        ext_objs.append(make_cyl_t(f"Ext_Bollard_{tag}", (bx, 0.46, bz), 0.095, 0.92, m_yellow_stripe, segs=16, axis='Y', col=col_ext))

    # Exterior Convex Mirror Mounting Arm (actual angled convex mirror housing & glass rendered live in Three.js!)
    ext_objs.append(make_cyl_t("Ext_MirrorArm", (1.12, 1.84, -1.18), 0.016, 0.46, m_trim_dark, segs=12, axis='Z', col=col_ext))

    # Exterior Poly Haven Photogrammetry Props (barriers, streetlamps, overhead thermal cam, floodlight housing!)
    ext_placements = [
        ("security_camera_01", "Ext_OverheadThermalCam", (0.55, 3.62, -1.25), 0.85, 0.0, 0.0, 0.0),
        ("security_camera_01", "Ext_RearCCTVCam", (1.55, 2.75, 1.38), 0.78, 0.0, 0.0, 0.0),
        ("security_light", "Ext_CanopyFloodHousing", (-0.15, 2.38, -1.10), 0.72, 0.0, 0.0, 0.0),
        ("concrete_road_barrier_02", "Ext_Barrier_FL1", (-5.4, -0.18, -4.45), 1.0, 0.0, 0.0, 0.0),
        ("concrete_road_barrier_02", "Ext_Barrier_FL2", (-7.1, -0.18, -4.45), 1.0, 0.0, 0.0, 0.0),
        ("concrete_road_barrier_02", "Ext_Barrier_FR1", (5.4, -0.18, -4.45), 1.0, 0.0, 0.0, 0.0),
        ("concrete_road_barrier_02", "Ext_Barrier_FR2", (7.1, -0.18, -4.45), 1.0, 0.0, 0.0, 0.0),
        ("concrete_road_barrier_02", "Ext_Barrier_Rear1", (-3.8, -0.18, 3.65), 1.0, 0.0, 0.0, 0.0),
        ("concrete_road_barrier_02", "Ext_Barrier_Rear2", (3.8, -0.18, 3.65), 1.0, 0.0, 0.0, 0.0),
        ("street_lamp_01", "Ext_StreetLamp_Approach", (9.2, -0.22, -4.65), 1.45, 0.0, 0.0, 0.0),
        ("street_lamp_01", "Ext_StreetLamp_Exit", (-9.8, -0.22, -4.65), 1.45, 0.0, 0.0, 0.0),
        ("street_lamp_01", "Ext_StreetLamp_Rear", (-2.2, -0.22, 4.40), 1.35, 180.0, 0.0, 0.0),
        ("caged_hanging_light", "Ext_RearDoorSconce", (0.0, 2.48, 1.32), 0.42, 0.0, 0.0, 0.0),
    ]
    for aid, nm, pt, sc, yw, pi, ro in ext_placements:
        o = cache.place(aid, nm, pt, scale=sc, yaw_deg=yw, pitch_deg=pi, roll_deg=ro, col=col_ext)
        if o:
            ext_objs.append(o)

    # Record exact anchors for Three.js live renderers & interactive gadgets
    manifest["anchors"] = {
        "eye": [0.0, 1.46, 0.50],
        "laneZ": -2.55,
        "carStopX": 0.35,
        "gatePivot": [-3.15, 0.94, -1.25],
        "crtCenter": [0.74, 1.09, -0.42],
        "crtYawDeg": -30.0,
        "convexMirror": [0.96, 1.82, -1.46],
        "floodlightPos": [-0.15, 2.28, -1.16],
        "deskLampPos": [-0.85, 1.45, -0.60],
        "fluorPos": [0.0, 2.42, -0.10],
        "passTrayPos": [0.0, 0.955, -0.80],
        "rearDoorCenter": [0.0, 1.04, 1.04],
        "fuseBoxPos": [1.02, 1.34, 0.62],
    }

    return int_objs, ext_objs


def setup_night_storm_lighting():
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Booth9StormWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        # Deep oppressive coastal midnight storm sky (cool indigo-slate)
        bg.inputs[0].default_value = (0.012, 0.019, 0.032, 1.0)
        bg.inputs[1].default_value = 0.75

    def add_area(name, pos_t, target_t, energy, color, size_x, size_y):
        ld = bpy.data.lights.new(name=name, type='AREA')
        ld.energy = energy
        ld.color = color
        ld.shape = 'RECTANGLE'
        ld.size = size_x
        ld.size_y = size_y
        obj = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = t2b(*pos_t)
        direction = t2b(*target_t) - obj.location
        obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        return obj

    def add_point(name, pos_t, energy, color, radius=0.06):
        ld = bpy.data.lights.new(name=name, type='POINT')
        ld.energy = energy
        ld.color = color
        ld.shadow_soft_size = radius
        obj = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = t2b(*pos_t)
        return obj

    # 1. Interior flickering sickly-cool louvered overhead fluorescent tube (moody teal-mint ceiling bounce!)
    add_area("L_InteriorFluor", (0.0, 2.39, -0.10), (0.0, 0.0, -0.10), 21.0, (0.68, 0.98, 0.86), 1.02, 0.14)

    # 2. Warm 2350K Desk Lamp casting sumptuous amber hero pool across clipboard, alarm clock, thermos & radio!
    add_point("L_DeskLamp", (-0.75, 1.24, -0.55), 24.0, (1.0, 0.62, 0.22), radius=0.05)

    # 3. Saturated emerald-cyan CRT screen glow placed cleanly in front of screen glass (zero bezel clip!)
    add_area("L_CRTBounce", (0.54, 1.11, -0.18), (-0.20, 0.96, 0.42), 5.6, (0.24, 0.96, 0.72), 0.28, 0.22)

    # 4. Rear Industrial Caged Bulkhead Sconce casting warm sodium-amber grazing cone & crisp shadows across rear door & wall props!
    add_point("L_RearBulkhead", (0.0, 2.00, 0.84), 28.0, (1.0, 0.54, 0.21), radius=0.045)

    # 4b. Cold midnight coastal storm-blue backlight pouring inward through the barred rear peephole window!
    add_area("L_RearWindowSpill", (0.0, 1.62, 1.14), (0.0, 1.32, 0.05), 5.2, (0.34, 0.56, 1.0), 0.42, 0.42)

    # 5. Subtle warm backlit console instrument brow glow lifting sloped switches, side cheeks & desk bullnose
    add_point("L_ConsoleGlow", (0.0, 1.11, -0.44), 2.4, (1.0, 0.68, 0.30), radius=0.05)

    # 4. Exterior Sodium-Vapor Canopy Soffit Floods (signature moody amber coastal toll glow!)
    add_area("L_CanopySodium_C", (0.0, 3.74, -2.55), (0.0, 0.0, -2.55), 320.0, (1.0, 0.58, 0.20), 0.65, 0.45)
    add_area("L_CanopySodium_L", (-2.2, 3.74, -2.55), (-2.2, 0.0, -2.55), 240.0, (1.0, 0.56, 0.18), 0.60, 0.40)
    add_area("L_CanopySodium_R", (2.2, 3.74, -2.55), (2.2, 0.0, -2.55), 240.0, (1.0, 0.56, 0.18), 0.60, 0.40)

    # 5. Rear Door Eerie Dim Sodium Caged Sconce (illuminating whoever stalks behind Booth 9!)
    add_point("L_RearDoorSconce", (0.0, 2.34, 1.38), 42.0, (1.0, 0.54, 0.20), radius=0.09)

    # 6. Distant Streetlamp Sodium Pools on Approach & Exit
    add_point("L_StreetLamp_App", (9.2, 4.9, -4.3), 420.0, (1.0, 0.58, 0.22), radius=0.22)
    add_point("L_StreetLamp_Ext", (-9.8, 4.9, -4.3), 380.0, (1.0, 0.58, 0.22), radius=0.22)

    # 7. Subtle Cold Coastal Storm Moonlight Rim
    sun_d = bpy.data.lights.new("L_StormMoon", type='SUN')
    sun_d.energy = 0.28
    sun_d.color = (0.48, 0.64, 0.95)
    sun_d.angle = math.radians(6.0)
    sun = bpy.data.objects.new("L_StormMoon", sun_d)
    bpy.context.scene.collection.objects.link(sun)
    sun.rotation_euler = Euler((math.radians(52), math.radians(-18), math.radians(32)), 'XYZ')


def render_preview(name, cam_pos_t, target_t, fov=68):
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    cam_d = bpy.data.cameras.new(f"Cam_{name}")
    cam_d.lens_unit = 'FOV'
    cam_d.angle = math.radians(fov)
    cam = bpy.data.objects.new(f"Cam_{name}", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = t2b(*cam_pos_t)
    direction = t2b(*target_t) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

    scene = bpy.context.scene
    scene.camera = cam
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.cycles.samples = 48
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.image_settings.quality = 88
    out_p = PREVIEW_DIR / f"{name}.jpg"
    scene.render.filepath = str(out_p)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.cameras.remove(cam_d, do_unlink=True)
    print(f"[Preview] Rendered {out_p}")


def render_indoor_probe(out_hdr_path):
    out_hdr_path.parent.mkdir(parents=True, exist_ok=True)
    cam_d = bpy.data.cameras.new("Cam_Probe360")
    cam_d.type = 'PANO'
    cam_d.panorama_type = 'EQUIRECTANGULAR'
    cam = bpy.data.objects.new("Cam_Probe360", cam_d)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = t2b(0.0, 1.48, -0.15)
    cam.rotation_euler = Euler((math.pi / 2, 0.0, 0.0), 'XYZ')

    scene = bpy.context.scene
    scene.camera = cam
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 512
    scene.cycles.samples = 80
    scene.render.image_settings.file_format = 'HDR'
    scene.render.filepath = str(out_hdr_path)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.cameras.remove(cam_d, do_unlink=True)
    print(f"[Probe] Rendered 360 HDR probe -> {out_hdr_path}")


def ensure_lightmap_uvs(objs, uv_name="UVMap_LM", margin=0.003):
    for o in objs:
        if len(o.data.uv_layers) == 0:
            o.data.uv_layers.new(name="UVMap")
        lm_uv = o.data.uv_layers[uv_name] if uv_name in o.data.uv_layers else o.data.uv_layers.new(name=uv_name)
        o.data.uv_layers.active = lm_uv

    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(66.0),
        margin_method='SCALED',
        island_margin=0.002,
        area_weight=1.0,
        correct_aspect=True,
        scale_to_bounds=False,
    )
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(
        udim_source='CLOSEST_UDIM',
        rotate=True,
        rotate_method='ANY',
        scale=True,
        merge_overlap=False,
        margin_method='SCALED',
        margin=margin,
    )
    bpy.ops.object.mode_set(mode='OBJECT')

    for o in objs:
        o.data.uv_layers[0].active_render = True
        o.data.uv_layers.active = o.data.uv_layers[uv_name]


def bake_atlas_combined(objs, img_name, size, samples, uv_name="UVMap_LM"):
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 10
    scene.render.bake.margin_type = 'EXTEND'
    scene.render.bake.use_clear = True

    dups = []
    orig_hide = []
    for o in objs:
        orig_hide.append((o, o.hide_render))
        dup = o.copy()
        dup.data = o.data.copy()
        bpy.context.scene.collection.objects.link(dup)
        dups.append(dup)
        o.hide_render = True

    bpy.ops.object.select_all(action='DESELECT')
    for d in dups:
        d.select_set(True)
    bpy.context.view_layer.objects.active = dups[0]
    if len(dups) > 1:
        bpy.ops.object.join()
    bake_obj = bpy.context.view_layer.objects.active
    bake_obj.name = f"TmpBake_{img_name}"
    bake_obj.data.uv_layers[0].active_render = True
    bake_obj.data.uv_layers.active = bake_obj.data.uv_layers[uv_name]

    img = bpy.data.images.new(img_name, width=size, height=size, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Linear Rec.709'

    temp_nodes = []
    seen_mats = set()
    for slot in bake_obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes or mat in seen_mats:
            continue
        seen_mats.add(mat)
        nt = mat.node_tree
        node = nt.nodes.new('ShaderNodeTexImage')
        node.image = img
        for n in nt.nodes:
            n.select = False
        node.select = True
        nt.nodes.active = node
        temp_nodes.append((nt, node))

    bpy.ops.object.select_all(action='DESELECT')
    bake_obj.select_set(True)
    bpy.context.view_layer.objects.active = bake_obj
    bpy.ops.object.bake(type='DIFFUSE')

    arr = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    arr = arr.reshape((size, size, 4))[:, :, :3].copy()

    for nt, node in temp_nodes:
        nt.nodes.remove(node)
    bpy.data.images.remove(img)
    md = bake_obj.data
    bpy.data.objects.remove(bake_obj, do_unlink=True)
    bpy.data.meshes.remove(md, do_unlink=True)
    for o, h in orig_hide:
        o.hide_render = h
    return arr


def save_lightmap_webp(linear_rgb, out_webp_path):
    h, w, _ = linear_rgb.shape
    scaled = np.clip(np.maximum(0.0, linear_rgb) / LIGHTMAP_SCALE, 0.0, 1.0)
    p50 = float(np.percentile(linear_rgb, 50))
    p95 = float(np.percentile(linear_rgb, 95))
    p99 = float(np.percentile(linear_rgb, 99))
    print(f"    [{out_webp_path.name}] irradiance p50={p50:.3f} p95={p95:.3f} p99={p99:.3f} (scale={LIGHTMAP_SCALE})")

    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = scaled

    tmp_img = bpy.data.images.new("TmpLM", width=w, height=h, alpha=False, float_buffer=False)
    tmp_img.colorspace_settings.name = 'sRGB'
    tmp_img.pixels.foreach_set(rgba.ravel())

    tmp_png = out_webp_path.with_suffix(".png")
    out_webp_path.parent.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    old_vt, old_lk, old_ex = scene.view_settings.view_transform, scene.view_settings.look, scene.view_settings.exposure
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0.0
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '8'
    tmp_img.save_render(str(tmp_png), scene=scene)
    scene.view_settings.view_transform, scene.view_settings.look, scene.view_settings.exposure = old_vt, old_lk, old_ex
    bpy.data.images.remove(tmp_img)

    subprocess.run(["/opt/homebrew/bin/cwebp", "-quiet", "-q", "92", "-m", "5", str(tmp_png), "-o", str(out_webp_path)], check=True)
    tmp_png.unlink(missing_ok=True)
    print(f"    Saved {out_webp_path.name} ({out_webp_path.stat().st_size // 1024} KB)")


def downscale_images_for_export(max_prop_dim=1024, max_arch_dim=1024):
    for img in list(bpy.data.images):
        if img.size[0] == 0 or img.size[1] == 0:
            continue
        w, h = img.size
        is_arch = any(k in img.name.lower() for k in ("linoleum", "green_metal", "concrete", "plaster", "shutter", "rusty_painted"))
        limit = max_arch_dim if is_arch else max_prop_dim
        if max(w, h) > limit:
            s = limit / max(w, h)
            try:
                img.scale(max(16, int(w * s)), max(16, int(h * s)))
                img.pack()
            except Exception as e:
                print(f"  [Warn] could not scale {img.name}: {e}")
        else:
            try:
                img.pack()
            except Exception:
                pass


def export_glb(out_glb_path):
    out_glb_path.parent.mkdir(parents=True, exist_ok=True)
    downscale_images_for_export(max_prop_dim=1024, max_arch_dim=1024)

    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            if len(o.data.uv_layers) >= 1:
                o.data.uv_layers[0].active_render = True
            o.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=str(out_glb_path),
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_image_format='WEBP',
        export_image_quality=85,
        export_draco_mesh_compression_enable=False,
        export_cameras=False,
        export_lights=False,
        export_yup=True,
    )
    print(f"[Export] Wrote {out_glb_path} ({out_glb_path.stat().st_size / (1024*1024):.2f} MB)")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-previews", action="store_true")
    parser.add_argument("--preview-only", action="store_true")
    parser.add_argument("--atlas-size", type=int, default=2048)
    args = parser.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_cycles_metal(samples=192, denoise=True)

    col_int = bpy.data.collections.new("BoothInterior")
    col_ext = bpy.data.collections.new("TollExterior")
    col_glass = bpy.data.collections.new("Glass")
    for c in (col_int, col_ext, col_glass):
        bpy.context.scene.collection.children.link(c)

    manifest = {
        "lightmapScale": LIGHTMAP_SCALE,
        "lightmaps": {},
        "meshAtlasMap": {},
        "anchors": {},
    }

    cache = PolyHavenCache()
    print("[1/4] Building BOOTH 9 interior & coastal highway toll canopy...")
    int_objs, ext_objs = build_world(cache, col_int, col_ext, col_glass, manifest)

    # Hide glass panes during Cycles GI lighting & baking so exterior sodium & moon light enters unobstructed!
    glass_objs = list(col_glass.objects)
    for g in glass_objs:
        g.hide_render = True

    print("[2/4] Setting up night storm + fluorescent + desk lamp + sodium-vapor Cycles rig...")
    setup_night_storm_lighting()

    if not args.skip_previews:
        print("[3/4] Rendering 2 Cycles beauty previews...")
        render_preview("booth_pov_window", (0.0, 1.46, 0.50), (0.0, 1.18, -1.65), fov=92)
        render_preview("booth_rear_door", (0.0, 1.46, -0.36), (0.0, 1.43, 1.05), fov=92)

    if args.preview_only:
        print("[Done] --preview-only complete.")
        return

    print("[4/4] Baking 360 HDR probe, 2x 2048px HDR lightmaps & exporting booth_world.glb...")
    render_indoor_probe(PUBLIC / "hdr" / "env_booth.hdr")

    groups = {
        "booth_int": int_objs,
        "booth_ext": ext_objs,
    }
    for gname, objs in groups.items():
        if not objs:
            continue
        print(f"  [Bake] Atlas '{gname}': {len(objs)} meshes @ {args.atlas_size}x{args.atlas_size}...")
        ensure_lightmap_uvs(objs, uv_name="UVMap_LM", margin=0.003)
        for o in objs:
            manifest["meshAtlasMap"][o.name] = gname
        baked = bake_atlas_combined(objs, f"LM_{gname}", args.atlas_size, samples=240 if gname == "booth_int" else 192)
        out_p = PUBLIC / "textures" / f"lm_{gname}.webp"
        save_lightmap_webp(baked, out_p)
        manifest["lightmaps"][gname] = f"./textures/lm_{gname}.webp"

    for g in glass_objs:
        g.hide_render = False

    export_glb(PUBLIC / "models" / "booth_world.glb")
    manifest_p = PUBLIC / "booth_manifest.json"
    manifest_p.write_text(json.dumps(manifest, indent=2))
    print(f"[Manifest] Wrote {manifest_p}")


if __name__ == "__main__":
    main()
