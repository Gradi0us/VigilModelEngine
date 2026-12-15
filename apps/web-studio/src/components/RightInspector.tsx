import { useMemo, useState, type ReactNode } from 'react';
import { Eye, EyeOff, Focus, Grid3x3, Loader2, Paintbrush, Play, RotateCcw, Search, SunDim, Sparkles, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  ENGINE_BACKENDS,
  RIG_REGION_META,
  RIG_TIER_PRESETS,
  SEMANTIC_PART_META,
  type CameraPresetId,
  type CanonicalPoseId,
  type LightingPresetId,
  type RigRegionKey,
  type RigTierId,
  type ShadingMode,
} from '@vigil/model-schema';
import { selectActiveModel, useReferenceInputs, useStudioStore } from '../store/studioStore';
import { notifyBridgeActive, refineModelParts, runDelightTexture, runRetopo, startGeneration, subscribeJobEvents } from '../lib/apiClient';
import { formatCount, tx, useTx } from '../lib/i18n';

/* ---------- primitives ---------- */

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-b border-white/[0.08] px-3 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold text-[#9BA3AA]">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between py-1 text-[12px] text-[#ECEEEE]">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-4 w-7 rounded-full transition-colors ${checked ? 'bg-[#3DC2AE]/70' : 'bg-white/[0.12]'}`}
      >
        <span
          className={`absolute top-0.5 left-0 h-3 w-3 rounded-full bg-[#ECEEEE] transition-transform ${checked ? 'translate-x-3.5' : 'translate-x-0.5'}`}
        />
      </button>
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}

