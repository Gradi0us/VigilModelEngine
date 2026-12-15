import * as T from 'three';
const smooth=T.MathUtils.smoothstep,clamp=T.MathUtils.clamp;
const rows=17;
const step=.04125;
const top=1.63;
const strands=16;
const rowY=(j:number)=>top-step*j;
function bundle(name:string){
  if(name==='hair_ponytail')return 0;
  if(!name.startsWith('hair_back_lock_'))return -1;
  const i=Number(name.slice(15));
  return 1+5*Math.floor(i/17)+Math.floor(i%17*5/17);
}

// Periodic damped oscillator. Settle several cycles before baking the last one.
function spring(input:number[],seconds:number,rate:number,limit:number){
  const dt=seconds/input.length;
  let x=0,v=0;
  const out:number[]=[];
  for(let cycle=0;cycle<6;cycle++)for(let i=0;i<input.length;i++){
    const n=Math.ceil(dt*160),h=dt/n;
    for(let j=0;j<n;j++){
      v+=h*((input[i]-x)*rate*rate-1.24*rate*v);
      x=clamp(x+h*v,-limit,limit);
    }
    out[i]=x;
  }
  return out;
}
type Mesh=T.SkinnedMesh;
function poseSamples(group:T.Group,clip:T.AnimationClip,chest:T.Bone,back:Mesh[]){
  const mixer=new T.AnimationMixer(group);
  const n=Math.max(64,Math.ceil(clip.duration*72)),dt=clip.duration/n;
  const inv=new T.Matrix4(),p=new T.Vector3();
  const head=group.getObjectByName('head')!;
  const rest=chest.getWorldPosition(new T.Vector3());
  const frames:{rear:number[];root:T.Vector3;turn:T.Euler}[]=[];
  mixer.clipAction(clip).play();
  for(let i=0;i<n;i++){
    mixer.setTime(i*dt);
    group.updateMatrixWorld(true);
    inv.copy(chest.matrixWorld).invert();
    const rear=Array(rows).fill(-.07) as number[];
    for(const mesh of back){
      const attr=mesh.geometry.attributes.position;
      const skip=Math.max(1,Math.floor(attr.count/850));
      for(let j=0;j<attr.count;j+=skip){
        p.fromBufferAttribute(attr,j);
        mesh.applyBoneTransform(j,p).applyMatrix4(mesh.matrixWorld).applyMatrix4(inv).add(rest);
        if(p.z>=0||Math.abs(p.x)>.14||p.y<.87)continue;
        const band=(top-p.y)/step,lo=Math.floor(band);
        for(let k=Math.max(0,lo);k<=Math.min(rows-1,lo+1);k++)rear[k]=Math.min(rear[k],p.z);
      }
    }
    const root=new T.Vector3(0,.03,-.08).applyMatrix4(head.matrixWorld);
    const turn=new T.Euler().setFromRotationMatrix(chest.matrixWorld,'YXZ');
    frames.push({rear,root,turn});
  }
  mixer.stopAllAction();
  group.updateMatrixWorld(true);
  const acc=frames.map(({root},i)=>frames[(i+1)%n].root.clone().add(frames[(i+n-1)%n].root)
    .addScaledVector(root,-2).divideScalar(dt*dt).clampLength(0,28));
  return {frames,acc,times:Array.from({length:n+1},(_,i)=>i*dt)};
}

