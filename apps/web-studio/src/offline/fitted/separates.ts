import {Vector3} from 'three';
import {boundary,sampleRing} from './boundary';
import type {CharacterAnalysis} from '../analysis';
import {type Builder,tau,type Section} from './builder';
import {type Influence,rigid} from '../geometry/rig';
import {mix,clamp,smooth,median} from './measure';

export function separates(b:Builder,image:CharacterAnalysis){
  const {f,detail,ivory,lining,chest,hips,tube,sheet}=b;
  const radiusAt=(t:number,fallback:number)=>{
    const measured=f.style.torso[ Math.round((t-.2)*100) ];
    return measured?clamp(measured,fallback-.025,fallback+.028):fallback;
  };
  const y=f.belt,r=f.shoulder*.78;
  const w=radiusAt(y,Math.max(f.waist,f.shoulder*.55)+.006)-.006;
  const neck=Math.max(.08,f.chin+.021);
  const collarBase=Math.max(neck+.022,.182);
  tube('jacket_stand_collar',[[neck,.029,.030,f.headOffset,-.005],[mix(neck,collarBase,.45),.037,.038,f.headOffset],
    [collarBase,.05,.048,f.offset]],ivory,chest,detail);
  const torso0=Math.min(neck+.015,collarBase-.008);
  const shoulderY=Math.max(.196,torso0+.014);
  const chestY=Math.max(.242,shoulderY+.014);
  const torso:Section[]=[[torso0,.03,.035,f.headOffset],[mix(torso0,shoulderY,.48),r*.78,.046,f.offset],
    [shoulderY,r*1.10,.055,f.offset],[chestY,radiusAt(chestY,r),.064,f.offset],[.297,radiusAt(.297,r*.90),.062,f.offset],
    [y-.012,w+.006,.056,f.shift(y)],[y+.018,w+.007,.054,f.shift(y)]];
  // A continuous shirt does not need a synthetic belt at the fallback waist.
  // Inspect both flanks at the waist. A centre-only buckle under an
  // open jacket must not become a full belt outside the back panel.
  const {bounds,image:src,mask}=image;
  const sample=(t:number,x:number)=>{
    const i=Math.round(bounds.y+bounds.h*t)*src.width+Math.round(f.axis+bounds.h*(f.shift(t)+x));
    return mask[i]?[0,1,2].map(k=>src.data[4*i+k]):undefined;
  };
  // Require persistent bilateral colour transitions rather than classifying
  // a buckle, a single print or a shadow as a shirt underneath an open coat.
  const openings:number[]=[];
  for(let j=0;j<13;j++){
    const t=mix(.226,y-.036,j/12),c=sample(t,0);
    if(!c)continue;
    const edges=[-1,1].map(s=>{
      for(let i=3;i<12;i++){
        const x=i*.005,p=sample(t,x*s),q=sample(t,(x+.008)*s);
        if(p&&q&&[p,q].every(v=>Math.hypot(...v.map((a,k)=>a-c[k]))>65))return x;
      }
      return 0;
    });
    if(edges.every(Boolean)&&Math.abs(edges[0]-edges[1])<.023)openings.push((edges[0]+edges[1])*.5);
  }
  const fold=(a:number,v:number)=>.0019*Math.sin(13*a+6*v)*v;
  if(openings.length<8)tube('jacket_torso',torso,ivory,chest,detail*2,true,fold);
  else {
    // Keep the posterior UV coordinates unchanged. Remove the front strip
    // from the indexed shell and close its cut edges against the lining.
    const n=2*detail,k=torso.length-1;
    const gap=clamp(Math.round(n*Math.asin(clamp(median(openings)/r,.18,.57))/tau),2,detail-2);
    const left=detail-gap,right=detail+gap;
    const coat=sheet('jacket_torso',n,k,(u,v)=>{
      const [t,rx,rz,x=0]=torso[Math.round(v*k)];
      const a=(u-.5)*tau,dr=fold(a,v);
      const lift=.003*Math.exp(-((Math.abs(u*n-detail)-gap)**2)/2);
      return [x+(rx+dr)*Math.sin(a),t,(rz+dr)*Math.cos(a)+lift];
    },ivory,chest,.0014);
    const g=coat.geometry,count=(n+1)*(k+1),src=Array.from(g.index!.array),faces:number[]=[];
    for(let i=0;i<src.length;i+=3){
      const a=src[i],b=src[i+1],c=src[i+2];
      const col=Math.min(a%(n+1),b%(n+1),c%(n+1));
      if(col<left||col>=right)faces.push(a,b,c);
    }
    g.userData.exterior=2*(n-2*gap)*k;
    for(let j=0;j<k;j++)for(const i of [left,right]){
      const a=j*(n+1)+i,b=a+n+1;
      const [p,q]=i===left?[a,b]:[b,a];
      faces.push(q,p,p+count,q,p+count,q+count);
    }
    g.setIndex(faces);
    g.computeVertexNormals();
    const shirt=sheet('robe_inner_shirt',detail,k,(u,v)=>{
      const [t,rx,rz,x=0]=torso[Math.round(v*k)];
      const a=(u-.5)*2*(gap+3)*tau/n;
      return [x+rx*Math.sin(a),t,(rz-.004)*Math.cos(a)];
    },lining,chest,.001);
    shirt.userData.openingSupport=openings.length/13;
    coat.userData.opening=[left,right];
  }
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
  // A knotted overshirt can continue well below the first belt edge.
  // Confirm the cloth colour at several heights before extending its skirt.
  const chestTone=sample(.265,-.037);
  const support=Array.from({length:9},(_,i)=>sample(y+.06+i*.016,-.012))
    .filter(rgb=>rgb&&chestTone&&Math.hypot(...rgb.map((v,k)=>v-chestTone[k]))<76).length;
  const overshirt=b.spec?.details.belt==='knotted'&&support>=5&&end>y+.13;
  sheet('jacket_tail',detail*2,overshirt?36:16,(u,v)=>{
    const a=(u-.5)*tau;
    if(overshirt){
      // Carry the side panels around the seat. The back hem follows the
      // inferred apron length, with a shorter transition near each hip.
      const rear=smooth((Math.abs(a)-1.04)/.64);
      const bottom=mix(hem,Math.min(y+.26,end+.019),rear);
      const t=mix(y+.006,bottom,v);
      const easing=smooth((t-y)/.128);
      const ripple=v*(.0027*Math.sin(15*a+v)+.0016*Math.cos(22*a-3*v));
      const rx=mix(w+.008,.097,easing)+.007*v+ripple;
      const rz=.062+.022*easing+.01*v+ripple;
      return [f.shift(t)+rx*Math.sin(a),t+v*(.004*Math.sin(5*a)-.006*Math.cos(3*a)),
        rz*Math.cos(a)];
    }
    const t=mix(y+(belt?.006:-.002),hem,v);
    const radius=mix(w+.007,radiusAt(Math.min(.49,end),r+.008),v)+.0015*Math.sin(12*a+v*2);
    return [f.shift(t)+radius*Math.sin(a),t-.003*v*Math.cos(4*a),
      (.061+.005*v+.002*Math.cos(16*a))*Math.cos(a)];
  },ivory,hips,.001);
  if(overshirt){
    const length=Math.min(end+.013,y+.255);
    sheet('robe_apron',22,24,(u,v)=>{
      const x=mix(-w*.62,w*.95,u)+.006*v;
      const t=mix(y+.018,length-.048*u,v);
      const z=.069+.011*v+.004*Math.sin(11*u+v*2)-.009*u*u;
      return [f.shift(t)+x,t,z];
    },ivory,hips,.0016);
    for(const side of [-1,1]){
      sheet('outer_robe_panel_'+(side>0?'L':'R'),18,20,(u,v)=>{
        const q=side>0?u:1-u;
        const t=mix(y+.018,length-.028+.025*q,v);
        const angle=mix(.51+.24*v,1.78,q);
        const flare=.006*v*Math.sin(q*11+side);
        return [f.shift(t)+side*(w+.013+.024*v+flare)*Math.sin(angle),t,
          (.082+.017*v+flare)*Math.cos(angle)+.01*(1-q)];
      },ivory,hips,.0017);
    }
  }
  // Posterior volume only: rear(a)=0 across the front half and at the flanks,
  // so the projected front outline and width are unchanged. The seat uses
  // the trouser cloth and tapers below the crotch into the leg tubes, which
  // removes the dark horizontal block and the exposed gap at the rear.
  const seatEnd=end-.007;
  const rear=(a:number,v:number)=>Math.max(0,-Math.cos(a))**2*
    (.004+.011*smooth(v/.4)*(1-.75*smooth((v-.62)/.38)));
  if(!overshirt)tube('trouser_seat',[[y+.012,w,.05],[.47,.091,.06],[mix(.47,end-.007,.5),.091,.056],[end-.007,.066,.043]],lining,hips,detail);
  else tube('trouser_seat',[[y+.012,w,.05],[mix(y+.012,.47,.5),mix(w,.091,.6),.056],[.47,.091,.06],
    [mix(.47,seatEnd,.5),.091,.057],[seatEnd,.074,.047],[seatEnd+.02,.058,.04]],ivory,hips,detail,true,rear);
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
    const root:Section[]=overshirt?[[.437,.034,.042,s*.044],[.464,.044,.052,s*.046]]:[[.46,.047,.054,s*.047]];
    tube('trouser_'+side,[...root,...legRings],ivory,leg,detail,true,
      (a,v)=>.0018*Math.cos(9*a+8*v)+.002*v*Math.sin(38*v+Math.sin(4*a))+
        (overshirt?.007:0)*Math.max(0,-Math.cos(a))**2*(1-smooth(v/.22)));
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
export function looseSleeve(b:Builder,s:number,side:string,wx:number,wrist:number,weight:Influence,end=b.f.style.drapeEnd){
  const {f,sheet,ivory,detail}=b;
  const shoulder=f.offset+s*(f.shoulder-.026);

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
  const drop='drape_'+side;
  b.joint(drop,[wx*b.h,(1-wrist)*b.h,.012*b.h],'forearm_'+side);
  sheet('sleeve_drape_'+side,14,20,(u,v)=>{
    const q=s>0?u:1-u;
    const y=mix(wrist+.049-.034*q,end-.046*q,v);
    const width=mix(.089,.037,v)+.008*Math.sin(4*v);
    const x=path[Math.round(20*v)]-s*(1-q)*width;
    return [x,y,-.02+.018*Math.sin(q*Math.PI)+.006*Math.cos(5*Math.PI*q+2*v)];
  },ivory,(_,y)=>['forearm_'+side,drop,smooth(((1-wrist)*b.h-y)/.13)],.001);
}
