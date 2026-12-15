import {auricle} from './auricle';
import {continuousHead} from './continuousHead';
import * as THREE from 'three';
import {type Builder,tau} from './builder';
import {mix,smooth,type Portrait} from './measure';
import type {Point} from '../geometry/surfaces';
import {rigid} from '../geometry/rig';

export function fittedHead(b:Builder,scan:Portrait){
  const {f,h,head,hair,skin,metal,oval,piece,tube,sheet,cord,detail}=b;
  const x=f.headOffset,cy=f.forehead,chin=f.chin;
  const scale=f.faceHeight/.18;
  const half=scan.skull*scale;
  const depth=scale*.088;
  const transform=new THREE.Matrix4().makeScale(scale*h,scale*h,scale*h);
  transform.setPosition(x*h,(1-chin-scale*1.5)*h,0);
  // Deform the forehead, rear seam and hair roots together. Below the
  // brow the scan and its texture stay fixed.
  function raise(y:number){
    return h*f.lift*smooth((f.forehead+.21*f.faceHeight-(1-y/h))/(.21*f.faceHeight));
  }
  scan.geometry.applyMatrix4(transform);
  // Regularized relief on the actual landmark graph. Respect the depth
  // discontinuities of the eyelids and lips; never slide landmarks in XY.
  const landmarks=scan.geometry.attributes.position;
  const span=Math.abs(landmarks.getX(468)-landmarks.getX(469));
  const confidence=smooth((scan.info.widthPx-22)/76)*(scan.info.mirrored?.65:1);
  const unit=Math.min(.0045,span*.065)*(.38+.62*confidence);
  const index=scan.geometry.index!;
  const links=Array.from({length:landmarks.count},()=>new Set<number>());
  for(let i=0;i<index.count;i++){
    const a=index.getX(i),c=index.getX(i-i%3+(i+1)%3);
    links[a].add(c);links[c].add(a);
  }
  const anchors=new Map<number,number>();
  for(const [ids,w] of [
    [[6,197,195,5],b.spec?.details.bridge==='high'?.85:.55],[[4,1,19],1],
    [[98,327],.24],[[2,94,97,326,60,290],-.47],[[61,291,13,14],-.35],
    [[0,17,37,267,84,314],.53],[[40,270,91,321],.32],[[18,200],-.16],
    [[152,175,199],.43],[[50,280,101,330],.31],[[33,263,133,362],-.22],
    [[159,160,158,386,385,387],.42],[[145,144,153,374,373,380],.26],
    [[27,28,29,257,258,259,23,24,25,253,254,255],-.31],
    [[468,469],.25],[[46,276,53,283],.34]
  ] as const)for(const i of ids)anchors.set(i,w);
  let dz=new Float32Array(landmarks.count);
  for(let pass=0;pass<7;pass++){
    const old=dz;
    dz=old.map((_,i)=>{
      let sum=0,weight=.32;
      for(const j of links[i]){
        const w=1/(1+Math.abs(landmarks.getZ(i)-landmarks.getZ(j))/Math.max(span*.11,.001));
        sum+=w*old[j];weight+=w;
      }
      if(anchors.has(i)){sum+=anchors.get(i)!*9;weight+=9;}
      return sum/weight;
    });
  }
  for(let i=0;i<dz.length;i++)landmarks.setZ(i,landmarks.getZ(i)+dz[i]*unit);
  if(f.lift>0)for(let i=0;i<landmarks.count;i++)landmarks.setY(i,landmarks.getY(i)+raise(landmarks.getY(i)));
  const face=continuousHead(b,scan);
  face.userData.relief={confidence,anchors:anchors.size,maxMm:Math.max(...dz)*unit*1000};
  scan.material.emissiveIntensity=.19;
  skin.emissive.copy(skin.color);
  skin.emissiveIntensity=scan.material.emissiveIntensity;
  skin.roughness=scan.material.roughness;
  for(const [center,key] of [[468,'eyeLeft'],[469,'eyeRight']] as const){
    if(b.spec?.details[key]==='closed')continue;
    const v=new THREE.Vector3().fromBufferAttribute(landmarks,center);
    const r=scale*h*.012;
    const geo=new THREE.SphereGeometry(r,18,12).translate(v.x,v.y,v.z-r-.001);
    piece('eye_core_'+key,geo,skin,head,false);
  }
  const rim=new THREE.CatmullRomCurve3(scan.hairline.map(q=>{
    const pt=q.clone().applyMatrix4(transform);
    pt.y+=raise(pt.y);return pt;
  }));
  // Construct one continuous shell. Its lower boundary follows the
  // forehead samples, passes behind the ears and descends to the nape.
  const crownY=f.style.bun?Math.max(.013,cy-f.hair*.94):.001;
  const w=Math.max(f.hair*1.005,half*1.12);
  const fibers=hair.clone();
  const hairColor=hair.color.clone().convertLinearToSRGB();
  const raw=new Uint8Array(1024*128*4);
  for(let j=0;j<128;j++)for(let i=0;i<1024;i++){
    const t=j/127, ang=tau*i/1024;
    const u=ang+.021*Math.sin(8*ang+5*t)+.024*Math.cos(4*ang-2*t);
    const k=1.035+.16*Math.cos(193*u)+.12*Math.sin(71*u)+.10*Math.sin(18*u)+.08*Math.sin(322*u)+.04*Math.sin(i*173+j*.71);
    raw.set([255*hairColor.r*k,255*hairColor.g*k,255*hairColor.b*k,255],(j*1024+i)*4);
  }
  const map=new THREE.DataTexture(raw,1024,128);
  map.colorSpace=THREE.SRGBColorSpace;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  fibers.roughness=.48;
  fibers.map=map;
  fibers.color.set(0xffffff);
  const locks=(a:number,v:number)=>{
    const t=a+.028*Math.sin(7*a+5*v)+.05*Math.sin(v*3);
    return .00085*Math.cos(23*t)+.00037*Math.sin(47*t);
  };
  const sideRoot=rim.getPoint(1);
  const sideZ=sideRoot.z/h;
  const sideY=1-sideRoot.y/h;
  const cap=(u:number,v:number):Point=>{
    const a=(u-.5)*tau;
    const arc=Math.abs(a);
    const side=Math.sign(a);
    const curl=locks(a,v);
    let bottom:Point;
    if(arc<=Math.PI/2){
      const q=rim.getPoint(.5+a/Math.PI);
      bottom=[q.x/h-x,1-q.y/h-.0006+.0021*Math.cos(7*a)+.0005*Math.sin(26*a),q.z/h+.0012];
    }else{
      const t=(arc-Math.PI/2);
      bottom=[side*half*Math.cos(t),mix(sideY,chin+.02,smooth(t*.93)),sideZ-.036*Math.sin(t)];
    }
    const t=(1-v)*Math.PI/2, blend=smooth((1-v)*4.2);
    const theta=a+.095*Math.sin(6*a)*Math.sin(2*t);
    const radius=(Math.cos(t)*.993+.007);
    const dx=mix(bottom[0],w*Math.sin(theta)*(1+.055*Math.sin(2*t)),blend)*radius;
    const dz=mix(bottom[2]+.008,(depth+.013)*Math.cos(theta),blend)*radius;
    const y=bottom[1]-(bottom[1]-crownY)*Math.sin(t);
    return [x+dx+curl*Math.sin(a)*radius,y+curl*Math.sin(2*t),
      dz-.008+curl*Math.cos(a)*radius-.006*Math.sin(t)];
  };
  sheet('hair_scalp',detail*4,23,cap,fibers,head,0,false);
  // Join the hairline to the same measured front rim, even under grazing light.
  sheet('hair_root',detail*2,3,(u,v)=>{
    const q=rim.getPoint(u);
    const top=cap(.25+u*.5,1);
    return [mix(top[0],q.x/h,v),
      mix(top[1],1-q.y/h+.0003,v),
      mix(top[2],q.z/h-.0006,v)];
  },hair,head,0,false);
  // A narrow, uneven edge softens the transition into the forehead.
  // Use one continuous strip so the silhouette remains stable at small sizes.
  if(b.cfg.enableHairCards!==false){
    sheet('hair_fringe',detail*6,3,(u,v)=>{
      const a=.315+.37*u;
      const root=cap(a,1);
      const reach=.0007+.0005*Math.sin(133*u)+.00036*Math.cos(337*u);
      return [root[0]+.0007*v*Math.sin(18*u),root[1]+reach*v,
        root[2]+.00026*Math.sin(v*Math.PI)-.00045*v];
    },fibers,head,0,false);
  }
  // The roots bend backwards continuously, leaving a fine edge at the temples.
  for(const side of [-1,1]){
    for(let j=0;j<9;j++){
      const start=.5+side*(.023+.024*j);
      sheet('hair_lock_'+side+'_'+j,4,14,(u,v)=>{
        const root=start+side*.034*Math.sin((1-v)*Math.PI)+.008*(u-.5)*Math.sin(v*Math.PI);
        const pt=cap(root,v);
        const lift=(.00018+.00035*Math.sin(u*Math.PI))*Math.sin(Math.PI*v);
        return [pt[0]+side*lift,pt[1]-lift,pt[2]+lift];
      },hair,head,0,false);
    }
  }
  if(f.style.flowing){
    const arc=b.spec?.details.locks==='curly'?3:b.spec?.details.locks==='wavy'?2:1;
    // Stagger three overlapping veils. A short nape fills the hairline,
    // leaving the moving length entirely made of tapered locks.
    for(let i=0;i<51;i++){
      const layer=Math.floor(i/17),lane=i%17,offset=(lane-8+.28*(layer-1))/8;
      const phase=i*2.39996;
      const end=.428-.054*offset**2-.021*layer+.022*Math.sin(phase);
      const strand=sheet('hair_back_lock_'+i,8,38,(u,v)=>{
        const t=smooth(v),a=tau*u+.36*Math.sin(6*v+phase);
        const wave=(.0022*arc*Math.sin(v*8+offset*4+layer)+.006*Math.sin(8*v+phase)*v)*t;
        const taper=1-.26*t-.71*smooth((v-.54)/.46);
        const emergence=smooth(v*6);
        const radius=(.0049-.00084*layer+.0008*Math.sin(phase))*taper*(.14+.86*emergence);
        const rootWidth=.55+.3*emergence;
        const curl=.008*Math.sin(v*9+phase)*t;
        const start=chin-.064+.009*Math.cos(phase);
        return [x+offset*w*(rootWidth-.19*t)+wave+.006*t+radius*Math.sin(a),
          mix(start,end,v),-.023-.020*emergence-.049*smooth(v*1.65)+.008*offset**2
          -layer*(.004+.004*t)*emergence+curl+radius*.77*Math.cos(a)];
      },fibers,rigid('hair_pony'),0,false);
      strand.userData.inferred=true;
    }
    tube('hair_ponytail',[
      [cy,w*.64,.014,x,-.031],[chin-.03,w*.82,.017,x,-.038],
      [chin,w*.76,.015,x,-.046],[chin+.024,w*.55,.008,x,-.057],
      [chin+.049,w*.22,.003,x,-.067],[chin+.06,.001,.001,x,-.071]
    ],fibers,rigid('hair_pony'),detail*2,false,(a,v)=>.0012*Math.sin(a*16+v*5)*(1-v));
  }
  const isBun=f.style.bun;
  const accessory=b.spec?.details.headpiece;
  if(isBun){
    tube('hair_topknot',[[0,.002,.003,x,-.012],[.004,w*.3,.012,x,-.011],
      [.012,w*.46,.019,x,-.011],[.025,w*.48,.02,x,-.012],
      [.039,w*.36,.017,x,-.012]],fibers,head,detail*2,false,(a,v)=>.001*Math.sin(a*8+v)*Math.sin(v*Math.PI));
    if(accessory&&accessory!=='none'){
    tube('hair_band',[[.022,w*.51,.022,x,-.011],[.03,w*.53,.023,x,-.012],[.033,w*.5,.022,x,-.012]],metal,head,24);
    if(accessory==='pin'||accessory==='both'||f.style.pin)cord('hair_pin',[[x-.055,.028,.011],[x,.028,.013],[x+.055,.028,.011]],.0011,metal,head);
    if(accessory==='crown'||accessory==='both'){
    for(const s of [-1,1]){
      cord('crown_arc_'+s,[[x,.011,.015],[x+s*.008,.019,.018],[x+s*.016,.017,.013],[x+s*.018,.027,.013],[x,.027,.019]],.0016,metal,head);
    }
    oval('crown_stone',[x,.022,.018],[.004,.005,.003],b.jade,head);
    }
    }
  }
  for(const s of [-1,1]){
    const ear=auricle(scan.geometry,x*h,s);
    const tint=skin.clone();
    tint.vertexColors=true;
    piece('ear_'+s,ear,tint,head,false);
    // Comb the scalp behind the helix instead of letting its lower edge
    // slice through the concha. Keep the long temple strands independent.
    const {cy:ey,cz,root:temple,size}=ear.userData.anchor;
    for(const mesh of b.group.children){
      if(!(mesh instanceof THREE.Mesh)||!/^hair_(scalp|root|lock_|fringe)/.test(mesh.name))continue;
      const pos=mesh.geometry.attributes.position;
      for(let i=0;i<pos.count;i++){
        const distance=s*(pos.getX(i)-x*h);
        if(distance<=0)continue;
        const v=(pos.getY(i)-ey)/size,u=(pos.getZ(i)-cz)/size+.16*v;
        const weight=smooth((1.44-Math.hypot(u/.62,v))/.58);
        pos.setX(i,x*h+s*mix(distance,Math.min(distance,temple-.04*size),weight));
      }
      mesh.geometry.computeVertexNormals();
    }
    if(b.cfg.enableHairCards===false||!f.style.flowing)continue;
    for(let j=0;j<5;j++){
      const root=rim.getPoint(s>0?.84+.022*j:.16-.022*j);
      const r=new THREE.CatmullRomCurve3([new THREE.Vector3(root.x/h,1-root.y/h-.008,root.z/h+.002),
        new THREE.Vector3(x+s*(half+.001*j),cy+.029,.012+.002*j),
        new THREE.Vector3(x+s*(half+.001*j),chin-.004,.009+.002*j),
        new THREE.Vector3(x+s*(w+.002*Math.sin(j)),chin+.018+.005*j,.025+.003*j)]);
      sheet('temple_lock_'+s+'_'+j,6,15,(u,v):Point=>{
        const q=r.getPoint(v), width=.0016*(1-v)+.00008;
        return [q.x+width*Math.cos(tau*u),q.y,q.z+width*Math.sin(tau*u)];
      },hair,head,0,false);
    }
  }
}
