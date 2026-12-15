import type {DetailSpec} from '../regalia';
type Hints=DetailSpec['details'];
// Within a cylindrical torso chart, validate repetition in two separated
// strips. Centre closures, neckline and exposed skin are not texture donors.
export function recoverDye(rgba:Uint8Array,seen:Uint8Array,w:number,h:number,
  dye:Float32Array,kind:string,hints?:Hints){
  const torso=kind==='jacket_torso';
  const skin=/^body_(forearm|shin)_/.test(kind);
  if(!torso&&!skin&&!/^(trouser_[LR]|jacket_tail|sleeve_[LR])$/.test(kind))return;
  const allowed=(i:number)=>{
    if(seen[i]!==1)return false;
    const u=Math.abs(i%w/w-.5),v=Math.floor(i/w)/h;
    if(torso&&(u<.04||u>.205||v>.72||v<.03))return false;
    const r=rgba[4*i],g=rgba[4*i+1],b=rgba[4*i+2];
    return !torso||!(r>g*1.19&&g>b*1.07&&r>80);
  };
  const colors:number[][]=[[],[],[]];
  for(let i=0;i<seen.length;i+=2)if(allowed(i)){
    for(let k=0;k<3;k++)colors[k].push(rgba[i*4+k]);
  }
  if(colors[0].length<40)return;
  const median=colors.map(c=>c.sort((x,y)=>x-y)[c.length>>1]);
  // Judge a trimmed constant vs. row estimate on the observed dye.
  const smoothDye=dye.slice();
  for(let y=0;y<h;y++)for(let k=0;k<3;k++){
    const j=y*3+k;
    let sum=0,weight=0;
    const r=Math.max(3,Math.round(h*.115));
    for(let q=Math.max(y-r,0);q<=Math.min(y+r,h-1);q++){
      const distance=Math.abs(dye[3*q+k]-dye[j]);
      const factor=(r+1-Math.abs(y-q))/(1+(distance/36)**2);
      sum+=dye[3*q+k]*factor;weight+=factor;
    }
    const v=sum/weight;
    const bias=skin?.54:torso?.7:.21;
    smoothDye[j]=v*(1-bias)+median[k]*bias;
  }
  if(hints?.motif!=='stripe'||skin){
    for(let i=0;i<seen.length;i++)if(!seen[i])for(let k=0;k<3;k++){
      const j=Math.floor(i/w)*3+k;
      rgba[i*4+k]=Math.max(0,Math.min(255,rgba[i*4+k]+smoothDye[j]-dye[j]));
    }
    dye.set(smoothDye);
  }
  const result={mode:'robust-dye',period:0,confidence:0.0,locked:true};
  if(!torso||hints?.marking!=='repeated'||hints.evidence!=='both'||
    !['floral','geometric','stripe'].includes(hints.motif??'')||
    !['both','horizontal'].includes(hints.repeatAxis??''))return result;
  // Normalised horizontal autocorrelation. Reject constant swatches and
  // a single small emblem. Only compare samples from different sides.
  const step=Math.max(1,Math.floor(w/100));
  const light=(i:number)=>(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])*.25;
  for(let period=Math.ceil(.15*w);period<=.32*w;period++){
    let n=0,x=0,y=0,xx=0,yy=0,xy=0;
    for(let v=0;v<h*.72;v+=Math.max(1,h>>6))for(let u=Math.ceil(.30*w);u<.46*w;u+=step){
      const i=v*w+u,j=i+period;
      if(!allowed(i)||!allowed(j))continue;
      const a=light(i),b=light(j);
      n++;x+=a;y+=b;xx+=a*a;yy+=b*b;xy+=a*b;
    }
    if(n<60||Math.min(xx-x*x/n,yy-y*y/n)<n*100)continue;
    const corr=(xy-x*y/n)/Math.sqrt((xx-x*x/n)*(yy-y*y/n));
    if(corr>result.confidence){result.confidence=corr;result.period=period;}
  }
  // Require agreement across the garment and patch classifications.
  // Otherwise keep robust dye, even if a buckle creates a strong peak.
  if(result.confidence<.48||!result.period||!['repeat','striped'].includes(hints.rearFabric??''))return result;
  result.mode='periodic-uv';
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(seen[i])continue;
    // Use a periodic continuation of the visible textile with a soft
    // transition into the fallback, preserving the wrap seam.
    const repeat=Math.max(2,Math.round(w/result.period));
    const u=(x/w*repeat)%1;
    const donor=y*w+Math.floor((.31+.145*u)*w);
    if(!allowed(donor))continue;
    const fade=Math.min(1,Math.min(u,1-u)*10)*Math.min(1,Math.max(0,(.72-y/h)*15));
    for(let k=0;k<3;k++){
      const diff=Math.max(-34,Math.min(56,rgba[4*donor+k]-median[k]));
      rgba[4*i+k]=Math.max(0,Math.min(255,rgba[4*i+k]+fade*.74*diff));
    }
  }
  return result;
}
