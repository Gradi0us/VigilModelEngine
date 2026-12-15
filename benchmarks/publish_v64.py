"""Publish the private V6.4 viewer locally, keeping comparison renders off GitHub."""
from pathlib import Path
from shutil import copyfile
from score64 import root, old, read, validate, refs

dist=Path('apps/web-studio/dist')
for d in (root/'local').iterdir():
    if not (d/'model.glb').exists():continue
    validate(d,'6.4')
    copyfile(d/'model.glb',dist/f'v64-{d.name}.glb')
    copyfile(old/'local'/d.name/'model.glb',dist/f'v63-{d.name}.glb')
    copyfile(dist/f'v63-{d.name}.png',dist/f'v64-{d.name}.png')
viewer=Path('benchmarks/view-v63.html').read_text(encoding='utf8')
viewer=viewer.replace('6.3','6.4').replace('6.2','6.3').replace('v63-','v64-').replace('v62-','v63-')
viewer=viewer.replace('tripo63/index.html','tripo64/index.html')
(dist/'v64.html').write_text(viewer,encoding='utf8')
page=dist/'tripo64'
page.mkdir(exist_ok=True)
groups=[('stance',old/'F','Tripo'),('color',old/'color63','Blender'),('reserve',root/'reserve63','Blender · mới')]
rows=[]
options=[]
for key,prior,title in groups:
    newer=read(root/key/'comparison.json')
    older=read(prior/'comparison.json')
    def row(name,a,b):
        return f'<tr><td>{name}</td><td>{100*a:.2f}</td><td>{100*b:.2f}</td><td>{100*(b-a):+.2f}</td></tr>'
    rows.append(row(title,older['average']['index'],newer['average']['index']))
    for name,entry in newer['results'].items():
        token=f'{key}-{name}'
        a=older['results'][name]['index']
        b=entry['index']
        options.append(f'<option value="{token}">{title} · {name} ({100*a:.2f} → {100*b:.2f})</option>')
        for i,d in enumerate([refs[key]/name,prior/name,root/key/name]):
            for angle in [0,90,180,270]:
                copyfile(d/f'{angle}.png',page/f'{token}-{i}-{angle}.png')
copyfile('docs/benchmarks/v6.4-scores.png',page/'scores.png')
html="""<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vigil Engine · V6.4</title><style>body{font:17px/1.55 system-ui;background:#101518;color:#edf3ee;margin:4vw auto;padding:0 4vw;max-width:1050px}
a,h1,strong{color:#61dec4}table{width:100%;font-variant-numeric:tabular-nums}td,th{padding:8px;text-align:right;border-bottom:1px solid #344448}td:first-child,th:first-child{text-align:left}
select{max-width:100%;background:#192326;color:inherit;font:inherit;padding:8px;border:1px solid #497168;border-radius:6px;margin:12px 4px}
main{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;text-align:center;background:#202a30}img{width:100%;display:block}</style>
<a href="../v64.html?compare=1">Mở cặp model 3D</a><h1>Vigil Engine · V6.4</h1>
<p>400.000 tam giác · 53 xương · 4 góc render. Tripo dùng hồ sơ Gemma đã lưu và V3 Mono Large. Mẫu Blender dùng nhánh dựng trực tiếp từ PNG trong suốt.</p>
<table><tr><th>Bộ mẫu</th><th>V6.3</th><th>V6.4</th><th>Thay đổi</th></tr>ROWS</table>
<select aria-label="Mẫu" id="model">OPTIONS</select><select aria-label="Góc" id="angle"><option value="0">Trước</option><option value="90">Phải</option><option value="180">Sau</option><option value="270">Trái</option></select>
<main></main><p>Điểm tái dựng gồm bề mặt 35%, đường bao 35% và màu 30%. 12 biến thể mới dùng chung cách dựng Blender với bộ trước.</p><img src="scores.png" alt="Biểu đồ điểm theo phiên bản">
<script>function show(){document.querySelector('main').innerHTML=['Tham chiếu','V6.3','V6.4'].map((label,i)=>'<div>'+label+'<img alt="'+label+'" src="'+document.querySelector('#model').value+'-'+i+'-'+document.querySelector('#angle').value+'.png"></div>').join('')}document.onchange=show;show()</script></html>"""
(page/'index.html').write_text(html.replace('ROWS',''.join(rows)).replace('OPTIONS',''.join(options)),encoding='utf8')
