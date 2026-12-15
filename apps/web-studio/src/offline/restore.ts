import type {scanPortrait} from './face';

export interface DetailTexture{
  method:string; jpeg:string; span:number; height:number;
  left:number; top:number; rmsPx:number;
}

// Reproject the local residual crop into the exact UV space of this scan.
// Never substitute a new scan for the original geometry.
export async function applyDetailTexture(scan:Awaited<ReturnType<typeof scanPortrait>>,detail?:DetailTexture){
  if(!detail || scan.closeUp || detail.method!=='GFPGAN-1.4-residual' ||
    !Number.isFinite(detail.rmsPx)||detail.rmsPx>18||!(detail.span>0&&detail.height>0)||
    typeof detail.jpeg!=='string'||detail.jpeg.length>320000)return;
  const ratio=scan.sourceHeight/detail.height;
  const sx=scan.pixels.width/scan.span;
  const n=scan.pixels.width;
  const size=detail.span*ratio*sx;
  const left=(detail.left*ratio-scan.left)*sx;
  const top=(detail.top*ratio-scan.top)*sx;
  if(!Number.isFinite(size+left+top)||size>n*5||size<n*.2)return;
  const raw=Uint8Array.from(atob(detail.jpeg),ch=>ch.charCodeAt(0));
  const texture=await createImageBitmap(new Blob([raw],{type:'image/jpeg'}));
  try{
    if(texture.width!==512||texture.height!==512)return;
    const canvas=new OffscreenCanvas(n,n);
    const ctx=canvas.getContext('2d')!;
    ctx.putImageData(scan.pixels,0,0);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(texture,left,top,size,size);
    scan.pixels=ctx.getImageData(0,0,n,n);
    scan.restored=true;
  }finally{texture.close();}
}
