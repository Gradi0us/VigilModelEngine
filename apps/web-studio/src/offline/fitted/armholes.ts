import * as T from 'three';

// Fit the inside half of each armhole after refinement. Projecting just
// penetrating vertices to the same X would collapse the folds at the armpit.
export function fitArmholes(group:T.Group){
  const meshes=group.children.filter((m):m is T.SkinnedMesh=>m instanceof T.SkinnedMesh);
  if(!group.getObjectByName('robe_inner_tunic'))return;
  const body=meshes.filter(m=>/^(jacket_back_|jacket_front_|body_torso|robe_inner_tunic|waist_sash)/.test(m.name));
  const smooth=T.MathUtils.smoothstep;
  for(const sign of [-1,1]){
    const side=sign>0?'L':'R',sleeve=meshes.find(m=>m.name==='sleeve_'+side);
    if(!sleeve||sleeve.userData.openSleeve)continue;
    const row=(y:number)=>T.MathUtils.clamp(Math.round(y*100),0,199);
    const edge=new Float32Array(200),inner=new Float32Array(200).fill(1),outer=new Float32Array(200);
    for(const m of [...body,sleeve]){
      const p=m.geometry.attributes.position;
      for(let i=0;i<p.count;i++){
        const x=sign*p.getX(i),y=row(p.getY(i));
        for(let j=Math.max(0,y-2);j<=Math.min(199,y+2);j++){
          if(m===sleeve){
            inner[j]=Math.min(inner[j],x);outer[j]=Math.max(outer[j],x);
          }else edge[j]=Math.max(edge[j],x);
        }
      }
    }
    // Preserve the outer silhouette as far as possible while retaining
    // a nonzero cross section. Leave the shoulder seam stitched to the yoke.
    const offsets=Array.from(edge,(radius,j)=>{
      const fit=smooth(j,93,107)*(1-smooth(j,139,147));
      return radius?Math.min(.09,Math.max(0,radius+.009-inner[j]))*fit:0;
    });
    const filtered=offsets.map((_,j)=>[ -2,-1,0,1,2 ].reduce((a,k)=>a+(offsets[j+k]??0)/5,0));
    for(const m of meshes.filter(m=>m===sleeve||m.name==='seam_cuff_sleeve_'+side)){
      const p=m.geometry.attributes.position;
      for(let i=0;i<p.count;i++){
        const x=p.getX(i)*sign,y=p.getY(i)*100,j=Math.floor(y);
        if(j<92||j>=148)continue;
        const shift=(k:number)=>{
          const u=T.MathUtils.clamp((x-inner[k])/Math.max(.01,outer[k]-inner[k]),0,1);
          return filtered[k]*(1-.71*u);
        };
        p.setX(i,sign*(x+T.MathUtils.lerp(shift(j),shift(j+1),y-j)));
      }
      m.geometry.computeVertexNormals();m.geometry.computeBoundingSphere();
      m.userData.armholeMm=Math.max(...filtered)*1000;
    }
  }
}
