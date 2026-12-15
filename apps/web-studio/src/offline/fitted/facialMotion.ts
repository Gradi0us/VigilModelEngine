import * as T from 'three';

const smooth=T.MathUtils.smoothstep;
// The original 471 vertices survive refinement. Use their local axes to avoid
// moving a whole face patch when a lid closes or a lip moves.
export function facialMotion(group:T.Group){
  const face=group.getObjectByName('head_face');
  if(!(face instanceof T.SkinnedMesh)||face.userData.scan?.method!=='face-landmarker')return;
  const g=face.geometry,p=g.attributes.position;
  if(p.count<471)return;
  const at=(i:number)=>new T.Vector3().fromBufferAttribute(p,i);
  const eyes=[[33,133,159,145,469],[362,263,386,374,468]].map(([a,b,top,bottom,center])=>{
    const mid=at(top).lerp(at(bottom),.5),span=at(b).sub(at(a));
    return {mid,dx:Math.abs(span.x),slope:span.y/span.x,height:at(top).y-at(bottom).y,center};
  });
  const open=[group.getObjectByName('eye_core_eyeLeft'),group.getObjectByName('eye_core_eyeRight')];
  const mouth=at(13).lerp(at(14),.5),width=at(61).distanceTo(at(291)),chin=at(152);
  if(eyes.some(e=>!(e.dx>.006&&e.dx<.08))||!(width>.008&&width<.1))return;
  const blink=new Float32Array(p.count*3),jaw=blink.slice(),brow=blink.slice(),cheek=blink.slice(),lips=blink.slice(),squint=blink.slice();
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    for(const e of eyes){
      const u=(x-e.mid.x)/e.dx,v=(y-e.mid.y)/e.dx-e.slope*u;
      if(Math.abs(u)>.79||z<e.mid.z-.024)continue;
      const gate=1-smooth(Math.abs(u),.34,.56);
      if(e.height>.0006&&open[e.center-468]){
        const h=e.height/e.dx;
        const w=gate*(1-smooth(Math.abs(v),h*.51,h*.51+.31));
        blink[3*i+1]=-(v+.18*h)*e.dx*.94*w;
        blink[3*i+2]=.00065*w;
      }
      const lift=Math.exp(-((v+.52)**2/.12+u*u/.29));
      cheek[3*i+1]=.0018*lift;
      cheek[3*i+2]=.0011*lift;
      squint[3*i+1]=.0016*gate*Math.exp(-((v+.18)**2/.032));
      brow[3*i+1]=.00135*Math.exp(-((v-.61)**2/.043+u*u/.26));
    }
    const lower=1-smooth(y,mouth.y-width*.13,mouth.y+width*.02);
    const w=lower*smooth(y,chin.y-.026,chin.y)*(1-smooth(Math.abs(x-mouth.x)/width,.35,.97))*smooth(z,chin.z-.015,chin.z+.004);
    const corner=Math.exp(-((Math.abs(x-mouth.x)/width-.45)**2/.028+((y-mouth.y)/width)**2/.048));
    lips[3*i+1]=.0023*corner*smooth(z,mouth.z-.022,mouth.z);
    jaw[3*i+1]=-.0036*w;
    jaw[3*i+2]=-.0012*w;
  }
  g.morphTargetsRelative=true;
  g.morphAttributes.position=[blink,jaw,brow,cheek,lips,squint].map((data,i)=>{
    const a=new T.BufferAttribute(data,3);
    a.name=['Blink','JawRelax','BrowLift','CheekLift','LipCorner','Squint'][i];return a;
  });
  face.updateMorphTargets();
  for(const clip of group.animations){
    const fast=clip.name==='Run_Cycle',jump=clip.name==='Jump_Cycle';
    const n=Math.max(48,Math.ceil(clip.duration*60));
    const times=Array.from({length:n+1},(_,i)=>i*clip.duration/n);
    const values=times.flatMap((_,i)=>{
      const t=i%n/n,breath=.5-.5*Math.cos(4*Math.PI*t);
      // Avoid a blink at every stride. Keep short cyclic clips focused.
      const blink=fast||clip.name==='Walk_Cycle'?0:1-smooth(Math.abs(t-(jump?.74:.63))*clip.duration,.013,.094);
      const effort=jump?Math.sin(Math.PI*t)**2:fast?.55:clip.name==='Climb_Cycle'?.36:.07;
      return [blink,.06+effort*(.58+.42*breath),.12+.25*breath+.36*effort,
        .1+.26*effort+.08*breath,.14+.09*breath-.1*effort,(1-blink)*effort*(.38+.23*breath)];
    });
    clip.tracks.push(new T.NumberKeyframeTrack('head_face.morphTargetInfluences',times,values));
  }
}
