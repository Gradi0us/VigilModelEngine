"""Build a local, portable review page for the person cutout benchmark."""
from pathlib import Path
import json
import sys
import shutil

root=Path(sys.argv[1])
labels={'original':'Trường bào trắng','scholar':'Thư sinh','lady':'Tay áo loe','traveler':'Áo ngắn và quần dài','city':'Phố đêm','mage':'Tay xòe','knight':'Ảnh mờ','anime':'Minh họa'}
html="""<!doctype html><html lang="vi"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vigil V5.7 · Tách nền người</title>
<style>
*{box-sizing:border-box}body{--surface:#334754;background:#101516;color:#ecede6;margin:auto;max-width:1140px;padding:18px;font:16px/1.5 system-ui}
h1,h2{font:normal 2.1em Georgia,serif;margin:.55em 0}h2{font-size:1.5em}a{color:#87e3cd}p{max-width:860px;color:#bfcdce}
nav{background:#101516;padding:12px 0;position:sticky;top:0;z-index:1;border-bottom:1px solid #637976;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
button{cursor:pointer;border:none;border-radius:5px;background:#344843;color:white;padding:9px}section{margin-bottom:32px;border-top:1px solid #314342;padding-top:6px}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}figure{margin:0;font-size:14px;text-align:center}
img{background:var(--surface);width:100%;height:min(55vh,490px);object-fit:contain;display:block;margin:7px 0}
@media(max-width:680px){body{padding:10px}img{height:58vw}figure{font-size:12px}h1{font-size:24px}nav{font-size:12px}}
</style>
<h1>Vigil V5.7 · Tách nền người</h1>
<p>Chọn màu nền để soi viền tóc, tay và chân. Bấm vào ảnh để xem kích thước đầy đủ. Hai bản PNG giữ kênh trong suốt. Bản nhẹ chạy trên trình duyệt, bản HD sử dụng BiRefNet cục bộ.</p>
<nav><button onclick="change('#151919')">Tối</button><button onclick="change('#ffffff')">Trắng</button><button onclick="change('#334754')">Xanh</button><button onclick="change('repeating-conic-gradient(#555 0 25%,#777 0 50%) 0 0/22px 22px')">Ô caro</button> <a href="#models">So sánh 3D</a> · <a href="studio.png">Giao diện</a></nav>
<script>function change(c){document.body.style.setProperty('--surface',c)}</script>
<div id="cuts">"""
def panel(src,label,download=False):
    link=f'<a href="{src}" download>Tải PNG</a>' if download else ''
    return f'<figure>{label}<a href="{src}"><img loading="lazy" src="{src}" alt="{label}"></a>{link}</figure>'

models=[]
for key,title in labels.items():
    d=root/key
    src=next(d.glob('input.*'))
    html+=f'<section><h2>{title}</h2><div class="grid">'+panel(f'{key}/{src.name}','Ảnh gốc')+panel(key+'/cutout.png','Tách nhẹ',True)+panel(key+'/high.png','Tách HD',True)+'</div></section>'
    if not (d/'model.glb').exists():continue
    original=key=='original'
    base=root.parent/('v5.6' if original else 'v5.6-ai/'+key)
    shutil.copyfile(base/('aligned.png' if original else 'front.png'),d/'previous.png')
    old=json.loads((base/('silhouette.json' if original else 'scores.json')).read_text())
    before=(old['results']['Xianxia-V56'] if original else old['scores']['16'])['body']['iou']
    after=json.loads((d/'scores.json').read_text())['scores']['16']['body']['iou']
    meta=json.loads((d/'meta.json').read_text())
    qa=json.loads((d/'qa/geometry.json').read_text())
    assert meta['matte']=='BiRefNet-lite' and qa['overDouble']==0 and len(qa['frames'])==43
    assert ('trouser_L' in meta['parts'])==(key=='traveler')
    models.append(f'<section><h2>{title}</h2><div class="grid">'+panel(key+'/high.png','Ảnh HD')+panel(key+'/previous.png',f'V5.6 · {before:.2%}')+panel(key+'/front.png',f'V5.7 · {after:.2%}')+panel(key+'/face.png','Khuôn mặt')+panel(key+'/side.png','Góc 45°')+panel(key+'/back.png','Mặt sau')+f'</div><a href="{key}/model.glb">Tải GLB</a> · <a href="{key}/gemma.json">Hồ sơ Gemma + HD</a> · <a href="{key}/qa/geometry.json">Kiểm tra chuyển động</a></section>')
html+='</div><h1 id="models">Bản dựng 3D trong Blender</h1><p>Tỷ lệ bên dưới là IoU đường bao chính diện so với mặt nạ tự động. Chỉ đối chiếu hai phiên bản trên cùng ảnh. Đây không phải điểm chất lượng tách nền hoặc nhận dạng khuôn mặt. Mặt sau và độ sâu được ước lượng.</p>'+''.join(models)+'</html>'
(root/'index.html').write_text(html,encoding='utf8')
