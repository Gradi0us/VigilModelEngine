import {owners,blocked,swatch,textureBack} from './semantic';
import {floralPrint} from './motif';
import {recoverDye} from './dye';
import * as THREE from 'three';
import type {CharacterAnalysis} from '../analysis';
import type {Fit} from './measure';
import {clamp,smooth} from './measure';

// Rasterize once in the reference camera, then once per UV chart. A front
// accessory must never appear again on a deeper garment during motion.
type Pixel=(x:number,y:number,a:number,b:number,c:number)=>void;
export function raster(w:number,h:number,px:number,py:number,qx:number,qy:number,rx:number,ry:number,fn:Pixel){
  const ax=qx-px,ay=qy-py,bx=rx-px,by=ry-py,det=ax*by-ay*bx;
  if(Math.abs(det)<1e-7)return;
  const x0=Math.max(0,Math.ceil(Math.min(px,qx,rx))),x1=Math.min(w-1,Math.floor(Math.max(px,qx,rx)));
  const y0=Math.max(0,Math.ceil(Math.min(py,qy,ry))),y1=Math.min(h-1,Math.floor(Math.max(py,qy,ry)));
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const b=((x-px)*by-(y-py)*bx)/det,c=(ax*(y-py)-ay*(x-px))/det;
    if(b>=-1e-6&&c>=-1e-6&&b+c<=1.000001)fn(x,y,1-b-c,b,c);
  }
}

type Field=import('../regalia').DetailSpec['clothField'];
function decoder(field:Field){
  if(!field)return;
  const {width:w,height:h,data,box}=field;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>1536||h>1536||
    !Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0||
    typeof data!=='string'||data.length!==4*Math.ceil(w*h/3))return;
  let raw:string;
  try{raw=atob(data);}catch{return;}
  if(raw.length!==w*h)return;
  const signal=Int8Array.from(raw,c=>c.charCodeAt(0));
  return (x:number,y:number)=>{
    const u=Math.floor((x-box[0])*w/box[2]),v=Math.floor((y-box[1])*h/box[3]);
    return u<0||v<0||u>=w||v>=h?0:clamp(signal[v*w+u],-18,18);
  };
}

// Apply one smooth, signed offset to the stacked front panels after UV baking.
// Depth from a single view cannot determine metric relief, so cap it at 2.7 mm.
export function displaceCloth(group:THREE.Group,a:CharacterAnalysis,f:Fit,field:Field){
  if(!field?.relief)return;
  const sample=decoder({...field,data:field.relief});
  if(!sample)return;
  const {width,height}=a.image;
  let count=0,peak=0;
  for(const obj of group.children){
    if(!(obj instanceof THREE.Mesh)||!/^(robe_|outer_robe|jacket_|collar_|seam_|waist_sash|sash_binding|shoulder_vest)/.test(obj.name))continue;
    const p=obj.geometry.getAttribute('position');
    let changed=false;
    for(let i=0;i<p.count;i++){
      const z=p.getZ(i);
      if(z<=0)continue;
      const x=(f.axis+a.bounds.h*p.getX(i)/f.bodyHeight)/width;
      const y=(a.bounds.y+a.bounds.h*(1-p.getY(i)/f.bodyHeight))/height;
      const dx=field.box[2]/field.width,dy=field.box[3]/field.height;
      const value=(4*sample(x,y)+sample(x-dx,y)+sample(x+dx,y)+sample(x,y-dy)+sample(x,y+dy))/8;
      const shift=.00015*value*smooth(z/.065);
      if(!shift)continue;
      p.setZ(i,z+shift);
      peak=Math.max(peak,Math.abs(shift));
      count++;
      changed=true;
    }
    if(changed){
      obj.geometry.computeVertexNormals();
      obj.geometry.computeBoundingBox();
      obj.geometry.computeBoundingSphere();
    }
  }
  if(count)group.userData.depthTrial={vertices:count,peakMm:peak*1000,estimated:true};
}

export interface BackReference {
  image: ImageData;
  mask: Uint8Array;
  bounds: { x: number; y: number; w: number; h: number };
  axis: number;
}

