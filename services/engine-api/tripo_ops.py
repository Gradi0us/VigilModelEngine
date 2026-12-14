"""Headless Blender 5.3 post-processing ops: Smart Mesh Retopo + Texture Delight.

Each op writes a temporary Blender script into its job directory and runs:
    blender --background --factory-startup --python <script.py> -- <args_json>
The script writes a stats JSON sidecar that we read back and turn into a
`RetopoResponse` / `DelightResponse` (see packages/model-schema/src/index.ts).
"""
from __future__ import annotations

import json
import subprocess
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from adapters.local_blender_adapter import PipelineError, find_blender

ENGINE_DIR = Path(__file__).resolve().parent
WORKSPACE = ENGINE_DIR / "workspace"
RETOPO_DIR = WORKSPACE / "retopo"
DELIGHT_DIR = WORKSPACE / "delight"
OP_TIMEOUT_S = 900

# --------------------------------------------------------------------------- shared Blender helpers

_COMMON = r'''
import bpy, sys, json, time
ARGS = json.loads(open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8").read())

def mesh_objs():
    return [o for o in bpy.data.objects if o.type == "MESH"]

def count(objs):
    tris = verts = 0
    for o in objs:
        me = o.data
        verts += len(me.vertices)
        tris += sum(len(p.vertices) - 2 for p in me.polygons)
    return tris, verts

def has_shape_keys(o):
    sk = o.data.shape_keys
    return bool(sk and len(sk.key_blocks) > 0)

def activate(o):
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o

def rig_stats():
    bones = sum(len(a.data.bones) for a in bpy.data.objects if a.type == "ARMATURE")
    morph_names = set()
    for o in mesh_objs():
        if has_shape_keys(o):
            for kb in o.data.shape_keys.key_blocks[1:]:
                morph_names.add(kb.name)
    clips = sorted(a.name for a in bpy.data.actions)
    return bones, len(morph_names), clips

def export_glb(path):
    kw = dict(filepath=path, export_format="GLB", export_skins=True, export_morph=True,
              export_materials="EXPORT", export_animations=True)
    try:
        bpy.ops.export_scene.gltf(export_animation_mode="NLA_TRACKS", **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)

bpy.ops.wm.read_factory_settings(use_empty=True)
T0 = time.time()
bpy.ops.import_scene.gltf(filepath=ARGS["src"])
'''

_RETOPO_BODY = r'''
opts = ARGS["opts"]
topology = "quad" if opts.get("topology") == "quad" else "triangle"
target = int(opts.get("targetFaces") or 0)
symmetry = bool(opts.get("symmetry"))
preserve_uv = bool(opts.get("preserveUv", True))

objs = mesh_objs()
before_t, before_v = count(objs)
ratio = max(0.08, min(1.0, target / max(1, before_t))) if target > 0 else 1.0

# Shape-keyed meshes (face/ARKit morphs) cannot take DECIMATE -> keep them intact and
# push the whole reduction budget onto the non-shape-keyed meshes.
keyed = [o for o in objs if has_shape_keys(o)]
free = [o for o in objs if not has_shape_keys(o)]
keyed_t, _ = count(keyed)
free_t, _ = count(free)
if target > 0 and free_t > 0:
    free_ratio = max(0.08, min(1.0, (before_t * ratio - keyed_t) / free_t))
else:
    free_ratio = 1.0
print(f"[retopo] before={before_t} target={target} ratio={ratio:.3f} keyed={len(keyed)} free={len(free)} free_ratio={free_ratio:.3f}")

skipped = [o.name for o in keyed]
for o in free:
    activate(o)
    if free_ratio < 0.999:
        mod = o.modifiers.new(name="VigilDecimate", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = free_ratio
        mod.use_collapse_triangulate = topology == "triangle"
        if symmetry:
            mod.use_symmetry = True
            mod.symmetry_axis = "X"
        try:
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        except RuntimeError:
            pass
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if topology == "quad" or not preserve_uv:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        if topology == "quad":
            bpy.ops.mesh.tris_convert_to_quads()
        if not preserve_uv:
            bpy.ops.uv.smart_project(angle_limit=1.15)
        bpy.ops.object.mode_set(mode="OBJECT")

after_t, after_v = count(mesh_objs())
export_glb(ARGS["out"])
bones, morphs, clips = rig_stats()
json.dump({
    "beforeTriangles": before_t, "afterTriangles": after_t,
    "beforeVertices": before_v, "afterVertices": after_v,
    "topology": topology, "durationSec": round(time.time() - T0, 2),
    "boneCount": bones, "morphCount": morphs, "clips": clips,
    "skippedShapeKeyMeshes": skipped, "appliedRatio": round(free_ratio, 4),
}, open(ARGS["stats"], "w", encoding="utf-8"), indent=2)
print("[retopo] done")
'''

