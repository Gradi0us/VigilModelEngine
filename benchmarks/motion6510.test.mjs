import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {build} from 'esbuild';

const result=await build({stdin:{resolveDir:'apps/web-studio/src/offline',contents:
  "export * from './geometry/rig';export * from './fitted/allocate';export * from './fitted/clothWeights'"},
  bundle:true,write:false,format:'esm',plugins:[{name:'three',setup(b){
    b.onResolve({filter:/^three$/},()=>({path:import.meta.resolve('three'),external:true}));
  }}]});
const {characterRig,allocate,bindLongRobe}=await import('data:text/javascript;base64,'+
  Buffer.from(result.outputFiles[0].contents).toString('base64'));

function fixture(sway=1){
  const group=new THREE.Group();
  const rig=characterRig(group,.18,undefined,sway);
  rig.joint('drape_L',[.25,.92,0],'forearm_L');
  for(const name of ['body_leg_L','robe_inner_skirt','outer_robe_panel_L','sleeve_L','seam_hem_outer_robe_panel_L','head_face']){
    const geometry=new THREE.PlaneGeometry(.4,.8,4,8).translate(0,.55,.12);
    rig.add(name,geometry,new THREE.MeshBasicMaterial(),()=>['hips']);
  }
  rig.finish();
  return group;
}

test('per-layer budgets replace only the requested shares and preserve skinning',()=>{
  const run=clothTriangles=>{
    const group=fixture();
    allocate({group,cfg:{polyBudget:1800,clothTriangles}});
    bindLongRobe(group);
    for(const mesh of group.children.filter(m=>m.isMesh)){
      const {skinIndex,skinWeight,position}=mesh.geometry.attributes;
      assert.equal(skinIndex.count,position.count);
      if(mesh.name.startsWith('seam_'))assert.ok(Array.from(skinIndex.array).some(id=>mesh.skeleton.bones[id].name.startsWith('fabric_outer_')));
      for(let i=0;i<position.count;i++){
        let sum=0;
        for(let j=0;j<4;j++){
          assert.ok(skinIndex.array[i*4+j]<mesh.skeleton.bones.length);
          sum+=skinWeight.array[i*4+j];
        }
        assert.ok(Math.abs(sum-1)<1e-5);
      }
    }
    return group.userData.budget.layers;
  };
  const basic=run({}),custom=run({panels:1234,sleeves:1,trousers:5000});
  assert.equal(custom.panels.actual,1234);
  assert.equal(custom.skirt.actual,basic.skirt.actual);
  assert.equal(custom.sleeves.actual,custom.sleeves.base);
  assert.equal(custom.trousers,undefined);
  assert.throws(()=>run({lining:0,panels:Infinity}));
});

test('locomotion tracks bind to bones, loop and compensate the cuff',()=>{
  for(const gain of [0,1]){
    const group=fixture(gain);
    bindLongRobe(group,gain);
    const outer=group.getObjectByName('outer_robe_panel_L');
    const inner=group.getObjectByName('robe_inner_skirt');
    assert.notEqual(outer.geometry.attributes.skinIndex.getX(0),inner.geometry.attributes.skinIndex.getX(0));
    const jump=group.animations.find(c=>c.name==='Jump_Cycle');
    const height=jump.tracks.find(t=>t.name==='hips.position').values.filter((_,i)=>i%3===1);
    assert.ok(Math.min(...height)<.75&&Math.max(...height)>1.14);
    assert.ok(jump.tracks.find(t=>t.name==='upperarm_L.position').values[1]<
      jump.tracks.find(t=>t.name==='upperarm_L.position').values[3*21+1]);
    const mixer=new THREE.AnimationMixer(group);
    for(const name of ['Walk_Cycle','Run_Cycle','Climb_Cycle','Squat_Test','Jump_Cycle']){
      const clip=group.animations.find(c=>c.name===name);
      assert.ok(clip.validate());
      assert.equal(new Set(clip.tracks.map(t=>t.name)).size,clip.tracks.length);
      for(const track of clip.tracks){
        const size=track.getValueSize();
        assert.ok(group.getObjectByName(track.name.split('.')[0]).isBone);
        for(let i=0;i<size;i++)assert.ok(Math.abs(track.values[i]-track.values.at(i-size))<1e-5);
      }
      mixer.clipAction(clip).play();
      for(let i=0;i<12;i++){
        mixer.update(clip.duration/12);
        const cuff=group.getObjectByName('drape_L').getWorldQuaternion(new THREE.Quaternion());
        assert.ok(cuff.angleTo(new THREE.Quaternion())<.16);
        if(!gain)assert.ok(group.getObjectByName('cloth_hem_L').quaternion.angleTo(new THREE.Quaternion())<1e-5);
      }
      mixer.stopAllAction();
    }
  }
});
