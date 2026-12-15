import * as THREE from 'three';
import {characterRig,rigid,type Influence} from '../geometry/rig';
import {clothPanel,ellipsoid,surface,type Point} from '../geometry/surfaces';
import type {CharacterAnalysis} from '../analysis';
import type {DetailSpec} from '../regalia';
import type {GenerationConfig} from '@vigil/model-schema';
import {clamp,smooth,type Fit} from './measure';

export const tau=2*Math.PI;
export type Section=[y:number,rx:number,rz:number,x?:number,z?:number];
export type Shape=(u:number,v:number)=>Point;
export function builder(a:CharacterAnalysis,f:Fit,cfg:GenerationConfig,spec?:DetailSpec){
  const group=new THREE.Group();
  group.name='Vigil_Character';
  const h=f.bodyHeight;
  const arm=f.shoulder-.022;
  const {add,positionJoint,joint,finish}=characterRig(group,h*arm,{
    shoulder:h*.809,elbow:h*(1-f.belt+.016),wrist:h*.525,
    forearmX:h*(f.elbow-.035),handX:h*(f.style.sleeve==='flared'?f.style.handX:f.cuff-.014),
    axis:h*f.offset,neck:h*(1-Math.max(f.chin+.054,.19)),head:h*(1-f.chin+.12*f.faceHeight),footX:h*(f.feet-.017),sash:h*(1-f.belt)
  },cfg.enableClothSim===false?0:cfg.clothMotion??1);
  const detail=clamp(Math.round((f.style.sleeve==='flared'?30:32)*Math.sqrt(Math.min(cfg.polyBudget||60000,120000)/60000)),17,52);
  const cloth=(name:string,color:string,roughness=.79,metalness=0)=>
    new THREE.MeshStandardMaterial({name,color,roughness,metalness,side:THREE.DoubleSide});
  const grids:{name:string;n:number;k:number;g:THREE.BufferGeometry;m:THREE.MeshStandardMaterial;bone:Influence}[]=[];
  const base=new THREE.Color(a.colors.cloth);
  const fabric=spec?.details.fabric;
  const ivory=cloth('Silk','#'+base.getHexString(),fabric==='satin'?.43:fabric==='leather'?.56:fabric==='metal'?.38:.79,fabric==='metal'?.38:0);
  const lining=cloth('Lining','#'+base.clone().multiplyScalar(.84).getHexString());
  const trim=cloth('Woven trim',spec?.details.trim==='sage'?'#83836b':a.colors.trim);
  const dark=cloth('Braided cord','#434433');
  const jade=cloth('Jade','#93ab91',.23);
  const metal=cloth('Filigree','#e4d5b5',.33,.54);
  const skin=cloth('Skin',a.colors.skin,.68);
  // Sample the middle of the cheeks instead of hair dominating the face box.
  const cheeks:number[][]=[[],[],[]];
  for(let j=-3;j<=3;j++)for(const sign of [-1,1]){
    const x=Math.round(f.axis+(f.headOffset+sign*f.faceHeight*.206)*a.bounds.h);
    const y=Math.round(a.bounds.y+(f.forehead+f.faceHeight*(.635+j*.023))*a.bounds.h);
    const i=(y*a.image.width+x)*4;
    if(a.image.data[i+3]>128&&a.image.data[i]>a.image.data[i+2]+5)for(let c=0;c<3;c++)cheeks[c].push(a.image.data[i+c]);
  }
  if(cheeks[0].length>6){
    const [r,g,b]=cheeks.map(v=>v.sort((a,b)=>a-b)[v.length>>1]/255);
    skin.color.setRGB(r,g,b,THREE.SRGBColorSpace);
  }
  const hair=cloth('Hair','#332827',.65);
  const xyz=([x,y,z]:Point):Point=>[x*h,(1-y)*h,z*h];
  const numberOf=(v:number)=>Math.max(3,Math.round(v));
  type Mat=THREE.MeshStandardMaterial;
  function piece(name:string,g:THREE.BufferGeometry,m:Mat,bone:Influence,project=true){
    const obj=add(name,g,m,bone);
    if(project)obj.userData.bake=true;
    return obj;
  }
  function sheet(name:string,n:number,k:number,fn:Shape,m:Mat,bone:Influence,thick=0,project=true){
    n=numberOf(n);k=numberOf(k);
    const at:Shape=(u,v)=>xyz(fn(u,1-v));
    const g=thick?clothPanel(n,k,at,thick*h):surface(n,k,at);
    grids.push({name,n,k,g,m,bone});
    if(thick)g.userData.exterior=2*n*k;
    return piece(name,g,m,bone,project);
  }
  function tube(name:string,rs:Section[],m:Mat,bone:Influence,n=detail,project=true,fold?:(a:number,v:number)=>number){
    const mesh=sheet(name,n,rs.length-1,(u,v)=>{
      const [y,rx,rz,x=0,z=0]=rs[Math.round(v*(rs.length-1))];
      const t=tau*(u-.5),r=fold?.(t,v)??0;
      return [x+(rx+r)*Math.sin(t),y,z+(rz+r)*Math.cos(t)];
    },m,bone,0,project);
    return mesh;
  }
  function oval(name:string,center:Point,size:Point,m:Mat,bone:Influence,n=12,project=true){
    return piece(name,ellipsoid(xyz(center),size.map(v=>v*h) as Point,n),m,bone,project);
  }
  function cord(name:string,path:Point[],radius:number,m:Mat,bone:Influence,project=false){
    const curve=new THREE.CatmullRomCurve3(path.map(p=>new THREE.Vector3(...xyz(p))));
    return piece(name,new THREE.TubeGeometry(curve,Math.max(8,path.length*4),radius*h,6,false),m,bone,project);
  }
  const chest:Influence=(_,y)=>['spine','chest',smooth((y-1.09)/.24)];
  const hips=rigid('hips'), head=rigid('head');
  return {positionJoint,joint,finish,grids,group,f,cfg,spec,h,detail,ivory,lining,trim,dark,jade,metal,skin,hair,xyz,
    piece,sheet,tube,oval,cord,chest,hips,head};
}
export type Builder=ReturnType<typeof builder>;
