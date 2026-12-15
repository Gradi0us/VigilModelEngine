import * as THREE from 'three';
import {addRegalia,type DetailSpec} from './regalia';
import type {portraitMesh} from './face';
import {characterRig, rigid, blend, type Influence} from './geometry/rig';
import {clothPanel, ellipsoid, loft, surface, line, type Point, type Ring} from './geometry/surfaces';

interface Measurements {
  colors?: Partial<Record<'cloth'|'trim'|'hair'|'skin',string>>;
  proportions?: Partial<Record<'shoulderWidth'|'waistWidth'|'hipWidth'|'headWidth'|'hemWidth',number>>;
}
interface GeometryOptions { clothMotion?:number; enableClothSim?:boolean; polyBudget?: number; enableHairCards?: boolean; bodyDepth?: number; panelGapMm?: number; hemFlare?: number; seamOpening?: number }
function material(name:string,color:THREE.ColorRepresentation,roughness:number,metalness=0){
  const m=new THREE.MeshStandardMaterial({color,roughness,metalness,side:THREE.DoubleSide});
  m.name=name;
  return m;
}
const tau=2*Math.PI;
const clamp=THREE.MathUtils.clamp;

export function buildCharacter(analysis: Measurements,config: GeometryOptions = {}, portrait?:ReturnType<typeof portraitMesh>, spec?:DetailSpec): THREE.Group {
  const group=new THREE.Group();
  const d=spec?.details;
  group.name='Vigil_Character';
  const c=analysis.colors??{}, p=analysis.proportions??{};
  const width=(v:number|undefined, fallback:number, min:number,max:number)=>
    clamp(Number.isFinite(v)?v!*.9:fallback,min,max);
  const shoulder=width(p.shoulderWidth,.192,.15,.216);
  const waist=width(p.waistWidth,.13,.102,.151);
  const hip=width(p.hipWidth,.161,.133,.187);
  const hem=width(p.hemWidth,.217,.18,.266)*clamp(config.hemFlare??1,.9,1.35);
  const gap=clamp(config.panelGapMm??10,4,22)/1000;
  const open=clamp(config.seamOpening??.37,.12,.8);
  const skull=portrait?.skull??width(p.headWidth,.082,.067,.092);
  const detail=clamp(Math.round(Math.sqrt((config.polyBudget??50000)/50000)*42),18,96);
  const half=Math.max(10,Math.round(detail/2));
  const cloth=material('Woven cloth',c.cloth??'#e9e0cd',.76);
  if(d) cloth.color.lerp(new THREE.Color('#fff6e1'),.31);
  const under=material('Inner lining',new THREE.Color(cloth.color).multiplyScalar(.8),.84);
  const trim=material('Silk trim',c.trim??'#88937a',.54);
  const skin=material('Skin',c.skin??'#dba587',.60);
  if (Math.abs(trim.color.getHSL({h:0,s:0,l:0}).l-cloth.color.getHSL({h:0,s:0,l:0}).l)<.09) {
    trim.color.multiplyScalar(.44);
  }
  const accents={sage:'#869780',gold:'#b79453',silver:'#a1a7aa',red:'#96352b',black:'#292a2d',blue:'#476889',white:'#ebe7da'};
  if(d?.trim && Object.hasOwn(accents,d.trim)) trim.color.set(accents[d.trim as keyof typeof accents]);
  const hair=material('Hair',c.hair??'#302821',.52);
  const lip=material('Lips',new THREE.Color(skin.color).lerp(new THREE.Color('#a05450'),.54),.57);
  const dark=material('Iris',new THREE.Color(hair.color).multiplyScalar(.46),.31);
  const sclera=material('Sclera','#ede2cf',.36);
  const jade=material('Jade',new THREE.Color(trim.color).lerp(new THREE.Color('#529e84'),.46),.23);
  const fastener=material('Brushed metal','#bca873',.35,.63);
  const {add}=characterRig(group,shoulder,undefined,config.enableClothSim===false?0:config.clothMotion??1);
  const chest=blend('spine','chest',1.12,1.35);
  const skirt: Influence=(x,y)=>{
    // The continuous inner skirt stays anchored to hips and never inherits toes.
    const delta=THREE.MathUtils.smoothstep(Math.abs(x),.02,.12)*(1-THREE.MathUtils.smoothstep(y,.25,.93))*.42;
    return ['hips','cloth_skirt_'+(x>0?'L':'R'),delta];
  };
  const tube=(name:string,rs:Ring[],mat:THREE.Material,w:Influence,folds=0)=>
    add(name,loft(rs,detail,folds),mat,w);
  const oval=(name:string,center:Point,scale:Point,mat:THREE.Material,w:Influence)=>
    add(name,ellipsoid(center,scale,half),mat,w);

  tube('body_torso',[[.83,hip*.83,.093],[.925,hip*.94,.104],[1.075,waist*.92,.093],[1.24,shoulder*.83,.107],[1.34,shoulder*.94,.108],[1.395,shoulder*.9,.097],[1.453,.061,.063]],skin,chest);
  tube('neck',[[1.405,.067,.065],[1.475,.052,.051],[1.545,.055,.057]],skin,blend('neck','head',1.47,1.55));
  const head=rigid('head');
  for(const side of [-1,1]) oval('ear_'+(side>0?'L':'R'),[side*skull,1.603,.001],[.012,.022,.013],skin,head);
  if(portrait){
    const face=add('head_face',portrait.geometry,portrait.material,head);
    face.userData.scan=portrait.info;
    const rearSkin=portrait.material.clone();
    rearSkin.name='Portrait contour';
    rearSkin.map=null;
    rearSkin.emissiveMap=null;
    rearSkin.emissiveIntensity=0;
    rearSkin.vertexColors=true;
    const colors=portrait.rear.getAttribute('color');
    for(let i=0;i<colors.count;i++){
      const c=new THREE.Color().fromBufferAttribute(colors,i);
      c.lerp(skin.color,THREE.MathUtils.smoothstep(i/portrait.rimCount,0,4));
      colors.setXYZ(i,c.r,c.g,c.b);
    }
    add('head_rear',portrait.rear,rearSkin,head);
  } else {
    const face=add('head_face',loft([[1.50,.022,.038,0,.021],[1.521,skull*.65,.061,0,.015],[1.558,skull*.87,.078,0,.011],[1.61,skull,.087],[1.659,skull*.99,.095,0,-.006],[1.706,skull*.82,.081,0,-.01],[1.741,skull*.36,.045,0,-.012],[1.748,.004,.009]],detail),skin,rigid('head'));
    // The texture projector can align the visible face independently of the hair and neck.
    face.userData.referenceRegion='face';
    oval('nose_bridge',[0,1.601,.083],[.008,.031,.011],skin,head);
    oval('nose_tip',[0,1.581,.091],[.011,.009,.011],skin,head);
    add('mouth_lower_lip',line([[-.020,1.557,.077],[0,1.553,.083],[.020,1.557,.077]],.0028),lip,head);
    for (const side of [-1,1]) {
      const s=side>0?'L':'R';
      // Follow the temple curvature. Flat eyeballs clip through a narrow head.
      const x=side*skull*.39;
      const eyePoint=(t:number,h:number,offset=0):Point=>{
        const px=x+.014*t;
        const y=1.619+.0018*t*side+h;
        const z=.0876*Math.sqrt(1-(px/(skull*.998))**2);
        return [px,y,z+.0012+.0018*(1-t*t)+offset];
      };
      add('eye_'+s,surface(16,5,(u,v)=>{
        const t=u*2-1;
        return eyePoint(t,(v-.45)*.008*(1-.98*t*t));
      }),sclera,head);
      add('eye_iris_'+s,surface(12,4,(u,v)=>{
        const t=u*2-1;
        return eyePoint(.32*t,.0005+.0078*(v-.5)*Math.sqrt(1-.99*t*t),.0006);
      }),dark,head);
      add('eye_lid_'+s,line([eyePoint(-1,0),eyePoint(0,.0044),eyePoint(1,0)],.0011),hair,head);
      add('eye_brow_'+s,line([eyePoint(-side,.011),eyePoint(0,.015),eyePoint(side*1.26,.013)],.002),hair,head);
    }
  }
  if(portrait){
    // Grow swept strands from the observed temple and forehead contour.
    const contour=new THREE.CatmullRomCurve3(portrait.hairline);
    const scalp=surface(160,22,(u,v)=>{
      const a=(u-.5)*Math.PI, q=contour.getPoint(u);
      const phase=a+.034*Math.sin(8*a+2*v)+.08*Math.sin(v*3);
      const strand=.0008*Math.sin(71*phase+4*v)+.0014*Math.sin(21*phase+1.5*v);
      const r=Math.sin(Math.PI*v);
      const arc=v*Math.PI/2;
      const x=q.x*Math.cos(arc)+(.019+strand)*r*Math.sin(a);
      const fringe=.004*Math.cos(6*a)+.001*Math.sin(17*a);
      const y=q.y-.003-fringe*(1-v)+(1.749-q.y)*Math.sin(arc)+strand*r;
      const z=q.z*Math.cos(arc)+.004+(.014+strand)*r-.023*v;
      return [x,y,z];
    });
    add('hair_hairline',scalp,hair,head);
  }
  add('hair_scalp',surface(detail,half,(u,v)=>{
    const a=tau*u,edge=portrait ? 1.608+.135*Math.cos(a) : 1.584+.074*Math.cos(a);
    const lat=Math.asin(clamp((edge-1.625)/.126,-.99,.99));
    const b=THREE.MathUtils.lerp(lat,Math.PI/2-.009,v);
    return [skull*1.075*Math.sin(a)*Math.cos(b),1.625+.126*Math.sin(b),-.007+.103*Math.cos(a)*Math.cos(b)];
  }),hair,head);
  tube('hair_crown_band',[[1.712,.046,.052,0,-.034],[1.72,.05,.055,0,-.034],[1.731,.045,.051,0,-.035]],fastener,head);
  add('hair_pin',line([[-.094,1.743,-.034],[0,1.741,-.034],[.094,1.74,-.034]],.003),fastener,head);
  oval('hair_jade',[-.095,1.743,-.034],[.009,.01,.01],jade,head);
  if(!d || d.hair==='bun'||d.hair==='ponytail') oval('hair_topknot',[0,1.748,-.037],[.046,.046,.053],hair,head);
  if(d?.hair!=='short') tube('hair_ponytail',[[1.165,.011,.013,.023,-.108],[1.31,.045,.032,.011,-.123],[1.47,.053,.043,0,-.108],[1.59,.044,.04,0,-.086],[1.705,.03,.029,0,-.064]],hair,blend('hair_pony','head',1.57,1.68));
  if(config.enableHairCards!==false){
    for (const sign of [-1,1]) {
      const s=sign>0?'L':'R';
      if(portrait){
        const root=portrait.hairline[sign>0?14:2];
        for(let j=0;j<4;j++){
          const d=.003*j;
          const path=new THREE.CatmullRomCurve3([
            new THREE.Vector3(sign*(skull+.018-d),1.426+.029*j,.028+d),
            new THREE.Vector3(sign*(skull+.009+d),1.525+.009*j,.02+d),
            new THREE.Vector3(sign*(skull-.004+d),1.601,.027+d),
            new THREE.Vector3(root.x-sign*(.005-d),root.y+.017,root.z+.007)
          ]);
          add('hair_wisp_'+s+j,surface(8,22,(u,v)=>{
            const q=path.getPoint(v);
            const radius=(.0003+.0036*Math.sin(2.6*v))*(1-j*.11);
            return [q.x+radius*Math.cos(tau*u),q.y,q.z+radius*Math.sin(tau*u)];
          }),hair,head);
        }
      } else tube('hair_wisp_'+s,[[1.435,.003,.005,sign*.085,.048],[1.52,.01,.012,sign*.082,.049],[1.624,.015,.02,sign*skull*.94,.044],[1.671,.015,.023,sign*skull*.82,.052]],hair,head);
    }
  }
  const tunic=tube('robe_inner_tunic',[[.878,hip*.99,.115],[.972,hip*.94,.115],[1.05,waist+.007,.105],[1.18,waist+.025,.115],[1.29,shoulder*.9,.119],[1.37,shoulder*.99,.113],[1.40,shoulder*.94,.10],[1.458,.063,.067]],cloth,chest);
  if(spec){
    // Pull the neckline down around the sternum, exposing the existing torso.
    const pos=tunic.geometry.getAttribute('position');
    for(let i=0;i<pos.count;i++){
      if(pos.getZ(i)<=0||pos.getY(i)<1.36) continue;
      const y=pos.getY(i);
      const notch=Math.max(0,1-Math.abs(pos.getX(i))/.063);
      const t=THREE.MathUtils.smoothstep(y,1.365,1.46)*notch;
      pos.setXYZ(i,pos.getX(i),y-.071*t,pos.getZ(i)+.04*t);
    }
    tunic.geometry.computeVertexNormals();
    for(const side of [-1,1]){
      add('lining_'+side,clothPanel(5,18,(u,v)=>{
        const x=side*(.058*v+(u-.5)*.015);
        return [x,1.377+.084*v,.111-.051*v+.005*Math.sin(v*Math.PI)];
      }),cloth,chest);
    }
  }
  const inner:Ring[]=[[.092,hem,.151],[.185,hem*.975,.149],[.44,hem*.89,.142],[.69,hip*1.12,.131],[.89,hip+.005,.126],[1.03,waist+.006,.111]];
  tube('robe_inner_skirt',inner,under,skirt,d?.skirt==='pleated'?.013:.008);
  for(const side of [-1,1]){
    const s=side>0?'L':'R',arm='upperarm_'+s,fore='forearm_'+s,hand=rigid('hand_'+s);
    const sleeve=blend(fore,arm,1.08,1.215);
    const wx=side*(shoulder+.095);
    const sleeveMesh=tube('sleeve_'+s,[[.931,.035,.038,wx,.022],[.963,.042,.046,wx,.022],[1.015,.062,.068,wx-side*.006,.015],[1.031,.073,.072,wx-side*.009,.012],[1.049,.061,.061,wx-side*.009,.011],[1.078,.073,.070,wx-side*.016,.008],[1.15,.06,.065,side*(shoulder+.055),.008],[1.277,.068,.075,side*(shoulder+.033)],[1.376,.066,.070,side*shoulder],[1.411,.042,.051,side*(shoulder-.01)],...(spec?[[1.423,.027,.036,side*(shoulder-.019)],[1.427,.006,.01,side*(shoulder-.023)]] as Ring[]:[])],cloth,sleeve);
    if(d?.sleeves==='puffed'){
      const pos=sleeveMesh.geometry.getAttribute('position');
      for(let i=0;i<pos.count;i++){
        const a=tau*(i%(detail+1))/detail,y=pos.getY(i);
        if(y<.99 && d.cuffs==='wrapped'){
          pos.setXYZ(i,wx+.029*Math.sin(a),y,.023+.032*Math.cos(a));
          continue;
        }
        const taper=Math.max(0,1-Math.abs(y-1.078)/.23);
        const r=taper*(.012+.007*Math.sin(a*9+y*27)+.004*Math.sin(a*5-y*39));
        pos.setXYZ(i,pos.getX(i)+r*Math.sin(a),y+taper*.01*Math.sin(a*4+y*28),pos.getZ(i)+r*Math.cos(a));
      }
      sleeveMesh.geometry.computeVertexNormals();
    }
    if(d?.cuffs==='wrapped'){
      tube('bracer_'+s,[[.912,.032,.034,wx,.023],[.919,.034,.036,wx,.023],[.992,.041,.043,wx,.023],[1.011,.044,.046,wx,.023]],cloth,sleeve);
    }else tube('bracer_'+s,[[.918,.032,.036,wx,.024],[.943,.037,.041,wx,.023],[.978,.039,.041,wx,.022]],trim,sleeve);
    if(spec){
      tube('body_hand_'+s,[[.848,.014,.005,wx,.033],[.854,.024,.009,wx,.031],[.863,.028,.014,wx,.03],[.877,.028,.016,wx,.03],[.897,.026,.017,wx,.026],[.925,.021,.016,wx,.023]],skin,hand);
      for(let f=0;f<4;f++){
        const x=wx+side*(f-1.5)*.013;
        const y=.798+[.008,0,.005,.014][f];
        const end=x-side*(.002+.002*f);
        tube('finger_'+s+'_'+f,[[y,.002,.003,end,.044],[y+.004,.005,.005,end,.043],
          [y+.015,.0056,.006,end+.001*side,.036],[.839,.006,.0065,x,.031],[.853,.0065,.009,x,.03],[.864,.007,.009,x,.03]],skin,hand);
      }
      add('thumb_'+s,line([[wx-side*.013,.898,.03],[wx-side*.026,.873,.041],[wx-side*.027,.844,.046],[wx-side*.024,.835,.046]],.008),skin,hand);
    }else {
    oval('body_hand_'+s,[wx,.885,.029],[.031,.055,.022],skin,hand);
    for(let f=0;f<4;f++)oval('finger_'+s+'_'+f,[wx+side*(f-1.5)*.012,.84+.003*Math.abs(f-1.2),.031],[.0062,.029-.0027*Math.abs(f-1),.008],skin,hand);
    oval('thumb_'+s,[wx-side*.027,.875,.043],[.012,.025,.013],skin,hand);
    }
    const fx=.10*side;
    tube('body_leg_'+s,[[.1,.035,.038,fx],[.27,.048,.054,fx],[.45,.05,.06,fx],[.63,.067,.073,fx],[.88,.074,.084,fx*.85]],under,blend('calf_'+s,'thigh_'+s,.40,.53));
    tube('boot_'+s,[[.014,.046,.095,fx,.044],[.026,.05,.10,fx,.044],[.054,.05,.098,fx,.042],[.081,.042,.073,fx,.019],[.12,.039,.047,fx],[.18,.044,.049,fx]],cloth,rigid('foot_'+s));
    tube('sole_'+s,[[.006,.046,.094,fx,.045],[.012,.051,.102,fx,.045],[.026,.051,.102,fx,.045]],trim,rigid('foot_'+s));
    function panelPoint(u:number,v:number):Point {
      const spread=1-v;
      const a=side*THREE.MathUtils.lerp(.11+(open-.11)*spread+.014*Math.sin(v*5),Math.PI-.012,u);
      const y=THREE.MathUtils.lerp(.162+.067*(1-u)**2-.025*Math.sin(Math.PI*u),1.026,v);
      const dr=.010*Math.sin(12*a+2.3*v)*spread+(spec?.004*Math.sin(21*a+v)*spread:0);
      const rx=THREE.MathUtils.lerp(hem+.016+gap,waist+.010+gap*.4,v)+dr;
      const rz=THREE.MathUtils.lerp(.168+gap,.122+gap*.4,v)+dr;
      return [rx*Math.sin(a),y,rz*Math.cos(a)];
    }
    const panelWeight=blend('cloth_hem_'+s,'cloth_skirt_'+s,.42,.72);
    const panel=add('outer_robe_panel_'+s,clothPanel(half,half,(u,v)=>panelPoint(side>0?u:1-u,v)),cloth,panelWeight);
    panel.userData.freeEdge=true;
    add('robe_jade_border_'+s,clothPanel(5,half,(u,v)=>{
      const [x,y,z]=panelPoint(.012+.077*(side>0?u:1-u),v);
      return [x+side*.0018,y-.007*(1-v),z+.0038];
    },.0015),trim,panelWeight);
    add('shoulder_vest_'+s,clothPanel(half,8,(u,v)=>{
      const angle=Math.PI*((side>0?u:1-u)-.5);
      const t=.04+v*.95;
      const span=spec?shoulder*.73+.021*Math.sin(Math.PI*t):.105+(.035*Math.sin(Math.PI*t));
      const x=side*(shoulder*.32+span*t-(spec?.024*t*Math.sin(angle)**2:0));
      const y=1.395+.058*(1-t)-(spec?.082:.077)*(1-Math.cos(angle))+(spec?.012*Math.sin(Math.PI*t):0);
      return [x,y,(spec?.084-.013*t:.077+.032*t)*Math.sin(-angle)*side];
    }),cloth,blend('chest',arm,1.39,1.54));
    add('robe_trim_'+s,clothPanel(6,half,(u,v)=>{
      const t=side>0?u:1-u;
      const x=side*((waist*.84+.013)+(shoulder*.54-waist*.84)*v+(t-.5)*(spec?.044:.034));
      const z=.107+.011*Math.sin(v*Math.PI)-.028*Math.pow(v,5)-.024*t-(spec?.028*Math.pow(v,3):0);
      return [x,(spec?1.027:1.046)+.386*v,z];
    }),trim,chest);
    // The lapels cross in depth and end beneath the sash.
    const path=new THREE.CatmullRomCurve3([
      new THREE.Vector3(-side*waist*.57,1.027,.114+(side+1)*.005),
      new THREE.Vector3(-side*.02,1.187,.129+(side+1)*.005),
      new THREE.Vector3(side*.052,1.316,.121+(side+1)*.005),
      new THREE.Vector3(side*.089,1.4,.094),
      new THREE.Vector3(side*.060,1.458,.05),
    ]);
    add('collar_'+s,clothPanel(6,half,(u,v)=>{
      const q=path.getPoint(v),w=.037*(1-.26*v),du=(u-.5)*w;
      return [q.x+du,q.y,q.z+.0035*Math.sin(Math.PI*u)];
    }),spec?cloth:trim,chest);
  }
  tube('waist_sash',[[.989,waist+.018,.134],[.998,waist+.02,.137],[1.026,waist+.022,.139],[1.056,waist+.018,.131]],trim,rigid('hips'));
  add('waist_braid',line([[-waist*.91,1.032,.085],[-waist*.52,1.023,.124],[.013,1.01,.146],[waist*.58,1.025,.121],[waist*.94,1.036,.08]],.0048),cloth,rigid('hips'));
  oval('waist_knot',[.014,1.013,.148],[.013,.011,.009],cloth,rigid('hips'));
  if(spec) addRegalia(add,spec,shoulder,waist,cloth,trim);
  else {
  add('sash_ribbon',surface(5,half,(u,v)=>[.056*(1-v)+.014+(u-.5)*.022,.786+.224*v,.162+.007*Math.sin(5*v)]),trim,rigid('sash_tie'));
  const pendant = new THREE.TorusGeometry(.018,.004,8,24).translate(.065,.861,.166);
  add('jade_pendant',pendant,jade,rigid('sash_tie'));
  add('jade_clasp',line([[.066,.881,.164],[.052,.946,.151],[.02,1.008,.147]],.0028),fastener,rigid('sash_tie'));
  }
  const depth=clamp(config.bodyDepth??1,.85,1.3);
  for(const node of group.children) {
    if(!(node instanceof THREE.Mesh)) continue;
    const pos=node.geometry.getAttribute('position');
    for(let i=0;i<pos.count;i++){
      const y=pos.getY(i);
      const weight=THREE.MathUtils.smoothstep(y,.5,.90)*(1-THREE.MathUtils.smoothstep(y,1.38,1.49));
      pos.setZ(i,pos.getZ(i)*(1+weight*(depth-1)));
    }
    if (depth!==1) node.geometry.computeVertexNormals();
  }
  return group;
}
