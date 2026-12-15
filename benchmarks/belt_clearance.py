"""Measure depth ordering in a fixed rear waist window on actual GLB geometry."""
import bpy,json,sys
from pathlib import Path
from mathutils.bvhtree import BVHTree
from mathutils import Vector
root=Path(sys.argv[sys.argv.index('--')+1]).resolve()
for path in root.glob('*/model.glb'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path),merge_vertices=False)
    objs=[o for o in bpy.context.scene.objects if o.type=='MESH']
    def group(test):
        points,faces=[],[]
        for o in objs:
            if not test(o.name):continue
            offset=len(points)
            points.extend(o.matrix_world@v.co for v in o.data.vertices)
            faces.extend([tuple(i+offset for i in p.vertices) for p in o.data.polygons])
        assert points
        return BVHTree.FromPolygons(points,faces,all_triangles=True),points
    sash,points=group(lambda n:n=='waist_sash')
    coat,_=group(lambda n:n.startswith(('jacket_','body_torso','robe_','outer_robe_panel_','trouser_seat')))
    def extent(i):
        a,b=min(p[i] for p in points),max(p[i] for p in points)
        return (a+b)*.5,(b-a)*.5
    x,w=extent(0)
    z,h=extent(2)
    offsets=[]
    for i in range(-40,41):
        for j in range(-20,21):
            origin=Vector((x+w*i*.02,1,z+h*j*.04))
            a,b=[tree.ray_cast(origin,(0,-1,0))[3] for tree in (sash,coat)]
            if a is not None and b is not None:offsets.append((b-a)*1000)
    stats=dict(samples=len(offsets),inverted=sum(t<0 for t in offsets),minMm=round(min(offsets),3),medianMm=round(sorted(offsets)[len(offsets)//2],3))
    print('BELT',path.parent.name,stats,flush=True)
    target=root.parent/'v6.1'/path.parent.name/('belt-'+root.name+'.json')
    if root.name=='local':target=path.parent/'belt.json'
    target.write_text(json.dumps(stats,indent=2))
