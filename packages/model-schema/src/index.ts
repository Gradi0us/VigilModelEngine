export type EngineBackendId =
  | 'vigil-offline'
  | 'local-blender-cv'
  | 'triposg-worker'
  | 'hunyuan3d-2.1'
  | 'trellis-2'
  | 'tripo-v3-api'
  | 'custom-endpoint';

export type RigTierId = 'mobile-110' | 'aaa-220' | 'hero-420' | 'ultra-539';

export type RigRegionKey =
  | 'core_body'
  | 'hands_fingers'
  | 'body_corrective'
  | 'facial_micro'
  | 'hair_chains'
  | 'cloth_skirt'
  | 'cloth_sleeves_sash'
  | 'props_weapon';

export type ShadingMode =
  | 'pbr'
  | 'albedo'
  | 'roughness'
  | 'metallic'
  | 'normals'
  | 'clay'
  | 'wireframe'
  | 'uv'
  | 'part-id'
  | 'provenance'
  | 'weight-heatmap';

export type LightingPresetId = 'studio-neutral' | 'rim-dramatic' | 'warm-daylight' | 'flat-inspection';

export type StudioTabId = 'generate' | 'segment' | 'retopo' | 'texture' | 'rig' | 'animate';

export type SemanticPartCategory =
  | 'head_face'
  | 'hair'
  | 'outer_robe'
  | 'inner_garment'
  | 'sash_armor'
  | 'footwear'
  | 'weapon_prop'
  | 'other';

export type CanonicalPoseId = 'rest' | 'a-pose' | 't-pose';

export const SEMANTIC_PART_META: Record<
  SemanticPartCategory,
  { labelVi: string; labelEn: string; color: string }
> = {
  head_face: { labelVi: 'Đầu & Khuôn mặt', labelEn: 'Head & Face', color: '#F59E0B' },
  hair: { labelVi: 'Tóc & Mũ miện', labelEn: 'Hair & Crown', color: '#EC4899' },
  outer_robe: { labelVi: 'Áo khoác ngoài & Tà', labelEn: 'Outer Robe & Skirt', color: '#3DC2AE' },
  inner_garment: { labelVi: 'Áo trong & Tay áo', labelEn: 'Inner Garment & Sleeves', color: '#6FB3F2' },
  sash_armor: { labelVi: 'Đai lưng & Giáp', labelEn: 'Sash & Armor', color: '#A78BFA' },
  footwear: { labelVi: 'Ủng & Giày', labelEn: 'Footwear & Boots', color: '#94A3B8' },
  weapon_prop: { labelVi: 'Vũ khí & Phụ kiện', labelEn: 'Weapons & Props', color: '#F97316' },
  other: { labelVi: 'Thành phần khác', labelEn: 'Other Parts', color: '#64748B' },
};

export interface PartSegmentRecord {
  id: string;
  meshName: string;
  category: SemanticPartCategory;
  color: string;
  triangles: number;
  visible: boolean;
}

export interface RetopoConfig {
  topology: 'quad' | 'triangle';
  targetFaces: number;
  symmetry: boolean;
  preserveUv: boolean;
}

export interface RetopoResponse {
  model: ModelAssetRecord;
  beforeTriangles: number;
  afterTriangles: number;
  beforeVertices: number;
  afterVertices: number;
  topology: 'quad' | 'triangle';
  durationSec: number;
}

export interface DelightResponse {
  model: ModelAssetRecord;
  texturesProcessed: number;
  delightStrength: number;
  durationSec: number;
}

export interface MagicBrushState {
  enabled: boolean;
  color: string;
  radius: number;
  opacity: number;
  strokeCount: number;
}

export type CameraPresetId = '3q' | 'front' | 'back' | 'left' | 'right' | 'face' | 'top';

export interface RigRegionSpec {
  key: RigRegionKey;
  labelEn: string;
  labelVi: string;
  color: string;
  bones: number;
  purpose: string;
}

export interface RigTierPreset {
  id: RigTierId;
  nameEn: string;
  nameVi: string;
  totalBones: number;
  maxVertexInfluences: 4;
  arkitMorphCount: number;
  targetEngines: string[];
  vramSkinningNote: string;
  recommendedForVi: string;
  recommendedForEn: string;
  regions: Record<RigRegionKey, number>;
}