function Slider({ label, value, min, max, step, onChange, format = (v) => v.toFixed(2) }: SliderProps) {
  return (
    <div className="py-1">
      <div className="mb-1 flex justify-between gap-2 text-[11px]">
        <span className="truncate text-[#9BA3AA]">{label}</span>
        <span className="font-mono-tabular text-[#ECEEEE]">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1 w-full cursor-pointer accent-[#9BA3AA]"
      />
    </div>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={`h-6 rounded border px-2 text-[11px] ${
            value === o.id
              ? 'border-white/[0.24] bg-white/[0.08] text-[#ECEEEE]'
              : 'border-white/[0.08] text-[#9BA3AA] hover:border-white/[0.16]'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-white/[0.08] bg-[#171B1F] px-2 py-1.5">
      <div className="text-[10px] text-[#677078]">{label}</div>
      <div className="font-mono-tabular text-[13px] text-[#ECEEEE]">{value}</div>
    </div>
  );
}

function VisibilityIcon({ hidden }: { hidden: boolean }) {
  return hidden ? (
    <EyeOff size={12} strokeWidth={1.75} className="text-[#677078]" />
  ) : (
    <Eye size={12} strokeWidth={1.75} className="text-[#9BA3AA]" />
  );
}

const inputCls =
  'h-7 w-full rounded border border-white/[0.08] bg-[#171B1F] px-2 text-[12px] text-[#ECEEEE] outline-none hover:border-white/[0.16] focus:border-white/[0.24]';

const POSES: { id: CanonicalPoseId; vi: string; en: string }[] = [
  { id: 'rest', vi: 'Rest', en: 'Rest' },
  { id: 'a-pose', vi: 'A-Pose', en: 'A-Pose' },
  { id: 't-pose', vi: 'T-Pose', en: 'T-Pose' },
];

function PoseSelector() {
  const t = useTx();
  const pose = useStudioStore((s) => s.canonicalPose);
  const setPose = useStudioStore((s) => s.setCanonicalPose);
  return <Segmented value={pose} options={POSES.map((p) => ({ id: p.id, label: t(p.vi, p.en) }))} onChange={setPose} />;
}

function PrimaryButton({ busy, disabled, onClick, icon, label }: { busy?: boolean; disabled?: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={onClick}
      className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#3DC2AE] text-[13px] font-semibold text-[#0B0D0F] hover:bg-[#32B09D] disabled:cursor-not-allowed disabled:opacity-40"
    >
      {busy ? <Loader2 size={15} strokeWidth={1.75} className="animate-spin" /> : icon}
      {label}
    </button>
  );
}

/** Adds a server-produced variant to the library, activates it and syncs the DCC bridge. */
function adoptVariant(model: { id: string; glbUrl: string; name: string }): void {
  const s = useStudioStore.getState();
  const record = s.models.find((m) => m.id === model.id);
  if (!record) return;
  s.setActiveModel(record.id);
  void notifyBridgeActive({ modelId: record.id, glbUrl: record.glbUrl, name: record.name });
}

/* ---------- Generate ---------- */

function trackJobEvents(jobId: string, okVi: string, okEn: string): void {
  const store = useStudioStore.getState();
  store.setActiveJob({ jobId, status: 'queued', progress: 0, stageLabel: tx('Đang xếp hàng', 'Queued'), logs: [] });
  subscribeJobEvents(
    jobId,
    (event) => {
      const s = useStudioStore.getState();
      s.setActiveJob(event);
      if (event.status === 'completed' && event.resultModel) {
        s.addModel(event.resultModel);
        s.setActiveModel(event.resultModel.id);
        toast.success(tx(okVi, okEn));
      } else if (event.status === 'failed') {
        toast.error(event.error ?? tx('Tác vụ thất bại', 'Job failed'));
      }
    },
    (message) => {
      const s = useStudioStore.getState();
      if (s.activeJob?.jobId === jobId) s.setActiveJob({ ...s.activeJob, status: 'failed', error: message });
      toast.error(message);
    },
  );
}

async function runGeneration(gemma?:boolean|File): Promise<void> {
  const inputs = useReferenceInputs.getState().inputs;
  if (!inputs.front) {
    toast.error(tx('Cần ảnh mặt trước', 'A front reference image is required'));
    return;
  }
  const store = useStudioStore.getState();
  try {
    const { jobId } = await startGeneration({
      config: { ...store.generationConfig, canonicalPose: store.canonicalPose },
      gemma,
      front: inputs.front.file,
      back: inputs.back?.file,
      left: inputs.left?.file,
      face: inputs.face?.file,
      cloud: store.cloudSettings,
    });
    trackJobEvents(jobId, 'Tạo mô hình hoàn tất', 'Model generation complete');
  } catch (err) {
    toast.error(err instanceof Error ? err.message : String(err));
  }
}

function GenerateTab() {
  const t = useTx();
  const config = useStudioStore((s) => s.generationConfig);
  const update = useStudioStore((s) => s.updateGenerationConfig);
  const apiOnline = useStudioStore((s) => s.apiHealth.online);
  const job = useStudioStore((s) => s.activeJob);
  const front = useReferenceInputs((s) => s.inputs.front);
  const [gemma,setGemma]=useState<boolean|File>(false);
  const portrait = useReferenceInputs((s) => s.inputs.face);
  const backend = ENGINE_BACKENDS.find((b) => b.id === config.backend);
  const busy = job?.status === 'queued' || job?.status === 'running';

  const offline = config.backend === 'vigil-offline';
  const hint = !apiOnline && config.backend !== 'vigil-offline'
    ? t('Engine API ngoại tuyến (cổng 8787).', 'Engine API offline (port 8787).')
    : !front
      ? t('Thêm ảnh mặt trước ở bảng trái.', 'Add a front reference image in the left panel.')
      : backend && !backend.runsLocally
        ? t('Backend đám mây — cấu hình endpoint trong Cài đặt.', 'Cloud backend — configure endpoint in Settings.')
        : t('Sẵn sàng chạy cục bộ.', 'Ready to run locally.');

  return (
    <>
      <Section title={t('Tên nhân vật', 'Character Name')}>
        <input className={inputCls} value={config.name} onChange={(e) => update({ name: e.target.value })} />
      </Section>
      <Section title={t('Backend sinh mô hình', 'Generation Backend')}>
        <div className="space-y-1.5">
          {ENGINE_BACKENDS.map((b) => {
            const active = b.id === config.backend;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => update({ backend: b.id,...(b.id==='vigil-offline'&&!offline?
                  {polyBudget:400000,textureResolution:4096 as const}:b.id!=='vigil-offline'&&offline?
                  {polyBudget:60000,textureResolution:2048 as const}:{}) })}
                className={`w-full rounded-md border p-2 text-left transition-colors ${
                  active ? 'border-white/[0.24] bg-[#171B1F]' : 'border-white/[0.08] hover:border-white/[0.16]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-[#ECEEEE]">{b.name}</span>
                  <span className="shrink-0 rounded border border-white/[0.08] px-1.5 text-[10px] text-[#9BA3AA]">{b.badge}</span>
                </div>
                {active && <p className="mt-1 text-[11px] leading-snug text-[#9BA3AA]">{t(b.descriptionVi, b.descriptionEn)}</p>}
              </button>
            );
          })}
        </div>
      </Section>
      <Section title={t('Tư thế chuẩn', 'Canonical Pose')}>
        <PoseSelector />
      </Section>
      <Section title={t('Cấu hình', 'Configuration')}>
        <div className="space-y-2">
          {offline && <>
            <Toggle label="V6.5 · Desktop HQ (Multi-GPU)" checked={!!gemma} onChange={setGemma} />
            {gemma && <div className="space-y-1 text-[11px] text-[#9BA3AA]">
              <p>{t('V6.5: Gemma, YOLO26, DA3/DA2 đa GPU, Real-PLKSR và tự kiểm chứng họa tiết mặt sau. Nạp JSON để dùng lại.', 'V6.5: Local Gemma, YOLO26, multi-GPU DA3/DA2, Real-PLKSR and self-validated rear pattern recovery. Import JSON to reuse a scan.')}</p>
              <input type="file" accept=".json" aria-label="Gemma JSON" className="w-full" onChange={e=>setGemma(e.target.files?.[0]??true)} />
            </div>}
            <Slider label={t('Độ sâu thân', 'Torso depth')} min={.85} max={1.3} value={config.bodyDepth ?? 1} step={.025} onChange={bodyDepth=>update({bodyDepth})} format={v=>Math.round(v*100)+'%'} />
            <Slider label={t('Khoảng hở tà áo', 'Panel clearance')} min={4} max={22} value={config.panelGapMm ?? 10} step={1} onChange={panelGapMm=>update({panelGapMm})} format={v=>v+' mm'} />
            <Slider label={t('Độ xòe gấu áo', 'Hem flare')} min={.9} max={1.35} value={config.hemFlare ?? 1} step={.025} onChange={hemFlare=>update({hemFlare})} />
            <Slider label={t('Độ mở vạt trước', 'Front opening')} min={.12} max={.8} value={config.seamOpening ?? .37} step={.01} onChange={seamOpening=>update({seamOpening})} format={v=>Math.round(v*180/Math.PI)+'°'} />
          </>}
          {offline && <>
            <div className="flex gap-1">
              {([300000,400000,500000] as const).map((value,i)=>
                <button key={value} className={'flex-1 rounded border px-1 py-2 text-xs '+(value===config.polyBudget?'border-teal-400 text-teal-300':'border-zinc-700')}
                  onClick={()=>update({polyBudget:value,quality:([ 'high','ultra','maximum'] as const)[i]})}>{value/1000}K</button>)}
            </div>
            <Toggle label={t('Bù chi tiết vùng khuất','Recover hidden fabric')} checked={config.detailRecovery!==false} onChange={detailRecovery=>update({detailRecovery})}/>
            <Toggle label={t('Tự giảm lưới khi xem xa','Automatic preview LOD')} checked={config.generateLODs!==false} onChange={generateLODs=>update({generateLODs})}/>
            {gemma===true&&<Slider label={t('Vòng kiểm tra Gemma','Gemma review passes')} min={0} max={3} step={1} value={config.gemmaReviewPasses??2} onChange={v=>update({gemmaReviewPasses:v as 0|1|2|3})} format={String}/>}
          </>}
          {offline ? <p className="text-xs text-[#9BA3AA]">{t('Khung xương 53 khớp · Đứng, đi và nắm tay', '53 joints · Idle, walk and grip')}</p> : <>
          <label className="block text-[11px] text-[#9BA3AA]">
            {t('Cấp rig', 'Rig tier')}
            <select
              className={`${inputCls} mt-1`}
              value={config.rigTier}
              onChange={(e) => update({ rigTier: e.target.value as RigTierId })}
            >
              {RIG_TIER_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {t(p.nameVi, p.nameEn)}
                </option>
              ))}
            </select>
          </label>
          </>}
          <label className="block text-[11px] text-[#9BA3AA]">
            {t('Độ phân giải texture', 'Texture resolution')}
            <select
              className={`${inputCls} mt-1 font-mono-tabular`}
              value={config.textureResolution}
              onChange={(e) => update({ textureResolution: Number(e.target.value) as 1024 | 2048 | 4096 | 8192 })}
            >
              {(offline?[1024,2048,4096,8192]:[1024,2048,4096]).map((r) => (
                <option key={r} value={r}>
                  {r} px
                </option>
              ))}
            </select>
          </label>
          <Slider
            label={t('Ngân sách tam giác', 'Triangle budget')}
            value={config.polyBudget}
            min={10000}
            max={offline?500000:200000}
            step={5000}
            onChange={(v) => update({ polyBudget: v })}
            format={formatCount}
          />
          {<Toggle label={t('Mô phỏng vải', 'Cloth simulation')} checked={config.enableClothSim} onChange={(v) => update({ enableClothSim: v })} />}
          <Toggle label="Hair cards" checked={config.enableHairCards} onChange={(v) => update({ enableHairCards: v })} />
          <Toggle
            label={t('Giữ nét khuôn mặt', 'Preserve face likeness')}
            checked={config.preserveFaceLikeness}
            onChange={(v) => update({ preserveFaceLikeness: v })}
          />
            {offline && config.preserveFaceLikeness && (
              <p className="text-[11px] leading-4 text-[#9BA3AA]">
                {portrait ? t('Ưu tiên quét ảnh cận mặt. Nếu không nhận diện được, dùng ảnh toàn thân.', 'Scan the portrait first, then try the full figure.') :
                 t('Quét mặt từ ảnh gốc. Có thể thêm ảnh cận chính diện vào ô Mặt để giữ chi tiết mắt và môi.', 'Scanning the original image. Add a close-up in Face for finer eye and lip detail.')}
              </p>
            )}
          {!offline && <Toggle
            label={t('Tự làm nét chi tiết mờ bằng AI', 'Auto AI part sharpening')}
            checked={config.enableAutoPartRefine ?? true}
            onChange={(v) => update({ enableAutoPartRefine: v })}
          />}
        </div>
      </Section>
      <div className="p-3">
        <button
          type="button"
          disabled={busy || !front || (!apiOnline && config.backend !== 'vigil-offline')}
          onClick={() => void runGeneration(offline && gemma)}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#3DC2AE] text-[13px] font-semibold text-[#0B0D0F] hover:bg-[#32B09D] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Sparkles size={15} strokeWidth={1.75} />
          {busy ? t('Đang tạo...', 'Generating...') : t('Tạo mô hình 3D', 'Generate 3D Model')}
        </button>
        <p className="mt-2 text-[11px] text-[#677078]">{hint}</p>
      </div>
    </>
  );
}

