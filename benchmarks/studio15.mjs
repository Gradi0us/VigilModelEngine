import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const [front,back,model]=process.argv.slice(2);
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu']});
try{
  const page=await browser.newPage({viewport:{width:1570,height:920}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(/gemma\/details|vigil\/matte/.test(r.url()))console.log('HD response',r.status())});
  await page.goto(process.env.VIGIL_TEST_URL||'http://127.0.0.1:5298/');
  await page.locator('input[accept*=".glb"]').first().setInputFiles(model);
  for(const name of ['Jump_Cycle','Run_Cycle','Climb_Cycle','Walk_Cycle']){
    await page.locator('[data-motion="'+name+'"]').click();
    await page.waitForFunction(n=>window.__vigilViewport.activeClip===n,name);
  }
  for(const label of [/^(Màu gốc|Source color)$/,/^PBR$/]){
    const mode=page.getByRole('button',{name:label}).first();
    await mode.click();
    await page.waitForFunction(el=>el?.getAttribute('aria-pressed')==='true',await mode.elementHandle());
  }
  const bar=page.locator('[role=group]').filter({has:page.locator('[data-motion]')});
  await bar.locator('select').selectOption('0.5');
  await bar.locator('button').first().click();
  await bar.locator('button').nth(1).click();
  await page.locator('aside input[accept="image/*"]').first().setInputFiles([front,back]);
  for(const k of ['front','back'])await page.locator('[data-cutout="'+k+'"] img').waitFor();
  const batch=page.getByRole('button',{name:/Tách HD tất cả|HD cutout all/});
  assert.match(await batch.innerText(),/2/);
  if(process.env.VIGIL_HD){
    await batch.click();
    await page.locator('[data-cutout=back]').getByText('HD · BiRefNet',{exact:true}).waitFor({timeout:300000});
    assert.equal(await page.getByText('HD · BiRefNet',{exact:true}).count(),2);
  }
  if(process.env.VIGIL_SCREEN)await page.screenshot({path:process.env.VIGIL_SCREEN});
  assert.deepEqual(errors,[]);
  console.log('Studio actions, speed, replay and paired upload OK');
}finally{await browser.close()}
