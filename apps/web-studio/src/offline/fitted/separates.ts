import {Vector3} from 'three';
import {boundary,sampleRing} from './boundary';
import type {CharacterAnalysis} from '../analysis';
import {type Builder,tau,type Section} from './builder';
import {type Influence,rigid} from '../geometry/rig';
import {mix,clamp,smooth} from './measure';

export function separates(b:Builder,image:CharacterAnalysis){
  const {f,detail,ivory,lining,chest,hips,tube,sheet}=b;
  const radiusAt=(t:number,fallback:number)=>{
    const measured=f.style.torso[ Math.round((t-.2)*100) ];
    return measured?clamp(measured,fallback-.025,fallback+.028):fallback;
  };
  const y=f.belt,r=f.shoulder*.78;
  const w=radiusAt(y,Math.max(f.waist,f.shoulder*.55)+.006)-.006;
  const neck=Math.max(.08,f.chin+.004);
  const collarBase=Math.max(neck+.036,.182);
  tube('jacket_stand_collar',[[neck,.033,.035,f.headOffset],[mix(neck,collarBase,.45),.037,.038,f.headOffset],
    [collarBase,.05,.048,f.offset]],ivory,chest,detail);
  const torso0=Math.min(neck+.015,collarBase-.008);
  tube('jacket_torso',[[torso0,.03,.035,f.headOffset],[mix(torso0,.196,.48),r*.78,.046,f.offset],
    [.196,r*1.10,.055,f.offset],[.242,radiusAt(.242,r),.064,f.offset],[.297,radiusAt(.297,r*.90),.062,f.offset],
    [y-.012,w+.006,.056,f.shift(y)],[y+.018,w+.007,.054,f.shift(y)]],ivory,chest,detail*2,true,
    (a,v)=>.0019*Math.sin(13*a+6*v)*v);
  // A continuous shirt does not need a synthetic belt at the fallback waist.
  // Inspect both flanks at the waist. A centre-only buckle under an
  // open jacket must not become a full belt outside the back panel.
  const {bounds,image:src,mask}=image;
  const sample=(t:number,x:number)=>{
    const i=Math.round(bounds.y+bounds.h*t)*src.width+Math.round(f.axis+bounds.h*(f.shift(t)+x));
    return mask[i]?[0,1,2].map(k=>src.data[4*i+k]):undefined;
  };
  const band=(x:number)=>{
    const top=sample(y-.038,x),mid=sample(y,x),bottom=sample(y+.038,x);
    if(!top||!mid||!bottom)return 0;
    return Math.hypot(...mid.map((c,i)=>c-(top[i]+bottom[i])*.5));
  };
  const tucked=f.beltEvidence&&band(0)>45&&[-1,1].every(s=>band(s*w*.76)<32);
  const belt=!tucked&&(f.beltEvidence||['buckle','sash'].includes(b.spec?.details.belt??''));
  b.group.userData.beltPlacement=tucked?'under-outer':belt?'external':'unconfirmed';
  if(belt)tube('waist_sash',[[y-.017,w+.009,.061,f.shift(y)],[y-.015,w+.012,.064,f.shift(y)],
    [y+.013,w+.014,.065,f.shift(y)],[y+.016,w+.012,.062,f.shift(y)]],lining,hips,detail*2);
  const end=clamp(f.style.join,.495,.62);
  // Exclude a detected buckle from candidates for the coat bottom.
  const beltEdge=b.spec?.details.belt==='buckle'&&(f.style.shirtEnd??1)<y+.065;
  const hem=clamp(beltEdge?end:(f.style.shirtEnd??Math.min(.495,end)),y+.028,end);
  sheet('jacket_tail',detail*2,16,(u,v)=>{
    const a=(u-.5)*tau;
    const t=mix(y+(belt?.006:-.002),hem,v);
    const radius=mix(w+.007,radiusAt(Math.min(.49,end),r+.008),v)+.0015*Math.sin(12*a+v*2);
    return [f.shift(t)+radius*Math.sin(a),t-.003*v*Math.cos(4*a),
      (.061+.005*v+.002*Math.cos(16*a))*Math.cos(a)];
  },ivory,hips,.001);
  tube('trouser_seat',[[y+.012,w,.05],[.47,.091,.06],[mix(.47,end-.007,.5),.091,.056],[end-.007,.066,.043]],lining,hips,detail);
  for(const s of [-1,1]){
    const side=s>0?'L':'R';
    const leg:Influence=(_,height)=>{
      if(height>.84)return ['thigh_'+side,'hips',smooth((height-.84)/.16)];
      return ['calf_'+side,'thigh_'+side,smooth((height-.37)/.22)];
    };
    // A calibrated sign, not metric depth. Reject joined legs and clamp
    // the offset so the projected outline and width remain unchanged.
    const slope=b.spec?.clothField?.stance;
    const retreat=typeof slope==='number'&&Number.isFinite(slope)&&f.style.split>.55?
      clamp(-slope*.105,0,.031):0;
    const back=(t:number)=>-retreat*smooth((t-.59)/.265);
    if(retreat){
      b.positionJoint('foot_'+side,new Vector3(s*(f.feet-.017)*b.h,.11,back(.94)*b.h));
      b.group.userData.stance={source:'relative-depth',estimated:true,ankleMm:1000*b.h*retreat};
    }
    const sections:Section[]=[];
    let previous=.056;
    for(let i=0;i<=30;i++){
      const t=.5+i/64;
      const {inner,outer}=f.style.legs[i];
      const width=clamp((outer-inner)*.5,.019,.061);
      const center=clamp((inner+outer)*.5,previous-.009,previous+.009);
      previous=center;
      sections.push([t,width,width*.8+.014,f.shift(t)+s*center,back(t)]);
    }
    const tall=b.spec?.details.shoe==='tallBoot';
    const shorts=tall?undefined:boundary(image,f.axis,.585,.742,t=>sampleRing(sections,t),b.spec?.details.legHem==='knee'?.69:undefined);
    const ankle=tall?(boundary(image,f.axis,.733,.846,t=>sampleRing(sections,t))??.79):boundary(image,f.axis,.867,.951,t=>sampleRing(sections,t),b.spec?.details.legHem==='ankle'?.926:undefined)??.937;
    const cut=sections.findIndex(r=>r[0]>=ankle);
    const split=shorts?sections.findIndex(r=>r[0]>=shorts):cut;
    const legRings=sections.slice(0,split);
    const [sy,sr,sz,sx,sd]=sections[split];
    legRings.push([sy,sr+.002,sz+.002,sx,sd],[sy,sr-.001,sz-.001,sx,sd]);
    tube('trouser_'+side,[[.46,.047,.054,s*.047],...legRings],ivory,leg,detail,true,
      (a,v)=>.0018*Math.cos(9*a+8*v)+.002*v*Math.sin(38*v+Math.sin(4*a)));
    if(shorts)tube('body_shin_'+side,sections.slice(split-1,cut+1),b.skin,leg,detail);
    const boot=sections.slice(cut-1);
    boot[0]=[Math.min(ankle-.002,boot[1][0]-.004),boot[0][1]+.001,boot[0][2]+.001,boot[0][3],back(ankle)];
    const [,,rz,cx]=boot[boot.length-1];
    const toe=f.style.legs[31];
    const tx=s*clamp((toe.outer+toe.inner)*.5,Math.abs(cx!)-.009,Math.abs(cx!)+.009);
    const radius=clamp((toe.outer-toe.inner)*.5,.021,.04);
    const foot=rigid('foot_'+side);
    const bootWeight:Influence=(_,h)=>['foot_'+side,'calf_'+side,smooth((h-.067)/.1)];
    const heel=back(.98),length=.065+retreat*.28;
    tube('boot_'+side,[...boot,[.98,radius,rz+.019,tx,.017+heel],[.993,radius,length,tx,.028+heel]],lining,bootWeight,detail);
    tube('sole_'+side,[[.991,radius,length,tx,.028+heel],[.997,radius,length,tx,.028+heel],[1,.001,.002,tx,.026+heel]],lining,foot,detail);
  }
}

