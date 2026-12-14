import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { ThreeViewport } from './viewport/ThreeViewport';
import { useStudioStore } from './store/studioStore';
import { fetchHealth, fetchModels } from './lib/apiClient';
import { Topbar } from './components/Topbar';
import { LeftAssetPanel } from './components/LeftAssetPanel';
import { RightInspector } from './components/RightInspector';
import { AnimationTimeline } from './components/AnimationTimeline';
import { ExportModal } from './components/ExportModal';
import { EngineSettingsModal } from './components/EngineSettingsModal';

const HEALTH_POLL_MS = 15000;

function useHealthPolling(): void {
  const setApiHealth = useStudioStore((s) => s.setApiHealth);
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const h = await fetchHealth();
        if (!cancelled) {
          setApiHealth({ checked: true, ...h });
          fetchModels()
            .then((list) => {
              if (cancelled) return;
              const add = useStudioStore.getState().addModel;
              for (const m of list) {
                if (m.id !== 'xianxia_swordsman' && m.glbUrl && m.glbUrl.startsWith('/api/files/')) {
                  add(m);
                }
              }
            })
            .catch(() => {});
        }
      } catch {
        if (!cancelled) {
          setApiHealth({ checked: true, online: false, blenderAvailable: false, gpuName: '', da3Available: false, yolo26Available: false });
        }
      }
    };
    void check();
    const id = window.setInterval(() => void check(), HEALTH_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [setApiHealth]);
}

export function App() {
  const [exportOpen, setExportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useHealthPolling();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportOpen(false);
        setSettingsOpen(false);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        const s = useStudioStore.getState();
        s.setPlaying(!s.isPlaying);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#0B0D0F] text-[#ECEEEE]">
      <Topbar onOpenSettings={() => setSettingsOpen(true)} onOpenExport={() => setExportOpen(true)} />
      <div className="flex-1 min-h-0 flex">
        <LeftAssetPanel />
        <main className="flex-1 min-w-0 relative bg-[#0B0D0F]">
          <ThreeViewport />
        </main>
        <RightInspector />
      </div>
      <AnimationTimeline />
      <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
      <EngineSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <Toaster theme="dark" position="bottom-right" />
    </div>
  );
}
