import {chromium} from 'playwright-core';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
const root=process.argv[2];
const worker=process.env.VIGIL_WORKER||(path.basename(root)==='old'?'v60benchmark.js':fs.readdirSync('apps/web-studio/dist/assets').filter(n=>n.startsWith('generate.worker')).sort((a,b)=>fs.statSync('apps/web-studio/dist/assets/'+b).mtimeMs-fs.statSync('apps/web-studio/dist/assets/'+a).mtimeMs)[0]);
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const p=await browser.newPage();
  p.on('console',m=>{if(m.text().startsWith('Stage'))console.log(m.text())});
  await p.goto((process.env.VIGIL_TEST_URL||'http://127.0.0.1:5199')+'/face/scan.js');
  if(process.env.VIGIL_REVIEW_PORT&&process.env.VIGIL_REVIEW_PORT!=='8787'){
    const local='http://127.0.0.1:'+Number(process.env.VIGIL_REVIEW_PORT)+'/api/gemma/review';
    await p.route('http://127.0.0.1:8787/api/gemma/review',async route=>{
      const response=await route.fetch({url:local,timeout:260000,headers:{...route.request().headers(),origin:new URL(p.url()).origin}});
      if(!response.ok())console.log('Review API',response.status(),await response.text());
      await route.fulfill({response});
    });
  }
  p.on('response',r=>{if(r.url().includes('gemma'))console.log('review',r.status())});
  p.on('requestfailed',r=>console.log('failed',r.failure()));
  await p.setContent('<input type=file>');
  const trial=!!process.env.VIGIL_TRIAL||['old','new','anatomy','garments','final','release'].includes(path.basename(root));
  for(const name of fs.readdirSync(root).filter(n=>(!process.env.VIGIL_ONLY||n===process.env.VIGIL_ONLY)&&fs.existsSync(path.join(root,n,trial?'input.png':'gemma.json')))){
    const dir=path.join(root,name),file=path.join(dir,fs.readdirSync(dir).find(f=>/^input[.](jpe?g|png|webp)$/i.test(f)));
    const json=path.join(dir,'gemma.json');
    const spec=process.env.VIGIL_TRIAL?(fs.existsSync(json)&&!process.env.VIGIL_NO_SPEC?JSON.parse(fs.readFileSync(json,'utf8')):undefined):
      trial&&!['final','release'].includes(path.basename(root))?undefined:JSON.parse(fs.readFileSync(json,'utf8'));
    const start=performance.now();
    const digest=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if(spec&&!JSON.stringify(spec).includes(digest))throw Error('Input mismatch '+name);
    await p.locator('input').setInputFiles(file);
    const download=p.waitForEvent('download',{timeout:900000});
    download.catch(()=>{});
    const result=await p.evaluate(({worker,spec,budget,clothMotion,clothTriangles,liveReview,trial})=>new Promise((resolve,reject)=>{
      const w=new Worker('/assets/'+worker,{type:'module'});
      const timer=setTimeout(()=>{w.terminate();reject(Error('Worker timeout'))},900000);
      w.onerror=e=>reject(Error(e.message));
      w.onmessage=({data:d})=>{
        if(d.error)reject(Error(d.error));
        if(!d.binary){console.log('Stage',d.value);return;}
        clearTimeout(timer);w.terminate();
        const {binary,...meta}=d;
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([binary]));a.download='model.glb';a.click();
        resolve({meta,url:a.href});
      };
      w.postMessage({spec,liveReview,file:document.querySelector('input').files[0],scanUrl:new URL('/face/scan.js',location.href).href,config:{preserveFaceLikeness:true,personMatte:!!spec&&!trial,polyBudget:budget,clothMotion,clothTriangles}});
    }),{worker,spec,trial,clothMotion:Number(process.env.VIGIL_SWAY??1),clothTriangles:JSON.parse(process.env.VIGIL_LAYERS||"{}"),liveReview:!!process.env.VIGIL_REVIEW_PORT,budget:Number(process.env.VIGIL_BUDGET||400000)});
    const fileOut=path.join(dir,'model.glb');
    await (await download).saveAs(fileOut);
    await p.evaluate(url=>URL.revokeObjectURL(url),result.url);
    const raw=fs.readFileSync(fileOut);
    const nodes=JSON.parse(raw.subarray(20,20+raw.readUInt32LE(12)).toString()).nodes;
    const stats=nodes.find(n=>n.extras?.fit)?.extras;
    const info={observed:nodes.filter(n=>n.extras?.observedGuard).map(n=>n.extras.observedGuard),materialGuard:nodes.filter(n=>n.extras?.materialGuard).map(n=>[n.name,n.extras.materialGuard.rejected]),relief:nodes.find(n=>n.name==='head_face')?.extras?.relief,seconds:(performance.now()-start)/1000,completion:nodes.filter(n=>n.extras?.completion).map(n=>[n.name,n.extras.completion]),grip:stats?.grip,budget:stats?.budget,review:stats?.review,hands:nodes.filter(n=>n.extras?.handFit).map(n=>n.extras.handFit),matte:nodes.find(n=>n.extras?.vigil)?.extras.vigil.matte,parts:nodes.filter(n=>n.mesh!==undefined).map(n=>n.name),...result.meta,worker,digest,scan:nodes.find(n=>n.name==='head_face')?.extras?.scan,
      fit:nodes.find(n=>n.extras?.fit)?.extras.fit,skirt:nodes.some(n=>n.name==='robe_inner_skirt')};

    fs.writeFileSync(path.join(dir,'meta.json'),JSON.stringify(info,null,2));
    console.log(name, info.scan,info.triangles,info.fit?.version);
  }
}finally{await browser.close()}
