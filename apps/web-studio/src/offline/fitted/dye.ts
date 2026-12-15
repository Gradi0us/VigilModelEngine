import type {DetailSpec} from '../regalia';
type Hints=DetailSpec['details'];
// Within a cylindrical torso chart, validate repetition between the two
// disconnected front strips. Centre closures, neckline and exposed skin are
// not texture donors. Observed texels are never modified.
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
  const result={mode:'robust-dye',period:0,confidence:0.0,locked:true,conflictResolved:false,reason:'initial_robust_dye'};
  if(!torso||hints?.marking!=='repeated'||hints.evidence!=='both'||
    !['floral','geometric','stripe'].includes(hints.motif??'')||
    !['both','horizontal'].includes(hints.repeatAxis??''))return result;
  const step=Math.max(1,Math.floor(w/100));
  const rowStep=Math.max(1,h>>6);
  const rowLimit=Math.floor(h*.72);
  const light=(i:number)=>(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])*.25;
  const leftStrip=(x:number)=>x/w<.5;
  // Rows are split into a fit set (even sample rows) and a held-out set (odd).
  const rowsOf=(parity:number)=>{
    const rows:number[]=[];
    for(let y=0,n=0;y<rowLimit;y+=rowStep,n++)if((n&1)===parity)rows.push(y);
    return rows;
  };
  const fitRows=rowsOf(0),heldRows=rowsOf(1);
  // Normalised autocorrelation using only pairs whose two samples come from
  // different (disconnected) strips: a single emblem cannot match itself.
  const correlate=(period:number,rows:number[])=>{
    let n=0,x=0,y=0,xx=0,yy=0,xy=0;
    for(const v of rows)for(let u=0;u<w;u+=step){
      const j=u+period;
      if(j>=w||leftStrip(u)===leftStrip(j))continue;
      const a0=v*w+u,b0=v*w+j;
      if(!allowed(a0)||!allowed(b0))continue;
      const a=light(a0),b=light(b0);
      n++;x+=a;y+=b;xx+=a*a;yy+=b*b;xy+=a*b;
    }
    if(n<60||Math.min(xx-x*x/n,yy-y*y/n)<n*100)return 0;
    return (xy-x*y/n)/Math.sqrt((xx-x*x/n)*(yy-y*y/n));
  };
  for(let period=Math.ceil(.15*w);period<=.32*w;period++){
    const corr=correlate(period,fitRows);
    if(corr>result.confidence){result.confidence=corr;result.period=period;}
  }
  if(result.period<=0||result.confidence<.48){
    result.reason='no_cross_strip_period';
    return result;
  }
  // Tile with a period that wraps seamlessly around the cylinder.
  const period=w/Math.max(2,Math.round(w/result.period));
  // Donor: an observed texel on the same row at the same phase, preferring the
  // nearest repeat. Excluding a strip forces evidence from the other patch.
  const donorFor=(x:number,y:number,excludeLeft?:boolean)=>{
    for(let m=1;m<=Math.ceil(w/period);m++)for(const s of [-1,1]){
      let d=Math.round(x+s*m*period);
      d=((d%w)+w)%w;
      if(excludeLeft!==undefined&&leftStrip(d)===excludeLeft)continue;
      const i=y*w+d;
      if(allowed(i))return i;
    }
    return -1;
  };
  // Genuine held-out check: predict every held-out texel only from the other
  // strip, and compare against the solid-dye fallback. Count vertical bands
  // that improve so a single logo region cannot carry the decision.
  let solidErr=0,periodicErr=0,evalN=0;
  const bandSolid=[0,0,0,0],bandPeriodic=[0,0,0,0];
  for(const y of heldRows)for(let x=0;x<w;x+=step){
    const i=y*w+x;
    if(!allowed(i))continue;
    const donor=donorFor(x,y,leftStrip(x));
    if(donor<0)continue;
    const band=Math.min(3,Math.floor(y/rowLimit*4));
    for(let k=0;k<3;k++){
      const obs=rgba[4*i+k];
      const s=Math.abs(obs-median[k]),p=Math.abs(obs-rgba[4*donor+k]);
      solidErr+=s;periodicErr+=p;bandSolid[band]+=s;bandPeriodic[band]+=p;
    }
    evalN++;
  }
  const bandsWon=bandSolid.filter((s,b)=>s>1e-3&&bandPeriodic[b]<s*.9).length;
  const heldCorr=correlate(result.period,heldRows);
  const conflict=hints.rearFabric==='solid';
  const agrees=['repeat','striped'].includes(hints.rearFabric??'');
  // A Gemma conflict needs a stronger held-out margin than agreement.
  const margin=conflict?.6:.85;
  const passes=evalN>=40&&solidErr>1e-3&&periodicErr<=solidErr*margin&&
    bandsWon>=2&&heldCorr>=(conflict?.5:.4);
  if(!passes){
    result.reason=evalN<40?'insufficient_heldout_samples':
      bandsWon<2?'rejected_localised_logo':'kept_solid_insufficient_heldout_gain';
    return result;
  }
  if(conflict){
    result.conflictResolved=true;
    result.reason='resolved_solid_vs_repeated_via_heldout_check';
  }else if(agrees){
    result.reason='gemma_and_heldout_agreed';
  }else{
    result.reason='heldout_repeat_without_rear_hint';
  }
  result.mode='periodic-uv';
  for(let y=0;y<h;y++){
    const fade=Math.min(1,Math.max(0,(.72-y/h)*15));
    if(fade<=0)continue;
    for(let x=0;x<w;x++){
      const i=y*w+x;
      if(seen[i])continue;
      const donor=donorFor(x,y);
      if(donor<0)continue;
      for(let k=0;k<3;k++){
        // Conservative negative clamp prevents copying dark crease shadows.
        const diff=Math.max(-22,Math.min(58,rgba[4*donor+k]-median[k]));
        rgba[4*i+k]=Math.max(0,Math.min(255,rgba[4*i+k]+fade*.74*diff));
      }
    }
  }
  return result;
}
