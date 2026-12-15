import {sectionDepth,materialLayer} from './layers';
import {validateGrip} from './skinWeights';
import {bindingOcclusion} from './occlusion';
import {drape} from './drape';
import {fitArmholes} from './armholes';
import {facialMotion} from './facialMotion';
import {secondaryMotion} from './secondaryMotion';
import {bindLongRobe} from './clothWeights';
import {allocate} from './allocate';
import type {HandScans} from './hands';
import {tailor} from './tailor';
import {wardrobe} from './wardrobe';
import {fitContours} from './contours';
import {conformLayers} from './contact';
import {recoverFabricMask} from './matte';
import * as THREE from 'three';
import type {CharacterAnalysis} from '../analysis';
import type {GenerationConfig} from '@vigil/model-schema';
import type {DetailSpec} from '../regalia';
import {measure,smooth,type Portrait} from './measure';
import {builder} from './builder';
import {fittedHead} from './head';
import {fittedRobe} from './robe';
import {fittedLimbs} from './limbs';
import {fittedOrnaments} from './ornaments';
import {project,displaceCloth,type BackReference} from './project';

export function fitFromReference(a:CharacterAnalysis,cfg:GenerationConfig,portrait:Portrait|undefined,spec?:DetailSpec,hands:HandScans={},backRef?:BackReference){
  a={...a,bounds:{...a.bounds}};
  a.mask=recoverFabricMask(a);
  const f=measure(a,portrait,wardrobe(a,spec));
  const b=builder(a,f,cfg,spec);
  if(portrait)fittedHead(b,portrait);
  else {
    const x=f.headOffset,r=f.hair,chin=f.chin;
    b.tube('head_face',[[.009,.004,.004,x],[.035,r*.88,r*.94,x],[chin*.54,r,r,x],
      [chin*.8,r*.82,r*.93,x],[chin,.009,.012,x,.015]],b.skin,b.head,32,!!cfg.preserveFaceLikeness);
    b.tube('hair_scalp',[[0,.001,.001,x],[.018,r*.82,r*.87,x],[.043,r,r,x]],b.hair,b.head,32,false);
  }
  const depth=fittedRobe(b,a);
  // Increase throat depth only when the fitted jaw would overhang a
  // narrow neck. Keep the nape and the collarbone ring fixed.
  if(portrait){
    const neck=b.group.children.find(m=>m.name==='neck'&&m instanceof THREE.Mesh);
    if(neck instanceof THREE.Mesh){
      const p=neck.geometry.attributes.position;
      const chin=portrait.geometry.attributes.position;
      const extra=THREE.MathUtils.clamp(chin.getZ(152)-.024-.038,0,.026);
      if(extra>0){
        for(let i=0;i<p.count;i++){
          const front=smooth((p.getZ(i)+.032)/.055);
          const falloff=1-smooth((chin.getY(152)-p.getY(i)-.01)/.072);
          p.setZ(i,p.getZ(i)+extra*front*falloff);
        }
        neck.geometry.computeVertexNormals();
      }
    }
  }
  fittedLimbs(b,a,hands);
  fittedOrnaments(b);
  if(depth!==1)for(const obj of b.group.children){
    if(!(obj instanceof THREE.Mesh))continue;
    const p=obj.geometry.getAttribute('position');
    for(let i=0;i<p.count;i++){
      const y=p.getY(i);
      const t=smooth((y-.4)/.55)*(1-smooth((y-1.35)/.16));
      p.setZ(i,p.getZ(i)*(1+t*(depth-1)));
    }
    obj.geometry.computeVertexNormals();
  }
  sectionDepth(b);
  conformLayers(b);
  const gapRows=fitContours(b,a);
  drape(b);
  tailor(b);
  b.finish();
  for(const m of b.group.children)if(m instanceof THREE.Mesh)m.userData.layer=materialLayer(m.name);
  project(b.group,a,f,cfg.textureResolution??4096,cfg.detailRecovery!==false,spec?.details,spec?.clothField,backRef,spec?.clothParse);
  b.group.userData.autoLOD=cfg.generateLODs===true;
  allocate(b);
  displaceCloth(b.group,a,f,spec?.clothField);
  if(cfg.detailRecovery!==false)bindingOcclusion(b);
  validateGrip(b.group);
  if(b.group.userData.grip?.passed===false)
    a.warnings.push('Tư thế gập ngón vượt ngưỡng biến dạng. Kiểm tra clip Hand_Grip trước khi dùng.');
  const face=b.group.getObjectByName('head_face'),neck=b.group.children.find(m=>m.name==='neck'&&m instanceof THREE.Mesh);
  if(portrait&&face instanceof THREE.Mesh&&neck instanceof THREE.Mesh){
    const jaw=face.geometry.attributes.position,throat=neck.geometry.attributes.position;
    let front=-Infinity;
    for(let i=0;i<throat.count;i++){
      if(Math.abs(throat.getY(i)-jaw.getY(152))<.018)front=Math.max(front,throat.getZ(i));
    }
    if(Number.isFinite(front)){
      const clearanceMm=(jaw.getZ(152)-front)*1000;
      face.userData.jawProfile={clearanceMm,estimated:true};
      if(clearanceMm<12||clearanceMm>48)a.warnings.push('Kiểm tra khoảng cách cằm và cổ ở hai góc nghiêng.');
    }
  }
  bindLongRobe(b.group,cfg.enableClothSim===false?0:cfg.clothMotion??1);
  fitArmholes(b.group);
  secondaryMotion(b.group,cfg.enableClothSim===false?0:cfg.clothMotion??1);
  facialMotion(b.group);
  const {shift:_,silhouette:__,...measurements}=f;
  b.group.userData.fit={version:'6.5.14',usedBackRef:!!backRef,measurements,gapRows};
  return b.group;
}
