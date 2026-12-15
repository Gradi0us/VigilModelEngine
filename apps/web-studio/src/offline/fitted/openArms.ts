import {Vector3} from 'three';
import type {CharacterAnalysis} from '../analysis';
import type {Builder} from './builder';
import {mix,smooth,median} from './measure';

// A horizontal span at the hands is not a torso width. For broader masks
// require a compact head, sustained arm span and a narrower lower body.
export function fullFigure({bounds:b,image,mask}:CharacterAnalysis,portrait?:{source:{y:number;h:number};info:{source:string}}){
  // Prefer actual anatomical evidence. Props, sleeves and camera framing
  // can make a standing figure wider than it is tall.
  if(portrait?.info.source==='front'){
    const size=portrait.source.h*image.height/b.h;
    const center=(portrait.source.y*image.height-b.y)/b.h+size*.5;
    if(size>0&&size<.24&&center<.32)return true;
    if(size>.34)return false;
  }
  function span(from:number,to:number){
    const widths=[];
    for(let i=0;i<21;i++){
      const row=(b.y+Math.floor(b.h*mix(from,to,i/20)))*image.width;
      let lo=b.x,hi=b.x+b.w-1;
      while(lo<=hi&&!mask[row+lo])lo++;
      while(hi>=lo&&!mask[row+hi])hi--;
      widths.push((hi-lo+1)/b.h);
    }
    return median(widths);
  }
  const head=span(.055,.13),arms=span(.26,.45),legs=span(.71,.91);
  const shoulders=span(.17,.27),feet=span(.94,.985);
  // Score relative section widths instead of failing a single size cutoff.
  const trunk=Math.max(shoulders,arms);
  const evidence=[head<trunk*.84,head<legs*.92,feet<legs*1.08,arms>legs*.84,head<.22];
  return head>0&&legs>0&&trunk>0&&evidence.filter(Boolean).length>=3;
}

// Trace oblique sections from the shoulder to the opening of a hanging
// bell sleeve. A shallow hand beyond a deep opening establishes the cuff.
export function openSleeve(b:Builder,a:CharacterAnalysis,s:number){
  const {f,h}=b,{bounds,image,mask}=a;
  if(f.style.trousers||bounds.w/bounds.h<.5)return;
  const n=bounds.h,skew=.29;
  const trace=(q:number)=>{
    let start=0,top=0,bottom=0;
    for(let j=Math.floor(.165*n);j<.7*n;j++){
      const x=Math.round(f.axis+s*n*(q-skew*(j/n-.4)));
      if(x>=0&&x<image.width&&mask[(bounds.y+j)*image.width+x]){
        if(!start)start=j;
        if(j-start>bottom-top){top=start;bottom=j;}
      }else{
        // A second run below the armpit belongs to the torso or skirt.
        if(bottom-top>.024*n)break;
        start=0;
      }
    }
    return {top:top/n,bottom:bottom/n,depth:(bottom-top)/n};
  };
  let edge=0;
  for(let i=215;i<=410;i+=2){
    const row=trace(i/1000);
    if(row.depth>.125&&row.top>.23&&row.top<.45&&row.bottom>.48)edge=i/1000;
  }
  if(!edge||trace(edge-.032).depth<.16)return;
  const palm=trace(edge+.022);
  if(palm.depth<.009||palm.depth>.085||palm.top<.26||palm.bottom>.55)return;
  const wrist=(palm.top+palm.bottom)/2-.014;
  const wx=s*(edge-skew*(wrist-.4)+.004);
  const side=s>0?'L':'R',fore='forearm_'+side,arm='upperarm_'+side;
  const q0=Math.max(.023,f.shoulder-.082);
  const rings=Array.from({length:49},(_,i)=>{
    const t=i/48,q=mix(q0,edge-.003,t);
    const samples=[-.003,0,.003].map(d=>trace(q+d));
    const high=median(samples.map(r=>r.top)),low=median(samples.map(r=>r.bottom));
    const guide=mix(.198,wrist-.033,t);
    const top=mix(guide,Math.max(guide-.03,Math.min(guide+.03,high||guide)),smooth(t/.32));
    const underside=mix(.29,.57,smooth(t/.83));
    const bottom=mix(underside,low>top+.07&&low<.69?Math.max(underside-.045,Math.min(underside+.05,low)):underside,smooth((t-.27)/.27));
    return {q,top,bottom};
  });
  for(let pass=0;pass<4;pass++){
    const prev=rings.map(r=>({...r}));
    for(let j=1;j<48;j++)for(const key of ['top','bottom'] as const){
      rings[j][key]=(prev[j-1][key]+2*prev[j][key]+prev[j+1][key])/4;
    }
  }
  const elbow=rings[24];
  b.positionJoint(fore,new Vector3(s*(elbow.q-skew*(elbow.top+.05-.4)),1-elbow.top-.05,.009).multiplyScalar(h));
  const mesh=b.sheet('sleeve_'+side,b.detail+12,48,(u,v)=>{
    const {q,top,bottom}=rings[Math.round(48*v)],angle=2*Math.PI*(u-.5);
    const t=mix(top,bottom,.5-.5*s*Math.sin(angle));
    const z=.01*v+Math.cos(angle)*(.034+.012*v+.003*Math.sin(7*angle+6*v));
    return [s*(q-skew*(t-.4)),t,z];
  },b.ivory,(x,y)=>[arm,fore,smooth(((s*x/h+skew*(.6-y/h)-q0)/(edge-q0)-.35)/.32)],.0016);
  mesh.userData.measuredArm=true;
  mesh.userData.openSleeve={wrist,wx};
  b.tube('inner_cuff_'+side,[[wrist-.024,.015,.018,wx-s*.022,.016],
    [wrist,.013,.015,wx,.021],[wrist+.006,.011,.012,wx+s*.003,.021]],b.lining,()=>[fore]);
  return {wx,wrist};
}
