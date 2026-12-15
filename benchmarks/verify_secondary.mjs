// Audit tracks actually exported to a Vigil GLB, including expression channels.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const files=process.argv.slice(2);
assert.ok(files.length);
for(const file of files){
  const b=fs.readFileSync(file);
  const len=b.readUInt32LE(12);
  const g=JSON.parse(b.subarray(20,20+len));
  const data=i=>{
    const a=g.accessors[i],v=g.bufferViews[a.bufferView];
    assert.equal(a.componentType,5126);
    return new Float32Array(b.buffer,b.byteOffset+28+len+(v.byteOffset||0)+(a.byteOffset||0),a.count*({VEC3:3,VEC4:4,SCALAR:1})[a.type]);
  };
  const names=g.nodes.map(n=>n.name),hair=names.includes('hair_ponytail');
  const counts={};
  const face=g.nodes.find(n=>n.name==='head_face');
  assert.deepEqual(g.meshes[face.mesh].extras.targetNames,['Blink','JawRelax','BrowLift','CheekLift','LipCorner','Squint']);
  for(const name of ['Idle_Breathing','Walk_Cycle','Run_Cycle','Climb_Cycle','Squat_Test','Jump_Cycle']){
    const anim=g.animations.find(x=>x.name===name);
    const tracks=new Map();
    for(const channel of anim.channels){
      const sampler=anim.samplers[channel.sampler];
      const key=names[channel.target.node]+'.'+channel.target.path;
      assert.ok(!tracks.has(key),key);
      const v=data(sampler.output),times=data(sampler.input);
      const stride=v.length/times.length;
      assert.ok(v.every(Number.isFinite));
      for(let i=0;i<stride;i++)assert.ok(Math.abs(v[i]-v.at(i-stride))<.0001,key+' '+name);
      tracks.set(key,v);
    }
    if(hair){
      const a=tracks.get('tress_1_10.translation'),b=tracks.get('tress_5_10.translation');
      assert.ok(a.some((v,i)=>Math.abs(v-b[i])>.0001));
      if(name==='Run_Cycle')assert.ok(a.some((v,i)=>Math.abs(v-a[i%3])>.001));
    }
    for(const n of names.filter(n=>n?.startsWith('inertia_'))){
      const v=tracks.get(n+'.rotation');
      assert.ok(v&&v.length>=260,n);
      if(name==='Run_Cycle')assert.ok(v.some((x,i)=>Math.abs(x-v[i%4])>1e-5),n);
    }
    const f=tracks.get('head_face.weights');
    assert.ok(f.some((v,i)=>i%6===1&&v>.07));
    if(name==='Idle_Breathing')assert.ok(f.some((v,i)=>i%6===0&&v>.9));
    if(name!=='Idle_Breathing')assert.ok([...tracks.keys()].some(n=>n.startsWith('digit_')));
    counts[name]=tracks.size;
  }
  console.log(file,counts.Jump_Cycle,'jump tracks',hair?'long hair':'short hair');
}
