import * as THREE from 'three';
import type { DetailSpec } from './regalia';
import type { CharacterAnalysis } from './analysis';

// Extract tonal variation from a strip of fabric below the belt. Apply it in
// garment UV space to avoid projecting the belt and pendant onto hidden panels.
export function addTextiles(group: THREE.Group, analysis: CharacterAnalysis, spec?: DetailSpec) {
  const { bounds, image, mask }=analysis;
  const center=analysis.faceBounds.x + analysis.faceBounds.w/2;
  function luminance(u:number,v:number) {
    const x=Math.round(center+(u-.5)*bounds.w*.175);
    const y=Math.round(bounds.y+bounds.h*(.48+.385*v));
    const index=y*image.width+x;
    if(x<0||x>=image.width||!mask[index]) return 0;
    return (image.data[4*index]+2*image.data[4*index+1]+image.data[4*index+2])/4;
  }
  const width=spec?768:256, height=spec?1024:512;
  const maps=new Map<boolean,THREE.DataTexture>();
  function fabric(border:boolean) {
    const cached=maps.get(border);
    if(cached) return cached;
    const data=new Uint8Array(width*height*4);
    for(let row=0;row<height;row++){
      const v=1-row/(height-1);
      for(let col=0;col<width;col++){
        const u=col/(width-1);
        const t=.5-.49*Math.cos(2*Math.PI*u);
        const value=luminance(t,v);
        const variation=value ? Math.max(-38,Math.min(15,value-luminance(.5,v))) : 0;
        const thread=3*Math.cos(col*2.2)+2*Math.sin(row*2.6);
        const piping=border && Math.abs(Math.abs(u-.5)-.39)<.024;
        let stitch=0;
        if(spec?.details.embroidery==='floral'){
          // Alternating rosettes with curving stems woven into the panel UV chart.
          const py=v*12+.09*Math.cos(u*38), px=u*(border?1:14)+.5*(Math.floor(py)%2);
          const x=(px%1)-.5, y=(py%1)-.5;
          const angle=Math.atan2(y,x);
          const r=Math.hypot(x,y);
          const petal=.22+.076*Math.cos(6*angle+Math.sin(py));
          const edge=Math.min(Math.abs(r-petal),Math.abs(r-.074),
            Math.abs(r-.34-.035*Math.sin(6*angle)));
          const leaf=Math.abs(Math.abs(x)-.38-.064*Math.sin(6.28*y));
          stitch=(edge<.018||leaf<.012)?-18:r<petal?7:0;
        }
        const rgb=Math.round(237+variation*(spec?.details?.embroidery ? .28 : 1)+thread+stitch);
        data.set(piping?[248,220,155,255]:[Math.min(255,rgb+Math.max(0,-stitch*.26)),Math.min(255,rgb),Math.min(255,rgb),255],4*(row*width+col));
      }
    }
    const texture=new THREE.DataTexture(data,width,height);
    texture.colorSpace=THREE.SRGBColorSpace;
    texture.minFilter=THREE.LinearMipmapLinearFilter;
    texture.magFilter=THREE.LinearFilter;
    texture.generateMipmaps=true;
    texture.needsUpdate=true;
    maps.set(border,texture);
    return texture;
  }
  group.traverse(node=>{
    if(!(node instanceof THREE.Mesh)||!(node.material instanceof THREE.MeshStandardMaterial)) return;
    if(!/^(robe_|collar_|outer_robe_|sleeve_|shoulder_|waist_sash)/.test(node.name)) return;
    const border=/^(robe_trim_|collar_|robe_jade_border_)/.test(node.name);
    node.material=node.material.clone();
    node.material.map=fabric(border);
  });
}
