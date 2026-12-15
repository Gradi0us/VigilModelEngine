import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
const out=await build({entryPoints:['apps/web-studio/src/offline/fitted/dye.ts'],bundle:true,write:false,format:'esm'});
const {recoverDye}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
const w=240,h=96;
const wave=(x,y)=>105+40*Math.cos(Math.PI*2*x/48);
// 2D motif: phase shifts per row band, so a column copy would be wrong.
const tile=(x,y)=>105+40*Math.cos(Math.PI*2*(x+(Math.floor(y/12)%2)*24)/48);
function run(overrides,pattern=wave,mark){
 const pixels=new Uint8Array(w*h*4),seen=new Uint8Array(w*h);
 for(let i=0;i<seen.length;i++){
   const x=i%w,y=Math.floor(i/w);
   if(x>60&&x<180)seen[i]=1;
   const value=mark?mark(x,y):pattern(x,y);
   pixels.set(seen[i]?[value,value,value+25,255]:[100,100,100,255],i*4);
 }
 const original=pixels.slice();
 const result=recoverDye(pixels,seen,w,h,new Float32Array(h*3).fill(110),'jacket_torso',
  {motif:'geometric',marking:'repeated',evidence:'both',repeatAxis:'horizontal',rearFabric:'repeat',...overrides});
 for(let i=0;i<seen.length;i++)if(seen[i])for(let k=0;k<4;k++)assert.equal(pixels[i*4+k],original[i*4+k]);
 return {result,pixels};
}
test('repeated UV signal permits synthesis while observed RGB remains locked',()=>{
 const {result}=run({});
 assert.equal(result.mode,'periodic-uv');
 assert.equal(result.period,48);
});
test('a single emblem or insufficient evidence cannot tile',()=>{
 for(const hint of [{marking:'isolated'},{evidence:'left'},{motif:'unknown'}])assert.equal(run(hint).result.mode,'robust-dye');
});
test('solid rear hint is overridden only by held-out cross-strip evidence',()=>{
 const strong=run({rearFabric:'solid'}).result;
 assert.equal(strong.mode,'periodic-uv');
 assert.equal(strong.conflictResolved,true);
 const flat=run({rearFabric:'solid'},()=>110).result;
 assert.equal(flat.mode,'robust-dye');
 assert.equal(flat.conflictResolved,false);
});
test('a single logo on one strip is rejected',()=>{
 const logo=(x,y)=>(x>75&&x<95&&y>20&&y<40)?220:110;
 const {result}=run({},undefined,logo);
 assert.equal(result.mode,'robust-dye');
});
test('fill follows per-row motif phase instead of vertical bands',()=>{
 const {result,pixels}=run({},tile);
 assert.equal(result.mode,'periodic-uv');
 const x=20,a=pixels[(6*w+x)*4],b=pixels[(18*w+x)*4];
 const ea=tile(x,6)>105,eb=tile(x,18)>105;
 assert.notEqual(ea,eb);
 assert.equal(a>100,ea);
 assert.equal(b>100,eb);
});
test('a plain patch has no measurable period',()=>{
 const result=recoverDye(new Uint8Array(256*96*4).fill(120),new Uint8Array(256*96).fill(1),256,96,new Float32Array(96*3),'jacket_torso',
 {motif:'stripe',marking:'repeated',evidence:'both',repeatAxis:'horizontal',rearFabric:'striped'});
 assert.equal(result.mode,'robust-dye');
 assert.equal(result.confidence,0);
});
