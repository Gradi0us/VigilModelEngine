"""Publish V6.3 comparison and measured checklist. Run after publish_v61.py and publish_v62.py."""
from pathlib import Path
from shutil import copyfile
import json
base=Path('services/engine-api/workspace/exports')
root=base/'v6.3'
dist=Path('apps/web-studio/dist')
page=dist/'tripo63'
page.mkdir(exist_ok=True)
def read(p):return json.loads(p.read_text(encoding='utf8'))
def pct(x):return f'{x*100:.2f}'.replace('.',',')
def delta(x):return f'{x*100:+.2f}'.replace('.',',')
def table(labels,rows):
    return '<table><tr>'+''.join(f'<th>{h}</th>' for h in labels)+'</tr>'+''.join('<tr>'+''.join(f'<td>{x}</td>' for x in row)+'</tr>' for row in rows)+'</table>'
def options(id,items):
    return '<select aria-label="'+id+'" id="'+id+'">'+''.join(f'<option value="{v}">{t}</option>' for v,t in items.items())+'</select>'
def photos(dest,paths,views):
    for j,path in enumerate(paths):
        for v in views:copyfile(path/f'{v}.png',page/f'{dest}-{j}-{v}.png')
stages={'R1':'V6.2','A':'A · Ngón tay','B':'B · Mặt','C':'C · Thân và vải','D':'D · Tay và hoa văn','F':'V6.3 · Đã lọc'}
scores={s:read(root/s/'comparison.json') for s in [*stages,'R2','noai','E','hold62','hold63','color62','color63','checked'] if (root/s/'comparison.json').exists()}
angles={0:'Trước',90:'Phải',180:'Sau',270:'Trái'}
names={n:n.title() for n in ['player','man','learner','woman']}
for name in names:
    photos(name,[base/'v6.1/compare/posed'/name,base/'v6.2/verified/release'/name]+[root/k/name for k in list(stages)[1:]],angles)
local={'original':'Áo trắng','traveler':'Lữ khách','lady':'Áo đỏ','scholar':'Thư sinh'}
views={'face':'Mặt','hand':'Tay','robe':'Vải','front':'Trước','back':'Lưng','profile':'Ngang'}
clay={'clayFace':'0°','clayLeft':'−45°','clayRight':'+45°','claySide':'+90°','clayOther':'−90°'}
qa={}
for n in local:
    d=root/'local'/n
    m=read(d/'meta.json')
    g=read(d/'qa/geometry.json')
    assert m['triangles']==400000 and g['bones']==53 and len(g['frames'])==43
    assert g['overDouble']==0 and all(row[3]==0 for row in g['grip'])
    qa[n]=dict(grip=m['grip'],handFit=m['hands'],face=m['relief'],belt=read(d/'belt.json'),peak=g['maxStretch'],iou=read(d/'scores.json')['scores']['16']['body']['iou'])
    photos(n,[base/'v6.2/verified/local'/n,d],views)
    photos(n,[d],clay)
    copyfile(d/'model.glb',dist/f'v63-{n}.glb')
    copyfile(base/'v6.1'/n/'high.png',dist/f'v63-{n}.png')
copyfile('benchmarks/view-v63.html',dist/'v63.html')
(page/'data.json').write_text(json.dumps(dict(scores=scores,quality=qa),indent=2),encoding='utf8')
def row(s):
    return [pct(scores[s]['average'][k]) for k in ['surface','iou','color','index']]
previous=scores['R1']['average']['index']
rows=[]
for k,title in stages.items():
    current=scores[k]['average']['index']
    rows.append([title,*row(k),delta(current-previous) if k!='R1' else '—'])
    previous=current