// An open cuff rises over the wrist and continues into a hanging back panel.
// The forearm and hand remain separate from that panel.
export function looseSleeve(b:Builder,s:number,side:string,wx:number,wrist:number,weight:Influence){
  const {f,sheet,ivory,detail}=b;
  const shoulder=f.offset+s*(f.shoulder-.026);
  const end=f.style.drapeEnd;
  const edge=(t:number)=>f.silhouette(t,s,f.shift(t)+s*f.style.reach,.039);
  sheet('sleeve_'+side,detail,24,(u,v)=>{
    const a=tau*(u-.5),puff=smooth(v/.17);
    const t=mix(.177,wrist,v);
    const y=t+.029*(1-Math.cos(a))*v*v;
    const x=mix(shoulder,wx,v)-s*.007*(1-puff);
    const radius=mix(.011,.031,puff)+.016*v*v;
    const outer=f.silhouette(t,s,x+s*radius,.027);
    const center=mix(x,outer-s*radius,.94*puff);
    const dr=.0026*Math.sin(9*a+4*v)*puff;
    return [center+(radius+dr)*Math.sin(a),y,.012*v+(.015+.029*puff+dr)*Math.cos(a)];
  },ivory,weight);
  const path=Array.from({length:21},(_,i)=>{
    const t=mix(wrist,end,i/20);
    return edge(t);
  });
  sheet('sleeve_drape_'+side,14,20,(u,v)=>{
    const q=s>0?u:1-u;
    const y=mix(wrist+.049-.034*q,end-.046*q,v);
    const width=mix(.089,.037,v)+.008*Math.sin(4*v);
    const x=path[Math.round(20*v)]-s*(1-q)*width;
    return [x,y,-.02+.018*Math.sin(q*Math.PI)+.006*Math.cos(5*Math.PI*q+2*v)];
  },ivory,weight,.001);
}
