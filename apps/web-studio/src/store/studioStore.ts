import { create } from 'zustand';
import type {
  BoneRegionStats,
  CameraPresetId,
  CanonicalPoseId,
  GenerationConfig,
  MagicBrushState,
  MaterialOverrideState,
  ModelAssetRecord,
  PartSegmentRecord,
  PipelineJobEvent,
  RetopoConfig,
  RigRegionKey,
  StudioTabId,
} from '@vigil/model-schema';

export interface ApiHealthState {
  checked: boolean;
  online: boolean;
  blenderAvailable: boolean;
  gpuName: string;
  da3Available: boolean;
  yolo26Available: boolean;
}

export interface LoadedRuntimeState {
  loading: boolean;
  error: string | null;
  triangles: number;
  vertices: number;
  boneCount: number;
  morphCount: number;
  maxBoneInfluences: number;
  meshes: { name: string; triangles: number; visible: boolean }[];
  boneNames: string[];
  clips: { name: string; duration: number }[];
  morphNames: string[];
  boneRegions: BoneRegionStats[];
  partSegments: PartSegmentRecord[];
}

export interface CompareState {
  mode: 'off' | 'split' | 'onion';
  splitRatio: number;
  opacity: number;
  referenceDataUrl: string;
}

export interface CloudSettings {
  tripoApiKey: string;
  hunyuanEndpoint: string;
  trellisEndpoint: string;
  customEndpoint: string;
  triposgEndpoint: string;
}

export const HERO_SAMPLE_ID = 'xianxia-539';

const HERO_SAMPLE: ModelAssetRecord = {
  id: HERO_SAMPLE_ID,
  name: 'Xianxia Swordsman',
  sourceLabel: 'Hero Sample',
  createdAt: '2026-12-01T00:00:00.000Z',
  glbUrl: '/samples/xianxia_swordsman.glb',
  referenceImageUrl: '/samples/xianxia_reference.jpg',
  backend: 'local-blender-cv',
  rigTier: 'ultra-539',
  triangles: 55572,
  vertices: 0,
  boneCount: 539,
  morphCount: 26,
  clips: ['Walk', 'Walk_Sword', 'Idle_Stance', 'Speech_Monologue', 'Expressions_Cycle'],
};

const CLOUD_STORAGE_KEY = 'vigil.cloudSettings.v1';
const LANG_STORAGE_KEY = 'vigil.uiLang';

const EMPTY_CLOUD: CloudSettings = { tripoApiKey: '', hunyuanEndpoint: '', trellisEndpoint: '', customEndpoint: '', triposgEndpoint: 'http://127.0.0.1:8790' };

function loadCloudSettings(): CloudSettings {
  try {
    const raw = localStorage.getItem(CLOUD_STORAGE_KEY);
    if (!raw) return EMPTY_CLOUD;
    return { ...EMPTY_CLOUD, ...(JSON.parse(raw) as Partial<CloudSettings>) };
  } catch {
    return EMPTY_CLOUD;
  }
}

function loadLang(): 'vi' | 'en' {
  try {
    return localStorage.getItem(LANG_STORAGE_KEY) === 'en' ? 'en' : 'vi';
  } catch {
    return 'vi';
  }
}

const ALL_REGIONS: RigRegionKey[] = [
  'core_body',
  'hands_fingers',
  'body_corrective',
  'facial_micro',
  'hair_chains',
  'cloth_skirt',
  'cloth_sleeves_sash',
  'props_weapon',
];

const EMPTY_RUNTIME: LoadedRuntimeState = {
  loading: false,
  error: null,
  triangles: 0,
  vertices: 0,
  boneCount: 0,
  morphCount: 0,
  maxBoneInfluences: 0,
  meshes: [],
  boneNames: [],
  clips: [],
  morphNames: [],
  boneRegions: [],
  partSegments: [],
};

const DEFAULT_MAGIC_BRUSH: MagicBrushState = { enabled: false, color: '#3DC2AE', radius: 18, opacity: 0.75, strokeCount: 0 };

