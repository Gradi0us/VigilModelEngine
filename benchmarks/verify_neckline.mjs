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
  // Intersect the actual exported triangles with the sagittal plane
  // and take the frontmost hit at each height, including subdivision.
  const idx=read(primitive('head_face').indices);
  const front=[];
  for(let row=0;row<=16;row++){
    const y=fit.bodyHeight*(1-fit.chin-.016-row*.002);
    let z=-Infinity;
    for(let i=0;i<idx.length;i+=3){
      const a=3*idx[i],b=3*idx[i+1],c=3*idx[i+2];
      const ax=p[a]-p[c],bx=p[b]-p[c],ay=p[a+1]-p[c+1],by=p[b+1]-p[c+1];
      const x=axis-p[c],t=y-p[c+1],det=ax*by-ay*bx;
      if(Math.abs(det)<1e-14)continue;
      const u=(x*by-bx*t)/det,v=(ax*t-x*ay)/det;
      if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001)
        z=Math.max(z,u*p[a+2]+v*p[b+2]+(1-u-v)*p[c+2]);
    }
    assert.ok(Number.isFinite(z));front.push(1000*z);
  }
  const rise=front.at(-1)-front[0];
  const gaps=[];
  for(const side of ['L','R']){
    if(!node('collar_'+side))continue;
    const cloth=read(primitive('collar_'+side).attributes.POSITION);
    assert.ok(cloth.every(Number.isFinite));
    // Original exterior grid survives subdivision. Compare the front edge
    // depth of adjacent cross sections through the turn onto the chest.
    const z=j=>cloth[3*(7*(36-j)+(side==='L'?0:6))+2]*1000;
    for(let j=10;j<=18;j++)gaps.push(Math.abs(z(j)-z(j-1)));
  }
  const step=Math.max(0,...gaps);
  console.log(file,{flareMm:+rise.toFixed(2),collarStepMm:gaps.length?+step.toFixed(2):null});
  if(!process.env.VIGIL_BASELINE){
    assert.ok(rise>=0&&rise<16,'excessive neck flare');
    assert.ok(front.slice(1).every((z,i)=>Math.abs(z-front[i])<3),'abrupt throat contour');
  }
}
