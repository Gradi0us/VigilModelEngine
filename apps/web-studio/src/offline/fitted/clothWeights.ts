import * as THREE from 'three';

// Carry the lower robe with the moving legs. Blend across the centre instead
// of assigning the two halves to opposite knees at a single seam.
export function bindLongRobe(group:THREE.Group){
  if(!group.getObjectByName('robe_inner_skirt'))return;
  for(const m of group.children){
    if(!(m instanceof THREE.SkinnedMesh))continue;
    // Raised stitching must deform with the panel underneath it.
    const panel=m.name.replace(/^seam_(hem|opening|return|border)_/,'');
    if(!/^(robe_inner_skirt|robe_apron|outer_robe_panel_|robe_lining_|robe_jade_border_)/.test(panel))continue;
    const ids=Object.fromEntries(m.skeleton.bones.map((b,i)=>[b.name,i]));
    const {position:p,skinWeight:w,skinIndex:j}=m.geometry.attributes;
    const smooth=THREE.MathUtils.smoothstep;
    const lag=panel.startsWith('outer_')?.24:/^robe_(lining|jade_border)/.test(panel)?.18:.1;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i);
      const left=smooth(x,-.065,.065),bend=smooth(y,.38,.55);
      const anchor=smooth(y,.76,1);
      const side=x>0?'L':'R';
      // Keep up to four influences. The crotch and knee transitions do not overlap.
      if(anchor>0){
        j.setXYZW(i,ids.hips,ids.thigh_L,ids.thigh_R,0);
        w.setXYZW(i,anchor,left*(1-anchor),(1-left)*(1-anchor),0);
      }else if(left>0&&left<1&&bend>0&&bend<1){
        j.setXYZW(i,ids.thigh_L,ids.thigh_R,ids.calf_L,ids.calf_R);
        w.setXYZW(i,left*bend,(1-left)*bend,left*(1-bend),(1-left)*(1-bend));
      }else{
        const trail=lag*(1-smooth(y,.32,.76))*smooth(Math.abs(x),.065,.13);
        const a=left>0&&left<1;
        const joint=bend===1?'thigh_':'calf_';
        const mix=a?left:bend;
        j.setXYZW(i,ids[a?joint+'L':'thigh_'+side],ids[a?joint+'R':'calf_'+side],
          ids['cloth_hem_'+side],ids['cloth_skirt_'+side]);
        w.setXYZW(i,mix*(1-trail),(1-mix)*(1-trail),trail*(1-bend),trail*bend);
      }
    }
  }
}