export const RIG_REGION_META: Record<
  RigRegionKey,
  { labelEn: string; labelVi: string; color: string }
> = {
  core_body: { labelEn: 'Core Body & Spine', labelVi: 'Thân, Cột sống & Tứ chi', color: '#3DC2AE' },
  hands_fingers: { labelEn: 'Hands & Fingers', labelVi: 'Bàn tay & Ngón tay', color: '#6FB3F2' },
  body_corrective: { labelEn: 'Muscle Correctives', labelVi: 'Xương cơ bù biến dạng', color: '#A78BFA' },
  facial_micro: { labelEn: 'Facial FACS Micro-Rig', labelVi: 'Khuôn mặt & Biểu cảm', color: '#F59E0B' },
  hair_chains: { labelEn: 'Hair Secondary Chains', labelVi: 'Tóc đuôi ngựa & Lọn tóc', color: '#EC4899' },
  cloth_skirt: { labelEn: 'Hanfu Skirt Drape', labelVi: 'Tà áo & Váy dài', color: '#34D399' },
  cloth_sleeves_sash: { labelEn: 'Sleeves, Sash & Lapel', labelVi: 'Tay áo, Đai lưng & Cổ áo', color: '#2DD4BF' },
  props_weapon: { labelEn: 'Props, Jade & Weapon', labelVi: 'Kiếm, Ngọc bội & Tua rua', color: '#F97316' },
};

export const RIG_TIER_PRESETS: RigTierPreset[] = [
  {
    id: 'mobile-110',
    nameEn: 'Mobile / Genshin (110)',
    nameVi: 'Mobile / Genshin (110 xương)',
    totalBones: 110,
    maxVertexInfluences: 4,
    arkitMorphCount: 26,
    targetEngines: ['Three.js WebGL2', 'Unity URP Mobile', 'Godot 4 Mobile'],
    vramSkinningNote: 'Single uniform block (< 128 joints) — 60fps on mobile GPUs',
    recommendedForVi: 'Game mobile đông nhân vật, crowd rendering hoặc WebGL yếu.',
    recommendedForEn: 'Mobile games, multi-character crowds, and lightweight WebGL scenes.',
    regions: {
      core_body: 46,
      hands_fingers: 30,
      body_corrective: 4,
      facial_micro: 6,
      hair_chains: 8,
      cloth_skirt: 8,
      cloth_sleeves_sash: 4,
      props_weapon: 4,
    },
  },
  {
    id: 'aaa-220',
    nameEn: 'AAA Standard (220)',
    nameVi: 'Chuẩn AAA Game (220 xương)',
    totalBones: 220,
    maxVertexInfluences: 4,
    arkitMorphCount: 52,
    targetEngines: ['UE5', 'Unity HDRP', 'Three.js BoneTexture'],
    vramSkinningNote: 'Uses DataTexture bone matrices in WebGL2 / Compute Skinning in WebGPU',
    recommendedForVi: 'Nhân vật chính game PC/Console cân bằng giữa cơ bắp, tay chi tiết và cloth.',
    recommendedForEn: 'Main playable PC/Console characters balancing articulation and draw budget.',
    regions: {
      core_body: 58,
      hands_fingers: 34,
      body_corrective: 24,
      facial_micro: 48,
      hair_chains: 24,
      cloth_skirt: 16,
      cloth_sleeves_sash: 10,
      props_weapon: 6,
    },
  },
  {
    id: 'hero-420',
    nameEn: 'Hero Cinematic (420)',
    nameVi: 'Hero Cao Cấp (420 xương)',
    totalBones: 420,
    maxVertexInfluences: 4,
    arkitMorphCount: 52,
    targetEngines: ['UE5 Sequencer', 'Blender', 'Three.js Studio'],
    vramSkinningNote: 'RGBA32F BoneTexture required; 4-weight sparse skinning verified',
    recommendedForVi: 'Cutscene cận cảnh khuôn mặt + tà áo Hanfu nhiều lớp và tóc mượt.',
    recommendedForEn: 'Close-up cutscenes requiring dense facial FACS, Hanfu cloth, and flowing hair.',
    regions: {
      core_body: 72,
      hands_fingers: 34,
      body_corrective: 36,
      facial_micro: 96,
      hair_chains: 72,
      cloth_skirt: 64,
      cloth_sleeves_sash: 28,
      props_weapon: 18,
    },
  },
  {
    id: 'ultra-539',
    nameEn: 'Vigil Ultra Max (539)',
    nameVi: 'Vigil Ultra Max (539 xương)',
    totalBones: 539,
    maxVertexInfluences: 4,
    arkitMorphCount: 26,
    targetEngines: ['Three.js WebGL2/WebGPU', 'Blender 5.3', 'UE5 / Godot'],
    vramSkinningNote: 'Verified 539 functional deform bones at 60fps in Three.js BoneTexture',
    recommendedForVi: 'Mức tối đa cân bằng cho nhân vật Hero 1:1 (163 core MPFB2 + 114 facial + 44 cơ + 96 tóc + 100 vải + 22 vũ khí/ngọc).',
    recommendedForEn: 'Verified maximum functional Hero rig (163 core + 114 facial + 44 corrective + 96 hair + 100 cloth + 22 props).',
    regions: {
      core_body: 129,
      hands_fingers: 34,
      body_corrective: 44,
      facial_micro: 114,
      hair_chains: 96,
      cloth_skirt: 72,
      cloth_sleeves_sash: 28,
      props_weapon: 22,
    },
  },
];

