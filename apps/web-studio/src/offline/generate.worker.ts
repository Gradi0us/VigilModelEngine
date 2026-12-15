import {fullFigure} from './fitted/openArms';
import {cutout,type Cutout} from './cutout';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { Mesh, Bone } from 'three';
import type { GenerationConfig } from '@vigil/model-schema';
import { analyzeImage, applyReferenceTexture } from './analysis';
import { addTextiles } from './textiles';
import { applyDetailTexture } from './restore';
import { scanPortrait, portraitMesh } from './face';
import type { DetailSpec } from './regalia';
import {scanHands} from './fitted/hands';
import {auditViews} from './fitted/visibility';
import {fillSeam} from './fitted/rearFill';
import {review} from './fitted/review';
import {allocate} from './fitted/allocate';
import {fitFromReference} from './fitted';
import type {BackReference} from './fitted/project';
import { buildCharacter } from './geometry';

async function decodeBackRef(file: Blob,isolated=false): Promise<BackReference | undefined> {
  const bmp = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1024 / Math.max(1, bmp.width, bmp.height));
    const w = Math.max(16, Math.round(bmp.width * scale)), h = Math.max(16, Math.round(bmp.height * scale));
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(bmp, 0, 0, w, h);
    const image = ctx.getImageData(0, 0, w, h);
    const d = image.data;
    // Use border colour only on opaque, unsegmented originals.
    const br = (d[0] + d[(w - 1) * 4] + d[(h - 1) * w * 4]) / 3;
    const bg = (d[1] + d[(w - 1) * 4 + 1] + d[(h - 1) * w * 4 + 1]) / 3;
    const bb = (d[2] + d[(w - 1) * 4 + 2] + d[(h - 1) * w * 4 + 2]) / 3;
    const alpha=isolated||d.some((v,i)=>i%4===3&&v<100);
    const mask = new Uint8Array(w * h);
    let minX = w, minY = h, maxX = 0, maxY = 0, sumX = 0, cnt = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, o = i * 4;
      const dist = Math.abs(d[o] - br) + Math.abs(d[o + 1] - bg) + Math.abs(d[o + 2] - bb);
      if (d[o + 3] > 128 && (alpha || dist > 26)) {
        mask[i] = 1;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        sumX += x; cnt++;
      }
    }
    if (cnt < 200 || maxY <= minY) return undefined;
    return { image, mask, bounds: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }, axis: sumX / cnt };
  } finally {
    bmp.close();
  }
}

