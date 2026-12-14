import { useStudioStore } from '../store/studioStore';

export type UiLang = 'vi' | 'en';

/** Hook returning a bilingual picker bound to the current `uiLang`. */
export function useTx(): (vi: string, en: string) => string {
  const lang = useStudioStore((s) => s.uiLang);
  return (vi: string, en: string) => (lang === 'vi' ? vi : en);
}

/** Non-hook variant for use outside React render (toasts, callbacks). */
export function tx(vi: string, en: string): string {
  return useStudioStore.getState().uiLang === 'vi' ? vi : en;
}

export function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

export function formatTimecode(seconds: number, fps: number): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const f = Math.floor((safe % 1) * fps);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
}