export function project(group:THREE.Group,a:CharacterAnalysis,f:Fit,resolution:number,recover:boolean,hints?:import('../regalia').DetailSpec['details'],field?:Field,backRef?:BackReference,parse?:import('../regalia').DetailSpec['clothParse']){
  const sample=decoder(field);
  const {image,mask,bounds}=a, {width:w,height:h,data}=image;
  const owner=recover?owners(parse,w,h):undefined;
  const patch=owner&&!backRef?swatch(a,owner):undefined;
  const z=new Float32Array(w*h).fill(-999);
  const meshes=group.children.filter((obj):obj is THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>=>obj instanceof THREE.Mesh);
  const parts=new Set(meshes.map(m=>m.name));
  const skin=meshes.find(m=>m.name==='body_torso')?.material.color.clone().convertLinearToSRGB();
  const complexion=skin?.toArray().map(c=>255*c);
  const zBack=backRef?new Float32Array(backRef.image.width*backRef.image.height).fill(999):undefined;
  const charts=meshes.map(obj=>{
    const g=obj.geometry,p=g.getAttribute('position'),idx=g.index!;
    const sx=new Float32Array(p.count),sy=new Float32Array(p.count);
    const sbx=backRef?new Float32Array(p.count):undefined;
    const sby=backRef?new Float32Array(p.count):undefined;
    for(let k=0;k<p.count;k++){
      sx[k]=f.axis+bounds.h*p.getX(k)/f.bodyHeight-.5;
      sy[k]=bounds.y+bounds.h*(1-p.getY(k)/f.bodyHeight)-.5;
      if(backRef&&sbx&&sby){
        // 180-deg rear camera flips world X relative to the front view axis
        sbx[k]=backRef.axis-backRef.bounds.h*p.getX(k)/f.bodyHeight-.5;
        sby[k]=backRef.bounds.y+backRef.bounds.h*(1-p.getY(k)/f.bodyHeight)-.5;
      }
    }
    for(let i=0;i<idx.count;i+=3){
      const l=idx.getX(i),m=idx.getX(i+1),r=idx.getX(i+2);
      const zl=p.getZ(l),zm=p.getZ(m),zr=p.getZ(r);
      raster(w,h,sx[l],sy[l],sx[m],sy[m],sx[r],sy[r],(x,y,A,B,C)=>{
        const j=y*w+x;
        z[j]=Math.max(z[j],A*zl+B*zm+C*zr);
      });
      if(backRef&&zBack&&sbx&&sby){
        const bw=backRef.image.width,bh=backRef.image.height;
        raster(bw,bh,sbx[l],sby[l],sbx[m],sby[m],sbx[r],sby[r],(x,y,A,B,C)=>{
          const j=y*bw+x;
          zBack[j]=Math.min(zBack[j],A*zl+B*zm+C*zr);
        });
      }
    }
    return {obj,g,p,idx,sx,sy,sbx,sby};
  });
  for(const {obj,g,p,idx,sx,sy,sbx,sby} of charts){
    if(!obj.userData.bake)continue;
    const uv=g.getAttribute('uv');
    if(!uv)continue;
    const width=clamp(2**Math.ceil(Math.log2((Math.max(...sx)-Math.min(...sx))*1.8)),32,resolution*3/16);
    const height=clamp(2**Math.ceil(Math.log2((Math.max(...sy)-Math.min(...sy))*1.5)),32,resolution/4);
    const rgba=new Uint8Array(width*height*4);
    const color=obj.material.color.clone().convertLinearToSRGB();
    const base=[color.r*255,color.g*255,color.b*255];
    for(let i=0;i<width*height;i++){
      rgba[i*4]=base[0];rgba[i*4+1]=base[1];rgba[i*4+2]=base[2];rgba[i*4+3]=255;
    }
    const painted=new Uint8Array(width*height);
    const hair=/^(hair_|temple_lock)/.test(obj.name);
    const backHead=obj.name==='head_rear';
    const boot=/^(boot_|sole_)/.test(obj.name);
    const cloth=/^(trouser_|robe_|jacket_|outer_|collar_|sleeve_|shoulder_)/.test(obj.name);
    const depth=cloth&&sample&&!/^(trouser_|sleeve_)/.test(obj.name)?new Int8Array(width*height):undefined;
    const print=recover&&!backRef&&obj.name==='jacket_torso'?floralPrint(a,f,hints):undefined;
    const rearT=print?new Float32Array(width*height):undefined;
    let covered=0,rejected=0,admitted=0;
    // Bilinear source sample vs. the mean of non-foreign taps; any foreign
    // tap that shifts the sample by more than a small tolerance rejects it.
    const fabricFootprint=(own:Uint8Array,x:number,y:number)=>{
      const ix=Math.floor(x),iy=Math.floor(y),dx=x-ix,dy=y-iy;
      const taps=[iy*w+ix,iy*w+ix+1,(iy+1)*w+ix,(iy+1)*w+ix+1];
      const wt=[(1-dx)*(1-dy),dx*(1-dy),(1-dx)*dy,dx*dy];
      const ref=[0,0,0];let n=0;
      for(const t of taps){
        if(!mask[t]||own[t]===14||own[t]===11||own[t]===2)continue;
        for(let k=0;k<3;k++)ref[k]+=data[4*t+k];
        n++;
      }
      if(!n)return false;
      for(let k=0;k<3;k++){
        let s=0;
        for(let q=0;q<4;q++)s+=data[4*taps[q]+k]*wt[q];
        if(Math.abs(s-ref[k]/n)>18)return false;
      }
      return true;
    };
    // Semantic protection only on meshes known to be fabric. A continuous
    // sleeve_[LR] without a separate body_forearm_* carries painted skin
    // (short sleeves, Tripo meshes), so blocking it would erase real arms.
    const sleeveMesh=/^sleeve_[LR]$/.test(obj.name);
    const sleeveFabric=obj.name.startsWith('sleeve_drape_')||
      (sleeveMesh&&(parts.has('body_forearm_'+obj.name.slice(-1))||
        !f.style.trousers));
    // A one-piece jacket carries the visible V opening in its own atlas.
    const neckline=parts.has('collar_L')&&/^(collar_|robe_yoke|robe_trim_|robe_inner_tunic|shoulder_vest_|jacket_)/.test(obj.name);
    const protect=cloth&&(sleeveFabric||/^(outer_robe_panel_|robe_|jacket_|shoulder_|collar_)/.test(obj.name));
    for(let i=0;i<idx.count;i+=g.userData.exterior?6:3){
      if(g.userData.exterior&&i>=6*g.userData.exterior)break;
      const l=idx.getX(i),m=idx.getX(i+1),r=idx.getX(i+2);
      const zl=p.getZ(l),zm=p.getZ(m),zr=p.getZ(r);
      raster(width,height,uv.getX(l)*width-.5,uv.getY(l)*height-.5,
        uv.getX(m)*width-.5,uv.getY(m)*height-.5,uv.getX(r)*width-.5,uv.getY(r)*height-.5,(u,v,A,B,C)=>{
        const x=A*sx[l]+B*sx[m]+C*sx[r], y=A*sy[l]+B*sy[m]+C*sy[r];
        if(rearT&&A*zl+B*zm+C*zr<0)rearT[v*width+u]=(y+.5-bounds.y)/bounds.h;
        if(x<0||y<0||x>=w-1||y>=h-1)return;
        const j=Math.round(y)*w+Math.round(x),dz=z[j]-(A*zl+B*zm+C*zr);
        if(!mask[j]||dz>.009||dz<-.029)return;
        const relX=(x+.5-f.axis)/bounds.h-f.shift((y+.5-bounds.y)/bounds.h);
        const relY=(y+.5-bounds.y)/bounds.h;
        // Reject skin from a front view before it can become a fabric
        // swatch. Compare against this subject's cheek colour and cloth.
        if(neckline&&Math.abs(relX)<.045&&relY<f.chin+.078){
          const t=clamp((relY-f.chin-.012)/.058,0,1);
          if(Math.abs(relX)<.018*(1-t))return;
          if(complexion){
            const r=data[j*4],g=data[j*4+1],b=data[j*4+2];
            const dist=(rgb:number[])=>Math.hypot(r-rgb[0],g-rgb[1],b-rgb[2]);
            if(dist(complexion)<82&&dist(complexion)+12<dist(base))return;
          }
        }
        if(protect&&owner&&relY>.15&&relY<.68&&blocked(owner,x,y,w)){
          // Keep the skin leak guard on hanging sleeves. Elsewhere admit a
          // texel when its bilinear footprint matches the fabric-owned taps.
          if(sleeveFabric||(!fabricFootprint(owner,x,y)&&(!f.style.trousers||dz>.003))){rejected++;return;}
          admitted++;
        }
        // Remove relief already represented by separate gems and cords.
        const side=relX>0?1:-1;
        if(cloth && parts.has('neck_jade')){
          if(Math.abs(relX)<.012&&Math.abs(relY-.232)<.015)return;
          // Replace dark cord pixels with adjacent fabric where the mesh takes over.
          if(relY>.155 && relY<.228 && data[j*4]<126 &&
            Math.abs(Math.abs(relX)-(.226-relY)*.46)<.005)return;
        }
        if(cloth && Math.abs(Math.abs(relX)-f.waist*.865)<.012&&
          relY>f.belt+.024&&relY<f.belt+.22&&
          parts.has('sash_disc_'+(side===1?'L':'R')))return;
        let factor=1-smooth((dz-.003)/.006);
        if(hair && (data[j*4]+data[j*4+1]+data[j*4+2])/3>110) return;
        if(backHead)factor*=.38;
        if(boot&&!f.style.trousers)factor*=.94;
        if(obj.name.startsWith('body_hand'))factor*=.58;
        if(cloth&&f.style.sleeve==='flared'&&relY>.453&&relY<.554&&
          Math.abs(Math.abs(relX)-f.style.handX)<.042){
          const r=data[4*j],g=data[4*j+1],blue=data[4*j+2];
          if(Math.abs(Math.abs(relX)-f.style.handX)<.029&&relY>.466&&relY<.542)return;
          if(r>g+9&&g>blue+1&&g>r*.49)return;
        }
        if(cloth&&!f.style.trousers&&data[j*4]<32&&base[0]>150)return;
        if(cloth && relY<f.chin+.025 && Math.abs(relX)<.03)return;
        // At a detected cuff keep the opposite side of the border out
        // of the bilinear footprint, without assuming a fixed skin tone.
        const splitArm=/^(body_forearm_|sleeve_)/.test(obj.name)&&parts.has('body_forearm_'+obj.name.slice(-1));
        if(splitArm){
          const src=4*j, dst=(v*width+u)*4;
          for(let k=0;k<3;k++)rgba[dst+k]=clamp(Math.round(base[k]*(1-factor)+data[src+k]*factor),0,255);
          painted[v*width+u]=1;covered++;
          return;
        }
        const ix=Math.floor(x),iy=Math.floor(y),dx=x-ix,dy=y-iy;
        const off=(iy*w+ix)*4, dst=(v*width+u)*4;
        for(let k=0;k<3;k++){
          const top=data[off+k]*(1-dx)+data[off+k+4]*dx;
          const bot=data[off+k+4*w]*(1-dx)+data[off+k+4*w+4]*dx;
          rgba[dst+k]=clamp(Math.round(base[k]*(1-factor)+(top*(1-dy)+bot*dy)*factor),0,255);
        }
        if(depth&&sample)depth[v*width+u]=sample((x+.5)/w,(y+.5)/h);
        painted[v*width+u]=1;covered++;
      });
    }
    // Second pass: project real back-view reference onto back-facing UV pixels not painted from front
    if(backRef&&zBack&&sbx&&sby&&!hair&&!backHead&&obj.name!=='head_face'){
      const bw=backRef.image.width,bh=backRef.image.height,bdata=backRef.image.data,bmask=backRef.mask;
      for(let i=0;i<idx.count;i+=g.userData.exterior?6:3){
        if(g.userData.exterior&&i>=6*g.userData.exterior)break;
        const l=idx.getX(i),m=idx.getX(i+1),r=idx.getX(i+2);
        const zl=p.getZ(l),zm=p.getZ(m),zr=p.getZ(r);
        if(Math.min(zl,zm,zr)>.015)continue;
        raster(width,height,uv.getX(l)*width-.5,uv.getY(l)*height-.5,
          uv.getX(m)*width-.5,uv.getY(m)*height-.5,uv.getX(r)*width-.5,uv.getY(r)*height-.5,(u,v,A,B,C)=>{
          const dstId=v*width+u;
          if(painted[dstId])return;
          const pz=A*zl+B*zm+C*zr;
          if(pz>.008)return;
          const bx=A*sbx[l]+B*sbx[m]+C*sbx[r],by=A*sby[l]+B*sby[m]+C*sby[r];
          if(bx<0||by<0||bx>=bw-1||by>=bh-1)return;
          const bj=Math.round(by)*bw+Math.round(bx);
          const dzBack=pz-zBack[bj];
          if(!bmask[bj]||dzBack>.016||dzBack<-.034)return;
          const factor=1-smooth((dzBack-.004)/.010);
          const ix=Math.floor(bx),iy=Math.floor(by),dx=bx-ix,dy=by-iy;
          const off=(iy*bw+ix)*4,dst=dstId*4;
          for(let k=0;k<3;k++){
            const top=bdata[off+k]*(1-dx)+bdata[off+k+4]*dx;
            const bot=bdata[off+k+4*bw]*(1-dx)+bdata[off+k+4*bw+4]*dx;
            rgba[dst+k]=clamp(Math.round(base[k]*(1-factor)+(top*(1-dy)+bot*dy)*factor),0,255);
          }
          painted[dstId]=1;covered++;
        });
      }
    }
    // Snapshot observed texels; later fill/print passes must not alter them.
    const observed=painted.slice(),observedRGB=rgba.slice();
    const coverage=new Uint32Array(32);
    const patches:number[]=[];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=y*width+x;
      if(!painted[i])continue;
      coverage[Math.floor(32*y/height)]|=1<<Math.floor(32*x/width);
      if(recover&&cloth&&x%3===0&&y%3===0&&Math.abs(rgba[i*4]-base[0])<39&&
        Math.abs(rgba[i*4+1]-base[1])<39&&Math.abs(rgba[i*4+2]-base[2])<39)patches.push(i);
    }
    obj.userData.observedUV32=Array.from(coverage);
    // Estimate low-frequency colour for unseen arcs, independently at each
    // height. Keep the visibility bitset unchanged for inferred pixels.
    const bands=f.style.trousers&&/^(trouser_|jacket_|sleeve_|body_forearm_|body_shin_|bracer_|boot_|waist_sash)/.test(obj.name);
    // Carry the observed fabric tone around tubular garments without
    // smearing belt ornaments or skin around the occlusion boundary.
    const wrap=!backRef&&recover&&!f.style.trousers&&/^(sleeve_[LR]$|robe_inner_skirt|robe_inner_tunic|robe_yoke)/.test(obj.name);
    const dye=new Float32Array(height*3);
    for(let y=0;y<height;y++){
      for(let c=0;c<3;c++)dye[y*3+c]=base[c];
      if(!bands&&!wrap)continue;
      const values:number[][]=[[],[],[]];
      for(let x=0;x<width;x++){
        const id=y*width+x;
        if(painted[id])for(let c=0;c<3;c++)values[c].push(rgba[4*id+c]);
      }
      if(values[0].length<width*.07)continue;
      for(let c=0;c<3;c++){
        const row=values[c].sort((a,b)=>a-b);
        const trim=Math.floor(row.length*.2);
        let sum=0;
        for(let j=trim;j<row.length-trim;j++)sum+=row[j];
        const observed=sum/(row.length-2*trim);
        dye[y*3+c]=wrap?base[c]+.62*clamp(observed-base[c],-48,48):.94*observed+.06*base[c];
      }
    }
    const textile=recover&&cloth&&hints?.rearFabric&&hints.rearFabric!=='unknown';
    const repeat=textile&&hints.rearFabric==='repeat';
    const strength=textile?(hints.drapeWeight==='structured'?.68:hints.drapeWeight==='light'?1.12:1):1;
    if(textile){
      obj.userData.completion={source:'gemma',fabric:hints.rearFabric,weight:hints.drapeWeight,observed:false};
      // Dampen horizontal noise without smearing distinct garment colours.
      const original=dye.slice();
      const radius=hints.rearFabric==='striped'?1:Math.max(2,Math.round(height*.085));
      for(let i=0;i<height;i++){
        const rgb=[0,0,0];
        let mass=0;
        for(let j=Math.max(i-radius,0);j<=Math.min(height-1,i+radius);j++){
          let diff=0;
          for(let k=0;k<3;k++)diff+=(original[3*i+k]-original[3*j+k])**2;
          const w=(radius+1-Math.abs(j-i))/(1+diff/9800);
          for(let k=0;k<3;k++)rgb[k]+=original[3*j+k]*w;
          mass+=w;
        }
        for(let k=0;k<3;k++)dye[3*i+k]=rgb[k]/mass;
      }
    }
    const inferred=(i:number,c:number)=>dye[3*Math.floor(i/width)+c];
    if(cloth||bands){
      // The unseen side is an extrapolation. Keep the cloth's mean dye
      // and weave but never copy jewellery, lettering or skin to the back.
      // Interpolate observed dye samples instead of stamping rectangular patches.
      const component=(x:number,y:number,c:number)=>{
        if(!patches.length)return 0;
        const id=patches[(x*73+y*47)%patches.length];
        return clamp(rgba[4*id+c]-base[c],-22,22);
      };
      const contrast=clamp((base[0]+base[1]+base[2])/330,.22,1);
      for(let i=0;i<painted.length;i++)if(!painted[i]){
        const u=i%width/width,v=Math.floor(i/width)/height;
        const twill=2*Math.cos(2.43*(i%width)+.5*v)+1.2*Math.sin(i*1.4);
        const fold=5*Math.sin(58*u+2*v)+3*Math.sin(87*u-3*v);
        const glint=.5+.5*Math.sin(38*u+Math.cos(15*v)*2);
        const U=u*13+1+.45*Math.sin(v*8),V=v*8+1+.3*Math.cos(10*u);
        const x=Math.floor(U),y=Math.floor(V),s=smooth(U-x),t=smooth(V-y);
        for(let c=0;c<3;c++){
          const detail=(1-t)*((1-s)*component(x,y,c)+s*component(x+1,y,c))
            +t*((1-s)*component(x,y+1,c)+s*component(x+1,y+1,c));
          rgba[4*i+c]=clamp(inferred(i,c)+contrast*(.68*strength*fold+twill+glint*2+(repeat?.88:.33)*detail),0,255);
        }
      }
    }
    if(!covered&&!cloth)continue;
    if(recover&&bands&&covered){
      const result=recoverDye(rgba,painted,width,height,dye,obj.name,hints);
      if(result)obj.userData.completion={...result,estimated:true,evidence:hints?.evidence??'none'};
    }
    // Extend known colours beyond occlusion boundaries inside this UV chart.
    // Distance decay keeps details on the observed side of the garment.
    const limit=Math.min(38,Math.max(6,Math.round(Math.min(width,height)*.11)));
    const queue=new Int32Array(width*height);
    let end=0;
    for(let j=0;j<painted.length;j++)if(painted[j])queue[end++]=j;
    function extend(from:number,to:number){
      if(painted[to])return;
      const dist=painted[to]=painted[from]+1;
      const r=1-smooth((dist-1)/limit);
      for(let k=0;k<3;k++){
        const v=rgba[from*4+k],b=wrap?rgba[to*4+k]:inferred(to,k);
        rgba[to*4+k]=Math.round(v+(b-v)*(1-r)*(wrap?1:.21));
      }
      if(dist<limit)queue[end++]=to;
    }
    for(let i=0;i<end;i++){
      const id=queue[i];
      if(id%width)extend(id,id-1);
      if(id%width<width-1)extend(id,id+1);
      if(id>=width)extend(id,id-width);
      if(id<width*(height-1))extend(id,id+width);
    }
    for(let pass=0;pass<4;pass++)for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
      const j=y*width+x;
      if(painted[j]<=1)continue;
      for(let k=j*4;k<j*4+3;k++){
        rgba[k]=(rgba[k-4]+rgba[k+4]+rgba[k-width*4]+rgba[k+width*4]+2*rgba[k])/6;
      }
    }
    if(print&&rearT){
      const transfer=print(rgba,painted,width,rearT);
      if(transfer)obj.userData.completion={...transfer,evidence:hints?.evidence};
    }
    if(rejected||admitted)obj.userData.materialGuard={rejected,admitted};
    if(patch&&parts.has('robe_apron')&&/^(jacket_back_[LR]|jacket_torso|jacket_tail)$/.test(obj.name)){
      const texels=textureBack(patch,rgba,painted,width,height,!obj.name.startsWith('jacket_back_'));
      if(texels)obj.userData.completion={...obj.userData.completion,estimated:true,textureSource:'upper-cloth',texels};
    }
    let restored=0,mismatch=0;
    for(let i=0;i<observed.length;i++){
      if(!observed[i])continue;
      let diff=false;
      for(let k=4*i;k<4*i+3;k++)if(rgba[k]!==observedRGB[k]){rgba[k]=observedRGB[k];diff=true;}
      if(diff)restored++;
      for(let k=4*i;k<4*i+3;k++)if(rgba[k]!==observedRGB[k]){mismatch++;break;}
    }
    obj.userData.observedGuard={covered,restored,verified:mismatch===0};
    const map=new THREE.DataTexture(rgba,width,height);
    map.colorSpace=THREE.SRGBColorSpace;
    map.magFilter=THREE.LinearFilter;
    map.minFilter=THREE.LinearMipmapLinearFilter;
    map.generateMipmaps=true;
    map.needsUpdate=true;
    const m=obj.material=obj.material.clone();
    m.map=map;m.color.set(0xffffff);
    if(cloth && width>=32 && height>=32){
      // A shallow relief from local colour gradients, bounded so cast shadows
      // cannot turn into deep creases. Reuse the UV chart on folded edges.
      const pixels=new Uint8Array(width*height*4);
      const rough=new Uint8Array(width*height*4);
      const grain=hints?.fabric==='satin'?1.2:hints?.fabric==='leather'?2:3.6;
      const light=(i:number)=>(rgba[i*4]+2*rgba[i*4+1]+rgba[i*4+2])*.25+(depth?.[i]??0);
      for(let i=0;i<width*height;i++){
        const x=i%width,y=Math.floor(i/width);
        const warp=grain*Math.sin(2.2*x+.39*y);
        const dx=x&&x<width-1?light(i-1)-light(i+1):0;
        const dy=y&&y<height-1?light(i-width)-light(i+width):0;
        pixels[i*4]=128+clamp(dx*.49+warp,-34,34);
        pixels[i*4+1]=128+clamp(dy*.49+3*Math.sin(y*2.4),-34,34);
        const fibre=clamp(236+warp*3-Math.min(22,Math.hypot(dx,dy)*.16),195,255);
        rough[4*i]=rough[4*i+1]=rough[4*i+2]=fibre;rough[4*i+3]=255;
        pixels[i*4+2]=255;pixels[i*4+3]=255;
      }
      const normal=new THREE.DataTexture(pixels,width,height);
      normal.magFilter=THREE.LinearFilter;normal.minFilter=THREE.LinearMipmapLinearFilter;
      normal.generateMipmaps=true;normal.needsUpdate=true;
      m.normalMap=normal;
      // GLTFExporter packs roughness + metalness via drawImage.
      const chart=new OffscreenCanvas(width,height);
      chart.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rough.buffer),width,height),0,0);
      const satin=new THREE.CanvasTexture(chart);
      satin.flipY=false;
      satin.magFilter=THREE.LinearFilter;satin.minFilter=THREE.LinearMipmapLinearFilter;
      satin.generateMipmaps=true;satin.needsUpdate=true;
      m.roughnessMap=satin;
      obj.userData.weave={fabric:hints?.fabric??'unknown',estimated:true,grain,depthTexels:depth?.reduce((n,v)=>n+Number(v!==0),0)};
    }
    m.emissiveMap=map;m.emissive.set(0xffffff);
    const layered=parts.has('robe_apron')&&/^(outer_robe_panel_|robe_|jacket_front_|collar_|shoulder_vest_|sleeve_drape_|jacket_tail)/.test(obj.name);
    m.emissiveIntensity=cloth||boot ? .16 : .19;
    if(layered){
      m.name=obj.name+' · '+m.name;
      m.roughness=clamp(m.roughness+(/lining|inner/.test(obj.name)?.08:-.04),.34,.94);
    }
  }
}