self.onmessage = async ({ data }: MessageEvent<{ file: File; config: GenerationConfig; scanUrl:string; isolated?:Cutout; backMatte?:Cutout; leftMatte?:Cutout; face?:File|null; back?:File|null; left?:File|null; liveReview?:boolean;requestedGemma?:boolean;spec?:DetailSpec }>) => {
  try {
    const progress = (value: number, stage: string) => self.postMessage({ value, stage });
    progress(0.08, 'V6.5 · Phân tích ảnh');
    const isolated=data.config.personMatte===false?undefined:
      data.isolated??await cutout(data.file,data.scanUrl,data.spec?.matte);
    const source=isolated?new File([isolated.blob],'person.png',{type:'image/png'}):data.file;
    const analysis = await analyzeImage(source,!!isolated);
    if(data.requestedGemma&&!data.spec)analysis.warnings.push('Gemma không khả dụng. Đã sử dụng chế độ cục bộ.');
    let portrait;
    if(data.config.preserveFaceLikeness){
      progress(.2,'Quét đường nét khuôn mặt từ ảnh gốc');
      try {
        if(data.face) {
          try {
            portrait=portraitMesh(await scanPortrait(data.face,data.scanUrl));
          } catch {
            analysis.warnings.push('Không quét được ảnh cận mặt, dùng ảnh toàn thân.');
          }
        }
        if(!portrait){
          const scan=await scanPortrait(data.file,data.scanUrl,analysis);
          try{await applyDetailTexture(scan,data.spec?.portrait);}
          catch{analysis.warnings.push('Không đọc được dữ liệu phục hồi. Giữ nét mặt gốc.');}
          portrait=portraitMesh(scan);
        }
        if(portrait.info.mirrored) analysis.warnings.push('Mặt nghiêng. Phần khuất được ước lượng đối xứng.');
        if(portrait.info.widthPx<64) analysis.warnings.push('Mặt nhỏ hơn 64 px. Ảnh gốc rõ hơn sẽ giữ được nhiều chi tiết hơn.');
      } catch(error) {
        console.warn('Portrait scan unavailable',error);
        analysis.warnings.push('Không quét được mặt. Đang dùng lưới mặt dự phòng.');
      }
    }
    progress(0.35, 'V6.5 · Tách lớp & dựng hình mặt sau');
    const fitted=fullFigure(analysis,portrait);
    if(!fitted)analysis.warnings.push('Thiếu dấu hiệu toàn thân. Đã dùng dáng ước lượng, hãy kiểm tra tỉ lệ tay chân.');
    if(fitted)progress(.38,'Quét ngón tay và các lớp trang phục');
    const hands=fitted?await scanHands(data.file,data.scanUrl,analysis).catch(()=>{
      analysis.warnings.push('Không quét được bàn tay. Dùng dáng ngón tay ước lượng.');
      return {};
    }):{};
    progress(.46,'Đối chiếu mặt trước, lưng và góc nghiêng');
    const view=async(file:File,preview?:Cutout)=>{
      if(data.config.personMatte===false)return decodeBackRef(file);
      const matte=preview??await cutout(file,data.scanUrl);
      return decodeBackRef(matte.blob,true);
    };
    let backRef=fitted&&data.back?await view(data.back,data.backMatte).catch(()=>undefined):undefined;
    if(backRef){
      const front=await decodeBackRef(source,!!isolated).catch(()=>undefined);
      if(front){
        let match=0,n=0;
        const w=front.image.width,h=front.image.height;
        if(backRef.image.width===w&&backRef.image.height===h){
          for(let i=0;i<w*h;i+=7){
            const j=i+w-1-2*(i%w);
            if(!front.mask[i]||!backRef.mask[j])continue;
            n++;
            if([0,1,2].every(k=>Math.abs(front.image.data[4*i+k]-backRef!.image.data[4*j+k])<4))match++;
          }
        }
        if((n>100&&match/n>.36)||data.back?.name==='gemma_back_180.png')backRef=undefined;
      }
    }
    if(data.back&&!fitted)analysis.warnings.push('Không nhận diện được dáng toàn thân để ghép ảnh lưng.');
    else if(data.back&&!backRef)analysis.warnings.push('Bỏ ảnh lưng không hợp lệ hoặc giống ảnh trước lật. Dựng theo UV.');
    const side=fitted&&data.left&&data.left.name!=='v65_side_90.png'?await view(data.left,data.leftMatte).catch(()=>undefined):undefined;
    if(data.left&&!side)analysis.warnings.push('Không dùng được ảnh trái. Kiểm tra lại viền nhân vật.');
    if(side){
      const {bounds,mask,image}=side;
      const widths:number[]=[];
      for(let t=.24;t<.38;t+=.01){
        let longest=0,run=0;
        const start=Math.floor(bounds.y+t*bounds.h)*image.width;
        for(let i=0;i<image.width;i++){
          run=mask[start+i]?run+1:0;
          longest=Math.max(longest,run);
        }
        widths.push(longest/bounds.h);
      }
      const depth=widths.sort((a,b)=>a-b)[widths.length>>1];
      if(depth>.09&&depth<.23&&bounds.w/bounds.h<.45){
        data.config={...data.config,bodyDepth:Math.min(1.3,Math.max(.85,(data.config.bodyDepth??1)*.6+.4*depth/.155))};
        analysis.warnings.push('Đã dùng bề rộng thân từ ảnh nghiêng để ước lượng độ dày.');
      }
    }
    progress(.54,backRef?'Chiếu ảnh lưng bổ sung':'Suy đoán vải khuất từ mặt trước');
    const group = fitted ? fitFromReference(analysis,data.config,portrait,data.spec,hands,backRef) :
      buildCharacter(analysis, data.config, portrait, data.spec);
    if (!fitted && !portrait && data.config.preserveFaceLikeness) applyReferenceTexture(group, analysis);
    if(fitted&&data.spec?.vigilModel&&!backRef&&data.config.detailRecovery!==false){
      try{await fillSeam(group);}
      catch{analysis.warnings.push('LaMa không khả dụng. Giữ kết quả UV cục bộ.');}
    }
    if(fitted&&data.liveReview&&data.spec&&(data.config.gemmaReviewPasses??2)>0){
      progress(.66,'Gemma kiểm tra mặt trước, ngang và sau');
      try{await review(group,analysis,data.config.gemmaReviewPasses??2);}
      catch{analysis.warnings.push('Không có dịch vụ kiểm tra Gemma. Giữ bản dựng hiện tại.');}
    }
    if(data.spec?.vigilModel && !group.children.some(n=>n.userData.weave?.depthTexels))
      analysis.warnings.push('Chưa đủ dữ liệu chiều sâu trên vải. Giữ vật liệu gốc.');
    if(fitted&&data.config.detailRecovery!==false){
      auditViews(group);
      if(group.userData.visibilityAudit.hands?.some((h:{disconnected:boolean})=>h.disconnected))
        analysis.warnings.push('Kiểm tra các phần rời của bàn tay ở tư thế nghỉ.');
    }
    if(!fitted){
      addTextiles(group, analysis, data.spec);
      allocate({group,cfg:data.config});
    }
    group.userData.vigil = { matte:isolated?.method, gemma:data.spec ? {...data.spec,clothParse:data.spec.clothParse?{...data.spec.clothParse,classes:undefined}:undefined,regionAtlas:data.spec.regionAtlas?{
      width:data.spec.regionAtlas.width,height:data.spec.regionAtlas.height,
      regions:Object.fromEntries(Object.entries(data.spec.regionAtlas.regions??{}).map(([name,{material,depth,confidence,source,box}])=>[name,{material,depth,confidence,source,box}]))
    }:undefined,clothField:undefined,portrait:undefined,matte:undefined} : undefined, face:portrait?.info, profile: analysis.profileFit, proportions: analysis.proportions, sourceBounds: analysis.bounds, warnings: analysis.warnings };
    group.updateMatrixWorld(true);
    let triangles = 0, vertices = 0, boneCount = 0, morphCount = 0;
    const partEvidence: Array<{ name: string; completion?: unknown; depthTexels?: number }> = [];
    group.traverse(node => {
      if (node instanceof Bone) boneCount++;
      if (!(node instanceof Mesh)) return;
      if (node.userData.completion || node.userData.weave?.depthTexels) {
        partEvidence.push({
          name: node.name || 'part',
          completion: node.userData.completion,
          depthTexels: node.userData.weave?.depthTexels,
        });
      }
      const attr = node.geometry.getAttribute('position');
      vertices += attr.count;
      triangles += (node.geometry.index?.count ?? attr.count) / 3;
      morphCount = Math.max(morphCount, node.morphTargetInfluences?.length ?? 0);
    });
    (group.userData.vigil as Record<string, unknown>).parts = partEvidence;
    progress(0.78, 'V6.5 · Xuất GLB');
    const binary = await new GLTFExporter().parseAsync(group, { binary: true, animations: group.animations });
    if (!(binary instanceof ArrayBuffer)) throw new Error('GLB export failed');
    self.postMessage({ binary, budget:group.userData.budget, visibilityAudit:group.userData.visibilityAudit, hasGemma:!!data.spec, triangles, vertices, boneCount, morphCount, clips: group.animations.map(a => a.name), warnings: analysis.warnings, partEvidence }, { transfer: [binary] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
