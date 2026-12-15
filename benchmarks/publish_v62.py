"""Publish the V6.2 stage checklist and local comparison viewer after publish_v61.py."""
import json,hashlib
from pathlib import Path
from shutil import copyfile
base=Path('services/engine-api/workspace/exports')
out=base/'v6.2'
old=base/'v6.1'
dist=Path('apps/web-studio/dist')
page=dist/'tripo62'
page.mkdir(exist_ok=True)
def read(p):return json.loads(p.read_text(encoding='utf8'))
versions=['V6.1','A · Giải phẫu','B · Trang phục','C · Gemma','D · V6.2']
dirs=['anatomy','garments','final','verified/release']
prev=read(old/'compare/comparison.json')
names=list(prev['results'])
data=[dict(average=prev['average']['new'],results={n:prev['results'][n]['new'] for n in names})]+[read(out/d/'comparison.json') for d in dirs]
for n in names:
    for i,src in enumerate([old/'compare/posed',old/'compare/new']+[out/d for d in dirs]):
        for a in [0,90,180,270]:
            copyfile(src/n/f'{a}.png',page/f'{n}-{i}-{a}.png')
def table(headers,rows):
    return '<table><thead><tr>'+''.join(f'<th>{h}</th>' for h in headers)+'</tr></thead><tbody>'+''.join('<tr>'+''.join(f'<td>{c}</td>' for c in row)+'</tr>' for row in rows)+'</tbody></table>'
def num(v):return f'{100*v:.2f}'.replace('.',',')
def delta(v):return f'{100*v:+.2f}'.replace('.',',')
rows=[]
for i,(label,entry) in enumerate(zip(versions,data)):
    a=entry['average']
    rows.append([label]+[num(a[k]) for k in ['surface','iou','color','index']]+[delta(a['index']-data[i-1]['average']['index']) if i else '—'])
metrics=['Bước','Bề mặt','Đường bao','Màu','Tổng','Δ bước']
subjects=[[n.title(),*[num(d['results'][n]['index']) for d in data],delta(data[-1]['results'][n]['index']-data[0]['results'][n]['index'])] for n in names]
local=[]
qa={}
for n in ['original','lady','scholar','traveler']:
    dest=out/'verified/local'/n
    checks=dest if n=='traveler' else out/'release/local'/n
    assert (checks/'model.glb').read_bytes()==(dest/'model.glb').read_bytes()
    report=read(checks/'qa/geometry.json')
    belt=read(checks/'belt.json')
    hands=read(dest/'hands.json')
    assert report['bones']==53 and report['overDouble']==0 and len(report['frames'])==43 and hands['tris']==400000
    assert all(h['badEdges']==0 and h['euler']==2 and h['bones']==16 for h in hands['hands'].values())
    qa[n]=dict(belt=belt,stretch=report['maxStretch'],bones=report['bones'],triangles=hands['tris'],hands=hands['hands'])
    copyfile(dest/'model.glb',dist/f'v62-{n}.glb')
    copyfile(old/n/'high.png',dist/f'v62-{n}.png')
    for view in ['face','hand','front','back','profile','robe']:
        for i,src in enumerate([old/n,dest]):
            copyfile(src/(view+'.png'),page/f'{n}-{i}-{view}.png')
    values=[]
    for src in [old/n]+[out/d/'local'/n for d in dirs[:3]]+[dest]:
        assert read(src/'meta.json')['digest']==read(old/n/'meta.json')['digest']
        values.append(read(src/'scores.json')['scores']['16']['body']['iou'])
    local.append([n.title(),*map(num,values),delta(values[-1]-values[0])])