export interface EngineBackendDescriptor {
  id: EngineBackendId;
  name: string;
  badge: string;
  runsLocally: boolean;
  minVramGb: number;
  descriptionVi: string;
  descriptionEn: string;
}

export const ENGINE_BACKENDS: EngineBackendDescriptor[] = [
  {
    id: 'vigil-offline', name: 'Vigil V6.5 Offline', badge: 'V6.5',
    runsLocally: true, minVramGb: 0,
    descriptionVi: 'V6.5: tái dựng họa tiết áo sau tự kiểm chứng, depth đa GPU kiểu WebEdit và bằng chứng từng bộ phận.',
    descriptionEn: 'V6.5: self-validated rear garment recovery, multi-GPU depth, and per-part evidence.',
  },
  {
    id: 'local-blender-cv',
    name: 'Vigil Local CV + Blender 5.3',
    badge: '100% Local',
    runsLocally: true,
    minVramGb: 0,
    descriptionVi: 'Real-PLKSR 4x + YOLO26 + DA3/DA2 + MPFB2 + Cloth Sim ngay trên máy (không cần NVIDIA 24GB).',
    descriptionEn: 'Runs Real-PLKSR 4x + YOLO26 + DA3/DA2 + MPFB2 + Cloth Sim directly on this machine.',
  },
  {
    id: 'triposg-worker',
    name: 'Vigil Open-Source Tripo Stack',
    badge: 'Open GPU Worker',
    runsLocally: false,
    minVramGb: 16,
    descriptionVi: 'TripoSG (Rectified Flow) + TripoSF + MV-Adapter + UniRig chạy trên GPU Worker tự chủ (NVIDIA 16–24GB).',
    descriptionEn: 'Self-hosted TripoSG + TripoSF + MV-Adapter + UniRig open-source GPU worker (NVIDIA 16–24GB).',
  },
  {
    id: 'hunyuan3d-2.1',
    name: 'Hunyuan3D 2.1 + UniRig',
    badge: 'Cloud / GPU 24GB',
    runsLocally: false,
    minVramGb: 24,
    descriptionVi: 'Sinh mesh kín (watertight) + PBR 4K rồi auto-rig qua UniRig trên GPU Server NVIDIA.',
    descriptionEn: 'Watertight shape DiT + 4K PBR Paint paired with UniRig via remote NVIDIA worker.',
  },
  {
    id: 'trellis-2',
    name: 'TRELLIS.2 O-Voxel (MIT)',
    badge: 'Cloud / GPU 24GB',
    runsLocally: false,
    minVramGb: 24,
    descriptionVi: 'O-Voxel native cho bề mặt mở, tóc mảnh và vải bay; hỗ trợ xuất PBR đa kênh.',
    descriptionEn: 'O-Voxel latent transformer ideal for thin structures, open garments, and native PBR.',
  },
  {
    id: 'tripo-v3-api',
    name: 'Tripo v3 OpenAPI',
    badge: 'Cloud SaaS',
    runsLocally: false,
    minVramGb: 0,
    descriptionVi: 'Kết nối trực tiếp Tripo v3 API (cần API Key của bạn; tự lưu local ngay vì file cloud hết hạn sau 7 ngày).',
    descriptionEn: 'Direct Tripo v3 OpenAPI connector (user API key required; auto-cached locally).',
  },
  {
    id: 'custom-endpoint',
    name: 'Custom Worker Endpoint',
    badge: 'Self-Hosted',
    runsLocally: false,
    minVramGb: 16,
    descriptionVi: 'Trỏ tới server Colab / RunPod / Vast.ai tự dựng chạy Hunyuan3D / TRELLIS.2 / UniRig.',
    descriptionEn: 'Connect to your own Colab, RunPod, or Vast.ai HTTP worker.',
  },
];