html="""<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vigil Engine 6.3 · Kiểm tra từng bước</title>
<link rel="stylesheet" href="../fonts/local.css">
<style>body{margin:auto;max-width:1040px;padding:3vw;background:#0b0d0f;color:#eceeee;font:17px/1.55 'IBM Plex Sans',sans-serif}a,h1,strong{color:#67d8c6}h1{font-size:clamp(23px,4vw,39px);margin-bottom:4px}h2{margin:34px 0 8px}p{color:#bacac9;max-width:84ch}table{border-collapse:collapse;width:100%}td,th{padding:8px 4px;text-align:right;border-bottom:1px solid #354346}td{font:15px 'JetBrains Mono',monospace}td:first-child,th:first-child{font-family:'IBM Plex Sans',sans-serif;text-align:left}th{color:#9fc1bb}tr:last-child{color:#72e3c6}figure{margin:0;text-align:center;background:#252e32;flex:1;min-width:0}img{width:100%;display:block}section{display:flex;gap:2px}nav{position:sticky;top:0;background:#101618;display:flex;gap:6px;flex-wrap:wrap;padding:10px 0}select{background:#1d292a;color:white;border:1px solid #607976;font:inherit;border-radius:5px;padding:6px}small{color:#98b7b4}#clay{max-width:390px;margin:auto}@media(max-width:650px){body{font-size:13px}th,td{font-size:10px;padding:6px 1px}td:first-child{max-width:78px}}</style>
<a href="../v63.html?compare=1">Xoay V6.2 và V6.3 cùng góc ↗</a>
<h1>Vigil Engine · 79,93 / 100</h1><p>+4,75 điểm so với V6.2 trên bốn mẫu Tripo. Điểm đo tái dựng một ảnh trên bộ phát triển. Mục tiêu dài hạn là trên 90.</p>
<img src="../v63-scores.png" alt="So sánh điểm từ V6.0 đến V6.3">
<h2>Checklist từng bước</h2>"""+table(['Bước','F1 3D','IoU','Màu','Tổng','Δ bước'],rows)+"""
<p>A · Chỉnh đốt ngón, hướng gập và giới hạn từng khớp.<br>B · Khớp độ nổi trên các mốc mặt, giữ tọa độ ảnh.<br>C · Chỉnh tiết diện thân, thêm đường viền và roughness.<br>D · Căn lại chiều sâu cánh tay và thử lặp hoa văn.<br>V6.3 · Lọc bằng chứng yếu, giữ mốc tay khi lưới gặp lỗi.</p>
<small>F1 ở 1,5% chiều cao chiếm 35%, IoU đường bao 35%, màu ΔE76 ≤18 ở vùng giao 30%. Tính chênh lệch trước khi làm tròn.</small>
<h2>Tripo và Vigil</h2>"""+options('person',names)+options('step',{6:'V6.3',2:'A',3:'B',4:'C',5:'D'})+options('angle',angles)+'<section id="trial"></section>'
html+='<h2>Ảnh nội bộ</h2>'+options('local',local)+options('view',views)+'<section id="detail"></section><h2>Kiểm tra hình khối mặt V6.3</h2>'+options('side',clay)+'<section id="clay"></section>'
html+='<h2>Thử nghiệm ngoài bộ Tripo</h2><p>12 nhân vật Blender tham số. Cùng hình học được đo riêng với vật liệu xám và vật liệu màu. Không dùng Gemma trong hai lượt này.</p>'
examples={}
for prefix,t in [('hold','Xám'),('color','Màu')]:
    if any(prefix+k not in scores for k in ['62','63']):continue
    html+=table(['Bản','F1 3D','IoU','Màu','Tổng'],[[t+' V6.'+k[-1],*row(prefix+k)] for k in ['62','63']])
    for i in range(12):
        name=f'{i:02d}'
        examples[prefix+name]=t+' · '+['Nhiều lớp','Ngắn tay','Áo khoác'][i//4]+' '+str(i%4+1)
        photos(prefix+name,[root/('truth' if prefix=='hold' else 'colorTruth')/name,root/(prefix+'62')/name,root/(prefix+'63')/name],angles)
html+=options('fixture',examples)+options('direction',angles)+"""<section id="hold"></section>
<p><a href="data.json">Dữ liệu chi tiết</a> · <a href="../tripo62/index.html">V6.2</a></p>
<p>Nguồn chỉnh tư thế và render lại từ <a href="https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md">iamlukethedev và cộng sự</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) và <a href="https://github.com/SkylarWJY/muse-infinity-openai-build-week/blob/main/docs/PROVENANCE.md">MUSE, SkylarWJY và cộng sự</a>.</p>
<script>
const el=id=>document.getElementById(id),v=id=>el(id).value;
function group(target,model,choice,labels,ids){
 el(target).innerHTML=labels.map((label,i)=>{const url=v(model)+'-'+(ids?.[i]??i)+'-'+v(choice)+'.png';return '<figure>'+label+'<a href="'+url+'"><img alt="'+label+'" src="'+url+'"></a></figure>'}).join('');
}
function show(){
group('trial','person','angle',['Tripo','V6.2',el('step').selectedOptions[0].text],[0,1,v('step')]);
group('detail','local','view',['V6.2','V6.3']);group('clay','local','side',['Clay']);
group('hold','fixture','direction',['Blender','V6.2','V6.3'])}
document.onchange=show;show()
</script></html>"""
copyfile('docs/benchmarks/v6.3-scores.png',dist/'v63-scores.png')
(page/'index.html').write_text(html,encoding='utf8')