/* ---------- shared constants ---------- */

const LIGHTING: { id: LightingPresetId; vi: string; en: string }[] = [
  { id: 'studio-neutral', vi: 'Studio trung tính', en: 'Studio Neutral' },
  { id: 'rim-dramatic', vi: 'Viền kịch tính', en: 'Rim Dramatic' },
  { id: 'warm-daylight', vi: 'Nắng ấm', en: 'Warm Daylight' },
  { id: 'flat-inspection', vi: 'Phẳng kiểm tra', en: 'Flat Inspection' },
];

const CAMERAS: { id: CameraPresetId; vi: string; en: string }[] = [
  { id: '3q', vi: '3/4', en: '3/4' },
  { id: 'front', vi: 'Trước', en: 'Front' },
  { id: 'back', vi: 'Sau', en: 'Back' },
  { id: 'left', vi: 'Trái', en: 'Left' },
  { id: 'right', vi: 'Phải', en: 'Right' },
  { id: 'face', vi: 'Mặt', en: 'Face' },
  { id: 'top', vi: 'Trên', en: 'Top' },
];

function CameraSection() {
  const t = useTx();
  const cameraPreset = useStudioStore((s) => s.cameraPresetTrigger.preset);
  const triggerCamera = useStudioStore((s) => s.triggerCameraPreset);
  return (
    <Section title="Camera">
      <div className="flex flex-wrap gap-1">
        {CAMERAS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => triggerCamera(c.id)}
            className={`h-6 rounded border px-2.5 text-[11px] ${
              cameraPreset === c.id
                ? 'border-[#3DC2AE]/60 bg-[#3DC2AE]/[0.14] text-[#3DC2AE]'
                : 'border-white/[0.08] text-[#9BA3AA] hover:border-white/[0.16]'
            }`}
          >
            {t(c.vi, c.en)}
          </button>
        ))}
      </div>
    </Section>
  );
}

/* ---------- Segment ---------- */

