import * as THREE from 'three';
import type {Builder} from './builder';

// Approximate contact shade only in the immediate vicinity of a raised
// binding. Preserve the albedo texture and never shade the casting layer.
export function bindingOcclusion(b:Builder){
  const meshes=b.group.children.filter((o):o is THREE.Mesh=>o instanceof THREE.Mesh);
  // A plain shirt hem has no overlapping textile stack.
  if(!meshes.some(m=>m.name==='robe_apron'))return;
  const radius=.033, bins=new Map<number,THREE.Vector3[]>();
  const key=(x:number,y:number,z:number)=>x+y*128+z*16384;
  const paths=[
    [/outer_robe_panel_/,/^(robe_lining_|robe_inner_skirt|robe_apron)/],
    [/robe_lining_|robe_apron/,/^(robe_inner_skirt|trouser_)/],
    [/jacket_front_|collar_|robe_trim_/,/^(robe_inner_tunic|robe_yoke)/],
    [/jacket_tail/,/^trouser_/]
  ] as const;
  const colors=new Map<THREE.Mesh,Float32Array>();
  for(const [caster,receiver] of paths){
    bins.clear();
    for(const m of meshes){
      if(!m.name.startsWith('seam_')||!caster.test(m.name))continue;
      const p=m.geometry.attributes.position;
      for(let i=0;i<p.count;i+=3){
        const q=new THREE.Vector3().fromBufferAttribute(p,i);
        const id=key(Math.floor(q.x/radius),Math.floor(q.y/radius),Math.floor(q.z/radius));
        const bin=bins.get(id);
        if(bin)bin.push(q);else bins.set(id,[q]);
      }
    }
    if(!bins.size)continue;
    const q=new THREE.Vector3();
    for(const m of meshes){
      if(!receiver.test(m.name)||m.geometry.hasAttribute('color'))continue;
      const p=m.geometry.attributes.position;
      const rgb=colors.get(m)??new Float32Array(3*p.count).fill(1);
      for(let i=0;i<p.count;i++){
        q.fromBufferAttribute(p,i);
        const cell=key(Math.floor(q.x/radius),Math.floor(q.y/radius),Math.floor(q.z/radius));
        let d=radius*radius;
        for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
          const bin=bins.get(cell+key(x,y,z));
          if(bin)for(const pt of bin)d=Math.min(d,q.distanceToSquared(pt));
        }
        const shade=1-.44*(1-d/(radius*radius))**2;
        rgb[3*i]=rgb[3*i+1]=rgb[3*i+2]=Math.min(rgb[3*i],shade);
      }
      colors.set(m,rgb);
    }
  }
  for(const [m,rgb] of colors){
    m.geometry.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    const shaded=(mat:THREE.Material)=>{
      const copy=mat.clone();copy.vertexColors=true;return copy;
    };
    m.material=Array.isArray(m.material)?m.material.map(shaded):shaded(m.material);
  }
}
