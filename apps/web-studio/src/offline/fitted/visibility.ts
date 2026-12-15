import * as THREE from 'three';
import {raster} from './project';

// Rest-pose visibility audit: depth-render 8 yaw views with mesh ids, find small
// isolated hand islands poking through sleeves (rear view) and inner lining
// poking through outer fabric, nudge only fabric toward the camera, verify, or
// roll back. Skin and face meshes are never modified.
const N=256,VIEWS=8,REAR=4,FRONT=0;
const HAND=/^body_hand/,SLEEVE=/^sleeve_/,INNER=/^(robe_inner_|.*lining)/;
const OUTER=/^(robe_|outer_robe|jacket_|sleeve_|collar_|shoulder_vest|waist_sash)/;
const SKIN=/^(body_|head_)/;
type View={id:Int16Array,z:Float32Array,d:THREE.Vector3,r:THREE.Vector3};
type Island={kind:'hand'|'lining',view:number,px:number[],fabric:number[]};
type Frame={c:THREE.Vector3,s:number};

function render(meshes:THREE.Mesh[],yaw:number,f:Frame):View{
  const d=new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw)),r=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
  const id=new Int16Array(N*N).fill(-1),z=new Float32Array(N*N).fill(-Infinity),p=new THREE.Vector3();
  meshes.forEach((m,k)=>{
    const g=m.geometry as THREE.BufferGeometry,pos=g.attributes.position,n=pos.count;
    const sx=new Float32Array(n),sy=new Float32Array(n),sz=new Float32Array(n);
    for(let i=0;i<n;i++){
      p.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld).sub(f.c);
      sx[i]=N/2+p.dot(r)*f.s;sy[i]=N/2-p.y*f.s;sz[i]=p.dot(d);
    }
    const idx=g.index,t=idx?idx.count:n;
    for(let i=0;i+2<t;i+=3){
      const a=idx?idx.getX(i):i,b=idx?idx.getX(i+1):i+1,c=idx?idx.getX(i+2):i+2;
      raster(N,N,sx[a],sy[a],sx[b],sy[b],sx[c],sy[c],(x,y,u,v,w)=>{
        const q=y*N+x,dz=u*sz[a]+v*sz[b]+w*sz[c];
        if(dz>z[q]){z[q]=dz;id[q]=k;}
      });
    }
  });
  return {id,z,d,r};
}

function islands(v:View,view:number,meshes:THREE.Mesh[],kind:'hand'|'lining'):Island[]{
  const skin=kind==='hand'?HAND:INNER,cover=kind==='hand'?SLEEVE:OUTER;
  const is=(q:number)=>v.id[q]>=0&&skin.test(meshes[v.id[q]].name);
  const seen=new Uint8Array(N*N),out:Island[]=[];let total=0;
  for(let q=0;q<N*N;q++)if(is(q))total++;
  for(let q0=0;q0<N*N;q0++){
    if(seen[q0]||!is(q0))continue;
    const px:number[]=[],stack=[q0],fabric=new Set<number>();let border=0,good=0,open=false;seen[q0]=1;
    while(stack.length){
      const q=stack.pop()!,x=q%N,y=(q-x)/N;px.push(q);
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx=x+dx,ny=y+dy;
        if(nx<0||ny<0||nx>=N||ny>=N){open=true;continue;}
        const n=ny*N+nx;
        if(is(n)){if(!seen[n]){seen[n]=1;stack.push(n);}continue;}
        border++;
        if(v.id[n]<0){open=true;continue;}
        const nm=meshes[v.id[n]].name;
        if(cover.test(nm)&&!INNER.test(nm)){good++;fabric.add(v.id[n]);}
      }
    }
    // Small, enclosed by covering fabric, not touching background (exposed hems/cuffs stay).
    const small=px.length>=3&&px.length<=N*N*.002&&(kind==='lining'||px.length<.3*total);
    if(small&&!open&&border>0&&good/border>=.85)out.push({kind,view,px,fabric:[...fabric]});
  }
  return out;
}

function audit(meshes:THREE.Mesh[],f:Frame){
  const views=Array.from({length:VIEWS},(_,i)=>render(meshes,i*Math.PI*2/VIEWS,f));
  const found:Island[]=islands(views[REAR],REAR,meshes,'hand');
  views.forEach((v,i)=>found.push(...islands(v,i,meshes,'lining')));
  return {views,found};
}

function adjacency(g:THREE.BufferGeometry){
  const n=g.attributes.position.count,adj:number[][]=Array.from({length:n},()=>[]),idx=g.index;
  if(!idx)return adj;
  for(let i=0;i+2<idx.count;i+=3){
    const t=[idx.getX(i),idx.getX(i+1),idx.getX(i+2)];
    for(let k=0;k<3;k++){adj[t[k]].push(t[(k+1)%3]);adj[t[(k+1)%3]].push(t[k]);}
  }
  return adj;
}