export interface StudioState {
  uiLang: 'vi' | 'en';
  activeTab: StudioTabId;
  models: ModelAssetRecord[];
  activeModelId: string;
  apiHealth: ApiHealthState;
  activeJob: PipelineJobEvent | null;
  generationConfig: GenerationConfig;
  materialState: MaterialOverrideState;
  cameraPresetTrigger: { preset: CameraPresetId; seq: number };
  activeClip: string;
  isPlaying: boolean;
  playbackSpeed: number;
  loopAnimation: boolean;
  seekRequest: { time: number; seq: number } | null;
  morphWeights: Record<string, number>;
  loadedRuntime: LoadedRuntimeState;
  hiddenMeshes: string[];
  hiddenBoneRegions: RigRegionKey[];
  selectedBoneName: string | null;
  compareState: CompareState;
  cloudSettings: CloudSettings;
  selectedPartName: string | null;
  isolatedPartName: string | null;
  magicBrush: MagicBrushState;
  magicBrushUndoSeq: number;
  canonicalPose: CanonicalPoseId;
  retopoConfig: RetopoConfig;
  delightStrength: number;

  setUiLang: (lang: 'vi' | 'en') => void;
  setActiveTab: (tab: StudioTabId) => void;
  addModel: (model: ModelAssetRecord) => void;
  /** Registers a local .glb/.gltf File as a model (blob URL) and activates it. */
  importLocalGlbFile: (file: File) => void;
  removeModel: (id: string) => void;
  setActiveModel: (id: string) => void;
  setApiHealth: (health: ApiHealthState) => void;
  setActiveJob: (job: PipelineJobEvent | null) => void;
  updateGenerationConfig: (patch: Partial<GenerationConfig>) => void;
  updateMaterialState: (patch: Partial<MaterialOverrideState>) => void;
  triggerCameraPreset: (preset: CameraPresetId) => void;
  setActiveClip: (clip: string) => void;
  setPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;
  setLoopAnimation: (loop: boolean) => void;
  triggerSeek: (time: number) => void;
  setMorphWeight: (name: string, weight: number) => void;
  setMorphWeights: (weights: Record<string, number>) => void;
  resetMorphWeights: () => void;
  setLoadedRuntime: (patch: Partial<LoadedRuntimeState>) => void;
  toggleMeshVisibility: (name: string) => void;
  toggleBoneRegion: (region: RigRegionKey) => void;
  setHiddenBoneRegions: (regions: RigRegionKey[]) => void;
  setSelectedBone: (name: string | null) => void;
  updateCompareState: (patch: Partial<CompareState>) => void;
  setCloudSettings: (settings: CloudSettings) => void;
  setSelectedPart: (name: string | null) => void;
  toggleIsolatePart: (name: string) => void;
  updateMagicBrush: (patch: Partial<MagicBrushState>) => void;
  triggerMagicBrushUndo: () => void;
  setCanonicalPose: (pose: CanonicalPoseId) => void;
  updateRetopoConfig: (patch: Partial<RetopoConfig>) => void;
  setDelightStrength: (v: number) => void;
}

