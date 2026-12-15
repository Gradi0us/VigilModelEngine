import * as THREE from 'three';

// Diffuse only over the hand surface. Spatial blurring leaks weights across
// the narrow air gaps between adjacent fingers.
export function skinWeights(g:THREE.BufferGeometry){
  const p=g.attributes.position,ids=g.attributes.skinIndex,wt=g.attributes.skinWeight;
  const n=p.count,idx=g.index!;
  const bones=[...new Set(Array.from(ids.array).filter((_,i)=>wt.array[i]>.001))];
  const stride=bones.length;
  let a=new Float32Array(n*stride),b=new Float32Array(n*stride);
  const denom=new Float32Array(n);
  for(let i=0;i<n;i++)for(let k=4*i;k<4*i+4;k++){
    const j=bones.indexOf(ids.array[k]);
    if(j>=0)a[i*stride+j]+=wt.array[k];
  }
  const src=new Int32Array(idx.count),dest=src.slice(),factor=new Float32Array(idx.count);
  for(let e=0;e<idx.count;e++){
    const i=src[e]=idx.getX(e),j=dest[e]=idx.getX(e%3===2?e-2:e+1);
    const d=(p.getX(i)-p.getX(j))**2+(p.getY(i)-p.getY(j))**2+(p.getZ(i)-p.getZ(j))**2;
    denom[i]+=factor[e]=1/Math.max(2e-7,d);
  }
  for(let e=0;e<idx.count;e++)factor[e]=.72*factor[e]/denom[src[e]];
  for(let pass=0;pass<22;pass++){
    for(let i=0;i<a.length;i++)b[i]=.28*a[i];
    for(let e=0;e<idx.count;e++){
      const i=src[e]*stride,j=dest[e]*stride,v=factor[e];
      for(let k=0;k<stride;k++)b[i+k]+=a[j+k]*v;
    }
    [a,b]=[b,a];
  }
  for(let i=0;i<n;i++){
    const ranked=bones.map((id,k)=>({id,w:a[i*stride+k]})).sort((l,r)=>r.w-l.w).slice(0,4);
    const sum=ranked.reduce((s,v)=>s+v.w,0);
    for(let k=0;k<4;k++){ids.array[i*4+k]=ranked[k].id;wt.array[i*4+k]=ranked[k].w/sum;}
  }
}

// Test the actual skinned positions through the animation, reducing the
// excursion only where the fitted mesh would otherwise overstretch.
export function validateGrip(group:THREE.Group){
  const clip=group.animations.find(c=>c.name==='Hand_Grip');
  if(!clip)return;
  const meshes=group.children.filter((m):m is THREE.SkinnedMesh=>m instanceof THREE.SkinnedMesh&&m.name.startsWith('body_hand_'));
  const sampled=meshes.map(m=>{
    const p=m.geometry.attributes.position,index=m.geometry.index!;
    const points=Array.from({length:p.count},()=>new THREE.Vector3());
    const base=points.map((_,i)=>new THREE.Vector3().fromBufferAttribute(p,i));
    const edge=new Float64Array(index.count);
    for(let e=0;e<edge.length;e++)edge[e]=Math.max(1e-12,base[index.getX(e)].distanceToSquared(base[index.getX(e%3===2?e-2:e+1)]));
    return {m,points,base,index,edge};
  });
  const bones=clip.tracks.map(t=>group.getObjectByName(t.name.split('.')[0]) as THREE.Bone);
  const original=clip.tracks.map(t=>t.values.slice());
  let max=0;
  for(let trial=0;trial<10;trial++){
    max=0;
    for(const phase of [-.14,.35,.7,1]){
      bones.forEach((bone,i)=>{
        const q=new THREE.Quaternion().fromArray(clip.tracks[i].values,8);
        bone.quaternion.identity().slerp(q,phase);
      });
      group.updateMatrixWorld(true);
      for(const {m,points,base,index,edge} of sampled){
        for(let i=0;i<points.length;i++)m.applyBoneTransform(i,points[i].copy(base[i]));
        for(let e=0;e<edge.length;e++){
          const d=points[index.getX(e)].distanceToSquared(points[index.getX(e%3===2?e-2:e+1)]);
          max=Math.max(max,Math.sqrt(d/edge[e]));
        }
      }
    }
    if(max<1.92)break;
    clip.tracks.forEach((track,i)=>{
      for(let j=0;j<track.values.length;j+=4){
        const q=new THREE.Quaternion().fromArray(original[i],j);
        new THREE.Quaternion().slerp(q,.84**(trial+1)).toArray(track.values,j);
      }
    });
  }
  for(const bone of bones)bone.quaternion.identity();
  group.updateMatrixWorld(true);
  group.userData.grip={peakStretch:max,proximalAngle:2*Math.acos(clip.tracks[3].values[11])};
}
