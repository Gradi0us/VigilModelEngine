import {PersonCutout} from './PersonCutout';
import { removeOffline } from '../offline/library';
import { toast } from 'sonner';
import { useState, type ReactNode } from 'react';
import { Box, ChevronDown, ChevronLeft, ChevronRight, ImagePlus, Trash2, X } from 'lucide-react';
import { RIG_TIER_PRESETS } from '@vigil/model-schema';
import {
  HERO_SAMPLE_ID,
  useReferenceInputs,
  useStudioStore,
  type ReferenceSlot,
} from '../store/studioStore';
import { formatCount, useTx } from '../lib/i18n';
import { notifyBridgeActive } from '../lib/apiClient';

function SectionHeader({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 text-[11px] font-semibold text-[#9BA3AA]">{children}</h3>;
}

function Dropzone({ slot, label, large }: { slot: ReferenceSlot; label: string; large?: boolean }) {
  const t = useTx();
  const input = useReferenceInputs((s) => s.inputs[slot]);
  const setInput = useReferenceInputs((s) => s.setInput);
  const [dragOver, setDragOver] = useState(false);

  const accept = (file: File | undefined) => {
    if (file && file.type.startsWith('image/')) setInput(slot, file);
  };

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        accept(e.dataTransfer.files[0]);
      }}
      className={`group relative flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-md border border-dashed bg-[#171B1F] text-center transition-colors ${
        large ? 'h-[132px]' : 'h-[76px]'
      } ${dragOver ? 'border-white/[0.32]' : 'border-white/[0.12] hover:border-white/[0.24]'}`}
    >
      {input ? (
        <>
          <img src={input.previewUrl} alt={label} className="absolute inset-0 h-full w-full object-contain" />
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              setInput(slot, null);
            }}
            className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded bg-[#0B0D0F]/80 text-[#9BA3AA] hover:text-[#ECEEEE]"
            title={t('Xóa ảnh', 'Remove image')}
          >
            <X size={12} strokeWidth={1.75} />
          </button>
          <span className="absolute bottom-1 left-1 rounded bg-[#0B0D0F]/80 px-1.5 py-0.5 text-[10px] text-[#9BA3AA]">
            {label}
          </span>
        </>
      ) : (
        <>
          <ImagePlus size={large ? 18 : 14} strokeWidth={1.75} className="text-[#677078] group-hover:text-[#9BA3AA]" />
          <span className="mt-1 text-[11px] text-[#9BA3AA]">{label}</span>
          {large && <span className="text-[10px] text-[#677078]">{t('Kéo thả hoặc bấm để chọn', 'Drop or click to browse')}</span>}
        </>
      )}
      <input
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </label>
  );
}