_DELIGHT_BODY = r'''
import numpy as np
strength = float(max(0.1, min(1.0, ARGS["strength"])))
SKIP_HINTS = ("normal", "nrm", "mask", "alpha", "opacity", "rough", "metal", "orm", "ao", "occlusion", "spec", "height", "bump")

def base_color_images():
    found = {}
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type != "BSDF_PRINCIPLED":
                continue
            sock = node.inputs.get("Base Color")
            if not sock or not sock.is_linked:
                continue
            src = sock.links[0].from_node
            # allow one hop through mix / color nodes
            if src.type != "TEX_IMAGE":
                for inp in getattr(src, "inputs", []):
                    if inp.is_linked and inp.links[0].from_node.type == "TEX_IMAGE":
                        src = inp.links[0].from_node
                        break
            if src.type == "TEX_IMAGE" and src.image is not None:
                found[src.image.name] = src.image
    return list(found.values())

def box1d(a, r, axis):
    pad = [(0, 0)] * a.ndim
    pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
    n = a.shape[axis]
    hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, np.arange(0, n), axis=axis)
    return ((hi - lo) / (2 * r + 1)).astype(np.float32)

def smooth(L, r):
    for _ in range(3):
        L = box1d(L, r, 0)
        L = box1d(L, r, 1)
    return L

processed = []
for img in base_color_images():
    name = img.name.lower()
    w, h = img.size
    if w < 64 or h < 64 or any(k in name for k in SKIP_HINTS):
        print(f"[delight] skip {img.name} ({w}x{h})")
        continue
    if img.colorspace_settings.name.lower() in ("non-color", "raw"):
        print(f"[delight] skip non-color {img.name}")
        continue
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    rgb = px[..., :3]
    L = rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722
    r = max(8, min(h, w) // 16)
    L_blur = smooth(L, r)
    target = float(np.median(L_blur))
    gain = target / np.maximum(L_blur, 0.08)
    gain = 1.0 + strength * (np.clip(gain, 0.25, 4.0) - 1.0)
    px[..., :3] = np.clip(rgb * gain[..., None], 0.0, 1.0)   # alpha untouched
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.pack()
    processed.append(img.name)
    print(f"[delight] {img.name} {w}x{h} r={r} target={target:.3f}")

export_glb(ARGS["out"])
bones, morphs, clips = rig_stats()
tris, verts = count(mesh_objs())
json.dump({
    "texturesProcessed": len(processed), "textures": processed, "delightStrength": strength,
    "durationSec": round(time.time() - T0, 2), "triangles": tris, "vertices": verts,
    "boneCount": bones, "morphCount": morphs, "clips": clips,
}, open(ARGS["stats"], "w", encoding="utf-8"), indent=2)
print("[delight] done")
'''


def _run_blender(job_dir: Path, body: str, args: dict) -> dict:
    blender = find_blender()
    if not blender:
        raise PipelineError("Blender not found; Retopo/Delight require Blender 5.3 (set VIGIL_BLENDER_PATH).")
    script = job_dir / "op_script.py"
    script.write_text(_COMMON + body, encoding="utf-8")
    args_path = job_dir / "op_args.json"
    args_path.write_text(json.dumps(args), encoding="utf-8")
    cmd = [str(blender), "--background", "--factory-startup", "--python", str(script), "--", str(args_path)]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                              timeout=OP_TIMEOUT_S, cwd=str(job_dir))
    except subprocess.TimeoutExpired:
        raise PipelineError(f"Blender op timed out after {OP_TIMEOUT_S}s") from None
    (job_dir / "blender.log").write_text(proc.stdout + "\n" + proc.stderr, encoding="utf-8")
    stats_path = Path(args["stats"])
    if proc.returncode != 0 or not stats_path.is_file() or not Path(args["out"]).is_file():
        tail = (proc.stdout + proc.stderr)[-1500:]
        raise PipelineError(f"Blender op failed (exit {proc.returncode}): {tail}")
    return json.loads(stats_path.read_text(encoding="utf-8"))


