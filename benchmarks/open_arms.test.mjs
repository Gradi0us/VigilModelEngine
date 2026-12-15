import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const output=await build({entryPoints:['apps/web-studio/src/offline/fitted/openArms.ts'],bundle:true,write:false,format:'esm'});
const {fullFigure,openSleeve}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].contents).toString('base64'));
function figure(){
  const mask=new Uint8Array(400*600);
  for(let y=0;y<600;y++)for(let x=0;x<400;x++){
    const r=Math.abs(x-200)/600,t=y/600;
    if(r<(t<.18?.07:.11)||t>.26&&t<.6&&r+.29*(t-.4)<.27||t>.39&&t<.45)
      mask[y*400+x]=1;
  }
  return {image:{width:400},bounds:{x:0,y:0,w:400,h:600},mask};
}
test('full body with arms beyond the previous width cutoff, reject rectangular masks',()=>{
  const a=figure();
  assert.equal(fullFigure(a),true);
  a.mask.fill(1);assert.equal(fullFigure(a),false);
});
test('trace separate wrist pivots only if there is a cuff and a palm',()=>{
  const a=figure(),b={h:1.8,f:{axis:200,shoulder:.12,style:{}},detail:32,
    sheet:()=>({userData:{}}),tube:()=>{},positionJoint:()=>{}};
  const left=openSleeve(b,a,1),right=openSleeve(b,a,-1);
  assert.ok(left.wx>.24&&right.wx<-.24&&Math.abs(left.wrist-.4)<.035);
  a.mask.fill(0);
  assert.equal(openSleeve(b,a,1),undefined);
});

test('wide low-resolution figure and close-up face evidence',()=>{
  const w=210,h=150,mask=new Uint8Array(w*h);
  for(let y=0;y<h;y++){
    const span=y<26?10:y<67?105:22;
    mask.fill(1,y*w+105-span,y*w+105+span);
  }
  const a={image:{width:w,height:h},bounds:{x:0,y:0,w,h},mask};
  assert.equal(fullFigure(a),true);
  assert.equal(fullFigure(a,{source:{y:.05,h:.55},info:{source:'front'}}),false);
});
