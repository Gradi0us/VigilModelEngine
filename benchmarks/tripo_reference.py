"""Render a public GLB normalized to the frame used in the reconstruction trial."""
import bpy,sys,json,math
from mathutils import Vector,Matrix
from pathlib import Path
base=Path(sys.argv[sys.argv.index('--')+1]).resolve()
for file in sorted((base.glob('*.glb') if base.name=='compare' else base.glob('*/model.glb'))):
    external=base.name=='compare'
    out=base/'posed'/file.stem if external else file.parent
    out.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(file),merge_vertices=False)
    s=bpy.context.scene
    for obj in s.objects:
        if obj.type=='ARMATURE':obj.data.pose_position='REST'
    bpy.context.view_layer.update()
    meshes=[o for o in s.objects if o.type=='MESH' and o.visible_get() and not o.hide_render]
    yaw=0
    if external:
        arm=next(o for o in s.objects if o.type=='ARMATURE')
        arm.animation_data_clear()
        arm.data.pose_position='POSE'
        for p in arm.pose.bones:p.matrix_basis.identity()
        bpy.context.view_layer.update()
        names=['L_Upperarm','R_Upperarm'] if file.stem=='learner' else ['LeftUpperArm','RightUpperArm']
        upper=[arm.pose.bones[n] for n in names]
        world=arm.matrix_world
        left=(world@upper[0].head-world@upper[1].head).normalized()
        left.z=0;left.normalize()
        yaw=math.atan2(left.y,left.x)
        for sign,bone in zip([1,-1],upper):
            hand=arm.pose.bones[bone.name.replace('Upperarm','Hand').replace('UpperArm','Hand')]
            old=(world@hand.head-world@bone.head).normalized()
            goal=(left*sign*.215+Vector((0,0,-1))).normalized()
            pt=world@bone.head
            rot=old.rotation_difference(goal).to_matrix().to_4x4()
            bone.matrix=world.inverted()@Matrix.Translation(pt)@rot@Matrix.Translation(-pt)@world@bone.matrix
            bpy.context.view_layer.update()
    deps=bpy.context.evaluated_depsgraph_get()
    pts=[o.matrix_world@v.co for obj in meshes for o in [obj.evaluated_get(deps)] for v in o.data.vertices]
    lo=Vector([min(p[i] for p in pts) for i in range(3)])
    hi=Vector([max(p[i] for p in pts) for i in range(3)])
    center=(hi+lo)/2
    h=hi.z-lo.z
    import numpy as np
    from mathutils.bvhtree import BVHTree
    verts=[];faces=[]
    for obj in meshes:
        o=obj.evaluated_get(deps)
        offset=len(verts)
        verts.extend((o.matrix_world@v.co-center)/h for v in o.data.vertices)
        faces.extend(tuple(offset+i for i in p.vertices) for p in o.data.polygons)
    tree=BVHTree.FromPolygons(verts,faces,all_triangles=True)
    cloud=[]
    for a in range(0,360,45):
        t=math.radians(a)+yaw
        d=Vector((math.sin(t),-math.cos(t),0))
        side=Vector((math.cos(t),math.sin(t),0))
        for y in range(256):
            start=d+Vector((0,0,(y+.5)/256-.5))
            for x in range(-90,90):
                q=tree.ray_cast(start+side*((x+.5)/256),-d)[0]
                if q is not None:
                    cloud.append((q.x*math.cos(yaw)+q.y*math.sin(yaw),q.y*math.cos(yaw)-q.x*math.sin(yaw),q.z))
    np.save(out/'surface.npy',np.asarray(cloud,dtype=np.float32))
    print('SOURCE',file.stem,hi-lo,flush=True)
    s.render.engine='CYCLES';s.cycles.samples=2
    s.render.resolution_x=320;s.render.resolution_y=480;s.render.resolution_percentage=100
    s.world=bpy.data.worlds.new('Neutral');s.world.color=(.69,.62,.57)
    s.render.film_transparent=True;s.render.image_settings.color_mode='RGBA'
    s.view_settings.view_transform='AgX';s.view_settings.look='AgX - Medium High Contrast'
    for angle,power in [((1.08,-.56,-.31),2.45),((1.32,.52,2.42),1.85)]:
        bpy.ops.object.light_add(type='SUN',rotation=angle);bpy.context.object.data.energy=power;bpy.context.object.data.angle=.24
    bpy.ops.object.camera_add()
    cam=s.camera=bpy.context.object;cam.data.type='ORTHO';cam.data.ortho_scale=h/.88
    cam.data.clip_end=10*h;cam.data.clip_start=.0001*h
    for angle in [0,90,180,270]:
        t=math.radians(angle)+yaw
        cam.location=center+Vector((math.sin(t),-math.cos(t),0))*h*2
        cam.rotation_euler=(center-cam.location).to_track_quat('-Z','Y').to_euler()
        s.render.filepath=str(out/f'{angle}.png')
        bpy.ops.render.render(write_still=True)
