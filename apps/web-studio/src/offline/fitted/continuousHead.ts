import * as T from 'three';
import type {Builder} from './builder';
import {clamp,mix,smooth,type Portrait} from './measure';
import {paintSkin} from './paintSkin';
import {raster} from './project';

// Reproject the scan on a local XY chart. The outer annulus carries only
// skin colour, so the same vertices can continue across the jaw into the neck.
function chart(scan:Portrait,skin:T.Color){
  const g=scan.geometry,p=g.attributes.position,src=g.attributes.uv;
  const map=scan.material.map as T.DataTexture;
  const {width:w,height:h}=map.image;
  const data=map.image.data as Uint8Array;
  const size=clamp(Math.max(w,h),768,1536);
  const mid=new T.Vector2((p.getX(234)+p.getX(454))/2,(p.getY(10)+p.getY(152))/2);
  let radius=0;
  for(const i of scan.rim)radius=Math.max(radius,Math.hypot(p.getX(i)-mid.x,p.getY(i)-mid.y));
  const uv:number[]=[];
  for(let i=0;i<p.count;i++){
    uv.push(.5+.40*(p.getX(i)-mid.x)/radius,.5-.40*(p.getY(i)-mid.y)/radius);
  }
  const pixels=new Uint8Array(size*size*4),dist=new Uint16Array(size*size);
  const idx=g.index!;
  for(let j=0;j<idx.count;j+=3){
    const a=idx.getX(j),b=idx.getX(j+1),c=idx.getX(j+2);
    const x=(i:number)=>uv[2*i]*size-.5,y=(i:number)=>uv[2*i+1]*size-.5;
    raster(size,size,x(a),y(a),x(b),y(b),x(c),y(c),(u,v,A,B,C)=>{
      const fx=clamp((A*src.getX(a)+B*src.getX(b)+C*src.getX(c))*w-.5,0,w-1.001);
      const fy=clamp((A*src.getY(a)+B*src.getY(b)+C*src.getY(c))*h-.5,0,h-1.001);
      const i=v*size+u,k=4*(Math.floor(fy)*w+Math.floor(fx));
      const dx=fx%1,dy=fy%1;
      for(let ch=0;ch<3;ch++){
        const t=k+ch;
        pixels[4*i+ch]=Math.round(mix(mix(data[t],data[t+4],dx),mix(data[t+4*w],data[t+4*w+4],dx),dy));
      }
      dist[i]=size;
    });
  }
  // Match the transition to both cheek interiors in the actual face chart.
  // Sample away from hair, lips and the eye sockets, rejecting extreme values.
  const sample:number[][]=[[],[],[]];
  for(const id of [50,101,205,280,330,425]){
    const x=Math.floor(uv[id*2]*size),y=Math.floor(uv[id*2+1]*size);
    for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
      const i=(y+dy)*size+x+dx;
      if(!dist[i]||pixels[i*4]<22||pixels[i*4]>249)continue;
      for(let k=0;k<3;k++)sample[k].push(pixels[i*4+k]);
    }
  }
  const tone=skin.clone().convertLinearToSRGB().toArray();
  if(sample[0].length>60){
    for(let k=0;k<3;k++){
      const values=sample[k].sort((a,b)=>a-b);
      tone[k]=values[values.length>>1]/255;
    }
    skin.setRGB(tone[0],tone[1],tone[2],T.SRGBColorSpace);
  }
  paintSkin(pixels,dist,uv,size,tone);
  map.image={data:pixels,width:size,height:size};
  map.needsUpdate=true;
  return uv;
}