function JobCard() {
  const t = useTx();
  const job = useStudioStore((s) => s.activeJob);
  const [logsOpen, setLogsOpen] = useState(false);
  if (!job) {
    return <p className="text-[11px] text-[#677078]">{t('Chưa có tác vụ nào.', 'No active job.')}</p>;
  }
  const pct = Math.round(job.progress * 100);
  const barColor = job.status === 'failed' ? 'bg-[#E0705E]' : 'bg-[#3DC2AE]';
  return (
    <div className="rounded-md border border-white/[0.08] bg-[#171B1F] p-2.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="truncate text-[#ECEEEE]">{job.stageLabel}</span>
        <span className="font-mono-tabular text-[#9BA3AA]">{pct}%</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div className={`h-full ${barColor} transition-[width] duration-300`} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 flex items-center justify-between text-[10px] text-[#677078]">
        <span className="font-mono-tabular">{job.jobId.slice(0, 12)}</span>
        <button
          type="button"
          onClick={() => setLogsOpen((v) => !v)}
          className="flex items-center gap-0.5 text-[#9BA3AA] hover:text-[#ECEEEE]"
        >
          {t('Nhật ký', 'Logs')}
          <ChevronDown size={12} strokeWidth={1.75} className={logsOpen ? 'rotate-180' : ''} />
        </button>
      </div>
      {job.error && <p className="mt-1.5 text-[11px] text-[#E0705E]">{job.error}</p>}
      {logsOpen && (
        <pre className="mt-2 max-h-40 overflow-auto rounded bg-[#0B0D0F] p-2 text-[10px] leading-relaxed text-[#9BA3AA] font-mono-tabular whitespace-pre-wrap">
          {job.logs.length ? job.logs.join('\n') : '—'}
        </pre>
      )}
    </div>
  );
}

export function LeftAssetPanel() {
  const t = useTx();
  const [collapsed, setCollapsed] = useState(false);
  const models = useStudioStore((s) => s.models);
  const activeModelId = useStudioStore((s) => s.activeModelId);
  const setActiveModel = useStudioStore((s) => s.setActiveModel);
  const removeModel = useStudioStore((s) => s.removeModel);

  const activate = (id: string) => {
    setActiveModel(id);
    const m = models.find((x) => x.id === id);
    if (m && !m.glbUrl.startsWith('blob:')) void notifyBridgeActive({ modelId: m.id, glbUrl: m.glbUrl, name: m.name });
  };

  if (collapsed) {
    return (
      <aside className="w-9 shrink-0 border-r border-white/[0.08] bg-[#121518] flex flex-col items-center pt-2">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title={t('Mở bảng tài nguyên', 'Expand asset panel')}
          className="grid h-7 w-7 place-items-center rounded text-[#9BA3AA] hover:bg-white/[0.04] hover:text-[#ECEEEE]"
        >
          <ChevronRight size={15} strokeWidth={1.75} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="w-[276px] shrink-0 border-r border-white/[0.08] bg-[#121518] flex flex-col min-h-0">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.08] px-3">
        <span className="text-[12px] font-semibold text-[#ECEEEE]">{t('Tài nguyên', 'Assets')}</span>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title={t('Thu gọn', 'Collapse')}
          className="grid h-6 w-6 place-items-center rounded text-[#9BA3AA] hover:bg-white/[0.04] hover:text-[#ECEEEE]"
        >
          <ChevronLeft size={15} strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-5">
        <section>
          <SectionHeader>{t('Ảnh tham chiếu', 'Reference Images')}</SectionHeader>
          <Dropzone slot="front" label={t('Mặt trước (chính)', 'Front (main)')} large />
          <PersonCutout />
          <div className="mt-2 grid grid-cols-3 gap-2">
            <Dropzone slot="back" label={t('Sau', 'Back')} />
            <Dropzone slot="left" label={t('Trái', 'Left')} />
            <Dropzone slot="face" label={t('Mặt', 'Face')} />
          </div>
        </section>

        <section>
          <SectionHeader>
            {t('Thư viện mô hình', 'Asset Library')} <span className="font-mono-tabular text-[#677078]">({models.length})</span>
          </SectionHeader>
          <ul className="space-y-1.5">
            {models.map((m) => {
              const active = m.id === activeModelId;
              const tier = RIG_TIER_PRESETS.find((p) => p.id === m.rigTier);
              return (
                <li key={m.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => !active && activate(m.id)}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !active) activate(m.id);
                    }}
                    className={`group flex gap-2.5 rounded-md border p-2 cursor-pointer transition-colors ${
                      active ? 'border-white/[0.24] bg-[#171B1F]' : 'border-white/[0.08] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded bg-[#0B0D0F] grid place-items-center">
                      {m.referenceImageUrl ? (
                        <img src={m.referenceImageUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <Box size={16} strokeWidth={1.75} className="text-[#677078]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[12px] text-[#ECEEEE]">{m.name}</span>
                        {m.id !== HERO_SAMPLE_ID && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (m.backend === 'vigil-offline') {
                                void removeOffline(m.id).then(()=>removeModel(m.id)).catch(err=>toast.error(String(err)));
                              } else removeModel(m.id);
                            }}
                            title={t('Xóa', 'Remove')}
                            className="opacity-0 group-hover:opacity-100 text-[#677078] hover:text-[#E0705E]"
                          >
                            <Trash2 size={12} strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                      <span className="mt-0.5 inline-block rounded-sm border border-white/[0.12] px-1 text-[10px] leading-4 text-[#9BA3AA]">
                        {m.sourceLabel}
                      </span>
                      <div className="mt-0.5 flex gap-2 text-[10px] text-[#9BA3AA] font-mono-tabular">
                        <span>{m.triangles ? `${formatCount(m.triangles)} tris` : '—'}</span>
                        <span>{m.boneCount ? `${formatCount(m.boneCount)} bones` : tier ? `${tier.totalBones} bones` : '—'}</span>
                        <span>{m.clips.length} clip</span>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <SectionHeader>{t('Tác vụ pipeline', 'Pipeline Job')}</SectionHeader>
          <JobCard />
        </section>
      </div>
    </aside>
  );
}
