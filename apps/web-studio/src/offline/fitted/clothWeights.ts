import * as T from 'three';

// One horizontal cage per garment. In hip space the ordering of two
// sections is preserved by positive scales and outward-only offsets.
const names=['skirt','apron','lining','outer'];
const rows=16;
const smooth=T.MathUtils.smoothstep;
function layer(name:string){
  const panel=name.replace(/^seam_(hem|opening|return|border)_/,'');
  if(panel==='robe_inner_skirt')return 0;
  if(panel==='robe_apron')return 1;
  if(/^robe_(lining|jade_border)_/.test(panel))return 2;
  return panel.startsWith('outer_robe_panel_')?3:-1;
}
type Section={front:number;back:number;width:number};
function empty():Section{return {front:0,back:0,width:0};}

// Measure both legs at the actual pose keys before changing any weights.
// The previous and next sections share contacts to avoid tunnelling between rows.
function contacts(clip:T.AnimationClip,group:T.Group,hips:T.Bone,legs:T.SkinnedMesh[],dy:number){
  const mixer=new T.AnimationMixer(group);
  mixer.clipAction(clip).play();
  const restY=hips.position.y;
  const grid:Section[][]=[],p=new T.Vector3(),inv=new T.Matrix4();
  const times=clip.tracks[0].times;
  for(let frame=0;frame<times.length-1;frame++){
    mixer.setTime(times[frame]);
    group.updateMatrixWorld(true);
    inv.copy(hips.matrixWorld).invert();
    const sections=Array.from({length:rows},empty);
    for(const leg of legs){
      const attr=leg.geometry.attributes.position;
      const stride=Math.max(1,Math.floor(attr.count/1200));
      for(let i=0;i<attr.count;i+=stride){
        p.fromBufferAttribute(attr,i);
        leg.applyBoneTransform(i,p).applyMatrix4(leg.matrixWorld).applyMatrix4(inv);
        const y=p.y+restY;
        const lower=Math.floor(y/dy);
        for(let j=Math.max(0,lower-1);j<=Math.min(rows-1,lower+2);j++){
          const w=1-smooth(Math.abs(j-y/dy),1.1,2.25);
          const s=sections[j],x=Math.abs(p.x);
          const span=.245-.119*smooth(j*dy,.12,1.14);
          const margin=.02+.018*smooth(x,.125,.21);
          const depth=(.128-.05*smooth(j*dy,.24,1.12))*Math.sqrt(Math.max(.08,1-(x/span)**2));
          s.front=Math.max(s.front,(p.z+margin-depth)*w);
          s.back=Math.max(s.back,(-p.z+margin-depth)*w);
          s.width=Math.max(s.width,(x+.012-span)*w);
        }
      }
    }
    grid.push(sections);
  }
  mixer.stopAllAction();
  group.updateMatrixWorld(true);
  return grid;
}

