// Measure sagittal ankle deviation from uniform travel, in model millimetres.
import fs from 'node:fs';
import {Vector3,Quaternion} from 'three';
for(const file of process.argv.slice(2)){
  const b=fs.readFileSync(file),len=b.readUInt32LE(12);
  const g=JSON.parse(b.subarray(20,20+len)),names=g.nodes.map(n=>n.name);
  const data=i=>{
    const a=g.accessors[i],v=g.bufferViews[a.bufferView];
    return new Float32Array(b.buffer,b.byteOffset+28+len+(v.byteOffset||0)+(a.byteOffset||0),a.count*4);
  };
  for(const clip of g.animations.filter(c=>/^(Walk|Run)_Cycle$/.test(c.name))){
    const rotations=new Map(clip.channels.filter(c=>c.target.path==='rotation').map(c=>
      [names[c.target.node],data(clip.samplers[c.sampler].output)]));
    const error=[];
    for(const side of ['L','R']){
      const samples=[];
      for(let frame=0;frame<=20;frame++){
        const pos=new Vector3(),q=new Quaternion();
        for(const name of ['hips','thigh_'+side,'calf_'+side,'foot_'+side]){
          if(name!=='hips')pos.add(new Vector3(...g.nodes[names.indexOf(name)].translation).applyQuaternion(q));
          if(name.startsWith('foot'))break;
          q.multiply(new Quaternion().fromArray(rotations.get(name),4*(frame+(side==='R'?20:0))));
        }
        samples.push(pos.z);
      }
      samples.forEach((z,i)=>error.push(z-samples[0]-(samples[20]-samples[0])*i/20));
    }
    console.log(file,clip.name,(1000*Math.sqrt(error.reduce((s,x)=>s+x*x,0)/error.length)).toFixed(2),'mm RMS');
  }
}