copyfile('benchmarks/view-v62.html',dist/'v62.html')
(page/'data.json').write_text(json.dumps(dict(stages=versions,measurements=data,checks=qa,front=local),ensure_ascii=False,indent=2),encoding='utf8')
overall=data[-1]['average']['index']
gain=overall-data[0]['average']['index']
summary=f'{num(overall)} / 100 · {delta(gain)} điểm so với V6.1'
columns=['Mẫu','V6.1','A','B','C','V6.2','Δ tổng']
print(rows,subjects,local,qa)
html="""<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vigil 6.2 · Đối chiếu từng bước</title>
<style>body{margin:auto;max-width:1050px;padding:3vw;background:#101618;color:#e1e8e7;font:16px/1.55 system-ui}a,h1,strong{color:#92dfca}h1{font-size:clamp(22px,4vw,38px);margin-bottom:4px}h2{margin:38px 0 8px}p,li{color:#bed0cc;max-width:85ch}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{padding:10px 5px;text-align:right;border-bottom:1px solid #354346}td:first-child,th:first-child{text-align:left}th{color:#9fc1bb}tbody tr:hover{background:#293738}figure{margin:0;text-align:center;background:#263134;flex:1;min-width:0}img{width:100%;display:block}section{display:flex;gap:2px}nav{position:sticky;top:0;background:#101618;display:flex;gap:6px;flex-wrap:wrap;padding:12px 0}select{background:#1d292a;color:white;border:1px solid #607976;font:inherit;border-radius:6px;padding:7px}small{color:#98b7b4}@media(max-width:650px){body{font-size:13px}table{font-size:11px}td,th{padding:6px 2px}}</style>
<a href="../v62.html?compare=1">Xoay V6.1 và V6.2 cùng góc ↗</a>
<h1>"""+summary+"""</h1><p>Điểm tái dựng 4 GLB Tripo từ một ảnh chính diện mỗi mẫu. Bộ này đã dùng để chỉnh thuật toán. Chưa có đánh giá thẩm mỹ độc lập.</p>
<h2>Checklist theo từng bước</h2>"""+table(metrics,rows)+"""
<p>✓ A · Khớp khuỷu và cổ tay theo đường bao, chỉnh đốt ngón và độ nổi khuôn mặt.<br>
✓ B · Tìm biên vật liệu, tách tay áo, gấu áo, ống quần, giày và da khi có đủ bằng chứng.<br>
✓ C · Chạy Gemma cục bộ để ước lượng kiểu vải và biên trang phục. Điểm giảm nhẹ ở bước này.<br>
✓ D · Làm mượt cổ tay, loại bàn tay khỏi phép đo hông, kiểm tra lại cổ tay áo và bốt.<br>
□ Chưa đạt 90 điểm. Chưa chấm mù độ giống mặt và ngón tay.</p>
<small>F1 bề mặt 35% ở ngưỡng 1,5% chiều cao, IoU 35%, tỷ lệ màu ΔE76 ≤ 18 trên vùng giao 30%. Chênh lệch tính trước khi làm tròn.</small>
<h2>Đối chiếu Tripo</h2>"""+table(columns,subjects)+"""
<nav><select id="person" aria-label="Mẫu Tripo"><option>Player</option><option>Learner</option><option>Man</option><option>Woman</option></select><select id="step" aria-label="Bước"><option value="5">D · V6.2</option><option value="2">A · Giải phẫu</option><option value="3">B · Trang phục</option><option value="4">C · Gemma</option></select><select id="angle" aria-label="Góc"><option value="0">Trước</option><option value="90">Phải</option><option value="180">Sau</option><option value="270">Trái</option></select></nav><section id="trial"></section>
<h2>Ảnh nội bộ · IoU chính diện</h2>"""+table(columns,local)+"""
<p>Chỉ đo đường bao ở ngưỡng 16. Mỗi GLB gồm 400.000 tam giác, 53 xương. Đã kiểm tra 43 khung chuyển động mỗi mẫu và 8 bàn tay. Mở ảnh để xem kích thước gốc.</p>
<nav><select id="local" aria-label="Nhân vật"><option value="original">Áo trắng</option><option value="traveler">Lữ khách</option><option value="lady">Áo đỏ</option><option value="scholar">Thư sinh</option></select><select id="view" aria-label="Vùng"><option value="face">Mặt</option><option value="hand">Tay</option><option value="robe">Vải</option><option value="front">Trước</option><option value="profile">Ngang</option><option value="back">Sau</option></select></nav><section id="detail"></section>
<p><a href="data.json">Dữ liệu đo</a> · Nguồn đã chỉnh tư thế và render lại từ <a href="https://github.com/iamlukethedev/gta-vi-caliber/blob/main/docs/ASSETS.md">iamlukethedev và cộng sự</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) và <a href="https://github.com/SkylarWJY/muse-infinity-openai-build-week/blob/main/docs/PROVENANCE.md">MUSE, SkylarWJY và cộng sự</a>.</p>
<script>
const el=id=>document.getElementById(id);
function picture(label,path){return '<figure>'+label+'<a href="'+path+'"><img alt="'+label+'" src="'+path+'"></a></figure>'}
function show(){el('trial').innerHTML=[0,1,el('step').value].map((v,i)=>picture(['Tripo','V6.1',el('step').selectedOptions[0].text][i],el('person').value.toLowerCase()+'-'+v+'-'+el('angle').value+'.png')).join('');
el('detail').innerHTML=[0,1].map(i=>picture(['V6.1','V6.2'][i],el('local').value+'-'+i+'-'+el('view').value+'.png')).join('')}
document.onchange=show;show()
</script></html>"""
(page/'index.html').write_text(html,encoding='utf8')
def md(headers,rows):
    return '\n'.join('| '+' | '.join(row)+' |' for row in [headers,['---']*len(headers),*rows])
