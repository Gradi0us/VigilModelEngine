import { useRef } from 'react';
import { Download, Settings, Upload } from 'lucide-react';
import type { StudioTabId } from '@vigil/model-schema';
import { useStudioStore } from '../store/studioStore';
import { useTx } from '../lib/i18n';
import { VigilLogo } from './VigilLogo';
import { toast } from 'sonner';

interface TopbarProps {
  onOpenSettings: () => void;
  onOpenExport: () => void;
}

const TABS: { id: StudioTabId; vi: string; en: string }[] = [
  { id: 'generate', vi: 'Tạo mẫu', en: 'Generate' },
  { id: 'segment', vi: 'Phân vùng', en: 'Segment' },
  { id: 'retopo', vi: 'Retopo', en: 'Retopo' },
  { id: 'texture', vi: 'Chất liệu', en: 'Texture' },
  { id: 'rig', vi: 'Auto-Rig', en: 'Auto-Rig' },
  { id: 'animate', vi: 'Hoạt ảnh & QA', en: 'Animate & QA' },
];

export function Topbar({ onOpenSettings, onOpenExport }: TopbarProps) {
  const t = useTx();
  const uiLang = useStudioStore((s) => s.uiLang);
  const setUiLang = useStudioStore((s) => s.setUiLang);
  const activeTab = useStudioStore((s) => s.activeTab);
  const setActiveTab = useStudioStore((s) => s.setActiveTab);
  const apiHealth = useStudioStore((s) => s.apiHealth);
  const importLocalGlbFile = useStudioStore((s) => s.importLocalGlbFile);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleImport = (file: File | undefined) => {
    if (!file) return;
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      toast.error(t('Chỉ hỗ trợ tệp .glb / .gltf', 'Only .glb / .gltf files are supported'));
      return;
    }
    importLocalGlbFile(file);
    toast.success(t(`Đã nhập ${file.name}`, `Imported ${file.name}`));
  };

  const statusLabel = !apiHealth.checked
    ? t('Đang kiểm tra', 'Checking')
    : apiHealth.online
      ? t('Engine API', 'Engine API')
      : t('Chỉ cục bộ', 'Local only');

  return (
    <header className="h-12 shrink-0 flex items-center gap-4 px-3 border-b border-white/[0.08] bg-[#121518]">
      <div className="flex items-center gap-2.5 min-w-[276px]">
        <VigilLogo />
        <span className="text-[13px] font-semibold tracking-tight text-[#ECEEEE]">Vigil Model Engine</span>
        <span className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#171B1F] px-2 py-0.5 text-[11px] text-[#9BA3AA]">
          <span
            className={`h-1.5 w-1.5 rounded-full ${apiHealth.online ? 'bg-[#3DC2AE]' : apiHealth.checked ? 'bg-[#E0A050]' : 'bg-[#677078]'}`}
          />
          {statusLabel}
        </span>
      </div>

      <nav className="flex-1 flex justify-center" aria-label={t('Chế độ', 'Modes')}>
        <div className="flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-[#0B0D0F] p-0.5">
          {TABS.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-7 rounded px-3 text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-[#3DC2AE]/[0.14] text-[#3DC2AE]'
                    : 'text-[#9BA3AA] hover:text-[#ECEEEE] hover:bg-white/[0.04]'
                }`}
              >
                {t(tab.vi, tab.en)}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="flex items-center gap-1.5">
        <div className="flex h-7 items-center rounded-md border border-white/[0.08] bg-[#171B1F] p-0.5 text-[11px] font-mono-tabular">
          {(['vi', 'en'] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => setUiLang(lang)}
              className={`h-6 rounded px-2 uppercase ${uiLang === lang ? 'bg-white/[0.08] text-[#ECEEEE]' : 'text-[#677078] hover:text-[#9BA3AA]'}`}
            >
              {lang}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          title={t('Cài đặt Engine', 'Engine Settings')}
          className="grid h-7 w-7 place-items-center rounded-md border border-white/[0.08] text-[#9BA3AA] hover:border-white/[0.16] hover:text-[#ECEEEE]"
        >
          <Settings size={15} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex h-7 items-center gap-1.5 rounded-md border border-white/[0.08] px-2.5 text-[12px] text-[#ECEEEE] hover:border-white/[0.16]"
        >
          <Upload size={14} strokeWidth={1.75} />
          {t('Nhập .glb', 'Import .glb')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".glb,.gltf,model/gltf-binary"
          className="hidden"
          onChange={(e) => {
            handleImport(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={onOpenExport}
          className="flex h-7 items-center gap-1.5 rounded-md bg-[#3DC2AE] px-3 text-[12px] font-semibold text-[#0B0D0F] hover:bg-[#32B09D]"
        >
          <Download size={14} strokeWidth={1.75} />
          {t('Xuất mô hình', 'Export Model')}
        </button>
      </div>
    </header>
  );
}
