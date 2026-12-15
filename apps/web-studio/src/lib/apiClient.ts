import { generateOffline, watchOffline } from '../offline/library';
import type {
  DelightResponse,
  GenerationConfig,
  ModelAssetRecord,
  PipelineJobEvent,
  RetopoConfig,
  RetopoResponse,
} from '@vigil/model-schema';

declare const __VIGIL_GEMMA_PORT__: number;
const ENGINE_PORT = typeof __VIGIL_GEMMA_PORT__ === 'number' ? __VIGIL_GEMMA_PORT__ : 8787;
const API_BASE =
  typeof window !== 'undefined' && (window.location.port === '5190' || window.location.protocol === 'file:')
    ? (window.location.protocol === 'file:' ? `http://127.0.0.1:${ENGINE_PORT}` : '')
    : (typeof window !== 'undefined' && window.location.port !== String(ENGINE_PORT) ? `http://127.0.0.1:${ENGINE_PORT}` : '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

function resolveModelUrls(m: ModelAssetRecord): ModelAssetRecord {
  if (!API_BASE) return m;
  return {
    ...m,
    glbUrl: m.glbUrl.startsWith('/api/') ? apiUrl(m.glbUrl) : m.glbUrl,
    referenceImageUrl: m.referenceImageUrl?.startsWith('/api/') ? apiUrl(m.referenceImageUrl) : m.referenceImageUrl,
    backImageUrl: m.backImageUrl?.startsWith('/api/') ? apiUrl(m.backImageUrl) : m.backImageUrl,
    partCompareImageUrl: m.partCompareImageUrl?.startsWith('/api/') ? apiUrl(m.partCompareImageUrl) : m.partCompareImageUrl,
  };
}

export interface HealthResponse {
  online: boolean;
  blenderAvailable: boolean;
  gpuName: string;
  da3Available: boolean;
  yolo26Available: boolean;
  blenderVersion?: string;
  pythonVersion?: string;
  vramGb?: number;
}

export type ExportFormat = 'glb' | 'fbx' | 'obj';

export interface CloudSettingsPayload {
  tripoApiKey: string;
  hunyuanEndpoint: string;
  trellisEndpoint: string;
  customEndpoint: string;
  triposgEndpoint: string;
}

const HEALTH_TIMEOUT_MS = 4000;
const REQUEST_TIMEOUT_MS = 30000;
const EXPORT_TIMEOUT_MS = 180000;
const PROCESS_TIMEOUT_MS = 600000;
const BRIDGE_TIMEOUT_MS = 4000;

async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error ?? `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetchWithTimeout(apiUrl('/api/health'), { method: 'GET' }, HEALTH_TIMEOUT_MS);
  if (!res.ok) throw new Error(await readError(res));
  const data = (await res.json()) as Partial<HealthResponse>;
  return {
    online: true,
    blenderAvailable: Boolean(data.blenderAvailable),
    gpuName: data.gpuName ?? 'CPU',
    da3Available: Boolean(data.da3Available),
    yolo26Available: Boolean(data.yolo26Available),
    blenderVersion: data.blenderVersion,
    pythonVersion: data.pythonVersion,
    vramGb: data.vramGb,
  };
}

export interface GenerateRequest {
  config: GenerationConfig;
  gemma?:boolean | File;
  front: File;
  back?: File | null;
  left?: File | null;
  face?: File | null;
  cloud: CloudSettingsPayload;
}

export async function startGeneration(req: GenerateRequest): Promise<{ jobId: string }> {
  if (req.config.backend === 'vigil-offline') return generateOffline(req.front, req.config, req.face, req.gemma, req.back, req.left);
  const form = new FormData();
  form.append('config', JSON.stringify(req.config));
  form.append('cloud', JSON.stringify(req.cloud));
  form.append('front', req.front);
  if (req.back) form.append('back', req.back);
  if (req.left) form.append('left', req.left);
  if (req.face) form.append('face', req.face);
  const res = await fetchWithTimeout(apiUrl('/api/generate'), { method: 'POST', body: form }, REQUEST_TIMEOUT_MS);
  if (!res.ok) throw new Error(await readError(res));
  return (await res.json()) as { jobId: string };
}

/** Subscribes to job SSE stream. Returns an unsubscribe function. */
export function subscribeJobEvents(
  jobId: string,
  onEvent: (event: PipelineJobEvent) => void,
  onError: (message: string) => void,
): () => void {
  if (jobId.startsWith('offline-')) return watchOffline(jobId, onEvent);
  const source = new EventSource(apiUrl(`/api/jobs/${encodeURIComponent(jobId)}/events`));
  source.onmessage = (msg: MessageEvent<string>) => {
    try {
      const event = JSON.parse(msg.data) as PipelineJobEvent;
      if (event.resultModel) event.resultModel = resolveModelUrls(event.resultModel);
      onEvent(event);
      if (event.status === 'completed' || event.status === 'failed') source.close();
    } catch {
      onError('Malformed SSE payload');
    }
  };
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) return;
    source.close();
    onError('SSE connection lost');
  };
  return () => source.close();
}

export async function fetchModels(): Promise<ModelAssetRecord[]> {
  const res = await fetchWithTimeout(apiUrl('/api/models'), { method: 'GET' }, REQUEST_TIMEOUT_MS);
  if (!res.ok) throw new Error(await readError(res));
  const list = (await res.json()) as ModelAssetRecord[];
  return list.map(resolveModelUrls);
}

export async function exportModel(modelId: string, glbUrl: string, format: ExportFormat): Promise<Blob> {
  const resolvedGlbUrl = glbUrl.startsWith('/api/') ? apiUrl(glbUrl) : glbUrl;
  const res = await fetchWithTimeout(
    apiUrl('/api/export'),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId, glbUrl: resolvedGlbUrl, format }),
    },
    EXPORT_TIMEOUT_MS,
  );
  if (!res.ok) throw new Error(await readError(res));
  return res.blob();
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  downloadUrl(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadUrl(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function postJson<T>(url: string, body: unknown, timeoutMs: number): Promise<T> {
  const res = await fetchWithTimeout(
    apiUrl(url),
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    timeoutMs,
  );
  if (!res.ok) throw new Error(await readError(res));
  return (await res.json()) as T;
}

export function runRetopo(modelId: string, glbUrl: string, config: RetopoConfig): Promise<RetopoResponse> {
  return postJson<RetopoResponse>('/api/retopo', { modelId, glbUrl, config }, PROCESS_TIMEOUT_MS);
}

export function runDelightTexture(modelId: string, glbUrl: string, delightStrength: number): Promise<DelightResponse> {
  return postJson<DelightResponse>('/api/texture/delight', { modelId, glbUrl, delightStrength }, PROCESS_TIMEOUT_MS);
}

export function refineModelParts(modelId: string): Promise<{ jobId: string }> {
  return postJson<{ jobId: string }>('/api/refine-parts', { modelId }, REQUEST_TIMEOUT_MS);
}

export interface MultiViewResponse {
  previewOnly?: boolean;
  ok: boolean;
  engine: string;
  backImageDataUrl: string;
  sideImageDataUrl: string;
  warnings: string[];
}

export async function generateMultiView(frontFile: File, useGemma = true): Promise<MultiViewResponse> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read front image'));
    reader.readAsDataURL(frontFile);
  });
  return postJson<MultiViewResponse>('/api/multiview', { imageDataUrl: dataUrl, useGemma }, PROCESS_TIMEOUT_MS);
}

/** Best-effort: tells the Blender DCC bridge which model is active. Never throws. */
export async function notifyBridgeActive(model: { modelId: string; glbUrl: string; name: string }): Promise<void> {
  if (model.glbUrl.startsWith('blob:')) return;
  try {
    await fetchWithTimeout(
      apiUrl('/api/bridge/active'),
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(model) },
      BRIDGE_TIMEOUT_MS,
    );
  } catch {
    /* bridge is optional */
  }
}

export function getBlenderAddonUrl(): string {
  return apiUrl('/api/bridge/blender-addon');
}
