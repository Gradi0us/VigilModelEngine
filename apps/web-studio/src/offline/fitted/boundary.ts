import type {CharacterAnalysis} from '../analysis';
import type {Section} from './builder';
import {median,clamp} from './measure';

// A seam must be supported across several parallel tracks. Reject isolated
// colour spikes and edges caused by the silhouette leaving the sample.
export function boundary(a:CharacterAnalysis,axis:number,lo:number,hi:number,track:(t:number)=>number[],prior?:number){
  const {bounds:{h,y},image:{data,width},mask}=a;
  function color(t:number,index:number){
    const x=Math.round(axis+track(t)[index]*h),row=y+Math.round(t*h);
    const pixels:number[][]=[[],[],[]];
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const j=(row+dy)*width+x+dx;
      if(x+dx<0||x+dx>=width||!mask[j])continue;
      for(let c=0;c<3;c++)pixels[c].push(data[j*4+c]);
    }
    return pixels[0].length<5?undefined:pixels.map(v=>median(v));
  }
  let best=36,at:number|undefined;
  const tracks=track(lo).length;
  for(let i=Math.ceil(lo*h);i<hi*h;i+=Math.max(1,Math.floor(h*.002))){
    const t=i/h,changes:number[]=[];
    for(let k=0;k<tracks;k++){
      const [p,q,r,s]=[-.014,-.005,.005,.014].map(d=>color(t+d,k));
      if(!p||!q||!r||!s)continue;
      const dist=(a:number[],b:number[])=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
      changes.push(dist(q,r)-.4*(dist(p,q)+dist(r,s)));
    }
    if(changes.length<Math.ceil(.7*tracks))continue;
    const score=median(changes)+(prior===undefined?0:12*clamp(1-Math.abs(t-prior)/.055,0,1));
    if(score>best){best=score;at=t;}
  }
  return at;
}

export function sampleRing(rings:Section[],t:number){
  const [,r,,x=0]=rings.reduce((a,b)=>Math.abs(a[0]-t)<Math.abs(b[0]-t)?a:b);
  return [-.45,-.2,0,.2,.45].map(k=>x+r*k);
}
