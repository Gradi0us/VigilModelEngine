// Run against a local build with three full-body images, front, back, left.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const files=process.argv.slice(2);
assert.equal(files.length,3);
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(20000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.VIGIL_TEST_URL||'http://127.0.0.1:5298/');
  const inputs=page.locator('aside input[accept="image/*"]');
  const panel=slot=>page.locator('[data-cutout="'+slot+'"]');
  for(const [i,slot] of ['front','back','left'].entries()){
    await inputs.nth(i).setInputFiles(files[i]);
    const img=panel(slot).locator('img');
    await img.waitFor();
    const fraction=await img.evaluate(async el=>{
      await el.decode();
      const c=document.createElement('canvas');
      c.width=el.naturalWidth;c.height=el.naturalHeight;
      const ctx=c.getContext('2d');ctx.drawImage(el,0,0);
      const d=ctx.getImageData(0,0,c.width,c.height).data;
      let clear=0;
      for(let j=3;j<d.length;j+=4)if(d[j]<128)clear++;
      return clear/(c.width*c.height);
    });
    console.log(slot,fraction);
    assert.ok(fraction>.01&&fraction<.995);
  }
  const original=await panel('front').locator('img').getAttribute('src');
  await panel('back').getByRole('button',{name:/Sửa viền|Edit edges/}).click();
  await page.getByRole('dialog').locator('canvas').click();
  await page.getByRole('button',{name:/Áp dụng viền|Apply edges/}).click();
  await panel('back').getByRole('button',{name:/Dùng lại viền|Use automatic edges/}).waitFor();
  assert.equal(await panel('front').locator('img').getAttribute('src'),original);
  const toggle=panel('front').locator('input[type=checkbox]');
  await toggle.uncheck();
  assert.equal(await panel('back').count(),0);
  await toggle.check();
  await panel('back').getByRole('button',{name:/Dùng lại viền|Use automatic edges/}).click();
  await panel('back').getByRole('button',{name:/Dùng lại viền|Use automatic edges/}).waitFor({state:'hidden'});
  await inputs.nth(1).setInputFiles(files[0]);
  await panel('back').locator('img').waitFor();
  assert.equal(await panel('back').getByRole('button',{name:/Dùng lại viền|Use automatic edges/}).count(),0);
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
