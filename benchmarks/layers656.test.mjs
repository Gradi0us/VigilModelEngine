import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as THREE from 'three';
import {build} from 'esbuild';

const result=await build({entryPoints:['apps/web-studio/src/offline/fitted/occlusion.ts'],bundle:true,write:false,format:'esm',
  plugins:[{name:'use-test-three',setup(b){
    b.onResolve({filter:/^three$/},()=>({path:import.meta.resolve('three'),external:true}));
  }}]});
const {bindingOcclusion}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));

for(const multi of [false,true]){
  test('contact shade stays on the receiving layer, multi='+multi,()=>{
    const group=new THREE.Group(),base=new THREE.MeshStandardMaterial();
    const panel=(name,xs)=>{
      const g=new THREE.BufferGeometry().setFromPoints(xs.map(x=>new THREE.Vector3(x,1,.12)));
      const m=new THREE.Mesh(g,multi?[base,base]:base);
      m.name=name;
      group.add(m);
      return m;
    };
    const edge=panel('seam_hem_outer_robe_panel_L',[.031]);
    const lining=panel('robe_lining_L',[.034,.053,.15]);
    const skin=panel('neck',[.031]);
    bindingOcclusion({group});
    assert.equal(lining.geometry.attributes.color,undefined);
    panel('robe_apron',[.04]);
    bindingOcclusion({group});
    const rgb=lining.geometry.attributes.color;
    assert.ok(rgb.getX(0)<rgb.getX(1)&&rgb.getX(1)<rgb.getX(2));
    assert.equal(rgb.getX(2),1);
    assert.equal(skin.geometry.attributes.color,undefined);
    assert.equal(edge.geometry.attributes.color,undefined);
    assert.equal(base.vertexColors,false);
    assert.ok((multi?lining.material:[lining.material]).every(m=>m.vertexColors));
  });
}
