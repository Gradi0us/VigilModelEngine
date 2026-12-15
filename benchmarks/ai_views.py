"""Render the exported meshes in Blender with framing inferred from the source silhouette."""
import os,sys,json,math,bpy
from mathutils import Vector
from pathlib import Path
assert bpy.app.background
root=Path(sys.argv[sys.argv.index('--')+1]).resolve()
for name in sorted(p.name for p in root.iterdir() if (p/'scores.json').exists()):
    if os.getenv("VIGIL_ONLY",name)!=name: continue
    d=root/name
    c=json.loads((d/'scores.json').read_text())['camera']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(d/'model.glb'),merge_vertices=False)
    scene=bpy.context.scene
    arm=next(o for o in scene.objects if o.type=='ARMATURE')
    arm.data.pose_position='REST'
    meshes=[o for o in scene.objects if o.type=='MESH' and o.visible_get()]
    assert meshes and all(o.find_armature()==arm for o in meshes), [o.name for o in meshes if o.find_armature()!=arm]
    print(name,len(meshes),len(arm.data.bones))
    scene.render.engine='CYCLES'
    scene.cycles.samples=4
    scene.render.resolution_percentage=100
    scene.world=bpy.data.worlds.new('Studio')
    scene.world.color=(.69,.62,.57)
    scene.render.film_transparent=True
    scene.render.image_settings.color_mode='RGBA'
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    for angle,power in [((1.08,-.56,-.31),2.45),((1.32,.52,2.42),1.85)]:
        bpy.ops.object.light_add(type='SUN',rotation=angle)
        bpy.context.object.data.energy=power
        bpy.context.object.data.angle=.24
    bpy.ops.object.camera_add()
    cam=scene.camera=bpy.context.object
    cam.data.type='ORTHO'
    scale=1.8/(c['last']-c['first'])
    views=[('front',0),('side',45),('back',180),('profile',90),('quarter',135)]
    if len(arm.data.bones)==53:
        views.extend((f'angle-{a:03}',a) for a in range(30,360,30) if a not in [90,180])
        views.extend([('handRight',-25),('waist',12),('fold',30),('hair',165),('shoes',28),('clay',40),('wire',30)])
    views.extend([('face',0),('hand',20),('robe',25)])
    if os.getenv('VIGIL_VIEWS'):
        views.extend([('clayFace',0),('clayLeft',-45),('clayRight',45),('claySide',90),('clayOther',-90)])
    for view,angle in views:
        if os.getenv('VIGIL_VIEWS') and view not in os.environ['VIGIL_VIEWS'].split(','):continue
        close=view in ('face','hand','handRight','robe','waist','fold','hair','shoes')
        scene.render.engine='CYCLES'
        scene.cycles.samples=3 if close else 2
        scene.render.resolution_x=448 if close else 384
        scene.render.resolution_y=448 if close else 576
        cam.data.ortho_scale=.34 if close else c['height']*scale
        z=1.65 if close else (c['last']-c['height']/2)*scale
        x=(c['width']/2-c['cx'])*scale if view=='front' else 0
        targetY=0
        if view in ('robe','waist','fold','hair','shoes'):
            cam.data.ortho_scale,z={'robe':(.63,1.31),'waist':(.43,1.12),'fold':(.64,.49),'hair':(.55,1.56),'shoes':(.41,.146)}[view]
        if view.startswith('hand'):
            hand=next(o for o in meshes if o.name.startswith('body_hand_'+('R' if view=='handRight' else 'L')))
            center=hand.matrix_world @ (sum((Vector(pt) for pt in hand.bound_box),Vector())/8)
            x,targetY,z=center
            cam.data.ortho_scale=.215
        if view.startswith('clay') and view!='clay':
            x,z=0,1.65
            cam.data.ortho_scale=.36
        if view.startswith('clay') or view=='wire':
            mat=bpy.data.materials.new(view)
            mat.use_nodes=True
            tree=mat.node_tree
            bsdf=tree.nodes.get('Principled BSDF')
            bsdf.inputs['Base Color'].default_value=(.55,.47,.4,1)
            if view=='wire':
                wire=tree.nodes.new('ShaderNodeWireframe')
                wire.use_pixel_size=True
                wire.inputs[0].default_value=.48
                tree.links.new(wire.outputs[0],bsdf.inputs['Base Color'])
            bpy.context.view_layer.material_override=mat
        else:bpy.context.view_layer.material_override=None
        t=math.radians(angle)
        cam.location=(x+3*math.sin(t),targetY-3*math.cos(t),z)
        cam.rotation_euler=(Vector((x,targetY,z))-cam.location).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath=str(d/(view+'.png'))
        bpy.ops.render.render(write_still=True)
