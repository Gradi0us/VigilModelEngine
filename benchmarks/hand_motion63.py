"""Compare hand volume and fingertip excursion on exported clips in Blender."""
from pathlib import Path
import bpy,sys,json,numpy as np
root=Path(sys.argv[sys.argv.index('--')+1]).resolve()
def volume(mesh):
    p=np.empty(3*len(mesh.vertices),np.float32)
    mesh.vertices.foreach_get('co',p)
    p=p.reshape(-1,3).astype(float)
    p-=p.mean(axis=0)
    idx=np.empty(3*len(mesh.polygons),np.int32)
    mesh.polygons.foreach_get('vertices',idx)
    a,b,c=p[idx.reshape(-1,3)].transpose(1,0,2)
    return abs(np.einsum('ij,ij',a,np.cross(b,c))/6)
results={}
for path in sorted(root.glob('*/model.glb')):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path),merge_vertices=False)
    scene=bpy.context.scene
    arm=next(o for o in scene.objects if o.type=='ARMATURE')
    tracks=arm.animation_data.nla_tracks
    for track in tracks:track.mute=True
    strip=next(t for t in tracks if 'Hand_Grip' in t.name).strips[0]
    arm.animation_data.action=strip.action
    hands=[o for o in scene.objects if o.name.startswith('body_hand_')]
    tips=[o for o in scene.objects if o.name.startswith('nail_')]
    frames=[]
    for t in [0,.25,.3125,.375,.4375,.5,1]:
        frame=strip.action_frame_start+(strip.action_frame_end-strip.action_frame_start)*t
        scene.frame_set(int(frame),subframe=frame%1)
        graph=bpy.context.evaluated_depsgraph_get()
        ratios=[volume(o.evaluated_get(graph).data)/volume(o.data) for o in hands]
        centers=np.array([np.mean([v.co[:] for v in o.evaluated_get(graph).data.vertices],axis=0) for o in tips])
        if not t:rest=centers
        distances=np.linalg.norm(centers-rest,axis=1)*1000 if len(tips) else [0]
        frames.append(dict(t=t,volume=ratios,meanTravelMm=float(np.mean(distances)),maxTravelMm=float(np.max(distances))))
    results[path.parent.name]=frames
    print('HAND',path.parent.name,frames[-2],flush=True)
(root/'hand-motion.json').write_text(json.dumps(results,indent=2))
