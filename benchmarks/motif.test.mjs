import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';

const out=await build({entryPoints:['apps/web-studio/src/offline/fitted/motif.ts'],bundle:true,write:false,format:'esm'});
const {floralPrint}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
const fit={axis:100,shoulder:.13,shift:()=>0};
const hints={motif:'floral',marking:'repeated',evidence:'both'};
function fixture(two=true){
  const data=new Uint8Array(200*400*4),mask=new Uint8Array(200*400).fill(1);
  for(let i=0;i<mask.length;i++){
    const x=i%200,y=Math.floor(i/200);
    const flower=(two||x<100)&&Math.hypot(Math.abs(x-100)-34,y-120)<9;
    data.set(flower?[178,173,167,255]:[61,135,143,255],4*i);
  }
  return {image:{data,width:200,height:400},mask,bounds:{y:0,h:400}};
}
test('one-sided, masked or semantic-only guesses cannot authorize a repeated print',()=>{
  assert.equal(floralPrint(fixture(false),fit,hints),undefined);
  assert.equal(floralPrint(fixture(),fit,{...hints,marking:'single'}),undefined);
  const img=fixture();
  img.mask.fill(0);
  assert.equal(floralPrint(img,fit,hints),undefined);
});
test('front and visible rear pixels remain locked while inferred UVs are recorded',()=>{
  const print=floralPrint(fixture(),fit,hints);
  const rgba=new Uint8Array(4*128*128).fill(40);
  const seen=Uint8Array.from({length:128*128},(_,i)=>Number(i%2===0));
  const t=Float32Array.from(seen,(_,i)=>i<2048?0:.16+.3*i/seen.length);
  const report=print(rgba,seen,128,t);
  assert.ok(report.changed>0&&report.estimated&&report.inferredUV32.some(Boolean));
  for(let i=0;i<seen.length;i++){
    if(seen[i]||!t[i]||(i%128>28&&i%128<100))assert.equal(rgba[4*i],40);
    assert.equal(rgba[4*i+3],40);
  }
});