export function secondaryMotion(group:T.Group,gain=1){
  const chest=group.getObjectByName('chest'),head=group.getObjectByName('head');
  if(!(chest instanceof T.Bone)||!(head instanceof T.Bone))return;
  const meshes=group.children.filter((o):o is Mesh=>o instanceof T.SkinnedMesh);
  const hair=meshes.filter(m=>bundle(m.name)>=0);
  const back=meshes.filter(m=>/^(jacket_back|robe_yoke|body_torso|robe_inner_tunic|waist_sash|sash_binding|outer_robe_panel|robe_lining|robe_inner_skirt|jacket_torso)/.test(m.name));
  const bones=[...meshes[0].skeleton.bones];
  const first=bones.length;
  const ids=new Map(bones.map((b,i)=>[b.name,i]));
  group.updateMatrixWorld(true);
  const rest=chest.getWorldPosition(new T.Vector3());
  const attachments:{id:number;kind:string;side:number}[]=[];
  const attach=(name:string,parent:T.Bone,pivot:T.Vector3)=>{
    const b=new T.Bone();b.name=name;
    b.position.copy(parent.worldToLocal(pivot));parent.add(b);
    return bones.push(b)-1;
  };
  if(hair.length)for(let k=0;k<strands;k++)for(let j=0;j<rows;j++)
    attach('tress_'+k+'_'+j,chest,new T.Vector3(0,rowY(j),-.12));
  const tips=Array.from({length:strands},()=>Array(rows).fill(-1) as number[]);
  const affected=new Set<Mesh>();
  for(const m of meshes){
    const k=bundle(m.name),name=m.name;
    const {position:p,skinWeight:w,skinIndex:index}=m.geometry.attributes;
    if(k>=0){
      for(let i=0;i<p.count;i++){
        const y=p.getY(i),x=p.getX(i),z=p.getZ(i);
        const fall=smooth(top-y,0,.35);
        // Fan out the tips and keep the inner volume behind the shoulder line.
        const gap=k===0?0:.005+.008*Math.floor((k-1)/5);
        const depth=-.176-gap-.059*smooth(1.27-y,0,.22);
        const dz=Math.min(z,depth+.42*(z+.142));
        const spread=k===0?0:((k-1)%5-2)*.004;
        const edge=k===0?.03:.28;
        p.setXYZ(i,x*(1+edge*fall)+spread*fall,y,T.MathUtils.lerp(z,dz,smooth(top-y,0,.132)));
        const row=clamp((top-y)/step,0,rows-1);
        const j=Math.min(rows-2,Math.floor(row)),f=row-j,id=first+k*rows+j;
        const free=smooth(top-y,0,.109);
        index.setXYZW(i,ids.get('head')!,id,id+1,0);
        w.setXYZW(i,1-free,free*(1-f),free*f,0);
        if(free>.01)for(const q of [j,j+1])tips[k][q]=Math.max(tips[k][q],p.getZ(i));
      }
      m.geometry.computeVertexNormals();m.geometry.computeBoundingSphere();
      m.userData.motionLayer='tress_'+k;
      affected.add(m);
    }
  }
  // Couple the shoulder caps to clavicle elevation, without inheriting
  // the arm's entire rotation. Anchor each cap to the chest near the neck.
  const shoulders:number[]=[];
  for(const side of ['L','R']){
    const arm=bones[ids.get('upperarm_'+side)!];
    const id=attach('mantle_'+side,chest,arm.getWorldPosition(new T.Vector3()));
    shoulders.push(id);
    for(const m of meshes){
      if(!m.name.endsWith('_'+side))continue;
      const panel=/^(shoulder_vest|jacket_back|jacket_front|seam_.*jacket_)/.test(m.name);
      const sleeve=m.name==='sleeve_'+side;
      if(!panel&&!sleeve)continue;
      const {position:p,skinWeight:w,skinIndex:idx}=m.geometry.attributes;
      for(let i=0;i<p.count;i++){
        const y=p.getY(i),x=Math.abs(p.getX(i)),ax=Math.abs(arm.position.x);
        const lift=smooth(y,rest.y+arm.position.y-.108,rest.y+arm.position.y+.015);
        const amount=panel?lift*smooth(x,.04,ax):lift*(1-smooth(x,ax-.04,ax+.052))*.74;
        if(amount<.001)continue;
        const a=w.getX(i),b=w.getY(i);
        if(a+b<.999)continue;
        idx.setZ(i,id);
        w.setXYZW(i,a*(1-amount),b*(1-amount),amount,0);
      }
      affected.add(m);
    }
  }
  // Attach ornaments at the actual suspension point rather than the hips.
  for(const [pattern,kind,parent,side] of [
    [/^neck_(cord|jade|pearl|drop)/,'pendant','chest',0],
    [/^(jade_cord|sash_(disc|top|stone|ribbon))_L/,'tassel','sash_tie',1],
    [/^(jade_cord|sash_(disc|top|stone|ribbon))_R/,'tassel','sash_tie',-1],
    [/^temple_lock_1_/,'temple','head',1],[/^temple_lock_-1_/,'temple','head',-1],
    [/^(wrist_wrap|bracer|inner_cuff|seam_cuff_inner_cuff|seam_cuff_bracer)_L/,'wrap','forearm_L',1],
    [/^(wrist_wrap|bracer|inner_cuff|seam_cuff_inner_cuff|seam_cuff_bracer)_R/,'wrap','forearm_R',-1],
  ] as const){
    const set=meshes.filter(m=>pattern.test(m.name));
    if(!set.length)continue;
    const box=new T.Box3();
    for(const m of set){m.geometry.computeBoundingBox();box.union(m.geometry.boundingBox!);}
    const pivot=box.getCenter(new T.Vector3());
    pivot.y=box.max.y;
    const parentId=ids.get(parent)!;
    const id=attach('inertia_'+kind+'_'+(side===1?'L':side===-1?'R':'C'),bones[parentId],pivot);
    attachments.push({id,kind,side});
    for(const m of set){
      const {position:p,skinWeight:w,skinIndex:index}=m.geometry.attributes;
      for(let i=0;i<p.count;i++){
        const weight=smooth(box.max.y-p.getY(i),0,(box.max.y-box.min.y)*.62);
        index.setXYZW(i,parentId,id,0,0);w.setXYZW(i,1-weight,weight,0,0);
      }
      m.userData.motionLayer=kind;
      affected.add(m);
    }
  }
  group.updateMatrixWorld(true);
  const skeleton=new T.Skeleton(bones);
  for(const mesh of affected)mesh.bind(skeleton,new T.Matrix4());
  for(const clip of group.animations){
    if(clip.name==='Hand_Grip')continue;
    for(const id of shoulders){
      const b=bones[id];
      const arm=clip.tracks.find(t=>t.name==='upperarm_'+b.name.slice(-1)+'.position');
      if(arm)clip.tracks.push(new T.VectorKeyframeTrack(b.name+'.position',Array.from(arm.times),Array.from(arm.values)));
    }
    const {frames,acc,times}=poseSamples(group,clip,chest,hair.length?back:[]);
    const effort=clip.name==='Run_Cycle'?1:clip.name==='Jump_Cycle'?.95:clip.name==='Idle_Breathing'?.08:.52;
    if(hair.length)for(let k=0;k<strands;k++)for(let j=0;j<rows;j++){
      const free=smooth(j,0,16);
      const b=bones[first+k*rows+j];
      const layer=Math.max(0,Math.floor((k-1)/5)),lane=k?(k-1)%5-2:0;
      const rate=28-14*free+layer*1.1+lane*.55;
      const x=spring(frames.map(({turn},i)=>-.0013*acc[i].x-.15*turn.z-.08*turn.y),clip.duration,rate,.048);
      const z=spring(frames.map(({turn},i)=>-.0012*acc[i].z-.04*turn.x-.0016*acc[i].y),clip.duration,rate,.048);
      const wind=clip.name==='Run_Cycle'?1:clip.name==='Walk_Cycle'?.29:0;
      const values=times.flatMap((_,i)=>{
        const t=i%frames.length;
        const phase=2*Math.PI*(t/frames.length-.42*free-.056*layer-.026*lane);
        const flutter=Math.sin(phase*2+lane*.34);
        const dx=free*gain*(x[t]+effort*(lane*.009+.032*Math.sin(phase)+.008*flutter));
        const dz=free*gain*(z[t]-.031*effort-wind*(.138+.018*layer)+effort*.024*flutter);
        const ceiling=frames[t].rear[j]-.013-tips[k][j];
        const lift=(dx*dx+dz*dz)/Math.max(.16,1.7*j*step);
        return [b.position.x+dx,b.position.y+lift,b.position.z+Math.min(dz,ceiling)];
      });
      clip.tracks.push(new T.VectorKeyframeTrack(b.name+'.position',times,values));
    }
    // Smooth the clearance field along each lock. Only move outward so
    // the smoothing pass cannot undo the sampled back contacts.
    if(hair.length){
      const tracks=clip.tracks.slice(-strands*rows);
      for(let k=0;k<strands;k++)for(let pass=0;pass<6;pass++){
        for(let j=1;j<rows-1;j++){
          const id=k*rows+j,mid=tracks[id].values;
          for(let i=2;i<mid.length;i+=3){
            const mean=(tracks[id-1].values[i]+tracks[id+1].values[i])*.5;
            mid[i]=Math.min(mid[i],mean);
          }
        }
      }
    }
    // Filter the periodic contact envelope in time, including the loop seam.
    if(hair.length)for(const tr of clip.tracks.slice(-strands*rows)){
      const n=frames.length,src=tr.values.slice();
      for(let i=0;i<=n;i++){
        let sum=0;
        for(let d=-4;d<=4;d++)sum+=(5-Math.abs(d))*src[((i+d+n)%n)*3+2];
        tr.values[i*3+2]=Math.min(src[i*3+2],sum/25);
      }
    }
    for(const {id,kind,side} of attachments){
      const wrap=kind==='wrap',temple=kind==='temple';
      const input=frames.map(({turn},i)=>-.018*acc[i].x-.35*turn.z-.16*turn.y);
      const wave=spring(input,clip.duration,wrap?32:temple?20:14,wrap?.052:.25);
      const curl=spring(acc.map(a=>-.013*a.z+.006*a.y),clip.duration,19,.18);
      const vals=times.flatMap((_,i)=>{
        const t=i%frames.length,amount=wave[t]*gain;
        const pitch=wrap?0:temple?curl[t]*gain:-Math.abs(curl[t])*gain;
        return new T.Quaternion().setFromEuler(new T.Euler(pitch,wrap?side*amount:0,wrap?0:amount)).toArray();
      });
      clip.tracks.push(new T.QuaternionKeyframeTrack(bones[id].name+'.quaternion',times,vals));
    }
  }
  group.userData.secondary={tresses:hair.length?strands:0,attachments:attachments.length,method:'flow-14',gain};
}
