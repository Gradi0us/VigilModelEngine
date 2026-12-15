import * as THREE from 'three';
import type { CharacterAnalysis } from './analysis';

type Landmark = {x:number; y:number; z:number};
interface Scan {
  points: Landmark[];
  indices: number[];
  rim: number[];
  pixels: ImageData;
  closeUp:boolean;
  restored?:boolean;
  sourceHeight:number;
  span: number;
  left: number;
  top: number;
}

export async function scanPortrait(file:File, url:string, analysis?:CharacterAnalysis) {
  const worker = new Worker(url);
  try {
    return await new Promise<Scan>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Face scan timed out')),45000);
      worker.onerror=e=>{clearTimeout(timer);reject(new Error(e.message));};
      worker.onmessage=({data})=>{
        clearTimeout(timer);
        if(data.error) reject(new Error(data.error));
        else resolve(data);
      };
      worker.postMessage({file,box:analysis?.faceBounds,width:analysis?.image.width,height:analysis?.image.height});
    });
  } finally { worker.terminate(); }
}

export function portraitMesh(scan:Scan) {
  const {points:p,pixels,indices,rim}=scan;
  const roll=Math.atan2(p[263].y-p[33].y,p[263].x-p[33].x);
  const cos=Math.cos(roll),sin=Math.sin(roll);
  const scale=.18/((p[152].y-p[10].y)*cos-(p[152].x-p[10].x)*sin);
  const cx=(p[234].x+p[454].x)*.5, cy=p[152].y;
  // Preserve the observed image plane. Only depth uses a weak perspective estimate.
  const points=p.slice(0,468).map(({x,y,z})=>new THREE.Vector3(
    ((x-cx)*cos+(y-p[168].y)*sin)*scale,
    1.5+((cy-y)*cos+(x-p[152].x)*sin)*scale,
    .074-z*scale*.9));

  const triangles=indices.slice();
  const uv=p.slice(0,468).flatMap(({x,y})=>[x,y]);
  // These are the three open loops in the pinned MediaPipe tessellation.
  // Close the eyes around the measured iris centres and the mouth around the lip midpoint.
  function fill(loop:number[], center:Landmark, bulge:number) {
    const mid=new THREE.Vector3();
    for(const id of loop) mid.add(points[id]);
    mid.divideScalar(loop.length);
    mid.z+=bulge;
    const index=points.push(mid)-1;
    // Keep projection continuous even when the subject is looking to one side.
    const dx=loop.reduce((s,i)=>s+p[i].x,0)/loop.length;
    const dy=loop.reduce((s,i)=>s+p[i].y,0)/loop.length;
    const x=THREE.MathUtils.lerp(dx,center.x,.35),y=THREE.MathUtils.lerp(dy,center.y,.35);
    mid.x+=((x-dx)*cos+(y-dy)*sin)*scale;
    mid.y+=((x-dx)*sin-(y-dy)*cos)*scale;
    uv.push(x,y);
    loop.forEach((id,i)=>triangles.push(loop[(i+1)%loop.length],id,index));
  }
  fill([249,390,373,374,380,381,382,362,398,384,385,386,387,388,466,263],p[473],.002);
  fill([153,145,144,163,7,33,246,161,160,159,158,157,173,133,155,154],p[468],.002);
  fill([402,317,14,87,178,88,95,78,191,80,81,82,13,312,311,310,415,308,324,318],
    {x:(p[13].x+p[14].x)/2,y:(p[13].y+p[14].y)/2,z:0},0);
  // For oblique portraits, orient the temple axis horizontally and use the
  // visible half to infer occluded topology. Leave frontal asymmetry intact.
  const axis=points[454].clone().sub(points[234]);
  const yaw=Math.atan2(axis.z,axis.x);
  const mirrored=Math.abs(yaw)>.24;
  if(mirrored){
    // Reflection pairs from the canonical MediaPipe face (Apache-2.0),
    // nearest vertex to (-x,y,z). The tessellation itself isn't symmetric.
    const pair=[
      0,1,2,248,4,5,6,249,8,9,10,11,12,13,14,15,16,17,18,19,250,251,252,253,
      254,255,256,257,258,259,260,261,262,263,264,265,266,267,268,269,270,271,272,273,274,275,276,277,
      278,279,280,281,282,283,284,285,286,287,288,289,290,291,292,293,294,295,296,297,298,299,300,301,
      302,303,304,305,306,307,308,309,310,311,312,313,314,315,316,317,318,319,320,321,322,323,94,324,
      325,326,327,328,329,330,331,332,333,334,335,336,337,338,339,340,341,342,343,344,345,346,347,348,
      349,350,351,352,353,354,355,356,357,358,359,360,361,362,363,364,365,366,367,368,369,370,371,372,
      373,374,375,376,377,378,379,151,152,380,381,382,383,384,385,386,387,388,389,390,164,391,392,393,
      168,394,395,396,397,398,399,175,400,401,402,403,404,405,406,407,408,409,410,411,412,413,414,415,
      416,417,418,195,419,197,420,199,200,421,422,423,424,425,426,427,428,429,430,431,432,433,434,435,
      436,437,438,439,440,441,442,443,444,445,446,447,448,449,450,451,452,453,454,455,456,457,458,459,
      460,461,462,463,464,465,466,467,3,7,20,21,22,23,24,25,26,27,28,29,30,31,32,33,
      34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,
      58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,
      82,83,84,85,86,87,88,89,90,91,92,93,95,96,97,98,99,100,101,102,103,104,105,106,
      107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,
      131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150,153,154,155,156,
      157,158,159,160,161,162,163,165,166,167,169,170,171,172,173,174,176,177,178,179,180,181,182,183,
      184,185,186,187,188,189,190,191,192,193,194,196,198,201,202,203,204,205,206,207,208,209,210,211,
      212,213,214,215,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,
      236,237,238,239,240,241,242,243,244,245,246,247,
      469,468,470
    ];
    const pivot=points[234].clone().lerp(points[454],.5);
    const rotation=new THREE.Matrix4().makeRotationY(yaw);
    points.forEach(q=>{
      q.sub(pivot).applyMatrix4(rotation);
      q.y+=pivot.y;
      q.z+=.012;
    });
    for(const [id,other] of pair.entries()){
      if(id===other){points[id].x=0;continue;}
      if(id>other) continue;
      // A rotated nose may place both nostrils on one side of the temple
      // midpoint. Recenter matched pairs, never classify by absolute x.
      const a=points[id], b=points[other];
      const half=(a.x-b.x)*.5;
      a.x=half;
      b.x=-half;
      a.y=b.y=(a.y+b.y)*.5;
      a.z=b.z=(a.z+b.z)*.5;
      const [far,near]=half*yaw<0?[id,other]:[other,id];
      uv[far*2]=uv[near*2];
      uv[far*2+1]=uv[near*2+1];
    }
  }
  const skull=THREE.MathUtils.clamp((points[454].x-points[234].x)*.5,.062,.091);
  // Regularise depth only. Preserve each landmark's projected location.
  const neighbours=points.map(()=>new Set<number>());
  triangles.forEach((id,i)=>{
    const next=triangles[i-i%3+(i+1)%3];
    neighbours[id].add(next);
    neighbours[next].add(id);
  });
  const detail=THREE.MathUtils.smoothstep(Math.abs(p[454].x-p[234].x)*scan.span,30,95);
  const features=new Set([1,2,4,5,6,13,14,17,19,33,61,98,133,145,159,263,291,327,362,374,386]);
  for(let pass=0;pass<3;pass++){
    const depth=points.map(q=>q.z);
    neighbours.forEach((ids,i)=>{
      if(!ids.size || rim.includes(i)) return;
      let sum=0;
      ids.forEach(id=>sum+=depth[id]);
      points[i].z=THREE.MathUtils.lerp(depth[i],sum/ids.size,.48-detail*(features.has(i)?.34:.12));
    });
  }
  // The measured face oval meets the skull at the chin tip. Correct both
  // surfaces before splitting them, keeping every source XY and UV intact.
  const chin=points[152], lip=points[17];
  const gain=THREE.MathUtils.clamp(lip.z-chin.z-.003,0,.026);
  const chinY=chin.y, chinX=chin.x;
  for(const q of points){
    const t=THREE.MathUtils.smoothstep(q.y-chinY,0,Math.max(.022,lip.y-chinY));
    const central=1-THREE.MathUtils.smoothstep(Math.abs(q.x-chinX)/skull,.20,.96);
    q.z+=central*(gain*(1-t)+.002*Math.sin(t*Math.PI*2)*(1-t));
  }
  const geometry=new THREE.BufferGeometry().setFromPoints(points);
  geometry.setIndex(triangles);
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  // Bounded local contrast avoids bright halos around dark features.
  const n=pixels.width, texels=new Uint8Array(pixels.data.buffer).slice();
  const radius=scan.restored?1:Math.max(1,Math.round(n/scan.span));
  for(let y=radius;y<n-radius;y++) for(let x=radius;x<n-radius;x++){
    const j=(y*n+x)*4, dr=4*radius;
    for(let c=j;c<j+3;c++){
      const d=pixels.data;
      const blur=(d[c-dr]+d[c+dr]+d[c-dr*n]+d[c+dr*n])*.25;
      texels[c]=THREE.MathUtils.clamp(d[c]+THREE.MathUtils.clamp((d[c]-blur)*.88,-20,20),0,255);
    }
  }
  const map=new THREE.DataTexture(texels,n,n);
  map.colorSpace=THREE.SRGBColorSpace;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  const material=new THREE.MeshStandardMaterial({name:'Portrait',map,roughness:.86,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.45,side:THREE.DoubleSide});
  // Continue the measured contour towards the occiput. Do not project eyes onto the back.
  const back:THREE.Vector3[]=[], faces:number[]=[];
  const count=rim.length;
  for(let j=0;j<12;j++){
    const t=j/12, angle=t*Math.PI/2;
    for(let i=0;i<count;i++){
      const a=points[rim[i]], k=j*count+i, next=j*count+(i+1)%count;
      const y=a.y-1.6;
      back.push(new THREE.Vector3(a.x*Math.cos(angle)*(1+.12*Math.sin(2*angle)),
        1.6+y*Math.cos(angle)+.035*Math.sin(2*angle)*Math.max(0,y/.08),
        a.z*(1-Math.sin(angle))-.092*Math.sin(angle)));
      if(j<11) faces.push(k,next,k+count,next,next+count,k+count);
      else faces.push(k,next,12*count);
    }
  }
  back.push(new THREE.Vector3(0,1.6,-.092));
  const rear=new THREE.BufferGeometry().setFromPoints(back);
  rear.setIndex(faces);
  rear.computeVertexNormals();
  // Smooth the jaw seam while retaining separate UVs for unseen surfaces.
  const normals=geometry.getAttribute('normal'), backNormals=rear.getAttribute('normal');
  const colors=new Float32Array(back.length*3);
  rim.forEach((id,i)=>{
    const normal=new THREE.Vector3().fromBufferAttribute(normals,id)
      .add(new THREE.Vector3().fromBufferAttribute(backNormals,i)).normalize();
    normals.setXYZ(id,normal.x,normal.y,normal.z);
    backNormals.setXYZ(i,normal.x,normal.y,normal.z);
    const x=THREE.MathUtils.clamp(Math.floor(n*uv[2*id]),0,n-1);
    const y=THREE.MathUtils.clamp(Math.floor(n*uv[2*id+1]),0,n-1);
    const k=4*(y*n+x);
    const edge=new THREE.Color().setRGB(texels[k]/255,texels[k+1]/255,texels[k+2]/255,THREE.SRGBColorSpace);
    for(let row=0;row<12;row++)edge.toArray(colors,3*(i+row*count));
  });
  rear.setAttribute('color',new THREE.BufferAttribute(colors,3));
  const widthPx=Math.round((p[454].x-p[234].x)*scan.span);
  const heightPx=Math.round((p[152].y-p[10].y)*scan.span);
  const hairline=[...rim.slice(28),...rim.slice(0,9)].map(i=>points[i]);
  const source={y:(scan.top+scan.span*p[10].y)/scan.sourceHeight,h:(p[152].y-p[10].y)*scan.span/scan.sourceHeight};
  return {geometry,rear,material,skull,hairline,rimCount:count,source,info:{restored:!!scan.restored,mirrored,source:scan.closeUp?'portrait':'front',method:'face-landmarker',landmarks:p.length,widthPx,heightPx}};
}
