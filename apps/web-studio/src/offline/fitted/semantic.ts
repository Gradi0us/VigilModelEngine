import type {DetailSpec} from '../regalia';
import type {CharacterAnalysis} from '../analysis';

// Return to source coordinates before checking all four bilinear taps.
export function owners(parse:DetailSpec['clothParse'],w:number,h:number){
  if(!parse)return;
  const {classes,width,height}=parse;
  if(![width,height].every(v=>Number.isInteger(v)&&v>=1&&v<=768)||
     Math.abs(width/height-w/h)>.02||classes.length!==4*Math.ceil(width*height/3))return;
  let raw:string;
  try{raw=atob(classes);}catch{return;}
  if(raw.length!==width*height)return;
  const result=new Uint8Array(w*h);
  for(let y=0;y<h;y++){
    const offset=Math.floor((y+.5)*height/h)*width;
    for(let x=0;x<w;x++)result[w*y+x]=raw.charCodeAt(offset+Math.floor((x+.5)*width/w));
  }
  return result;
}

export function blocked(owner:Uint8Array,x:number,y:number,w:number){
  const i=Math.floor(x)+w*Math.floor(y);
  return foreign(owner[i])||foreign(owner[i+1])||foreign(owner[i+w])||foreign(owner[i+w+1]);
}
function foreign(label:number){return label===14||label===11||label===2;}

// A small continuous area of upper fabric, excluding trim, arms and belt.
// Retain only local luminance residuals so an inferred pattern cannot replace dye.
export function swatch(a:CharacterAnalysis,owner:Uint8Array){
  const {image:{width:w,data},bounds:b,mask}=a;
  const n=Math.round(b.h*.044);
  if(n<12)return;
  let best=0,start=-1;
  for(let y=Math.floor(b.y+.194*b.h);y+n<b.y+.31*b.h;y+=Math.ceil(n/5)){
    for(let x=b.x;x+n<b.x+b.w;x+=Math.ceil(n/5)){
      let mean=0,sq=0,edge=0,count=0;
      for(let j=y;j<y+n;j++)for(let i=j*w+x;i<j*w+x+n;i++){
        if(!mask[i]||!(owner[i]===4||owner[i]===7))continue;
        const c=data[i*4+1];
        mean+=c;sq+=c*c;count++;
        if(i>j*w+x)edge+=Math.abs(c-data[i*4-3]);
      }
      if(count!==n*n)continue;
      const sd=Math.sqrt(Math.max(0,sq/count-(mean/count)**2));
      const score=edge/count/(1+(sd/19)**3);
      if(sd>4&&sd<30&&score>best){best=score;start=y*w+x;}
    }
  }
  if(start<0||best<1.4)return;
  const tile=new Float32Array(n*n);
  const lum=(x:number,y:number)=>data[(start+x+y*w)*4+1];
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let sum=0,k=0;
    for(let j=Math.max(0,y-4);j<=Math.min(n-1,y+4);j++)
      for(let i=Math.max(0,x-4);i<=Math.min(n-1,x+4);i++){sum+=lum(i,j);k++;}
    tile[y*n+x]=Math.max(-27,Math.min(27,lum(x,y)-sum/k));
  }
  return {tile,n};
}

export function textureBack(patch:ReturnType<typeof swatch>,rgba:Uint8Array,painted:Uint8Array,
                            width:number,height:number,tube:boolean){
  if(!patch)return 0;
  const {tile,n}=patch;
  const reflect=(x:number)=>{const u=Math.floor(x)%(2*n);return u<n?u:2*n-1-u;};
  let changed=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;
    if(painted[i])continue;
    const u=tube?Math.min(x,width-x)/width:x/width;
    if(tube&&u>.245)continue;
    const fade=tube?Math.min(1,(.245-u)*20):1;
    const v=y/height;
    const val=tile[reflect((v*4+.12*Math.sin(19*u))*n+n)*n+reflect((u*(tube?16:4)+.11*Math.sin(9*v))*n+n)];
    const d=val*fade*.68;
    if(Math.abs(d)<.5)continue;
    for(let c=4*i;c<4*i+3;c++)rgba[c]=Math.min(255,Math.max(0,Math.round(rgba[c]+d)));
    changed++;
  }
  return changed;
}