type HeadBuilder=Pick<Builder,'skin'|'h'|'piece'>&{f:Pick<Builder['f'],'chin'|'headOffset'|'offset'|'faceHeight'>};
export function continuousHead(b:HeadBuilder,scan:Portrait){
  const {geometry:g,rim}=scan,{f,h}=b,p=g.attributes.position;
  const uv=chart(scan,b.skin.color);
  const points=Array.from(p.array),faces=Array.from(g.index!.array);
  const jaw=p.getY(152),height=p.getY(10)-jaw,cx=f.headOffset*h;
  // Sections from crown through temples to the underside of the chin,
  // expressed in face heights. The final rings blend into the clavicles.
  const guides=[
    [[0,1.09,.08],[.32,1,.04],[.403,.74,-.06],[.387,.48,-.095],[.32,.21,-.04],[.17,.065,.15],[0,.012,.24]],
    [[0,1.05,-.34],[.30,.95,-.32],[.398,.69,-.32],[.385,.43,-.26],[.29,.17,-.14],[.173,.061,.025],[0,.035,.152]],
    [[0,.73,-.60],[.24,.65,-.55],[.37,.48,-.48],[.335,.27,-.31],[.256,.105,-.16],[.16,.014,.012],[0,.009,.115]],
    [[0,.29,-.53],[.16,.25,-.49],[.27,.17,-.38],[.275,.095,-.18],[.22,.016,-.066],[.142,-.052,.044],[0,-.065,.098]]
  ];
  const rows=24,first=p.count;
  for(let i=0;i<rim.length;i++){
    const id=rim[i],a=i*2*Math.PI/rim.length;
    const side=i<=rim.length/2?1:-1;
    const k=Math.min(i,rim.length-i)*12/rim.length;
    const line=[new T.Vector3().fromBufferAttribute(p,id)];
    for(const section of guides){
      const j=Math.min(5,Math.floor(k)),v=section[j].map((n,d)=>mix(n,section[j+1][d],k-j));
      line.push(new T.Vector3(cx+side*height*v[0],jaw+height*v[1],height*v[2]));
    }
    const base=Math.max(f.chin+.054,.19);
    const throat=Math.min(.026,Math.max(.017,f.faceHeight*.255));
    for(const [t,rx,rz,z,blend] of [
      [f.chin+.016,throat,.025,-.004,0],
      [mix(f.chin,base,.64),.027,.031,-.003,.66],
      [base,.031,.039,.002,1],[base+.022,.039,.042,.003,1]
    ])line.push(new T.Vector3(h*(mix(f.headOffset,f.offset,blend)+rx*Math.sin(a)),h*(1-t),h*(z-rz*Math.cos(a))));
    const curve=new T.CatmullRomCurve3(line);
    const dir=new T.Vector2(uv[id*2]-.5,uv[id*2+1]-.5).normalize();
    for(let j=1;j<=rows;j++){
      const v=curve.getPoint(j/rows);
      // Preserve dark hairline under the scalp by keeping the temple inside it.
      const temple=smooth((v.y-jaw-height*.41)/(height*.22));
      v.x=cx+(v.x-cx)*(1-.06*temple);
      points.push(v.x,v.y,v.z);
      const radius=.43+.055*j/rows;
      uv.push(.5+radius*dir.x,.5+radius*dir.y);
    }
    const next=(i+1)%rim.length;
    for(let j=0;j<rows;j++){
      const r=first+i*rows+j,s=first+next*rows+j;
      const prev=j?r-1:id,other=j?s-1:rim[next];
      faces.push(prev,other,r,other,s,r);
    }
  }
  // Relax the transition across the scan boundary in 3D. Keep the
  // eye, lip and nasal landmarks fixed and leave the collar anchored.
  const ring=new Set(rim);
  const links=Array.from({length:points.length/3},()=>new Set<number>());
  faces.forEach((v,i)=>{
    const w=faces[i-i%3+(i+1)%3];
    links[v].add(w);links[w].add(v);
  });
  for(let pass=0;pass<6;pass++){
    const old=points.slice();
    links.forEach((near,i)=>{
      const outer=i>=first;
      if(old[3*i+1]>jaw+.57*height)return;
      if(!outer&&!ring.has(i)&&old[3*i+1]>jaw+.17*height)return;
      if(outer&&(i-first)%rows===rows-1)return;
      const avg=new T.Vector3(),q=new T.Vector3().fromArray(old,i*3);
      let sum=0;
      for(const j of near){
        const v=new T.Vector3().fromArray(old,j*3);
        const w=1/Math.max(height*.012,v.distanceTo(q));
        avg.addScaledVector(v,w);sum+=w;
      }
      if(sum)q.lerp(avg.divideScalar(sum),outer||ring.has(i)?.48:.18).toArray(points,3*i);
    });
    // The section diagonals bias the chin laterally during relaxation.
    // Preserve its sagittal plane while allowing vertical/depth smoothing.
    points[152*3]=cx;
  }
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(faces);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh=b.piece('head_face',g,scan.material,(_,y)=>['neck','head',smooth((y-jaw+.049*h)/(.047*h))],false);
  mesh.userData.continuousHead={rim,neckRing:rim.length,albedo:'landmark-paint-v1'};
  mesh.userData.scan=scan.info;
  return mesh;
}
