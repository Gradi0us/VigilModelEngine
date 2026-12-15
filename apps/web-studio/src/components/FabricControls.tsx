import {useState} from 'react';
import {useStudioStore} from '../store/studioStore';
import {useTx} from '../lib/i18n';

const layers=[
  ['coat','Áo ngoài','Coat'],['shirt','Áo trong','Shirt'],['sleeves','Tay áo','Sleeves'],
  ['panels','Tà ngoài','Outer panels'],['lining','Lớp lót','Lining'],['apron','Vạt trước','Apron'],
  ['skirt','Váy trong','Underskirt'],['trousers','Quần','Trousers'],['trim','Viền & đai','Trim & belt']
] as const;

function Target({label,value,change}:{label:string;value?:number;change:(v?:number)=>void}){
  const [draft,setDraft]=useState<string>();
  return <label className="flex items-center justify-between text-[11px] text-[#B7BFC3]">
    {label}
    <input type="number" min="1" step="1" placeholder="Auto" value={draft??value??''}
      className="w-24 rounded border border-white/10 bg-[#0B0D0F] px-1 py-1 text-right font-mono-tabular text-[#ECEEEE] focus:border-teal-400"
      onChange={e=>setDraft(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
      onBlur={()=>{
        const n=Number(draft);
        if(draft==='')change();
        else if(Number.isSafeInteger(n)&&n>0)change(n);
        setDraft(undefined);
      }}/>
  </label>;
}

export function FabricControls(){
  const t=useTx();
  const config=useStudioStore(s=>s.generationConfig);
  const meshes=useStudioStore(s=>s.loadedRuntime.meshes);
  const counts:Record<string,number>={};
  for(const m of meshes)if(m.clothLayer)counts[m.clothLayer]=(counts[m.clothLayer]??0)+m.triangles;
  const update=useStudioStore(s=>s.updateGenerationConfig);
  const {polyBudget,clothTriangles={},clothMotion=1}=config;
  const presets=[
    [240000,'high',t('Nhẹ','Light')],
    [400000,'ultra',t('Cân bằng','Balanced')],
    [720000,'maximum',t('Chi tiết','Detail')],
    [1000000,'maximum',t('Tối đa','Max detail')]
  ] as const;
  return <div className="space-y-2">
    <div className="grid grid-cols-2 gap-1">
      {presets.map(([value,quality,label])=>
        <button type="button" key={value} aria-pressed={polyBudget===value}
          className="rounded border border-zinc-700 p-1 text-[11px] aria-pressed:border-teal-400 aria-pressed:text-teal-300"
          onClick={()=>update({polyBudget:value,quality})}>
          {label}<span className="block font-mono-tabular">{value/1000}K</span>
        </button>)}
    </div>
    <p className="text-[11px] text-[#9BA3AA]">{t('Không khóa FPS. Có thể nhập trên 1 triệu tam giác.','Uncapped FPS. You can enter more than 1M triangles.')}</p>
    <Target label={t('Tam giác cơ sở','Base triangles')} value={polyBudget}
      change={v=>update({polyBudget:v??400000})}/>
    <details className="rounded border border-white/10 p-2 text-[11px]">
      <summary className="cursor-pointer text-[#3DC2AE]">{t('Tam giác từng lớp vải','Triangles by layer')} · {Object.values(clothTriangles).filter(Boolean).length}/9</summary>
      <p className="my-2 leading-4 text-[#9BA3AA]">{t(
        'Để trống để tự chia. Số nhập thay phần của lớp đó khi dựng mới, có thể làm tăng tổng. Giữ lưới gốc tối thiểu. Bỏ qua lớp không có.',
        'Blank for auto. Overrides replace that share on generation and can increase the total. Base mesh is retained. Missing layers are skipped.')}</p>
      {Object.keys(counts).length>0&&<p className="mb-2 text-[#3DC2AE]">{t(
        'Số bên tên lớp là tam giác của mẫu đang mở.','Counts beside layer names refer to the loaded model.')}</p>}
      <div className="space-y-1">{layers.map(([id,vi,en])=>
        <Target key={id} label={t(vi,en)+(counts[id]?' · '+counts[id].toLocaleString():'')} value={clothTriangles[id]}
          change={v=>update({clothTriangles:{...clothTriangles,[id]:v}})}/>)}</div>
      <button type="button" className="mt-2 text-[#3DC2AE]" onClick={()=>update({clothTriangles:{}})}>
        {t('Tự chia tất cả','Reset all to auto')}</button>
    </details>
    {config.enableClothSim&&<label className="block text-[11px] text-[#B7BFC3]">
      {t('Biên độ vải','Cloth sway')} · {Math.round(clothMotion*100)}%
      <input className="block w-full accent-[#3DC2AE]" type="range" min={0} max={1.3} step={.05}
        value={clothMotion} onChange={e=>update({clothMotion:Number(e.target.value)})}/>
    </label>}
    {polyBudget+Object.values(clothTriangles).reduce<number>((s,n)=>s+(n??0),0)>900000&&
      <p className="text-[11px] text-amber-300">{t('Lưới dày có thể hết RAM hoặc giảm FPS.','Dense meshes may exhaust memory or lower FPS.')}</p>}
  </div>;
}
