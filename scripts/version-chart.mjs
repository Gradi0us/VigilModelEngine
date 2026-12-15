// Run from repository root. The chart only needs tracked data and local fonts.
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const folder='docs/benchmarks';
const values=JSON.parse(readFileSync(folder+'/tripo4.json'));
const versions=Object.keys(values);
const names=['learner','man','player','woman'];
const keys=['index','surface','iou','color'];
const data=versions.map(v=>{
  const entries=names.map(n=>values[v][n]);
  for(const e of entries){
    for(const k of keys)assert(e[k]>=0&&e[k]<=1);
    assert(Math.abs(e.index-.35*e.surface-.35*e.iou-.30*e.color)<1e-6);
  }
  return Object.fromEntries(keys.map(k=>[k,entries.reduce((a,e)=>a+25*e[k],0)]));
});
const fmt=x=>x.toFixed(2).replace('.',',');
const colors=['#4de0c5','#87a6ff','#eeb973','#df8ca6'];
const ink='#ebf2f0',muted='#a3b2bb';
const W=1260,H=664;
const last=data.at(-1).index,change=last-data.at(-2).index;
const css=readFileSync('apps/web-studio/public/fonts/local.css','utf8').replaceAll("url('./","url('"+pathToFileURL('apps/web-studio/public/fonts/').href);
const logo=readFileSync('assets/brand/vigil-mark-transparent.svg','utf8');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const p=await browser.newPage({viewport:{width:W,height:H},deviceScaleFactor:1.5});
 await p.goto(pathToFileURL('README.md').href);
 const style='<style>'+css+'body{margin:0;background:#101518;color:'+ink+';font:20px IBM Plex Sans}svg{display:block}text{font-family:IBM Plex Sans}.num{font-family:JetBrains Mono}*{box-sizing:border-box}</style>';
 const title='<div style="display:flex;align-items:center;margin-left:10px;height:88px;font-weight:600;font-size:31px">'+logo.replace('<svg ','<svg width="94" height="94" ')+'Vigil Engine <span style="margin-left:auto;margin-right:48px;font:17px JetBrains Mono;color:'+muted+'">IMAGE TO 3D　 /　 V'+versions.at(-1)+'</span></div>';
 const screen=async(content,name)=>{
   await p.setContent(style+title+content);
   await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()))});
   await p.screenshot({path:folder+'/'+name+'.png'});
 };
 let svg='<svg width="1260" height="576">';
 const label=(x,y,t,size=18,c=ink,anchor='start',mono=false,bold=500)=>svg+='<text x="'+x+'" y="'+y+'" fill="'+c+'" text-anchor="'+anchor+'" font-size="'+size+'" font-weight="'+bold+'" class="'+(mono?'num':'')+'">'+t+'</text>';
 const line=(x,y,x2,y2,c,w=1)=>svg+='<line x1="'+x+'" y1="'+y+'" x2="'+x2+'" y2="'+y2+'" stroke="'+c+'" stroke-width="'+w+'"/>';
 label(44,48,'Độ khớp với 4 mẫu Tripo',34,ink,'start',false,600);
 label(44,84,'Cùng ảnh chính diện  /  400.000 tam giác  /  4 góc render',19,muted);
 const lo=5*Math.floor(Math.min(...data.flatMap(v=>Object.values(v)))/5)-5;
 const hi=5*Math.ceil(Math.max(...data.flatMap(v=>Object.values(v)))/5);
 const x=i=>145+570*i/(data.length-1),y=v=>443-300*(v-lo)/(hi-lo);
 for(let v=lo;v<=hi;v+=5){
   line(90,y(v),780,y(v),'#2a363d');
   label(74,y(v)+6,v,16,muted,'end',true);
 }
 data.forEach((d,i)=>{
   label(x(i),476+(i%2)*18,'V'+versions[i],12,ink,'middle',true);
   line(x(i),135,x(i),448,'#293438');
 });
 for(const j of [1,2,3,0]){
  const k=keys[j],c=colors[j];
  data.forEach((d,i)=>{
    if(i)line(x(i-1),y(data[i-1][k]),x(i),y(d[k]),c,j?2.8:5);
    svg+='<circle cx="'+x(i)+'" cy="'+y(d[k])+'" fill="'+c+'" stroke="#101518" stroke-width="2" r="'+(j?6:8)+'"/>';
    if(!j){
      const end=i===data.length-1;
      label(x(i)+(end?14:0),(end?y(d[k])+5:y(Math.max(...Object.values(d)))-12-(i%2)*18),fmt(d[k]),15,c,end?'start':'middle',true,700);
    }
  });
 }
 line(826,115,826,486,'#364247');
 label(874,154,'V'+versions.at(-1)+'    /    KẾT QUẢ',18,muted);
 label(870,232,fmt(last),68,colors[0],'start',true,700);
 label(874,272,(change>=0?'+':'')+fmt(change)+' điểm so với V'+versions.at(-2),20,ink);
 ['Tổng hợp','Bề mặt 3D','Đường bao','Màu sắc'].forEach((t,i)=>{
  const py=326+i*44;line(874,py-7,902,py-7,colors[i],4);label(915,py,t,19);label(1208,py,fmt(data.at(-1)[keys[i]]),19,colors[i],'end',true);
 });
 line(44,515,1212,515,'#324048');
 label(44,552,'Điểm tái dựng trên thang 100   ·   Bề mặt 35%   /   Đường bao 35%   /   Màu sắc 30%   ·   Bộ mẫu phát triển',18,muted);
 await screen(svg+'</svg>','v'+versions.at(-1)+'-scores');
 if(process.argv.includes('--renders')){
   const root='services/engine-api/workspace/exports/';
   const dirs=['v6.1/compare/posed','v6.1/compare/old','v6.1/compare/new','v6.2/verified/release','v6.3/F','v6.4/stance','../audit65/fixed','../audit65/rc2','../audit65/tlast','../audit65/t656','../audit65/t657','../audit65/t658','../audit65/t659','../audit65/t6510'];
   const titles=['Tripo · Tham chiếu',...versions.map(v=>'V'+v)];
   assert.equal(dirs.length,titles.length);
   await p.setViewportSize({width:315*dirs.length,height:1080});
   const panel=(dir,i)=>'<div style="background:#222d32;text-align:center;padding:12px 0 0;font-weight:600">'+titles[i]+[0,180].map(a=>'<img style="width:300px;display:block;margin:auto" src="'+pathToFileURL(root+dir+'/player/'+a+'.png').href+'">').join('')+'</div>';
   await screen('<div style="display:grid;grid-template-columns:repeat('+dirs.length+',1fr);gap:3px">'+dirs.map(panel).join('')+'</div><div style="padding:10px 25px;font-size:16px">Player · iamlukethedev et al. · CC BY 4.0 · Chỉnh tư thế, render và tái dựng · github.com/iamlukethedev/gta-vi-caliber</div>','v'+versions.at(-1)+'-player');
   await p.setViewportSize({width:1260,height:870});
   const profiles=[dirs[0],dirs.at(-2),dirs.at(-1)];
   const profile=(dir,i)=>'<div style="background:#404c50;text-align:center;padding:12px 0">'+
     ['Tripo · Tham chiếu','V'+versions.at(-2),'V'+versions.at(-1)][i]+[90,270].map(a=>
     '<div style="height:337px;overflow:hidden;position:relative;border-bottom:2px solid #101518"><img style="position:absolute;width:1190px;left:50%;transform:translateX(-50%);top:-90px" src="'+pathToFileURL(root+dir+'/player/'+a+'.png').href+'"></div>').join('')+'</div>';
   await screen('<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px">'+profiles.map(profile).join('')+'</div><div style="padding:10px 25px;font-size:16px">Player · 90° / 270° · iamlukethedev et al. · CC BY 4.0 · Chỉnh tư thế, render và tái dựng · github.com/iamlukethedev/gta-vi-caliber</div>','v'+versions.at(-1)+'-profile');
 }
}finally{await browser.close()}
