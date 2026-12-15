"""Package Blender renders, reference images, and QA for local review."""
import json, sys, shutil, zipfile
from pathlib import Path
root=Path(sys.argv[1]).resolve()
page="""<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vigil • Nghiên cứu trang phục</title>
<style>
*{box-sizing:border-box}body{background:#101416;color:#ebeae6;font:15px/1.5 system-ui;margin:0}main{max-width:1360px;padding:26px 3vw;margin:auto}
nav,header,footer{display:flex;align-items:center;gap:16px;flex-wrap:wrap}nav{justify-content:space-between;border-bottom:1px solid #394044;padding-bottom:16px}
b,a{color:#9fe1c9;text-decoration:none}a:hover{text-decoration:underline}h1{font-size:clamp(22px,3vw,36px);margin:0 auto 0 0;font-weight:500}
.grid,.zoom{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}.zoom{grid-template-columns:repeat(4,1fr);margin-top:8px}
figure{margin:0;background:radial-gradient(ellipse,#465154,#20272a);overflow:hidden;border-radius:6px}img{display:block;width:100%;height:auto;aspect-ratio:2/3;object-fit:contain}.zoom img{height:auto;aspect-ratio:1}
figcaption{padding:7px 10px;background:#20282a;color:#c9d2cf;font-size:13px}section{padding:24px 0 32px;border-bottom:1px solid #394044}
p,footer{color:#adbcb9}footer{margin:15px 0;font-size:13px}small{font-size:12px;letter-spacing:2px;color:#a6bab5}
@media(max-width:760px){.grid,.zoom{grid-template-columns:repeat(2,1fr)}img{height:auto}nav{gap:8px}}
</style><main><nav><b>VIGIL　 /　 V5.8</b><a href="#original">Ảnh gốc</a><a href="#scholar">Thư sinh</a><a href="#lady">Áo đỏ</a><a href="#traveler">Lữ khách</a><small>BLENDER　5.3</small></nav>"""
files=[]
def read(p):return json.loads(p.read_text(encoding='utf8'))
for name,title in [('original','Kiếm khách áo trắng'),('scholar','Thư sinh'),('lady','Áo đỏ'),('traveler','Lữ khách')]:
 d=root/name
 prev=root.parent/'v5.7'/name
 meta=read(d/'meta.json')
 g=read(d/'gemma.json')
 qa=read(d/'qa/geometry.json')
 assert len(g['zones'])==9 and len(meta['hands'])==2 and len([p for p in meta['parts'] if p.startswith('finger_')])==10
 assert qa['overDouble']==0 and qa['bones']==23
 def score(folder): return read(folder/'scores.json')['scores']['16']['body']['iou']*100
 count=sum(h['source']=='landmarks' for h in meta['hands'])
 src=next(p.name for p in d.glob('input.*'))
 for view in ['front','back']:shutil.copyfile(prev/(view+'.png'),d/('old-'+view+'.png'))
 page+=f"""<section id="{name}"><header><h1>{title}</h1><a download href="{name}/model.glb">Tải GLB ↓</a><a download href="{name}/gemma.json">Hồ sơ Gemma ↓</a></header>
 <p>{meta['triangles']:,} tam giác　·　9 vùng ảnh　·　{count}/2 tay có 21 mốc　·　{2-count}/2 tay ước lượng theo Gemma</p>"""
 for cls,views in [('grid',[(src,'Tham chiếu'),('old-front.png','V5.7 · Trước'),('front.png','V5.8 · Trước'),('side.png','Nghiêng 45°'),('profile.png','Ngang 90°'),('back.png','Lưng 180°')]),('zoom',[('face.png','Khuôn mặt'),('robe.png','Nẹp và vạt áo'),('hand.png','Bàn tay'),('quarter.png','Góc sau 135°')])]:
  page+=f'<div class="{cls}">'
  for filename,label in views:
   files.append(d/filename)
   page+=f'<figure><a href="{name}/{filename}"><img src="{name}/{filename}" alt="{label}"></a><figcaption>{label}</figcaption></figure>'
  page+='</div>'
 page+=f"""<footer>IoU đường bao trước {score(prev):.2f}% → {score(d):.2f}%　·　{len(qa['frames'])} khung hình đi bộ <a href="{name}/old-back.png">Lưng V5.7</a><a href="{name}/high.png">Tách nền</a><a href="{name}/qa/geometry.json">Kiểm tra lưới</a></footer></section>"""
 files.extend(d/path for path in ['old-back.png','high.png','gemma.json','qa/geometry.json','model.glb','scores.json','meta.json'])
page+="""<p>IoU chỉ đo đường bao từ phía trước theo mặt nạ tự động. V5.8 dùng ngân sách 120.000 tam giác. Phần khuất được suy diễn từ ảnh trước. Các ngón cùng chuyển động theo xương bàn tay.</p></main></html>"""
(root/'index.html').write_text(page,encoding='utf8')
with zipfile.ZipFile(root/'Vigil-V5.8-review.zip','w',zipfile.ZIP_DEFLATED,compresslevel=2) as z:
 for p in files+[root/'index.html']:z.write(p,p.relative_to(root))
