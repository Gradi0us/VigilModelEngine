import { useState } from 'react';
import { Camera, FileJson, Link2, Loader2, Package, Plug, X } from 'lucide-react';
import { toast } from 'sonner';
import { RIG_TIER_PRESETS } from '@vigil/model-schema';
import { activeViewportEngine, selectActiveModel, useStudioStore } from '../store/studioStore';
import {
  downloadBlob,
  downloadUrl,
  exportModel,
  getBlenderAddonUrl,
  notifyBridgeActive,
  type ExportFormat,
} from '../lib/apiClient';

const BRIDGE_LATEST_URL = 'http://127.0.0.1:8787/api/bridge/latest';
import { useTx } from '../lib/i18n';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'model';
}

export function ExportModal({ open, onClose }: ExportModalProps) {
  const t = useTx();
  const model = useStudioStore(selectActiveModel);
  const runtime = useStudioStore((s) => s.loadedRuntime);
  const apiOnline = useStudioStore((s) => s.apiHealth.online);
  const morphWeights = useStudioStore((s) => s.morphWeights);
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  if (!open || !model) return null;
  const base = slugify(model.name);

  const handleConvert = async (format: ExportFormat) => {
    if (format === 'glb') {
      downloadUrl(model.glbUrl, `${base}.glb`);
      return;
    }
    if (format==='obj' && model.glbUrl.startsWith('blob:')) {
      setBusy('obj');
      try {
        const [{ GLTFLoader }, { OBJExporter }] = await Promise.all([
          import('three/addons/loaders/GLTFLoader.js'), import('three/addons/exporters/OBJExporter.js')
        ]);
        const asset = await new GLTFLoader().loadAsync(model.glbUrl);
        asset.scene.updateMatrixWorld(true);
        downloadBlob(new Blob([new OBJExporter().parse(asset.scene)],{type:'text/plain'}),base+'.obj');
      } catch (error) { toast.error(String(error)); }
      finally { setBusy(null); }
      return;
    }
    if (model.glbUrl.startsWith('blob:')) {
      toast.error(t('Mô hình nhập cục bộ chưa thể chuyển đổi trên server.', 'Locally imported models cannot be converted server-side.'));
      return;
    }
    setBusy(format);
    try {
      const blob = await exportModel(model.id, model.glbUrl, format);
      downloadBlob(blob, `${base}.${format === 'obj' ? 'zip' : format}`);
      toast.success(t(`Đã xuất .${format}`, `Exported .${format}`));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleManifest = () => {
    const tier = RIG_TIER_PRESETS.find((p) => p.id === model.rigTier);
    const manifest = {
      version: '1.0.0',
      model: { id: model.id, name: model.name, backend: model.backend, createdAt: model.createdAt },
      rigTier: model.rigTier,
      targetRegions: tier?.regions ?? null,
      runtime: {
        triangles: runtime.triangles,
        vertices: runtime.vertices,
        boneCount: runtime.boneCount,
        morphCount: runtime.morphCount,
        maxBoneInfluences: runtime.maxBoneInfluences,
        boneRegions: runtime.boneRegions,
        clips: runtime.clips,
        morphNames: runtime.morphNames,
        boneNames: runtime.boneNames,
      },
      morphWeights,
      qaMetrics: model.qaMetrics ?? null,
    };
    downloadBlob(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), `${base}_rig_manifest.json`);
  };

  const handleSnapshot = () => {
    if (!activeViewportEngine) {
      toast.error(t('Viewport chưa sẵn sàng.', 'Viewport is not ready.'));
      return;
    }
    try {
      downloadUrl(activeViewportEngine.captureSnapshotDataUrl(), `${base}_snapshot.png`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBridgeSync = async () => {
    if (model.glbUrl.startsWith('blob:')) {
      toast.error(t('Mô hình nhập cục bộ chưa thể đồng bộ sang Bridge.', 'Locally imported models cannot be synced to the Bridge.'));
      return;
    }
    await notifyBridgeActive({ modelId: model.id, glbUrl: model.glbUrl, name: model.name });
    toast.success(t('Đã đồng bộ sang Bridge', 'Synced to Bridge'), { description: BRIDGE_LATEST_URL });
  };

  const rowCls =
    'flex w-full items-center gap-3 rounded-md border border-white/[0.08] bg-[#171B1F] p-3 text-left hover:border-white/[0.16] disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Xuất mô hình', 'Export Model')}
        onClick={(e) => e.stopPropagation()}
        className="w-[440px] rounded-lg border border-white/[0.08] bg-[#121518] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div>
            <h2 className="text-[14px] font-semibold text-[#ECEEEE]">{t('Xuất mô hình', 'Export Model')}</h2>
            <p className="text-[11px] text-[#677078]">{model.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('Đóng', 'Close')} className="text-[#9BA3AA] hover:text-[#ECEEEE]">
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <button
            type="button"
            onClick={() => void handleConvert('glb')}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#3DC2AE] text-[13px] font-semibold text-[#0B0D0F] hover:bg-[#32B09D]"
          >
            <Package size={15} strokeWidth={1.75} />
            {t('Tải xuống .glb', 'Download .glb')}
          </button>

          <div className="space-y-1.5">
            <h3 className="text-[11px] font-semibold text-[#9BA3AA]">{model.glbUrl.startsWith('blob:') ? t('Xuất cục bộ','Local export') : t('Chuyển đổi qua Blender', 'Convert via Blender')}</h3>
            {(['fbx', 'obj'] as const).map((fmt) => (
              <button key={fmt} type="button" disabled={busy !== null || (model.glbUrl.startsWith('blob:') ? fmt !== 'obj' : !apiOnline)} onClick={() => void handleConvert(fmt)} className={rowCls}>
                {busy === fmt ? (
                  <Loader2 size={15} strokeWidth={1.75} className="animate-spin text-[#9BA3AA]" />
                ) : (
                  <Package size={15} strokeWidth={1.75} className="text-[#9BA3AA]" />
                )}
                <div className="flex-1">
                  <div className="text-[12px] text-[#ECEEEE] font-mono-tabular">.{fmt}</div>
                  <div className="text-[11px] text-[#677078]">
                    {fmt === 'fbx'
                      ? t('Giữ rig + clip cho UE5 / Unity', 'Keeps rig + clips for UE5 / Unity')
                      : model.glbUrl.startsWith('blob:') ? t('Lưới tĩnh và UV', 'Static mesh and UV') : t('Lưới tĩnh + MTL + texture (zip)', 'Static mesh + MTL + textures (zip)')}
                  </div>
                </div>
              </button>
            ))}
            {!apiOnline && !model.glbUrl.startsWith('blob:') && <p className="text-[11px] text-[#677078]">{t('Cần Engine API để chuyển đổi.', 'Engine API required for conversion.')}</p>}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={handleManifest} className={rowCls}>
              <FileJson size={15} strokeWidth={1.75} className="text-[#9BA3AA]" />
              <span className="text-[12px] text-[#ECEEEE]">rig_manifest.json</span>
            </button>
            <button type="button" onClick={handleSnapshot} className={rowCls}>
              <Camera size={15} strokeWidth={1.75} className="text-[#9BA3AA]" />
              <span className="text-[12px] text-[#ECEEEE]">{t('Ảnh viewport PNG', 'Viewport PNG')}</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-[11px] font-semibold text-[#9BA3AA]">
              Blender Live DCC Bridge <span className="font-mono-tabular text-[#677078]">(5.3 / 4.2+)</span>
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => downloadUrl(getBlenderAddonUrl(), 'vigil_blender_bridge.py')} className={rowCls}>
                <Plug size={15} strokeWidth={1.75} className="text-[#9BA3AA]" />
                <span className="text-[12px] text-[#ECEEEE]">{t('Tải Add-on Bridge (.py)', 'Download Bridge Add-on (.py)')}</span>
              </button>
              <button type="button" disabled={!apiOnline} onClick={() => void handleBridgeSync()} className={rowCls}>
                <Link2 size={15} strokeWidth={1.75} className="text-[#9BA3AA]" />
                <span className="text-[12px] text-[#ECEEEE]">{t('Đồng bộ mẫu sang Bridge', 'Sync model to Bridge')}</span>
              </button>
            </div>
            <p className="font-mono-tabular text-[10px] text-[#677078]">{BRIDGE_LATEST_URL}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