export interface GenerationConfig {
  name: string;
  backend: EngineBackendId;
  rigTier: RigTierId;
  canonicalPose?: CanonicalPoseId;
  enabledRegions: RigRegionKey[];
  polyBudget: number;
  clothTriangles?: Partial<Record<'coat'|'shirt'|'sleeves'|'panels'|'lining'|'apron'|'skirt'|'trousers'|'trim',number>>;
  clothMotion?: number;
  textureResolution: 1024 | 2048 | 4096 | 8192;
  quality?: 'high'|'ultra'|'maximum';
  gemmaReviewPasses?: 0|1|2|3;
  detailRecovery?: boolean;
  generateLODs?: boolean;
  processingMode?: 'device-only';
  enableClothSim: boolean;
  enableHairCards: boolean;
  preserveFaceLikeness: boolean;
  personMatte?: boolean;
  enableAutoPartRefine?: boolean;
  bodyDepth?: number;
  panelGapMm?: number;
  hemFlare?: number;
  seamOpening?: number;
}

export interface MaterialOverrideState {
  shadingMode: ShadingMode;
  lightingPreset: LightingPresetId;
  exposure: number;
  keyIntensity: number;
  rimIntensity: number;
  fillIntensity: number;
  roughnessShift: number;
  metalnessShift: number;
  showGrid: boolean;
  autoRotate: boolean;
  showSkeleton: boolean;
}

export interface BoneRegionStats {
  region: RigRegionKey;
  count: number;
  visible: boolean;
}

export interface VisualQaMetrics {
  frontIou?: number;
  backIou?: number;
  hero3qIou?: number;
  faceLaplacian?: number;
  maxBoneInfluences: number;
  status: 'pass' | 'review' | 'pending';
}

export interface PartRefinementItem {
  id: string;
  labelVi: string;
  boxPx: number[];
  reasons: string[];
  regenerated: boolean;
  sharpnessBefore: number;
  sharpnessAfter: number;
  edgeUncertaintyBefore: number;
  edgeUncertaintyAfter: number;
  models: string[];
}

export interface PartRefinementReport {
  enabled: boolean;
  parts: PartRefinementItem[];
  regeneratedCount: number;
  avgSharpnessGainPct: number;
  modelsUsed: string[];
  latencySec?: number;
}

export interface ModelAssetRecord {
  id: string;
  name: string;
  sourceLabel: string;
  createdAt: string;
  glbUrl: string;
  referenceImageUrl?: string;
  backImageUrl?: string;
  faceImageUrl?: string;
  partCompareImageUrl?: string;
  backend: EngineBackendId;
  rigTier: RigTierId | 'offline-23' | 'offline-53';
  triangles: number;
  vertices: number;
  boneCount: number;
  morphCount: number;
  clips: string[];
  qaMetrics?: VisualQaMetrics;
  partRefinement?: PartRefinementReport;
}

export interface PipelineJobEvent {
  jobId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  stageLabel: string;
  logs: string[];
  resultModel?: ModelAssetRecord;
  error?: string;
}

export interface ModelProjectGraph {
  version: '1.0.0';
  activeModelId: string;
  generationConfig: GenerationConfig;
  materialState: MaterialOverrideState;
  morphWeights: Record<string, number>;
  hiddenMeshes: string[];
}
