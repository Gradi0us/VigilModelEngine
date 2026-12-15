import * as THREE from 'three';

export class ViewLOD{
  private worker?:Worker;
  private entries:{g:THREE.BufferGeometry;full:THREE.BufferAttribute;levels:THREE.BufferAttribute[]}[]=[];
  clear(){
    this.worker?.terminate();
    for(const {g,full,levels} of this.entries){
      for(const level of levels){g.setIndex(level);g.dispose();}
      g.setIndex(full);
    }
    this.entries=[];
  }
  prepare(meshes:THREE.Mesh[],total:number){
    if(total<200000)return;
    const data=meshes.flatMap(({geometry:g})=>{
      if(!g.index||g.groups.length>1)return [];
      const id=this.entries.push({g,full:g.index,levels:[]})-1;
      return [{positions:new Float32Array(g.attributes.position.array),indices:new Uint32Array(g.index.array),id,total}];
    });
    const worker=this.worker=new Worker(new URL('./lod.worker.ts',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      if(this.worker===worker&&this.entries[data.id])this.entries[data.id].levels=data.levels.map((a:Uint32Array)=>new THREE.BufferAttribute(a,1));
    };
    worker.postMessage(data,data.flatMap(x=>[x.positions.buffer,x.indices.buffer]));
  }
  draw(distance:number,render:()=>void){
    const low=navigator.hardwareConcurrency<=4;
    const level=distance>10?3:distance>6?2:distance>3.5?(low?2:1):distance>2?(low?1:0):-1;
    if(level<0)return render();
    for(const {g,levels,full} of this.entries)g.setIndex(levels[level]??full);
    try{render();}finally{for(const {g,full} of this.entries)g.setIndex(full);}
  }
}
