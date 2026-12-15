"""Save native Blender scenes with packed textures and a close grip preview."""
import bpy,sys,math,os
from pathlib import Path
from mathutils import Vector
root=Path(sys.argv[sys.argv.index('--')+1]).resolve()
for src in root.glob('*/model.glb'):
    if os.getenv("VIGIL_ONLY",src.parent.name)!=src.parent.name: continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src),merge_vertices=False)
    scene=bpy.context.scene
    arm=next(o for o in scene.objects if o.type=='ARMATURE')
    arm.show_in_front=False
    tracks=arm.animation_data.nla_tracks
    for track in tracks:track.mute=True
    grip=next(t.strips[0].action for t in tracks if 'Hand_Grip' in t.name)
    scene.render.engine='CYCLES'
    scene.cycles.samples=4
    scene.world=bpy.data.worlds.new('Studio')
    scene.world.color=(.69,.62,.57)
    scene.render.film_transparent=True
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    for angle,power in [((1.08,-.56,-.31),2.45),((1.32,.52,2.42),1.85)]:
        bpy.ops.object.light_add(type='SUN',rotation=angle)
        bpy.context.object.data.energy=power
        bpy.context.object.data.angle=.24
    bpy.ops.object.camera_add()
    cam=scene.camera=bpy.context.object
    cam.data.type='ORTHO'
    def frame(pt,deg,span):
        t=math.radians(deg)
        cam.location=pt+Vector((3*math.sin(t),-3*math.cos(t),0))
        cam.rotation_euler=(pt-cam.location).to_track_quat('-Z','Y').to_euler()
        cam.data.ortho_scale=span
    scene.render.resolution_percentage=100
    scene.render.resolution_x=scene.render.resolution_y=448
    arm.animation_data.action=grip
    scene.frame_set(37)
    hand=next(o for o in scene.objects if o.name=='body_hand_L')
    center=hand.matrix_world @ (sum((Vector(pt) for pt in hand.bound_box),Vector())/8)
    frame(center,42,.215)
    scene.render.filepath=str(src.parent/'grip.png')
    bpy.ops.render.render(write_still=True)
    arm.animation_data.action=next(t.strips[0].action for t in tracks if 'Idle_Breathing' in t.name)
    scene.frame_set(1)
    scene.frame_end=round(arm.animation_data.action.frame_range[1])
    scene.render.resolution_x=864
    scene.render.resolution_y=1296
    scene.render.filepath='//render.png'
    frame(Vector((0,0,.9)),18,2.05)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=arm
    arm.select_set(True)
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.overlay.show_overlays=False
            space.region_3d.view_location=(0,0,.9)
            space.region_3d.view_distance=3.3
            space.region_3d.view_rotation=cam.rotation_euler.to_quaternion()
            space.shading.type='SOLID'
            space.shading.color_type='TEXTURE'
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(src.with_suffix('.blend')),compress=True)
