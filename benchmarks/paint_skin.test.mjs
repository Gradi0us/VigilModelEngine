import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['apps/web-studio/src/offline/fitted/paintSkin.ts'],bundle:true,write:false,format:'esm'});
const {paintSkin}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
test('repaint discards hair and shadows outside landmarks while retaining eye detail',()=>{
  const uv=Array(478*2).fill(.5);
  uv[21]=.1;uv[305]=.9;
  for(const id of [107,55,105,52,70,46,336,285,334,282,300,276])uv[id*2+1]=.4;
  const render=(color)=>{
    const data=new Uint8Array(100*100*4).fill(color);
    paintSkin(data,new Uint16Array(10000).fill(1),uv,100,[.8,.6,.4]);
    return data;
  };
  const dark=render(0),light=render(255);
  assert.deepEqual(dark.slice(0,400*35),light.slice(0,400*35));
  assert.equal(dark[5050*4],0);
  assert.equal(light[5050*4],255);
  assert.equal(dark[3],255);
});

test('brow thickness follows measured dark profiles on each side',()=>{
  const uv=Array(478*2).fill(.6);
  uv[21]=.1;uv[305]=.9;
  for(const [id,x] of [[107,.43],[55,.43],[105,.34],[52,.34],[70,.25],[46,.25],
                        [336,.57],[285,.57],[334,.66],[282,.66],[300,.75],[276,.75]]){
    uv[id*2]=x;uv[id*2+1]=.35;
  }
  const n=400,pixels=new Uint8Array(n*n*4).fill(190);
  for(let y=132;y<148;y++){
    for(let x=90;x<310;x++){
      if(x<200&&(y<138||y>=142))continue;
      pixels.fill(40,(y*n+x)*4,(y*n+x+1)*4);
    }
  }
  paintSkin(pixels,new Uint16Array(n*n).fill(1),uv,n,[.8,.75,.7]);
  const thickness=x=>Array.from({length:36},(_,i)=>pixels[((122+i)*n+x)*4]).filter(v=>v<150).length;
  assert.ok(thickness(136)>0);
  assert.ok(thickness(264)>thickness(136));
});
