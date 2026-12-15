"""Render both GLBs with identical scale and lighting. Baseline on the left."""
import sys
from pathlib import Path
from math import radians,cos,sin
from mathutils import Vector
import bpy

old,new,out=map(Path,sys.argv[sys.argv.index('--')+1:])
assert bpy.app.background
out=out.resolve()
out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
groups=[]
for file,dx in [(old,-.416),(new,.416)]:
    before=set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(file.resolve()),merge_vertices=False)
    imported=set(scene.objects)-before
    parent=bpy.data.objects.new(file.stem,None)
    scene.collection.objects.link(parent)
    for obj in imported:
        if not obj.parent: obj.parent=parent
        if obj.type=='ARMATURE': obj.data.pose_position='REST'
    parent.location.x=dx
    groups.append((parent,imported))
bpy.ops.object.camera_add()
cam=bpy.context.object
cam.data.type='ORTHO'
scene.camera=cam
scene.render.engine='CYCLES'
scene.cycles.samples=6
scene.render.resolution_percentage=100
scene.world=bpy.data.worlds.new('Studio')
scene.world.color=(.74,.74,.74)
for angle,power in [((1.08,-.56,-.31),2.45),((1.32,.52,2.42),1.85)]:
    bpy.ops.object.light_add(type='SUN',rotation=angle)
    bpy.context.object.data.energy=power
    bpy.context.object.data.angle=.24
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
def render(name,z,scale,w,h,yaw=0):
    cam.data.ortho_scale=scale
    cam.location=(3*sin(radians(yaw)),-3*cos(radians(yaw)),z)
    cam.rotation_euler=(Vector((0,0,z))-cam.location).to_track_quat('-Z','Y').to_euler()
    scene.render.resolution_x=w
    scene.render.resolution_y=h
    scene.render.filepath=str(out/(name+'.png'))
    bpy.ops.render.render(write_still=True)
render('compare',.9,1.94,920,1024)
render('compare-detail',1.235,1.66,1056,768)
for obj in groups[0][1]: obj.hide_render=True
groups[1][0].location.x=0
render('front',.9,1.92,600,1200)
render('three-quarter',.9,1.92,600,1200,32)
render('detail',1.23,1.2,768,1024,12)

# Match the framing of 01_xianxia_studio_front.jpg for direct comparison.
if new.stem.startswith(('Xianxia-V55','vigil-55','vigil-56','Xianxia-V56')):
    unit=1.8/635
    groups[1][0].location.x=(128.5-251/2)*unit
    scene.world.color=(.69,.62,.57)
    scene.render.film_transparent=True
    scene.render.image_settings.color_mode='RGBA'
    render('aligned',(673-378)*unit,756*unit,502,1512)
