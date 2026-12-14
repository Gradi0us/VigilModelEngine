import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { GripVertical } from 'lucide-react';
import type { CameraPresetId } from '@vigil/model-schema';
import { useStudioStore } from '../store/studioStore';

const SYNC_PRESETS: { id: CameraPresetId; label: string }[] = [
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: '3q', label: '3/4' },
  { id: 'face', label: 'Face' },
];

export function CompareOverlay() {
  const rootRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const uiLang = useStudioStore((s) => s.uiLang);
  const compare = useStudioStore((s) => s.compareState);
  const updateCompareState = useStudioStore((s) => s.updateCompareState);
  const triggerCameraPreset = useStudioStore((s) => s.triggerCameraPreset);
  const referenceUrl = useStudioStore((s) => {
    if (s.compareState.referenceDataUrl) return s.compareState.referenceDataUrl;
    return s.models.find((m) => m.id === s.activeModelId)?.referenceImageUrl ?? '';
  });

  const t = (en: string, vi: string) => (uiLang === 'vi' ? vi : en);
  const mode = compare.mode;
  const ratio = Math.min(0.98, Math.max(0.02, compare.splitRatio || 0.5));

  const updateFromPointer = (clientX: number) => {
    const el = rootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    updateCompareState({ splitRatio: Math.min(0.98, Math.max(0.02, (clientX - r.left) / r.width)) });
  };

  const onHandleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.stopPropagation();
  };
  const onHandleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) updateFromPointer(e.clientX);
  };
  const onHandleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const pill = 'rounded border border-white/[0.08] bg-[#121518]/90 px-2 py-0.5 font-[\'JetBrains_Mono\'] text-[10px] font-medium tracking-wide text-white/80';
  const btn = (active: boolean) =>
    `rounded px-2.5 py-1 font-['IBM_Plex_Sans'] text-[11px] font-medium transition-colors ${
      active ? 'bg-[#3DC2AE]/15 text-[#3DC2AE]' : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
    }`;

  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0 z-10">
      {referenceUrl && mode === 'split' && (
        <>
          <img
            src={referenceUrl}
            alt=""
            draggable={false}
            className="absolute inset-0 h-full w-full bg-[#0B0D0F] object-contain"
            style={{ clipPath: `inset(0 ${(1 - ratio) * 100}% 0 0)` }}
          />
          <div className="absolute inset-y-0 w-px bg-[#3DC2AE]" style={{ left: `${ratio * 100}%` }} />
          <div
            role="separator"
            aria-orientation="vertical"
            aria-valuenow={Math.round(ratio * 100)}
            className="pointer-events-auto absolute top-1/2 flex h-10 w-5 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded border border-[#3DC2AE] bg-[#121518] text-[#3DC2AE]"
            style={{ left: `${ratio * 100}%` }}
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
            onPointerCancel={onHandleUp}
          >
            <GripVertical className="h-4 w-4" />
          </div>
          <span className={`absolute bottom-16 ${pill}`} style={{ right: `calc(${(1 - ratio) * 100}% + 8px)` }}>
            REFERENCE 2D
          </span>
          <span className={`absolute bottom-16 ${pill}`} style={{ left: `calc(${ratio * 100}% + 8px)` }}>
            3D LIVE
          </span>
        </>
      )}

      {referenceUrl && mode === 'onion' && (
        <img
          src={referenceUrl}
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          style={{ opacity: compare.opacity }}
        />
      )}

      {!referenceUrl && mode !== 'off' && (
        <div className={`absolute left-1/2 top-14 -translate-x-1/2 ${pill}`}>
          {t('No reference image for this model', 'Model này chưa có ảnh tham chiếu')}
        </div>
      )}

      {/* Bottom-center quick controls */}
      <div className="pointer-events-auto absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-white/[0.08] bg-[#121518]/90 p-0.5">
        <button type="button" className={btn(mode === 'split')} onClick={() => updateCompareState({ mode: mode === 'split' ? 'off' : 'split' })}>
          {t('Split Wipe', 'Chia đôi')}
        </button>
        <button type="button" className={btn(mode === 'onion')} onClick={() => updateCompareState({ mode: mode === 'onion' ? 'off' : 'onion' })}>
          {t('Onion Skin', 'Chồng lớp')}
        </button>
        {mode === 'onion' && (
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={compare.opacity}
            aria-label={t('Reference opacity', 'Độ mờ ảnh tham chiếu')}
            onChange={(e) => updateCompareState({ opacity: Number(e.target.value) })}
            className="mx-1 h-1 w-20 accent-[#3DC2AE]"
          />
        )}
        <span className="mx-1 h-4 w-px bg-white/[0.08]" />
        <span className="px-1 font-['IBM_Plex_Sans'] text-[11px] text-white/40">{t('Sync', 'Đồng bộ')}</span>
        {SYNC_PRESETS.map((p) => (
          <button key={p.id} type="button" className={btn(false)} onClick={() => triggerCameraPreset(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default CompareOverlay;
