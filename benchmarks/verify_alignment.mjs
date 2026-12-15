import fs from 'node:fs';
import assert from 'node:assert/strict';
const files=process.argv.slice(2);
assert.ok(files.length);
for(const file of files){
  const b=fs.readFileSync(file),len=b.readUInt32LE(12);
  const g=JSON.parse(b.subarray(20,20+len));
  function read(id){
    const a=g.accessors[id],v=g.bufferViews[a.bufferView];
    const View=({5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType];
    return new View(b.buffer,b.byteOffset+28+len+(v.byteOffset||0)+(a.byteOffset||0),
      a.count*({SCALAR:1,VEC2:2,VEC3:3,VEC4:4})[a.type]);
  }
  const node=name=>g.nodes.find(n=>n.name===name);
  const primitive=name=>g.meshes[node(name).mesh].primitives[0];
  const fit=g.nodes.find(n=>n.extras?.fit).extras.fit.measurements;
  const axis=fit.offset*fit.bodyHeight;
  const p=read(primitive('head_face').attributes.POSITION);
  const centreError=Math.max(...[10,168,152].map(i=>Math.abs(p[i*3]-axis)));
  const eyeRoll=Math.abs(p[33*3+1]-p[263*3+1]);
  const offset=Math.abs(fit.headOffset-fit.offset)*fit.bodyHeight;
  console.log(file,{offsetMm:offset*1000,centreMm:centreError*1000,eyeHeightDeltaMm:eyeRoll*1000});
  if(process.env.VIGIL_BASELINE)continue;
  assert.ok(centreError<.001 && eyeRoll<.001 && offset<1e-6);
  assert.ok(Math.abs((node('neck').translation[0]??0)-axis)<1e-6);
  assert.ok(Math.abs(node('head').translation[0])<1e-6);
  assert.ok(node('head').translation[1]>0);
  assert.ok(!g.nodes.some(n=>/^(ear_fold|helix)_/.test(n.name)));
  for(const name of ['ear_-1','ear_1']){
    const mesh=primitive(name),idx=read(mesh.indices),edges=new Map();
    const coords=read(mesh.attributes.POSITION),colors=read(mesh.attributes.COLOR_0);
    assert.ok(coords.every(Number.isFinite)&&colors.every(Number.isFinite));
    const skin=g.skins[node(name).skin];
    const joints=read(mesh.attributes.JOINTS_0),weights=read(mesh.attributes.WEIGHTS_0);
    for(let i=0;i<weights.length;i++)if(weights[i]>0)
      assert.equal(g.nodes[skin.joints[joints[i]]].name,'head');
    for(let i=0;i<idx.length;i++){
      const a=idx[i],b=idx[i-i%3+(i+1)%3],key=Math.min(a,b)*coords.length+Math.max(a,b);
      const entry=edges.get(key)??{uses:0,orientation:0};
      entry.uses++;entry.orientation+=Math.sign(a-b);edges.set(key,entry);
    }
    for(const edge of edges.values())assert.ok(edge.uses===2&&edge.orientation===0);
  }
}
