import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.USE_GPU?['--enable-gpu']:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
try{
 const p=await browser.newPage({serviceWorkers:'block',viewport:{width:1440,height:900}});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{
   let count=0,drawn=0,frame=false;
   const proto=WebGL2RenderingContext.prototype;
   const clear=proto.clear;
   proto.clear=function(...args){if(this.canvas.clientWidth>300)frame=true;return clear.apply(this,args)};
   window.sample=()=>({count,drawn,now:performance.now()});
   function check(){count++;if(frame)drawn++;frame=false;requestAnimationFrame(check)}
   requestAnimationFrame(check);
 });
 const url=process.env.VIGIL_TEST_URL||'http://127.0.0.1:5298/';
 if(process.env.OLD_INDEX)await p.route(url,r=>r.fulfill({path:process.env.OLD_INDEX,contentType:'text/html'}));
 await p.goto(url);
   await p.locator('input[accept*=".glb"]').first().waitFor({state:'attached'});
   const measureEmpty=async()=>{
     await p.waitForTimeout(1200);
     const a=await p.evaluate(()=>window.sample());
     await p.waitForTimeout(3500);
     const b=await p.evaluate(()=>window.sample());
     console.log('empty',b.drawn-a.drawn,b.count-a.count);
   };
   await measureEmpty();
   console.log(await p.evaluate(()=>{
     const gl=document.createElement('canvas').getContext('webgl2');
     const ext=gl.getExtension('WEBGL_debug_renderer_info');
     return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown';
   }));
   if(process.argv[2]){
   await p.locator('input[accept*=".glb"]').first().setInputFiles(process.argv[2]);
   const select=p.locator('select[aria-label="Thử chuyển động"],select[aria-label="Test motion"]');
   await select.selectOption('Run_Cycle');
   const measure=async()=>{
     await p.waitForTimeout(2200);
     const a=await p.evaluate(()=>window.sample());
     await p.waitForTimeout(3500);
     const b=await p.evaluate(()=>window.sample());
     const frames=b.count-a.count,draws=b.drawn-a.drawn;
     console.log({frames,draws,ms:b.now-a.now,fps:draws*1000/(b.now-a.now)});
     assert.ok(frames>0);
     if(!process.env.BASELINE)assert.ok(draws>=frames-1);
   };
   await measure();
   if(!process.env.BASELINE){
     await p.getByRole('button',{name:/Toàn bộ lưới|Full mesh/}).click();
     await measure();
     await p.getByRole('button',{name:/LOD tự động|Auto LOD/}).click();
     await p.getByRole('button',{name:/Tối đa|Max detail/}).click();
     assert.equal(await p.getByLabel(/Tam giác cơ sở|Base triangles/).inputValue(),'1000000');
   }
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close()}