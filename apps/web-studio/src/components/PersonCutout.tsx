import {useState,useEffect} from 'react';
import {useReferenceInputs,useStudioStore} from '../store/studioStore';
import {useTx} from '../lib/i18n';
import {gemmaEndpoint} from '../offline/gemmaEndpoint';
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
  const busy=useReferenceInputs(s=>s.cuttingHD);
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
      current?.method==='BiRefNet-lite'?<p className="text-[#62d6c2]">HD · BiRefNet</p>:null)}
  </div>;
}

export function BatchCutout(){
  const inputs=useReferenceInputs(s=>s.inputs);
  const busy=useReferenceInputs(s=>s.cuttingHD);
  const enabled=useStudioStore(s=>s.generationConfig.backend==='vigil-offline'&&s.generationConfig.personMatte!==false);
  const t=useTx();
  const [progress,setProgress]=useState('');
  const [notice,setNotice]=useState<{source:typeof inputs;text:string}>();
  const slots=(['front','back','left'] as const).filter(k=>inputs[k]);
  if(!enabled||!slots.length)return null;
  async function processAll(){
    if(useReferenceInputs.getState().cuttingHD)return;
    useReferenceInputs.setState({cuttingHD:true});
    setNotice(undefined);
    const names={front:t('Trước','Front'),back:t('Sau','Back'),left:t('Trái','Left')};
    const errors:string[]=[];
    const url=new URL('./face/person.js',document.baseURI).href;
    try{
      // Queue local inference to avoid loading several HD models at once.
      for(const [i,key] of slots.entries()){
        const file=inputs[key]!.file;
        if(useReferenceInputs.getState().inputs[key]?.file!==file)continue;
        setProgress(names[key]+' · '+(i+1)+'/'+slots.length);
        try{
          const ready=await cutout(file,url).catch(()=>undefined);
          if(ready&&['alpha','manual','BiRefNet-lite'].includes(ready.method))continue;
          const response=await fetch(new URL('../vigil/matte',gemmaEndpoint),{
            method:'POST',body:file,signal:AbortSignal.timeout(120000)
          });
          const profile=response.ok?{matte:await response.json()}:
            response.status===404||response.status===400?await profileFor(file):{};
          if(!profile.matte)throw Error('BiRefNet');
          const result=await cutout(file,url,profile.matte);
          if(!['alpha','manual','BiRefNet-lite'].includes(result.method))throw Error('BiRefNet');
        }catch{errors.push(names[key]);}
      }
      setNotice({source:inputs,text:errors.length
        ?t('Không tách được HD, kiểm tra Engine API · ','HD unavailable, check Engine API · ')+errors.join(', ')
        :t('Đã xử lý các góc ảnh','Views processed')});
    }finally{useReferenceInputs.setState({cuttingHD:false});setProgress('');}
  }
  return <div className="mt-2 space-y-1 text-xs">
    <button type="button" disabled={busy} onClick={processAll}
      className="w-full rounded border border-[#3DC2AE]/40 bg-[#3DC2AE]/10 py-2 font-medium text-[#62d6c2] hover:bg-[#3DC2AE]/20 disabled:opacity-60">
      {busy?t('Đang tách HD · ','Processing HD · ')+progress:t('Tách HD tất cả','HD cutout all')+' · '+slots.length+t(' ảnh',' images')}
    </button>
    {notice?.source===inputs&&<p role="status" className="text-[#bdc9cd]">{notice.text}</p>}
  </div>;
}
