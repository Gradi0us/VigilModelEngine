import * as THREE from 'three';
import trainingProfile from './analysis/profile.json' with { type: 'json' };
export interface ImageBounds { x: number; y: number; w: number; h: number }

export interface CharacterAnalysis {
  colors: { cloth: string; trim: string; hair: string; skin: string };
  proportions: { shoulderWidth: number; waistWidth: number; hipWidth: number; headWidth: number; hemWidth: number };
  bounds: ImageBounds;
  faceBounds: ImageBounds;
  confidence: number;
  profileFit: { version: string; confidence: number; syntheticTrainingExamples: number };
  warnings: string[];
  /** RGBA of the downsampled source and binary foreground in the same pixel coordinates. */
  image: ImageData;
  mask: Uint8Array;
}

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));
const median = (v: number[]) => v.length ? v.sort((a, b) => a - b)[v.length >> 1] : 0;

export function analyzePixels(image: ImageData, isolated=false): CharacterAnalysis {
  const { data, width: w, height: h } = image;
  if (w < 8 || h < 8) throw new Error('Ảnh quá nhỏ để đo nhân vật.');
  const count = w * h;
  const background = new Uint8Array(count);
  const mask = new Uint8Array(count);
  const queue = new Int32Array(count);
  let start = 0, end = 0;
  const band = Math.max(2, Math.min(10, Math.round(w * 0.025)));
  const left = new Uint8Array(h * 3), right = new Uint8Array(h * 3);
  let transparent = 0;
  for (let i = 0; i < count; i++) if (data[4 * i + 3] < 80) transparent++;
  const alphaMatte = transparent > count * 0.04;
  for (let y = 0; y < h; y++) {
    for (let c = 0; c < 3; c++) {
      const a: number[] = [], b: number[] = [];
      for (let x = 0; x < band; x++) {
        a.push(data[(y * w + x) * 4 + c]);
        b.push(data[(y * w + w - 1 - x) * 4 + c]);
      }
      left[y * 3 + c] = median(a);
      right[y * 3 + c] = median(b);
    }
  }
  function enqueue(i: number) {
    if (background[i]) return;
    const y = Math.floor(i / w), u = (i % w) / (w - 1);
    let diff = 0;
    for (let c = 0; c < 3; c++) {
      const bg = left[y * 3 + c] * (1 - u) + right[y * 3 + c] * u;
      diff += (data[i * 4 + c] - bg) ** 2;
    }
    if (alphaMatte ? data[i * 4 + 3] < 100 : diff < 3 * 23 ** 2) {
      background[i] = 1;
      queue[end++] = i;
    }
  }
  function around(i: number, visit: (i: number) => void) {
    if (i % w > 0) visit(i - 1);
    if (i % w < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i + w < count) visit(i + w);
  }
  for (let x = 0; x < w; x++) { enqueue(x); enqueue(count - 1 - x); }
  for (let y = 0; y < h; y++) { enqueue(y * w); enqueue((y + 1) * w - 1); }
  while (start < end) around(queue[start++], enqueue);

  // Keep the largest connected foreground so shadows or isolated scenery cannot set body scale.
  let best = new Int32Array(0);
  function label(i: number) {
    if (background[i] || data[i * 4 + 3] < 100) return;
    background[i] = 1;
    queue[end++] = i;
  }
  for (let i = 0; i < count; i++) {
    if (background[i]) continue;
    start = end = 0;
    label(i);
    while (start < end) around(queue[start++], label);
    if (end > best.length) best = queue.slice(0, end);
  }
  if(isolated&&alphaMatte){
    // A trusted person mask can contain disconnected shoes and fine hair.
    end=0;
    for(let i=0;i<count;i++)if(data[i*4+3]>=128)queue[end++]=i;
    best=queue.slice(0,end);
  }
  if (best.length < Math.max(15, count * 0.004)) throw new Error('Không tìm được hình người. Hãy dùng ảnh toàn thân trên nền tương phản.');
  const rowMin = new Int32Array(h).fill(w), rowMax = new Int32Array(h).fill(-1);
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (const i of best) {
    const x = i % w, y = Math.floor(i / w);
    mask[i] = 1;
    rowMin[y] = Math.min(rowMin[y], x); rowMax[y] = Math.max(rowMax[y], x);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const height = y1 - y0 + 1, width = x1 - x0 + 1;
  const bounds = { x: x0, y: y0, w: width, h: height };
  const section = (f: number) => {
    const y = Math.round(y0 + f * (height - 1));
    const widths: number[] = [];
    for (let j = Math.max(y0, y - 2); j <= Math.min(y1, y + 2); j++) widths.push((rowMax[j] - rowMin[j] + 1) / height);
    return median(widths);
  };
  function localWidths(f: number) {
    const y = clamp(Math.round(y0 + f * (height - 1)), y0, y1);
    const spans: number[][] = [];
    for (let x = rowMin[y]; x <= rowMax[y]; x++) {
      if (!mask[y*w+x]) continue;
      const leftEdge=x;
      while (x < rowMax[y] && mask[y*w+x+1]) x++;
      spans.push([leftEdge,x]);
    }
    const center = (rowMin[y]+rowMax[y])/2;
    const nearest = spans.length ? spans.reduce((a,b) => Math.abs((a[0]+a[1])*.5-center) < Math.abs((b[0]+b[1])*.5-center) ? a : b) : [center,center];
    const covering = spans.find(([start,finish])=>start<=center && finish>=center) ?? nearest;
    return [(rowMax[y]-rowMin[y]+1)/height,(covering[1]-covering[0]+1)/height];
  }
  const scanY = clamp(Math.round(y0 + height * 0.12), y0, y1);
  const cx = (rowMin[scanY] + rowMax[scanY]) / 2;
  const faceWidth = clamp(section(0.12) * height * 0.84, height * 0.055, height * 0.13);
  const faceBounds = { x: clamp(Math.round(cx - faceWidth / 2), 0, w - 1), y: clamp(Math.round(y0 + height * 0.055), 0, h - 1), w: Math.ceil(faceWidth), h: Math.ceil(faceWidth * 1.32) };
  // Estimate the exposed facial area by scanning skin-like pixels beneath the hairline.
  const candidates: number[] = [];
  for (let y = y0; y < Math.min(h, y0 + height * 0.23); y++) {
    if (rowMax[y] - rowMin[y] > faceWidth * 1.9) continue;
    let total = 0;
    for (let x = Math.max(0, Math.ceil(cx - faceWidth * 0.3)); x <= Math.min(w - 1, cx + faceWidth * 0.3); x++) {
      const i = y * w + x, r = data[i*4], g = data[i*4+1], b = data[i*4+2];
      if (mask[i] && r > 48 && r - b > 8 && r > g && g - b > -6 && r - g < 90) total++;
    }
    if (total > faceWidth * 0.25) candidates.push(y);
  }
  if (candidates.length > height * 0.038) {
    const mid = median(candidates);
    faceBounds.y = clamp(Math.round(mid - faceBounds.h * 0.48), y0, y1);
  }
  function palette(box: ImageBounds, mode: 'base'|'trim'|'hair'|'skin', fallback: string) {
    const bins = new Map<number, number[]>();
    for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(h, box.y + box.h); y++) {
      for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(w, box.x + box.w); x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const [r,g,b] = [data[i*4],data[i*4+1],data[i*4+2]];
        if (mode === 'trim' && (r+g+b > 515 || r+g+b < 125)) continue;
        if (mode === 'hair' && (r+g+b)/3 > 175) continue;
        if (mode === 'skin' && (r <= g || r - b < 5)) continue;
        const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
        const bin = bins.get(key) ?? [0,0,0,0];
        bin[0]++; bin[1] += r; bin[2] += g; bin[3] += b; bins.set(key,bin);
      }
    }
    const ranked = [...bins.values()].sort((a,b) => b[0]-a[0]);
    const b = ranked[0];
    return b ? '#' + b.slice(1).map(v => Math.round(v/b[0]).toString(16).padStart(2,'0')).join('') : fallback;
  }
  const region = (x:number,y:number,bw:number,bh:number) => ({x:x0+x*width,y:y0+y*height,w:bw*width,h:bh*height});
  const ratio = width / height;
  const clipped = x0 === 0 || x1 === w - 1 || y0 === 0 || y1 === h - 1;
  const proportions={
    headWidth:clamp(section(.12),.07,.17),shoulderWidth:clamp(section(.25),.16,.34),
    waistWidth:clamp(section(.43)*.70,.115,.225),hipWidth:clamp(section(.55)*.78,.15,.29),
    hemWidth:clamp(section(.87),.13,.60)
  };
  const limits: Record<string,[number,number]> = {
    shoulderWidth:[.16,.34],waistWidth:[.115,.225],hipWidth:[.15,.29],hemWidth:[.13,.60]
  };
  let fitTotal=0;
  for (const model of trainingProfile.models) {
    const features=model.levels.flatMap(localWidths);
    const extrapolation=features.reduce((s,v,i)=>{
      const outside=Math.max(0,model.min[i]-v,v-model.max[i]);
      return s+outside/Math.max(.01,model.max[i]-model.min[i]);
    },0)/features.length;
    // This is distance to synthetic training support, not calibrated probability.
    const fit=clamp(1-3*extrapolation,0,1)*(clipped ? .65 : 1);
    fitTotal+=fit;
    const name=model.name as keyof typeof proportions;
    const predicted=features.reduce((v,x,i)=>v+x*model.weights[i],model.bias);
    proportions[name]=clamp(THREE.MathUtils.lerp(proportions[name],predicted,fit),...limits[name]);
  }
  const profileFit={version:trainingProfile.version,confidence:fitTotal/trainingProfile.models.length,syntheticTrainingExamples:trainingProfile.trainCount};
  const warnings = ['Phần lưng và các lớp bị che được ước lượng từ mẫu giải phẫu.'];
  if (profileFit.confidence < .45) warnings.push('Số đo ảnh nằm ngoài tập mẫu trang phục dùng để hiệu chỉnh.');
  if (clipped || ratio > 0.85) warnings.push('Biên ảnh hoặc nền phức tạp làm giảm độ tin cậy của số đo.');
  return {
    colors: {cloth:palette(region(.18,.27,.64,.5),'base','#d5d0c4'),trim:palette(region(.29,.322,.42,.05),'trim','#788072'),hair:palette(region(.27,.01,.46,.09),'hair','#282320'),skin:palette(faceBounds,'skin','#bc917b')},
    proportions,profileFit,
    bounds,faceBounds,image,mask,confidence:clipped || ratio>.85 ? .35 : alphaMatte ? .88 : .65,warnings
  };
}


