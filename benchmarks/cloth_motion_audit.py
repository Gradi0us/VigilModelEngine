"""Blender headless audit of skinned triangles, sampled on the native GLB clip keys."""
import sys, json, struct, itertools
from pathlib import Path
from mathutils import Matrix, Quaternion
from mathutils.bvhtree import BVHTree
import numpy as np

def audit(path, step):
    if step<=0 or step>40:raise ValueError('Step must be in (0, 40]')
    if '--hair' in sys.argv and '--sleeves' in sys.argv:raise ValueError('Choose one audit mode')
    hair = '--hair' in sys.argv
    sleeves = '--sleeves' in sys.argv
    data = Path(path).read_bytes()
    length = struct.unpack_from('<I',data,12)[0]
    g = json.loads(data[20:20+length])
    nodes = g['nodes']
    def arr(i):
        a = g['accessors'][i]
        v = g['bufferViews'][a['bufferView']]
        dtype = {5126:'<f4',5125:'<u4',5123:'<u2',5121:'u1'}[a['componentType']]
        return np.frombuffer(data,dtype,a['count']*dict(SCALAR=1,VEC3=3,VEC4=4,MAT4=16)[a['type']],
            offset=28+length+v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(a['count'],-1)
    parts = {}
    for node in nodes:
        n = node.get('name','')
        if sleeves:
            if not n.startswith(('sleeve_','jacket_front_','body_torso','jacket_back_','robe_inner_tunic','jacket_torso','waist_sash')): continue
        elif hair:
            if not n.startswith(('hair_back_lock_','hair_ponytail','jacket_back_','robe_yoke','body_torso','waist_sash','outer_robe_panel_','robe_lining_','robe_inner_skirt','robe_inner_tunic','jacket_torso')): continue
        elif not n.startswith(('robe_inner_skirt','robe_apron','robe_lining_','outer_robe_panel_','body_leg_','boot_')): continue
        mesh = g['meshes'][node['mesh']]['primitives'][0]
        a = mesh['attributes']
        p = arr(a['POSITION'])
        skin = g['skins'][node['skin']]
        inv = arr(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
        parts[n] = (np.column_stack((p,np.ones(len(p),dtype=np.float32))), arr(a['JOINTS_0']),arr(a['WEIGHTS_0']),
                    skin['joints'],inv,arr(mesh['indices']).reshape(-1,3).tolist())
    parents = {c:i for i,n in enumerate(nodes) for c in n.get('children',[])}
    def frame(values):
        cache = {}
        def world(i):
            if i not in cache:
                v = nodes[i] | values.get(i,{})
                x,y,z,w = v.get('rotation',(0,0,0,1))
                local = Matrix.LocRotScale(v.get('translation',(0,0,0)),Quaternion((w,x,y,z)),v.get('scale',(1,1,1)))
                cache[i] = world(parents[i]) @ local if i in parents else local
            return cache[i]
        transforms = {}
        trees = {}
        for n,(pos,joints,weights,ids,inv,faces) in parts.items():
            key=tuple(ids)
            if key not in transforms:
                transforms[key]=np.array([world(i) for i in ids],dtype=np.float32) @ inv
            matrices=transforms[key]
            xyz=sum(np.einsum('ijk,ik->ij',matrices[joints[:,k],:3],pos)*weights[:,k,None] for k in range(4))
            assert np.isfinite(xyz).all()
            trees[n]=BVHTree.FromPolygons(xyz.tolist(),faces,all_triangles=True)
        totals = [0,0]
        for x,y in itertools.combinations(trees,2):
            a,b = [n.startswith(('body_leg','boot')) for n in (x,y)]
            if hair or sleeves:
                prefix='sleeve_' if sleeves else 'hair_'
                if x.startswith(prefix)==y.startswith(prefix):continue
                a,b = [n.startswith('body_') for n in (x,y)]
            elif a and b: continue
            size=len(trees[x].overlap(trees[y]))
            totals[int(a or b)] += size
        return totals
    if not any(n.startswith('sleeve_' if sleeves else 'hair_' if hair else 'robe_inner_skirt') for n in parts):
        print(path, 'missing geometry for selected audit, skipped')
        return
    print(path, 'rest',frame({}),flush=True)
    for clip in g['animations']:
        if clip['name'] not in ('Walk_Cycle','Run_Cycle','Climb_Cycle','Squat_Test','Jump_Cycle'): continue
        rows=[]
        for k in np.arange(0,40,step):
            pose={}
            for channel in clip['channels']:
                if channel['target']['path']=='weights':continue
                sm=clip['samplers'][channel['sampler']]
                keys=arr(sm['input'])[:,0]
                at=k*keys[-1]/40
                k0=min(len(keys)-2,max(0,int(np.searchsorted(keys,at,'right'))-1))
                t=float((at-keys[k0])/(keys[k0+1]-keys[k0]))
                a,b=arr(sm['output'])[k0:k0+2]
                if t and channel['target']['path']=='rotation':
                    q=Quaternion((a[3],*a[:3])).slerp(Quaternion((b[3],*b[:3])),t)
                    value=[q.x,q.y,q.z,q.w]
                else:
                    value=(a+(b-a)*t).tolist()
                pose.setdefault(channel['target']['node'],{})[channel['target']['path']]=value
            rows.append(frame(pose))
        print(clip['name'],len(rows),'samples, sum',np.sum(rows,axis=0).tolist(),flush=True)
if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    for path in args[1:]:
        if path not in ('--hair','--sleeves'): audit(path,float(args[0]))
