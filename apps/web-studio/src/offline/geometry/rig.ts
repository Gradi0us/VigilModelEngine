import * as THREE from 'three';
import type { Point } from './surfaces';

export type Influence = (x: number,y: number,z: number) => [string, string?, number?];
export const rigid = (bone: string): Influence => () => [bone];
export function blend(a: string,b: string,y0: number,y1: number): Influence {
  return (_x,y) => [a,b,THREE.MathUtils.smoothstep(y,y0,y1)];
}

interface RigFit {
  shoulder:number; elbow:number; wrist:number; forearmX:number; handX:number;
  head:number; footX:number; sash:number;
}
export function characterRig(group: THREE.Group, shoulder: number, fit?:RigFit) {
  const bones: THREE.Bone[] = [];
  const ids = new Map<string,number>();
  const points = new Map<string,THREE.Vector3>();
  function joint(id: string, point: Point, parent?: string) {
    const bone = new THREE.Bone();
    bone.name = id;
    const absolute = new THREE.Vector3(...point);
    bone.position.copy(absolute);
    if (parent) {
      bone.position.sub(points.get(parent)!);
      bones[ids.get(parent)!].add(bone);
    } else group.add(bone);
    ids.set(id,bones.length); bones.push(bone); points.set(id,absolute);
  }
  joint('hips',[0,.88,0]);
  joint('spine',[0,1.09,0],'hips');
  joint('chest',[0,1.32,0],'spine');
  joint('neck',[0,1.46,0],'chest');
  joint('head',[0,fit?.head??1.53,0],'neck');
  joint('hair_pony',[0,1.65,-.09],'head');
  joint('sash_tie',[0,fit?.sash??.99,.15],'hips');
  for (const sign of [-1,1]) {
    const s = sign < 0 ? 'R' : 'L';
    joint('upperarm_'+s,[sign*shoulder,fit?.shoulder??1.397,0],'chest');
    joint('forearm_'+s,[sign*(fit?.forearmX??shoulder+.055),fit?.elbow??1.14,.008],'upperarm_'+s);
    joint('hand_'+s,[sign*(fit?.handX??shoulder+.095),fit?.wrist??.92,.024],'forearm_'+s);
    joint('thigh_'+s,[sign*.091,.87,0],'hips');
    joint('calf_'+s,[sign*.10,.46,.012],'thigh_'+s);
    joint('foot_'+s,[sign*(fit?.footX??.11),.11,0],'calf_'+s);
    joint('cloth_skirt_'+s,[sign*.096,1.015,0],'hips');
    joint('cloth_hem_'+s,[sign*.125,.56,.02],'cloth_skirt_'+s);
  }
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  function add(name: string,g: THREE.BufferGeometry,mat: THREE.Material,weight: Influence) {
    const p = g.getAttribute('position'), indexes = new Uint16Array(p.count*4), weights = new Float32Array(p.count*4);
    for(let i=0;i<p.count;i++){
      const [a,b=a,mix=0] = weight(p.getX(i),p.getY(i),p.getZ(i));
      indexes[4*i]=ids.get(a)!; indexes[4*i+1]=ids.get(b)!;
      weights[4*i]=1-mix; weights[4*i+1]=mix;
    }
    g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(indexes,4));
    g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
    const mesh = new THREE.SkinnedMesh(g,mat);
    mesh.name=name;
    mesh.userData.partId=name;
    mesh.bind(skeleton,new THREE.Matrix4());
    mesh.castShadow=true; mesh.receiveShadow=true;
    group.add(mesh);
    return mesh;
  }
  function track(id:string, angles:number[], duration:number,axis=new THREE.Vector3(1,0,0)) {
    const values=angles.flatMap(angle=>new THREE.Quaternion().setFromAxisAngle(axis,angle).toArray());
    return new THREE.QuaternionKeyframeTrack(id+'.quaternion',angles.map((_,i)=>i*duration/(angles.length-1)),values);
  }
  const walk = [];
  for (const [side,sign] of [['L',1],['R',-1]] as const) {
    for (const [name,amplitude] of [['thigh',.28],['upperarm',-.16],['cloth_skirt',.14],['cloth_hem',.045]] as const) {
      const a=amplitude*sign;walk.push(track(name+'_'+side,[0,a,0,-a,0],1.4));
    }
    walk.push(track('calf_'+side,sign>0?[0,.04,.28,.14,0]:[0,.14,.28,.04,0],1.4));
  }
  group.animations=[
    new THREE.AnimationClip('Idle_Breathing',3.2,[track('chest',[0,.015,0,-.009,0],3.2),track('head',[0,-.009,0,.005,0],3.2)]),
    new THREE.AnimationClip('Walk_Cycle',1.4,walk),
  ];
  function positionJoint(id:string,point:THREE.Vector3){
    const bone=bones[ids.get(id)!];
    bone.position.copy(point).sub(points.get(bone.parent!.name)!);
    points.set(id,point);
  }
  function finish(){
    if(bones.length===skeleton.bones.length)return;
    group.updateMatrixWorld(true);
    const complete=new THREE.Skeleton(bones);
    for(const child of group.children)if(child instanceof THREE.SkinnedMesh)child.bind(complete,new THREE.Matrix4());
    const curl=bones.filter(b=>b.name.startsWith('digit_')).map(b=>{
      const angle=b.name.includes('thumb')?.32:b.name.endsWith('_1')?.94:.58;
      const axis=new THREE.Vector3().fromArray(b.userData.flexAxis??[1,0,0]).normalize();
      return track(b.name,[0,-.09,angle,angle,0],2.4,axis);
    });
    group.animations.push(new THREE.AnimationClip('Hand_Grip',2.4,curl));
  }
  return {add,skeleton,positionJoint,joint,finish};
}
