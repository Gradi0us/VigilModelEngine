import {chromium} from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const dir=process.argv[2],browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const p=await browser.newPage();
 await p.goto((process.env.VIGIL_TEST_URL||'http://127.0.0.1:5199')+'/face/person.js');
 await p.setContent('<input type=file>');
 for(const name of fs.readdirSync(dir)){
  const d=path.join(dir,name);if(!fs.statSync(d).isDirectory())continue;
  const file=fs.readdirSync(d).find(f=>f.startsWith('input.'));
  if(!file)continue;
  await p.locator('input').setInputFiles(path.join(d,file));
  for(const hd of [false,true]){
  if(hd&&!fs.existsSync(path.join(d,'input-alpha.png')))continue;
  const res=await p.evaluate((matte)=>new Promise((resolve,reject)=>{
   const worker=new Worker('/face/person.js');
   worker.onmessage=({data})=>{
     worker.terminate();
     if(data.error){resolve(data);return}
     const r=new FileReader();
     r.onload=()=>resolve({method:data.method,bytes:r.result.split(',')[1]});
     r.readAsDataURL(data.blob);
   };
   worker.onerror=e=>reject(Error(e.message));
   worker.postMessage({file:document.querySelector('input').files[0],matte});
  }),hd?{method:'BiRefNet-lite',png:fs.readFileSync(path.join(d,'input-alpha.png')).toString('base64')}:undefined);
  console.log(name,res.method||res.error);
  if(res.bytes)fs.writeFileSync(path.join(d,hd?'high.png':'cutout.png'),Buffer.from(res.bytes,'base64'));
  fs.writeFileSync(path.join(d,hd?'high.json':'matte.json'),JSON.stringify({method:res.method,error:res.error}));
  }
 }
}finally{await browser.close()}