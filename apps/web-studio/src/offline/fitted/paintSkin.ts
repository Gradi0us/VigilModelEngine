import {clamp,mix,smooth} from './measure';

// Rebuild diffuse skin from the cheek palette. Only local features retain
// image detail. There is no source-image contribution outside their masks.
export function paintSkin(rgba:Uint8Array,valid:Uint16Array,uv:number[],size:number,tone:number[]){
  const mask=new Float32Array(size*size),warm=new Float32Array(size*size);
  const x=(i:number)=>uv[2*i]*size,y=(i:number)=>uv[2*i+1]*size;
  const light=new Float32Array(size*size),brow=new Float32Array(size*size);
  const h=Math.abs(y(152)-y(10));
  function stroke(a:number,b:number,width:number,height:number,field=mask){
    const dx=x(b)-x(a),dy=y(b)-y(a),length=Math.hypot(dx,dy);
    const cos=length?dx/length:1,sin=length?dy/length:0;
    const rx=length*.5+h*width,ry=h*height;
    const cx=(x(a)+x(b))*.5,cy=(y(a)+y(b))*.5;
    const r=Math.max(rx,ry);
    for(let v=Math.max(0,Math.floor(cy-r));v<Math.min(size,cy+r);v++){
      for(let u=Math.max(0,Math.floor(cx-r));u<Math.min(size,cx+r);u++){
        const X=u+.5-cx,Y=v+.5-cy;
        const d=Math.hypot((X*cos+Y*sin)/rx,(Y*cos-X*sin)/ry);
        const t=field===mask?smooth((1-d)/.39):smooth(1-d);
        field[v*size+u]=Math.max(field[v*size+u],t);
      }
    }
  }
  for(const [a,b] of [[33,133],[362,263]])stroke(a,b,.043,.09);
  // Taper each brow along the measured arc. Estimate its pigment from
  // the central brow, excluding stray vertical strands in the portrait.
  for(const [a,b,c,d,e,g] of [[107,55,105,52,70,46],[336,285,334,282,300,276]]){
    const mid=(i:number,j:number)=>[(x(i)+x(j))/2,(y(i)+y(j))/2];
    const [start,arch,end]=[mid(a,b),mid(c,d),mid(e,g)];
    // Measure vertical profiles along the arch. A local median excludes
    // thin, dark hair crossings without copying any portrait pixels.
    const columns=Array.from({length:41},(_,j)=>{
      const t=j/40;
      const [cx,cy]=start.map((v,k)=>mix(v,end[k],t)+4*t*(1-t)*(arch[k]-(v+end[k])*.5));
      let mass=0,offset=0,shade=0;
      for(let dy=-.036;dy<=.036;dy+=.002){
        const i=Math.floor(cy+h*dy)*size+Math.floor(cx);
        if(!valid[i])continue;
        const ratio=rgba[4*i+1]/Math.max(1,tone[1]*255);
        const w=smooth((.8-ratio)/.45)*smooth((.038-Math.abs(dy))/.016);
        mass+=w;offset+=dy*w;shade+=ratio*w;
      }
      return {cx,cy:cy+h*clamp(offset/Math.max(1,mass),-.018,.018),
        width:clamp(.009+mass*.00155,.014,.046),
        ink:mass>1?clamp(shade/mass,.09,.8):.72};
    });
    const filtered=columns.map(({cx,cy},j)=>{
      const near=columns.slice(Math.max(0,j-5),j+6);
      const median=(key:'width'|'ink')=>near.map(v=>v[key]).sort((a,b)=>a-b)[near.length>>1];
      const mean=near.reduce((s,v)=>s+v.cy,0)/near.length;
      return {cx,cy:mix(cy,mean,.76),width:median('width'),ink:median('ink')};
    });
    for(let j=0;j<240;j++){
      const t=j/240,k=Math.floor(t*40),u=t*40-k;
      const sample=(key:keyof typeof filtered[number])=>mix(filtered[k][key],filtered[k+1][key],u);
      const cx=sample('cx'),cy=sample('cy');
      const r=h*sample('width')*(.66+.34*smooth(t*8))*(1-.85*t**3);
      for(let v=Math.max(0,Math.floor(cy-r));v<Math.min(size,cy+r);v++){
        for(let x0=Math.max(0,Math.floor(cx-r));x0<Math.min(size,cx+r);x0++){
          const i=v*size+x0,dist=Math.hypot(x0+.5-cx,v+.5-cy)/r;
          const density=smooth((1-dist)/.82)*(.64+.36*smooth(t*6));
          brow[i]=Math.max(brow[i],density*(1-sample('ink')));
        }
      }
    }
  }
  stroke(6,4,.042,.039,light);
  stroke(151,151,.23,.155,light);
  stroke(175,175,.119,.058,light);
  for(const id of [101,330])stroke(id,id,.122,.084,light);
  stroke(61,291,.04,.088);
  stroke(98,327,.013,.038);
  for(const id of [50,280])stroke(id,id,.175,.122,warm);
  stroke(1,1,.065,.07,warm);
  const blush=[4,-6,-4];
  let seed=17;
  for(let i=0;i<mask.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const grain=(seed/4294967296-.5)*2.5;
    for(let k=0;k<3;k++){
      const base=tone[k]*255+blush[k]*warm[i]+grain+(255-tone[k]*255)*(.045+.24*light[i]);
      const value=mix(base,rgba[4*i+k],valid[i]?mask[i]:0);
      rgba[4*i+k]=clamp(Math.round(mix(value,0,brow[i])),0,255);
    }
    rgba[4*i+3]=255;
  }
}
