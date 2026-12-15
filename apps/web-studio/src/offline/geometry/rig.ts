import {movementClips} from './motion';
import * as THREE from 'three';
import type { Point } from './surfaces';

export type Influence = (x: number,y: number,z: number) => [string, string?, number?];
export const rigid = (bone: string): Influence => () => [bone];
export function blend(a: string,b: string,y0: number,y1: number): Influence {
  return (_x,y) => [a,b,THREE.MathUtils.smoothstep(y,y0,y1)];
}

interface RigFit {
  shoulder:number; elbow:number; wrist:number; forearmX:number; handX:number;
  axis?:number; neck?:number; head:number; footX:number; sash:number;
}
export function characterRig(group: THREE.Group, shoulder: number, fit?:RigFit,sway=1) {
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
  joint('neck',[fit?.axis??0,fit?.neck??1.46,0],'chest');
  joint('head',[fit?.axis??0,fit?.head??1.53,0],'neck');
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
  group.animations=[
    new THREE.AnimationClip('Idle_Breathing',3.2,[track('chest',[0,.015,0,-.009,0],3.2),track('head',[0,-.009,0,.005,0],3.2)]),
    ...movementClips(sway),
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
    // Hanging sleeve extensions pivot at the cuff. Counter the arm chain
    // in local space so the free ends keep hanging even during a climb.
    for(const bone of bones.filter(b=>b.name.startsWith('drape_'))){
      const side=bone.name.slice(-1);
      for(const clip of group.animations){
        const chain=['hips','spine','chest','upperarm_'+side,'forearm_'+side]
          .map(n=>clip.tracks.find(t=>t.name===n+'.quaternion'));
        if(!chain.every(Boolean))continue;
        const times=chain[0]!.times,values:number[]=[];
        for(let i=0;i<times.length;i++){
          const q=new THREE.Quaternion();
          for(const t of chain)q.multiply(new THREE.Quaternion().fromArray(t!.values,4*i));
          const swing=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),
            .15*sway*Math.sin(2*Math.PI*times[i]/clip.duration+(side==='L'?0:Math.PI)));
          values.push(...q.invert().multiply(swing).toArray());
        }
        clip.tracks.push(new THREE.QuaternionKeyframeTrack(bone.name+'.quaternion',Array.from(times),values));
      }
    }
    // Clavicle elevation and slight protraction when reaching overhead.
    for(const clip of group.animations){
      for(const s of ['L','R']){
        const arm=bones[ids.get('upperarm_'+s)!];
        const rot=clip.tracks.find(t=>t.name===arm.name+'.quaternion');
        if(!rot)continue;
        const times=Array.from(rot.times);
        const positions=times.flatMap((_,i)=>{
          const q=new THREE.Quaternion().fromArray(rot.values,i*4);
          const axis=new THREE.Vector3(0,-1,0).applyQuaternion(q);
          const lift=THREE.MathUtils.smoothstep(axis.y,-.65,.9);
          return [arm.position.x*(1-.045*lift),arm.position.y+.028*lift,arm.position.z+.017*axis.z];
        });
        clip.tracks.push(new THREE.VectorKeyframeTrack(arm.name+'.position',times,positions));
        const effort=clip.name==='Run_Cycle'?.46:clip.name==='Climb_Cycle'?.52:.15;
        for(const finger of bones.filter(b=>b.name.startsWith('digit_'+s+'_'))){
          const axis=new THREE.Vector3().fromArray(finger.userData.flexAxis??[1,0,0]).normalize();
          const amplitude=effort*(finger.name.includes('thumb')?.32:finger.name.endsWith('_1')?.88:.6);
          const values=times.flatMap(t=>new THREE.Quaternion().setFromAxisAngle(axis,amplitude*
            (1+.31*Math.sin(2*Math.PI*t/clip.duration+(s==='L'?0:Math.PI)))).toArray());
          clip.tracks.push(new THREE.QuaternionKeyframeTrack(finger.name+'.quaternion',times,values));
        }
      }
    }
    const curl=bones.filter(b=>b.name.startsWith('digit_')).map(b=>{
      const angle=b.name.includes('thumb')?.32:b.name.endsWith('_1')?.94:.58;
      const axis=new THREE.Vector3().fromArray(b.userData.flexAxis??[1,0,0]).normalize();
      return track(b.name,[0,-.09,angle,angle,0],2.4,axis);
    });
    group.animations.push(new THREE.AnimationClip('Hand_Grip',2.4,curl));
  }
  return {add,skeleton,positionJoint,joint,finish};
}
