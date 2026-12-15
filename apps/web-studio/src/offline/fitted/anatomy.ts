import type {CharacterAnalysis} from '../analysis';
import type {Builder,Section} from './builder';
import {clamp,median,mix,smooth} from './measure';
import {Vector3} from 'three';

// Track a detached limb from the outside in. Ignore rows connected to the
// torso and require continuous support before moving any rig joint.
export function armProfile(b:Builder,a:CharacterAnalysis,s:number){
  const {bounds,image,mask}=a,n=bounds.h,w=image.width;
  const rows=Array.from({length:Math.ceil(.62*n)},(_,i)=>{
    const off=(bounds.y+i)*w;
    let x=s>0?w-1:0;
    while((x-b.f.axis)*s>0&&!mask[off+x])x-=s;
    const edge=x;
    while((x-b.f.axis)*s>0&&mask[off+x])x-=s;
    const r=(edge-x)*s/(2*n),cx=(edge+.5-b.f.axis)/n-s*(r-.5/n);
    if(r>.005&&r<.043&&cx*s>.093&&cx*s<.24)return {cx,r};
  });
  const band=(y:number,d=.009)=>rows.slice(Math.floor((y-d)*n),Math.ceil((y+d)*n)).filter(v=>v!==undefined);
  if(band(.414,.057).length<.077*n)return;
  const tips=rows.flatMap((r,i)=>r&&i/n>.49&&i/n<.601&&band(i/n).length>.008*n?[i/n]:[]);
  const wrist=clamp((tips.at(-1)??.538)-.079,.447,.505);
  const sample=(y:number)=>{
    const run=band(y);
    if(run.length<.005*n)return;
    return {x:median(run.map(v=>v.cx)),r:median(run.map(v=>v.r))};
  };
  const end=sample(wrist);
  if(!end)return;
  const elbow=.18+(wrist-.18)*.515;
  const shoulder=b.f.offset+s*(b.f.shoulder-.023);
  // Relaxed arms hang near the lateral plane of the torso. Posterior
  // elbow offset vanishes at the shoulder, and follows the wrist joint.
  const reach=clamp((b.f.shoulder-.02)*.30,.018,.035);
  const sections:Section[]=[];
  let last=shoulder;
  for(let i=0;i<=44;i++){
    const t=i/44,y=mix(.175,wrist,t),cap=smooth(t/.18);
    const read=sample(y),weight=smooth((t-.14)/.23);
    const nominal=mix(shoulder,end.x,t);
    const x=clamp(mix(nominal,read?.x??nominal,weight),last-.006,last+.006);
    const muscle=.026-.006*smooth((t-.26)/.24)+.003*Math.exp(-((t-.63)**2)/.009)-.008*smooth((t-.62)/.38);
    const r=mix(.006,mix(muscle,clamp(read?.r??muscle,.009,.036),weight*.86),cap);
    const depth=mix(r*1.27,r*1.08,smooth(t/.56));
    sections.push([y,r,depth,x,.003+.018*t*t-.006*Math.sin(Math.PI*t)-reach*smooth(t/.43)]);
    last=x;
  }
  // Blend into the carpus and suppress one-row jumps at the armpit.
  for(let pass=0;pass<3;pass++){
    const prev=sections.map(row=>row.slice());
    for(let i=1;i<sections.length-1;i++)for(const k of [1,2,3]){
      sections[i][k]=(prev[i-1][k]!+2*prev[i][k]!+prev[i+1][k]!)/4;
    }
  }
  for(let i=38;i<=44;i++){
    const t=smooth((i-38)/6);
    sections[i][1]=mix(sections[i][1],.009,t);
    sections[i][2]=mix(sections[i][2],.010,t);
  }
  const mid=sections[23],suffix=s>0?'L':'R';
  b.positionJoint('forearm_'+suffix,new Vector3(mid[3]!,1-elbow,mid[4]!).multiplyScalar(b.h));
  return {sections,wrist,x:last,elbow,reach};
}
