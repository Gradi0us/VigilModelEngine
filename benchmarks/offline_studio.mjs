// Run against a production build served locally, with Engine API disconnected.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';

const url = process.env.VIGIL_TEST_URL || 'http://127.0.0.1:5199';
const browser = process.env.VIGIL_CDP ? await chromium.connectOverCDP(process.env.VIGIL_CDP) :
  await chromium.launch({channel:'chrome', headless:true,args:process.env.VIGIL_SOFTWARE?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:['--enable-unsafe-swiftshader']});
const ctx = process.env.VIGIL_CDP ? browser.contexts()[0] : await browser.newContext({viewport:process.env.VIGIL_MOBILE ? {width:390,height:844} : {width:1280,height:850}});
const page = await ctx.newPage();
const name = 'Offline QA '+Date.now();
try {
  page.on('console',m=>{if(m.text().includes('Portrait scan'))console.log(m.text())});
  page.on('pageerror', error=>console.error('PAGEERROR',error));
  await page.goto(url);
  await page.waitForSelector('input[accept="image/*"]',{state:'attached'});
  await page.waitForFunction(()=>document.documentElement.dataset.offlineShell==='ready');
  const install = await page.evaluate(async()=>{
    if (!navigator.serviceWorker) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    await navigator.serviceWorker.ready;
    return true;
  });
  assert.ok(install, 'Offline service worker missing');
  if(install){
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller,undefined,{timeout:90000});
    await ctx.setOffline(true);
    await page.reload();
  }
  const refs=page.getByRole('button',{name:/^(References|Ảnh nguồn)$/});
  if(await refs.isVisible()) await refs.click();
  await page.locator('input[accept="image/*"]').first().setInputFiles(path.resolve('benchmarks/samples/01_xianxia_studio_front.jpg'));
  if(process.env.VIGIL_FACE) await page.locator('input[accept="image/*"]').last().setInputFiles(process.env.VIGIL_FACE);
  const tools=page.getByRole('button',{name:/^(Tools|Công cụ)$/});
  if(await tools.isVisible()) await tools.click();

  if(process.env.VIGIL_GEMMA){
    await page.getByRole('switch',{name:'V6.1 · Gemma Vision'}).click();
    await page.getByLabel('Gemma JSON').setInputFiles(process.env.VIGIL_GEMMA);
  }
  const box=page.locator('aside input:not([type]),aside input[type="text"]').last();
  await box.fill(name);
  await page.getByRole('button',{name:/^(Generate 3D Model|Tạo mô hình 3D)$/i}).click();
  await page.getByText(name,{exact:true}).first().waitFor({state:'attached',timeout:540000}).catch(async e=>{console.error((await page.locator('body').innerText()).slice(-1100));throw e});
  const result=await page.evaluate(async name=>{
    return new Promise(resolve=>{
      const req=indexedDB.open('vigil-offline-library',1);
      req.onsuccess=()=>{
        const db=req.result; const get=db.transaction('models').objectStore('models').getAll();
        get.onsuccess=()=>{const row=get.result.find(r=>r.meta.name===name);db.close();resolve(row?{meta:row.meta,bytes:row.model.size}:false)};
      };
    });
  },name);
  assert.equal(result.meta.boneCount,53);
  assert.ok(result.meta.triangles>=300000&&result.meta.triangles<=500000);
  assert.ok(result.meta.clips.includes('Hand_Grip'));
  const bytes=await page.evaluate(async id=>{
    const db=await new Promise(resolve=>{const req=indexedDB.open('vigil-offline-library');req.onsuccess=()=>resolve(req.result)});
    const asset=await new Promise(resolve=>{const req=db.transaction('models').objectStore('models').get(id);req.onsuccess=()=>resolve(req.result)});
    db.close();return await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(asset.model)});
  },result.meta.id);
  const dest=process.env.VIGIL_GLB || path.join(os.tmpdir(),'vigil-offline-qa.glb');
  const glb=Buffer.from(bytes,'base64');
  await fs.writeFile(dest,glb);
  const json=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)).toString());
  const scan=json.nodes.find(n=>n.name==='head_face')?.extras?.scan;
  const fit=json.nodes.find(n=>n.extras?.fit)?.extras.fit;
  assert.equal(fit?.version,'6.1');
  if(!process.env.VIGIL_FACE){
    assert.ok(fit.gapRows.every(n=>n>40),'Insufficient inner sleeve observations');
    assert.ok(fit.measurements.lift>0 && fit.measurements.lift<.009,'Hairline correction outside expected bounds');
    assert.ok(fit.measurements.faceHeight>.06 && fit.measurements.faceHeight<.08);
    const profile=process.env.VIGIL_GEMMA && JSON.parse(await fs.readFile(process.env.VIGIL_GEMMA,'utf8'));
    assert.equal(scan?.restored,!!profile?.portrait);
  }
  console.log('Face scan',scan);
  if(process.env.VIGIL_GEMMA){
    const names=new Set(json.nodes.map(n=>n.name));
    for(const key of ['neck_jade','waist_loop_L','wrist_wrap_R','crown_stone','sash_disc_L'])assert.ok(names.has(key),key);
    assert.ok(!names.has('sash_disc_R'));
  }
  assert.equal(scan?.landmarks,478);
  assert.equal(scan.source,process.env.VIGIL_FACE?'portrait':'front');
  assert.ok(!json.nodes.some(n=>n.name==='nose_tip'||n.name==='eye_L'));
  await page.waitForFunction(triangles=>window.__vigilViewport?.triangles===triangles,result.meta.triangles,{timeout:60000});
  await page.reload();
  await page.waitForSelector('input[accept="image/*"]',{state:'attached',timeout:60000});
  if (await refs.isVisible()) await refs.click({timeout:60000});
  await page.getByText(name,{exact:true}).first().waitFor({state:'visible',timeout:60000});
  console.log(JSON.stringify({result,offlineReload:install,glb:dest}));
} finally { await ctx.setOffline(false);await page.close();await browser.close(); }
