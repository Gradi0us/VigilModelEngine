import {useState,useEffect} from 'react';
import {useReferenceInputs,useStudioStore} from '../store/studioStore';
import {useTx} from '../lib/i18n';
import {profileFor} from '../offline/profile';
import {MatteEditor} from './MatteEditor';
import {cutout,resetCutout,watchCutout,type Cutout} from '../offline/cutout';

export function PersonCutout({slot="front"}:{slot?:"front"|"back"|"left"}){
  const file=useReferenceInputs(s=>s.inputs[slot]?.file);
  const config=useStudioStore(s=>s.generationConfig);
  const update=useStudioStore(s=>s.updateGenerationConfig);
  const t=useTx();
  const title=slot==='back'?t('Mặt sau','Back'):slot==='left'?t('Góc trái','Left'):t('Mặt trước','Front');
  const [editing,setEditing]=useState<File>();
  const [busy,setBusy]=useState<File>();
  const [message,setMessage]=useState<{file:File;text:string}>();
  async function highQuality(file:File){
    setBusy(file);setMessage(undefined);
    try{
      const profile=await profileFor(file);
      if(!profile.matte)throw Error(t('Cần BiRefNet trên Engine API.','BiRefNet is required on the Engine API.'));
      await cutout(file,new URL('./face/person.js',document.baseURI).href,profile.matte);
    }catch(error){setMessage({file,text:String(error instanceof Error?error.message:error)});}
    finally{setBusy(undefined);}
  }
  const [result,setResult]=useState<{file:File;url?:string;method?:string;error?:string}>();
  const enabled=config.personMatte!==false;
  useEffect(()=>{
    if(!file||!enabled||config.backend!=='vigil-offline')return;
    let inactive=false,url='';
    let replaced=false;
    const show=({blob,method}:Cutout)=>{
      if(inactive)return;
      if(url)URL.revokeObjectURL(url);
      url=URL.createObjectURL(blob);
      setResult({file,url,method});
    };
    const unsubscribe=watchCutout(file,c=>{replaced=true;show(c);});
    cutout(file,new URL('./face/person.js',document.baseURI).href).then(c=>{if(!replaced)show(c);})
      .catch(e=>{if(!inactive&&!replaced)setResult({file,error:String(e.message)});});
    return ()=>{inactive=true;unsubscribe();if(url)URL.revokeObjectURL(url);setResult(undefined);};
  },[file,enabled,config.backend]);
  if(!file||config.backend!=='vigil-offline'||(!enabled&&slot!=='front'))return null;
  const current=result?.file===file?result:undefined;
  return <div data-cutout={slot} className="mt-2 space-y-2 text-xs">
    {slot==='front'?<label className="flex items-center gap-2"><input type="checkbox" checked={enabled}
      onChange={e=>update({personMatte:e.target.checked})}/>{t('Tách nền người','Isolate person')}</label>:<h4 className="font-medium text-[#BDCACD]">{title} · {t('Tách nền người','Person cutout')}</h4>}
    {enabled&&(current?.url?<div className="space-y-1">
      <a href={current.url} target="_blank" rel="noreferrer" className="block rounded"
        style={{background:'repeating-conic-gradient(#2c343c 0 25%,#414953 0 50%) 0 0/18px 18px'}}>
        <img className="h-48 w-full object-contain" src={current.url} alt={title+' · '+t('Ảnh đã tách nền','Person cutout')}/>
      </a>
      <div className="flex items-center justify-between">
      <button type="button" className="rounded border border-white/20 px-2 py-1" disabled={!!busy} onClick={()=>setEditing(file)}>{t('Sửa viền','Edit edges')}</button>
      <a href={current.url} download={slot==='front'?'vigil-person.png':'vigil-'+slot+'.png'} className="text-[#62d6c2]">{t('Tải PNG trong suốt','Download transparent PNG')}</a>
      </div>
      {editing===file&&<MatteEditor file={file} url={current.url} close={()=>setEditing(undefined)}/>}
    </div>:<p className="text-[#bdc9cd]">{current?.error??t('Đang tách nền…','Isolating person…')}</p>)}
    {enabled&&current?.method!=='alpha'&&(current?.method==='manual'?
      <button type="button" onClick={()=>resetCutout(file)}>{t('Dùng lại viền tự động','Use automatic edges')}</button>:
      current?.method==='BiRefNet-lite'?
      <p className="text-[#62d6c2]">HD · BiRefNet</p>:
      <button type="button" className="w-full rounded border border-white/15 py-2" disabled={!!busy} onClick={()=>highQuality(file)}>
        {busy===file?t('Đang tách HD…','Processing HD…'):t('Tách HD · BiRefNet','HD cutout · BiRefNet')}
      </button>)}
    {message?.file===file&&<p className="text-amber-300">{message.text}</p>}
  </div>;
}
