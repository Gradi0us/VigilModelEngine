import * as THREE from 'three';

// Surface nets on a local millimetre grid. Each crossing edge contributes
// one oriented quad shared by the four neighbouring cells.
export function skinSurface(field:(x:number,y:number,z:number)=>number,step:number,attempt=0):THREE.BufferGeometry{
  const nx=Math.ceil(130/step),ny=Math.ceil(211/step),nz=Math.ceil(114/step);
  const plane=nx*ny,values=new Float32Array(plane*nz),ids=new Int32Array(values.length).fill(-1);
  for(let z=0,i=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,i++)
    values[i]=field(x*step-72,y*step-30,z*step-73);
  const vertices:number[]=[],faces:number[]=[];
  const offsets=[0,1,nx,1+nx,plane,plane+1,plane+nx,plane+1+nx];
  const strides=[1,nx,plane];
  for(let z=0;z<nz-1;z++)for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){
    const i=x+nx*y+plane*z;
    let mask=0;
    for(let k=0;k<8;k++)if(values[i+offsets[k]]<0)mask|=1<<k;
    if(!mask||mask===255)continue;
    let px=0,py=0,pz=0,hits=0;
    for(let k=0;k<8;k++)for(let j=0;j<3;j++){
      if(k&(1<<j))continue;
      const a=values[i+offsets[k]],b=values[i+offsets[k]+strides[j]];
      if((a<0)===(b<0))continue;
      const t=a/(a-b);
      px+=(k&1)+(j===0?t:0);py+=((k>>1)&1)+(j===1?t:0);pz+=(k>>2)+(j===2?t:0);hits++;
    }
    const a=ids[i]=vertices.length/3;
    vertices.push((x+px/hits)*step-72,(y+py/hits)*step-30,(z+pz/hits)*step-73);
    for(let j=0;j<3;j++){
      if((values[i]<0)===(values[i+strides[j]]<0))continue;
      const u=strides[(j+1)%3],v=strides[(j+2)%3];
      const b=ids[i-u],c=ids[i-u-v],d=ids[i-v];
      if(b<0||c<0||d<0)throw Error('Hand outside reconstruction grid');
      if(values[i]<0)faces.push(a,b,c,a,c,d);else faces.push(a,d,c,a,c,b);
    }
  }
  // A saddle crossing a cell face can produce four triangles sharing
  // the same edge. Re-sample the level set instead of exporting that mesh.
  const incidence=new Map<number,number>();
  for(let i=0;i<faces.length;i++){
    const a=faces[i],b=faces[i%3===2?i-2:i+1];
    const key=Math.min(a,b)*1048576+Math.max(a,b);
    incidence.set(key,(incidence.get(key)??0)+1);
  }
  if([...incidence.values()].some(n=>n!==2)||vertices.length/3-incidence.size+faces.length/3!==2){
    if(attempt>=6)throw Error('Hand topology remains ambiguous');
    return skinSurface(field,step*.955,attempt+1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setIndex(faces);
  return g;
}
