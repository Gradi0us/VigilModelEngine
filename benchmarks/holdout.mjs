import {chromium} from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const root=process.argv[2];
const worker=fs.readdirSync('apps/web-studio/dist/assets').find(n=>n.startsWith('generate.worker'));
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const p=await browser.newPage();
  await p.goto('http://127.0.0.1:5199/face/scan.js');
  await p.setContent('<input type=file>');
  const rows=[];
  for(let i=Number(process.env.START||0);i<Number(process.env.END||20);i++){
    const name=['anime','city','knight','mage'][i-16];
    const file=i<16?path.join(root,'holdout.png'):path.resolve(root,'../v5.7',name,'high.png');
    await p.locator('input').setInputFiles(file);
    const budget=i%2?300000:500000;
    const row=await p.evaluate(async({i,budget,worker})=>{
      const source=document.querySelector('input').files[0];
      const image=await createImageBitmap(source);
      const canvas=new OffscreenCanvas(i<16?320:Math.round(768*image.width/image.height),i<16?320:768);
      const ctx=canvas.getContext('2d');
      if(i<16)ctx.drawImage(image,(i%4)*image.width/4,Math.floor(i/4)*image.height/4,image.width/4,image.height/4,0,0,320,320);
      else ctx.drawImage(image,0,0,canvas.width,canvas.height);
      image.close();
      const file=new File([await canvas.convertToBlob()],'reference.png',{type:'image/png'});
      const w=new Worker('/assets/'+worker,{type:'module'});
      const start=Date.now();
      try{return await new Promise((resolve,reject)=>{
        w.onerror=e=>reject(Error(e.message));
        w.onmessage=({data:d})=>{
          if(d.error)return reject(Error(d.error));
          if(!d.binary)return;
          const n=new DataView(d.binary).getUint32(12,true);
          const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(d.binary,20,n)));
          const extras=doc.nodes.find(node=>node.extras?.fit)?.extras;
          resolve({triangles:d.triangles,bones:d.boneCount,face:!!extras?.vigil?.face,grip:extras?.grip?.peakStretch,
            hands:doc.nodes.filter(n=>n.extras?.handFit).length,seconds:(Date.now()-start)/1000});
        };
        w.postMessage({file,scanUrl:new URL('/face/scan.js',location.href).href,config:{preserveFaceLikeness:true,polyBudget:budget,textureResolution:2048}});
      });}finally{w.terminate();}
    },{i,budget,worker}).catch(e=>({error:e.message}));
    rows.push({name:name||'cell-'+(i+1),heldOut:i>=8&&i<16,budget,...row});
    fs.writeFileSync(path.join(root,'validation'+(process.env.START||'')+'.json'),JSON.stringify(rows,null,2));
    console.log(i+1,JSON.stringify(row));
  }
}finally{await browser.close()}
