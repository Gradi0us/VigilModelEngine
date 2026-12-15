"""Audit frozen four-view renders and create a local comparison gallery."""
from score63 import compare, base, groups, metric
import json, shutil, statistics, hashlib, sys

motion = '--6510' in sys.argv
guarded = motion or '--659' in sys.argv
semantic = guarded or '--658' in sys.argv
reasoning = semantic or '--657' in sys.argv
layers = reasoning or '--656' in sys.argv
latest = layers or '--655' in sys.argv
version = '6.5.10' if motion else '6.5.9' if guarded else '6.5.8' if semantic else '6.5.7' if reasoning else '6.5.6' if layers else '6.5.5' if latest else '6.5-R2'

r = base.parent / 'audit65'
out = r / ('site/tripo6510' if motion else 'site/tripo659' if guarded else 'site/tripo658' if semantic else 'site/tripo657' if reasoning else 'site/tripo656' if layers else 'site/tripo655' if latest else 'site/rc2')
out.mkdir(exist_ok=True, parents=True)
report, chart = {}, {}
labels = ['Tripo', 'V6.4', 'Gemini', 'V6.5 RC1', 'V6.5 RC2', 'Gemini + ảnh tự sinh']
html = '<meta charset=utf-8><title>Vigil 6.5</title><style>body{background:#162127;color:white;font:16px system-ui;text-align:center}section{display:flex}div{flex:1}img{width:100%}</style><h1>Vigil Engine · V6.5 RC2</h1>'
if latest:
    labels.insert(5,'V6.5.5')
    if layers: labels.insert(6,'V6.5.6')
    if reasoning: labels.insert(7,'V6.5.7')
    if semantic: labels.insert(8,'V6.5.8')
    if guarded: labels.insert(9,'V6.5.9')
    if motion: labels.insert(10,'V6.5.10')
    html = html.replace('V6.5 RC2','V'+version)
for n in ['player','learner','man','woman']:
    ref = base/'v6.1/compare/posed'/n
    paths = [ref, base/'v6.4/stance'/n, r/'front'/n, r/'fixed'/n, r/'rc2'/n]
    if latest:
        paths.append(r/'tlast'/n)
    if layers:
        paths.append(r/'t656'/n)
    if reasoning:
        paths.append(r/'t657'/n)
    if semantic:
        paths.append(r/'t658'/n)
    if guarded:
        paths.append(r/'t659'/n)
    if motion:
        paths.append(r/'t6510'/n)
    current = len(paths)-1
    if n == 'player':
        paths.append(r/'multi'/n)
    shutil.copy(paths[current]/'model.glb',out/f'{n}.glb')
    html += f'<h2>{n.title()} · <a style="color:turquoise" href="{n}.glb" download>Tải GLB</a></h2>'
    for angle in [0,180,90,270]:
        html += f'<section>'
        for i,p in enumerate(paths):
            file = f'{n}-{i}-{angle}.png'
            shutil.copy(p/f'{angle}.png',out/file)
            html += f'<div>{labels[i]} · {angle}°<a href="{file}"><img loading="lazy" src="{file}"></a></div>'
        html += '</section>'
    for i,p in enumerate(paths[1:],1):
        m = json.loads((p/'meta.json').read_text(encoding='utf8'))
        assert m['triangles']==400000 and m['boneCount']==53
        assert m['digest']==hashlib.sha256((ref/'input.png').read_bytes()).hexdigest()
        d = compare(ref,p)
        scores = [d[k] for k in ['index','surface','iou','color']]
        scores += [d['views'][a]['color'] for a in [0,180]]
        scores.append(metric(groups(ref)[2],groups(p)[2]))
        if i==current:
            chart[n]={k:d[k] for k in ['surface','color','iou','index']}
        report.setdefault(labels[i],[]).append(scores)
        print(n,i,[round(float(x)*100,3) for x in scores])
for k,v in report.items():
    print(k,[round(statistics.mean(c)*100,4) for c in zip(*v)])
(out/'index.html').write_text(html,encoding='utf8')
history = base.parents[3]/'docs/benchmarks/tripo4.json'
data = json.loads(history.read_text())
data[version] = dict(sorted(chart.items()))
history.write_text(json.dumps(data,indent=2)+'\n')
