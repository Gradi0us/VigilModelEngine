import * as THREE from 'three';
import type {Builder} from './builder';
import type {CharacterAnalysis} from '../analysis';
import {clamp,median,mix,smooth} from './measure';

// Match horizontal cross sections in the reference camera. Keep the same
// deformation across all garment layers, including the invisible rear.
export function fitContours(b:Builder,a:CharacterAnalysis){
  const {h,f,group,cfg}=b;
  const {bounds,mask,image}=a;
  const n=bounds.h, w=image.width;
  const meshes=group.children.filter((m):m is THREE.Mesh=>m instanceof THREE.Mesh);
  const sleeve=/^(sleeve_|bracer_|wrist_wrap_)/;
  const body=/^(robe_|jacket_|body_torso|outer_robe|waist_)/;
  const start=f.belt-.105, end=f.belt+.127;
  const stats=[];
  for(const s of [-1,1]){
    const axis=(i:number)=>f.axis+f.shift(i/n)*n;
    // Envelope from actual triangle edges at pixel centres, independent of tessellation.
    const outer=new Float32Array(n),inner=new Float32Array(n).fill(n),torso=new Float32Array(n);
    for(const obj of meshes){
      const arm=sleeve.test(obj.name);
      if(obj.userData.measuredArm||(!arm&&!body.test(obj.name)))continue;
      const p=obj.geometry.getAttribute('position'),idx=obj.geometry.index!;
      for(let k=0;k<idx.count;k++){
        const i=idx.getX(k),j=idx.getX(k%3===2?k-2:k+1);
        const y0=(1-p.getY(i)/h)*n-.5,y1=(1-p.getY(j)/h)*n-.5;
        const lo=Math.max(0,Math.ceil(Math.min(y0,y1)));
        const hi=Math.min(n-1,Math.floor(Math.max(y0,y1)));
        if(y0===y1)continue;
        for(let y=lo;y<=hi;y++){
          const r=s*(mix(p.getX(i),p.getX(j),(y-y0)/(y1-y0))*n/h+f.axis-axis(y));
          if(r<=0)continue;
          if(arm){outer[y]=Math.max(outer[y],r);inner[y]=Math.min(inner[y],r);}
          else torso[y]=Math.max(torso[y],r);
        }
      }
    }
    const expand=new Float32Array(n),outside=new Float32Array(n),inside=new Float32Array(n);
    let gaps=0;
    for(let i=0;i<n;i++){
      const t=i/n;
      if(t<start||t>.93)continue;
      const center=axis(i),row=(bounds.y+i)*w;
      const edge=s>0?w-1:0;
      let x=edge;
      while(s*(x-center)>0&&!mask[row+x])x-=s;
      const span=s*(x+.5-center)+.5;
      if(t>.555 && torso[i]>.055*n && Math.abs(span-torso[i])<.023*n){
        const weight=smooth((t-.555)/.055)*smooth((.925-t)/.047);
        expand[i]=(span-torso[i])*weight*.9;
      }
      if(t>end||outer[i]<n*.085||Math.abs(span-outer[i])>.021*n)continue;
      const blend=smooth((t-start)/.04)*smooth((end-t)/.013);
      outside[i]=(span-outer[i])*blend;
      // A run of backdrop between connected arm and body is evidence for both contours.
      let best=0;
      for(let r=Math.ceil(n*.045);r<span-n*.016;r++){
        const l=r;
        while(r<span-n*.016&&!mask[row+Math.floor(center+s*r)])r++;
        const gap=r-l;
        if(gap<2||gap<=best||gap>.046*n||Math.abs(r-inner[i])>.021*n||Math.abs(l-torso[i])>.022*n)continue;
        best=gap;
        inside[i]=(r-inner[i])*blend;
        expand[i]=(l-torso[i])*blend*smooth((end-t)/.055);
      }
      if(best)gaps++;
    }
    stats.push(gaps);
    function filter(d:Float32Array){
      const radius=Math.max(2,Math.round(n*.005));
      const clean=d.map((_,i)=>median(Array.from(d.subarray(Math.max(0,i-radius),i+radius+1))));
      return clean.map((_,i)=>{
        let sum=0,weight=0;
        for(let j=-2*radius;j<=2*radius;j++){
          const k=2*radius+1-Math.abs(j);
          sum+=(clean[i+j]??0)*k;
          weight+=k;
        }
        return sum/weight;
      });
    }
    const corrections=[expand,outside,inside].map(filter);
    for(const obj of meshes){
      const arm=sleeve.test(obj.name);
      if(!arm&&!body.test(obj.name))continue;
      if(obj.userData.measuredArm)continue;
      const p=obj.geometry.getAttribute('position');
      for(let i=0;i<p.count;i++){
        const t=1-p.getY(i)/h;
        if(t<start||t>.93)continue;
        const row=clamp(Math.floor(t*n),0,n-1);
        const x=p.getX(i),r=s*(x*n/h+f.axis-axis(row));
        if(r<=0)continue;
        let dx;
        if(arm){
          const u=clamp((r-inner[row])/Math.max(1,outer[row]-inner[row]),0,1);
          dx=mix(corrections[2][row],corrections[1][row],u);
        }else{
          const control=t>.55?clamp(1-8*Math.abs((cfg.hemFlare??1)-1),0,1):1;
          const waistBlend=smooth((Math.abs(t-f.belt)-.018)/.045);
          const amount=corrections[0][row]*waistBlend;
          dx=amount*smooth((r/Math.max(torso[row],1)-.48)/.52)*control;
        }
        p.setX(i,x+s*h*clamp(dx/n,-.011,.011));
      }
      obj.geometry.computeVertexNormals();
      obj.geometry.computeBoundingSphere();
    }
  }
  return stats;
}
