"""Blender 5.3 round-trip check and clay contact sheet for Vigil Offline GLBs."""
import bpy
import sys
import json
import math
import numpy as np
from pathlib import Path
from mathutils import Vector

def positions(mesh):
    xyz = np.empty(len(mesh.vertices)*3, dtype=np.float32)
    mesh.vertices.foreach_get("co",xyz)
    return xyz.reshape((-1,3))

def audit(source, output):
    assert bpy.app.background
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=str(source), merge_vertices=False)
    meshes = [o for o in scene.objects if o.type == "MESH" and o.visible_get()]
    arm = next(o for o in scene.objects if o.type == "ARMATURE")
    assert all(o.find_armature() == arm for o in meshes)
    names={o.name for o in meshes}
    separates='trouser_L' in names
    assert 'head_face' in names and (separates or 'waist_sash' in names)
    if separates:
        assert {'trouser_R','jacket_torso','boot_L','boot_R'} <= names
        assert 'robe_inner_skirt' not in names
    else:
        assert {'robe_inner_skirt','outer_robe_panel_L','outer_robe_panel_R'} <= names
    tracks = arm.animation_data.nla_tracks
    for track in tracks:
        track.mute = True
    walk = next(t for t in tracks if "Walk_Cycle" in t.name)
    arm.animation_data.action = walk.strips[0].action
    hands=[m for m in meshes if m.name.startswith('body_hand') or (m.data.shape_keys and m.data.shape_keys.key_blocks.get('GripVolume'))]
    assert len(hands)==2
    for m in hands:
        if m.data.shape_keys:
            anim=m.data.shape_keys.animation_data
            for tr in anim.nla_tracks:tr.mute=True
            anim.action=None
            m.data.shape_keys.key_blocks[1].value=0
    spans = []
    for o in meshes:
        edges = np.array([e.vertices[:] for e in o.data.edges])
        def lengths(mesh, edges=edges):
            v = positions(mesh)
            return np.linalg.norm(v[edges[:,0]]-v[edges[:,1]], axis=1)
        rest = lengths(o.data)
        spans.append((o,lengths,rest))
    results = []
    for frame in range(int(walk.strips[0].frame_start),int(walk.strips[0].frame_end)+1):
        scene.frame_set(frame)
        graph = bpy.context.evaluated_depsgraph_get()
        ratios = np.concatenate([lengths(obj.evaluated_get(graph).data)/np.maximum(rest,1e-6) for obj,lengths,rest in spans])
        assert np.isfinite(ratios).all()
        results.append([frame,float(ratios.max()),float(np.percentile(ratios,99)),int((ratios>2).sum())])
    report = {"meshCount":len(meshes),"bones":len(arm.data.bones),"frames":results,"maxStretch":max(r[1] for r in results),"overDouble":sum(r[3] for r in results)}
    grip=next((t for t in tracks if 'Hand_Grip' in t.name),None)
    if grip:
        arm.animation_data.action=grip.strips[0].action
        if getattr(grip.strips[0],'action_slot',None):
            arm.animation_data.action_slot=grip.strips[0].action_slot
        for m in hands:
            if not m.data.shape_keys:continue
            anim=m.data.shape_keys.animation_data
            strip=next(tr for tr in anim.nla_tracks if 'Hand_Grip' in tr.name).strips[0]
            anim.action=strip.action
            if getattr(strip,'action_slot',None):anim.action_slot=strip.action_slot
        samples=[]
        for frame in range(int(grip.strips[0].frame_start),int(grip.strips[0].frame_end)+1,4):
            scene.frame_set(frame)
            graph=bpy.context.evaluated_depsgraph_get()
            ratios=np.concatenate([lengths(obj.evaluated_get(graph).data)/np.maximum(rest,1e-6) for obj,lengths,rest in spans if obj in hands])
            assert np.isfinite(ratios).all()
            samples.append([frame,float(ratios.max()),float(np.percentile(ratios,99)),int((ratios>2).sum())])
        report['grip']=samples
        arm.animation_data.action=walk.strips[0].action
    # Measure rest geometry in world space, including the actual air gap,
    # independently of the generator parameters. GLB units are metres.
    from mathutils.bvhtree import BVHTree
    def rest_surface(name):
        obj = next(m for m in meshes if m.name == name)
        return BVHTree.FromPolygons([obj.matrix_world @ v.co for v in obj.data.vertices],
                                    [p.vertices[:] for p in obj.data.polygons])
    torso = rest_surface("body_torso")
    def depth(z):
        front = torso.ray_cast((0,-1,z),(0,1,0))[0]
        back = torso.ray_cast((0,1,z),(0,-1,0))[0]
        return round(1000*(back.y-front.y),2)
    report["torsoDepthMm"] = {str(z): depth(z) for z in (1.075,1.24,1.34)}
    lining = None if separates else rest_surface("robe_inner_skirt")
    gaps = []
    for side in (() if separates else ("L","R")):
        panel = rest_surface("outer_robe_panel_"+side)
        for z in (.32,.5,.68,.82):
            for deg in range(15,180,5):
                angle = math.radians(deg if side=="L" else -deg)
                direction = Vector((math.sin(angle),-math.cos(angle),0))
                a,b = [mesh.ray_cast((0,0,z),direction)[3] for mesh in (lining,panel)]
                if a is not None and b is not None:
                    gaps.append(round((b-a)*1000,2))
    report["panelGapMm"] = gaps
    report["raysPerSection"]=33
    report["gapSamples"]=len(gaps)
    report["belowLining"]=sum(d<0 for d in gaps)
    report["gapRangeMm"]=[min(gaps),max(gaps)] if gaps else None
    output.mkdir(parents=True,exist_ok=True)
    (output/"geometry.json").write_text(json.dumps(report,indent=2))
    if "--metrics" in sys.argv:
        print("QA",report["maxStretch"],report["overDouble"],report["belowLining"],flush=True)
        assert report["overDouble"]==0 and not any(row[3] for row in report.get('grip',[]))
        return
    print("QA",report["meshCount"],report["bones"],len(results),report["maxStretch"],report["overDouble"],flush=True)
    if "--geometry-only" in sys.argv:
        assert report["overDouble"] == 0
        return
    scene.frame_set(1)
    bpy.ops.object.camera_add()
    cam = bpy.context.object
    cam.data.type="ORTHO"
    cam.data.ortho_scale=1.98
    scene.camera=cam
    scene.render.engine="CYCLES"
    scene.cycles.samples=3
    scene.render.resolution_percentage=100
    scene.render.resolution_x=240
    scene.render.resolution_y=480
    scene.world=bpy.data.worlds.new("studio")
    scene.world.color=(.6,.6,.6)
    bpy.ops.object.light_add(type="SUN",rotation=(1.1,-.36,-.25))
    bpy.context.object.data.energy=3.5
    clay=bpy.data.materials.new("Clay")
    clay.diffuse_color=(.66,.67,.69,1)
    for mode in ["pbr","clay"]:
        scene.view_layers[0].material_override=clay if mode=="clay" else None
        for angle in range(0,360,45):
            a=math.radians(angle)
            cam.location=(3*math.sin(a),-3*math.cos(a),.94)
            cam.rotation_euler=(Vector((0,0,.9))-cam.location).to_track_quat("-Z","Y").to_euler()
            scene.render.filepath=str(output/f"{mode}-{angle}.png")
            bpy.ops.render.render(write_still=True)
    assert report["overDouble"] == 0

args=sys.argv[sys.argv.index("--")+1:]
audit(Path(args[0]).resolve(), Path(args[1]).resolve())
