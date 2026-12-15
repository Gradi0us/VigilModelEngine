import {gemmaEndpoint} from '../gemmaEndpoint';
import * as THREE from 'three';
import type {CharacterAnalysis} from '../analysis';
import {raster} from './project';

const width=256,height=512;
function plate(group:THREE.Group,a:CharacterAnalysis){
  const canvas=new OffscreenCanvas(width*3,height*3);
  const ctx=canvas.getContext('2d')!;
  const src=new OffscreenCanvas(a.image.width,a.image.height);
  src.getContext('2d')!.putImageData(a.image,0,0);
  const fit=group.userData.fit.measurements;
  const side=a.bounds.h/2;
  ctx.fillStyle='#343538';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(src,fit.axis-side/2,a.bounds.y,side,a.bounds.h,0,0,width,height);
  let overlap=0,union=0;
  for(let view=0;view<8;view++){
    const ox=((view+1)%3)*width,oy=Math.floor((view+1)/3)*height;
    const img=ctx.getImageData(ox,oy,width,height);
    const z=new Float32Array(width*height).fill(-2);
    const angle=view*Math.PI/4,cos=Math.cos(angle),sin=Math.sin(angle);
    for(const m of group.children){
      if(!(m instanceof THREE.Mesh))continue;
      const g=m.geometry,p=g.attributes.position,idx=g.index;
      const x=new Float32Array(p.count),y=new Float32Array(p.count),d=new Float32Array(p.count);
      for(let i=0;i<p.count;i++){
        x[i]=width/2+(p.getX(i)*cos-p.getZ(i)*sin)*height/1.8;
        y[i]=height*(1-p.getY(i)/1.8);
        d[i]=p.getX(i)*sin+p.getZ(i)*cos;
      }
      for(let i=0;i<idx.count;i+=3){
        const l=idx.getX(i),j=idx.getX(i+1),k=idx.getX(i+2);
        raster(width,height,x[l],y[l],x[j],y[j],x[k],y[k],(u,v,A,B,C)=>{
          const id=u+v*width;
          z[id]=Math.max(z[id],A*d[l]+B*d[j]+C*d[k]);
        });
      }
    }
    for(let i=0;i<z.length;i++){
      if(!view){
        const col=Math.floor(fit.axis+(i%width-width/2)*a.bounds.h/height);
        const row=Math.floor(a.bounds.y+Math.floor(i/width)*a.bounds.h/height);
        const ref=col>=0&&col<a.image.width&&a.mask[row*a.image.width+col];
        if(ref||z[i]>-1)union++;
        if(ref&&z[i]>-1)overlap++;
      }
      if(z[i]<-1)continue;
      const dx=z[i]-z[i-1]||0,dy=z[i]-z[i-width]||0;
      const c=170+Math.max(-78,Math.min(62,6500*(dx+dy)));
      img.data.set([c+9,c,c-7,255],4*i);
    }
    ctx.putImageData(img,ox,oy);
  }
  return {canvas,iou:overlap/Math.max(union,1)};
}

export async function review(group:THREE.Group,a:CharacterAnalysis,passes:number){
  const records:object[]=[];
  group.userData.review=records;
  group.userData.reviewAngles=[0,45,90,135,180,225,270,315];
  const actions:Record<string,[RegExp,number]>={
    deeper_back:[/^(jacket_back_|robe_inner_tunic|jacket_torso)/,1.035],
    shallower_back:[/^(jacket_back_|robe_inner_tunic|jacket_torso)/,.98],
    fuller_hair:[/^hair_back_lock_/,1.035],reduce_hair:[/^hair_back_lock_/,.98],
    stronger_folds:[/^(outer_robe_panel_|robe_lining_)/,.0009],
    softer_folds:[/^(outer_robe_panel_|robe_lining_)/,-.0006]
  };
  let before=plate(group,a);
  for(let i=0;i<Math.min(passes,3);i++){
    const response=await fetch(gemmaEndpoint+'review',{
      method:'POST',body:await before.canvas.convertToBlob(),signal:AbortSignal.timeout(240000)
    });
    if(!response.ok)throw Error('Review unavailable');
    const vote=await response.json();
    const action=Object.hasOwn(actions,vote.correction)?actions[vote.correction]:undefined;
    if(vote.hands==='check'||vote.faceMatch==='check')a.warnings.push('Gemma đề nghị kiểm tra tay hoặc khuôn mặt.');
    if(!action||records.some((r:any)=>r.correction===vote.correction)){
      records.push({...vote,accepted:false,iou:before.iou});break;
    }
    const [match,value]=action;
    const saved=new Map<THREE.BufferGeometry,Float32Array>();
    for(const m of group.children){
      if(!(m instanceof THREE.Mesh)||!match.test(m.name.replace(/^seam_[^_]+_/,'')))continue;
      const g=m.geometry,p=g.attributes.position;
      saved.set(g,p.array.slice());
      for(let j=0;j<p.count;j++){
        const z=p.getZ(j);
        if(z>=-.02)continue;
        const fade=THREE.MathUtils.smoothstep(-z,.02,.08);
        p.setZ(j,z+fade*(value>.1?z*(value-1):value*Math.sin(171*p.getX(j)+13*p.getY(j))));
      }
      g.computeVertexNormals();g.computeBoundingSphere();
    }
    // Bound every proposed edit by a displacement and local strain test.
    // Large surface changes can be invisible to the frontal silhouette.
    let safe=true,peak=0;
    for(const [g,orig] of saved){
      const p=g.getAttribute('position'),idx=g.index;
      for(let j=0;j<p.count;j++){
        const dz=Math.abs(p.getZ(j)-orig[3*j+2]);
        peak=Math.max(peak,dz);
        if(!Number.isFinite(dz)||dz>.008||(orig[3*j+2]>=-.02&&dz>0))safe=false;
      }
      if(!idx)continue;
      for(let j=0;j<idx.count;j++){
        const l=idx.getX(j),r=idx.getX(j%3===2?j-2:j+1);
        const xy=(p.getX(l)-p.getX(r))**2+(p.getY(l)-p.getY(r))**2;
        const old=xy+(orig[3*l+2]-orig[3*r+2])**2;
        const now=xy+(p.getZ(l)-p.getZ(r))**2;
        if(old>1e-10&&(now>old*1.25**2||now<old*.8**2))safe=false;
      }
    }
    const after=plate(group,a);
    const accepted=safe&&peak>0&&saved.size>0&&after.iou>=before.iou&&Number.isFinite(after.iou);
    records.push({...vote,accepted,safe,peakMm:peak*1000,before:before.iou,after:after.iou});
    if(!accepted){
      for(const [g,orig] of saved){g.attributes.position.array.set(orig);g.computeVertexNormals();g.computeBoundingSphere();}
      break;
    }
    before=after;
  }
}