function SegmentTab() {
  const t = useTx();
  const runtime = useStudioStore((s) => s.loadedRuntime);
  const shadingMode = useStudioStore((s) => s.materialState.shadingMode);
  const updateMaterial = useStudioStore((s) => s.updateMaterialState);
  const hiddenMeshes = useStudioStore((s) => s.hiddenMeshes);
  const toggleMesh = useStudioStore((s) => s.toggleMeshVisibility);
  const selectedPart = useStudioStore((s) => s.selectedPartName);
  const setSelectedPart = useStudioStore((s) => s.setSelectedPart);
  const isolatedPart = useStudioStore((s) => s.isolatedPartName);
  const toggleIsolate = useStudioStore((s) => s.toggleIsolatePart);

  const groups = useMemo(() => {
    const order = Object.keys(SEMANTIC_PART_META) as (keyof typeof SEMANTIC_PART_META)[];
    return order
      .map((cat) => ({ cat, parts: runtime.partSegments.filter((p) => p.category === cat) }))
      .filter((g) => g.parts.length > 0);
  }, [runtime.partSegments]);

  return (
    <>
      <Section title={t('Hiển thị phân vùng', 'Segmentation View')}>
        <Toggle
          label={t('Xem màu phân vùng (Part-ID)', 'Show part colors (Part-ID)')}
          checked={shadingMode === 'part-id'}
          onChange={(v) => updateMaterial({ shadingMode: v ? 'part-id' : 'pbr' })}
        />
        <div className="mt-1 grid grid-cols-2 gap-1.5">
          <Stat label={t('Phân vùng', 'Parts')} value={String(runtime.partSegments.length)} />
          <Stat label={t('Nhóm ngữ nghĩa', 'Semantic groups')} value={String(groups.length)} />
        </div>
      </Section>
      <Section
        title={t('Danh sách phân vùng', 'Semantic Parts')}
        right={
          isolatedPart ? (
            <button type="button" onClick={() => toggleIsolate(isolatedPart)} className="text-[10px] text-[#9BA3AA] hover:text-[#ECEEEE]">
              {t('Bỏ cô lập', 'Clear isolate')}
            </button>
          ) : undefined
        }
      >
        {groups.length === 0 ? (
          <p className="text-[11px] text-[#677078]">
            {runtime.loading ? t('Đang tải...', 'Loading...') : t('Mô hình chưa có dữ liệu phân vùng.', 'No part segments for this model.')}
          </p>
        ) : (
          <div className="space-y-2.5">
            {groups.map(({ cat, parts }) => {
              const meta = SEMANTIC_PART_META[cat];
              return (
                <div key={cat}>
                  <div className="mb-1 flex items-center gap-2 text-[11px]">
                    <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: meta.color }} />
                    <span className="flex-1 text-[#ECEEEE]">{t(meta.labelVi, meta.labelEn)}</span>
                    <span className="font-mono-tabular text-[10px] text-[#677078]">{parts.length}</span>
                  </div>
                  <ul className="space-y-0.5">
                    {parts.map((part) => {
                      const hidden = hiddenMeshes.includes(part.meshName);
                      const isolated = isolatedPart === part.meshName;
                      const selected = selectedPart === part.meshName;
                      return (
                        <li
                          key={part.id}
                          className={`flex items-center gap-1.5 rounded px-1.5 py-1 text-[11px] ${selected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'}`}
                        >
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: part.color }} />
                          <button
                            type="button"
                            onClick={() => setSelectedPart(selected ? null : part.meshName)}
                            className={`flex-1 truncate text-left font-mono-tabular ${hidden ? 'text-[#677078]' : 'text-[#ECEEEE]'}`}
                          >
                            {part.meshName}
                          </button>
                          <span className="font-mono-tabular text-[10px] text-[#677078]">{formatCount(part.triangles)}</span>
                          <button
                            type="button"
                            onClick={() => toggleMesh(part.meshName)}
                            title={hidden ? t('Hiện', 'Show') : t('Ẩn', 'Hide')}
                            className="grid h-5 w-5 place-items-center rounded hover:bg-white/[0.06]"
                          >
                            <VisibilityIcon hidden={hidden} />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleIsolate(part.meshName)}
                            title={t('Cô lập', 'Isolate')}
                            className={`flex h-5 items-center gap-1 rounded border px-1 text-[10px] ${
                              isolated ? 'border-[#3DC2AE]/60 text-[#3DC2AE]' : 'border-white/[0.08] text-[#9BA3AA] hover:border-white/[0.16]'
                            }`}
                          >
                            <Focus size={10} strokeWidth={1.75} />
                            {t('Cô lập', 'Isolate')}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </Section>
    </>
  );
}

/* ---------- Retopo ---------- */

function RetopoTab() {
  const t = useTx();
  const model = useStudioStore(selectActiveModel);
  const runtime = useStudioStore((s) => s.loadedRuntime);
  const config = useStudioStore((s) => s.retopoConfig);
  const update = useStudioStore((s) => s.updateRetopoConfig);
  const shadingMode = useStudioStore((s) => s.materialState.shadingMode);
  const updateMaterial = useStudioStore((s) => s.updateMaterialState);
  const apiOnline = useStudioStore((s) => s.apiHealth.online);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ before: number; after: number; sec: number } | null>(null);

  const run = async () => {
    if (!model) return;
    if (model.glbUrl.startsWith('blob:')) {
      toast.error(t('Mô hình nhập cục bộ chưa thể retopo trên server.', 'Locally imported models cannot be retopologized server-side.'));
      return;
    }
    setBusy(true);
    try {
      const res = await runRetopo(model.id, model.glbUrl, config);
      useStudioStore.getState().addModel(res.model);
      adoptVariant(res.model);
      setResult({ before: res.beforeTriangles, after: res.afterTriangles, sec: res.durationSec });
      toast.success(t('Retopo hoàn tất', 'Retopology complete'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const delta = result && result.before > 0 ? Math.round(((result.after - result.before) / result.before) * 100) : null;

  return (
    <>
      <Section title={t('Thống kê lưới', 'Mesh Stats')}>
        <div className="grid grid-cols-2 gap-1.5">
          <Stat label={t('Tam giác', 'Triangles')} value={formatCount(runtime.triangles)} />
          <Stat label={t('Đỉnh', 'Vertices')} value={formatCount(runtime.vertices)} />
        </div>
        <div className="mt-1">
          <Toggle
            label={t('Xem khung lưới', 'Wireframe preview')}
            checked={shadingMode === 'wireframe'}
            onChange={(v) => updateMaterial({ shadingMode: v ? 'wireframe' : 'pbr' })}
          />
        </div>
      </Section>
      <Section title="Smart Mesh Retopology">
        <div className="space-y-2">
          <Segmented
            value={config.topology}
            options={[
              { id: 'quad', label: 'Quad-Dominant' },
              { id: 'triangle', label: 'Triangles' },
            ]}
            onChange={(topology) => update({ topology })}
          />
          <Slider
            label={t('Số mặt mục tiêu', 'Target faces')}
            value={config.targetFaces}
            min={5000}
            max={120000}
            step={1000}
            onChange={(v) => update({ targetFaces: v })}
            format={formatCount}
          />
          <Toggle label={t('Đối xứng', 'Symmetry')} checked={config.symmetry} onChange={(v) => update({ symmetry: v })} />
          <Toggle label={t('Giữ UV', 'Preserve UV')} checked={config.preserveUv} onChange={(v) => update({ preserveUv: v })} />
        </div>
      </Section>
      <div className="p-3">
        <PrimaryButton
          busy={busy}
          disabled={!apiOnline || !model}
          onClick={() => void run()}
          icon={<Grid3x3 size={15} strokeWidth={1.75} />}
          label={t('Chạy Smart Retopo (Blender 5.3)', 'Run Smart Retopo (Blender 5.3)')}
        />
        {!apiOnline && <p className="mt-2 text-[11px] text-[#677078]">{t('Cần Engine API.', 'Engine API required.')}</p>}
        {result && (
          <div className="mt-2 flex items-center justify-between rounded border border-white/[0.08] bg-[#171B1F] px-2 py-1.5 font-mono-tabular text-[11px]">
            <span className="text-[#9BA3AA]">
              {formatCount(result.before)} → <span className="text-[#ECEEEE]">{formatCount(result.after)}</span>
            </span>
            {delta !== null && <span className="text-[#3DC2AE]">{delta > 0 ? '+' : ''}{delta}% tris</span>}
            <span className="text-[#677078]">{result.sec.toFixed(1)}s</span>
          </div>
        )}
      </div>
      <CameraSection />
    </>
  );
}

/* ---------- Texture ---------- */

const PBR_CHANNELS: { id: ShadingMode; label: string }[] = [
  { id: 'pbr', label: 'PBR' },
  { id: 'albedo', label: 'Albedo' },
  { id: 'roughness', label: 'Roughness' },
  { id: 'metallic', label: 'Metallic' },
  { id: 'normals', label: 'Normals' },
  { id: 'uv', label: 'UV' },
];

const BRUSH_SWATCHES = ['#3DC2AE', '#ECEEEE', '#0B0D0F', '#E0705E', '#E0A050', '#6FB3F2'];

function TextureTab() {
  const t = useTx();
  const model = useStudioStore(selectActiveModel);
  const m = useStudioStore((s) => s.materialState);
  const updateMaterial = useStudioStore((s) => s.updateMaterialState);
  const strength = useStudioStore((s) => s.delightStrength);
  const setStrength = useStudioStore((s) => s.setDelightStrength);
  const brush = useStudioStore((s) => s.magicBrush);
  const updateBrush = useStudioStore((s) => s.updateMagicBrush);
  const triggerUndo = useStudioStore((s) => s.triggerMagicBrushUndo);
  const apiOnline = useStudioStore((s) => s.apiHealth.online);
  const [busy, setBusy] = useState(false);

  const runDelight = async () => {
    if (!model) return;
    if (model.glbUrl.startsWith('blob:')) {
      toast.error(t('Mô hình nhập cục bộ chưa thể xử lý trên server.', 'Locally imported models cannot be processed server-side.'));
      return;
    }
    setBusy(true);
    try {
      const res = await runDelightTexture(model.id, model.glbUrl, strength);
      useStudioStore.getState().addModel(res.model);
      adoptVariant(res.model);
      toast.success(t(`Đã khử sáng ${res.texturesProcessed} texture`, `Delighted ${res.texturesProcessed} textures`));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Section title={t('Kênh PBR', 'PBR Channels')}>
        <Segmented value={m.shadingMode} options={PBR_CHANNELS} onChange={(v) => updateMaterial({ shadingMode: v })} />
      </Section>
      <Section title={t('Khử ánh sáng (Delight)', 'Remove Lighting (Delight)')}>
        <Slider
          label={t('Cường độ', 'Strength')}
          value={strength}
          min={0.1}
          max={1}
          step={0.05}
          onChange={setStrength}
          format={(v) => `${Math.round(v * 100)}%`}
        />
        <div className="mt-2">
          <PrimaryButton
            busy={busy}
            disabled={!apiOnline || !model}
            onClick={() => void runDelight()}
            icon={<SunDim size={15} strokeWidth={1.75} />}
            label={t('Khử ánh sáng bóng (Delight)', 'Remove Baked Lighting (Delight)')}
          />
        </div>
      </Section>
      <Section title="3D Magic Brush">
        <Toggle label={t('Bật cọ vẽ 3D', 'Enable 3D brush')} checked={brush.enabled} onChange={(v) => updateBrush({ enabled: v })} />
        <div className="mt-1.5 flex items-center gap-1.5">
          {BRUSH_SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              onClick={() => updateBrush({ color: c })}
              className={`h-5 w-5 rounded border ${brush.color.toLowerCase() === c.toLowerCase() ? 'border-[#ECEEEE]' : 'border-white/[0.12]'}`}
              style={{ backgroundColor: c }}
            />
          ))}
          <input
            type="color"
            value={brush.color}
            aria-label={t('Màu tùy chọn', 'Custom color')}
            onChange={(e) => updateBrush({ color: e.target.value })}
            className="h-5 w-7 cursor-pointer rounded border border-white/[0.12] bg-transparent"
          />
        </div>
        <div className="mt-1.5">
          <Slider label={t('Bán kính', 'Radius')} value={brush.radius} min={4} max={48} step={1} onChange={(v) => updateBrush({ radius: v })} format={(v) => `${v} px`} />
          <Slider label={t('Độ đục', 'Opacity')} value={brush.opacity} min={0.1} max={1} step={0.05} onChange={(v) => updateBrush({ opacity: v })} />
        </div>
        <button
          type="button"
          disabled={brush.strokeCount === 0}
          onClick={triggerUndo}
          className="mt-1.5 flex h-7 w-full items-center justify-center gap-1.5 rounded border border-white/[0.08] text-[11px] text-[#9BA3AA] hover:border-white/[0.16] hover:text-[#ECEEEE] disabled:opacity-40"
        >
          <Undo2 size={12} strokeWidth={1.75} />
          {t('Hoàn tác nét vẽ', 'Undo stroke')}
          <span className="font-mono-tabular text-[#677078]">({brush.strokeCount})</span>
        </button>
      </Section>
      <Section title={t('Ánh sáng Studio & Tinh chỉnh PBR', 'Studio Lighting & PBR Tweaks')}>
        <select
          className={inputCls}
          value={m.lightingPreset}
          onChange={(e) => updateMaterial({ lightingPreset: e.target.value as LightingPresetId })}
        >
          {LIGHTING.map((l) => (
            <option key={l.id} value={l.id}>
              {t(l.vi, l.en)}
            </option>
          ))}
        </select>
        <div className="mt-2">
          <Slider label={t('Phơi sáng', 'Exposure')} value={m.exposure} min={0.2} max={2.5} step={0.05} onChange={(v) => updateMaterial({ exposure: v })} />
          <Slider label={t('Đèn chính', 'Key light')} value={m.keyIntensity} min={0} max={3} step={0.05} onChange={(v) => updateMaterial({ keyIntensity: v })} />
          <Slider label={t('Đèn viền', 'Rim light')} value={m.rimIntensity} min={0} max={3} step={0.05} onChange={(v) => updateMaterial({ rimIntensity: v })} />
          <Slider label={t('Đèn phụ', 'Fill light')} value={m.fillIntensity} min={0} max={3} step={0.05} onChange={(v) => updateMaterial({ fillIntensity: v })} />
          <Slider label={t('Độ nhám ±', 'Roughness ±')} value={m.roughnessShift} min={-0.5} max={0.5} step={0.01} onChange={(v) => updateMaterial({ roughnessShift: v })} />
          <Slider label={t('Kim loại ±', 'Metalness ±')} value={m.metalnessShift} min={-0.5} max={0.5} step={0.01} onChange={(v) => updateMaterial({ metalnessShift: v })} />
        </div>
        <Toggle label={t('Lưới nền', 'Ground grid')} checked={m.showGrid} onChange={(v) => updateMaterial({ showGrid: v })} />
        <Toggle label={t('Tự xoay', 'Auto-rotate')} checked={m.autoRotate} onChange={(v) => updateMaterial({ autoRotate: v })} />
      </Section>
      <PartAiRefineSection />
    </>
  );
}

/* ---------- Auto-Rig ---------- */

const REGION_KEYS = Object.keys(RIG_REGION_META) as RigRegionKey[];
const BONE_LIST_LIMIT = 400;

function RigTab() {
  const t = useTx();
  const model = useStudioStore(selectActiveModel);
  const runtime = useStudioStore((s) => s.loadedRuntime);
  const hiddenRegions = useStudioStore((s) => s.hiddenBoneRegions);
  const toggleRegion = useStudioStore((s) => s.toggleBoneRegion);
  const setHiddenRegions = useStudioStore((s) => s.setHiddenBoneRegions);
  const selectedBone = useStudioStore((s) => s.selectedBoneName);
  const setSelectedBone = useStudioStore((s) => s.setSelectedBone);
  const showSkeleton = useStudioStore((s) => s.materialState.showSkeleton);
  const updateMaterial = useStudioStore((s) => s.updateMaterialState);
  const targetTier = useStudioStore((s) => s.generationConfig.rigTier);
  const updateConfig = useStudioStore((s) => s.updateGenerationConfig);
  const shadingMode = useStudioStore((s) => s.materialState.shadingMode);
  const [query, setQuery] = useState('');

  const regionCounts = useMemo(() => {
    const map = new Map<RigRegionKey, number>();
    runtime.boneRegions.forEach((r) => map.set(r.region, r.count));
    return map;
  }, [runtime.boneRegions]);

  const matchedBones = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? runtime.boneNames.filter((n) => n.toLowerCase().includes(q)) : runtime.boneNames;
  }, [query, runtime.boneNames]);

  const modelTierPreset = RIG_TIER_PRESETS.find((p) => p.id === model?.rigTier);

  return (
    <>
      <Section title={t('Tư thế chuẩn', 'Canonical Pose')}>
        <PoseSelector />
      </Section>
      <Section title={t('Bản đồ trọng số', 'Bone Weight Heatmap')}>
        <Toggle
          label={t('Xem Weight Heatmap', 'Show Weight Heatmap')}
          checked={shadingMode === 'weight-heatmap'}
          onChange={(v) => updateMaterial(v ? { shadingMode: 'weight-heatmap', showSkeleton: true } : { shadingMode: 'pbr' })}
        />
        <p className="mt-1 text-[11px] text-[#677078]">
          {selectedBone
            ? <span className="font-mono-tabular text-[#9BA3AA]">{selectedBone}</span>
            : t('Chọn xương trong danh sách để xem trọng số.', 'Pick a bone below to paint its weights.')}
        </p>
      </Section>
      <Section title={t('Cấp rig mục tiêu', 'Target Rig Tier')}>
        <div className="grid grid-cols-2 gap-1.5">
          {RIG_TIER_PRESETS.map((p) => {
            const isTarget = p.id === targetTier;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => updateConfig({ rigTier: p.id })}
                title={t(p.recommendedForVi, p.recommendedForEn)}
                className={`rounded-md border p-2 text-left transition-colors ${
                  isTarget ? 'border-white/[0.24] bg-[#171B1F]' : 'border-white/[0.08] hover:border-white/[0.16]'
                }`}
              >
                <div className="font-mono-tabular text-[18px] leading-none text-[#ECEEEE]">{p.totalBones}</div>
                <div className="mt-1 truncate text-[11px] text-[#9BA3AA]">{t(p.nameVi, p.nameEn).replace(/\s*\(.*\)$/, '')}</div>
                <div className="mt-1 text-[10px] text-[#677078]">
                  <span className="font-mono-tabular">{p.arkitMorphCount}</span> ARKit
                  {p.id === model?.rigTier && <span className="ml-1 text-[#9BA3AA]">· {t('hiện tại', 'current')}</span>}
                </div>
              </button>
            );
          })}
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          <Stat label={t('Xương', 'Bones')} value={formatCount(runtime.boneCount)} />
          <Stat label="Morphs" value={String(runtime.morphCount)} />
          <Stat label={t('Ảnh hưởng', 'Influences')} value={`${runtime.maxBoneInfluences}/4`} />
        </div>
      </Section>
      <Section
        title={t('Vùng xương', 'Bone Regions')}
        right={
          <div className="flex gap-2 text-[10px]">
            <button type="button" className="text-[#9BA3AA] hover:text-[#ECEEEE]" onClick={() => setHiddenRegions([])}>
              {t('Hiện tất cả', 'Show all')}
            </button>
            <button type="button" className="text-[#9BA3AA] hover:text-[#ECEEEE]" onClick={() => setHiddenRegions([...REGION_KEYS])}>
              {t('Ẩn tất cả', 'Hide all')}
            </button>
          </div>
        }
      >
        <Toggle label={t('Hiển thị khung xương', 'Show skeleton')} checked={showSkeleton} onChange={(v) => updateMaterial({ showSkeleton: v })} />
        <ul className="mt-1 space-y-0.5">
          {REGION_KEYS.map((key) => {
            const meta = RIG_REGION_META[key];
            const hidden = hiddenRegions.includes(key);
            const count = regionCounts.get(key) ?? modelTierPreset?.regions[key] ?? 0;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => toggleRegion(key)}
                  className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[11px] hover:bg-white/[0.04]"
                >
                  <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: meta.color, opacity: hidden ? 0.25 : 1 }} />
                  <span className={`flex-1 truncate ${hidden ? 'text-[#677078]' : 'text-[#ECEEEE]'}`}>{t(meta.labelVi, meta.labelEn)}</span>
                  <span className="font-mono-tabular text-[#677078]">{count}</span>
                  <VisibilityIcon hidden={hidden} />
                </button>
              </li>
            );
          })}
        </ul>
      </Section>
      <Section
        title={t('Danh sách xương', 'Bone List')}
        right={<span className="font-mono-tabular text-[10px] text-[#677078]">{matchedBones.length}</span>}
      >
        <div className="relative mb-2">
          <Search size={12} strokeWidth={1.75} className="absolute left-2 top-1/2 -translate-y-1/2 text-[#677078]" />
          <input
            className={`${inputCls} pl-6`}
            placeholder={t('Tìm xương...', 'Search bones...')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <ul className="max-h-64 overflow-y-auto">
          {matchedBones.slice(0, BONE_LIST_LIMIT).map((name) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => setSelectedBone(selectedBone === name ? null : name)}
                className={`w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-mono-tabular ${
                  selectedBone === name ? 'bg-white/[0.08] text-[#ECEEEE]' : 'text-[#9BA3AA] hover:bg-white/[0.04]'
                }`}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
        {matchedBones.length > BONE_LIST_LIMIT && (
          <p className="mt-1 text-[10px] text-[#677078]">
            {t('Lọc để xem thêm', 'Filter to see more')} (<span className="font-mono-tabular">{BONE_LIST_LIMIT}</span>/
            <span className="font-mono-tabular">{matchedBones.length}</span>)
          </p>
        )}
      </Section>
    </>
  );
}

/* ---------- Animate & Face ---------- */

const EMOTION_PRESETS: { id: string; vi: string; en: string; weights: Record<string, number> }[] = [
  { id: 'neutral', vi: 'Trung tính', en: 'Neutral', weights: {} },
  { id: 'smile', vi: 'Mỉm cười', en: 'Smile', weights: { mouthSmileLeft: 0.8, mouthSmileRight: 0.8, cheekSquintLeft: 0.4, cheekSquintRight: 0.4 } },
  { id: 'angry', vi: 'Giận dữ', en: 'Angry', weights: { browDownLeft: 0.9, browDownRight: 0.9, mouthFrownLeft: 0.5, mouthFrownRight: 0.5, noseSneerLeft: 0.4, noseSneerRight: 0.4 } },
  { id: 'surprised', vi: 'Ngạc nhiên', en: 'Surprised', weights: { browInnerUp: 0.9, eyeWideLeft: 0.8, eyeWideRight: 0.8, jawOpen: 0.5 } },
  { id: 'sad', vi: 'Buồn', en: 'Sad', weights: { browInnerUp: 0.7, mouthFrownLeft: 0.7, mouthFrownRight: 0.7, eyeSquintLeft: 0.2, eyeSquintRight: 0.2 } },
  { id: 'focused', vi: 'Tập trung', en: 'Focused', weights: { eyeSquintLeft: 0.5, eyeSquintRight: 0.5, browDownLeft: 0.3, browDownRight: 0.3, mouthPressLeft: 0.4, mouthPressRight: 0.4 } },
];

function AnimateTab() {
  const t = useTx();
  const runtime = useStudioStore((s) => s.loadedRuntime);
  const model = useStudioStore(selectActiveModel);
  const activeClip = useStudioStore((s) => s.activeClip);
  const setActiveClip = useStudioStore((s) => s.setActiveClip);
  const setPlaying = useStudioStore((s) => s.setPlaying);
  const morphWeights = useStudioStore((s) => s.morphWeights);
  const setMorphWeight = useStudioStore((s) => s.setMorphWeight);
  const setMorphWeights = useStudioStore((s) => s.setMorphWeights);
  const resetMorphWeights = useStudioStore((s) => s.resetMorphWeights);
  const [morphQuery, setMorphQuery] = useState('');

  const clips = runtime.clips.length ? runtime.clips : (model?.clips ?? []).map((name) => ({ name, duration: 0 }));

  const morphs = useMemo(() => {
    const q = morphQuery.trim().toLowerCase();
    return q ? runtime.morphNames.filter((n) => n.toLowerCase().includes(q)) : runtime.morphNames;
  }, [morphQuery, runtime.morphNames]);

  const applyPreset = (weights: Record<string, number>) => {
    const available = new Set(runtime.morphNames);
    setMorphWeights(Object.fromEntries(Object.entries(weights).filter(([k]) => available.has(k))));
  };

  return (
    <>
      <Section title={t('Clip hoạt ảnh', 'Animation Clips')}>
        {clips.length === 0 ? (
          <p className="text-[11px] text-[#677078]">{t('Mô hình không có clip.', 'Model has no clips.')}</p>
        ) : (
          <ul className="space-y-0.5">
            {clips.map((c) => {
              const active = c.name === activeClip;
              return (
                <li key={c.name}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveClip(c.name);
                      setPlaying(true);
                    }}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] ${
                      active ? 'bg-white/[0.08] text-[#ECEEEE]' : 'text-[#9BA3AA] hover:bg-white/[0.04]'
                    }`}
                  >
                    <Play size={11} strokeWidth={1.75} className={active ? 'text-[#ECEEEE]' : 'text-[#677078]'} />
                    <span className="flex-1 truncate">{c.name}</span>
                    {c.duration > 0 && <span className="font-mono-tabular text-[10px] text-[#677078]">{c.duration.toFixed(2)}s</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
      <Section title={t('Biểu cảm có sẵn', 'Emotion Presets')}>
        <div className="grid grid-cols-3 gap-1">
          {EMOTION_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={runtime.morphNames.length === 0}
              onClick={() => applyPreset(p.weights)}
              className="h-7 rounded border border-white/[0.08] text-[11px] text-[#9BA3AA] hover:border-white/[0.16] hover:text-[#ECEEEE] disabled:opacity-40"
            >
              {t(p.vi, p.en)}
            </button>
          ))}
        </div>
      </Section>
      <Section
        title="ARKit Morphs"
        right={
          <button type="button" onClick={resetMorphWeights} className="flex items-center gap-1 text-[10px] text-[#9BA3AA] hover:text-[#ECEEEE]">
            <RotateCcw size={11} strokeWidth={1.75} />
            {t('Đặt lại', 'Reset')}
          </button>
        }
      >
        {runtime.morphNames.length === 0 ? (
          <p className="text-[11px] text-[#677078]">{t('Không có morph target.', 'No morph targets.')}</p>
        ) : (
          <>
            <input
              className={`${inputCls} mb-2`}
              placeholder={t('Lọc morph...', 'Filter morphs...')}
              value={morphQuery}
              onChange={(e) => setMorphQuery(e.target.value)}
            />
            <div className="max-h-72 overflow-y-auto pr-1">
              {morphs.map((name) => (
                <Slider key={name} label={name} value={morphWeights[name] ?? 0} min={0} max={1} step={0.01} onChange={(v) => setMorphWeight(name, v)} />
              ))}
            </div>
          </>
        )}
      </Section>
    </>
  );
}

/* ---------- Compare QA (embedded in Animate & QA) ---------- */

function QaMetric({ label, value, threshold }: { label: string; value?: number; threshold: number }) {
  const pass = value === undefined ? null : value >= threshold;
  return (
    <div className="flex items-center justify-between py-1 text-[11px]">
      <span className="text-[#9BA3AA]">{label}</span>
      <span className="flex items-center gap-2">
        <span className="font-mono-tabular text-[#677078]">≥ {threshold}</span>
        <span
          className={`w-14 text-right font-mono-tabular ${pass === null ? 'text-[#677078]' : pass ? 'text-[#ECEEEE]' : 'text-[#E0A050]'}`}
        >
          {value === undefined ? '—' : value.toFixed(3)}
        </span>
      </span>
    </div>
  );
}

function CompareSection() {
  const t = useTx();
  const compare = useStudioStore((s) => s.compareState);
  const update = useStudioStore((s) => s.updateCompareState);
  const model = useStudioStore(selectActiveModel);
  const runtimeInfluences = useStudioStore((s) => s.loadedRuntime.maxBoneInfluences);
  const triggerCamera = useStudioStore((s) => s.triggerCameraPreset);
  const qa = model?.qaMetrics;
  const influences = qa?.maxBoneInfluences ?? runtimeInfluences;
  const status = qa?.status ?? 'pending';
  const statusColor = status === 'pass' ? 'text-[#ECEEEE]' : status === 'review' ? 'text-[#E0A050]' : 'text-[#677078]';
  const statusLabel =
    status === 'pass' ? t('Đạt', 'Pass') : status === 'review' ? t('Cần xem lại', 'Review') : t('Chờ đo', 'Pending');

  return (
    <>
      <Section title={t('So sánh QA 1:1', '1:1 QA Compare')}>
        <Segmented
          value={compare.mode}
          options={[
            { id: 'off', label: t('Tắt', 'Off') },
            { id: 'split', label: t('Chia đôi', 'Split') },
            { id: 'onion', label: t('Chồng lớp', 'Onion') },
          ]}
          onChange={(mode) => {
            update({ mode });
            if (mode !== 'off') triggerCamera('front');
          }}
        />
        <div className="mt-2">
          {compare.mode === 'split' && (
            <Slider
              label={t('Vị trí chia', 'Split position')}
              value={compare.splitRatio}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => update({ splitRatio: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          )}
          {compare.mode === 'onion' && (
            <Slider
              label={t('Độ mờ ảnh tham chiếu', 'Reference opacity')}
              value={compare.opacity}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => update({ opacity: v })}
              format={(v) => `${Math.round(v * 100)}%`}
            />
          )}
        </div>
        {compare.referenceDataUrl ? (
          <img src={compare.referenceDataUrl} alt="" className="mt-2 h-28 w-full rounded border border-white/[0.08] bg-[#0B0D0F] object-contain" />
        ) : (
          <p className="mt-2 text-[11px] text-[#677078]">{t('Mô hình chưa có ảnh tham chiếu.', 'No reference image for this model.')}</p>
        )}
      </Section>
      <Section title={t('Cổng QA 1:1', '1:1 QA Gate')} right={<span className={`text-[11px] font-semibold ${statusColor}`}>{statusLabel}</span>}>
        <QaMetric label={t('IoU mặt trước', 'Front IoU')} value={qa?.frontIou} threshold={0.9} />
        <QaMetric label={t('IoU mặt sau', 'Back IoU')} value={qa?.backIou} threshold={0.85} />
        <QaMetric label={t('IoU góc 3/4', 'Hero 3/4 IoU')} value={qa?.hero3qIou} threshold={0.85} />
        <QaMetric label={t('Độ nét mặt (Laplacian)', 'Face sharpness (Laplacian)')} value={qa?.faceLaplacian} threshold={100} />
        <div className="flex items-center justify-between py-1 text-[11px]">
          <span className="text-[#9BA3AA]">{t('Ảnh hưởng xương / đỉnh', 'Bone influences / vertex')}</span>
          <span className={`font-mono-tabular ${influences > 4 ? 'text-[#E0705E]' : 'text-[#ECEEEE]'}`}>{influences} / 4</span>
        </div>
      </Section>
      <PartAiRefineSection />
    </>
  );
}

function PartAiRefineSection() {
  const t = useTx();
  const model = useStudioStore(selectActiveModel);
  const apiOnline = useStudioStore((s) => s.apiHealth.online);
  const job = useStudioStore((s) => s.activeJob);
  const busy = job?.status === 'queued' || job?.status === 'running';
  const report = model?.partRefinement;

  const triggerRefine = async () => {
    if (!model) return;
    if (model.glbUrl.startsWith('blob:') || !model.referenceImageUrl) {
      toast.error(t('Mô hình cần có ảnh tham chiếu từ Engine API.', 'Model requires a server reference image.'));
      return;
    }
    try {
      const { jobId } = await refineModelParts(model.id);
      trackJobEvents(jobId, 'Đã làm nét chi tiết từng phần bằng AI', 'AI per-part detail regeneration finished');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Section
      title={t('AI Tái tạo chi tiết theo phần', 'AI Per-Part Detail Regen')}
      right={
        report ? (
          <span className="font-mono-tabular text-[11px] text-[#3DC2AE]">+{report.avgSharpnessGainPct}%</span>
        ) : null
      }
    >
      {report && report.parts.length > 0 ? (
        <div className="mb-2 space-y-1">
          {report.parts.slice(0, 6).map((p) => (
            <div key={p.id} className="rounded border border-white/[0.06] bg-[#171B1F] px-2 py-1 text-[10px]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#ECEEEE]">{p.labelVi}</span>
                <span className="font-mono-tabular text-[#3DC2AE]">
                  {p.sharpnessBefore} {'->'} {p.sharpnessAfter}
                </span>
              </div>
              {p.models.length > 0 && <div className="mt-0.5 truncate text-[9px] text-[#677078]">{p.models.join(' · ')}</div>}
            </div>
          ))}
        </div>
      ) : (
        <p className="mb-2 text-[11px] text-[#677078]">
          {t('Tự phát hiện tay/mặt/rìa cắt mờ và làm nét bằng AI.', 'Auto-detects blurry parts or unclear cutouts and regenerates them.')}
        </p>
      )}
      {model?.partCompareImageUrl && (
        <img
          src={model.partCompareImageUrl}
          alt={t('So sánh Trước / Sau làm nét từng phần', 'Per-part AI sharpening comparison')}
          className="mb-2 w-full rounded border border-white/[0.08] bg-[#0B0D0F] object-contain"
        />
      )}
      <button
        type="button"
        disabled={!apiOnline || busy || !model?.referenceImageUrl}
        onClick={() => void triggerRefine()}
        className="w-full h-7 rounded bg-[#171B1F] border border-white/[0.12] px-2 text-[11px] text-[#ECEEEE] hover:border-[#3DC2AE]/60 disabled:opacity-40 flex items-center justify-center gap-1.5"
      >
        {busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} strokeWidth={1.75} className="text-[#3DC2AE]" />}
        {t('Tái tạo nét chi tiết mờ bằng AI', 'Regenerate Blurry Parts with AI')}
      </button>
    </Section>
  );
}

/* ---------- root ---------- */

export function RightInspector() {
  const activeTab = useStudioStore((s) => s.activeTab);
  return (
    <aside className="w-[320px] shrink-0 overflow-y-auto border-l border-white/[0.08] bg-[#121518]">
      {activeTab === 'generate' && <GenerateTab />}
      {activeTab === 'segment' && <SegmentTab />}
      {activeTab === 'retopo' && <RetopoTab />}
      {activeTab === 'texture' && <TextureTab />}
      {activeTab === 'rig' && <RigTab />}
      {activeTab === 'animate' && (
        <>
          <AnimateTab />
          <CompareSection />
        </>
      )}
    </aside>
  );
}
