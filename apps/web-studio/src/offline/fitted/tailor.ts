import * as THREE from 'three';
import type {Builder} from './builder';

// Sample the finished garment instead of estimating its outline a second time.
export function tailor(b:Builder){
  const d=b.spec?.details;
  const raised=d?.edge==='embroidered',border=d?.hemEdge==='pattern'||d?.hemEdge==='border';
  const thread=b.ivory.clone();
  thread.name='Folded binding';
  thread.color.lerp(b.trim.color,.22);
  const braid=thread.clone();
  braid.name='Raised thread';
  braid.color.lerp(b.metal.color,.52);
  braid.roughness=.48;
  const high=b.cfg.polyBudget>=90000;
  for(const {name,n,k,g,bone,m} of b.grids){
    const p=g.getAttribute('position');
    function stitch(kind:string,column:boolean,index:number,r:number,mat=thread){
      const path:THREE.Vector3[]=[];
      for(let j=0;j<=(column?k:n);j++){
        const i=column?j*(n+1)+index:index*(n+1)+j;
        const pt=new THREE.Vector3().fromBufferAttribute(p,i);
        if(!j||pt.distanceToSquared(path[path.length-1])>1e-10)path.push(pt);
      }
      if(path.length<2)return;
      const curve=new THREE.CatmullRomCurve3(path);
      const segments=Math.max(8,Math.round((path.length-1)*(high?1.38:.78)));
      const seam=new THREE.TubeGeometry(curve,segments,r,high?6:4,false);
      b.piece('seam_'+kind+'_'+name,seam,mat,bone,false);
    }
    const start=name.endsWith('_L')?0:n;
    if(/^(collar_|robe_trim_|jacket_front_)/.test(name)){
      stitch('fold',true,start,d?.edge==='bound'?.0023:.0016,m===b.trim?m:thread);
      if(raised)stitch('thread',true,start===0?1:n-1,.00085,braid);
    }
    if(/^(outer_robe_panel_|robe_lining_|robe_apron|jacket_tail)/.test(name)){
      stitch('hem',false,0,border?.0024:.0017,border?braid:m);
      if(!name.startsWith('jacket_tail'))stitch('opening',true,start,.0018,m);
      if(name==='robe_apron')stitch('return',true,0,.0018,m);
      if(border&&high)stitch('border',false,1,.001,braid);
    }
    if(name==='jacket_back_L')stitch('spine',true,n,.0019);
    if(name==='jacket_torso'){
      // A UV seam on the back is not evidence of a raised piping strip.
      const opening=b.group.getObjectByName(name)?.userData.opening;
      if(opening)for(const [side,col] of opening.entries())
        stitch('placket_'+side,true,col,.0013,raised?braid:m);
    }
    if(name==='jacket_stand_collar')stitch('neck',false,k,.0011,m);
    if(/^sleeve_[LR]$|^inner_cuff_|^bracer_/.test(name))stitch('cuff',false,0,.002,raised?braid:thread);
    if(/^boot_/.test(name)){
      stitch('welt',false,0,.0022,b.lining);
      if(d?.shoe==='tallBoot')stitch('top',false,k,.002,m);
    }
    if(high&&/^(jacket_front_|robe_trim_)/.test(name)&&n>3){
      // Inset piping follows the same panel weights as the raised edge.
      stitch('inset',true,start===0?2:n-2,.00065,m);
    }
    if(name==='waist_sash')for(const j of [0,k])stitch('belt'+j,false,j,.0016,m);
  }
}
