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
    if(!(sum>0))continue;
    for(let k=0;k<4;k++){
      ids.array[i*4+k]=ranked[k]?.id??0;
      wt.array[i*4+k]=(ranked[k]?.w??0)/sum;
    }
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
    // Estimate the outward offset for ~3% volume compensation (dV = area * dx).
    // Absolute volume uses a local origin for numerical stability.
    const o=base[0],u=new THREE.Vector3(),v=u.clone(),cross=u.clone();
    let volume=0,area=0;
    for(let i=0;i<index.count;i+=3){
      const a=base[index.getX(i)],b=base[index.getX(i+1)],c=base[index.getX(i+2)];
      cross.crossVectors(u.subVectors(b,a),v.subVectors(c,a));
      volume+=cross.dot(u.subVectors(a,o))/6;
      area+=cross.length()*.5;
    }
    const radius=THREE.MathUtils.clamp(.032*volume/Math.max(area,1e-8),-.00016,.00016);
    const delta=base.map((_,i)=>new THREE.Vector3().fromBufferAttribute(m.geometry.attributes.normal,i).multiplyScalar(radius));
    return {m,points,base,index,edge,delta};
  });
  const bones=clip.tracks.map(t=>group.getObjectByName(t.name.split('.')[0]) as THREE.Bone);
  const original=clip.tracks.map(t=>t.values.slice());
  const factors=bones.map(()=>1);
  const mapped=new Map(bones.map((bone,i)=>[bone.name,i]));
  // Each fingertip is expressed in its last phalanx frame. Test padded
  // fingertip spheres against adjacent tips and the central palm capsule.
  const tips=bones.flatMap((bone,i)=>{
    const v=bone.userData.tip;
    return v?[{i,bone,point:new THREE.Vector3().fromArray(v),r:bone.userData.pad as number,
      palm:bone.parent!.parent!.parent!,pos:new THREE.Vector3()}]:[];
  });
  let max=0,penetration=0;
  for(let trial=0;trial<16;trial++){
    max=0;penetration=0;
    const limited=new Set<number>();
    const limitDigit=(i:number)=>{
      const prefix=bones[i].name.slice(0,-1);
      for(let j=0;j<3;j++)limited.add(mapped.get(prefix+j)!);
    };
    for(const phase of [-1,0,.25,.5,.75,1]){
      bones.forEach((bone,i)=>{
        const q=new THREE.Quaternion().fromArray(clip.tracks[i].values,phase<0?4:8);
        bone.quaternion.identity().slerp(q,Math.abs(phase));
      });
      group.updateMatrixWorld(true);
      for(const tip of tips)tip.pos.copy(tip.point).applyMatrix4(tip.bone.matrixWorld);
      for(const [k,t] of tips.entries()){
        const local=t.palm.worldToLocal(t.pos.clone());
        local.y-=THREE.MathUtils.clamp(local.y,-.052,-.027);
        const inside=.011+t.r-local.length();
        penetration=Math.max(penetration,inside);
        if(inside>.002)limitDigit(t.i);
        for(const u of tips.slice(k+1)){
          if(t.palm!==u.palm)continue;
          const overlap=t.r+u.r-t.pos.distanceTo(u.pos);
          penetration=Math.max(penetration,overlap);
          if(overlap>.002){limitDigit(t.i);limitDigit(u.i);}
        }
      }
      for(const {m,points,base,index,edge,delta} of sampled){
        for(let i=0;i<points.length;i++)
          m.applyBoneTransform(i,points[i].copy(base[i]).addScaledVector(delta[i],Math.max(0,phase)));
        const ids=m.geometry.attributes.skinIndex,weights=m.geometry.attributes.skinWeight;
        for(let e=0;e<edge.length;e++){
          const a=index.getX(e),b=index.getX(e%3===2?e-2:e+1);
          const strain=points[a].distanceToSquared(points[b])/edge[e];
          max=Math.max(max,Math.sqrt(strain));
          if(strain<1.92**2)continue;
          for(const id of [a,b])for(let k=0;k<4;k++){
            if(weights.array[id*4+k]<(trial>=5?1e-6:.015))continue;
            const joint=mapped.get(m.skeleton.bones[ids.array[id*4+k]].name);
            if(joint!==undefined){
              // A low-weight ancestor can dominate a very short edge.
              // Re-test the load-bearing chain instead of shrinking a
              // single joint repeatedly while its parent keeps rotating.
              if(trial>=5)limitDigit(joint);
              else limited.add(joint);
            }
          }
        }
      }
    }
    if(!limited.size||trial===15)break;
    for(const i of limited){
      factors[i]*=.84;
      const track=clip.tracks[i];
      for(let j=0;j<track.values.length;j+=4){
        const q=new THREE.Quaternion().fromArray(original[i],j);
        new THREE.Quaternion().slerp(q,factors[i]).toArray(track.values,j);
      }
    }
  }
  for(const bone of bones)bone.quaternion.identity();
  group.updateMatrixWorld(true);
  const angles=clip.tracks.map(t=>2*Math.acos(Math.min(1,t.values[11])));
  // Keep the rest pose and other clips unchanged. Export the correction as
  // a standard glTF weights channel so Blender can replay the same test.
  for(const {m,delta} of sampled){
    const displacement=new THREE.Float32BufferAttribute(delta.flatMap(d=>d.toArray()),3);
    displacement.name='GripVolume';
    m.geometry.morphTargetsRelative=true;
    m.geometry.morphAttributes.position=[displacement];
    m.updateMorphTargets();
    clip.tracks.push(new THREE.NumberKeyframeTrack(m.name+'.morphTargetInfluences',Array.from(clip.tracks[0].times),[0,0,1,1,0]));
  }
  group.userData.grip={peakStretch:max,proximalAngle:angles[3],angles,tipProxyMm:penetration*1000,
    limited:factors.filter(x=>x<1).length,passed:max<1.92&&penetration<=.002};
}
