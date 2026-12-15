import type {CharacterAnalysis} from '../analysis';

// Recover pale fabrics that differ from a plain studio backdrop by only a
// few levels. Reject noisy borders and never extend far beyond the subject.
export function recoverFabricMask(a:CharacterAnalysis){
  const {image:{width:w,height:h,data},mask,bounds:b}=a;
  if(mask.length<4096)return mask;
  const error=new Float32Array(w*h),out=mask.slice();
  const n=Math.max(3,Math.min(9,w>>5));
  let unstable=0;
  const base=b.y+b.h;
  const limit=Math.min(h,base+Math.floor(.13*b.h));
  for(let y=b.y;y<limit;y++){
    const bg=new Float64Array(6);
    for(let x=0;x<n;x++)for(let c=0;c<3;c++){
      bg[c]+=data[4*(y*w+x)+c]/n;
      bg[3+c]+=data[4*(y*w+w-1-x)+c]/n;
    }
    for(let x=0;x<w;x++){
      const j=y*w+x;
      if(data[j*4+3]<125)continue;
      const t=x/(w-1);
      let d=0;
      for(let c=0;c<3;c++)d+=(data[j*4+c]-((1-t)*bg[c]+t*bg[3+c]))**2;
      error[j]=Math.sqrt(d/3);
      if((x<n||x>=w-n)&&error[j]>8)unstable++;
    }
  }
  if(unstable>.18*n*b.h)return mask;
  // Light footwear may have disconnected from the dominant component.
  // Only extend a wide hem if two substantial, balanced islands persist below it.
  const center=Math.round(b.x+b.w/2);
  let count=0,bottom=base;
  for(let y=base;y<limit;y++){
    let l=0,r=0;
    for(let i=1;i<.145*b.h;i++){
      if(center-i>=0&&error[y*w+center-i]>16)l++;
      if(center+i<w&&error[y*w+center+i]>16)r++;
    }
    if(Math.min(l,r)>.016*b.h&&Math.max(l,r)<.085*b.h&&error[y*w+center]<18){
      count++;bottom=y+1;
    }
  }
  if(count>.036*b.h&&count>.62*(bottom-base)){
    b.h=bottom-b.y;
    for(let y=base;y<bottom;y++)for(let x=b.x;x<b.x+b.w;x++){
      if(error[y*w+x]>12)out[y*w+x]=1;
    }
  }
  for(let y=Math.max(2,b.y);y<Math.min(h-2,b.y+.976*b.h);y++){
    for(let x=Math.max(1,b.x-4);x<Math.min(w-1,b.x+b.w+4);x++){
      const j=y*w+x;
      if(mask[j]||data[j*4+3]<125)continue;
      let sum=0;
      for(let dy=-2;dy<=2;dy++)for(let dx=-1;dx<=1;dx++)sum+=error[j+dy*w+dx];
      if(sum>15*8.2)out[j]=1;
    }
  }
  return out;
}