export function bindLongRobe(group:T.Group,sway=1){
  const skirt=group.getObjectByName('robe_inner_skirt');
  const hips=group.getObjectByName('hips');
  if(!(skirt instanceof T.SkinnedMesh)||!(hips instanceof T.Bone)||group.getObjectByName('fabric_skirt_0_0'))return;
  const meshes=group.children.filter((m):m is T.SkinnedMesh=>m instanceof T.SkinnedMesh);
  const legs=meshes.filter(m=>/^(body_leg_|boot_|sole_)/.test(m.name));
  if(!legs.length)return;
  const clips=group.animations.filter(c=>c.tracks.some(t=>t.name==='calf_L.quaternion'));
  const waist=(group.getObjectByName('sash_tie')?.position.y??.15)+hips.position.y;
  // Estimate how much the skirt must open for a wide stance. A tight hem
  // can intersect the boots even in the bind pose.
  skirt.geometry.computeBoundingBox();
  const bounds=skirt.geometry.boundingBox!;
  const radius=Math.min(bounds.max.x,-bounds.min.x);
  let reach=0;
  for(const leg of legs){
    const p=leg.geometry.attributes.position;
    for(let i=0;i<p.count;i++)if(p.getY(i)<.46)reach=Math.max(reach,Math.abs(p.getX(i)));
  }
  const bootAllowance=Math.max(0,reach-.95*radius);
  const room=T.MathUtils.clamp((reach+.068+bootAllowance)/Math.max(radius,.1)-1,0,.46);
  const dy=waist/(rows-1);
  const poses=clips.map(c=>contacts(c,group,hips,legs,dy));
  const bones=[...skirt.skeleton.bones];
  const start=bones.length;
  for(const name of names)for(let j=0;j<rows;j++)for(const face of [0,1]){
    const b=new T.Bone();
    b.name='fabric_'+name+'_'+j+'_'+face;
    b.position.y=j*dy-hips.position.y;
    hips.add(b);bones.push(b);
  }
  group.updateMatrixWorld(true);
  const rig=new T.Skeleton(bones);
  for(const m of meshes){
    const k=layer(m.name);
    if(k<0)continue;
    m.bind(rig,new T.Matrix4());
    const {position:p,skinWeight:w,skinIndex:index}=m.geometry.attributes;
    for(let i=0;i<p.count;i++){
      const y=p.getY(i),z=p.getZ(i),x=p.getX(i);
      // The belt conceals the anchored top. Leave space for the lining wall.
      const anchor=smooth(y,waist-.105,waist-.032);
      const radius=Math.max(.06,Math.hypot(x,z));
      const padding=(k>=2 ? .006 : 0)+(k===3?.009*anchor:0);
      const fit=(1+padding/radius)*(1-.155*anchor);
      const spread=1+room*(1-smooth(y,.32,.78));
      let px=x*spread*fit;
      // Opposite back edges share an opening, never the same triangles.
      if(k>=2&&z<-.03&&Math.abs(x)<.023){
        const side=m.name.endsWith('_L')?1:-1;
        px+=side*Math.max(0,.0015-side*px)*(1-smooth(Math.abs(x),.012,.023));
      }
      p.setXYZ(i,px,y,z*fit);
      const row=T.MathUtils.clamp(y/dy,0,rows-1);
      const j=Math.min(rows-2,Math.floor(row)),id=start+2*(k*rows+j);
      const t=row-j,front=smooth(z,-.055,.055);
      index.setXYZW(i,id,id+1,id+2,id+3);
      w.setXYZW(i,(1-t)*front,(1-t)*(1-front),t*front,t*(1-front));
    }
    m.geometry.computeVertexNormals();m.geometry.computeBoundingSphere();m.geometry.computeBoundingBox();
    m.userData.motionLayer=names[k];
  }
  for(const [ci,clip] of clips.entries()){
    const grid=poses[ci],times=Array.from(clip.tracks[0].times);
    // Relax dents along the hanging fabric without cutting into contacts.
    for(let pass=0;pass<5;pass++)for(const frame of grid){
      const before=frame.map(s=>({...s}));
      for(let j=1;j<rows-2;j++)for(const key of ['front','back'] as const){
        frame[j][key]=Math.max(before[j][key],.48*(before[j-1][key]+before[j+1][key]));
      }
    }
    for(let j=0;j<rows;j++){
      const free=1-smooth(j*dy,.14,waist-.04);
      const sample=(i:number,key:keyof Section)=>{
        const r=grid[(i+grid.length)%grid.length];
        const a=r[j][key],b=r[Math.max(0,j-1)][key],c=r[Math.min(rows-1,j+1)][key];
        return Math.max(a,(2*a+b+c)/4);
      };
      const spread=(t:number,key:keyof Section)=>Math.max(sample(t,key),
        .8*sample(t-1,key),.8*sample(t+1,key));
      const envelope=times.map((_,t)=>({front:spread(t,'front'),back:spread(t,'back'),width:spread(t,'width')}));
      for(let k=0;k<names.length;k++){
        const scales:number[]=[],positions:number[]=[],rear:number[]=[];
        const id=start+2*(k*rows+j);
        for(let i=0;i<times.length;i++){
          const t=i%grid.length,base=envelope[i];
          const delayed=(key:keyof Section)=>{
            const lag=sample(t-2-k-Math.floor(2*free),key);
            const phase=2*Math.PI*(t/grid.length-.09*k-.13*free);
            const flare=(.005+.006*k)*(.7+.55*Math.sin(phase+(key==='front'?0:Math.PI)));
            return free*sway*(flare+.28*Math.max(0,lag-base[key]));
          };
          const front=base.front+(k===0?0:delayed('front'));
          const back=base.back+(k===0?0:delayed('back'));

          // Keep the outer envelope at least as wide as the layer beneath it.
          if(k>0){base.front=front;base.back=back;}
          const lift=Math.min(.05,(spread(t,'front')+spread(t,'back'))*.14)*free;
          scales.push(1+base.width/.14+free*k*(.043+.028*Math.sin(2*Math.PI*(t/grid.length-.12*free-.06*k)))*sway,1,1);
          positions.push(0,j*dy-hips.position.y+lift,front);
          rear.push(0,j*dy-hips.position.y+lift,-back);
        }
        for(const side of [0,1]){
          const bone=bones[id+side];
          clip.tracks.push(new T.VectorKeyframeTrack(bone.name+'.position',times,side?rear:positions),
            new T.VectorKeyframeTrack(bone.name+'.scale',times,scales));
        }
      }
    }
  }
  group.userData.clothMotion={layers:names,rows,method:'leg-envelope',estimated:true};
}