export const useStudioStore = create<StudioState>((set) => ({
  uiLang: loadLang(),
  activeTab: 'generate',
  models: [HERO_SAMPLE],
  activeModelId: HERO_SAMPLE_ID,
  apiHealth: { checked: false, online: false, blenderAvailable: false, gpuName: '', da3Available: false, yolo26Available: false },
  activeJob: null,
  generationConfig: {
    name: 'New Character',
    backend: 'vigil-offline',
    rigTier: 'ultra-539',
    enabledRegions: [...ALL_REGIONS],
    polyBudget: 400000, quality:'ultra', detailRecovery:true, gemmaReviewPasses:2, generateLODs:true, processingMode:'device-only',
    textureResolution: 4096,
    enableClothSim: true,
    enableHairCards: true,
    preserveFaceLikeness: true,
    enableAutoPartRefine: true,
  },
  materialState: {
    shadingMode: 'pbr',
    lightingPreset: 'studio-neutral',
    exposure: 1.0,
    keyIntensity: 1.0,
    rimIntensity: 0.8,
    fillIntensity: 0.5,
    roughnessShift: 0,
    metalnessShift: 0,
    showGrid: true,
    autoRotate: false,
    showSkeleton: false,
  },
  cameraPresetTrigger: { preset: '3q', seq: 0 },
  activeClip: 'Walk_Sword',
  isPlaying: true,
  playbackSpeed: 1,
  loopAnimation: true,
  seekRequest: null,
  morphWeights: {},
  loadedRuntime: EMPTY_RUNTIME,
  hiddenMeshes: [],
  hiddenBoneRegions: [],
  selectedBoneName: null,
  compareState: { mode: 'off', splitRatio: 0.5, opacity: 0.5, referenceDataUrl: '/samples/xianxia_reference.jpg' },
  cloudSettings: loadCloudSettings(),
  selectedPartName: null,
  isolatedPartName: null,
  magicBrush: { ...DEFAULT_MAGIC_BRUSH },
  magicBrushUndoSeq: 0,
  canonicalPose: 'rest',
  retopoConfig: { topology: 'quad', targetFaces: 25000, symmetry: true, preserveUv: true },
  delightStrength: 0.65,

  setUiLang: (uiLang) => {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, uiLang);
    } catch {
      /* storage unavailable */
    }
    set({ uiLang });
  },
  setActiveTab: (activeTab) => set({ activeTab }),
  addModel: (model) =>
    set((s) => ({ models: [model, ...s.models.filter((m) => m.id !== model.id)] })),
  importLocalGlbFile: (file) => {
    const record: ModelAssetRecord = {
      id: `import-${Date.now()}`,
      name: file.name.replace(/\.(glb|gltf)$/i, ''),
      sourceLabel: 'Imported',
      createdAt: new Date().toISOString(),
      glbUrl: URL.createObjectURL(file),
      backend: 'local-blender-cv',
      rigTier: 'ultra-539',
      triangles: 0,
      vertices: 0,
      boneCount: 0,
      morphCount: 0,
      clips: [],
    };
    useStudioStore.getState().addModel(record);
    useStudioStore.getState().setActiveModel(record.id);
  },
  removeModel: (id) =>
    set((s) => {
      if (id === HERO_SAMPLE_ID) return s;
      const models = s.models.filter((m) => m.id !== id);
      return { models, activeModelId: s.activeModelId === id ? HERO_SAMPLE_ID : s.activeModelId };
    }),
  setActiveModel: (activeModelId) =>
    set((s) => {
      const model = s.models.find((m) => m.id === activeModelId);
      return {
        activeModelId,
        hiddenMeshes: [],
        hiddenBoneRegions: [],
        selectedBoneName: null,
        selectedPartName: null,
        isolatedPartName: null,
        canonicalPose: 'rest',
        magicBrush: { ...s.magicBrush, enabled: false, strokeCount: 0 },
        morphWeights: {},
        loadedRuntime: { ...EMPTY_RUNTIME, loading: true },
        activeClip: model?.clips[0] ?? '',
        compareState: { ...s.compareState, referenceDataUrl: model?.referenceImageUrl ?? '' },
      };
    }),
  setApiHealth: (apiHealth) => set({ apiHealth }),
  setActiveJob: (activeJob) => set({ activeJob }),
  updateGenerationConfig: (patch) => set((s) => ({ generationConfig: { ...s.generationConfig, ...patch } })),
  updateMaterialState: (patch) => set((s) => ({ materialState: { ...s.materialState, ...patch } })),
  triggerCameraPreset: (preset) =>
    set((s) => ({ cameraPresetTrigger: { preset, seq: s.cameraPresetTrigger.seq + 1 } })),
  setActiveClip: (activeClip) => set({ activeClip }),
  setPlaying: (isPlaying) => set({ isPlaying }),
  setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),
  setLoopAnimation: (loopAnimation) => set({ loopAnimation }),
  triggerSeek: (time) => set((s) => ({ seekRequest: { time, seq: (s.seekRequest?.seq ?? 0) + 1 } })),
  setMorphWeight: (name, weight) => set((s) => ({ morphWeights: { ...s.morphWeights, [name]: weight } })),
  setMorphWeights: (morphWeights) => set({ morphWeights }),
  resetMorphWeights: () => set({ morphWeights: {} }),
  setLoadedRuntime: (patch) => set((s) => ({ loadedRuntime: { ...s.loadedRuntime, ...patch } })),
  toggleMeshVisibility: (name) =>
    set((s) => ({
      hiddenMeshes: s.hiddenMeshes.includes(name)
        ? s.hiddenMeshes.filter((n) => n !== name)
        : [...s.hiddenMeshes, name],
    })),
  toggleBoneRegion: (region) =>
    set((s) => ({
      hiddenBoneRegions: s.hiddenBoneRegions.includes(region)
        ? s.hiddenBoneRegions.filter((r) => r !== region)
        : [...s.hiddenBoneRegions, region],
    })),
  setHiddenBoneRegions: (hiddenBoneRegions) => set({ hiddenBoneRegions }),
  setSelectedBone: (selectedBoneName) => set({ selectedBoneName }),
  updateCompareState: (patch) => set((s) => ({ compareState: { ...s.compareState, ...patch } })),
  setCloudSettings: (cloudSettings) => {
    try {
      localStorage.setItem(CLOUD_STORAGE_KEY, JSON.stringify(cloudSettings));
    } catch {
      /* storage unavailable */
    }
    set({ cloudSettings });
  },
  setSelectedPart: (selectedPartName) => set({ selectedPartName }),
  toggleIsolatePart: (name) =>
    set((s) => ({ isolatedPartName: s.isolatedPartName === name ? null : name, selectedPartName: name })),
  updateMagicBrush: (patch) => set((s) => ({ magicBrush: { ...s.magicBrush, ...patch } })),
  triggerMagicBrushUndo: () => set((s) => ({ magicBrushUndoSeq: s.magicBrushUndoSeq + 1 })),
  setCanonicalPose: (canonicalPose) =>
    set((s) => ({ canonicalPose, generationConfig: { ...s.generationConfig, canonicalPose } })),
  updateRetopoConfig: (patch) => set((s) => ({ retopoConfig: { ...s.retopoConfig, ...patch } })),
  setDelightStrength: (delightStrength) => set({ delightStrength: Math.min(1, Math.max(0.1, delightStrength)) }),
}));

