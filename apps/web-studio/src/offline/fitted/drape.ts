import {restPanel} from './layers';
import * as THREE from 'three';
import {clamp,smooth} from './measure';
import type {Builder} from './builder';

// Quasi-static XPBD on the outer grid. Carry the same displacement to
// the inner wall so folds do not collapse the thickness of a panel.
export function drape(b:Builder){
  const simulate=b.cfg.enableClothSim!==false;
  const gap=clamp((b.cfg.panelGapMm??10)/1000,.005,.018);
  const d=b.spec?.details;
  const rigid=d?.fabric==='leather'||d?.fabric==='metal';
  const surfaces:THREE.Mesh[]=[];
  const ray=new THREE.Raycaster();
  const center=new THREE.Vector3(),dir=new THREE.Vector3();
  const stats:{name:string;contacts:number}[]=[];
  for(const {name,n,k,g} of b.grids){
    if(!/^(robe_inner_skirt|robe_apron|robe_lining_|outer_robe_panel_|jacket_tail|sleeve_drape_)/.test(name))continue;
    const obj=b.group.getObjectByName(name) as THREE.Mesh;
    if(name==='robe_inner_skirt'){surfaces.push(restPanel(obj));continue;}
    const outer=name.startsWith('outer_'),lining=name.startsWith('robe_lining');
    const overlay=outer||lining||name==='robe_apron';
    if(!simulate&&!overlay)continue;
    const p=g.attributes.position,w=n+1,N=w*(k+1);
    const underneath=surfaces.filter(m=>m.name==='robe_inner_skirt'||m.name==='robe_apron'||
      (outer&&m.name.endsWith(name.slice(-2))));
    const iterations=simulate?(overlay?24:12):1;
    const bend=rigid?.12:outer?.32:lining?.72:.55;
    const base=Array.from({length:N},(_,i)=>new THREE.Vector3().fromBufferAttribute(p,i));
    const pts=base.map(v=>v.clone()),mass=base.map((_,i)=>Math.min(1,(k-Math.floor(i/w))*.38));
    const constraints:{i:number;j:number;rest:number;alpha:number;lambda:number}[]=[];
    const link=(i:number,j:number,alpha:number)=>constraints.push({i,j,rest:base[i].distanceTo(base[j]),alpha,lambda:0});
    for(let i=0;i<N;i++){
      if(i%w)link(i,i-1,.012);
      if(i>=w)link(i,i-w,.012);
      if(i>=w&&i%w)link(i,i-w-1,.13);
      if(i%w>1)link(i,i-2,bend);
      if(i>=2*w)link(i,i-2*w,bend);
      if(!simulate)continue;
      const u=(i%w)/n,v=1-Math.floor(i/w)/k;
      const kind=name==='robe_apron'?d?.innerDrape:d?.outerDrape;
      const wave=kind==='flat'?.0006:rigid?.0012:.0034;
      pts[i].y-=.004*mass[i];
      pts[i].z+=wave*Math.sin(32*u+(kind==='diagonal'?8:1.6)*v)*mass[i];
    }
    const delta=new THREE.Vector3();
    let contacts=0;
    for(let iteration=0;iteration<iterations;iteration++){
      if(simulate)for(const c of constraints){
        const {i,j,rest,alpha}=c;
        delta.subVectors(pts[i],pts[j]);
        const length=delta.length();
        if(length<1e-7)continue;
        const inc=(rest-length-alpha*c.lambda)/(mass[i]+mass[j]+alpha);
        c.lambda+=inc;
        pts[i].addScaledVector(delta,mass[i]*inc/length);
        pts[j].addScaledVector(delta,-mass[j]*inc/length);
      }
      // Recheck after relaxation so bending cannot pull the cloth
      // back through the previous layer. Ease the gap out of the sash.
      if(!overlay||((iteration+1)%6!==0&&iteration!==iterations-1))continue;
      for(let i=0;i<N;i++){
        const q=pts[i],y=1-q.y/b.h;
        const fall=smooth((y-b.f.belt-.019)/.075);
        if(!fall||!mass[i])continue;
        center.set(b.f.shift(y)*b.h,q.y,0);dir.subVectors(q,center);
        const radius=dir.length();
        ray.set(center,dir.normalize());
        const last=ray.intersectObjects(underneath,false).at(-1);
        if(!last)continue;
        const v=1-Math.floor(i/w)/k;
        const u=(i%w)/n;
        const lip=1-smooth((name.endsWith('_R')?1-u:u)/.13);
        const space=fall*(.003+gap*(outer?1.38+.58*v+.6*lip:lining?.85+.28*v:.8));
        const shift=last.distance+space-radius;
        if(shift>0){
          q.addScaledVector(dir,Math.min(.026,shift));
          if(iteration===iterations-1)contacts++;
        }
      }
    }
    // Move the matching trim with the deformed edge of the lining.
    if(lining){
      const border=b.grids.find(grid=>grid.name==='robe_jade_border_'+name.slice(-1));
      if(border){
        const attr=border.g.attributes.position,cols=border.n+1;
        for(let i=0;i<attr.count;i++){
          const row=(Math.floor(i/cols)%(border.k+1))*k/border.k;
          const col=name.endsWith('_R')?n:0;
          const lo=Math.floor(row)*w+col,hi=Math.ceil(row)*w+col;
          delta.lerpVectors(pts[lo],pts[hi],row%1)
            .sub(new THREE.Vector3().lerpVectors(base[lo],base[hi],row%1));
          attr.setXYZ(i,attr.getX(i)+delta.x,attr.getY(i)+delta.y,attr.getZ(i)+delta.z);
        }
        border.g.computeVertexNormals();border.g.computeBoundingSphere();
      }
    }
    obj.userData.clothFit={iterations,contacts,gapMm:gap*1000,estimated:true};
    for(let i=0;i<N;i++){
      const change=delta.subVectors(pts[i],base[i]);
      for(let j=i;j<p.count;j+=N)p.setXYZ(j,p.getX(j)+change.x,p.getY(j)+change.y,p.getZ(j)+change.z);
    }
    g.computeVertexNormals();g.computeBoundingSphere();
    if(lining||name==='robe_apron')surfaces.push(restPanel(obj));
    stats.push({name,contacts});
  }
  b.group.userData.drape=stats;
}
