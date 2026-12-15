"""Render licensed GLB inputs into paired RGB, depth, normals and visible part IDs.
blender -b --python benchmarks/blender_training_views.py -- asset.glb output_directory
"""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("asset", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--views", type=int, default=8)
    parser.add_argument("--size", type=int, default=512)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if not bpy.app.background or args.views < 1 or args.size < 16:
        raise ValueError("Run headless with a positive view count and size >= 16")
    source = args.asset.resolve(strict=True)
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    output = args.output.resolve() / digest
    output.mkdir(parents=True, exist_ok=False)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 4
    meshes = sorted((o for o in scene.objects if o.type == "MESH" and o.visible_get()), key=lambda o:o.name)
    coords = [o.matrix_world @ Vector(p) for o in meshes for p in o.bound_box]
    lo = Vector([min(p[i] for p in coords) for i in range(3)])
    hi = Vector([max(p[i] for p in coords) for i in range(3)])
    center = (hi + lo) / 2
    size = max(hi - lo)
    parts = {}
    for index, obj in enumerate(meshes, 1):
        obj.pass_index = index
        parts[index] = obj.name
    bpy.ops.object.camera_add()
    cam = bpy.context.object
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = size * 1.15
    scene.camera = cam
    bpy.ops.object.light_add(type="SUN", rotation=(0.6, -0.5, -0.5))
    bpy.context.object.data.energy = 3
    scene.world = bpy.data.worlds.new("Ambient")
    scene.world.color = (0.5, 0.5, 0.5)
    layer = scene.view_layers[0]
    layer.use_pass_z = layer.use_pass_normal = layer.use_pass_object_index = True
    scene.render.resolution_x = scene.render.resolution_y = args.size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.media_type = "MULTI_LAYER_IMAGE"
    scene.render.image_settings.file_format = "OPEN_EXR_MULTILAYER"
    scene.render.image_settings.color_depth = "32"
    views = []
    for index in range(args.views):
        yaw = math.tau * index / args.views
        cam.location = center + Vector((math.sin(yaw), -math.cos(yaw), 0)) * size * 2
        cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
        filename = f"view_{index:02d}.exr"
        scene.render.filepath = str(output / filename)
        bpy.ops.render.render(write_still=True)
        views.append({"file":filename,"yaw":yaw,"cameraWorld":[list(row) for row in cam.matrix_world]})
    (output/"manifest.json").write_text(json.dumps({
        "sourceSha256": digest, "parts": parts, "views": views, "orthoScale":cam.data.ortho_scale,
        "passes":["Combined","Depth","Normal","IndexOB"], "splitGroup": digest
    }, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
