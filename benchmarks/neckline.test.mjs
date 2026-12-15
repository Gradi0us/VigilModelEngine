import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const result=await build({entryPoints:['apps/web-studio/src/offline/fitted/robe.ts'],bundle:true,write:false,format:'esm'});
const {fittedRobe}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));

test('neck rings, V opening and lapel continuity across head proportions',()=>{
  for(const chin of [.095,.127,.165,.21]){
    const grids={},rings={},weights={};
    const fit={chin,faceHeight:.08,shift:()=>.004,headOffset:.004,offset:.004,shoulder:.115,
      belt:.38,waist:.065,hem:.1,style:{}};
    const b={h:1.8,f:fit,cfg:{},detail:24,group:{getObjectByName:()=>undefined},
      sheet:(name,n,k,fn)=>grids[name]=fn,tube:(name,rows,mat,w)=>{rings[name]=rows;weights[name]=w;},
      trim:{clone:()=>({color:{lerp:()=>{}}})},ivory:{}};
    fittedRobe(b,{});
    for(const name of ['neck','body_torso']){
      const rows=rings[name];
      assert.ok(rows.every(([y],i)=>i===0||y>rows[i-1][0]));
    }
    assert.deepEqual(weights.neck(0,(1-chin-.06)*b.h),['neck','chest',1]);
    for(const side of ['L','R']){
      const fn=grids['collar_'+side];
      for(const u of [0,.5,1]){
        const before=fn(u,.5),after=fn(u,.5000001);
        assert.ok(Math.hypot(...before.map((v,i)=>v-after[i]))<1e-6);
      }
      const edge=side==='L'?0:1;
      assert.ok(fn(edge,.5)[1]-fn(edge,.25)[1]>.03);
      assert.ok(Math.abs(fn(edge,.5)[0]-fit.offset)<1e-6);
    }
  }
});
