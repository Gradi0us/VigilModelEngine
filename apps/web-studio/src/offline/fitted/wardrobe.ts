import {boundary} from './boundary';
import type {CharacterAnalysis} from '../analysis';
import type {DetailSpec} from '../regalia';

// All thresholds refer to a fraction of the detected height. Evidence from
// multiple rows takes precedence over a single garment label.
export function wardrobe(a:CharacterAnalysis,spec?:DetailSpec){
  const {bounds:b,image:{width:w},mask}=a;
  const n=b.h;
  const median=(values:number[],fallback=0)=>values.length?values.sort((a,b)=>a-b)[values.length>>1]:fallback;
  const spans=Array.from({length:n},(_,i)=>{
    const off=(b.y+i)*w;
    const runs:number[][]=[];
    for(let x=0;x<w;x++){
      if(!mask[off+x])continue;
      const l=x;
      while(x+1<w&&mask[off+x+1])x++;
      if(x+1-l>=.006*n)runs.push([l,x+1]);
    }
    const left=runs[0]?.[0]??0,right=runs.at(-1)?.[1]??0;
    return {runs,center:(left+right)/2,width:(right-left)/n};
  });
  const rows=(lo:number,hi:number)=>spans.slice(Math.floor(lo*n),Math.ceil(hi*n));
  const axis=median(rows(.56,.89).filter(r=>r.width>.04).map(r=>r.center),b.x+b.w/2);
  const half=(lo:number,hi:number)=>median(rows(lo,hi).map(r=>r.width))*.5;
  const pairs=spans.map(({runs})=>{
    const legs=runs.filter(([l,r])=>(r-l)/n>.014);
    if(legs.length!==2)return;
    const [[l,u],[v,r]]=legs;
    if((v-u)/n<.006||Math.abs((v+u)/2-axis)>.054*n||Math.min(u-l,r-v)<Math.max(u-l,r-v)*.32)return;
    return {inner:(v-u)/n/2,outer:(r-l)/n/2};
  });
  const valid=(lo:number,hi:number)=>pairs.slice(Math.floor(lo*n),Math.ceil(hi*n)).filter(p=>p!==undefined);
  const observations=valid(.57,.88);
  const split=observations.length/(.31*n);
  const trousers=split>.53 || (split>.22 && spec?.details.skirt==='trousers');
  const start=pairs.findIndex((p,i)=>!!p && i>=.49*n && valid(i/n,i/n+.052).length>.037*n);
  const join=trousers&&start>0?Math.min(.7,start/n):.55;
  const legs=Array.from({length:33},(_,i)=>{
    const t=.5+.5*i/32;
    const slices=valid(t-.012,t+.012);
    const inner=median(slices.map(p=>p.inner),t<join ? .001 : .029);
    // Ignore dangling fingers when measuring the pelvis before the legs split.
    const pelvis=rows(t-.012,t+.012).flatMap(row=>row.runs
      .filter(([l,r])=>l<axis&&r>axis&&(r-l)<.28*n).map(([l,r])=>(r-l)/(2*n)));
    const estimate=t<join?median(pelvis,valid(join,join+.05)[0]?.outer??.095):half(t-.016,t+.016);
    const outer=median(slices.map(p=>p.outer),Math.min(.135,Math.max(.08,estimate)));
    return {inner,outer};
  });
  // Use the central run only where the arms are clearly detached.
  const torso=Array.from({length:41},(_,i)=>{
    const t=.2+i*.01;
    const widths=rows(t-.01,t+.01).flatMap(({runs})=>{
      if(runs.length!==3)return [];
      const [l,r]=runs[1],radius=(r-l)/n/2;
      return l<axis&&r>axis&&radius>.047&&radius<.132?[radius]:[];
    });
    return widths.length>=Math.max(2,.008*n)?median(widths):0;
  });
  const foot=valid(.962,.993);
  const ankle=median(foot.map(p=>(p.inner+p.outer)/2));
  const reach=half(.56,.635),upper=half(.414,.474);
  const longSleeve=!trousers && reach>.132 && reach>upper*.87;
  const sleeve=longSleeve||spec?.details.sleeves==='flared'?'flared':trousers?'fitted':'gathered';
  const flareEnd=spans.findIndex((r,i)=>i>.56*n&&r.width<reach*1.76);
  const drapeEnd=longSleeve?Math.min(.824,flareEnd<0?.8:flareEnd/n):.55;
  const topRatio=half(.013,.028)/Math.max(.01,half(.055,.088));
  // A tapered crown alone also occurs on short hair. Require evidence
  // on both sides of the neck before inventing a long rear silhouette.
  const openNeck=half(.12,.14)<.81*half(.065,.09);
  const bun=topRatio<.78 && spec?.details.hair!=='short' &&
    !(trousers&&!spec?.details.hair&&openNeck);
  const flowing=(spec?.details.hair==='loose'||spec?.details.hair==='ponytail'||(bun&&half(.119,.142)>.033))&&spec?.details.hair!=='short';
  const palm=half(.48,.516);
  // Distinguish a background cape behind the forearm from a wide bell cuff.
  const cuffRows=rows(.43,.506);
  const cuffGap=cuffRows.filter(r=>r.runs.length>=3).length/Math.max(1,cuffRows.length);
  const handX=Math.max(.085,Math.min(.21,Math.min(palm,upper)-(cuffGap>.36 ? .037 : .021)));
  const pin=half(.023,.031)>.048||rows(.016,.039).some(row=>row.width>.095);
  const hasOrnament=!!spec?.details.headpiece&&spec.details.headpiece!=='none'&&spec.details.hair!=='short';
  const shirtEnd=trousers?boundary(a,axis,.39,.535,()=>[-.065,-.044,-.023,.023,.044,.065]):undefined;
  return {shirtEnd,torso,pin,hasOrnament,palm,cuffGap,handX,trousers,join,split,legs,ankle,sleeve,drapeEnd,reach,upper,bun,flowing,topRatio};
}
