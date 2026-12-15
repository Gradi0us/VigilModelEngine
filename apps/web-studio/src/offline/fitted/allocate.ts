import * as THREE from 'three';
import type {Builder} from './builder';

// Bisect shared edges together, including partial final passes. Preserve skin
// indices as categories and interpolate only their corresponding weights.
function refine(mesh:THREE.Mesh,goal:number){
  const g=mesh.geometry;
  const attrs=Object.entries(g.attributes).filter(([k])=>k!=='normal'&&k!=='skinIndex'&&k!=='skinWeight');
  const arrays:Record<string,number[]>={};
  for(const [key,a] of attrs)arrays[key]=Array.from(a.array);
  const pos=arrays.position,skin=Array.from(g.attributes.skinIndex.array),wt=Array.from(g.attributes.skinWeight.array);
  let triangles=Array.from(g.index!.array);
  const head=mesh.name==='head_face',fabric=/^(robe_|sleeve_|outer_|jacket_|trouser_)/.test(mesh.name);
  // Pair keys stay unique when a panel crosses 2^20 vertices.
  const key=(a:number,b:number)=>Math.max(a,b)**2+Math.min(a,b);
  while(triangles.length/3<goal-1){
    const normals=g.attributes.normal;
    const edges=new Map<number,{a:number;b:number;score:number;uses:number;mid:number}>();
    for(let i=0;i<triangles.length;i++){
      const a=triangles[i],b=triangles[i%3===2?i-2:i+1],id=key(a,b),old=edges.get(id);
      if(old){old.uses++;continue;}
      const u=new THREE.Vector3().fromBufferAttribute(normals,a),v=new THREE.Vector3().fromBufferAttribute(normals,b);
      const length=(pos[3*a]-pos[3*b])**2+(pos[3*a+1]-pos[3*b+1])**2+(pos[3*a+2]-pos[3*b+2])**2;
      edges.set(id,{a,b,score:length*(1+3*(1-u.dot(v))),uses:1,mid:-1});
    }
    let left=goal-triangles.length/3;
    const all=[...edges.values()];
    if(left<triangles.length)all.sort((a,b)=>b.score-a.score);
    for(const e of all){
      if(left<=0)break;
      if(e.uses>left)continue;
      left-=e.uses;
      const {a,b}=e;
      const mid=e.mid=pos.length/3;
      for(const [k,attr] of attrs){
        const n=attr.itemSize,ar=arrays[k];
        for(let j=0;j<n;j++)ar.push((ar[n*a+j]+ar[n*b+j])*.5);
      }
      // Hermite midpoint projected onto the endpoint tangent planes.
      if(e.uses===2){
        const na=new THREE.Vector3().fromBufferAttribute(normals,a),nb=new THREE.Vector3().fromBufferAttribute(normals,b);
        const ab=new THREE.Vector3().fromArray(pos,b*3).sub(new THREE.Vector3().fromArray(pos,a*3));
        if(na.dot(nb)>.35){
          const delta=na.multiplyScalar(-na.dot(ab)).addScaledVector(nb,nb.dot(ab)).multiplyScalar(.125);
          delta.clampLength(0,head?.0015:.0009);
          if(head&&!mesh.userData.continuousHead){delta.x=0;delta.y=0;}
          pos[3*mid]+=delta.x;pos[3*mid+1]+=delta.y;pos[3*mid+2]+=delta.z;
        }
      }
      const weights=new Map<number,number>();
      for(const v of [a,b])for(let k=v*4;k<v*4+4;k++)if(wt[k])weights.set(skin[k],(weights.get(skin[k])??0)+wt[k]);
      const sorted=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4);
      const sum=sorted.reduce((x,y)=>x+y[1],0);
      for(let k=0;k<4;k++){skin.push(sorted[k]?.[0]??0);wt.push((sorted[k]?.[1]??0)/sum);}
    }
    const out:number[]=[];
    for(let i=0;i<triangles.length;i+=3){
      let a=triangles[i],b=triangles[i+1],c=triangles[i+2];
      let x=edges.get(key(a,b))!.mid,y=edges.get(key(b,c))!.mid,z=edges.get(key(c,a))!.mid;
      if(x<0&&y<0&&z<0){out.push(a,b,c);continue;}
      if(x>=0&&y>=0&&z>=0){out.push(a,x,z,x,b,y,y,c,z,x,y,z);continue;}
      for(let r=0;r<2&&(x<0||z>=0);r++){[a,b,c]=[b,c,a];[x,y,z]=[y,z,x];}
      if(y<0)out.push(a,x,c,x,b,c);
      else out.push(a,x,c,x,b,y,x,y,c);
    }
    if(out.length===triangles.length)break;
    triangles=out;
    g.setIndex(triangles);
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.deleteAttribute('normal');g.computeVertexNormals();
  }
  for(const [k,a] of attrs)g.setAttribute(k,new THREE.Float32BufferAttribute(arrays[k],a.itemSize));
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skin,4));
  g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(wt,4));
  if(fabric){
    const p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      const crease=.00054*Math.sin(172*x+14*y+4*Math.sin(13*y))+.00022*Math.sin(243*x-33*y);
      p.setZ(i,z+crease*Math.min(1,Math.abs(z)*8));
    }
    g.computeVertexNormals();
  }
  g.computeBoundingSphere();
}
function category(n:string){
  if(/^body_hand|^nail/.test(n))return 'hands';
  if(/^head_|^ear|^helix/.test(n))return 'head';
  if(/^hair_|^temple/.test(n))return 'hair';
  if(/^body_|^neck$/.test(n))return 'body';
  if(/^robe_inner/.test(n))return 'inner';
  if(/^jacket_|^collar_|^robe_trim|^shoulder/.test(n))return 'coat';
  if(/^sleeve_|^bracer/.test(n))return 'arms';
  if(/^robe_|^outer_|^trouser/.test(n))return 'lower';
  if(/^boot_|^sole_/.test(n))return 'feet';
  if(/^seam_/.test(n))return 'seams';
  return 'other';
}
function clothLayer(n:string){
  if(/^robe_inner_skirt/.test(n))return 'skirt';
  if(/^robe_inner/.test(n))return 'shirt';
  if(/^robe_lining/.test(n))return 'lining';
  if(/^robe_apron/.test(n))return 'apron';
  if(/^(outer_robe|jacket_tail)/.test(n))return 'panels';
  if(/^(jacket_|shoulder_|robe_yoke)/.test(n))return 'coat';
  if(/^(sleeve_|bracer)/.test(n))return 'sleeves';
  if(/^trouser/.test(n))return 'trousers';
  if(/^(seam_|collar_|robe_trim|robe_jade|waist_sash|sash_)/.test(n))return 'trim';
}
export function allocate(b:Pick<Builder,'cfg'|'group'>){
  const request=b.cfg.polyBudget;
  const overrides=b.cfg.clothTriangles??{};
  if(!Number.isSafeInteger(request)||request<=0)throw Error('Invalid triangle budget');
  const budget=request;
  const weights={head:14,hair:12,hands:14,body:9,inner:7,coat:15,arms:8,lower:10,feet:4,other:5,seams:2};
  // Reallocate triangles to supported garment and joint detail.
  const articulated=b.group.children.some(m=>m.userData.handFit?.source==='landmarks'||
    m.userData.handFit?.pose==='curled');
  if(articulated){weights.hands+=3;weights.hair-=2;weights.other--;}
  if(b.group.getObjectByName('robe_inner_shirt')){
    weights.coat+=2;weights.other--;weights.body--;
  }
  const parts=b.group.children.filter((m):m is THREE.Mesh=>m instanceof THREE.Mesh);
  const count=(m:THREE.Mesh)=>m.geometry.index!.count/3;
  const groups=Object.entries(weights).map(([name,weight])=>{
    const list=parts.filter(m=>category(m.name)===name);
    const base=list.reduce((v,m)=>v+count(m),0);
    return {list,name,base,add:list.length?Math.max(0,budget*weight/100-base):0};
  });
  const extra=budget-groups.reduce((s,g)=>s+g.base,0);
  const total=groups.reduce((s,g)=>s+g.add,0);
  const targets=new Map<THREE.Mesh,number>();
  for(const {list,name,add} of groups){
    const factors=list.map(m=>{
      const n=m.name;
      if(n==='head_face')return 10;
      // Long free ends and hanging cuffs need more bending samples than
      // the rigid cap and fixed decorative bands in the same budget.
      if(/^hair_back_lock_|^hair_ponytail|^sleeve_drape_/.test(n))
        return 1.65*Math.sqrt(count(m))*Math.sqrt(Math.max(.005,m.geometry.boundingSphere?.radius??.1));
      if(name==='head')return n==='head_rear'?1:.22;
      if(name==='hands'&&n.startsWith('nail'))return 0;
      return Math.sqrt(count(m))*Math.sqrt(Math.max(.005,m.geometry.boundingSphere?.radius??.1));
    });
    const sum=factors.reduce((a,b)=>a+b,0);
    for(let i=0;i<list.length;i++){
      const m=list[i],target=count(m)+(extra>0&&total&&sum?Math.floor(extra*add/total*factors[i]/sum):0);
      targets.set(m,target);
    }
  }
  // Fix rounding before overrides so changing one layer never borrows from another.
  const face=parts.find(m=>m.name==='head_face');
  const spare=budget-[...targets.values()].reduce((a,b)=>a+b,0);
  if(face&&spare>0)targets.set(face,targets.get(face)!+spare);
  const layers:Record<string,{base:number;target:number;actual:number}>={};
  const present=new Set(parts.map(m=>clothLayer(m.name)));
  for(const id of present){
    if(!id)continue;
    const meshes=parts.filter(m=>clothLayer(m.name)===id);
    const base=meshes.reduce((s,m)=>s+count(m),0);
    const goal=overrides[id];
    if(goal!==undefined){
      if(!Number.isSafeInteger(goal)||goal<=0)throw Error('Invalid triangle target: '+id);
      let remaining=Math.max(0,goal-base),weight=base;
      for(const m of meshes){
        const share=Math.round(remaining*count(m)/weight);
        targets.set(m,count(m)+share);
        remaining-=share;
        weight-=count(m);
      }
    }
    layers[id]={base,target:goal??meshes.reduce((s,m)=>s+targets.get(m)!,0),actual:0};
  }
  const planned=[...targets.values()].reduce((a,b)=>a+b,0);
  // glTF binary chunk lengths are uint32. Reject impossible exports before subdivision.
  if(!Number.isSafeInteger(planned)||planned*3*2>=2**32)throw Error('GLB exceeds 4 GiB. Reduce triangle targets.');
  const stats:Record<string,number>={};
  for(const [m,target] of targets){
    if(target>count(m)+1)refine(m,target);
    const id=clothLayer(m.name);
    if(id){
      m.userData.clothLayer=id;
      layers[id].actual+=count(m);
    }
    const name=category(m.name);
    stats[name]=(stats[name]??0)+count(m);
  }
  const deficit=planned-Object.values(stats).reduce((a,b)=>a+b,0);
  if(face&&deficit>0){const old=count(face);refine(face,old+deficit);stats.head+=count(face)-old;}
  b.group.userData.budget={requested:budget,planned,actual:stats,layers};
}
