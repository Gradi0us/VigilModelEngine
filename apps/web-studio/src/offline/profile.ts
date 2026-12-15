import {gemmaEndpoint} from './gemmaEndpoint';
import type {DetailSpec} from './regalia';

const profiles=new WeakMap<File,Promise<DetailSpec>>();
export async function profileFor(file:File,previous?:File){
  if(!previous){
    const existing=profiles.get(file);
    if(existing)return existing;
  }
  const request=(async()=>{
    let spec;
    if(previous){
      if(previous.size>512*1024) throw Error('Gemma JSON > 512 KB');
      spec=JSON.parse(await previous.text());
    }else{
      const response=await fetch(gemmaEndpoint+'details',{
        method:'POST',body:file,signal:AbortSignal.timeout(1020000)
      }).catch(()=>{throw Error('Không kết nối được Gemma. Mở Engine API hoặc chọn JSON đã quét.');});
      spec=await response.json();
      if(!response.ok)throw Error(spec.error||'Gemma failed');
    }
    const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
    const sha=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    if(spec?.engine!=='gemma-4-e2b-it-vision'||!spec.details||spec.sha256!==sha)
      throw Error('JSON Gemma không khớp với ảnh gốc.');
    return spec as DetailSpec;
  })();
  if(!previous){
    profiles.set(file,request);
    request.catch(()=>profiles.delete(file));
  }
  return request;
}
