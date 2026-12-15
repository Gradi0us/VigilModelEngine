import fs from 'node:fs';
import assert from 'node:assert/strict';
const files=process.argv.slice(2);
assert.ok(files.length);
for(const file of files){
  const b=fs.readFileSync(file),len=b.readUInt32LE(12);
  const g=JSON.parse(b.subarray(20,20+len));
  function read(id){
    const a=g.accessors[id],v=g.bufferViews[a.bufferView];
    const View=({5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType];
    return new View(b.buffer,b.byteOffset+28+len+(v.byteOffset||0)+(a.byteOffset||0),
      a.count*({SCALAR:1,VEC2:2,VEC3:3,VEC4:4})[a.type]);
  }
  const head=g.nodes.find(n=>n.name==='head_face');
  assert.equal(head.extras.continuousHead.albedo,'landmark-paint-v1');
  assert.ok(!g.nodes.some(n=>n.mesh!=null&&['neck','head_rear'].includes(n.name)));
  const [mesh,...rest]=g.meshes[head.mesh].primitives;
  assert.equal(rest.length,0);
  const p=read(mesh.attributes.POSITION),edges=new Map(),size=p.length/3;
  const idx=read(mesh.indices);
  for(let i=0;i<idx.length;i++){
    const a=idx[i],b=idx[i-i%3+(i+1)%3];
    const key=Math.min(a,b)*size+Math.max(a,b);
    edges.set(key,(edges.get(key)||0)+1);
  }
  const open=[...edges.keys()].filter(key=>edges.get(key)===1);
  const chin=p[3*152+1];
  const high=open.filter(key=>Math.max(p[Math.floor(key/size)*3+1],p[(key%size)*3+1])>chin-.03);
  const bad=[...edges.values()].filter(n=>n>2).length;
  console.log(file, {vertices:size,open:open.length,aboveBase:high.length,nonManifold:bad});
  assert.equal(high.length,0);
  assert.equal(bad,0);
  assert.ok(p.every(Number.isFinite));
  assert.ok(read(mesh.attributes.TEXCOORD_0).every(t=>t>=0&&t<=1));
  for(const t of mesh.targets||[])assert.ok(read(t.POSITION).every(Number.isFinite));
}
