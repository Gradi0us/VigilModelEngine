export interface PersonMatte {method:string;png:string}
export interface Cutout {blob:Blob;method:string;width:number;height:number}

const updates=new EventTarget();
export function watchCutout(file:File,fn:(c:Cutout)=>void){
  const receive=(e:Event)=>{
    const result=(e as CustomEvent).detail;
    if(result.file===file)fn(result.cutout);
  };
  updates.addEventListener('hd',receive);
  return ()=>updates.removeEventListener('hd',receive);
}
const cached=new WeakMap<File,Promise<Cutout>>();
const edited=new WeakMap<File,Cutout>();
export function saveCutout(file:File,value:Cutout){
  edited.set(file,value);
  updates.dispatchEvent(new CustomEvent('hd',{detail:{file,cutout:value}}));
}
export function resetCutout(file:File){
  edited.delete(file);
  const stored=cached.get(file);
  stored?.then(c=>updates.dispatchEvent(new CustomEvent('hd',{detail:{file,cutout:c}})));
}
export function cutout(file:File,url:string,matte?:PersonMatte):Promise<Cutout>{
  const manual=edited.get(file);
  if(manual)return Promise.resolve(manual);
  const previous=cached.get(file);
  if(!matte&&previous)return previous;
  const promise=new Promise<Cutout>((resolve,reject)=>{
    const worker=new Worker(new URL('person.js',url));
    const done=()=>{worker.terminate();clearTimeout(timer);};
    const timer=setTimeout(()=>{done();reject(Error('Tách nền quá thời gian'));},60000);
    worker.onmessage=({data})=>{
      done();
      if(data.error)reject(Error(data.error));else resolve(data);
    };
    worker.onerror=e=>{done();reject(Error(e.message||'Không tải được mô hình tách nền'));};
    worker.postMessage({file,matte});
  });
  if(matte){
    promise.then(c=>{
      if(edited.has(file))return;
      cached.set(file,promise);
      updates.dispatchEvent(new CustomEvent('hd',{detail:{file,cutout:c}}));
    },()=>{});
  }else{
    cached.set(file,promise);
    promise.catch(()=>cached.delete(file));
  }
  return promise;
}
