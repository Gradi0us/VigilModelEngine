"""Publish local QA pages after npm run build. Run from repository root."""
from pathlib import Path
from shutil import copyfile
import json
root=Path('services/engine-api/workspace/exports')
dist=Path('apps/web-studio/dist')
src=root/'v6.1'
ref=src/'compare'
def copy(source,dest):
    target=dist/dest
    target.parent.mkdir(exist_ok=True,parents=True)
    copyfile(source,target)
for p in ['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/controls/OrbitControls.js','examples/jsm/utils/BufferGeometryUtils.js']:
    copy(Path('node_modules/three')/p,p)
for page in ['v6','v61']:
    copy(f'benchmarks/view-{page}.html',page+'.html')
for n in ['original','scholar','lady','traveler']:
    copy(root/'v6.0'/n/'model.glb',n+'.glb')
    copy(src/n/'model.glb',f'v61-{n}.glb')
    copy(src/n/'high.png',f'v61-{n}.png')
if not (ref/'comparison.json').exists():quit()
data=json.loads((ref/'comparison.json').read_text())
copy(ref/'comparison.json','tripo61/comparison.json')
page="""<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vigil • Đối chiếu Tripo</title>
<style>body{background:#101517;color:#dce4e4;font:16px/1.5 system-ui;max-width:990px;margin:auto;padding:3vw}a,strong,h2{color:#94e4ca}p{max-width:78ch}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{padding:7px;text-align:right;border-bottom:1px solid #3b4649}td:first-child,th:first-child{text-align:left}article{display:grid;grid-template-columns:repeat(3,1fr);text-align:center;background:#273034;border-radius:8px;overflow:hidden}img{width:100%;display:block}nav{position:sticky;top:0;background:#101517;padding:10px 0}button{font:inherit;border:none;background:#29383b;color:inherit;padding:7px 10px;cursor:pointer}button.on{background:#94e4ca;color:#101517}@media(max-width:600px){body{font-size:13px}td,th{padding:4px}}</style>
<a href="../v61.html?compare=1">← Xoay model V6.0 và V6.1</a><h1>Độ khớp với 4 mẫu Tripo</h1>
<p>Mỗi lần dựng chỉ nhận một ảnh chính diện có nền trong suốt, không dùng Gemma. Điểm đo khả năng tái dựng các GLB này trên thang 100. Điểm không thể hiện phần trăm chất lượng thẩm mỹ của Tripo.</p>"""
def table(rows):
    global page
    page+='<table><tr><th>Chỉ số</th><th>V6.0</th><th>V6.1</th><th>Thay đổi</th></tr>'
    for title,pair,k in rows:
        a,b=[100*pair[v][k] for v in ['old','new']]
        page+=f'<tr><td>{title}</td><td>{a:.2f}</td><td>{b:.2f}</td><td>{b-a:+.2f}</td></tr>'
    page+='</table>'
table([(t,data['average'],k) for t,k in [('Tổng','index'),('Bề mặt 3D · 35%','surface'),('Đường bao · 35%','iou'),('Màu · 30%','color')]])
page+='<p>F1 bề mặt trong khoảng 1,5% chiều cao, IoU đường bao và tỷ lệ pixel có ΔE76 ≤ 18 ở vùng giao nhau. Lấy trung bình bốn góc cho ảnh, tám hướng lấy mẫu cho 3D. Bộ mẫu nhỏ và đã dùng để cải tiến thuật toán.</p><nav>'+''.join(f'<button data-angle="{a}">{t}</button> ' for a,t in zip([0,90,180,270],['Trước','Phải','Sau','Trái']))+'</nav>'
for n,pair in data['results'].items():
    page+=f'<h2>{n.title()}</h2><article>'
    for v,label in zip(['posed','old','new'],['Tripo','V6.0','V6.1']):
        for a in [0,90,180,270]:
            copy(ref/v/n/f'{a}.png',f'tripo61/{n}-{v}-{a}.png')
        page+=f'<div>{label}<img alt="{label} {n}" data-key="{n}-{v}"></div>'
    page+='</article>'
    table([(t,pair,k) for t,k in [('Tổng','index'),('Bề mặt','surface'),('Đường bao','iou'),('Màu','color')]])
page+="""<p>Learner từ <a href="https://github.com/SkylarWJY/muse-infinity-openai-build-week/blob/main/docs/PROVENANCE.md">MUSE, SkylarWJY và cộng sự</a>. Man, Player, Woman từ <a href="https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md">iamlukethedev và cộng sự</a> theo <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Đã chỉnh tư thế, render lại và tái dựng. <a href="comparison.json">Số liệu chi tiết</a></p>
<script>const buttons=document.querySelectorAll('button');for(const b of buttons)b.onclick=()=>{for(const x of buttons)x.classList.toggle('on',x===b);for(const img of document.images)img.src=img.dataset.key+'-'+b.dataset.angle+'.png'};buttons[0].click()</script></html>"""
(dist/'tripo61/index.html').write_text(page,encoding='utf8')
