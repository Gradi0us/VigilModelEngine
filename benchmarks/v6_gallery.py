"""Package the high-detail comparison with the previous release, for offline use."""
import json,sys,shutil,zipfile
from pathlib import Path
root=Path(sys.argv[1]).resolve()
page="""<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vigil 6.0 • Phòng kiểm tra mô hình</title><style>
*{box-sizing:border-box}body{background:#101416;color:#e9eeeb;font:15px/1.5 system-ui;margin:0}main{max-width:1350px;margin:auto;padding:20px 3vw}a{color:#94e1c6;text-decoration:none}
nav,header,footer,.tools{display:flex;align-items:center;gap:18px;flex-wrap:wrap}
nav{padding:8px 0 18px;border-bottom:1px solid #394044}b{letter-spacing:2px;color:#a3e4d1}h1,b{margin:0 auto 0 0}h1{font-weight:500;font-size:28px}
section{padding:22px 0 38px;border-bottom:1px solid #394044}p,footer{color:#b1bdbc}
.grid,.detail{display:grid;gap:7px;grid-template-columns:repeat(5,1fr)}.detail{grid-template-columns:repeat(4,1fr);margin:10px 0}
figure{margin:0;overflow:hidden;border-radius:5px;background:radial-gradient(ellipse,#465154,#202529)}
img{width:100%;display:block;object-fit:contain;aspect-ratio:2/3}.detail img{aspect-ratio:1}
figcaption{background:#1e272a;color:#c5cfcd;padding:7px 10px;font-size:13px}
footer{font-size:13px;margin-top:15px}summary{cursor:pointer;color:#9cdac7;padding:12px 0}
.tools{background:#20292b;padding:12px;margin-top:6px;border-radius:6px}input{flex:1;accent-color:#8ddec0}
a:hover{text-decoration:underline}a:focus,summary:focus{outline:1px solid #98e2cf}
@media(max-width:720px){.grid,.detail{grid-template-columns:repeat(2,1fr)}nav{gap:8px}h1{font-size:21px}}
</style><main><nav><b>VIGIL　 /　 6.0</b><a href="#original">Áo trắng</a><a href="#scholar">Thư sinh</a><a href="#lady">Áo đỏ</a><a href="#traveler">Lữ khách</a><a href="holdout.png">Ảnh thử bổ sung</a></nav>"""
files=[root/'holdout.png',root/'results.json']
def read(f):return json.loads(f.read_text(encoding='utf8'))
for name,title in [('original','Kiếm khách áo trắng'),('scholar','Thư sinh'),('lady','Áo đỏ'),('traveler','Lữ khách')]:
 d=root/name
 prev=root.parent/'v5.8'/name
 meta=read(d/'meta.json')
 qa=read(d/'qa/geometry.json')
 assert qa['bones']==53 and not qa['overDouble'] and not sum(g[3] for g in qa['grip'])
 assert len(read(d/'gemma.json')['zones'])==27
 def score(dir):return read(dir/'scores.json')['scores']['16']['body']['iou']*100
 for view in ['front','back','hand','face','robe']:
  shutil.copyfile(prev/(view+'.png'),d/('old-'+view+'.png'))
 def frame(img,label,cls=''):
  files.append(d/img)
  return f'<figure class="{cls}"><a href="{name}/{img}"><img alt="{label}" src="{name}/{img}"></a><figcaption>{label}</figcaption></figure>'
 count=sum(h['source']=='landmarks' for h in meta['hands'])
 page+=f"""<section id="{name}"><header><h1>{title}</h1><a href="{name}/model.blend" download>Blender ↓</a><a href="{name}/model.glb" download>Tải GLB ↓</a><a href="{name}/gemma.json" download>Gemma JSON ↓</a></header>
 <p>{meta['triangles']:,} tam giác　·　{meta['budget']['actual']['hands']:,} cho hai tay　·　{count}/2 tay có mốc đo　·　53 xương　·　27 vùng Gemma</p><div class="grid">"""
 for filename,label in [(next(d.glob('input.*')).name,'Ảnh tham chiếu'),('old-front.png','V5.8'),('front.png','V6.0 • 0°'),('clay.png','Clay • Hình khối'),('back.png','V6.0 • 180°')]:
  page+=frame(filename,label,'spin' if filename=='front.png' else '')
 page+='</div><div class="tools"><label for="rot-'+name+'">Xoay V6.0</label><input id="rot-'+name+'" type="range" min="0" max="11" value="0" aria-label="Góc xoay"><output>0°</output></div><div class="detail">'
 for filename,label in [('old-hand','Tay V5.8'),('hand','Tay V6.0'),('face','Gương mặt'),('robe','Nẹp áo')]:page+=frame(filename+'.png',label)
 page+='</div><details><summary>Hai tay, tóc, thắt lưng, nếp vải, giày và lưới</summary><div class="detail">'
 for filename,label in [('grip','Gập ngón'),('handRight','Tay còn lại'),('hair','Tóc sau'),('waist','Đai lưng'),('fold','Nếp gấp'),('shoes','Giày'),('wire','Wireframe'),('side','Góc 45°'),('quarter','Góc 135°'),('old-robe','Áo V5.8'),('old-face','Mặt V5.8'),('old-back','Lưng V5.8'),('high','Mặt nạ HD')]:page+=frame(filename+'.png',label)
 page+=f"""</div></details><footer>IoU trước {score(prev):.2f}% → {score(d):.2f}%　·　{len(qa['frames'])} khung đi bộ　·　{len(qa['grip'])} mẫu gập ngón　·　Độ giãn lớn nhất {max(g[1] for g in qa['grip']):.2f}× <a href="{name}/qa/geometry.json">Kiểm tra lưới</a></footer></section>"""
 files.extend(d/p for p in ['model.blend','model.glb','hands.json','meta.json','scores.json','gemma.json','qa/geometry.json','profile.png'])
 files.extend(d.glob('angle-*.png'))
page+="""<p><a href="results.json">Kết quả 24 ảnh thử</a> · V6.0 dùng ngân sách 400K, V5.8 dùng 120K. IoU so sánh đường bao nhìn từ trước trên mặt nạ tự động. Mặt khuất và tư thế tay thiếu mốc là suy đoán. Hồ sơ chứa dữ liệu ảnh cá nhân, chỉ dùng cục bộ.</p></main>
<script>for(const section of document.querySelectorAll('section')){
 const bar=section.querySelector('input'),card=section.querySelector('.spin');
 bar.oninput=()=>{const n=bar.value*30;
 const file=({0:'front',90:'profile',180:'back'})[n]||'angle-'+String(n).padStart(3,'0');
 card.querySelector('a').href=card.querySelector('img').src=section.id+'/'+file+'.png';
 card.querySelector('figcaption').textContent='V6.0 • '+n+'°';
 section.querySelector('output').textContent=n+'°';};
}</script></html>"""
(root/'index.html').write_text(page,encoding='utf8')
with zipfile.ZipFile(root/'Vigil-V6-review.zip','w',zipfile.ZIP_DEFLATED,compresslevel=1) as z:
 for file in set(files+[root/'index.html']):z.write(file,file.relative_to(root))
