import * as THREE from 'three';
import type {Builder} from './builder';
import {clamp,median,smooth} from './measure';

// In rest space, cloth and the body share the same sagittal deformation.
// Never inflate an unsupported width measured through both arms.
export function sectionDepth(b:Builder){
  const {style}=b.f;
  if(!style.trousers)return;
  // Detached, exposed forearms and no belt indicate a lighter top.
  // Keep the depth prior of a fitted shirt rather than a padded jacket.
  if(!b.f.beltEvidence&&b.group.children.filter(m=>m.name.startsWith('body_forearm_')).length===2)return;
  const widths=style.torso.slice(5,29).filter(w=>w>0);
  const width=median(widths,b.f.shoulder*.76);
  const extra=clamp((width-.066)*.38,.003,.018);
  for(const mesh of b.group.children){
    if(!(mesh instanceof THREE.Mesh)||! /^(jacket_|body_torso|waist_sash|trouser_)/.test(mesh.name))continue;
    const p=mesh.geometry.attributes.position;
    for(let i=0;i<p.count;i++){
      const t=1-p.getY(i)/b.h,z=p.getZ(i);
      const end=smooth((.64-t)/.15)*smooth((t-.152)/.085);
      const fullness=z<0?.92:1.07;
      p.setZ(i,z*(1+extra/.061*fullness*end));
    }
    mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingSphere();
    mesh.userData.section={source:widths.length?'torso':'shoulder',depthEstimated:true,extraMm:extra*b.h*1000};
  }
}

export function materialLayer(name:string){
  if(/^(seam_|sash_binding|robe_trim_|collar_)/.test(name))return 'binding';
  if(/^(jacket_|outer_robe|sleeve_|waist_sash)/.test(name))return 'outer';
  if(/^robe_lining_/.test(name))return 'lining';
  if(name==='robe_apron')return 'apron';
  if(/^(robe_|trouser_|bracer_)/.test(name))return 'inner';
  if(/^(body_|neck$|head_)/.test(name))return 'skin';
  if(/^(hair_|temple)/.test(name))return 'hair';
  return 'accessory';
}

// Raycasting static panels before binding needs no per-triangle CPU skinning.
export function restPanel(m:THREE.Mesh){
  const panel=new THREE.Mesh(m.geometry,m.material);
  panel.name=m.name;
  return panel;
}
