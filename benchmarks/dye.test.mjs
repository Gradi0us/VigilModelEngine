import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
const out=await build({entryPoints:['apps/web-studio/src/offline/fitted/dye.ts'],bundle:true,write:false,format:'esm'});
const {recoverDye}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
function run(overrides){
 const w=240,h=96;
 const pixels=new Uint8Array(w*h*4),seen=new Uint8Array(w*h);
 for(let i=0;i<seen.length;i++){
   const x=i%w;
   const value=105+40*Math.cos(Math.PI*2*x/48);
   if(x>60&&x<180)seen[i]=1;
   pixels.set(seen[i]?[value,value,value+25,255]:[100,100,100,255],i*4);
 }
 const original=pixels.slice();
 const result=recoverDye(pixels,seen,w,h,new Float32Array(h*3).fill(110),'jacket_torso',
  {motif:'geometric',marking:'repeated',evidence:'both',repeatAxis:'horizontal',rearFabric:'repeat',...overrides});
 for(let i=0;i<seen.length;i++)if(seen[i])assert.equal(pixels[i*4]+256*pixels[i*4+1]+65536*pixels[i*4+2],original[i*4]+256*original[i*4+1]+65536*original[i*4+2]);
 return result;
}
test('repeated UV signal permits synthesis while observed RGB remains locked',()=>{
 const r=run({});
 assert.equal(r.mode,'periodic-uv');
 assert.equal(r.period,48);
});
test('a single emblem, conflicting classifications or insufficient evidence cannot tile',()=>{
 for(const hint of [{marking:'isolated'},{rearFabric:'solid'},{evidence:'left'},{motif:'unknown'}])assert.equal(run(hint).mode,'robust-dye');
});
test('a plain patch has no measurable period',()=>{
 const result=recoverDye(new Uint8Array(256*96*4).fill(120),new Uint8Array(256*96).fill(1),256,96,new Float32Array(96*3),'jacket_torso',
 {motif:'stripe',marking:'repeated',evidence:'both',repeatAxis:'horizontal',rearFabric:'striped'});
 assert.equal(result.mode,'robust-dye');
 assert.equal(result.confidence,0);
});
