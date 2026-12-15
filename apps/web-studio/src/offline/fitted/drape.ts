import {restPanel} from './layers';
import * as THREE from 'three';
import type {Builder} from './builder';

// Quasi-static XPBD on the outer grid. Carry the same displacement to
// the inner wall so folds do not collapse the thickness of a panel.
export function drape(b:Builder){
  if(b.cfg.enableClothSim===false)return;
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
    const p=g.attributes.position,w=n+1,N=w*(k+1);
    const base=Array.from({length:N},(_,i)=>new THREE.Vector3().fromBufferAttribute(p,i));
    const pts=base.map(v=>v.clone()),mass=base.map((_,i)=>Math.min(1,(k-Math.floor(i/w))*.38));
    const constraints:{i:number;j:number;rest:number;alpha:number;lambda:number}[]=[];
    const link=(i:number,j:number,alpha:number)=>constraints.push({i,j,rest:base[i].distanceTo(base[j]),alpha,lambda:0});
    for(let i=0;i<N;i++){
      if(i%w)link(i,i-1,.012);
      if(i>=w)link(i,i-w,.012);
      if(i>=w&&i%w)link(i,i-w-1,.13);
      if(i%w>1)link(i,i-2,rigid?.12:.55);
      if(i>=2*w)link(i,i-2*w,rigid?.12:.55);
      const u=(i%w)/n,v=1-Math.floor(i/w)/k;
      const kind=name==='robe_apron'?d?.innerDrape:d?.outerDrape;
      const wave=kind==='flat'?.0006:rigid?.0012:.0034;
      pts[i].y-=.004*mass[i];
      pts[i].z+=wave*Math.sin(32*u+(kind==='diagonal'?8:1.6)*v)*mass[i];
    }
    const delta=new THREE.Vector3();
    for(let iteration=0;iteration<12;iteration++){
      for(const c of constraints){
        const {i,j,rest,alpha}=c;
        delta.subVectors(pts[i],pts[j]);
        const length=delta.length();
        if(length<1e-7)continue;
        const inc=(rest-length-alpha*c.lambda)/(mass[i]+mass[j]+alpha);
        c.lambda+=inc;
        pts[i].addScaledVector(delta,mass[i]*inc/length);
        pts[j].addScaledVector(delta,-mass[j]*inc/length);
      }
    }
    let contacts=0;
    if(/^robe_|^outer_/.test(name)){
      for(let i=0;i<N;i++){
        const q=pts[i],y=1-q.y/b.h;
        if(y<b.f.belt+.03)continue;
        center.set(b.f.shift(y)*b.h,q.y,0);dir.subVectors(q,center);
        const radius=dir.length();
        ray.set(center,dir.normalize());
        // The apron is a separate front overlap. Only test against the
        // underskirt and the matching lining, never the opposite flap.
        const hit=ray.intersectObjects(surfaces.filter(m=>m.name==='robe_inner_skirt'||
          (name.startsWith('outer_')&&m.name.endsWith(name.slice(-2)))),false);
        const last=hit.at(-1);
        if(last&&last.distance+.004>radius){
          q.addScaledVector(dir,Math.min(.009,last.distance+.004-radius));contacts++;
        }
      }
    }
    for(let i=0;i<N;i++){
      const change=delta.subVectors(pts[i],base[i]);
      for(let j=i;j<p.count;j+=N)p.setXYZ(j,p.getX(j)+change.x,p.getY(j)+change.y,p.getZ(j)+change.z);
    }
    g.computeVertexNormals();g.computeBoundingSphere();
    if(name.startsWith('robe_lining_'))surfaces.push(restPanel(obj));
    stats.push({name,contacts});
  }
  b.group.userData.drape=stats;
}
