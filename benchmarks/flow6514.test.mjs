import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {build} from 'esbuild';
const source=await build({stdin:{resolveDir:'apps/web-studio/src',contents:
  "export * from './viewport/FlowDynamics';export * from './offline/geometry/stance'"},
  bundle:true,write:false,format:'esm',plugins:[{name:'three',setup(b){
    b.onResolve({filter:/^three$/},()=>({path:import.meta.resolve('three'),external:true}));
  }}]});
const {FlowDynamics,solveLeg,ankleOf}=await import('data:text/javascript;base64,'+Buffer.from(source.outputFiles[0].contents).toString('base64'));
function fixture(gain=1){
  const root=new T.Group();
  root.userData.secondary={method:'flow-14',gain};
  const bone=name=>{const b=new T.Bone();b.name=name;root.add(b);return b};
  const head=bone('head'),tip=bone('tress_12_15'),base=bone('tress_12_0'),jewel=bone('inertia_pendant_C');
  const cloth=['skirt','apron','lining','outer'].map(k=>[0,1].map(i=>bone('fabric_'+k+'_0_'+i)));
  return {flow:new FlowDynamics(root),head,tip,base,cloth,jewel};
}
test('ankle solver reaches feasible targets and limits overextension',()=>{
  for(const z of [-.24,0,.24]){
    const {a,k}=solveLeg(z,-.68);
    const p=ankleOf(0,a,k);
    assert.ok(k>0&&Math.abs(p.z-z)<1e-6&&Math.abs(p.y+.68)<1e-6);
  }
  assert.ok(Number.isFinite(solveLeg(4,0).a));
});
test('four fabric envelopes stay ordered, motion restores without drift',()=>{
  const {flow,head,tip,base,cloth,jewel}=fixture();
  for(let i=0;i<420;i++){
    flow.restore();
    assert.equal(tip.position.length(),0);
    head.position.x=.05*Math.sin(.13*i);
    flow.update(i===200?.4:1/90,'Run_Cycle');
    assert.equal(base.position.length(),0);
    for(const side of [0,1]){
      let inner=0;
      for(const layer of cloth){
        const z=layer[side].position.z*(side?-1:1);
        assert.ok(z>=inner&&z<=.042);
        inner=z;
      }
    }
  }
  assert.ok(tip.position.length()>.0001&&Math.abs(jewel.quaternion.z)>.00001);
  flow.reset();
  assert.equal(jewel.quaternion.w,1);
  assert.equal(tip.position.length(),0);
});
test('disabled simulation and paused clips keep rest pose',()=>{
  for(const gain of [0,1]){
    const {flow,tip}=fixture(gain);
    flow.update(gain?0:.05,'Run_Cycle');
    assert.equal(tip.position.length(),0);
  }
});
test('fixed step gives same residual at 30 and 144 Hz for steady wind',()=>{
  const samples=[30,144].map(fps=>{
    const {flow,tip}=fixture();
    for(let i=0;i<fps*2;i++)flow.update(1/fps,'Run_Cycle');
    return tip.position;
  });
  assert.ok(samples[0].distanceTo(samples[1])<.001);
});
