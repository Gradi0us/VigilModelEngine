"""Blender background check. Sample paired wall gaps around waist-to-hem arcs."""
import bpy
import math
import statistics
import sys
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def measure(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path),merge_vertices=False)
    panels={}
    for obj in bpy.context.scene.objects:
        if obj.type!='MESH' or not obj.name.startswith(('outer_robe_panel_', 'robe_lining_', 'robe_inner_skirt','robe_apron')):
            continue
        panels[obj.name]=BVHTree.FromPolygons([obj.matrix_world @ v.co for v in obj.data.vertices],
            [tuple(p.vertices) for p in obj.data.polygons],all_triangles=True)
    gaps=[]
    for side,sign in [('L',1),('R',-1)]:
        outer=panels.get('outer_robe_panel_'+side)
        liner=panels.get('robe_lining_'+side)
        if outer is None or liner is None:
            continue
        for row in range(48,73,2):
            origin=Vector((0,0,1.8*(1-row/100)))
            for angle in range(50,166,5):
                a=math.radians(angle)
                direction=Vector((sign*math.sin(a),-math.cos(a),0))
                inside=outer.ray_cast(origin,direction)[3]
                outside=liner.ray_cast(origin+direction*.48,-direction)[3]
                if inside is not None and outside is not None:
                    gaps.append((inside+outside-.48)*1000)
    if gaps:
        print('LAYERS',path.parent.parent.name,path.parent.name,len(gaps),
              'median_mm',round(statistics.median(gaps),2),
              'under_2mm',sum(x<2 for x in gaps),'negative',sum(x<0 for x in gaps),flush=True)
    else:
        print('LAYERS',path.parent.parent.name,path.parent.name,'no paired lining',flush=True)

for folder in sys.argv[sys.argv.index('--')+1:]:
    for glb in sorted(Path(folder).glob('*/model.glb')):
        measure(glb)
