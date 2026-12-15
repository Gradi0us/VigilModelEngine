import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as THREE from 'three';
import {build} from 'esbuild';

const result=await build({entryPoints:['apps/web-studio/src/offline/fitted/review.ts'],bundle:true,write:false,format:'esm',
  plugins:[{name:'use-test-three',setup(b){
    b.onResolve({filter:/^three$/},()=>({path:import.meta.resolve('three'),external:true}));
  }}]});
const {review}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
globalThis.OffscreenCanvas=class{
  constructor(width,height){this.width=width;this.height=height;}
  getContext(){return this;}
  putImageData(){} fillRect(){} drawImage(){}
  getImageData(){return {data:new Uint8ClampedArray(256*512*4)}}
  convertToBlob(){assert.equal(this.width,768);assert.equal(this.height,1536);return new Blob()}
};
const source={image:{width:256,height:512},mask:new Uint8Array(256*512).fill(1),bounds:{h:512,y:0},warnings:[]};
function fixture(z){
  const group=new THREE.Group();
  group.userData.fit={measurements:{axis:128}};
  const m=new THREE.Mesh(new THREE.PlaneGeometry(.38,1,4,6).translate(0,.9,z));
  m.name='jacket_back_L';group.add(m);
  return {group,p:m.geometry.attributes.position};
}
test('a local edit leaves the front untouched and stops on a repeated vote',async()=>{
  const {group,p}=fixture(-.1);
  globalThis.fetch=async()=>Response.json({correction:'deeper_back'});
  await review(group,source,3);
  assert.deepEqual(group.userData.reviewAngles,[0,45,90,135,180,225,270,315]);
  assert.deepEqual(group.userData.review.map(r=>r.accepted),[true,false]);
  assert.ok(Math.abs(p.getZ(0)+.1035)<1e-6);
  const front=fixture(.11);
  await review(front.group,source,1);
  assert.ok(Math.abs(front.p.getZ(0)-.11)<1e-6);
});
test('discard the candidate when the front projection deteriorates',async()=>{
  const {group,p}=fixture(-.99);
  const before=p.array.slice();
  globalThis.fetch=async()=>Response.json({correction:'deeper_back'});
  await review(group,source,3);
  assert.deepEqual(group.userData.review.map(r=>r.accepted),[false]);
  assert.deepEqual(p.array,before);
});
test('unknown edits and offline review cannot alter the character',async()=>{
  const {group,p}=fixture(-.1);
  const before=p.array.slice();
  globalThis.fetch=async()=>Response.json({correction:'__proto__'});
  await review(group,source,3);
  globalThis.fetch=async()=>new Response('',{status:503});
  await assert.rejects(review(group,source,1));
  assert.deepEqual(p.array,before);
});
