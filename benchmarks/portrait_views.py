"""Blender portrait inspection, fixed lighting and scale across exports."""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

source, destination = map(Path, sys.argv[sys.argv.index('--')+1:])
assert bpy.app.background
destination = destination.resolve()
destination.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source.resolve()),merge_vertices=False)
scene=bpy.context.scene
for obj in scene.objects:
    if obj.type=='ARMATURE':
        obj.data.pose_position='REST'
bpy.ops.object.camera_add()
cam=bpy.context.object
cam.data.type='ORTHO'
height=max((obj.matrix_world @ Vector(corner)).z for obj in scene.objects if obj.type=='MESH' for corner in obj.bound_box)
target=1.61 if height>1.7 else height-.155
cam.data.ortho_scale=.34 if height>1.7 else .29
scene.camera=cam
scene.render.engine='CYCLES'
scene.cycles.samples=5
scene.render.resolution_percentage=100
scene.render.resolution_x=360
scene.render.resolution_y=400
scene.world=bpy.data.worlds.new('Portrait studio')
scene.world.color=(.65,.65,.65)
bpy.ops.object.light_add(type='SUN',rotation=(1.12,-.44,-.21))
bpy.context.object.data.energy=2.1
scene.view_settings.view_transform='Standard'
for angle in (0,45,90):
    a=math.radians(angle)
    cam.location=(2*math.sin(a),-2*math.cos(a),target)
    cam.rotation_euler=(Vector((0,0,target))-cam.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(destination/f'portrait-{angle}.png')
    bpy.ops.render.render(write_still=True)
