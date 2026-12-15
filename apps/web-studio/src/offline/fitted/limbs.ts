import {openSleeve} from './openArms';
import {Vector3} from 'three';
import {boundary,sampleRing} from './boundary';
import {armProfile} from './anatomy';
import {buildHand,type HandScans} from './hands';
import type {CharacterAnalysis} from '../analysis';
import {looseSleeve} from './separates';
import {type Builder,type Section,tau} from './builder';
import {rigid,blend,type Influence} from '../geometry/rig';
import {owners} from './semantic';
import {mix,smooth} from './measure';

// Label each ring as skin or fabric against the measured cheek tone and the
// garment tone. Require fabric above and a sustained skin run to the wrist.
function skinHem(b:Builder,a:CharacterAnalysis,rings:Section[],wrist:number){
  const {bounds,image:{data,width,height},mask}=a;
  const rgb=(hex:number)=>[hex>>16&255,hex>>8&255,hex&255];
  const skin=rgb(b.skin.color.getHex()),cloth=rgb(b.ivory.color.getHex());
  const dist=(p:number[],q:number[])=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
  const labels2d=owners(b.spec?.clothParse,width,height);
  if(!labels2d&&dist(skin,cloth)<40)return;
  const labels=rings.map(([t,r,,x=0])=>{
    if(t<.2||t>wrist-.025)return undefined;
    const row=Math.round(bounds.y+t*bounds.h);
    if(row<0||row>=height)return undefined;
    let vote=0,n=0;
    for(const k of [-.3,0,.3]){
      const px=Math.round(b.f.axis+(x+r*k)*bounds.h),j=row*width+px;
      if(px<0||px>=width||!mask[j])continue;
      if(labels2d){
        const id=labels2d[j];
        if(id===14){vote++;n++;continue;}
        if(id===4||id===7){vote--;n++;continue;}
      }
      const p=[data[4*j],data[4*j+1],data[4*j+2]];
      const ds=dist(p,skin),dc=dist(p,cloth);
      n++;if(ds<52&&ds<dc*.7)vote++;else if(dc<ds)vote--;
    }
    return n<2?undefined:vote>0;
  });
  const ratio=(lo:number,hi:number,want:boolean)=>{
    const v=labels.slice(lo,hi).filter(l=>l!==undefined);
    return v.length?{n:v.length,p:v.filter(l=>l===want).length/v.length}:{n:0,p:0};
  };
  for(let i=4;i<rings.length-6;i++){
    if(labels[i]!==true||rings[i][0]<.24)continue;
    // A separate wrist wrap can contribute a second fabric run.
    const wrapped=b.spec?.details.cuffs==='wrapped'&&labels2d;
    const stop=wrapped?rings.findIndex(r=>r[0]>=wrist-.085):rings.length;
    const above=ratio(0,i,false),below=ratio(i,stop,true);
    if(above.n>=3&&above.p>=.7&&below.n>=6&&below.p>=.8)return rings[i][0];
  }
}

