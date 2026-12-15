import {useEffect,useRef,useState,type PointerEvent} from 'react';
import {createPortal} from 'react-dom';
import {useTx} from '../lib/i18n';
import {saveCutout} from '../offline/cutout';

type Stroke={restore:boolean;size:number;points:number[][]};
export function MatteEditor({file,url,close}:{file:File;url:string;close:()=>void}){
  const t=useTx();
  const view=useRef<HTMLCanvasElement>(null);
  const state=useRef<{source:ImageBitmap;initial:ImageBitmap;strokes:Stroke[];active?:Stroke}|undefined>(undefined);
  const [restore,setRestore]=useState(false);
  const [size,setSize]=useState(22);
  const [light,setLight]=useState(false);
  const [zoom,setZoom]=useState(1);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let dead=false;
    Promise.all([createImageBitmap(file),fetch(url).then(r=>r.blob()).then(b=>createImageBitmap(b))]).then(([source,initial])=>{
      const el=view.current;
      if(dead||!el){source.close();initial.close();return;}
      el.width=initial.width;el.height=initial.height;
      el.getContext('2d')!.drawImage(initial,0,0);
      state.current={source,initial,strokes:[]};
      setReady(true);
    }).catch(()=>setError(true));
    return ()=>{dead=true;state.current?.source.close();state.current?.initial.close();};
  },[file,url]);
  function stroke(s:Stroke,first=0){
    const el=view.current!,ctx=el.getContext('2d')!;
    ctx.save();
    ctx.lineWidth=s.size;ctx.lineJoin=ctx.lineCap='round';
    ctx.globalCompositeOperation=s.restore?'source-over':'destination-out';
    if(s.restore){
      const original=state.current!.source;
      const pattern=ctx.createPattern(original,'no-repeat')!;
      pattern.setTransform(new DOMMatrix().scale(el.width/original.width,el.height/original.height));
      ctx.strokeStyle=pattern;
    }
    ctx.beginPath();
    const [x,y]=s.points[first];
    ctx.moveTo(x,y);
    ctx.lineTo(x+.01,y);
    for(let i=first+1;i<s.points.length;i++)ctx.lineTo(s.points[i][0],s.points[i][1]);
    ctx.stroke();ctx.restore();
  }
  function paint(e:PointerEvent<HTMLCanvasElement>){
    const st=state.current;if(!st)return;
    const el=e.currentTarget,b=el.getBoundingClientRect(),scale=el.width/b.width;
    if(e.type==='pointerdown'){
      el.setPointerCapture(e.pointerId);
      st.active={restore,size:size*scale,points:[]};
      st.strokes.push(st.active);
    }
    if(!st.active||!el.hasPointerCapture(e.pointerId))return;
    const path=st.active.points;
    path.push([(e.clientX-b.left)*scale,(e.clientY-b.top)*scale]);
    stroke(st.active,Math.max(0,path.length-2));
  }
  function undo(all=false){
    const st=state.current,el=view.current;if(!st||!el)return;
    if(all)st.strokes=[];else st.strokes.pop();
    const ctx=el.getContext('2d')!;
    ctx.clearRect(0,0,el.width,el.height);
    ctx.drawImage(st.initial,0,0);
    for(const s of st.strokes)stroke(s);
  }
  function save(){
    const el=view.current!;
    el.toBlob(blob=>{
      if(!blob){setError(true);return;}
      saveCutout(file,{blob,method:'manual',width:el.width,height:el.height});
      close();
    },'image/png');
  }
  const button="rounded border border-white/20 px-3 py-2 hover:bg-white/10";
  return createPortal(<div role="dialog" aria-modal="true" aria-label={t('Sửa viền','Edit edges')}
    className="fixed inset-0 z-[300] flex flex-col bg-[#101416] p-3 text-xs text-white">
    <div className="flex flex-wrap items-center gap-2 pb-3">
      <button className={button} style={{color:!restore?'#66e6d4':''}} aria-pressed={!restore} onClick={()=>setRestore(false)}>{t('Xóa nền','Erase')}</button>
      <button className={button} style={{color:restore?'#66e6d4':''}} aria-pressed={restore} onClick={()=>setRestore(true)}>{t('Khôi phục','Restore')}</button>
      <label>{t('Cỡ cọ','Brush')} {size} <input type="range" min="2" max="80" value={size} onChange={e=>setSize(+e.target.value)}/></label>
      <button className={button} onClick={()=>undo()}>{t('Hoàn tác','Undo')}</button>
      <button className={button} onClick={()=>undo(true)}>{t('Đặt lại','Reset')}</button>
      <button className={button} onClick={()=>setLight(!light)}>{t('Đổi nền','Background')}</button>
      <button className={button} onClick={()=>setZoom(zoom===4?1:zoom*2)}>{zoom}×</button>
      <button className={button+' ml-auto'} onClick={close}>{t('Hủy','Cancel')}</button>
      <button className="rounded bg-[#62d6c2] px-3 py-2 text-black" disabled={!ready} onClick={save}>{t('Áp dụng viền','Apply edges')}</button>
    </div>
    {error&&<p>{t('Không thể xử lý ảnh này.','Unable to process image.')}</p>}
    <div className="min-h-0 flex-1 overflow-auto" style={{background:light?'#f7f7f7':'#20303e'}}>
      <canvas ref={view} onPointerDown={paint} onPointerMove={paint}
        onLostPointerCapture={()=>{if(state.current)state.current.active=undefined;}}
        className="mx-auto block touch-none cursor-crosshair" style={{height:zoom*100+'%',maxWidth:'none'}}/>
    </div>
  </div>,document.body);
}
