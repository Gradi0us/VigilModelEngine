import {chromium} from 'playwright-core';
import {readFileSync} from 'node:fs';
const root='docs/benchmarks/';
const data=JSON.parse(readFileSync(root+'depth64.json'));
const browser=await chromium.launch({channel:'chrome'});
try{
  const page=await browser.newPage({viewport:{width:1100,height:580},deviceScaleFactor:1.5});
  await page.setContent('<style>body{margin:0}</style><canvas width="1100" height="580"></canvas>');
  await page.evaluate(data=>{
    const ctx=document.querySelector('canvas').getContext('2d');
    ctx.fillStyle='#10171c';ctx.fillRect(0,0,1100,580);
    function text(s,x,y,size=16,color='#b8c8cf'){
      ctx.fillStyle=color;ctx.font='500 '+size+'px Segoe UI';ctx.fillText(s,x,y);
    }
    text('VIGIL ENGINE     /     V6.4   DEPTH PREVIEW',50,44,17,'#68dfc8');
    text('Sai số độ sâu mặt trước',50,93,34,'#fff');
    text('% chiều cao nhân vật   ·   Thấp hơn tốt hơn   ·   4 mẫu Tripo và 3 mẫu Blender',50,129,18);
    const rows=Object.values(data);
    const names=['Player','Learner','Man','Woman','Áo dài','Ngắn tay','Áo khoác'];
    const x=i=>95+117*i,y=v=>472-v*105;
    for(let v=0;v<=2.6;v+=.5){
      ctx.fillStyle='#2b383d';ctx.fillRect(77,y(v),740,1);text(v.toFixed(1),35,y(v)+6);
    }
    names.forEach((s,i)=>text(s,x(i)-24,507));
    text('Trung bình',861,190,16);
    const series=[['v2','V2 Large','#efaa73'],['base','V6.3 HQ','#c6cbd5'],['dual','Dual Large','#93a4ff'],['v3','V3 Mono Large','#62ebc4']];
    series.forEach(([k,label,c],j)=>{
      ctx.beginPath();ctx.strokeStyle=c;ctx.lineWidth=j===3?4:2;
      rows.forEach((r,i)=>ctx.lineTo(x(i),y(r[k])));ctx.stroke();
      rows.forEach((r,i)=>{ctx.beginPath();ctx.arc(x(i),y(r[k]),4,0,Math.PI*2);ctx.fillStyle=c;ctx.fill()});
      text(label,862,232+j*68,18,c);
      text((rows.reduce((s,r)=>s+r[k],0)/rows.length).toFixed(3)+'%',862,257+j*68,19,'white');
    });
    text('Căn chỉnh tỉ lệ và độ lệch từng ảnh. Phép đo này chỉ đánh giá bản đồ độ sâu đầu vào.',50,555,16);
  },data);
  await page.screenshot({path:root+'depth64.png'});
}finally{await browser.close()}
