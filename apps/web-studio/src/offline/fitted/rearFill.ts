import {Group,Mesh} from 'three';
import {gemmaEndpoint} from '../gemmaEndpoint';

// Centre u=0 on a half-circumference crop. A single observed texel locks
// its entire coverage cell, including the corresponding resampling footprint.
export async function fillSeam(group:Group){
  const m=group.getObjectByName('jacket_torso');
  if(!(m instanceof Mesh)||!m.userData.observedUV32||!m.material.map)return;
  const {data,width:w,height:h}=m.material.map.image;
  const locked=(x:number,y:number)=>m.userData.observedUV32[Math.floor(y*32/h)]&(1<<Math.floor(x*32/w));
  const input=new Uint8Array(512*512*4);
  let missing=0;
  for(let v=0;v<512;v++)for(let u=0;u<512;u++){
    const x=(w+Math.floor((u-256)*w/1024))%w,y=Math.floor(v*h/512);
    const i=4*(x+y*w),j=4*(u+v*512);
    input.set(data.subarray(i,i+3),j);
    if(Math.abs(u-256)<14&&!locked(x,y))missing++;
    else input[j+3]=255;
  }
  if(!missing)return;
  const res=await fetch(gemmaEndpoint+'rear-fill',{method:'POST',body:input,signal:AbortSignal.timeout(60000)});
  if(!res.ok)throw Error('LaMa unavailable');
  const out=new Uint8Array(await res.arrayBuffer());
  if(out.length!==512*512*3)throw Error('Invalid UV response');
  let changed=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=256+Math.round((x>w/2?x-w:x)*1024/w);
    if(Math.abs(u-256)>=14||locked(x,y))continue;
    const id=Math.floor(y*512/h)*512+u;
    if(input[4*id+3])continue;
    const i=4*(x+y*w),j=3*id;
    const delta=Math.max(...[0,1,2].map(c=>Math.abs(data[i+c]-out[j+c])));
    if(delta>65||delta===0)continue;
    const t=.8*(1-Math.abs(u-256)/14);
    for(let c=0;c<3;c++)data[i+c]=Math.round(data[i+c]*(1-t)+out[j+c]*t);
    changed++;
  }
  m.material.map.needsUpdate=true;
  m.userData.completion={...m.userData.completion,seam:{model:'LaMa',estimated:true,changed}};
}
