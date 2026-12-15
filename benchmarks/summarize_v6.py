from pathlib import Path
import sys
import json
r=Path(sys.argv[1])
# Retain the last successful rerun of a fixture while recording failed attempts separately.
runs=[(p.name,x) for p in sorted(r.glob('validation*.json'),key=lambda p:p.stat().st_mtime) for x in json.loads(p.read_text())]
rows={x['name']:x for _,x in runs if not x.get('error')}
assert len(rows)==20 and sum(x['heldOut'] for x in rows.values())==8
assert all(x['triangles']==x['budget'] and x['bones']==53 and x['hands']==2 and x['grip']<2 for x in rows.values())
summary={'primary':[],'additional':list(rows.values()),'failedAttempts':[x for _,x in runs if x.get('error')]}
for p in r.glob('*/meta.json'):
 d=p.parent
 def get(n):return json.loads((d/n).read_text(encoding='utf8'))
 m=get('meta.json');qa=get('qa/geometry.json');g=get('gemma.json')
 summary['primary'].append(dict(name=d.name,triangles=m['triangles'],rig=m['boneCount'],gemma=len(g['zones']),extraScanSeconds=g['refineSeconds'],handSources=m['hands'],allocation=m['budget']['actual'],maxGrip=max(v[1] for v in qa['grip']),maxWalk=qa['maxStretch'],anatomy=get('hands.json')['hands'],panelSamples=qa['gapSamples'],below=qa['belowLining'],iou=get('scores.json')['scores']['16']['body']['iou']))
(r/'results.json').write_text(json.dumps(summary,indent=2))
print('passed',len(rows),len(summary['primary']),max(x['grip'] for x in rows.values()))
