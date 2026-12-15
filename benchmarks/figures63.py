"""Independent Blender-only figures. No Vigil mesh or measurements imported."""
import bpy,sys,math
from pathlib import Path
root=Path(sys.argv[sys.argv.index('--')+1]).resolve()
def part(name,color):
    o=bpy.context.object
    o.name=name
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    if '--clay' not in sys.argv:
        m.use_nodes=True
        m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*color,1)
    o.data.materials.append(m)
    for p in o.data.polygons:p.use_smooth=True
    return o
def oval(name,c,x,y,h,w,d,r):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=14,location=(x,y,h))
    o=part(name,c)
    o.scale=(w,d,r)
def loft(name,c,rs):
    vs=[];fs=[]
    for j,(h,x,w,d) in enumerate(rs):
        for i in range(32):
            a=math.tau*i/32
            vs.append((x+w*math.cos(a),d*math.sin(a),h))
            if j:
                k=(j-1)*32+i;l=(j-1)*32+(i+1)%32
                fs.extend([(k,k+32,l),(l,k+32,l+32)])
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vs,[],fs)
    o=bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active=o
    part(name,c)
for i in range(12):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kind=i//4;j=i%4
    w=[.183,.221,.198,.207][j]
    tone=[(.6,.31,.2),(.26,.11,.065),(.77,.49,.34),(.42,.22,.14)][j]
    fabric=[(.045,.23,.38),(.59,.086,.058),(.18,.34,.17),(.35,.18,.44)][(j+kind)%4]
    if '--variant64' in sys.argv:
        # Reserve distinct proportions and colour combinations for regression tests.
        w=[.201,.182,.216,.194][j]
        fabric=[(.58,.45,.23),(.14,.12,.38),(.11,.34,.32),(.48,.12,.2)][(j+2*kind)%4]
        tone=[(.22,.108,.071),(.67,.42,.29),(.46,.25,.145),(.81,.57,.38)][j]
    hair=(.038,.022,.016);dark=(.04,.055,.08);light=(.73,.66,.51)
    oval('head',tone,0,0,1.673,.093+j*.003,.106,.13)
    oval('hair',hair,0,.022,1.736,.103+j*.003,.105,.092)
    oval('nose',tone,0,-.103,1.656,.014,.021,.023)
    oval('mouth',(.32,.067,.043),0,-.099,1.618,.031,.005,.005)
    oval('neck',tone,0,0,1.535,.052,.055,.12)
    loft('shirt',fabric,[(1.54,0,.075,.077),(1.477,0,w,.117),(1.36,0,w,.132),(1.15,0,w*.85,.113),(.92,0,w,.12)])
    if kind==0:
        loft('overskirt',fabric,[(1.14,0,w*.92,.119),(.88,0,w+.02,.14),(.18,0,w+.08,.19)])
        loft('belt',dark,[(1.19,0,w,.132),(1.12,0,w,.135)])
    if kind==2:
        loft('coat',fabric,[(1.28,0,w,.134),(.79,0,w+.025,.151)])
        for h in [1.39,1.27,1.15,1.03,.91]:oval('button',light,0,-.134,h,.012,.012,.012)
    for s in [-1,1]:
        oval('eye',hair,s*.039,-.098,1.69,.014,.006,.007)
        oval('ear',tone,s*.097,0,1.67,.015,.024,.035)
        if j==2:oval('locks',hair,s*.086,.044,1.578,.041,.063,.185)
        if kind==0:
            strip=oval('lapel',light,s*.074,-.119,1.358,.021,.009,.165)
            bpy.context.object.rotation_euler.y=-s*.28
        x=s*(w+.018)
        u=s*(w+.086+j*.012)
        if '--variant64' in sys.argv:
            u+=s*(.026-.012*j)+.017
            if j in (0,3):
                oval('side_lock',hair,s*.086,-.036,1.572,.033,.042,.14)
        e=(u+x)*.5
        loft('arm',tone,[(1.422,x,.05,.055),(1.19,e,.044,.051),(.966,u,.024,.028)])
        loft('sleeve',fabric,[(1.487,x*.83,.022,.047),(1.422,x,.068,.079),(1.31 if "--variant64" not in sys.argv else 1.345-.027*j,e*.96,.057,.063)]+
            ([(1.15,e,.058,.055),(.965 if j!=3 else .88,u,.035 if j!=3 else .061,.048)] if kind!=1 else []))
        oval('palm',tone,u,0,.927,.036,.024,.06)
        for k in range(4):
            oval('finger',tone,u+(k-1.5)*.017,-.003,.861+.007*abs(k-1),.0076,.011,.044-.004*abs(k-1))
        oval('thumb',tone,u-s*.033,-.012,.909,.012,.015,.034)
        x=s*(.092+.006*j)
        loft('trouser',dark,[(1,x,.095,.101),(.73,x,.083,.09),(.53,x,.064,.071),(.32,x,.068,.072),(.065,x,.047,.05)])
        oval('shoe',hair,x,-.045,.062,.061,.128,.061)
    d=root/f'{i:02d}'
    d.mkdir(parents=True,exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(d/'model.glb'),export_format='GLB')
