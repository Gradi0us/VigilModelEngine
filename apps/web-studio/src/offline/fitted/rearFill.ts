import {Group,Mesh,type BufferGeometry,type MeshStandardMaterial} from 'three';
import {gemmaEndpoint} from '../gemmaEndpoint';

// Centre u=0 on a half-circumference crop. A single observed texel locks
// its entire coverage cell, including the corresponding resampling footprint.
export async function fillSeam(group:Group){
  for(const name of ['jacket_torso','jacket_back_L','jacket_back_R','jacket_tail']){
    const m=group.getObjectByName(name);
    if(m instanceof Mesh)await complete(m,name.startsWith('jacket_back_'));
  }
}

async function complete(m:Mesh<BufferGeometry,MeshStandardMaterial>,panel:boolean){
  if(!(m instanceof Mesh)||!m.userData.observedUV32||!m.material.map)return;
  const {data,width:w,height:h}=m.material.map.image;
  const locked=(x:number,y:number)=>m.userData.observedUV32[Math.floor(y*32/h)]&(1<<Math.floor(x*32/w));
  const input=new Uint8Array(512*512*4);
  const width=panel||m.userData.completion?.textureSource?36:14;
  let missing=0;
  for(let v=0;v<512;v++)for(let u=0;u<512;u++){
    const x=panel?Math.floor(u*w/512):(w+Math.floor((u-256)*w/1024))%w,y=Math.floor(v*h/512);
    const i=4*(x+y*w),j=4*(u+v*512);
    input.set(data.subarray(i,i+3),j);
    if(Math.abs(u-256)<width&&!locked(x,y))missing++;
    else input[j+3]=255;
  }
  if(!missing)return;
  // 409 = LaMa busy: bounded retry under one 60s total deadline. 503 and others fail fast.
  const signal=AbortSignal.timeout(60000);
  let res!:Response;
  for(const delay of [0,500,1000,2000,4000,8000]){
    if(delay)await new Promise<void>((resolve,reject)=>{
      signal.throwIfAborted();
      const abort=()=>{clearTimeout(id);reject(signal.reason);};
      const id=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},delay);
      signal.addEventListener('abort',abort,{once:true});
    });
    res=await fetch(gemmaEndpoint+'rear-fill',{method:'POST',body:input,signal});
    if(res.status!==409)break;
    await res.body?.cancel();
  }
  if(!res.ok)throw Error('LaMa unavailable');
  const out=new Uint8Array(await res.arrayBuffer());
  if(out.length!==512*512*3)throw Error('Invalid UV response');
  let changed=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=panel?Math.floor(x*512/w):256+Math.round((x>w/2?x-w:x)*1024/w);
    if(Math.abs(u-256)>=width||locked(x,y))continue;
    const id=Math.floor(y*512/h)*512+u;
    if(input[4*id+3])continue;
    const i=4*(x+y*w),j=3*id;
    const delta=Math.max(...[0,1,2].map(c=>Math.abs(data[i+c]-out[j+c])));
    if(delta>65||delta===0)continue;
    const t=.8*(1-Math.abs(u-256)/width);
    for(let c=0;c<3;c++)data[i+c]=Math.round(data[i+c]*(1-t)+out[j+c]*t);
    changed++;
  }
  m.material.map.needsUpdate=true;
  m.userData.completion={...m.userData.completion,seam:{model:res.headers.get('X-Vigil-Fill')==='MI-GAN'?'MI-GAN':'LaMa',estimated:true,changed}};
}
