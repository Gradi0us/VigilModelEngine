import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ChevronDown, ChevronUp, Pause, Play, Repeat, SkipBack, SkipForward } from 'lucide-react';
import { activeViewportEngine, useStudioStore, viewportClock } from '../store/studioStore';
import { formatTimecode, useTx } from '../lib/i18n';

const SPEEDS = [0.25, 0.5, 1, 1.5, 2];
const PAD_X = 12;
const RULER_H = 18;

function seekTo(time: number): void {
  const t = Math.min(Math.max(0, time), viewportClock.duration);
  viewportClock.currentTime = t;
  if (activeViewportEngine) activeViewportEngine.seekTime(t);
  else useStudioStore.getState().triggerSeek(t);
}

function chooseTickStep(duration: number, width: number): number {
  const candidates = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60];
  for (const step of candidates) {
    if ((width / duration) * step >= 56) return step;
  }
  return 60;
}

/** Draws the scrubber every animation frame straight from `viewportClock` — no React state involved. */
function useScrubberCanvas(canvasRef: RefObject<HTMLCanvasElement | null>, timecodeRef: RefObject<HTMLSpanElement | null>) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let lastText = '';

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const duration = Math.max(viewportClock.duration, 0.001);
      const trackW = Math.max(1, w - PAD_X * 2);
      const xOf = (t: number) => PAD_X + (t / duration) * trackW;

      // ruler
      ctx.fillStyle = '#121518';
      ctx.fillRect(0, 0, w, RULER_H);
      ctx.strokeStyle = 'rgba(236,238,238,0.08)';
      ctx.beginPath();
      ctx.moveTo(0, RULER_H + 0.5);
      ctx.lineTo(w, RULER_H + 0.5);
      ctx.stroke();

      const step = chooseTickStep(duration, trackW);
      ctx.font = '10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textBaseline = 'middle';
      for (let t = 0; t <= duration + 1e-6; t += step / 4) {
        const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
        const x = Math.round(xOf(t)) + 0.5;
        ctx.strokeStyle = major ? 'rgba(236,238,238,0.24)' : 'rgba(236,238,238,0.08)';
        ctx.beginPath();
        ctx.moveTo(x, major ? 4 : RULER_H - 5);
        ctx.lineTo(x, RULER_H);
        ctx.stroke();
        if (major) {
          ctx.fillStyle = '#677078';
          ctx.fillText(`${Number(t.toFixed(2))}s`, x + 3, RULER_H / 2);
        }
      }

      // clip track
      const trackY = RULER_H + 10;
      const trackH = Math.max(10, h - trackY - 10);
      ctx.fillStyle = '#171B1F';
      ctx.fillRect(PAD_X, trackY, trackW, trackH);
      ctx.strokeStyle = 'rgba(236,238,238,0.08)';
      ctx.strokeRect(PAD_X + 0.5, trackY + 0.5, trackW - 1, trackH - 1);
      ctx.fillStyle = '#9BA3AA';
      ctx.font = '11px "IBM Plex Sans", sans-serif';
      ctx.fillText(viewportClock.clipName || '—', PAD_X + 8, trackY + trackH / 2);

      // played region + playhead
      const px = Math.round(xOf(Math.min(viewportClock.currentTime, duration))) + 0.5;
      ctx.fillStyle = 'rgba(61,194,174,0.08)';
      ctx.fillRect(PAD_X, trackY, px - PAD_X, trackH);
      ctx.strokeStyle = '#3DC2AE';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.fillStyle = '#3DC2AE';
      ctx.beginPath();
      ctx.moveTo(px - 5, 0);
      ctx.lineTo(px + 5, 0);
      ctx.lineTo(px, 7);
      ctx.closePath();
      ctx.fill();

      const text = `${formatTimecode(viewportClock.currentTime, viewportClock.fps)} / ${formatTimecode(duration, viewportClock.fps)}`;
      if (text !== lastText && timecodeRef.current) {
        timecodeRef.current.textContent = text;
        lastText = text;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [canvasRef, timecodeRef]);
}

function IconButton({ title, onClick, active, children }: { title: string; onClick: () => void; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`grid h-7 w-7 place-items-center rounded-md border transition-colors ${
        active ? 'border-white/[0.24] bg-white/[0.08] text-[#ECEEEE]' : 'border-white/[0.08] text-[#9BA3AA] hover:border-white/[0.16] hover:text-[#ECEEEE]'
      }`}
    >
      {children}
    </button>
  );
}

