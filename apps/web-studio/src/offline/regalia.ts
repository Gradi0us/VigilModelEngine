import * as THREE from 'three';
import {line, surface, type Point} from './geometry/surfaces';
import {blend, rigid, type characterRig} from './geometry/rig';

import type {DetailTexture} from './restore';
export interface DetailSpec {
  clothParse?:{classes:string;width:number;height:number;model:string;counts:number[]};
  clothField?:{box:number[];width:number;height:number;data:string;relief?:string;stance?:number};
  garmentGraph?:{
    version:number;
    decisions:Partial<Record<'closure'|'sleeveBalance'|'waistTie'|'pendantSide',{value:string;confidence:number;reason:string}>>;
    conflicts:string[];
  };
  sleeveEvidence?:{shortHem?:number;value?:string;support?:number};
  regionAtlas?:{width:number;height:number;regions:Record<string,{material:string;depth:number|null;confidence:number;source:string;box:number[]|null;maskPng?:string|null}>};
  vigilModel?:{models:string[];cached:boolean;applied:boolean;skip?:string};
  portrait?:DetailTexture;
  matte?:import('./cutout').PersonMatte;
  engine:string; sha256:string; weights:string;
  details:Partial<Record<'hair'|'necklace'|'headpiece'|'sleeves'|'cuffs'|'belt'|'hanging'|'skirt'|'embroidery'|'trim'|'fabric'|'frontLayers'|'edge'|'folds'|'hemEdge'|'shoe'|'toe'|'leftPose'|'leftCover'|'rightPose'|'rightCover'|'silhouette'|'build'|'faceForm'|'eyeLeft'|'eyeRight'|'bridge'|'mouth'|'jaw'|'hairline'|'locks'|'fall'|'neckline'|'shoulderShape'|'leftGather'|'rightGather'|'armHem'|'legHem'|'motif'|'repeatAxis'|'evidence'|'marking'|'rearFabric'|'drapeWeight'|'innerDrape'|'outerDrape'|'ornament',string>>;
}
type Add=ReturnType<typeof characterRig>['add'];

export function addRegalia(add:Add, spec:DetailSpec, shoulder:number, waist:number,
                           fabric:THREE.Material, trim:THREE.Material) {
  const d=spec.details;
  const metal=new THREE.MeshStandardMaterial({name:'Pale gilt',color:0xe5d5a4,metalness:.68,roughness:.32});
  const jade=new THREE.MeshStandardMaterial({name:'Celadon',color:0x85b9a3,roughness:.21});
  const silk=new THREE.MeshStandardMaterial({name:'Braided silk',color:0xf4e7c9,roughness:.58});
  const cord=new THREE.MeshStandardMaterial({name:'Silk cord',color:0x455748,roughness:.7});
  const chest=blend('spine','chest',1.12,1.35), hips=rigid('hips'), head=rigid('head');
  const circle=Math.PI*2;
  const bead=(id:string,p:Point,r:number,m:THREE.Material,w=head,stretch=1)=>
    add(id,new THREE.SphereGeometry(r,12,8).scale(1,stretch,1).translate(...p),m,w);
  const ring=(id:string,p:Point,r:number,t:number,m:THREE.Material,w=head)=>
    add(id,new THREE.TorusGeometry(r,t,8,28).translate(...p),m,w);
  if(d.headpiece==='crown'||d.headpiece==='both'){
    // Raised scallops and an inset gem sit over the knot, not painted on the scalp.
    for(const side of [-1,1]){
      add('crown_arc_'+side,line([[0,1.772,.019],[side*.014,1.756,.02],[side*.033,1.746,.015],
        [side*.046,1.756,.003],[side*.038,1.737,.012],[0,1.736,.026]],.0025),metal,head);
      ring('crown_scroll_'+side,[side*.019,1.746,.023],.008,.0018,metal);
    }
    bead('crown_stone',[0,1.75,.024],.008,jade,head,1.4);
    ring('crown_setting',[0,1.75,.024],.011,.002,metal);
  }
  if(d.necklace && d.necklace!=='none'){
    for(const side of [-1,1]){
      add('neck_cord_'+side,line([[side*.059,1.459,.033],[side*.062,1.411,.09],
        [side*.044,1.354,.126],[side*.025,1.31,.144],[0,1.266,.15]],.0023),cord,chest);
      bead('cord_bead_'+side,[side*.017,1.296,.148],.0044,metal,chest);
    }
    ring('neck_jade',[0,1.248,.153],.016,.0046,jade,chest);
    ring('neck_setting',[0,1.248,.153],.021,.0014,metal,chest);
    bead('neck_pearl',[0,1.248,.154],.006,silk,chest);
    if(d.necklace==='drop') bead('neck_drop',[0,1.217,.154],.0057,jade,chest,1.9);
  }
  for(const side of [-1,1]){
    const s=side===1?'L':'R';
    if(d.cuffs==='wrapped'){
      const anchor=rigid('forearm_'+s);
      add('wrist_wrap_'+s,surface(120,5,(u,v)=>{
        const a=8*circle*u, r=.035+.009*u+.002*Math.sin(v*Math.PI);
        return [side*(shoulder+.095)+r*Math.sin(a),.915+.082*u+.012*v,.023+(r+.002)*Math.cos(a)];
      }),fabric,anchor);
    }
    if(d.belt==='knotted'){
      add('waist_loop_'+s,line([[.012,1.015,.151],[side*.06,1.037,.147],
        [side*.079,1.028,.139],[side*.058,1.011,.152],[.012,1.015,.159]],.0043),silk,hips);
      add('sash_cord_'+s,line([[.011,1.016,.158],[side*.056,1.008,.143],
        [side*waist*.84,1.031,.098],[side*(waist+.018),1.048,.009]],.0036),silk,hips);
    }
    if(d.hanging==='both'||d.hanging===(side>0?'viewer_right':'viewer_left')){
      const tie=rigid('sash_tie');
      const x=side*.084;
      add('beaded_string_'+s,line([[.013,1.018,.154],[x,.974,.16],[x,.857,.17],[x,.786,.183]],.002),cord,tie);
      for(let j=0;j<4;j++)bead('sash_bead_'+s+j,[x,.956-j*.018,.164],.006,j%2?metal:jade,tie);
      ring('sash_disc_'+s,[x,.866,.174],.022,.005,jade,tie);
      ring('sash_rim_'+s,[x,.866,.174],.028,.0016,metal,tie);
      bead('sash_drop_'+s,[x,.819,.18],.009,jade,tie,1.5);
      for(let j=0;j<7;j++){
        const shift=(j-3)*.0034;
        add('tassel_'+s+j,line([[x,.803,.182],[x+shift,.769,.184],[x+shift+.005,.652+.004*(j%3),.19]],.00165),j%3?trim:silk,tie);
      }
    }
  }
}
