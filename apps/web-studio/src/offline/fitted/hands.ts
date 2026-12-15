import * as THREE from 'three';
import type {CharacterAnalysis} from '../analysis';
import {rigid} from '../geometry/rig';
import {type Builder} from './builder';
import {skinWeights} from './skinWeights';
import {skinSurface} from './skinSurface';
import {clamp,smooth} from './measure';

type Points=[number,number,number][];
export type HandScans={left?:Points;right?:Points};
export async function scanHands(file:File,url:string,a:CharacterAnalysis):Promise<HandScans>{
  const w=new Worker(new URL('hands.js',url));
  try{
    return await new Promise<HandScans>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Hand scan timeout')),35000);
      w.onerror=e=>{clearTimeout(timer);reject(Error(e.message));};
      w.onmessage=({data})=>{clearTimeout(timer);if(data.error)reject(Error(data.error));else resolve(data);};
      w.postMessage({file,width:a.image.width,height:a.image.height,bounds:a.bounds});
    });
  }finally{w.terminate();}
}

export function buildHand(b:Builder,a:CharacterAnalysis,scans:HandScans,s:number,wx:number,wrist:number,fallback=false,reach=0,stable=false,tilt=0):void{
  const side=s>0?'L':'R',d=b.spec?.details;
  const pose=fallback?'relaxed':s>0?d?.rightPose:d?.leftPose,glove=(s>0?d?.rightCover:d?.leftCover)==='glove';
  const {h,skin,ivory,piece}=b;
  const mat=glove?ivory:skin;
  const source=s>0?scans.right:scans.left;


  const points=source?.map(([x,y,z])=>new THREE.Vector3(
    (x*a.image.width-b.f.axis)/a.bounds.h,(y*a.image.height-a.bounds.y)/a.bounds.h,-z));
  const usable=points?.length===21&&Math.abs(points[0].x-wx)<.047&&Math.abs(points[0].y-wrist)<.046;
  const measured=usable?points:undefined;
  const scale=measured?clamp(.073/measured[12].distanceTo(measured[0]),.76,1.24):1;
  const wristPoint=new THREE.Vector3(wx*h,(1-wrist)*h,(.021-reach)*h);
  const relaxedSide=b.f.style.trousers&&!measured&&(!pose||pose==='relaxed');
  const size=(relaxedSide?1.035:.945)*(measured?clamp(measured[12].distanceTo(measured[0])/.08,.91,1.09):1);
  const unit=h/1800*size;
  const roll=s*(measured?.24:relaxedSide?.96:.46);
  const axis=new THREE.Vector3(0,1,0);
  const forward=new THREE.Vector3(0,0,1);
  const normalise=(v:THREE.Vector3)=>new THREE.Vector3(s*v.x,-v.y,v.z).multiplyScalar(unit).applyAxisAngle(axis,roll).applyAxisAngle(forward,tilt).add(wristPoint);
  // Screen Y is inverted here, so undo the wrist tilt with the same sign.
  const local=(x:number,y:number,z:number)=>new THREE.Vector3(x-wristPoint.x,wristPoint.y-y,z-wristPoint.z).applyAxisAngle(forward,tilt).applyAxisAngle(axis,-roll).multiply(new THREE.Vector3(s,1,1)).divideScalar(unit);
  const palmId='hand_'+side;
  b.positionJoint(palmId,wristPoint);
  const spread=pose==='spread'?1.65:1, curl=pose==='curled'?1.48:1;
  const digits=['thumb','index','middle','ring','little'].map((name,i)=>{
    const r=[7.8,6.45,6.65,6.16,5.48][i];
    const x=[-16,-21.3,-6.75,7.6,21.1][i], y=[19,66,69,66,59][i];
    const length=[66,70,74,69,55][i],bend=curl*[.6,.78,.98,1.13,1.24][i];
    const joints=[0,.45,.765,1].map((t,j)=>{
      const q=i===0?new THREE.Vector3(-16-29*Math.sin(t*1.62),19+length*t*.92,-1-15*t*t):
        new THREE.Vector3(x*(1+(.16+spread-1)*t)-5*t*t,
          y+length*t-(bend-.64)*16*t*t,4-.008*x*x+5*t-27*bend*t*t);
      if(measured){
        const target=measured[1+4*i+j].clone().sub(measured[0]).multiplyScalar(1800*scale);
        if(!stable)target.applyAxisAngle(axis,-roll);
        if(j>0&&!stable){
          const lengthPx=measured[1+4*i+j].distanceTo(measured[4*i+j])*1800*scale;
          const expected=length*[0,.45,.315,.235][j];
          q.y+=clamp(lengthPx-expected,-4,4)*.38;
        }
        q.x+=clamp(target.x*s-q.x,-6,6)*(.1+.53*t);
        q.y+=clamp(target.y-q.y,-11,11)*(.12+.55*t);
        q.z+=clamp(target.z*.43-q.z,-12,12)*(.15+.52*t);
      }
      return q;
    });
    const ids=[0,1,2].map(j=>'digit_'+side+'_'+name+'_'+j);
    return {r,joints,ids,name};
  });
  // Separate adjacent phalanges even if the projection foreshortens the hand.
  for(let j=1;j<4;j++)for(let i=2;i<5;i++){
    const digit=digits[i],prev=digits[i-1],q=digit.joints[j];
    q.x=Math.max(q.x,prev.joints[j].x+prev.r+digit.r+2.7);
    q.x=Math.min(48,q.x);
  }

  const segments=digits.flatMap(({joints,r},i)=>joints.slice(0,3).map((p,j)=>{
    const v=joints[j+1].clone().sub(p);
    return {p,v,i,j,r,inv:1/v.lengthSq()};
  }));
  const union=(a:number,b:number,k:number)=>Math.min(a,b)-Math.max(k-Math.abs(a-b),0)**2/(4*k);
  const ball=(x:number,y:number,z:number,a:number,b:number,c:number)=>
    (Math.sqrt(x*x/(a*a)+y*y/(b*b)+z*z/(c*c))-1)*Math.min(a,b,c);
  function field(x:number,y:number,z:number){
    // Carpus, metacarpal arch, thenar and hypothenar eminences.
    if(x < -61||x>58||z < -68||z>25||y>164)return 18;
    let f=ball(x,y-12,z+1,19,31,14);
    f=union(f,ball(x,y-42,z+Math.pow(x*.069,2),28.6,34,12.2),6);
    f=union(f,ball(x+13,y-31,z+7,13.2,24,9.6),4);
    f=union(f,ball(x-16,y-37,z+7,10.5,24,7.1),4);
    f=union(f,ball(x,y-57+x*.13,z-1+x*x*.008,28.8,16,9.6),4.6);
    for(const {p,v,inv,r,i,j} of segments){
      const dx=x-p.x,dy=y-p.y,dz=z-p.z;
      if(Math.abs(dx)>Math.abs(v.x)+17||Math.abs(dy)>Math.abs(v.y)+17||Math.abs(dz)>Math.abs(v.z)+17)continue;
      const t=clamp((dx*v.x+dy*v.y+dz*v.z)*inv,0,1);
      const u=(j+t)/3;
      const width=r*(1.06-.21*u+.055*Math.cos(t*6.283)-.043*Math.exp(-((t-.88)**2)*140));
      const d=Math.sqrt((dx-v.x*t)**2+(dy-v.y*t)**2+((dz-v.z*t)*(1+.1*u))**2)-width;
      f=union(f,d,j===0?(i===0?6:4.4)*(1-t)+.5:.85);
    }
    return f;
  }
  // Keep the acquisition lattice stable across presets. The downstream
  // allocator controls tessellation independently of anatomical fitting.
  let g:THREE.BufferGeometry;
  try{g=skinSurface(field,measured||pose==='spread'||pose==='curled'?1.91:1.91*.955);}
  catch(error){
    if(fallback)throw error;
    if(measured&&!stable)return buildHand(b,a,scans,s,wx,wrist,false,reach,true,tilt);
    a.warnings.push('Lưới tay tự giao. Đã thay bằng dáng tay thả lỏng.');
    return buildHand(b,a,{},s,wx,wrist,true,reach,false,tilt);
  }
  for(const {joints,ids} of digits)ids.forEach((id,j)=>b.joint(id,normalise(joints[j]).toArray(),j?ids[j-1]:palmId));
  for(const {ids,joints,r,name} of digits){
    for(const [j,id] of ids.entries()){
      const bone=b.group.getObjectByName(id)!;
      const flex=new THREE.Vector3(1,0,name==='thumb'?s*.62:0).applyAxisAngle(axis,roll);
      const direction=normalise(joints[j+1]).sub(normalise(joints[j])).normalize();
      flex.addScaledVector(direction,-direction.dot(flex)).normalize();
      bone.userData.flexAxis=flex.toArray();
      if(j===2){
        bone.userData.tip=normalise(joints[3]).sub(normalise(joints[2])).toArray();
        bone.userData.pad=r*unit*.83;
      }
    }
  }
  const p=g.getAttribute('position'),idx=g.index!;
  // Relax sampling artefacts without flattening knuckles.
  const sum=new Float32Array(p.count*3),degree=new Uint16Array(p.count);
  for(let pass=0;pass<3;pass++){
    sum.fill(0);degree.fill(0);
    for(let k=0;k<idx.count;k++){
      const i=idx.getX(k),j=idx.getX(k%3===2?k-2:k+1);
      sum[i*3]+=p.getX(j);sum[i*3+1]+=p.getY(j);sum[i*3+2]+=p.getZ(j);degree[i]++;
    }
    for(let i=0;i<p.count;i++){
      const v=new THREE.Vector3().fromBufferAttribute(p,i);
      v.lerp(new THREE.Vector3().fromArray(sum,i*3).divideScalar(degree[i]),.47);
      if(pass===2){
        // Sculpt after polygonization to preserve connectivity at the finger webs.
        if(v.y>74&&!glove){
          let nearest=Infinity,offset=new THREE.Vector3(),amount=0;
          for(const seg of segments){
            const delta=v.clone().sub(seg.p);
            const u=clamp(delta.dot(seg.v)*seg.inv,0,1);
            delta.addScaledVector(seg.v,-u);
            if(delta.lengthSq()>=nearest)continue;
            nearest=delta.lengthSq();offset=delta;
            const fold=Math.exp(-((u-.86)**2)/.004);
            // Dorsal knuckles and volar pads follow each flexed segment.
            const dorsal=new THREE.Vector3(0,-seg.v.z,seg.v.y).normalize();
            const facing=delta.dot(dorsal)/Math.max(.001,delta.length());
            const knuckle=seg.j<2?Math.exp(-((1-u)**2)/.048):0;
            const pad=seg.j===2?Math.sin(Math.PI*u)**2:0;
            amount=.074*knuckle*Math.max(0,facing)+.064*pad*Math.max(0,-facing)
              +(seg.j===2?.084:-.057)*Math.sin(Math.PI*u)**2
              -(seg.j<2?.086*Math.max(0,-facing):0)*fold;
          }
          v.addScaledVector(offset,amount*smooth((v.y-74)/12));
        }
        v.copy(normalise(v));
      }
      p.setXYZ(i,v.x,v.y,v.z);
    }
  }
  if(s>0)for(let i=0;i<idx.count;i+=3){
    const t=idx.getX(i);idx.setX(i,idx.getX(i+1));idx.setX(i+1,t);
  }
  g.computeVertexNormals();
  const surface=mat.clone();
  if(!glove){
    const tint=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++){
      const q=local(p.getX(i),p.getY(i),p.getZ(i));
      let warmth=0;
      for(const digit of digits)for(const joint of digit.joints){
        warmth+=Math.exp(-q.distanceToSquared(joint)/95);
      }
      tint.set([1,.986-.124*warmth,.983-.105*warmth],i*3);
    }
    g.setAttribute('color',new THREE.BufferAttribute(tint,3));surface.vertexColors=true;
    // Tint the untextured palm to the observed lower forearm when exposed.
    const arm=b.group.getObjectByName('body_forearm_'+side);
    if(arm instanceof THREE.Mesh){
      const samples:number[][]=[[],[],[]],p=arm.geometry.attributes.position;
      const base=skin.color.clone().convertLinearToSRGB().toArray();
      for(let i=0;i<p.count;i++){
        const t=1-p.getY(i)/h;
        if(t<wrist-.052||t>wrist-.004)continue;
        const x=Math.round(b.f.axis+p.getX(i)*a.bounds.h/h);
        const y=Math.round(a.bounds.y+t*a.bounds.h),j=y*a.image.width+x;
        const d=a.image.data;
        if(!a.mask[j]||base.some((v,k)=>Math.abs(v*255-d[j*4+k])>68))continue;
        for(let k=0;k<3;k++)samples[k].push(d[j*4+k]);
      }
      if(samples[0].length>8){
        const rgb=samples.map(v=>v.sort((a,b)=>a-b)[v.length>>1]/255);
        surface.color.setRGB(rgb[0],rgb[1],rgb[2],THREE.SRGBColorSpace);
        surface.emissive.copy(surface.color);
      }
    }
  }
  const palm=piece('body_hand_'+side,g,surface,(x,y,z)=>{
    const q=local(x,y,z);
    let best=Infinity,hit=segments[0],along=0;
    for(const seg of segments){
      const d=q.clone().sub(seg.p),t=clamp(d.dot(seg.v)*seg.inv,0,1);
      const dist=d.addScaledVector(seg.v,-t).lengthSq();
      if(dist<best){best=dist;hit=seg;along=t;}
    }
    const {i,j}=hit,ids=digits[i].ids;
    if(best>145||q.y<digits[i].joints[0].y-9)return [palmId];
    if(j===0&&along<.5)return [palmId,ids[0],smooth((q.y-hit.p.y+8)/18)];
    if(j===2&&along>.5)return [ids[2]];
    const k=along>.5?j+1:j;
    return [ids[k-1],ids[k],smooth((j+along-k+.34)/.68)];
  },false);
  skinWeights(g);
  palm.userData.handFit={source:fallback?'anatomy':measured?'landmarks':pose&&pose!=='hidden'?'gemma':'anatomy',pose,glove,digits:5,stable};
  if(glove)return;
  const nail=skin.clone();nail.color.lerp(new THREE.Color('#f5c5b5'),.26);nail.roughness=.37;
  for(const {joints,ids,r,name} of digits){
    const end=normalise(joints[3]),dir=end.clone().sub(normalise(joints[2])).normalize();
    const normal=new THREE.Vector3(name==='thumb'?-s*.57:0,0,1).applyAxisAngle(axis,roll);
    normal.addScaledVector(dir,-normal.dot(dir)).normalize();
    const across=new THREE.Vector3().crossVectors(dir,normal).normalize();
    const ell=new THREE.SphereGeometry(1,16,10);
    ell.scale(r*unit*.635,r*unit*.91,r*unit*.115);
    ell.applyMatrix4(new THREE.Matrix4().makeBasis(across,dir,normal));
    end.addScaledVector(dir,-r*unit*.54).addScaledVector(normal,r*unit*.76);
    piece('nail_'+side+'_'+name,ell.translate(end.x,end.y,end.z),nail,rigid(ids[2]),false);
  }
}
