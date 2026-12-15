import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Box, Grid3x3, Layers, Scan, ScanFace, Upload, Play, Pause, RotateCcw } from 'lucide-react';
import type { CameraPresetId, ShadingMode } from '@vigil/model-schema';
import { registerViewportEngine, useStudioStore, viewportClock } from '../store/studioStore';
import { ModelViewportEngine } from './ModelViewportEngine';
import { computeBoneRegionStats } from './boneClassifier';
import { CompareOverlay } from './CompareOverlay';

const CAMERA_PRESETS: { id: CameraPresetId; label: string }[] = [
  { id: '3q', label: '3/4' },
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'L' },
  { id: 'right', label: 'R' },
  { id: 'face', label: 'Face' },
  { id: 'top', label: 'Top' },
];

const SHADING_MODES: { id: ShadingMode; en: string; vi: string }[] = [
  { id: 'pbr', en: 'PBR', vi: 'PBR' },
  { id: 'albedo', en: 'Source color', vi: 'Màu gốc' },
  { id: 'part-id', en: 'Part-ID', vi: 'Phân vùng' },
  { id:'provenance', en:'Inferred (orange)', vi:'Suy đoán (cam)' },
  { id: 'weight-heatmap', en: 'Weights', vi: 'Weights' },
  { id: 'wireframe', en: 'Wire', vi: 'Lưới' },
  { id: 'clay', en: 'Clay', vi: 'Đất sét' },
  { id: 'uv', en: 'UV', vi: 'UV' },
];

function MotionPreview(){
  const clips=useStudioStore(s=>s.loadedRuntime.clips);
  const active=useStudioStore(s=>s.activeClip);
  const playing=useStudioStore(s=>s.isPlaying);
  const pose=useStudioStore(s=>s.canonicalPose);
  const speed=useStudioStore(s=>s.playbackSpeed);
  const vi=useStudioStore(s=>s.uiLang==='vi');
  const loading=useStudioStore(s=>s.loadedRuntime.loading);
  if(loading||!clips.length)return null;
  const names:Record<string,string>=vi?
    {Idle_Breathing:'Đứng nghỉ',Walk_Cycle:'Đi bộ',Run_Cycle:'Chạy',Climb_Cycle:'Leo trèo',Squat_Test:'Ngồi xổm',Jump_Cycle:'Nhảy',Hand_Grip:'Nắm tay'}:
    {Idle_Breathing:'Idle',Walk_Cycle:'Walk',Run_Cycle:'Run',Climb_Cycle:'Climb',Squat_Test:'Squat',Jump_Cycle:'Jump',Hand_Grip:'Grip'};
  const start=(name:string,restart=false)=>{
    const st=useStudioStore.getState();
    if(pose!=='rest')st.setCanonicalPose('rest');
    if(speed<=0)st.setPlaybackSpeed(1);
    st.setActiveClip(name);
    if(restart)st.triggerSeek(0);
    st.setPlaying(true);
  };
  const running=playing&&pose==='rest'&&speed>0;
  const style='shrink-0 rounded px-2 py-1.5 hover:bg-white/10';
  return <div role="group" aria-label={vi?'Xem thử hành động':'Motion preview'}
    className="absolute bottom-3 left-1/2 z-20 flex max-w-[96%] -translate-x-1/2 items-center gap-1 overflow-x-auto whitespace-nowrap rounded-lg border border-white/10 bg-[#121518]/95 p-1 text-xs text-[#DDE5E6]">
    <button type="button" className={style+' text-[#62d6c2]'} aria-label={running?(vi?'Tạm dừng':'Pause'):(vi?'Phát':'Play')}
      onClick={()=>running?useStudioStore.getState().setPlaying(false):start(active||clips[0].name)}>
      {running?<Pause size={15}/>:<Play size={15}/>}</button>
    <button type="button" className={style} aria-label={vi?'Phát lại':'Replay'} onClick={()=>start(active||clips[0].name,true)}><RotateCcw size={14}/></button>
    {clips.map(({name})=><button type="button" key={name} data-motion={name}
      aria-pressed={active===name&&pose==='rest'} className={style+' aria-pressed:bg-[#153936] aria-pressed:text-[#62d6c2]'}
      onClick={()=>start(name,active===name)}>{names[name]??name}</button>)}
    <select className="bg-[#1b2328] p-1" aria-label={vi?'Tốc độ xem thử':'Preview speed'} value={speed}
      onChange={e=>useStudioStore.getState().setPlaybackSpeed(Number(e.target.value))}>
      {[...new Set([.25,.5,1,1.5,2,speed])].sort((a,b)=>a-b).map(v=><option key={v} value={v}>{v}×</option>)}
    </select>
  </div>;
}

