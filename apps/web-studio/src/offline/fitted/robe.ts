import {separates} from './separates';
import {type Builder,tau} from './builder';
import {clamp,mix,smooth} from './measure';
import {rigid,type Influence} from '../geometry/rig';
import type {Point} from '../geometry/surfaces';

export function fittedRobe(b:Builder,image:import('../analysis').CharacterAnalysis){
  const {f,sheet,tube,ivory,lining,trim,skin,hips,chest,detail,cfg}=b;
  const B=f.belt, W=f.waist, center=f.shift;
  const gap=clamp(cfg.panelGapMm??10,4,22)/1800;
  const H=f.hem*clamp(cfg.hemFlare??1,.9,1.35);
  const open=clamp((cfg.seamOpening??.37)/.37,.46,1.75);
  const depth=clamp(cfg.bodyDepth??1,.85,1.3);
  const R=f.shoulder*.732;
  const n=Math.ceil(1.6*detail);
  const x=f.headOffset;
  const closure=b.spec?.garmentGraph?.decisions?.closure;
  const wrap=closure?.value==='wrap'&&closure.confidence>=.58;
  const yokeTop=f.chin+.032;
  const neckTop=Math.max(.06,f.chin-.026);
  const neckBase=Math.max(yokeTop+.022,.190);
  const torsoTop=Math.min(yokeTop+.006,neckBase-.012);
  tube('body_torso',[[torsoTop,.023,.028,x],[mix(torsoTop,.190,.52),.027,.034,x,.004],[Math.max(neckBase,.190),R*.82,.043,f.offset,.003],
    [.22,R*.97,.055,f.offset],[.277,R*.91,.053,f.offset],
    [B,W*.97,.047,center(B)],[.458,W*1.19,.057,center(.458)]],skin,chest,detail,true);
  // Strictly monotonic cervical rings prevent ring inversion on tall hair/topknot rigs
  // and preserve exposed neck volume above the lowered robe neckline at 90-deg side profiles.
  // Keep the throat behind the jaw. Anchor the intermediate rings
  // to the chin, independent of the height of the hair and collar.
  const neckEnd=neckBase+.020;
  const jaw=f.chin;
  const throat=Math.min(neckBase-.005,jaw+.023);
  const radius=clamp(f.faceHeight*.30,.019,.026);
  if(!b.group.getObjectByName('head_face')?.userData.continuousHead)tube('neck',[
    [neckTop,radius,.026,x,-.012],
    [mix(neckTop,jaw,.72),radius*.95,.024,x,-.011],
    [jaw,radius*.94,.023,x,-.010],
    [mix(jaw,throat,.48),radius*.93,.023,x,-.009],
    [throat,radius,.025,mix(x,f.offset,.32),-.006],
    [mix(throat,neckBase,.55),.027,.031,mix(x,f.offset,.72),-.003],
    [neckBase,.031,.039,f.offset,.002],
    [neckEnd,.039,.042,f.offset,.003],
  ],skin,(_,y)=>['neck','head',smooth((y-1.5)/.08)],detail,false);
  if(f.style.trousers){separates(b,image);return depth;}
  // Continuous yoke lowered to collarbone/nape base so neck skin remains naturally visible at 90 deg.
  sheet('robe_yoke',detail*2,12,(u,v)=>{
    const a=(u-.5)*tau, side=Math.abs(Math.sin(a));
    const front=Math.max(0,Math.cos(a));
    const y=mix(yokeTop,.198+.023*side+.014*front,v)+.030*front**5;
    const rx=mix(.026,R+.005,smooth(v));
    const rz=mix(.032,.059,smooth(v));
    return [center(y)+rx*Math.sin(a),y,rz*Math.cos(a)];
  },ivory,chest);
  // Separate back panels from the inner tunic. The centre fold sits under the sash.
  for(const s of [-1,1]){
    sheet('jacket_back_'+(s>0?'L':'R'),detail,22,(u,v)=>{
      const t=s>0?1-u:u;
      const angle=t*1.59-.026;
      const y=mix(.164+.036*t,B+.01,v);
      const flare=smooth((y-.158)/.048),taper=smooth((y-.213)/(B-.205));
      const tension=smooth((v-.45)/.5);
      const fold=(.0024*Math.sin(11*angle+2*v)+.0014*Math.sin(23*angle-3*v)
        +tension*.0022*Math.sin(32*v-5*angle))*Math.sin(Math.PI*v);
      const rx=mix(.042,mix(R+.007,W+.006,taper),flare)+fold;
      const rz=mix(.046,.066,flare)+.004*Math.sin(Math.PI*v)+fold+(s>0?.0013:0);
      return [center(y)+s*rx*Math.sin(angle),y,-rz*Math.cos(angle)];
    },ivory,chest,.0011);
  }
  // The inside wrap is continuous across the chest. Its neckline opens
  // along the centreline and crosses under the viewer's right lapel.
  sheet('robe_inner_tunic',n,18,(u,v)=>{
    const a=tau*(u-.5);
    const y=mix(.144+.032*Math.sin(a)**2+.041*Math.max(0,1-Math.abs(a)/.49),B+.018,v);
    const taper=smooth((y-.216)/(B-.215));
    const bulge=Math.sin(v*Math.PI);
    const dr=.0022*Math.sin(a*19+v*11)*v+.002*Math.sin(v*31+a*2)*v;
    const rx=mix(R,W+.001,taper)*mix(.41,1,smooth((y-.14)/.055))+.002*bulge+dr;
    const rz=mix(.042,.056,smooth((y-.146)/.066))+.006*bulge+dr;
    return [center(y)+rx*Math.sin(a),y,rz*Math.cos(a)];
  },ivory,chest);
  for(const side of [-1,1]){
    const s=side>0?'L':'R';
    const dir=(u:number)=>side>0?u:1-u;
    sheet('shoulder_vest_'+s,18,10,(u,v)=>{
      const a=(dir(u)-.5)*Math.PI;
      const t=.01+v*.99;
      return [center(.2)+side*mix(.027,f.shoulder-.008-.015*Math.sin(a)**2,Math.sin(t*Math.PI/2)),
        mix(yokeTop+.003,.182,t)+.023*t**5+.052*(1-Math.cos(a))+.0008*Math.sin(10*a)*t,
        -side*(.029+.009*Math.sin(Math.PI*t))*Math.sin(a)];
    },ivory,chest,.0014);
    // Narrow jacket fronts run from the neck over the shoulder to the belt.
    sheet('jacket_front_'+s,12,18,(u,v)=>{
      const t=dir(u), y=mix(.181+.022*t,B+.014,v);
      const k=smooth((y-.21)/(B-.2));
      const rx=mix(R+.007,W+.009,k)*mix(.8,1,smooth(v*5));
      const a=mix(.465+.14*k,1.53,t);
      const edge=(1-smooth(t*5))*Math.sin(Math.PI*v);
      const r=.002*Math.sin(a*17+v*4)+edge*.0025;
      return [center(y)+side*(rx+r)*Math.sin(a),y,(.044+.017*smooth((y-.18)/.036)+.010*Math.sin(v*Math.PI)+r)*Math.cos(a)+.005*edge];
    },ivory,chest,.0018);
    sheet('robe_trim_'+s,6,20,(u,v)=>{
      const t=dir(u),y=mix(.161+.011*t,B+.013,v);
      const base=mix(f.shoulder*.397,W*.83,smooth(v));
      return [center(y)+side*(base+(t-.5)*.018),y,.023+.026*smooth(v*5)+.013*Math.sin(Math.PI*v*.86)-.009*t+.001*Math.sin(v*16)];
    },trim,chest,.0013);
    // The collar follows the nape, wraps the side of the neck, then
    // lies flat on the tunic instead of terminating in an exposed tab.
    sheet('collar_'+s,6,36,(u,v)=>{
      const t=dir(u);
      if(v<=.25){
        const a=v*2*Math.PI;
        const r=.025+.005*t;
        return [center(.15)+side*r*Math.sin(a),yokeTop-.005+.014*t,-r*Math.cos(a)];
      }
      const y0=yokeTop-.005+.014*t;
      const k=(v-.25)/.75;
      const end=side>0?B-.006:wrap?Math.min(B-.035,.267):.209;
      const y=mix(y0,end,k);
      // Keep the crossing below the collar root even on tall headpieces.
      const crossing=Math.max(.199,y0+.025);
      const at=(y-y0)/(crossing-y0);
      const q=at<1?(.026+.005*t)*(1-at):-(wrap?.124:.099)*(y-crossing)/.3;
      const start=smooth((y-y0)/.02);
      const z=.02*start+.046*smooth((y-y0)/.062)+.002*Math.sin(t*Math.PI)-.003*t;
      return [center(y)+side*(q+(t-.5)*.013*start),y,z*start+(side>0?.0008:0)];
    },ivory,chest,.001);
  }
  const skirt:Influence=(x,y)=>['hips','cloth_skirt_'+(x>0?'L':'R'),.34*smooth((1.08-y)/.72)*smooth(Math.abs(x)/.12)];
  const beltY=B+.019;
  const amplitude=b.spec?.details.folds==='pleats'?1.24:b.spec?.details.folds==='smooth'?.54:1;
  const wave=(a:number,v:number)=>amplitude*(.005*Math.sin(17*a-1.7*v)+.0025*Math.cos(31*a+1.4*v)+.004*Math.max(0,-Math.cos(a))*Math.sin(15*a+2*v));
  sheet('robe_inner_skirt',detail*3,24,(u,v)=>{
    const a=tau*(u-.5), dr=wave(a,v)*(.32+.68*v);
    const hem=.931-.02*Math.sin(a)**2+.004*Math.sin(11*a);
    const y=mix(B+.003,hem,v);
    const rx=mix(W*.93,H*.992,v)+dr;
    // A periodic fan of rear folds starts below the sash. Keep the
    // front profile fixed and close the UV seam at both ends of the arc.
    const rear=Math.max(0,-Math.cos(a))**2;
    const fan=.0045*rear*smooth(v/.35)*Math.sin(12*a+.9*Math.sin(3*v));
    const rz=mix(.054,.082,v)+dr+fan;
    return [center(y)+rx*Math.sin(a),y,rz*Math.cos(a)];
  },lining,skirt);
  // Asymmetric centre apron and folded diagonal end. This is independent
  // of both the full under-skirt and the two outer panels.
  sheet('robe_apron',22,24,(u,v)=>{
    const t=u*2-1;
    const end=.883-.035*t-.01*Math.sin(4*t)-.021*t*t;
    const y=mix(B+.007,end,v);
    const r=mix(.026,.056,v),x=t*r;
    const curl=(1-smooth((1-Math.abs(t))/.21))*v*v;
    const dr=(.0014+.003*v)*Math.sin(4*Math.PI*u+v*1.9)+.0019*Math.sin(11*u+1)
      +.004*curl+.003*Math.sin(Math.PI*v);
    return [center(y)+x-.006*v,y,mix(.065,.099,v)-.01*t*t+dr];
  },ivory,skirt,.0016);
  for(const side of [-1,1]){
    const s=side>0?'L':'R';
    const weight:Influence=(_,y)=>['cloth_hem_'+s,'cloth_skirt_'+s,smooth((y-.36)/.44)];
    for(const layer of [0,1]){
      const at=(u:number,v:number):Point=>{
        const fall=smooth((v-.14)/.86);
        const end=layer===0?.79+.068*smooth(u*4):.67+.132*smooth(u*2.9)+.023*Math.sin(Math.PI*u);
        const y=mix(beltY-.019,end,v);
        const expand=clamp((y-beltY)/.474,0,1);
        // The lining falls nearly vertically. The outer edge peels away
        // diagonally with a separate fold direction and a rolled free lip.
        const start=layer===0?(.424-.092*v+.037*Math.sin(v*5+side))*open:
          (.58+.34*fall+.058*Math.sin(v*4+side))*open;
        const a=mix(start,Math.PI-.003,u);
        const unpin=smooth(v/.26),lip=1-smooth(u/.105);
        const back=Math.max(0,-Math.cos(a));
        const phase=layer?12*a-3.8*v+side*.85:19*a+2*v+side*.23;
        const ripple=(layer?.0046:.0028)*Math.sin(phase)+.0016*Math.cos(phase*2.2+v);
        const roll=lip*(layer?.009:.004)*(.52+.48*fall);
        const dr=unpin*(ripple*(.38+.62*v)+roll+.003*back*v*Math.cos(9*a-3*v));
        const rx=mix(W+.001,H*(layer?.94:.903),expand)+gap*(layer+1)+dr;
        const rz=mix(.057,layer?.109:.096,expand)+gap*(layer+1)+dr;
        return [center(y)+side*rx*Math.sin(a), y+fall*(layer?.009:.005)*Math.sin(a*9+side+layer),
          rz*Math.cos(a)+.004*(1-u)+unpin*lip*(layer?.009:.004)];
      };
      const mirror=(u:number)=>side===1?u:1-u;
      sheet((layer?'outer_robe_panel_':'robe_lining_')+s,detail,19,(u,v)=>at(mirror(u),v),layer?ivory:trim,weight,layer?.002:.0015);
      if(!layer)sheet('robe_jade_border_'+s,5,23,(u,v)=>{
        const [x,y,z]=at(.042*mirror(u),v);
        return [x+side*.001,y+.004*v,z+.0018];
      },trim,weight,.001);
    }
  }
  tube('waist_sash',[[B-.026,W+.008,.062,center(B)],[B-.023,W+.009,.068,center(B)],
    [B-.01,W+.009,.069,center(B)],[B+.011,W+.009,.07,center(B)],
    [B+.023,W+.011,.074,center(B)],[B+.026,W+.010,.072,center(B)]],trim,hips,detail*2);
  // Wrap the same binding around the hidden half of the sash. Both hems
  // follow the measured ellipse and move with the belt rather than the back.
  const binding=trim.clone();
  binding.color.lerp(ivory.color,.27);binding.roughness=.61;
  for(const sign of [-1,1]){
    sheet('sash_binding_'+sign,detail,5,(u,v)=>{
      const a=(u-.5)*Math.PI,top=sign<0;
      const lift=.0011*Math.sin(v*Math.PI);
      const rz=(top?.0686:.0741)+lift;
      return [center(B)+(W+(top?.009:.011)+lift)*Math.sin(a),
        B+sign*.020-.004*(v-.5)+.0008*Math.sin(a*5),-rz*Math.cos(a)];
    },binding,hips,0,false);
  }
  // Apply the same depth transform to all fitted layers after assembly.
  return depth;
}