function repair(meshes:THREE.Mesh[],v:View,isl:Island,f:Frame,cap:number,offs:Map<number,Float32Array>){
  let x0=N,x1=0,y0=N,y1=0,zMax=-Infinity;
  for(const q of isl.px){const x=q%N,y=(q-x)/N;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);zMax=Math.max(zMax,v.z[q]);}
  const p=new THREE.Vector3();let moved=0;
  for(const k of isl.fabric){
    const m=meshes[k];if(SKIN.test(m.name))continue;
    const g=m.geometry as THREE.BufferGeometry,pos=g.attributes.position;
    const off=offs.get(k)??new Float32Array(pos.count);offs.set(k,off);
    const adj=adjacency(g),seed:number[]=[];
    for(let i=0;i<pos.count;i++){
      p.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld).sub(f.c);
      const sx=N/2+p.dot(v.r)*f.s,sy=N/2-p.y*f.s,need=zMax-p.dot(v.d)+1.5/f.s;
      if(sx>=x0-2&&sx<=x1+2&&sy>=y0-2&&sy<=y1+2&&need>0&&need<cap+1.6/f.s){off[i]=Math.max(off[i],Math.min(need,cap));seed.push(i);}
    }
    // Two-ring falloff keeps the nudge smooth across adjacent fabric vertices.
    let ring=seed,scale=.5;
    for(let r=0;r<2;r++,scale*=.5){
      const next:number[]=[];
      for(const i of ring)for(const j of adj[i]){const o=off[i]*scale;if(o>off[j]){off[j]=o;next.push(j);}}
      ring=next;
    }
    moved+=seed.length;
    const dir=v.d.clone(),inv=new THREE.Matrix4().copy(m.matrixWorld).invert();
    for(let i=0;i<pos.count;i++)if(off[i]>0){
      p.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld).addScaledVector(dir,off[i]).applyMatrix4(inv);
      pos.setXYZ(i,p.x,p.y,p.z);off[i]=0;
    }
    pos.needsUpdate=true;
  }
  return moved;
}

function handTopology(m:THREE.Mesh){
  const g=m.geometry as THREE.BufferGeometry,n=g.attributes.position.count,par=Int32Array.from({length:n},(_,i)=>i);
  const find=(a:number):number=>{while(par[a]!==a)a=par[a]=par[par[a]];return a;};
  for(const row of adjacency(g).entries())for(const j of row[1])par[find(row[0])]=find(j);
  const size=new Map<number,number>();for(let i=0;i<n;i++){const r=find(i);size.set(r,(size.get(r)??0)+1);}
  const parts=[...size.values()].sort((a,b)=>b-a);
  // A stray component above 5% of the hand's vertices suggests a detached finger.
  return {mesh:m.name,components:parts.length,disconnected:parts.slice(1).some(s=>s>.05*n)};
}

export function auditViews(group:THREE.Group):void{
  group.updateMatrixWorld(true);
  const meshes:THREE.Mesh[]=[];
  group.traverse(o=>{if(o instanceof THREE.Mesh&&(o.geometry as THREE.BufferGeometry)?.attributes?.position)meshes.push(o);});
  const box=new THREE.Box3().setFromObject(group),sphere=box.getBoundingSphere(new THREE.Sphere());
  if(!meshes.length||!(sphere.radius>0)){group.userData.visibilityAudit={skipped:'empty'};return;}
  const f:Frame={c:sphere.center,s:.95*N/2/sphere.radius},cap=.004*(box.max.y-box.min.y);
  const before=audit(meshes,f),count=(l:Island[],k:string)=>l.filter(i=>i.kind===k).length;
  const decisions:string[]=[],backup=new Map<THREE.Mesh,Float32Array>(),offs=new Map<number,Float32Array>();
  let moved=0;
  for(const isl of before.found.slice(0,12)){
    for(const k of isl.fabric){const m=meshes[k];if(!backup.has(m)&&!SKIN.test(m.name))backup.set(m,(m.geometry.attributes.position.array as Float32Array).slice());}
    const n=repair(meshes,before.views[isl.view],isl,f,cap,offs);moved+=n;
    decisions.push(`${isl.kind}@view${isl.view}:${isl.px.length}px→${n}v`);
  }
  let after=before,rolledBack=false,silhouetteDelta=0;
  if(moved){
    // Several cameras can see the same breakthrough. Bound their combined
    // correction relative to the original position, not the last proposal.
    for(const [m,orig] of backup){
      const p=m.geometry.attributes.position.array;
      for(let i=0;i<p.length;i+=3){
        const dx=p[i]-orig[i],dy=p[i+1]-orig[i+1],dz=p[i+2]-orig[i+2];
        const length=Math.hypot(dx,dy,dz);
        if(length<=cap)continue;
        const scale=cap/length;
        p[i]=orig[i]+dx*scale;p[i+1]=orig[i+1]+dy*scale;p[i+2]=orig[i+2]+dz*scale;
      }
    }
    after=audit(meshes,f);
    const a=before.views[FRONT].id,b=after.views[FRONT].id;
    for(let q=0;q<N*N;q++)if((a[q]<0)!==(b[q]<0))silhouetteDelta++;
    const excessive=[...backup].some(([m,orig])=>{
      const p=m.geometry.attributes.position.array;
      for(let i=0;i<p.length;i+=3)if(Math.hypot(p[i]-orig[i],p[i+1]-orig[i+1],p[i+2]-orig[i+2])>cap+.00001)return true;
      return false;
    });
    if(excessive||after.found.length>=before.found.length||silhouetteDelta>0||count(after.found,'hand')>count(before.found,'hand')){
      for(const [m,arr] of backup){(m.geometry.attributes.position.array as Float32Array).set(arr);m.geometry.attributes.position.needsUpdate=true;}
      decisions.push(excessive?'rollback:displacement':after.found.length>=before.found.length?'rollback:no-improvement':'rollback:front-silhouette');
      rolledBack=true;after=before;
    }else for(const m of backup.keys()){m.geometry.computeVertexNormals();m.geometry.computeBoundingSphere();m.geometry.computeBoundingBox();}
  }
  group.userData.visibilityAudit={
    resolution:N,views:VIEWS,
    before:{handIslands:count(before.found,'hand'),liningIslands:count(before.found,'lining')},
    after:{handIslands:count(after.found,'hand'),liningIslands:count(after.found,'lining')},
    verticesMoved:rolledBack?0:moved,rolledBack,frontSilhouetteDeltaPx:silhouetteDelta,decisions,
    hands:meshes.filter(m=>HAND.test(m.name)).map(handTopology),
  };
}
