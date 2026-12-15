import {restPanel} from './layers';
import * as THREE from 'three';
import {type Builder} from './builder';
import {clamp,smooth} from './measure';

// Evaluate the underlying garment in rest space. Move entire cross-sections
// together so a cord or double-wall lapel retains its actual thickness.
export function conformLayers(b:Builder){
  const meshes=b.group.children.filter((n):n is THREE.Mesh=>n instanceof THREE.Mesh);
  const byName=new Map(meshes.map(n=>[n.name,n]));
  const surfaces:THREE.Mesh[]=[];
  for(const item of meshes){
    if(/^(neck$|body_torso|robe_inner_tunic|robe_yoke|shoulder_vest|jacket_front)/.test(item.name))
      surfaces.push(restPanel(item));
  }
  // Tuck the panels under the elliptical sash, including the back where
  // the reference image cannot tell us which layer is on top.
  const {f,h}=b;
  for(const m of meshes){
    if(!/^(robe_|outer_robe_panel_|jacket_front_|jacket_back_|body_torso|collar_)/.test(m.name))continue;
    const p=m.geometry.getAttribute('position');
    for(let i=0;i<p.count;i++){
      const dy=1-p.getY(i)/h-f.belt;
      const rear=p.getZ(i)<0&&!f.style.trousers;
      const blend=1-smooth((Math.abs(dy)-(rear?.027:.019))/(rear?.021:.025));
      if(!blend)continue;
      const cx=f.shift(f.belt)*h;
      const x=p.getX(i)-cx,z=p.getZ(i);
      const rx=f.waist+(rear?.002:.006)+.003*smooth((dy+.02)/.04);
      const rz=(rear?.057:.061)+.006*smooth((dy+.02)/.04);
      const radius=Math.hypot(x/(h*rx),z/(h*rz));
      if(radius<=1)continue;
      const scale=1-blend*(1-1/radius);
      p.setX(i,cx+x*scale);
      p.setZ(i,z*scale);
    }
    m.geometry.computeVertexNormals();
    m.geometry.computeBoundingSphere();
  }
  const ray=new THREE.Raycaster();
  ray.ray.direction.set(0,0,-1);
  function onSurface(x:number,y:number,fallback:number){
    ray.ray.origin.set(x,y,.55);
    const hit=ray.intersectObjects(surfaces,false)[0];
    return hit?hit.point.z:fallback;
  }
  function shapeBand(name:string,cols:number,rows:number,clearance:number,begin:number){
    const m=byName.get(name);
    if(!m)return;
    const p=m.geometry.getAttribute('position');
    const count=(cols+1)*(rows+1);
    const target:number[]=[];
    for(let i=0;i<count;i++){
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
      const v=1-Math.floor(i/(cols+1))/rows;
      const blend=smooth((v-begin)/.10)*smooth((1-y/h-f.chin-.055)/.026);
      const distance=onSurface(x,y,z-clearance)+clearance-z;
      const tuck=name.startsWith('collar_')?smooth((1-y/h-f.chin-.075)/.032):1;
      target.push(clamp(distance,-.024,.034)*blend*tuck);
    }
    for(let i=0;i<count;i++){
      const d=(target[i]*2+(target[i-cols-1]??target[i])+(target[i+cols+1]??target[i]))*.25;
      for(const id of [i,i+count])p.setZ(id,p.getZ(id)+d);
    }
    m.geometry.computeVertexNormals();
    m.geometry.computeBoundingSphere();
    surfaces.push(restPanel(m));
  }
  const clearance=clamp((b.cfg.panelGapMm??10)/10,.8,1.6)*(b.spec?.details.frontLayers==='double'?.011:b.spec?.details.frontLayers==='overlap'?.009:.0075);
  for(const side of ['L','R'])shapeBand('robe_trim_'+side,6,20,clearance,0);
  for(const side of ['R','L'])shapeBand('collar_'+side,6,36,clearance,.5);
  // Now include the actual throat. Keep the root tucked under the
  // collar and the lower end anchored to the pendant.
  const head=byName.get('head_face');
  if(head?.userData.continuousHead)surfaces.push(restPanel(head));
  for(const obj of meshes){
    if(!obj.name.startsWith('neck_cord_'))continue;
    const p=obj.geometry.getAttribute('position');
    const offsets:number[]=[];
    for(let j=0;j<p.count;j+=7){
      const center=new THREE.Vector3();
      for(let i=0;i<6;i++)center.add(new THREE.Vector3().fromBufferAttribute(p,j+i));
      center.divideScalar(6);
      const dz=onSurface(center.x,center.y,center.z-.003)+.004-center.z;
      const t=j/(p.count-7);
      offsets.push(clamp(dz,-.075,.07)*smooth(t/.14)*smooth((1-t)/.12));
    }
    for(let j=0;j<offsets.length;j++){
      const d=j===0||j===offsets.length-1?0:(offsets[j]*2+offsets[j-1]+offsets[j+1])*.25;
      for(let i=0;i<7;i++)p.setZ(j*7+i,p.getZ(j*7+i)+d);
    }
    obj.geometry.computeVertexNormals();
  }
}
