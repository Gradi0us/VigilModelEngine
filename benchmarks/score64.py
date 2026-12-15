"""Frozen V6 scoring, new garment variants and actual GLB integrity checks."""
from pathlib import Path
import hashlib
import json
import struct
import sys
from statistics import mean
from score63 import base, groups, metric, compare

root=base/'v6.4'
old=base/'v6.3'
refs={'stance':base/'v6.1/compare/posed','F':base/'v6.1/compare/posed','color':old/'colorTruth',
      'reserve':root/'reserveTruth','reserve63':root/'reserveTruth'}


def read(path):
    return json.loads(path.read_text(encoding='utf8'))


def validate(folder, version):
    meta=read(folder/'meta.json')
    assert meta['fit']['version']==version and meta['triangles']==400000 and meta['boneCount']==53
    with (folder/'model.glb').open('rb') as f:
        f.seek(12)
        length=struct.unpack('<I',f.read(4))[0]
        f.seek(20)
        doc=json.loads(f.read(length))
    clip=next(a for a in doc['animations'] if a['name']=='Hand_Grip')
    if version=='6.4':
        assert sum(c['target']['path']=='weights' for c in clip['channels'])==2
    return meta


def evaluate(stage):
    target=root/stage
    names=['learner','man','player','woman'] if stage in ('F','stance') else [f'{i:02d}' for i in range(12)]
    if stage.startswith('reserve'):
        hashes=(root/'reserve.lock').read_text().lower().splitlines()
        assert hashes==[hashlib.sha256((refs[stage]/n/'0.png').read_bytes()).hexdigest() for n in names]
    results={}
    for name in names:
        ref,d=refs[stage]/name,target/name
        meta=validate(d,'6.3' if stage=='reserve63' else '6.4')
        image=ref/('input.png' if stage in ('F','stance') else '0.png')
        assert meta['digest']==hashlib.sha256(image.read_bytes()).hexdigest()
        for file in ['0.png','90.png','180.png','270.png','surface.npy']:
            assert (d/file).stat().st_mtime>=(d/'model.glb').stat().st_mtime
        s=compare(ref,d)
        s['head'],s['hands'],s['rear']=map(metric,groups(ref),groups(d))
        s['frontColor']=s['views'][0]['color']
        s['rearColor']=s['views'][180]['color']
        s['seconds']=meta['seconds']
        s['gripPassed']=meta['grip']['passed']
        results[name]=s
    avg={k:mean(v[k] for v in results.values()) for k in s if k!='views'}
    (target/'comparison.json').write_text(json.dumps(dict(results=results,average=avg),indent=2))
    print(stage,{k:round(v*100,2) for k,v in avg.items() if k!='seconds'})


def publish():
    folder=Path('docs/benchmarks')
    chart=folder/'tripo4.json'
    history=read(chart)
    current=read(root/'stance/comparison.json')['results']
    history['6.4']={n:{k:v[k] for k in ('surface','color','iou','index')} for n,v in current.items()}
    chart.write_text(json.dumps(history,indent=2)+'\n')
    runs={}
    for label,path in [('F63',old/'F'),('color62',old/'color62'),('color63',old/'color63')]+[(k,root/k) for k in refs]:
        data=read(path/'comparison.json')
        runs[label]={'average':{k:round(v*100,5) for k,v in data['average'].items() if k!='seconds'},
                     'index':{n:round(s['index']*100,5) for n,s in data['results'].items()}}
    runs['hashes']=(root/'reserve.lock').read_text().splitlines()
    grip=read(root/'local/hand-motion.json')
    paths=[root/stage/name for stage in ('local','stance') for name in
           (grip.keys() if stage=='local' else current.keys())]
    qa=[read(p/'qa/geometry.json') for p in paths]
    entries=[read(p) for stage in ('local','stance','color','reserve')
             for p in (root/stage).glob('*/meta.json')]
    assert len(entries)==32
    runs['quality']={
        'gripPassed':sum(m['grip']['passed'] for m in entries),
        'maxEstimatedStretch':max(m['grip']['peakStretch'] for m in entries),
        'walkFrames':sum(len(d['frames']) for d in qa),
        'walkMaxStretch':max(d['maxStretch'] for d in qa),
        'walkAboveTwo':sum(d['overDouble'] for d in qa),
        'gripMaxStretch':max(frame[1] for d in qa for frame in d['grip']),
        'liningProbes':sum(d['gapSamples'] for d in qa),
        'belowLining':sum(d['belowLining'] for d in qa),
        'handVolumePercent':100*mean(x for frames in grip.values() for x in frames[-2]['volume']),
        'nailTravelMm':mean(frames[-2]['meanTravelMm'] for frames in grip.values()),
    }
    (folder/'v6.4-runs.json').write_text(json.dumps(runs,indent=2)+'\n')


if __name__=='__main__':
    for stage in sys.argv[1:]:
        if stage=='publish':publish()
        else:evaluate(stage)