export async function analyzeImage(file: File, isolated=false): Promise<CharacterAnalysis> {
  const browserCanvas = typeof OffscreenCanvas === 'undefined';
  let source: ImageBitmap | HTMLImageElement;
  let url: string | undefined;
  if (typeof createImageBitmap !== 'undefined') {
    source = await createImageBitmap(file);
  } else {
    url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch (err) { URL.revokeObjectURL(url); throw err; }
    source = image;
  }
  try {
    const sw = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const sh = 'naturalHeight' in source ? source.naturalHeight : source.height;
    const scale = Math.min(1, 1536 / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    const canvas = browserCanvas ? document.createElement('canvas') : new OffscreenCanvas(w, h);
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', {willReadFrequently:true}) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('Thiết bị chưa cấp bộ đệm ảnh.');
    ctx.drawImage(source, 0, 0, w, h);
    return analyzePixels(ctx.getImageData(0,0,w,h),isolated);
  } finally {
    if ('close' in source) source.close();
    if (url) URL.revokeObjectURL(url);
  }
}

/** Project the observed facial area once; peripheral and unseen faces receive the fitted skin color. */
export function applyReferenceTexture(group: THREE.Object3D, analysis: CharacterAnalysis): void {
  group.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node.userData.referenceRegion !== 'face') return;
    const geometry = node.geometry as THREE.BufferGeometry;
    const pos = geometry.getAttribute('position'), nor = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
    if (!pos || !nor || !uv || Array.isArray(node.material)) return;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const size = box.getSize(new THREE.Vector3());
    if (!size.x || !size.y) return;
    const n = 256;
    const rgba = new Uint8Array(n * n * 4);
    const skin = analysis.colors.skin;
    const rgb = [1,3,5].map(i => parseInt(skin.slice(i,i+2),16));
    for (let i=0;i<n*n;i++) { rgba[i*4]=rgb[0]; rgba[i*4+1]=rgb[1]; rgba[i*4+2]=rgb[2]; rgba[i*4+3]=255; }
    const index = geometry.index;
    const image = analysis.image, face = analysis.faceBounds;
    const smooth = (x:number) => { const t=clamp(x,0,1); return t*t*(3-2*t); };
    for(let i=0;i<(index?.count ?? pos.count);i+=3) {
      const ids = [0,1,2].map(k => index ? index.getX(i+k) : i+k);
      const u = ids.map(k => uv.getX(k)*n), v = ids.map(k => uv.getY(k)*n);
      const det = (u[1]-u[0])*(v[2]-v[0])-(u[2]-u[0])*(v[1]-v[0]);
      if(Math.abs(det)<1e-7) continue;
      for(let y=clamp(Math.floor(Math.min(...v)),0,n-1);y<=clamp(Math.ceil(Math.max(...v)),0,n-1);y++){
        for(let x=clamp(Math.floor(Math.min(...u)),0,n-1);x<=clamp(Math.ceil(Math.max(...u)),0,n-1);x++){
          const dx=x+.5-u[0],dy=y+.5-v[0];
          const b=(dx*(v[2]-v[0])-dy*(u[2]-u[0]))/det,c=((u[1]-u[0])*dy-(v[1]-v[0])*dx)/det,a=1-b-c;
          if(Math.min(a,b,c)<-1e-6) continue;
          const interp = (f:(k:number)=>number) => a*f(ids[0])+b*f(ids[1])+c*f(ids[2]);
          const fx=(interp(k=>pos.getX(k))-box.min.x)/size.x, fy=(box.max.y-interp(k=>pos.getY(k)))/size.y;
          const nz=interp(k=>nor.getZ(k));
          // Feather captured makeup around the modeled eyes and mouth to avoid double features.
          const feature = Math.max(1-Math.abs(fy-.52)/.095,1-Math.abs(fy-.77)/.08,0);
          const blend=(1-.68*feature)*smooth((nz-.20)/.45)*smooth((1-((fx-.5)/.51)**2-((fy-.53)/.52)**2)*5);
          if(blend<=0) continue;
          const sx=clamp(Math.floor(face.x+face.w*fx),0,image.width-1),sy=clamp(Math.floor(face.y+face.h*fy),0,image.height-1);
          const src=sy*image.width+sx;
          if(!analysis.mask[src]) continue;
          const dst=(y*n+x)*4;
          for(let k=0;k<3;k++) rgba[dst+k]=Math.round(rgb[k]*(1-blend)+image.data[src*4+k]*blend);
        }
      }
    }
    const texture = new THREE.DataTexture(rgba,n,n);
    texture.colorSpace=THREE.SRGBColorSpace;
    texture.magFilter=THREE.LinearFilter;
    texture.minFilter=THREE.LinearFilter;
    texture.needsUpdate=true;
    const mat = (node.material as THREE.MeshStandardMaterial).clone();
    mat.color.set(0xffffff); mat.map=texture; mat.needsUpdate=true;
    node.material=mat;
  });
}