export function ThreeViewport() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<ModelViewportEngine | null>(null);
  const hudRef = useRef<{ fps: HTMLSpanElement | null; tris: HTMLSpanElement | null; bones: HTMLSpanElement | null; morphs: HTMLSpanElement | null }>({
    fps: null,
    tris: null,
    bones: null,
    morphs: null,
  });
  const [dragOver, setDragOver] = useState(false);

  const autoLOD=useStudioStore(s=>s.generationConfig.generateLODs);
  const update=useStudioStore(s=>s.updateGenerationConfig);
  const uiLang = useStudioStore((s) => s.uiLang);
  const shadingMode = useStudioStore((s) => s.materialState.shadingMode);
  const showSkeleton = useStudioStore((s) => s.materialState.showSkeleton);
  const showGrid = useStudioStore((s) => s.materialState.showGrid);
  const compareMode = useStudioStore((s) => s.compareState.mode);
  const brushEnabled = useStudioStore((s) => s.magicBrush.enabled);
  const updateMaterialState = useStudioStore((s) => s.updateMaterialState);
  const triggerCameraPreset = useStudioStore((s) => s.triggerCameraPreset);
  const importLocalGlbFile = useStudioStore((s) => s.importLocalGlbFile);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fmt = new Intl.NumberFormat('en-US');
    const engine = new ModelViewportEngine(canvas, {
      onTelemetry: (t) => {
        const h = hudRef.current;
        if (h.fps) h.fps.textContent = t.fps.toFixed(0).padStart(3, ' ');
        if (h.tris) h.tris.textContent = fmt.format(t.triangles);
        if (h.bones) h.bones.textContent = String(t.bones);
        if (h.morphs) h.morphs.textContent = String(t.morphs);
      },
      onFrameTime: (time, duration) => {
        viewportClock.currentTime = time;
        viewportClock.duration = duration;
      },
      onBrushStrokeCount: (count) => {
        useStudioStore.getState().updateMagicBrush({ strokeCount: count });
      },
    });
    engineRef.current = engine;
    registerViewportEngine(engine);

    // ---- initial imperative sync
    const applyMaterial = (ms: ReturnType<typeof useStudioStore.getState>['materialState']) => {
      engine.setShadingMode(ms.shadingMode);
      engine.setLightingPreset(ms.lightingPreset);
      engine.setLightIntensities({ exposure: ms.exposure, key: ms.keyIntensity, rim: ms.rimIntensity, fill: ms.fillIntensity });
      engine.setMaterialShift(ms.roughnessShift, ms.metalnessShift);
      engine.setShowGrid(ms.showGrid);
      engine.setAutoRotate(ms.autoRotate);
      engine.setShowSkeleton(ms.showSkeleton);
    };
    const s0 = useStudioStore.getState();
    applyMaterial(s0.materialState);
    engine.setFullMesh(!s0.generationConfig.generateLODs);
    engine.setPlaying(s0.isPlaying);
    engine.setSpeed(s0.playbackSpeed);
    engine.setLoop(s0.loopAnimation);
    engine.setHiddenBoneRegions(s0.hiddenBoneRegions);
    engine.setSelectedBone(s0.selectedBoneName);
    engine.setPartSelection(s0.selectedPartName, s0.isolatedPartName);
    engine.setMagicBrush(s0.magicBrush);
    engine.setCanonicalPose(s0.canonicalPose);

    // ---- model loading
    let loadSeq = 0;
    let loadedUrl = '';
    const loadActive = (state: ReturnType<typeof useStudioStore.getState>) => {
      const model = state.models.find((m) => m.id === state.activeModelId);
      const url = model?.glbUrl ?? '';
      if (url === loadedUrl) return;
      if (!url) {
        ++loadSeq;
        loadedUrl = '';
        engine.clearModel();
        viewportClock.clipName = '';
        viewportClock.currentTime = viewportClock.duration = 0;
        return;
      }
      loadedUrl = url;
      const seq = ++loadSeq;
      state.setLoadedRuntime({ loading: true, error: null });
      engine
        .loadModel(url)
        .then((meta) => {
          if (seq !== loadSeq) return;
          const st = useStudioStore.getState();
          engine.setHiddenMeshes(st.hiddenMeshes);
          engine.setMorphWeights(st.morphWeights);
          st.setLoadedRuntime({
            loading: false,
            error: null,
            triangles: meta.triangles,
            vertices: meta.vertices,
            boneCount: meta.bones.length,
            morphCount: meta.morphNames.length,
            maxBoneInfluences: meta.maxBoneInfluences,
            meshes: meta.meshes,
            boneNames: meta.boneNames,
            clips: meta.clips,
            morphNames: meta.morphNames,
            boneRegions: computeBoneRegionStats(meta.bones, new Set(st.hiddenBoneRegions)),
            partSegments: meta.partSegments,
          });
          const clipNames = meta.clips.map((c) => c.name);
          if (st.activeClip && clipNames.includes(st.activeClip)) {
            engine.playClip(st.activeClip);
            viewportClock.clipName = st.activeClip;
          } else if (clipNames.length) {
            st.setActiveClip(clipNames[0]); // subscription below plays it
          } else {
            viewportClock.clipName = '';
            viewportClock.currentTime = 0;
            viewportClock.duration = 0;
          }
        })
        .catch((err: unknown) => {
          if (seq !== loadSeq) return;
          loadedUrl = '';
          useStudioStore.getState().setLoadedRuntime({
            loading: false,
            error: err instanceof Error ? err.message : String(err),
          });
        });
    };
    loadActive(s0);

    // ---- store subscription (no React re-render path)
    const unsub = useStudioStore.subscribe((state, prev) => {
      if(state.generationConfig.generateLODs!==prev.generationConfig.generateLODs)
        engine.setFullMesh(!state.generationConfig.generateLODs);
      if (state.models !== prev.models || state.activeModelId !== prev.activeModelId) loadActive(state);
      if (state.materialState !== prev.materialState) applyMaterial(state.materialState);
      if (state.cameraPresetTrigger.seq !== prev.cameraPresetTrigger.seq) engine.setCameraPreset(state.cameraPresetTrigger.preset);
      if (state.activeClip !== prev.activeClip) {
        engine.playClip(state.activeClip);
        viewportClock.clipName = state.activeClip;
      }
      if (state.isPlaying !== prev.isPlaying) engine.setPlaying(state.isPlaying);
      if (state.playbackSpeed !== prev.playbackSpeed) engine.setSpeed(state.playbackSpeed);
      if (state.loopAnimation !== prev.loopAnimation) engine.setLoop(state.loopAnimation);
      if (state.seekRequest && state.seekRequest.seq !== prev.seekRequest?.seq) {
        engine.seekTime(state.seekRequest.time);
        viewportClock.currentTime = state.seekRequest.time;
      }
      if (state.morphWeights !== prev.morphWeights) engine.setMorphWeights(state.morphWeights);
      if (state.hiddenMeshes !== prev.hiddenMeshes) engine.setHiddenMeshes(state.hiddenMeshes);
      if (state.hiddenBoneRegions !== prev.hiddenBoneRegions) {
        engine.setHiddenBoneRegions(state.hiddenBoneRegions);
        state.setLoadedRuntime({ boneRegions: engine.getBoneRegionStats() });
      }
      if (state.selectedBoneName !== prev.selectedBoneName) engine.setSelectedBone(state.selectedBoneName);
      if (state.selectedPartName !== prev.selectedPartName || state.isolatedPartName !== prev.isolatedPartName) {
        engine.setPartSelection(state.selectedPartName, state.isolatedPartName);
      }
      if (state.magicBrush !== prev.magicBrush) engine.setMagicBrush(state.magicBrush);
      if (state.magicBrushUndoSeq !== prev.magicBrushUndoSeq) engine.undoMagicBrush();
      if (state.canonicalPose !== prev.canonicalPose) engine.setCanonicalPose(state.canonicalPose);
    });

    return () => {
      unsub();
      loadSeq++;
      registerViewportEngine(null);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = Array.from(e.dataTransfer.files).find((f) => /\.(glb|gltf)$/i.test(f.name));
    if (file) importLocalGlbFile(file);
  };

  const t = (en: string, vi: string) => (uiLang === 'vi' ? vi : en);
  const showCompare = compareMode !== 'off';

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#0B0D0F] select-none"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={onDrop}
    >
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 block h-full w-full outline-none ${brushEnabled ? 'cursor-crosshair' : ''}`}
      />

      {showCompare && <CompareOverlay />}
      {!brushEnabled&&!showCompare&&<MotionPreview/>}

      {brushEnabled && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-20 rounded border border-[#3DC2AE]/40 bg-[#121518]/90 px-2.5 py-1 text-[11px] text-[#3DC2AE]">
          {t('Magic Brush: Left-drag to paint · Right-drag or Alt to orbit', 'Magic Brush: Kéo trái để tô · Chuột phải hoặc Alt để xoay')}
        </div>
      )}

      {/* Top-left toolbar */}
      <div className="absolute left-3 top-3 z-20 flex flex-col gap-1.5">
        <div className="flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-[#121518]/90 p-0.5">
          <Scan className="mx-1.5 h-3.5 w-3.5 text-white/40" aria-hidden />
          {CAMERA_PRESETS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => triggerCameraPreset(c.id)}
              className="rounded px-2 py-1 font-['IBM_Plex_Sans'] text-[11px] font-medium text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              {c.id === 'face' ? <ScanFace className="inline h-3.5 w-3.5" aria-label="Face" /> : c.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-0.5 rounded-md border border-white/[0.08] bg-[#121518]/90 p-0.5">
          <Layers className="mx-1.5 h-3.5 w-3.5 text-white/40" aria-hidden />
          {SHADING_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={shadingMode === m.id}
              onClick={() => updateMaterialState({ shadingMode: m.id })}
              className={`rounded px-2 py-1 font-['IBM_Plex_Sans'] text-[11px] font-medium transition-colors ${
                shadingMode === m.id ? 'bg-[#3DC2AE]/15 text-[#3DC2AE]' : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {t(m.en, m.vi)}
            </button>
          ))}
          <span className="mx-0.5 h-4 w-px bg-white/[0.08]" />
          <button
            type="button"
            title={t('Skeleton', 'Khung xương')}
            aria-pressed={showSkeleton}
            onClick={() => updateMaterialState({ showSkeleton: !showSkeleton })}
            className={`rounded p-1 transition-colors ${showSkeleton ? 'text-[#3DC2AE]' : 'text-white/50 hover:text-white'}`}
          >
            <Box className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={t('Grid', 'Lưới nền')}
            aria-pressed={showGrid}
            onClick={() => updateMaterialState({ showGrid: !showGrid })}
            className={`rounded p-1 transition-colors ${showGrid ? 'text-[#3DC2AE]' : 'text-white/50 hover:text-white'}`}
          >
            <Grid3x3 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Top-right telemetry HUD */}
      <div className="pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-3 rounded-md border border-white/[0.08] bg-[#121518]/90 px-3 py-1.5 font-['JetBrains_Mono'] text-[11px] tabular-nums text-white/50">
        <button type="button" className="pointer-events-auto text-[#3DC2AE] hover:text-white"
          aria-pressed={!autoLOD} onClick={()=>update({generateLODs:!autoLOD})}
          title={t('Toggle full detail or distance-based preview. FPS is uncapped.',
            'Đổi giữa toàn bộ lưới và giảm chi tiết theo khoảng cách. Không khóa FPS.')}>
          {autoLOD?t('Auto LOD','LOD tự động'):t('Full mesh','Toàn bộ lưới')}
        </button>
        <span>FPS <span ref={(el) => { hudRef.current.fps = el; }} className="text-[#3DC2AE]">--</span></span>
        <span className="h-3 w-px bg-white/[0.08]" />
        <span>TRIS <span ref={(el) => { hudRef.current.tris = el; }} className="text-white/85">0</span></span>
        <span className="h-3 w-px bg-white/[0.08]" />
        <span>BONES <span ref={(el) => { hudRef.current.bones = el; }} className="text-white/85">0</span></span>
        <span className="h-3 w-px bg-white/[0.08]" />
        <span>MORPHS <span ref={(el) => { hudRef.current.morphs = el; }} className="text-white/85">0</span></span>
      </div>

      {dragOver && (
        <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[#3DC2AE]/60 bg-[#0B0D0F]/70">
          <Upload className="h-6 w-6 text-[#3DC2AE]" />
          <span className="font-['IBM_Plex_Sans'] text-sm text-white/80">{t('Drop .glb to load', 'Thả file .glb để tải')}</span>
        </div>
      )}
    </div>
  );
}

export default ThreeViewport;