def _check_src(src_glb: Path) -> Path:
    src_glb = Path(src_glb)
    if not src_glb.is_file():
        raise PipelineError(f"Source GLB not found: {src_glb}")
    return src_glb


def build_op_record(kind: str, op_id: str, stats: dict, base: dict | None = None) -> dict:
    """ModelAssetRecord for workspace/<kind>/<id>/model.glb (kind = retopo | delight)."""
    base = base or {}
    label = "Retopo" if kind == "retopo" else "Delight"
    rec = {
        "id": f"{kind}-{op_id}",
        "name": f"{base.get('name') or 'Model'} ({label})",
        "sourceLabel": f"{label.lower()} of {base.get('id') or base.get('name') or 'model'}",
        "createdAt": datetime.now(timezone.utc).isoformat(),
        "glbUrl": f"/api/files/{kind}/{op_id}/model.glb",
        "backend": base.get("backend") or "local-blender-cv",
        "rigTier": base.get("rigTier") or "ultra-539",
        "triangles": int(stats.get("afterTriangles", stats.get("triangles", 0)) or 0),
        "vertices": int(stats.get("afterVertices", stats.get("vertices", 0)) or 0),
        "boneCount": int(stats.get("boneCount") or 0),
        "morphCount": int(stats.get("morphCount") or 0),
        "clips": list(stats.get("clips") or []),
    }
    for key in ("referenceImageUrl", "backImageUrl", "faceImageUrl"):
        if base.get(key):
            rec[key] = base[key]
    return rec


def run_retopo(src_glb: Path, out_dir: Path, opts: dict, base: dict | None = None) -> dict:
    src_glb = _check_src(src_glb)
    out_dir.mkdir(parents=True, exist_ok=True)
    topology = "quad" if opts.get("topology") == "quad" else "triangle"
    clean = {
        "topology": topology,
        "targetFaces": max(0, int(opts.get("targetFaces") or 0)),
        "symmetry": bool(opts.get("symmetry", False)),
        "preserveUv": bool(opts.get("preserveUv", True)),
    }
    t0 = time.time()
    stats = _run_blender(out_dir, _RETOPO_BODY, {
        "src": str(src_glb), "out": str(out_dir / "model.glb"), "stats": str(out_dir / "stats.json"), "opts": clean,
    })
    rec = build_op_record("retopo", out_dir.name, stats, base)
    (out_dir / "model.json").write_text(json.dumps(rec, indent=2), encoding="utf-8")
    return {
        "model": rec,
        "beforeTriangles": int(stats["beforeTriangles"]), "afterTriangles": int(stats["afterTriangles"]),
        "beforeVertices": int(stats["beforeVertices"]), "afterVertices": int(stats["afterVertices"]),
        "topology": topology, "durationSec": round(time.time() - t0, 2),
        "boneCount": rec["boneCount"], "morphCount": rec["morphCount"], "clips": rec["clips"],
    }


def run_delight(src_glb: Path, out_dir: Path, delight_strength: float, base: dict | None = None) -> dict:
    src_glb = _check_src(src_glb)
    out_dir.mkdir(parents=True, exist_ok=True)
    strength = max(0.1, min(1.0, float(delight_strength)))
    t0 = time.time()
    stats = _run_blender(out_dir, _DELIGHT_BODY, {
        "src": str(src_glb), "out": str(out_dir / "model.glb"), "stats": str(out_dir / "stats.json"),
        "strength": strength,
    })
    rec = build_op_record("delight", out_dir.name, stats, base)
    (out_dir / "model.json").write_text(json.dumps(rec, indent=2), encoding="utf-8")
    return {
        "model": rec, "texturesProcessed": int(stats.get("texturesProcessed") or 0),
        "delightStrength": strength, "durationSec": round(time.time() - t0, 2),
    }


def new_op_dir(kind: str) -> Path:
    root = RETOPO_DIR if kind == "retopo" else DELIGHT_DIR
    d = root / uuid.uuid4().hex[:12]
    d.mkdir(parents=True, exist_ok=True)
    return d