export function AnimationTimeline() {
  const t = useTx();
  const [collapsed, setCollapsed] = useState(false);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const setPlaying = useStudioStore((s) => s.setPlaying);
  const speed = useStudioStore((s) => s.playbackSpeed);
  const setSpeed = useStudioStore((s) => s.setPlaybackSpeed);
  const loop = useStudioStore((s) => s.loopAnimation);
  const setLoop = useStudioStore((s) => s.setLoopAnimation);
  const activeClip = useStudioStore((s) => s.activeClip);
  const clips = useStudioStore(s=>s.loadedRuntime.clips);
  const selectClip = useStudioStore(s=>s.setActiveClip);
  const labels:Record<string,string>={
    Idle_Breathing:t('Đứng nghỉ','Idle'), Walk_Cycle:t('Đi bộ','Walk'),
    Jump_Cycle:t('Nhảy','Jump'), Run_Cycle:t('Chạy bộ','Run'), Climb_Cycle:t('Leo trèo','Climb'),
    Squat_Test:t('Ngồi xổm','Squat'), Hand_Grip:t('Nắm tay','Grip')
  };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timecodeRef = useRef<HTMLSpanElement>(null);
  const draggingRef = useRef(false);
  const wasPlayingRef = useRef(false);

  useScrubberCanvas(canvasRef, timecodeRef);

  const timeFromPointer = (clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    const ratio = (clientX - rect.left - PAD_X) / Math.max(1, rect.width - PAD_X * 2);
    return Math.min(Math.max(ratio, 0), 1) * viewportClock.duration;
  };

  const stepFrame = (dir: 1 | -1) => {
    setPlaying(false);
    seekTo(viewportClock.currentTime + dir / viewportClock.fps);
  };

  if (collapsed) {
    return (
      <footer className="h-8 shrink-0 flex items-center justify-between border-t border-white/[0.08] bg-[#121518] px-3">
        <span className="text-[11px] text-[#9BA3AA]">
          {t('Dòng thời gian', 'Timeline')} · {activeClip || '—'}
        </span>
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title={t('Mở rộng', 'Expand')}
          className="grid h-6 w-6 place-items-center rounded text-[#9BA3AA] hover:bg-white/[0.04] hover:text-[#ECEEEE]"
        >
          <ChevronUp size={15} strokeWidth={1.75} />
        </button>
      </footer>
    );
  }

  return (
    <footer className="h-[132px] shrink-0 flex flex-col border-t border-white/[0.08] bg-[#121518]">
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-white/[0.08] px-3">
        <IconButton title={t('Khung trước', 'Previous frame')} onClick={() => stepFrame(-1)}>
          <SkipBack size={14} strokeWidth={1.75} />
        </IconButton>
        <button
          type="button"
          onClick={() => setPlaying(!isPlaying)}
          title={isPlaying ? t('Tạm dừng', 'Pause') : t('Phát', 'Play')}
          aria-label={isPlaying ? t('Tạm dừng', 'Pause') : t('Phát', 'Play')}
          className="grid h-7 w-9 place-items-center rounded-md border border-white/[0.16] bg-[#171B1F] text-[#ECEEEE] hover:border-white/[0.24]"
        >
          {isPlaying ? <Pause size={14} strokeWidth={1.75} /> : <Play size={14} strokeWidth={1.75} />}
        </button>
        <IconButton title={t('Khung sau', 'Next frame')} onClick={() => stepFrame(1)}>
          <SkipForward size={14} strokeWidth={1.75} />
        </IconButton>
        <IconButton title={t('Lặp lại', 'Loop')} onClick={() => setLoop(!loop)} active={loop}>
          <Repeat size={14} strokeWidth={1.75} />
        </IconButton>

        <span ref={timecodeRef} className="ml-2 font-mono-tabular text-[12px] text-[#ECEEEE]">
          00:00:00 / 00:00:00
        </span>
        {clips.length>0&&<select aria-label={t('Thử chuyển động','Test motion')}
          className="ml-2 min-w-0 max-w-40 rounded border border-white/10 bg-[#191F21] px-2 py-1 text-xs text-[#3DC2AE]"
          value={activeClip} onChange={e=>{useStudioStore.getState().setCanonicalPose('rest');selectClip(e.target.value);setPlaying(true);}}>
          {clips.map(c=><option key={c.name} value={c.name}>{labels[c.name]??c.name}</option>)}
        </select>}

        <div className="ml-auto flex items-center gap-1">
          <span className="mr-1 text-[11px] text-[#677078]">{t('Tốc độ', 'Speed')}</span>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpeed(s)}
              className={`h-6 rounded px-1.5 text-[11px] font-mono-tabular ${
                speed === s ? 'bg-white/[0.08] text-[#ECEEEE]' : 'text-[#677078] hover:text-[#9BA3AA]'
              }`}
            >
              {s}x
            </button>
          ))}
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title={t('Thu gọn', 'Collapse')}
            className="ml-2 grid h-6 w-6 place-items-center rounded text-[#9BA3AA] hover:bg-white/[0.04] hover:text-[#ECEEEE]"
          >
            <ChevronDown size={15} strokeWidth={1.75} />
          </button>
        </div>
      </div>
      <div className="relative flex-1 min-h-0">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full cursor-ew-resize touch-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            draggingRef.current = true;
            wasPlayingRef.current = useStudioStore.getState().isPlaying;
            if (wasPlayingRef.current) setPlaying(false);
            seekTo(timeFromPointer(e.clientX));
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) seekTo(timeFromPointer(e.clientX));
          }}
          onPointerUp={(e) => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            e.currentTarget.releasePointerCapture(e.pointerId);
            if (wasPlayingRef.current) setPlaying(true);
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
        />
      </div>
    </footer>
  );
}
