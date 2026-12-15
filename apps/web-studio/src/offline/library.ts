import {profileFor} from './profile';
import {cutout} from './cutout';
import type { GenerationConfig, ModelAssetRecord, PipelineJobEvent } from '@vigil/model-schema';

interface Asset {
  meta: Omit<ModelAssetRecord, 'glbUrl' | 'referenceImageUrl'>;
  model: Blob;
  reference: File;
  config: GenerationConfig;
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('vigil-offline-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('models', { keyPath: 'meta.id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function save(asset: Asset): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('models', 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Storage unavailable'));
      tx.objectStore('models').put(asset);
    });
  } finally { db.close(); }
}

const records = new Map<string, ModelAssetRecord>();
function record(asset: Asset): ModelAssetRecord {
  let row = records.get(asset.meta.id);
  if (!row) {
    row = { ...asset.meta, glbUrl: URL.createObjectURL(asset.model), referenceImageUrl: URL.createObjectURL(asset.reference) };
    records.set(row.id, row);
  }
  return row;
}
export async function offlineModels(): Promise<ModelAssetRecord[]> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction('models').objectStore('models').getAll();
      req.onsuccess = () => resolve((req.result as Asset[]).map(record));
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}

type Listener = (event: PipelineJobEvent) => void;
const jobs = new Map<string, { event: PipelineJobEvent; listeners: Set<Listener> }>();
export function watchOffline(id: string, listener: Listener): () => void {
  const job = jobs.get(id);
  if (!job) throw new Error('Unknown offline job');
  listener(job.event);
  job.listeners.add(listener);
  return () => job.listeners.delete(listener);
}

export function generateOffline(file: File, config: GenerationConfig, face?:File|null, gemma?:boolean|File, back?:File|null, left?:File|null): { jobId: string } {
  const jobId = 'offline-' + crypto.randomUUID();
  const worker = new Worker(new URL('./generate.worker.ts', import.meta.url), { type: 'module' });
  const job = { event: { jobId, status: 'queued', progress: 0, stageLabel: 'Khởi tạo', logs: [] } as PipelineJobEvent, listeners: new Set<Listener>() };
  jobs.set(jobId, job);
  const emit = (update: Partial<PipelineJobEvent>) => {
    job.event = { ...job.event, ...update };
    for (const callback of job.listeners) callback(job.event);
    if (update.status === 'completed' || update.status === 'failed') jobs.delete(jobId);
  };
  const fail = (message: string) => { worker.terminate(); emit({ status: 'failed', error: message }); };
  worker.onerror = event => fail(event.message);
  worker.onmessageerror = () => fail('Invalid offline worker response');
  worker.onmessage = async ({ data }) => {
    if (data.error) return fail(data.error);
    if (!data.binary) { emit({ status: 'running', progress: data.value, stageLabel: data.stage }); return; }
    worker.terminate();
    try {
      const { triangles, vertices, boneCount, morphCount, clips } = data;
      const asset: Asset = { meta: { id: jobId, name: config.name, backend: 'vigil-offline', sourceLabel: data.hasGemma ? 'Vigil V6.5.15 Gemma' : 'Vigil V6.5.15 Offline', createdAt: new Date().toISOString(), rigTier: boneCount>=53?'offline-53':'offline-23', triangles, vertices, boneCount, morphCount, clips }, model: new Blob([data.binary], { type: 'model/gltf-binary' }), reference: file, config };
      await save(asset);
      emit({ status: 'completed', progress: 1, stageLabel: 'GLB', logs: [...(data.warnings??[]),...(data.partEvidence??[]).filter((p:{name:string})=>/^(jacket_torso|sleeve_|robe_inner|trouser_)/.test(p.name)).map((p:{name:string;completion?:{mode?:string;reason?:string}})=>[p.name,p.completion?.mode??'UV',p.completion?.reason].filter(Boolean).join(' · '))], resultModel: record(asset) });
    } catch (error) { fail(String(error)); }
  };
  const start = async () => {
    let spec;
    if (gemma) {
      emit({status:'running',progress:.03,stageLabel:'Vigil V6.5.15 · Quét tư thế, độ sâu đa GPU và trang phục'});
      try{spec=await profileFor(file,gemma instanceof File?gemma:undefined,true);}
      catch(error){
        if(gemma instanceof File)throw error;
        emit({status:'running',progress:.05,stageLabel:'Gemma không khả dụng. Đang dựng bằng thuật toán cục bộ.'});
      }
    }
    const scanUrl=new URL('./face/scan.js',document.baseURI).href;
    const isolated=config.personMatte===false?undefined:await cutout(file,scanUrl,spec?.matte);
    // Resolve on the UI side to reuse the exact HD or hand-edited preview.
    const viewMatte=async(view?:File|null)=>view&&config.personMatte!==false
      ? cutout(view,scanUrl).catch(()=>undefined) : undefined;
    const backMatte=await viewMatte(back);
    const leftMatte=await viewMatte(left);
    worker.postMessage({ file, config, face, back, left, backMatte, leftMatte, spec, scanUrl, isolated, liveReview:gemma===true,requestedGemma:!!gemma });
  };
  void start().catch(e=>fail(String(e)));
  return { jobId };
}

export async function removeOffline(id: string): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve,reject) => {
      const tx = db.transaction('models','readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Failed to remove model'));
      tx.objectStore('models').delete(id);
    });
    const row = records.get(id);
    if (row) {
      URL.revokeObjectURL(row.glbUrl);
      if (row.referenceImageUrl) URL.revokeObjectURL(row.referenceImageUrl);
      records.delete(id);
    }
  } finally { db.close(); }
}
