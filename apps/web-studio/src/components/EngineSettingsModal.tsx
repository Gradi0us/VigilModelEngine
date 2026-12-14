import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { toast } from 'sonner';
import { useStudioStore, type CloudSettings } from '../store/studioStore';
import { fetchHealth, type HealthResponse } from '../lib/apiClient';
import { useTx } from '../lib/i18n';

interface EngineSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const FIELDS: { key: keyof CloudSettings; label: string; placeholder: string; secret?: boolean }[] = [
  { key: 'tripoApiKey', label: 'Tripo v3 API Key', placeholder: 'tsk_...', secret: true },
  { key: 'hunyuanEndpoint', label: 'Hunyuan3D 2.1 Endpoint', placeholder: 'https://...' },
  { key: 'trellisEndpoint', label: 'TRELLIS.2 Endpoint', placeholder: 'https://...' },
  { key: 'triposgEndpoint', label: 'Vigil TripoSG + UniRig Worker URL', placeholder: 'http://127.0.0.1:8790' },
  { key: 'customEndpoint', label: 'Custom GPU Endpoint', placeholder: 'https://...' },
];

function TelemetryRow({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between py-1 text-[12px]">
      <span className="text-[#9BA3AA]">{label}</span>
      <span className="flex items-center gap-1.5 font-mono-tabular text-[#ECEEEE]">
        {ok !== undefined && <span className={`h-1.5 w-1.5 rounded-full ${ok ? 'bg-[#3DC2AE]' : 'bg-[#677078]'}`} />}
        {value}
      </span>
    </div>
  );
}

export function EngineSettingsModal({ open, onClose }: EngineSettingsModalProps) {
  const t = useTx();
  const cloudSettings = useStudioStore((s) => s.cloudSettings);
  const setCloudSettings = useStudioStore((s) => s.setCloudSettings);
  const setApiHealth = useStudioStore((s) => s.setApiHealth);
  const [draft, setDraft] = useState<CloudSettings>(cloudSettings);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(false);

  const refresh = async () => {
    setChecking(true);
    try {
      const h = await fetchHealth();
      setHealth(h);
      setApiHealth({ checked: true, ...h });
    } catch {
      setHealth(null);
      setApiHealth({ checked: true, online: false, blenderAvailable: false, gpuName: '', da3Available: false, yolo26Available: false });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setDraft(useStudioStore.getState().cloudSettings);
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const save = () => {
    setCloudSettings({
      tripoApiKey: draft.tripoApiKey.trim(),
      hunyuanEndpoint: draft.hunyuanEndpoint.trim(),
      trellisEndpoint: draft.trellisEndpoint.trim(),
      customEndpoint: draft.customEndpoint.trim(),
      triposgEndpoint: draft.triposgEndpoint.trim(),
    });
    toast.success(t('Đã lưu cài đặt', 'Settings saved'));
    onClose();
  };

  const yesNo = (v: boolean) => (v ? t('Có', 'Yes') : t('Không', 'No'));

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Cài đặt Engine', 'Engine Settings')}
        onClick={(e) => e.stopPropagation()}
        className="w-[480px] rounded-lg border border-white/[0.08] bg-[#121518] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <h2 className="text-[14px] font-semibold text-[#ECEEEE]">{t('Cài đặt Engine', 'Engine Settings')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Đóng', 'Close')} className="text-[#9BA3AA] hover:text-[#ECEEEE]">
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <section className="rounded-md border border-white/[0.08] bg-[#171B1F] p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-[11px] font-semibold text-[#9BA3AA]">{t('Phần cứng cục bộ', 'Local Hardware')}</h3>
              <button
                type="button"
                onClick={() => void refresh()}
                disabled={checking}
                className="flex items-center gap-1 text-[11px] text-[#9BA3AA] hover:text-[#ECEEEE] disabled:opacity-40"
              >
                <RefreshCw size={12} strokeWidth={1.75} className={checking ? 'animate-spin' : ''} />
                {t('Kiểm tra lại', 'Re-check')}
              </button>
            </div>
            <TelemetryRow label="Engine API :8787" value={health ? 'Online' : checking ? '...' : 'Offline'} ok={Boolean(health)} />
            {health && (
              <>
                <TelemetryRow label="GPU" value={health.gpuName || 'CPU'} />
                {health.vramGb !== undefined && <TelemetryRow label="VRAM" value={`${health.vramGb.toFixed(1)} GB`} />}
                <TelemetryRow
                  label="Blender"
                  value={health.blenderAvailable ? health.blenderVersion ?? yesNo(true) : yesNo(false)}
                  ok={health.blenderAvailable}
                />
                <TelemetryRow label="Depth Anything 3" value={yesNo(health.da3Available)} ok={health.da3Available} />
                <TelemetryRow label="YOLO26" value={yesNo(health.yolo26Available)} ok={health.yolo26Available} />
                {health.pythonVersion && <TelemetryRow label="Python" value={health.pythonVersion} />}
              </>
            )}
          </section>

          <section className="space-y-2.5">
            <h3 className="text-[11px] font-semibold text-[#9BA3AA]">{t('Backend đám mây (tùy chọn)', 'Cloud Backends (optional)')}</h3>
            {FIELDS.map((f) => (
              <label key={f.key} className="block text-[11px] text-[#9BA3AA]">
                {f.label}
                <input
                  type={f.secret ? 'password' : 'url'}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={f.placeholder}
                  value={draft[f.key]}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                  className="mt-1 h-8 w-full rounded border border-white/[0.08] bg-[#171B1F] px-2 text-[12px] text-[#ECEEEE] outline-none font-mono-tabular hover:border-white/[0.16] focus:border-white/[0.24]"
                />
              </label>
            ))}
            <p className="text-[11px] text-[#677078]">
              {t('Chỉ lưu trong localStorage của trình duyệt này.', 'Stored only in this browser’s localStorage.')}
            </p>
          </section>
        </div>

        <div className="flex justify-end gap-2 border-t border-white/[0.08] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-md border border-white/[0.08] px-3 text-[12px] text-[#9BA3AA] hover:border-white/[0.16] hover:text-[#ECEEEE]"
          >
            {t('Hủy', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={save}
            className="h-8 rounded-md border border-white/[0.16] bg-[#171B1F] px-3 text-[12px] font-medium text-[#ECEEEE] hover:border-white/[0.24]"
          >
            {t('Lưu', 'Save')}
          </button>
        </div>
      </div>
    </div>
  );
}
