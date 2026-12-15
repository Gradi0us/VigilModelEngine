import type {CharacterAnalysis} from '../analysis';
import type {Fit} from './measure';
import type {DetailSpec} from '../regalia';

// Recover a low-chroma print from a saturated shirt. A single pale badge,
// central placket or unsupported semantic guess cannot authorize copying.
export function floralPrint(a:Pick<CharacterAnalysis,'image'|'mask'|'bounds'>,
  f:Pick<Fit,'axis'|'shoulder'|'shift'>, hints?:DetailSpec['details']){
  if(hints?.motif!=='floral'||hints.marking!=='repeated'||hints.evidence!=='both')return;
  const {image:{data,width:w,height:h},mask,bounds:{y:top,h:H}}=a;
  const span=Math.min(.118,f.shoulder*.88);
  if(H<160||span<.075)return;
  const candidate=new Uint8Array(w*h);
  let cloth=0,area=0;
  for(let y=Math.max(0,Math.ceil(top+.20*H));y<Math.min(h,top+.446*H);y++){
    const axis=f.axis+H*f.shift((y-top)/H);
    for(let x=Math.max(0,Math.ceil(axis-H*span));x<Math.min(w,axis+H*span);x++){
      const i=y*w+x;
      if(Math.abs(x-axis)<span*H*.49||!mask[i])continue;
      const r=data[4*i],g=data[4*i+1],b=data[4*i+2];
      const sat=Math.max(r,g,b)-Math.min(r,g,b);
      area++;
      if(sat>32)cloth++;
      if(sat<24&&Math.min(r,g,b)>72)candidate[i]=1;
    }
  }
  if(!area||cloth/area<.37)return;
  const patches=[];
  const queue=new Int32Array(area);
  for(let start=0;start<candidate.length;start++){
    if(!candidate[start])continue;
    let x0=w,x1=0,y0=h,y1=0,lum=0,n=1;
    queue[0]=start;
    candidate[start]=0;
    for(let j=0;j<n;j++){
      const i=queue[j],x=i%w,y=Math.floor(i/w);
      x0=Math.min(x0,x); x1=Math.max(x1,x);
      y0=Math.min(y0,y); y1=Math.max(y1,y);
      lum+=data[4*i+1];
      for(const k of [i-1,i+1,i-w,i+w])if(candidate[k]&&Math.abs(k%w-x)<=1){
        candidate[k]=0;
        queue[n++]=k;
      }
    }
    const dx=x1-x0+1,dy=y1-y0+1;
    if(dx<H*.014||dy<H*.016||dy>H*.102||dx>H*.078||n<.00024*H*H||n>dx*dy*.92)continue;
    patches.push({pixels:queue.slice(0,n),x0,x1,y0,y1,dy,n,light:lum/n,side:x0<f.axis?-1:1});
  }
  if(!patches.some(p=>p.side===1)||!patches.some(p=>p.side===-1))return;
  patches.sort((p,q)=>q.n*q.light-p.n*p.light);
  const seed=patches[0];
  const shape=new Set(seed.pixels);
  const radius=Math.min(seed.x1-seed.x0+1,seed.dy*.58);
  // Fragment centres usually lie on the cut edge nearest the arm.
  const cx=seed.side<0?seed.x0:seed.x1,cy=(seed.y0+seed.y1)/2;
  const pitch=Math.min(.16,Math.max(.094,Math.sqrt(area/patches.length)*1.26/H,seed.dy/H*1.48));
  const circumference=f.shoulder*3.9;
  return (rgba:Uint8Array,seen:Uint8Array,width:number,t:Float32Array)=>{
    const inferred=new Uint32Array(32);
    let changed=0;
    for(let i=0;i<t.length;i++){
      if(seen[i]===1||t[i]<.17)continue;
      const u=(i%width+.5)/width;
      if(u>.213&&u<.787)continue;
      const row=Math.round((t[i]-.223)/pitch);
      const x=(u>.5?u-1:u)*circumference;
      const col=Math.round(x/pitch-(row%2?.38:-.15));
      const dx=x-(col+(row%2?.38:-.15))*pitch;
      const dy=t[i]-.223-row*pitch-.019*Math.sin(col*4+row);
      const angle=.58*Math.sin(row*2+col*5),c=Math.cos(angle),s=Math.sin(angle);
      const scale=H*(1.06+.18*Math.sin(col*3+row*4));
      const ax=Math.abs(dx*c+dy*s)*scale;
      if(ax>radius)continue;
      const sx=cx-seed.side*ax,sy=cy+(dy*c-dx*s)*scale;
      const ix=Math.floor(sx),iy=Math.floor(sy);
      let alpha=0;
      const rgb=[0,0,0];
      for(let yy=iy;yy<=iy+1;yy++)for(let xx=ix;xx<=ix+1;xx++){
        const j=yy*w+xx;
        if(!shape.has(j))continue;
        const weight=(1-Math.abs(xx-sx))*(1-Math.abs(yy-sy));
        for(let k=0;k<3;k++)rgb[k]+=data[4*j+k]*weight;
        alpha+=weight;
      }
      if(alpha<=0)continue;
      for(let k=0;k<3;k++)rgba[4*i+k]=Math.round(rgba[4*i+k]*(1-.82*alpha)+.82*rgb[k]);
      changed++;
      inferred[Math.floor(32*i/t.length)]|=1<<Math.floor(u*32);
    }
    if(changed)return {mode:'floral-fragment',observed:false,estimated:true,changed,
      inferredUV32:Array.from(inferred),pitch,fragments:patches.length,sourcePixels:seed.n};
  };
}