report=f"""# Vigil V6.2 · {summary}

[Checklist](http://127.0.0.1:5199/tripo62/index.html) · [So sánh 3D](http://127.0.0.1:5199/v62.html?compare=1)

{md(metrics,rows)}

{md(columns,subjects)}

## Checklist

- [x] A. Quét tiết diện tay tách khỏi thân, dời khớp khuỷu và cổ tay. Chỉnh đốt ngón sau khi tạo lưới và thêm độ nổi ở mũi, cằm, miệng theo khoảng cách hai mắt.
- [x] B. Dùng nhiều đường lấy mẫu màu để phát hiện biên trang phục, tạo cổ tay áo, gấu, ống, bốt và phần da lộ ra. Chỉnh khoảng hở viền cổ.
- [x] C. Gemma Vision chạy trên thiết bị, phân loại bốn đặc tính từ ảnh. Gợi ý ưu tiên biên, độ rủ và tính lặp của vải. Thuật toán suy màu vùng khuất, giữ cờ UV. Chưa tái tạo đúng từng họa tiết. C giảm nhẹ so với B.
- [x] D. Khử biến động cục bộ ở cổ tay, đo hông bằng phần giữa ảnh. Ưu tiên nhận diện bốt cao và tay áo có nếp gấp khi chỉ dẫn xung đột.
- [x] Kiểm tra 400.000 tam giác, 53 xương, 43 khung mỗi GLB nội bộ, 8 bàn tay kín theo số cạnh và Euler. Có {sum(v['belt']['inverted'] for v in qa.values())} tia đai bị chìm trên {sum(v['belt']['samples'] for v in qa.values())} tia ở vùng lưng kiểm tra khi đứng yên.
- [ ] Mốc 90 còn cách {num(.9-overall)} điểm. Chưa có tập độc lập, đánh giá mù khuôn mặt và giải phẫu hay kiểm tra tất cả thiết bị.

## IoU chính diện nội bộ, ngưỡng 16

{md(columns,local)}

## Cách đo và tái kiểm

Đọc [phương pháp và nguồn V6.1](REPORT-v6-vigil-tripo.md). Giữ cùng ảnh, góc, độ phân giải, quy tắc tổng hợp và ngân sách. Mẫu Tripo dùng alpha sẵn. A và B không dùng Gemma trên nhóm này. C và D chỉ thêm lượt phân tích bốn trường. Bốn ảnh nội bộ tái sử dụng hồ sơ cũ, C và D bổ sung lượt phân tích mới. Không bật vòng tự đánh giá sau dựng. Đã dùng các mẫu này để cải tiến nên chưa thể suy ra điểm thẩm mỹ trên ảnh mới.

Dữ liệu ở services/engine-api/workspace/exports/v6.2. A, B, C, D lần lượt là anatomy, garments, final, verified/release. Model nội bộ D ở verified/local. Chạy python benchmarks/score62.py anatomy garments final verified/release để đo từ ảnh và bề mặt Blender đã lưu. Sau npm run build chạy python benchmarks/publish_v61.py rồi python benchmarks/publish_v62.py. Mở máy chủ tĩnh tại 127.0.0.1:5199 từ apps/web-studio/dist. JSON chi tiết tại tripo62/data.json.
"""
Path('docs/REPORT-v6-vigil-62.md').write_text(report,encoding='utf8')
