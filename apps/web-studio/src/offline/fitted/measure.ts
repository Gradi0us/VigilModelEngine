import type {wardrobe} from './wardrobe';
import type {CharacterAnalysis} from '../analysis';
import type {portraitMesh} from '../face';
export type Portrait=ReturnType<typeof portraitMesh>;
export const clamp=(x:number,min:number,max:number)=>Math.max(min,Math.min(max,x));
export const mix=(a:number,b:number,x:number)=>a+(b-a)*x;
export const smooth=(x:number)=>{x=clamp(x,0,1);return x*x*(3-2*x);};
export function median(xs:number[],fallback=0){
  return xs.length?xs.sort((a,b)=>a-b)[xs.length>>1]:fallback;
}
// Work in fractions of stature. Measure the silhouette from many rows to
// suppress loose hair, small transparent holes and narrow floor shadows.
export function measure(a:CharacterAnalysis, portrait:Portrait|undefined,style:ReturnType<typeof wardrobe>){
  const {image,mask,bounds:b}=a;
  const {width:w,data}=image;
  const rows=Array.from({length:b.h},(_,j)=>{
    let l=w,r=-1;
    for(let i=Math.max(0,b.x-4);i<Math.min(w,b.x+b.w+4);i++) if(mask[(b.y+j)*w+i]){
      l=Math.min(l,i);r=Math.max(r,i);
    }
    return {l,r,width:(r-l+1)/b.h,c:(l+r+1)/2};
  });
  const band=(lo:number,hi:number)=>rows.slice(Math.floor(lo*b.h),Math.ceil(hi*b.h)).filter(r=>r.width>0);
  const mid=(lo:number,hi:number)=>median(band(lo,hi).map(r=>r.c),b.x+.5*b.w);
  const axis=mid(.57,.874);
  const neckAxis=mid(.068,.118);
  const upperAxis=mid(.2,.28);
  const offset=clamp((upperAxis-axis)/b.h,-.013,.013);
  const shift=(t:number)=>mix(offset,0,smooth((t-.24)/.48));
  const half=(lo:number,hi:number)=>median(band(lo,hi).map(r=>r.width),.22)*.5;
  const shoulder=clamp(half(.182,.209),.086,.131);
  const elbow=clamp(half(.369,.395),.116,.17);
  const cuff=clamp(half(.43,.468),.1,.156);
  const hem=clamp(half(.79,.87),.115,.19);
  const hair=clamp(half(.06,.093),.031,.055);
  // In neutral pose the neck follows the upper torso, not the silhouette of the hair.
  const headOffset=offset;
  const forehead=portrait?.info.source==='front'?
    clamp((portrait.source.y*image.height-b.y)/b.h,.028,.10):.065;
  const faceHeight=portrait?.info.source==='front'?
    clamp(portrait.source.h*image.height/b.h,.061,.117):clamp(hair*1.74,.066,.113);
  const chin=forehead+faceHeight;
  if(forehead>.057 && style.topRatio<1 && style.topRatio>.1 && style.hasOrnament)style.bun=true;
  // The top facial landmark ends at the forehead, often a few pixels
  // below the roots. Require a consistent dark-to-light edge across columns.
  const hairSteps:number[]=[];
  const scanH=faceHeight*b.h, y0=b.y+forehead*b.h;
  if(portrait?.info.source==='front' && scanH>=25){
    for(let col=-6;col<=6;col++){
      const x=Math.round(neckAxis+col*.03*scanH);
      if(x<0||x>=w)continue;
      const step=Math.max(1,Math.round(scanH*.033));
      const light=(y:number)=>data[4*(y*w+x)+1];
      let best=42,edge=0;
      for(let y=Math.round(y0-.145*scanH);y<y0;y++){
        const diff=light(y+step)-light(y-step);
        if(diff>best&&mask[(y+step)*w+x]){best=diff;edge=y+0.5;}
      }
      if(edge)hairSteps.push(y0-edge);
    }
  }
  const lift=hairSteps.length>=8?clamp(median(hairSteps)/b.h,0,.105*faceHeight):0;
  // Find a continuous contrast change around the waist, comparing rows
  // against both the tunic above and the skirt below (independent of hue).
  const value=(t:number)=>{
    const y=b.y+Math.round(t*b.h);
    let sum=0,n=0;
    for(let x=Math.round(upperAxis-.041*b.h);x<=upperAxis+.041*b.h;x++){
      const j=(y*w+x);
      if(!mask[j])continue;
      sum+=(data[4*j]+2*data[4*j+1]+data[4*j+2])/4;n++;
    }
    return n?sum/n:0;
  };
  let belt=.368,score=0;
  for(let i=302;i<432;i+=2){
    const t=i/1000;
    const contrast=Math.abs((value(t-.044)+value(t+.044))/2-
      (value(t-.016)+value(t)+value(t+.016))/3);
    const s=contrast-150*Math.abs(t-.356);
    if(s>score){score=s;belt=t;}
  }
  if(score<16)belt=.36;
  const waist=clamp(a.proportions.waistWidth*.38,.045,.076);
  const feet=style.ankle?clamp(style.ankle+.018,.038,.158):clamp(half(.944,.962),.048,.135);
  // Clamp local corrections to reject occlusion and stray edges.
  const silhouette=(y:number,side:number,fallback:number,limit=.009)=>{
    const measured=median(band(y-.006,y+.006).map(row=>((side>0?row.r+1:row.l)-axis)/b.h),fallback);
    return Math.abs(measured-fallback)<limit*2.4 ?
      clamp(measured,fallback-limit,fallback+limit):fallback;
  };
  const centralGap=band(.92,.988).filter(row=>row.width>.14).length;
  return {style,axis,shift,silhouette,offset,headOffset,shoulder,elbow,cuff,hem,hair,forehead,lift,chin,faceHeight,
    beltEvidence:score>=16,belt,waist,feet,centralGap,bodyHeight:1.8};
}
export type Fit=ReturnType<typeof measure>;

// Cross sections shared by the scanned head and the landmark-free fallback.
// Heights and radii are fractions of the character's stature.
export function neckProfile(chin:number,faceHeight:number){
  const base=Math.max(chin+.054,.19);
  const socket=clamp(faceHeight*.263,.018,.023);
  const sections=[
    [chin+.016,socket,.022,-.006],
    [mix(chin,base,.64),socket+.0015,.023,-.005],
    [base,socket+.005,.025,-.003],
    [base+.016,socket+.009,.029,-.001],
  ] as const;
  return {base,socket,sections};
}

export function neckWeights(t:number):[string,string,number]{
  return t>.028 ? ['neck','chest',smooth((t-.028)/.026)]
    : ['neck','head',smooth((.028-t)/.028)];
}
