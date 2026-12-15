import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as THREE from 'three';
import {build} from 'esbuild';

const fitted='./apps/web-studio/src/offline/fitted/';
const code=await build({stdin:{contents:['semantic','visibility','rearFill'].map(n=>'export * from "'+fitted+n+'";').join('\n'),resolveDir:process.cwd()},
  bundle:true,write:false,format:'esm',plugins:[{name:'three',setup(b){
    b.onResolve({filter:/^three$/},()=>({path:import.meta.resolve('three'),external:true}));
  }}]});
const {owners,blocked,textureBack,auditViews,fillSeam}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].contents).toString('base64'));

test('skin, face and hair block any contaminated interpolation footprint',()=>{
  for(const id of [2,11,14]){
    const spec={width:2,height:2,classes:Buffer.from([4,7,4,id]).toString('base64')};
    const a=owners(spec,4,4);
    assert.ok(blocked(a,1.1,1.2,4));
    assert.ok(!blocked(a,0,0,4));
    assert.equal(owners(spec,4,8),undefined);
    assert.equal(owners({...spec,classes:'bad'},4,4),undefined);
  }
});

test('transfer excludes measured and extended UV samples',()=>{
  const data=new Uint8Array(4*64).fill(128),painted=new Uint8Array(64);
  painted[0]=1;painted[1]=2;
  assert.equal(textureBack({n:2,tile:[12,12,12,12]},data,painted,8,8,false),62);
  assert.deepEqual([...data.slice(0,8)],Array(8).fill(128));
});

function seamFixture(){
  const group=new THREE.Group(),m=new THREE.Mesh();
  m.name='jacket_back_L';
  const texels=new Uint8Array(64*64*4).fill(100);
  m.material.map=new THREE.DataTexture(texels,64,64);
  m.userData.observedUV32=Array(32).fill(1<<16);
  group.add(m);
  return {group,m,texels};
}

test('LaMa cannot modify measured coverage cells',async t=>{
  const {group,m,texels}=seamFixture();
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array(512*512*3).fill(124)));
  await fillSeam(group);
  assert.equal(texels[32*4],100);
  assert.ok(texels[31*4]>100);
  assert.ok(m.userData.completion.seam.changed>0);
});

test('LaMa 409 busy is retried with an identical body',async t=>{
  const {group,m,texels}=seamFixture();
  const bodies=[];
  const fetch=t.mock.method(globalThis,'fetch',async(_url,init)=>{
    bodies.push(Buffer.from(init.body));
    return bodies.length===1?new Response('busy',{status:409}):new Response(new Uint8Array(512*512*3).fill(124));
  });
  await fillSeam(group);
  assert.equal(fetch.mock.callCount(),2);
  assert.ok(bodies[0].equals(bodies[1]));
  assert.equal(texels[32*4],100);
  assert.ok(texels[31*4]>100);
  assert.ok(m.userData.completion.seam.changed>0);
});

test('eight view audit leaves visible hand and front silhouette intact',()=>{
  const group=new THREE.Group();
  const hand=new THREE.Mesh(new THREE.BoxGeometry(.08,.15,.04));
  hand.name='body_hand_L';group.add(hand);
  const original=hand.geometry.attributes.position.array.slice();
  auditViews(group);
  assert.equal(group.userData.visibilityAudit.views,8);
  assert.equal(group.userData.visibilityAudit.verticesMoved,0);
  assert.deepEqual(hand.geometry.attributes.position.array,original);
});

test('a small enclosed breakthrough is covered without moving the inner mesh',()=>{
  const group=new THREE.Group();
  const outer=new THREE.Mesh(new THREE.BoxGeometry(1,1.8,.04,150,240,1));
  outer.name='outer_robe_panel_L';
  const lining=new THREE.Mesh(new THREE.PlaneGeometry(.035,.03));
  lining.name='robe_lining_L';
  lining.geometry.translate(0,0,.021);
  group.add(outer,lining);
  const orig=lining.geometry.attributes.position.array.slice();
  auditViews(group);
  const record=group.userData.visibilityAudit;
  assert.ok(record.before.liningIslands>record.after.liningIslands,JSON.stringify(record));
  assert.equal(record.frontSilhouetteDeltaPx,0);
  assert.deepEqual(lining.geometry.attributes.position.array,orig);
});