export function fittedLimbs(b:Builder,a:CharacterAnalysis,scans:HandScans){
  const {f,tube,ivory,lining,detail,sheet}=b;
  const loose=f.style.sleeve==='flared';
  const fitted=f.style.sleeve==='fitted';
  // Independent lower-sleeve evidence: a sustained asymmetric silhouette
  // below the fingertips plus a dense gathered cuff on that same side.
  const balance=b.spec?.garmentGraph?.decisions?.sleeveBalance;
  const cue=b.spec?.sleeveEvidence;
  const trusted=balance&&balance.confidence>=.78&&balance.value===cue?.value&&
    (cue?.support??0)>=.75 ? balance.value : undefined;
  const hanging=(side:number)=>{
    if(loose||fitted)return false;
    const gather=side>0?b.spec?.details.rightGather:b.spec?.details.leftGather;
    if(trusted==='even')return false;
    if(gather!=='dense'&&trusted!==(side>0?'right_long':'left_long'))return false;
    let support=0;
    for(let i=0;i<12;i++){
      const t=.548+i*.007;
      const extent=(s:number)=>s*(f.silhouette(t,s,f.offset+s*.13,.075)-f.offset);
      if(extent(side)>.137&&extent(side)>extent(-side)+.023)support++;
    }
    return support>=7;
  };
  const wrist=loose||fitted ? .462 : f.belt+.127;
  const cuffTop=wrist-.077;
  for(const s of [-1,1]){
    const suffix=s>0?'L':'R';
    const arm='upperarm_'+suffix,fore='forearm_'+suffix;
    const foot=rigid('foot_'+suffix);
    const weight:Influence=(_,y)=>[fore,arm,smooth((y-1.08)/.19)];
    const asymmetric=hanging(s);
    const wx=asymmetric?f.offset+s*.112:loose?f.shift(wrist)+s*f.style.handX:f.silhouette(wrist-.009,s,f.shift(wrist)+s*f.cuff)-s*.015;
    const elbowX=fitted?f.silhouette(cuffTop+.012,s,f.shift(wrist)+s*f.elbow,.024)-s*.021:f.silhouette(cuffTop+.022,s,f.shift(cuffTop)+s*f.cuff)-s*.015;
    const ax=f.offset+s*(f.shoulder-.024);
    const measured=fitted?armProfile(b,a,s):undefined;
    if(measured){
      const joint=(1-measured.elbow)*b.h;
      const flex:Influence=(_,y)=>[fore,arm,smooth((y-joint+.065)/.13)];
      const rings=measured.sections;
      const hint=b.spec?.details.armHem;
      // A gathered cuff is stronger evidence than a local seam or fold.
      const gather=s>0?b.spec?.details.rightGather:b.spec?.details.leftGather;
      const covered=gather==='dense'&&['wrapped','plain'].includes(b.spec?.details.cuffs??'');
      const seam=covered?undefined:boundary(a,f.axis,.254,measured.wrist-.046,t=>sampleRing(rings,t),hint==='upper'?.28:hint==='elbow'?measured.elbow:undefined);
      // Continuous short sleeves (trousers outfits only, robes unchanged):
      // with no colour seam, split where a sustained skin-toned run starts.
      // A predicted bare patch alone can be a skin-coloured printed sleeve.
      // Require an independent marker before changing arm depth and joints.
      const corroborated=b.spec?.details.cuffs==='wrapped'||hint==='upper'||hint==='elbow';
      const bare=!seam&&corroborated&&(!covered||b.spec?.clothParse)&&f.style.trousers?skinHem(b,a,rings,measured.wrist):undefined;
      const hem=seam??bare;
      const split=hem?rings.findIndex(r=>r[0]>=hem):rings.length;
      if(bare!==undefined&&split>1){
        // Ease the hem off the skin and taper the ease back to the shoulder.
        for(let i=9;i<split;i++){
          const k=smooth((i-9)/Math.max(1,split-9));
          rings[i][1]+=.0035*k;rings[i][2]!+=.003*k;
        }
        // Sink the forearm top inside the opening to avoid coplanar faces.
        for(let i=split-1;i<Math.min(rings.length,split+3);i++){
          const k=1-(i-split+1)/4;
          rings[i][1]-=.0015*k;rings[i][2]!-=.0015*k;
        }
      }
      // A narrow bare arm without a prominent belt is less likely to
      // reach behind bulky clothing. Move wrist, elbow and hand together.
      if(hem&&hem<measured.elbow+.015&&!f.beltEvidence){
        const correction=measured.reach*.72;
        for(let i=0;i<rings.length;i++)rings[i][4]!+=correction*smooth(i/19);
        measured.reach-=correction;
      }
      // Pull the top cap underneath the torso instead of leaving a raised
      // cylinder. Match its width continuously to the measured upper arm.
      for(let i=0;i<9;i++){
        const blend=1-smooth(i/9);
        rings[i][3]!-=s*(bare?.016:.012)*blend;
        if(bare){
          rings[i][1]+=.005*blend;
          rings[i][2]+=.006*blend;
        }
        rings[i][0]+=.005*blend;
      }
      // Correct the outside edge using intact rows only. Preserve the
      // inner arm contour and share the offset with the elbow pivot.
      for(let i=3;i<rings.length-1;i++){
        const row=rings[i],edge=row[3]!+s*row[1];
        const delta=f.silhouette(row[0],s,edge,.006)-edge;
        const support=smooth((i-3)/4)*smooth((rings.length-1-i)/5);
        const move=delta*support*.42;
        row[3]!+=move;
        row[1]+=s*move;
      }
      const pivot=rings[23];
      b.positionJoint(fore,new Vector3(pivot[3]!,1-measured.elbow,pivot[4]!).multiplyScalar(b.h));
      if(split>1&&split<rings.length){
        const [y,r,z,x,d]=rings[split];
        const rim:Section[]=[[y-.005,r+.0015,z+.0015,x,d],[y,r+.0015,z+.0015,x,d],[y,r-.0004,z-.0004,x,d]];
        tube('sleeve_'+suffix,[...rings.slice(0,split-1),...rim],ivory,flex,detail).userData.measuredArm=true;
        const wrapStart=bare&&b.spec?.details.cuffs==='wrapped'
          ?rings.findIndex(r=>r[0]>=measured.wrist-.087):-1;
        if(wrapStart>split+6&&wrapStart<rings.length-2){
          const [t,rx,rz,cx,cz]=rings[wrapStart];
          const cuff=rings.slice(wrapStart).map(([t,x,z,c,d]):Section=>[t,x+.001,z+.001,c,d]);
          tube('bracer_'+suffix,[[t,rx-.001,rz-.001,cx,cz],...cuff],lining,flex,detail);
          tube('body_forearm_'+suffix,rings.slice(split-1,wrapStart+2),b.skin,flex,detail);
        }else tube('body_forearm_'+suffix,rings.slice(split-1),b.skin,flex,detail);
      }else tube('sleeve_'+suffix,rings,ivory,flex,detail).userData.measuredArm=true;
      buildHand(b,a,scans,s,measured.x,measured.wrist,false,measured.reach);
      continue;
    }
    const spread=openSleeve(b,a,s);
    if(spread){
      buildHand(b,a,scans,s,spread.wx,spread.wrist,false,0,false,s*.81);
    }else{
      const hem=cue?.shortHem;
      const shortArm=trusted===(s>0?'left_long':'right_long')&&hanging(-s);
      if(shortArm&&hem!==undefined&&hem>=.24&&hem<=.365){
        const at=(t:number,r:number)=>f.silhouette(t,s,mix(ax,wx,smooth((t-.18)/.275))+s*r,.025)-s*r;
        const edge=at(hem,.023);
        tube('sleeve_'+suffix,[[.176,.009,.012,ax],[.21,.024,.031,at(.21,.024)],
          [hem-.014,.025,.031,edge],[hem,.026,.029,edge],[hem,.023,.026,edge]],
          ivory,weight,detail).userData.inferredHem=hem;
        tube('body_forearm_'+suffix,[[hem-.014,.019,.021,edge],[hem,.019,.02,edge],
          [mix(hem,wrist,.38),.019,.021,at(mix(hem,wrist,.38),.019),.004],
          [mix(hem,wrist,.72),.014,.016,at(mix(hem,wrist,.72),.014),.012],
          [wrist,.012,.013,wx,.018]],b.skin,weight,detail);
      }else if(loose||asymmetric)looseSleeve(b,s,suffix,wx,wrist,weight,asymmetric?.68:undefined);
      else {
      const gatherHint=s>0?b.spec?.details.rightGather:b.spec?.details.leftGather;
      const strength=gatherHint==='dense'?1.18:gatherHint==='smooth'?.5:1;
      const gathers=Array.from({length:29},(_,i)=>{
        const v=i/28, y=mix(.174,cuffTop+.001,v)+.003*(1-smooth(v/.16));
        const cap=smooth(v/.14),puff=smooth((v-.55)/.37),gather=smooth((v-.91)/.09);
        const radius=fitted ? .007+.02*cap-.005*gather : .004+.021*cap+.003*puff-.012*gather;
        const nominal=mix(ax,elbowX,smooth(v*1.02))-s*.009*(1-cap);
        const edge=f.silhouette(y,s,nominal+s*radius,.014);
        const center=mix(nominal,edge-s*radius,.87*cap*(1-gather));
        return {center,radius,y,cap,gather};
      });
      sheet('sleeve_'+suffix,detail+8,28,(u,v)=>{
        const a=tau*(u-.5);
        const {center,radius,y,cap,gather}=gathers[Math.round(v*28)];
        const t=Math.max(0,1-Math.abs(v-.82)*3.5);
        const folds=.004*Math.sin(42*v+2.4*Math.sin(2*a)+s)+.002*Math.sin(62*v-3*a);
        const dr=(fitted ? .36 : 1)*(.0025*Math.sin(8*a+5*v)+.0018*Math.sin(11*a-2*v)+strength*t*folds)*(.2+.8*cap);
        const r=radius+dr*(1-.6*Math.abs(Math.sin(a)));
        const x=center;
        return [x+r*Math.sin(a),y+.008*Math.sin(a*3+v*8)*t+.005*Math.cos(a)*cap,
          .003+.009*v+(r+.012*cap*(1-gather))*Math.cos(a)];
      },ivory,weight);
      const bracer=rigid(fore);
      tube('bracer_'+suffix,[[cuffTop-.008,.018,.021,elbowX,.012],[cuffTop+.008,.018,.021,elbowX,.012],
        [cuffTop+.042,.014,.016,mix(elbowX,wx,.54),.015],[wrist-.006,.013,.014,wx,.018],
        [wrist,.015,.016,wx,.019]],ivory,bracer,24);
      if(!fitted)sheet('wrist_wrap_'+suffix,84,4,(u,v)=>{
        const a=tau*7*u, r=.0179-.0047*u+.00085*Math.sin(Math.PI*v);
        return [mix(elbowX,wx,u)+r*Math.sin(a),cuffTop+.066*u+.012*v,.012+.006*u+(r+.002)*Math.cos(a)];
      },lining,bracer);
      }
      if(loose)tube('inner_cuff_'+suffix,[[wrist-.035,.017,.018,wx,.015],[wrist+.006,.014,.014,wx,.022]],ivory,rigid(fore));
      buildHand(b,a,scans,s,wx,wrist);
    }
    if(f.style.trousers)continue;
    const fx=(f.feet-.018)*s;
    tube('body_leg_'+suffix,[[.47,.029,.036,f.shift(.47)+s*.032],[.69,.028,.029,f.shift(.69)+s*.049],
      [.853,.027,.025,fx],[.959,.016,.019,fx]],lining,blend('calf_'+suffix,'thigh_'+suffix,.4,.56),16,false);
    // Cross sections follow a turned foot, with a raised toe.
    const boot:Section[]=[[b.spec?.details.shoe==='slipper'?.947:b.spec?.details.shoe==='ankleBoot'?.91:.86,.018,.023],[.929,.018,.023],[.954,.018,.024],
      [.965,.019,.028,0,.003],[.975,.021,.039,0,.012],
      [.984,.022,.05,0,.023],[.992,.023,.052,0,.024]];
    const sole:Section[]=[[.991,.023,.052,0,.024],[.995,.023,.052,0,.024],
      [.999,.021,.049,0,.023],[1,.002,.006,0,.021]];
    for(const [label,sections] of [['boot_',boot],['sole_',sole]] as const){
      sheet(label+suffix,28,sections.length-1,(u,v)=>{
        const [y,rx,rz,,z=0]=sections[Math.round(v*(sections.length-1))];
        const a=tau*(u-.5),k=smooth((y-.95)/.032);
        const angle=s*.386*k;
        const toe=smooth((Math.cos(a)-.18)/.82);
        const shape=b.spec?.details.toe;
        const lateral=Math.sin(a)*rx*(1-(shape==='square'?-.16:shape==='pointed'?.43:.13)*toe);
        const forward=Math.cos(a)*rz+z;
        return [fx+lateral*Math.cos(angle)+forward*Math.sin(angle),
          y-.004*k*toe*toe,forward*Math.cos(angle)-lateral*Math.sin(angle)];
      },label==='boot_'?ivory:lining,foot);
    }
  }
}
