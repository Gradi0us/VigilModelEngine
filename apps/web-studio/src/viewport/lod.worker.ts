import {MeshoptSimplifier} from 'meshoptimizer';
self.onmessage=async({data}:{data:{positions:Float32Array;indices:Uint32Array;id:number;total:number}[]})=>{
  await MeshoptSimplifier.ready;
  for(const {positions,indices,id,total} of data){
    const levels=[150000,75000,30000,12000].map(budget=>{
      const target=3*Math.max(12,Math.floor(indices.length/3*budget/total));
      if(target>=indices.length)return indices.slice();
      return MeshoptSimplifier.simplify(indices,positions,3,target,.05)[0];
    });
    self.postMessage({id,levels},{transfer:levels.map(level=>level.buffer)});
  }
  self.close();
};