export function selectActiveModel(s: StudioState): ModelAssetRecord | undefined {
  return s.models.find((m) => m.id === s.activeModelId);
}

/** Transient mutable clock written by the viewport each frame; read by the Canvas timeline via rAF. */
export const viewportClock = { currentTime: 0, duration: 4.0, fps: 60, clipName: 'Walk_Sword' };

export interface ViewportEngineHandle {
  captureSnapshotDataUrl: () => string;
  seekTime: (t: number) => void;
  undoMagicBrush?: () => number;
}

export let activeViewportEngine: ViewportEngineHandle | null = null;

export function registerViewportEngine(engine: ViewportEngineHandle | null): void {
  activeViewportEngine = engine;
}

/**
 * Reference image inputs (File objects are not serializable, so they live in a
 * separate store outside the shared studio contract).
 */
export type ReferenceSlot = 'front' | 'back' | 'left' | 'face';

export interface ReferenceInput {
  file: File;
  previewUrl: string;
}

interface ReferenceInputsState {
  inputs: Record<ReferenceSlot, ReferenceInput | null>;
  setInput: (slot: ReferenceSlot, file: File | null) => void;
}

export const useReferenceInputs = create<ReferenceInputsState>((set) => ({
  inputs: { front: null, back: null, left: null, face: null },
  setInput: (slot, file) =>
    set((s) => {
      const prev = s.inputs[slot];
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return {
        inputs: { ...s.inputs, [slot]: file ? { file, previewUrl: URL.createObjectURL(file) } : null },
      };
    }),
}));
