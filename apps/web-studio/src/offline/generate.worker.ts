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
import {review} from './fitted/review';
import {fitFromReference} from './fitted';
import { buildCharacter } from './geometry';

self.onmessage = async ({ data }: MessageEvent<{ file: File; config: GenerationConfig; scanUrl:string; isolated?:Cutout; face?:File|null;liveReview?:boolean;requestedGemma?:boolean;spec?:DetailSpec }>) => {
  try {
    const progress = (value: number, stage: string) => self.postMessage({ value, stage });
    progress(0.08, 'Phân tích ảnh');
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
    progress(0.35, 'Dựng hình và các lớp trang phục');
    const fitted=analysis.bounds.h>120 && analysis.bounds.w/analysis.bounds.h<.66;
    if(fitted)progress(.38,'Quét ngón tay và các lớp trang phục');
    const hands=fitted?await scanHands(data.file,data.scanUrl,analysis).catch(()=>{
      analysis.warnings.push('Không quét được bàn tay. Dùng dáng ngón tay ước lượng.');
      return {};
    }):{};
    const group = fitted ? fitFromReference(analysis,data.config,portrait,data.spec,hands) :
      buildCharacter(analysis, data.config, portrait, data.spec);
    if (!fitted && !portrait && data.config.preserveFaceLikeness) applyReferenceTexture(group, analysis);
    if(fitted&&data.liveReview&&data.spec&&(data.config.gemmaReviewPasses??2)>0){
      progress(.66,'Gemma kiểm tra mặt trước, ngang và sau');
      try{await review(group,analysis,data.config.gemmaReviewPasses??2);}
      catch{analysis.warnings.push('Không có dịch vụ kiểm tra Gemma. Giữ bản dựng hiện tại.');}
    }
    if(data.spec?.vigilModel && !group.children.some(n=>n.userData.weave?.depthTexels))
      analysis.warnings.push('Chưa đủ dữ liệu chiều sâu trên vải. Giữ vật liệu gốc.');
    if(!fitted) addTextiles(group, analysis, data.spec);
    group.userData.vigil = { matte:isolated?.method, gemma:data.spec ? {...data.spec,clothField:undefined,portrait:undefined,matte:undefined} : undefined, face:portrait?.info, profile: analysis.profileFit, proportions: analysis.proportions, sourceBounds: analysis.bounds, warnings: analysis.warnings };
    group.updateMatrixWorld(true);
    let triangles = 0, vertices = 0, boneCount = 0, morphCount = 0;
    group.traverse(node => {
      if (node instanceof Bone) boneCount++;
      if (!(node instanceof Mesh)) return;
      const attr = node.geometry.getAttribute('position');
      vertices += attr.count;
      triangles += (node.geometry.index?.count ?? attr.count) / 3;
      morphCount = Math.max(morphCount, node.morphTargetInfluences?.length ?? 0);
    });
    progress(0.78, 'Xuất GLB');
    const binary = await new GLTFExporter().parseAsync(group, { binary: true, animations: group.animations });
    if (!(binary instanceof ArrayBuffer)) throw new Error('GLB export failed');
    self.postMessage({ binary, hasGemma:!!data.spec, triangles, vertices, boneCount, morphCount, clips: group.animations.map(a => a.name), warnings: analysis.warnings }, { transfer: [binary] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
