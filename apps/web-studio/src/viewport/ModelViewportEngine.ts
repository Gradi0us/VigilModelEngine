import { FlowDynamics } from './FlowDynamics';
import {movementClips} from '../offline/geometry/motion';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {ViewLOD} from './lod';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  RIG_REGION_META,
  SEMANTIC_PART_META,
  type BoneRegionStats,
  type CameraPresetId,
  type CanonicalPoseId,
  type LightingPresetId,
  type MagicBrushState,
  type PartSegmentRecord,
  type RigRegionKey,
  type SemanticPartCategory,
  type ShadingMode,
} from '@vigil/model-schema';
import { checkMaxBoneInfluences, classifyBone, computeBoneRegionStats } from './boneClassifier';
import { buildPartSegments, classifyMeshPart } from './partClassifier';

const PAINT_SIZE = 1024;
const PAINT_UNDO_MAX = 15;

interface MeshEntry {
  mesh: THREE.Mesh;
  name: string;
  baseMaterials: THREE.Material | THREE.Material[];
  partCategory: SemanticPartCategory;
  paintCanvas?: HTMLCanvasElement;
  paintCtx?: CanvasRenderingContext2D;
  paintTex?: THREE.CanvasTexture;
  /** Original `map`s replaced by paintTex (disposed on clear). */
  replacedMaps?: (THREE.Texture | null)[];
  paintUndoStack: ImageData[];
  baseColorAttr?: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  weightColorAttr?: THREE.BufferAttribute;
}

// Heatmap stops (w → sRGB hex)
const HEAT_STOPS: [number, number][] = [
  [0.0, 0x161e29],
  [0.05, 0x2563eb],
  [0.25, 0x2563eb],
  [0.42, 0x06b6d4],
  [0.58, 0x22c55e],
  [0.75, 0xeab308],
  [1.0, 0xef4444],
];
const HEAT_COLORS = HEAT_STOPS.map(([w, hex]) => ({ w, c: new THREE.Color().setHex(hex) }));

function heatColor(w: number, out: THREE.Color): THREE.Color {
  const v = clamp01(w);
  for (let i = 1; i < HEAT_COLORS.length; i++) {
    const a = HEAT_COLORS[i - 1];
    const b = HEAT_COLORS[i];
    if (v <= b.w) return out.copy(a.c).lerp(b.c, (v - a.w) / Math.max(1e-6, b.w - a.w));
  }
  return out.copy(HEAT_COLORS[HEAT_COLORS.length - 1].c);
}

/** Unlit material showing one channel of a packed texture (glTF ORM: G=roughness, B=metalness) × scalar. */
function channelMaterial(tex: THREE.Texture | null, channel: 'g' | 'b', scalar: number, side: THREE.Side): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ map: tex, side, toneMapped: false });
  mat.color.setRGB(scalar, scalar, scalar, THREE.SRGBColorSpace);
  if (tex) {
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP\n  vec4 sampledDiffuseColor = texture2D( map, vMapUv );\n  diffuseColor.rgb *= vec3( sampledDiffuseColor.${channel} );\n#endif`,
      );
    };
    mat.customProgramCacheKey = () => `vigil-channel-${channel}`;
  }
  return mat;
}

export interface LoadedModelMetadata {
  bones: THREE.Bone[];
  boneNames: string[];
  meshes: { name: string; triangles: number; visible: boolean; clothLayer?: string }[];
  morphNames: string[];
  clips: { name: string; duration: number }[];
  triangles: number;
  vertices: number;
  maxBoneInfluences: number;
  boneRegionBreakdown: BoneRegionStats[];
  partSegments: PartSegmentRecord[];
}

export interface ViewportTelemetry {
  fps: number;
  triangles: number;
  bones: number;
  morphs: number;
  drawCalls: number;
}

export interface ModelViewportEngineOptions {
  onTelemetry?: (t: ViewportTelemetry) => void;
  onFrameTime?: (time: number, duration: number) => void;
  onBrushStrokeCount?: (count: number) => void;
}

interface LightingPresetDef {
  key: { color: number; pos: [number, number, number]; scale: number };
  rim: { color: number; pos: [number, number, number]; scale: number };
  fill: { color: number; pos: [number, number, number]; scale: number };
  envIntensity: number;
  hemi: number;
}

const LIGHTING_PRESETS: Record<LightingPresetId, LightingPresetDef> = {
  'studio-neutral': {
    key: { color: 0xfff6ec, pos: [2.2, 3.2, 2.4], scale: 1 },
    rim: { color: 0xdbe8ff, pos: [-2.4, 2.6, -2.6], scale: 1 },
    fill: { color: 0xe8eef5, pos: [-2.6, 1.4, 2.0], scale: 1 },
    envIntensity: 0.85,
    hemi: 0.25,
  },
  'rim-dramatic': {
    key: { color: 0xffe9d2, pos: [2.8, 2.6, 1.2], scale: 0.85 },
    rim: { color: 0x9fd8ff, pos: [-1.6, 2.8, -3.2], scale: 2.4 },
    fill: { color: 0x7d8ca3, pos: [-2.8, 1.0, 1.6], scale: 0.35 },
    envIntensity: 0.35,
    hemi: 0.08,
  },
  'warm-daylight': {
    key: { color: 0xffdcae, pos: [3.0, 4.2, 2.0], scale: 1.25 },
    rim: { color: 0xffeed8, pos: [-2.2, 3.0, -2.4], scale: 0.8 },
    fill: { color: 0xbfd6ff, pos: [-2.6, 1.6, 2.4], scale: 0.8 },
    envIntensity: 1.0,
    hemi: 0.35,
  },
  'flat-inspection': {
    key: { color: 0xffffff, pos: [0, 3.0, 3.0], scale: 0.6 },
    rim: { color: 0xffffff, pos: [0, 2.5, -3.0], scale: 0.4 },
    fill: { color: 0xffffff, pos: [0, 1.0, 3.0], scale: 0.9 },
    envIntensity: 1.25,
    hemi: 0.7,
  },
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function makeUvCheckerTexture(): THREE.CanvasTexture {
  const size = 512;
  const cells = 16;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const step = size / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const dark = (x + y) % 2 === 0;
      ctx.fillStyle = dark ? '#1C2228' : '#C9CED3';
      ctx.fillRect(x * step, y * step, step, step);
    }
  }
  ctx.strokeStyle = '#3DC2AE';
  ctx.lineWidth = 2;
  for (let i = 0; i <= cells; i += 4) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let y = 0; y < cells; y += 2) {
    for (let x = 0; x < cells; x += 2) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#C9CED3' : '#1C2228';
      ctx.fillText(`${String.fromCharCode(65 + x / 2)}${y / 2}`, x * step + step / 2, y * step + step / 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function materialsOf(mesh: THREE.Mesh): THREE.Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function triangleCount(geom: THREE.BufferGeometry): number {
  const count = geom.index ? geom.index.count : geom.getAttribute('position')?.count ?? 0;
  return Math.floor(count / 3);
}

export class ModelViewportEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.01, 200);
  readonly controls: OrbitControls;

  private canvas: HTMLCanvasElement;
  private opts: ModelViewportEngineOptions;
  private clock = new THREE.Clock();
  private rafId = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;

  // Stage
  private stage = new THREE.Group();
  private grid: THREE.GridHelper;
  private keyLight = new THREE.DirectionalLight(0xffffff, 2);
  private rimLight = new THREE.DirectionalLight(0xffffff, 1.5);
  private fillLight = new THREE.DirectionalLight(0xffffff, 0.6);
  private hemiLight = new THREE.HemisphereLight(0xdfe8f0, 0x15191d, 0.25);
  private pmrem: THREE.PMREMGenerator;
  private envTexture: THREE.Texture;
  private lightingPreset: LightingPresetId = 'studio-neutral';
  private intensities = { key: 2.2, rim: 1.6, fill: 0.6 };

  // Model state
  private model: THREE.Object3D | null = null;
  private modelBox = new THREE.Box3();
  private bones: THREE.Bone[] = [];
  private lod=new ViewLOD();
  private meshList: THREE.Mesh[] = [];
  private entries = new Map<THREE.Mesh, MeshEntry>();
  /** Per-mode generated materials (albedo / roughness / metallic / part-id), disposed on rebuild. */
  private derivedMats: THREE.Material[] = [];
  private heatMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
  private hiddenMeshNames = new Set<string>();
  private selectedPartName: string | null = null;
  private isolatedPartName: string | null = null;

  // Magic brush
  private magicBrush: MagicBrushState = { enabled: false, color: '#3DC2AE', radius: 18, opacity: 0.75, strokeCount: 0 };
  private brushStrokes = 0;
  private paintHistory: { entry: MeshEntry; data: ImageData }[][] = [];
  private stroke: { pointerId: number; touched: Set<MeshEntry>; snapshots: { entry: MeshEntry; data: ImageData }[] } | null = null;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  // Canonical pose
  private canonicalPose: CanonicalPoseId = 'rest';
  private skeletons: THREE.Skeleton[] = [];
  private upperArmBones: THREE.Bone[] = [];
  private baseRM = new Map<THREE.MeshStandardMaterial, { r: number; m: number }>();
  private roughnessShift = 0;
  private metalnessShift = 0;
  private shadingMode: ShadingMode = 'pbr';
  private clayMat = new THREE.MeshStandardMaterial({ color: 0xc9c5be, roughness: 0.58, metalness: 0.04 });
  private wireMat = new THREE.MeshBasicMaterial({ color: 0x3dc2ae, wireframe: true });
  private normalMat = new THREE.MeshNormalMaterial();
  private uvMat: THREE.MeshStandardMaterial;
  private stats = { triangles: 0, vertices: 0, morphs: 0 };

  // Animation
  private mixer: THREE.AnimationMixer | null = null;
  private clips: THREE.AnimationClip[] = [];
  private activeAction: THREE.AnimationAction | null = null;
  private activeClipName = '';
  private playing = true;
  private speed = 1;
  private loop = true;

  // Morphs
  private morphTargets = new Map<string, { mesh: THREE.Mesh; index: number }[]>();
  private morphOverrides = new Map<string, number>();

  // Skeleton overlay
  private skeletonLines: THREE.LineSegments;
  private skeletonGeom = new THREE.BufferGeometry();
  private bonePairs: { parent: THREE.Bone; child: THREE.Bone; region: RigRegionKey }[] = [];
  private visiblePairs: { parent: THREE.Bone; child: THREE.Bone }[] = [];
  private hiddenRegions = new Set<RigRegionKey>();
  private showSkeleton = false;
  private selectedBone: THREE.Bone | null = null;
  private selectionMarker: THREE.Group;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();

  // Camera tween
  private camGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;

  // Telemetry
  private frameCount = 0;
  private lastTelemetry = performance.now();
  private fps = 0;

  constructor(canvas: HTMLCanvasElement, opts: ModelViewportEngineOptions = {}) {
    this.canvas = canvas;
    this.opts = opts;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    const gl=this.renderer.getContext();
    const dbg=gl.getExtension('WEBGL_debug_renderer_info');
    this.softwareGPU=/swiftshader|llvmpipe|software rasterizer|basic render driver/i.test(
      String(gl.getParameter(dbg?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)));
    this.renderer.setPixelRatio(this.softwareGPU?.75:Math.min(window.devicePixelRatio,2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !this.softwareGPU;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x0b0d0f, 1);

    this.scene.background = new THREE.Color(0x0b0d0f);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;

    this.camera.position.set(2.2, 1.6, 3.2);
    // Brush listeners registered (capture) before OrbitControls so we can disable it before it sees the event.
    canvas.addEventListener('pointerdown', this.onBrushPointerDown, { capture: true });
    canvas.addEventListener('pointermove', this.onBrushPointerMove);
    canvas.addEventListener('pointerup', this.onBrushPointerUp);
    canvas.addEventListener('pointercancel', this.onBrushPointerUp);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0.9, 0);
    this.controls.minDistance = 0.1;
    this.controls.maxDistance = 50;
    this.controls.autoRotateSpeed = 1.2;
    this.controls.addEventListener('start', () => {
      this.camGoal = null;
    });

    // Turntable disc + ring
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.2, 0.04, 96),
      new THREE.MeshStandardMaterial({ color: 0x15191d, roughness: 0.85, metalness: 0.05 }),
    );
    disc.position.y = -0.02;
    disc.receiveShadow = true;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.2, 0.006, 8, 128),
      new THREE.MeshBasicMaterial({ color: 0x2a3138 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.0;
    this.stage.add(disc, ring);
    this.grid = new THREE.GridHelper(10, 40, 0x3dc2ae, 0x242a30);
    this.grid.position.y = 0.001;
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.55;
    this.stage.add(this.grid);
    this.scene.add(this.stage);

    // Lights
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.bias = -0.0002;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight, this.keyLight.target, this.rimLight, this.fillLight, this.hemiLight);
    this.applyLighting();

    // UV checker
    this.uvMat = new THREE.MeshStandardMaterial({ map: makeUvCheckerTexture(), roughness: 0.7, metalness: 0 });

    // Skeleton overlay
    this.skeletonGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.skeletonGeom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.skeletonLines = new THREE.LineSegments(
      this.skeletonGeom,
      new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, transparent: true, opacity: 0.92 }),
    );
    this.skeletonLines.renderOrder = 999;
    this.skeletonLines.frustumCulled = false;
    this.skeletonLines.visible = false;
    this.scene.add(this.skeletonLines);

    this.selectionMarker = new THREE.Group();
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.95 });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), markerMat);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x3dc2ae, depthTest: false, transparent: true, opacity: 0.28 }),
    );
    const crossMat = new THREE.LineBasicMaterial({ color: 0x3dc2ae, depthTest: false, transparent: true });
    const cross = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.Float32BufferAttribute([-4, 0, 0, 4, 0, 0, 0, -4, 0, 0, 4, 0, 0, 0, -4, 0, 0, 4], 3),
      ),
      crossMat,
    );
    this.selectionMarker.add(sphere, glow, cross);
    this.selectionMarker.traverse((o) => (o.renderOrder = 1000));
    this.selectionMarker.visible = false;
    this.scene.add(this.selectionMarker);

    this.resize();
    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas.parentElement);
    }
    document.addEventListener('visibilitychange',this.resetTime);
    this.installQaHandle();
    this.rafId = requestAnimationFrame(this.tick);
  }

  // ---------------------------------------------------------------- lifecycle

  resize(): void {
    const parent = this.canvas.parentElement;
    const w = Math.max(1, parent?.clientWidth ?? this.canvas.clientWidth);
    const h = Math.max(1, parent?.clientHeight ?? this.canvas.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private softwareGPU=false;
  private fullMesh=true;
  private lodReady=false;

  setFullMesh(full:boolean){
    this.fullMesh=full;
    if(!full&&!this.lodReady&&this.model&&this.stats.triangles>=200000){
      this.lod.prepare(this.meshList,this.stats.triangles);
      this.lodReady=true;
    }
  }

  private resetTime=()=>{
    this.clock.start();
    this.frameCount=0;
    this.lastTelemetry=performance.now();
  };

  private flow?:FlowDynamics;
  private tick = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.tick);
    if(document.hidden)return;
    const elapsed=this.clock.getDelta();
    const dt=Math.min(elapsed,0.1);

    if (this.canonicalPose !== 'rest') {this.flow?.reset();this.applyCanonicalPose();}
    else if (this.mixer && this.playing && this.speed>0) {
      this.flow?.restore();
      this.mixer.update(elapsed * this.speed);
      if(this.activeAction?.isRunning())this.flow?.update(elapsed*this.speed,this.activeClipName);
    }
    // User slider overrides win over animated morph tracks.
    if (this.morphOverrides.size) this.applyMorphOverrides();

    if (this.camGoal) {
      const k = 1 - Math.pow(0.0015, dt);
      this.camera.position.lerp(this.camGoal.pos, k);
      this.controls.target.lerp(this.camGoal.target, k);
      if (this.camera.position.distanceTo(this.camGoal.pos) < 1e-3) this.camGoal = null;
    }
    this.controls.update();

    if (this.showSkeleton && this.model) this.updateSkeletonOverlay();

    if(this.fullMesh)this.renderer.render(this.scene,this.camera);
    else {
      const distance=this.camera.position.distanceTo(this.controls.target);
      this.lod.draw(this.softwareGPU?distance*2:distance,()=>this.renderer.render(this.scene,this.camera));
    }

    if (this.activeAction && this.opts.onFrameTime) {
      const dur = this.activeAction.getClip().duration;
      this.opts.onFrameTime(this.loop ? this.activeAction.time % (dur || 1) : this.activeAction.time, dur);
    }

    this.frameCount++;
    const now = performance.now();
    if (now - this.lastTelemetry >= 200) {
      this.fps = (this.frameCount * 1000) / (now - this.lastTelemetry);
      this.frameCount = 0;
      this.lastTelemetry = now;
      this.opts.onTelemetry?.({
        fps: this.fps,
        triangles: this.stats.triangles,
        bones: this.bones.length,
        morphs: this.stats.morphs,
        drawCalls: this.renderer.info.render.calls,
      });
    }
  };

  dispose(): void {
    this.disposed = true;
    document.removeEventListener('visibilitychange',this.resetTime);
    cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onBrushPointerDown, { capture: true });
    this.canvas.removeEventListener('pointermove', this.onBrushPointerMove);
    this.canvas.removeEventListener('pointerup', this.onBrushPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onBrushPointerUp);
    this.clearModel();
    this.heatMat.dispose();
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if (m.material) materialsOf(m).forEach((mat) => mat.dispose());
    });
    this.clayMat.dispose();
    this.wireMat.dispose();
    this.normalMat.dispose();
    this.uvMat.map?.dispose();
    this.uvMat.dispose();
    this.envTexture.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    const w = window as unknown as { __vigilViewport?: unknown };
    if (w.__vigilViewport) delete w.__vigilViewport;
  }

  private installQaHandle(): void {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    (window as unknown as { __vigilViewport: unknown }).__vigilViewport = {
      get loaded() {
        return self.model !== null;
      },
      get boneCount() {
        return self.bones.length;
      },
      get morphCount() {
        return self.stats.morphs;
      },
      get triangles() {
        return self.stats.triangles;
      },
      get clips() {
        return self.clips.map((c) => c.name);
      },
      get activeClip() {
        return self.activeClipName;
      },
      get shadingMode() {
        return self.shadingMode;
      },
      setCameraLookAt(tx: number, ty: number, tz: number, px: number, py: number, pz: number) {
        self.camGoal = null;
        self.controls.target.set(tx, ty, tz);
        self.camera.position.set(px, py, pz);
        self.camera.near = 0.005;
        self.camera.far = 50;
        self.camera.updateProjectionMatrix();
        self.controls.update();
      },
    };
  }

  // ---------------------------------------------------------------- loading

  private loadGeneration = 0;
  clearModel(): void {
    ++this.loadGeneration;
    this.lod.clear();
    this.lodReady=false;
    if (!this.model) return;
    this.flow?.reset();this.flow=undefined;
    this.mixer?.stopAllAction();
    if (this.model) this.mixer?.uncacheRoot(this.model);
    this.mixer = null;
    this.activeAction = null;
    this.activeClipName = '';
    this.endStroke();
    // restore originals before disposing so we dispose the real materials
    this.disposeDerived();
    for (const entry of this.entries.values()) {
      entry.mesh.material = entry.baseMaterials;
      if (entry.baseColorAttr) entry.mesh.geometry.setAttribute('color', entry.baseColorAttr);
      else entry.mesh.geometry.deleteAttribute('color');
      // paintTex is attached as `map` and disposed below; originals it replaced are not reachable anymore
      entry.replacedMaps?.forEach((t) => t?.dispose());
      entry.paintUndoStack = [];
    }
    this.paintHistory = [];
    this.brushStrokes = 0;
    this.skeletons = [];
    this.upperArmBones = [];
    const disposedMats = new Set<THREE.Material>();
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of materialsOf(m)) {
        if (disposedMats.has(mat)) continue;
        disposedMats.add(mat);
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    this.scene.remove(this.model);
    this.model = null;
    this.bones = [];
    this.meshList = [];
    this.entries.clear();
    this.baseRM.clear();
    this.morphTargets.clear();
    this.morphOverrides.clear();
    this.bonePairs = [];
    this.visiblePairs = [];
    this.clips = [];
    this.selectedBone = null;
    this.selectionMarker.visible = false;
    this.stats = { triangles: 0, vertices: 0, morphs: 0 };
  }

  async loadModel(urlOrObjectUrl: string): Promise<LoadedModelMetadata> {
    const generation = ++this.loadGeneration;
    const gltf = await new GLTFLoader().loadAsync(urlOrObjectUrl);
    if (generation !== this.loadGeneration) throw new Error('Model selection changed');
    if (this.disposed) throw new Error('Viewport disposed during load');
    this.clearModel();

    const root = gltf.scene;
    root.updateMatrixWorld(true);

    // Center on X/Z, ground on Y (min.y = 0)
    const box = new THREE.Box3().setFromObject(root);
    const center = box.getCenter(new THREE.Vector3());
    root.position.x -= center.x;
    root.position.z -= center.z;
    root.position.y -= box.min.y;
    root.updateMatrixWorld(true);
    this.modelBox.setFromObject(root);

    const boneSet = new Set<THREE.Bone>();
    const morphNameSet = new Set<string>();
    const meshes: LoadedModelMetadata['meshes'] = [];
    let triangles = 0;
    let vertices = 0;

    root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) boneSet.add(obj as THREE.Bone);
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const meshName = mesh.name || `mesh_${this.meshList.length}`;
      this.meshList.push(mesh);
      this.entries.set(mesh, {
        mesh,
        name: meshName,
        baseMaterials: mesh.material,
        partCategory: classifyMeshPart(meshName),
        paintUndoStack: [],
        baseColorAttr: mesh.geometry.getAttribute('color'),
      });
      const tris = triangleCount(mesh.geometry);
      triangles += tris;
      vertices += mesh.geometry.getAttribute('position')?.count ?? 0;
      meshes.push({ name: mesh.name || `mesh_${meshes.length}`, triangles: tris, visible: mesh.visible, clothLayer: mesh.userData.clothLayer });
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        const sk = (mesh as THREE.SkinnedMesh).skeleton;
        if (!this.skeletons.includes(sk)) this.skeletons.push(sk);
        sk.bones.forEach((b) => boneSet.add(b));
        mesh.frustumCulled = false; // skinned bounds are unreliable while animating
      }
      if (mesh.morphTargetDictionary) {
        for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
          morphNameSet.add(name);
          const list = this.morphTargets.get(name) ?? [];
          list.push({ mesh, index });
          this.morphTargets.set(name, list);
        }
      }
      for (const mat of materialsOf(mesh)) this.tuneMaterial(mesh, mat);
    });

    this.model = root;
    this.scene.add(root);
    this.bones = [...boneSet];
    this.stats = { triangles, vertices, morphs: morphNameSet.size };
    this.buildBonePairs();
    this.fitShadowCamera();
    this.upperArmBones = this.bones.filter((b) =>
      /upper[_\s.-]?arm|arm[_\s.-]?upper|^(mixamorig\d*:)?(left|right)arm$|^arm[_.-]?[lr]$|^[lr][_.-]arm$/i.test(b.name),
    );

    // Animation
    this.clips = [...(gltf.animations ?? [])];
    // Offer motion previews to older Vigil rigs. Imported animations take precedence.
    if(['hips','cloth_hem_L','cloth_hem_R','sash_tie','thigh_L'].every(n=>root.getObjectByName(n) instanceof THREE.Bone)){
      for(const clip of movementClips()){
        if(!this.clips.some(c=>c.name===clip.name)&&clip.tracks.every(track=>
          root.getObjectByName(track.name.split('.')[0]) instanceof THREE.Bone))this.clips.push(clip);
      }
    }
    this.flow=new FlowDynamics(root);
    this.mixer = new THREE.AnimationMixer(root);
    this.applyVisibility();
    this.applyShadingMode(this.shadingMode);
    this.setFullMesh(this.fullMesh);
    this.setCameraPreset('3q', true);

    return {
      bones: this.bones,
      boneNames: this.bones.map((b) => b.name),
      meshes,
      morphNames: [...morphNameSet],
      clips: this.clips.map((c) => ({ name: c.name, duration: c.duration })),
      triangles,
      vertices,
      maxBoneInfluences: checkMaxBoneInfluences(root),
      boneRegionBreakdown: computeBoneRegionStats(this.bones, this.hiddenRegions),
      partSegments: buildPartSegments(this.meshList, new Set()),
    };
  }

  /** Hair / skin PBR fix-ups applied once to original materials. */
  private tuneMaterial(mesh: THREE.Mesh, mat: THREE.Material): void {
    const std = mat as THREE.MeshStandardMaterial;
    if (!std.isMeshStandardMaterial) return;
    const label = `${mesh.name} ${mat.name}`.toLowerCase();
    if (/hair|bang|ponytail|braid|fringe/.test(label)) {
      const isCard = !!std.map && (std.transparent || std.alphaTest > 0 || !!std.alphaMap || /card|strand/.test(label));
      if (isCard) {
        std.alphaTest = 0.35;
        std.transparent = false;
        std.depthWrite = true;
        std.side = THREE.DoubleSide;
        std.roughness = 0.56;
      } else {
        // under-scalp / matte hair base
        std.roughness = Math.max(std.roughness, 0.92);
      }
      std.needsUpdate = true;
    } else if (/skin|body|face|head|arm|leg|hand|neck/.test(label)) {
      std.roughness = Math.max(std.roughness, 0.52);
    }
    if (std.map) std.map.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.baseRM.set(std, { r: std.roughness, m: std.metalness });
    this.applyRMShift(std);
  }

  private applyRMShift(std: THREE.MeshStandardMaterial): void {
    const base = this.baseRM.get(std);
    if (!base) return;
    std.roughness = clamp01(base.r + this.roughnessShift);
    std.metalness = clamp01(base.m + this.metalnessShift);
  }

  setMaterialShift(roughnessShift: number, metalnessShift: number): void {
    if (roughnessShift === this.roughnessShift && metalnessShift === this.metalnessShift) return;
    this.roughnessShift = roughnessShift;
    this.metalnessShift = metalnessShift;
    for (const std of this.baseRM.keys()) this.applyRMShift(std);
  }

  private fitShadowCamera(): void {
    const size = this.modelBox.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 1) * 0.9;
    const cam = this.keyLight.shadow.camera;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = 0.01;
    cam.far = r * 8;
    cam.updateProjectionMatrix();
    this.applyLighting();
  }

  // ---------------------------------------------------------------- shading / lighting

  private disposeDerived(): void {
    for (const m of this.derivedMats) m.dispose();
    this.derivedMats = [];
  }

  private getHeatmapBoneName(): string | null {
    if (this.selectedBone) return this.selectedBone.name;
    const preferred = this.bones.find((b) => /hips|pelvis|spine/i.test(b.name));
    return preferred?.name ?? this.bones[0]?.name ?? null;
  }

  private rebuildWeightHeatmap(): void {
    const boneName = this.getHeatmapBoneName();
    const c = new THREE.Color();
    for (const entry of this.entries.values()) {
      const mesh = entry.mesh;
      const geom = mesh.geometry;
      const posAttr = geom.getAttribute('position');
      if (!posAttr) continue;
      const vCount = posAttr.count;
      let colAttr = entry.weightColorAttr;
      if (!colAttr || colAttr.count !== vCount) {
        colAttr = new THREE.BufferAttribute(new Float32Array(vCount * 3), 3);
        entry.weightColorAttr = colAttr;
      }
      const arr = colAttr.array as Float32Array;
      const skinned = mesh as THREE.SkinnedMesh;
      const idxAttr = skinned.isSkinnedMesh ? geom.getAttribute('skinIndex') : null;
      const wtAttr = skinned.isSkinnedMesh ? geom.getAttribute('skinWeight') : null;
      const boneIdx =
        skinned.isSkinnedMesh && boneName
          ? skinned.skeleton.bones.findIndex((b) => b.name === boneName)
          : -1;

      if (boneIdx >= 0 && idxAttr && wtAttr) {
        for (let v = 0; v < vCount; v++) {
          let w = 0;
          for (let k = 0; k < 4; k++) {
            const bi = Math.round(idxAttr.getComponent(v, k));
            if (bi === boneIdx) w += wtAttr.getComponent(v, k);
          }
          heatColor(w, c);
          arr[v * 3] = c.r;
          arr[v * 3 + 1] = c.g;
          arr[v * 3 + 2] = c.b;
        }
      } else {
        heatColor(0, c);
        for (let v = 0; v < vCount; v++) {
          arr[v * 3] = c.r;
          arr[v * 3 + 1] = c.g;
          arr[v * 3 + 2] = c.b;
        }
      }
      colAttr.needsUpdate = true;
      geom.setAttribute('color', colAttr);
    }
  }

  private restoreGeometryColors(): void {
    for (const entry of this.entries.values()) {
      if (entry.baseColorAttr) entry.mesh.geometry.setAttribute('color', entry.baseColorAttr);
      else entry.mesh.geometry.deleteAttribute('color');
    }
  }

  setShadingMode(mode: ShadingMode): void {
    if (mode === this.shadingMode) return;
    this.shadingMode = mode;
    this.applyShadingMode(mode);
  }

  private applyShadingMode(mode: ShadingMode): void {
    this.disposeDerived();
    if (mode !== 'weight-heatmap') this.restoreGeometryColors();
    else this.rebuildWeightHeatmap();

    this.renderer.setClearColor(mode === 'wireframe' ? 0x0e1113 : 0x0b0d0f, 1);

    const staticOverride =
      mode === 'clay' ? this.clayMat
      : mode === 'wireframe' ? this.wireMat
      : mode === 'normals' ? this.normalMat
      : mode === 'uv' ? this.uvMat
      : mode === 'weight-heatmap' ? this.heatMat
      : null;

    for (const entry of this.entries.values()) {
      const { mesh, baseMaterials, partCategory } = entry;
      if (mode === 'pbr') {
        mesh.material = baseMaterials;
        continue;
      }
      if (staticOverride) {
        mesh.material = staticOverride;
        continue;
      }
      const srcs = Array.isArray(baseMaterials) ? baseMaterials : [baseMaterials];
      const nextMats = srcs.map((src) => {
        const std = src as THREE.MeshStandardMaterial;
        const side = src.side ?? THREE.FrontSide;
        if(mode==='provenance'){
          const mask=mesh.userData.observedUV32;
          const pixels=new Uint8Array(32*32*4);
          for(let y=0;y<32;y++)for(let x=0;x<32;x++){
            const observed=mask?mask[y]&(1<<x):mesh.name==='head_face'&&mesh.userData.scan&&!mesh.userData.scan.mirrored;
            pixels.set(observed?[62,212,176,255]:[246,156,68,255],4*(32*y+x));
          }
          const tex=new THREE.DataTexture(pixels,32,32);
          tex.colorSpace=THREE.SRGBColorSpace;tex.needsUpdate=true;
          const m=new THREE.MeshBasicMaterial({map:tex,side,toneMapped:false});
          m.addEventListener('dispose',()=>tex.dispose());this.derivedMats.push(m);return m;
        }
        if (mode === 'part-id') {
          const isSelected = this.selectedPartName === entry.name;
          const dimmed = this.selectedPartName !== null && !isSelected;
          const col = new THREE.Color(SEMANTIC_PART_META[partCategory].color);
          if (dimmed) col.multiplyScalar(0.45);
          const m = new THREE.MeshStandardMaterial({
            color: col,
            emissive: isSelected ? col : new THREE.Color(0x000000),
            emissiveIntensity: isSelected ? 0.35 : 0,
            roughness: 0.48,
            metalness: 0.05,
            side,
          });
          this.derivedMats.push(m);
          return m;
        }
        if (mode === 'albedo') {
          const m = new THREE.MeshBasicMaterial({
            map: entry.paintTex ?? std.map ?? null,
            color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
            alphaTest: std.alphaTest ?? 0,
            transparent: false,
            side,
            toneMapped: false,
          });
          this.derivedMats.push(m);
          return m;
        }
        if (mode === 'roughness') {
          const m = channelMaterial(std.roughnessMap ?? null, 'g', std.isMeshStandardMaterial ? std.roughness : 0.6, side);
          this.derivedMats.push(m);
          return m;
        }
        // metallic
        const m = channelMaterial(std.metalnessMap ?? null, 'b', std.isMeshStandardMaterial ? std.metalness : 0.0, side);
        this.derivedMats.push(m);
        return m;
      });
      mesh.material = Array.isArray(baseMaterials) ? nextMats : nextMats[0];
    }
  }

  setLightingPreset(preset: LightingPresetId): void {
    this.lightingPreset = preset;
    this.applyLighting();
  }

  setLightIntensities(p: { exposure?: number; key?: number; rim?: number; fill?: number }): void {
    if (p.exposure !== undefined) this.renderer.toneMappingExposure = p.exposure;
    if (p.key !== undefined) this.intensities.key = p.key;
    if (p.rim !== undefined) this.intensities.rim = p.rim;
    if (p.fill !== undefined) this.intensities.fill = p.fill;
    this.applyLighting();
  }

  private applyLighting(): void {
    const def = LIGHTING_PRESETS[this.lightingPreset];
    const size = this.modelBox.isEmpty() ? 1.8 : Math.max(this.modelBox.getSize(this.tmpA).y, 0.5);
    const s = size / 1.8;
    const cy = this.modelBox.isEmpty() ? 0.9 : (this.modelBox.min.y + this.modelBox.max.y) / 2;
    const place = (light: THREE.DirectionalLight, cfg: LightingPresetDef['key'], intensity: number) => {
      light.color.setHex(cfg.color);
      light.intensity = intensity * cfg.scale;
      light.position.set(cfg.pos[0] * s, cfg.pos[1] * s, cfg.pos[2] * s);
    };
    place(this.keyLight, def.key, this.intensities.key);
    place(this.rimLight, def.rim, this.intensities.rim);
    place(this.fillLight, def.fill, this.intensities.fill);
    this.keyLight.target.position.set(0, cy, 0);
    this.rimLight.target.position.set(0, cy, 0);
    this.fillLight.target.position.set(0, cy, 0);
    this.hemiLight.intensity = def.hemi;
    this.scene.environmentIntensity = def.envIntensity;
  }

  setShowGrid(show: boolean): void {
    this.grid.visible = show;
  }

  setAutoRotate(on: boolean): void {
    this.controls.autoRotate = on;
  }

  private applyVisibility(): void {
    for (const [mesh, entry] of this.entries) {
      const hiddenByList = this.hiddenMeshNames.has(entry.name);
      const hiddenByIsolate = this.isolatedPartName !== null && this.isolatedPartName !== entry.name;
      mesh.visible = !hiddenByList && !hiddenByIsolate;
    }
  }

  setHiddenMeshes(names: string[]): void {
    this.hiddenMeshNames = new Set(names);
    this.applyVisibility();
  }

  setPartSelection(selectedName: string | null, isolatedName: string | null): void {
    const selChanged = this.selectedPartName !== selectedName;
    const isoChanged = this.isolatedPartName !== isolatedName;
    this.selectedPartName = selectedName;
    this.isolatedPartName = isolatedName;
    if (isoChanged) this.applyVisibility();
    if (selChanged && this.shadingMode === 'part-id') this.applyShadingMode('part-id');
  }

  // ---------------------------------------------------------------- skeleton overlay

  private buildBonePairs(): void {
    this.bonePairs = [];
    for (const child of this.bones) {
      const parent = child.parent as THREE.Bone | null;
      if (parent && (parent as THREE.Bone).isBone) {
        this.bonePairs.push({ parent, child, region: classifyBone(child.name) });
      }
    }
    this.rebuildVisiblePairs();
  }

  private rebuildVisiblePairs(): void {
    const pairs = this.bonePairs.filter((p) => !this.hiddenRegions.has(p.region));
    this.visiblePairs = pairs;
    const n = Math.max(1, pairs.length) * 6;
    const posAttr = this.skeletonGeom.getAttribute('position') as THREE.BufferAttribute;
    if (posAttr.array.length < n) {
      this.skeletonGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n), 3).setUsage(THREE.DynamicDrawUsage));
      this.skeletonGeom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n), 3));
    }
    const colors = this.skeletonGeom.getAttribute('color') as THREE.BufferAttribute;
    const c = new THREE.Color();
    pairs.forEach((p, i) => {
      c.set(RIG_REGION_META[p.region].color);
      colors.setXYZ(i * 2, c.r, c.g, c.b);
      colors.setXYZ(i * 2 + 1, c.r, c.g, c.b);
    });
    colors.needsUpdate = true;
    this.skeletonGeom.setDrawRange(0, pairs.length * 2);
  }

  private updateSkeletonOverlay(): void {
    const pos = this.skeletonGeom.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < this.visiblePairs.length; i++) {
      const { parent, child } = this.visiblePairs[i];
      this.tmpA.setFromMatrixPosition(parent.matrixWorld);
      this.tmpB.setFromMatrixPosition(child.matrixWorld);
      const o = i * 6;
      arr[o] = this.tmpA.x;
      arr[o + 1] = this.tmpA.y;
      arr[o + 2] = this.tmpA.z;
      arr[o + 3] = this.tmpB.x;
      arr[o + 4] = this.tmpB.y;
      arr[o + 5] = this.tmpB.z;
    }
    pos.needsUpdate = true;

    if (this.selectedBone) {
      this.selectedBone.getWorldPosition(this.selectionMarker.position);
      const h = this.modelBox.isEmpty() ? 1.8 : this.modelBox.getSize(this.tmpA).y;
      const pulse = 1 + 0.15 * Math.sin(performance.now() * 0.006);
      this.selectionMarker.scale.setScalar(h * 0.006 * pulse);
      this.selectionMarker.visible = true;
    }
  }

  setShowSkeleton(show: boolean): void {
    this.showSkeleton = show;
    this.skeletonLines.visible = show;
    this.selectionMarker.visible = show && !!this.selectedBone;
  }

  setHiddenBoneRegions(regions: RigRegionKey[]): void {
    const next = new Set(regions);
    if (next.size === this.hiddenRegions.size && regions.every((r) => this.hiddenRegions.has(r))) return;
    this.hiddenRegions = next;
    this.rebuildVisiblePairs();
  }

  getBoneRegionStats(): BoneRegionStats[] {
    return computeBoneRegionStats(this.bones, this.hiddenRegions);
  }

  setSelectedBone(name: string | null): void {
    this.selectedBone = name ? this.bones.find((b) => b.name === name) ?? null : null;
    this.selectionMarker.visible = this.showSkeleton && !!this.selectedBone;
    if (this.shadingMode === 'weight-heatmap') this.rebuildWeightHeatmap();
  }

  // ---------------------------------------------------------------- magic brush & canonical pose

  setMagicBrush(next: Partial<MagicBrushState>): void {
    this.magicBrush = { ...this.magicBrush, ...next };
    if (!this.magicBrush.enabled) this.endStroke();
  }

  undoMagicBrush(): number {
    const batch = this.paintHistory.pop();
    if (!batch) return this.brushStrokes;
    for (const item of batch) {
      if (item.entry.paintCtx && item.entry.paintTex) {
        item.entry.paintCtx.putImageData(item.data, 0, 0);
        item.entry.paintTex.needsUpdate = true;
      }
    }
    this.brushStrokes = Math.max(0, this.brushStrokes - 1);
    this.opts.onBrushStrokeCount?.(this.brushStrokes);
    return this.brushStrokes;
  }

  private endStroke(): void {
    if (!this.stroke) return;
    if (this.stroke.snapshots.length) {
      this.paintHistory.push(this.stroke.snapshots);
      if (this.paintHistory.length > PAINT_UNDO_MAX) this.paintHistory.shift();
      this.brushStrokes += 1;
      this.opts.onBrushStrokeCount?.(this.brushStrokes);
    }
    this.stroke = null;
    this.controls.enabled = true;
  }

  private ensurePaintSurface(entry: MeshEntry): boolean {
    if (entry.paintCanvas && entry.paintCtx && entry.paintTex) return true;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PAINT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    const mats = Array.isArray(entry.baseMaterials) ? entry.baseMaterials : [entry.baseMaterials];
    const firstStd = mats.find((m) => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) as
      | THREE.MeshStandardMaterial
      | undefined;
    const srcTex = firstStd?.map ?? null;
    const flipY = srcTex ? srcTex.flipY : false;

    ctx.fillStyle = firstStd?.color ? `#${firstStd.color.getHexString()}` : '#d9d5ce';
    ctx.fillRect(0, 0, PAINT_SIZE, PAINT_SIZE);
    if (srcTex?.image) {
      try {
        ctx.drawImage(srcTex.image as CanvasImageSource, 0, 0, PAINT_SIZE, PAINT_SIZE);
      } catch {
        // tainted or unready image: keep solid base fill
      }
    }

    const paintTex = new THREE.CanvasTexture(canvas);
    paintTex.flipY = flipY;
    paintTex.colorSpace = THREE.SRGBColorSpace;
    paintTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    paintTex.needsUpdate = true;

    const replaced: (THREE.Texture | null)[] = [];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial) {
        replaced.push(std.map ?? null);
        std.map = paintTex;
        std.needsUpdate = true;
      }
    }
    entry.paintCanvas = canvas;
    entry.paintCtx = ctx;
    entry.paintTex = paintTex;
    entry.replacedMaps = replaced;
    if (this.shadingMode === 'albedo') this.applyShadingMode('albedo');
    return true;
  }

  private paintAtPointer(e: PointerEvent): void {
    if (!this.model) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.meshList, false);
    const hit = hits.find((h) => h.object.visible && h.uv);
    if (!hit || !hit.uv) return;
    const entry = this.entries.get(hit.object as THREE.Mesh);
    if (!entry || !this.ensurePaintSurface(entry)) return;
    if (this.stroke && !this.stroke.touched.has(entry)) {
      this.stroke.touched.add(entry);
      const snap = entry.paintCtx!.getImageData(0, 0, PAINT_SIZE, PAINT_SIZE);
      this.stroke.snapshots.push({ entry, data: snap });
    }
    const ctx = entry.paintCtx!;
    const u = ((hit.uv.x % 1) + 1) % 1;
    const vRaw = ((hit.uv.y % 1) + 1) % 1;
    const px = u * PAINT_SIZE;
    const py = (entry.paintTex!.flipY ? 1 - vRaw : vRaw) * PAINT_SIZE;
    const r = Math.max(2, this.magicBrush.radius * (PAINT_SIZE / 1024));

    const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
    const col = new THREE.Color(this.magicBrush.color);
    const rgb = `${Math.round(col.r * 255)}, ${Math.round(col.g * 255)}, ${Math.round(col.b * 255)}`;
    grad.addColorStop(0, `rgba(${rgb}, ${this.magicBrush.opacity})`);
    grad.addColorStop(0.65, `rgba(${rgb}, ${this.magicBrush.opacity * 0.55})`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
    entry.paintTex!.needsUpdate = true;
  }

  private onBrushPointerDown = (e: PointerEvent): void => {
    if (!this.magicBrush.enabled || e.button !== 0 || e.altKey) return;
    this.controls.enabled = false;
    this.stroke = { pointerId: e.pointerId, touched: new Set(), snapshots: [] };
    this.paintAtPointer(e);
  };

  private onBrushPointerMove = (e: PointerEvent): void => {
    if (!this.stroke || e.pointerId !== this.stroke.pointerId) return;
    this.paintAtPointer(e);
  };

  private onBrushPointerUp = (e: PointerEvent): void => {
    if (!this.stroke || e.pointerId !== this.stroke.pointerId) return;
    this.endStroke();
  };

  setCanonicalPose(pose: CanonicalPoseId): void {
    this.canonicalPose = pose;
    if (pose === 'rest' && this.mixer && this.activeAction) {
      this.activeAction.enabled = true;
      this.mixer.update(0);
    }
  }

  private applyCanonicalPose(): void {
    for (const sk of this.skeletons) sk.pose();
    if (this.canonicalPose === 'rest') return;
    const angle = this.canonicalPose === 't-pose' ? 0.85 : 0.42;
    for (const bone of this.upperArmBones) {
      const isLeft = /left|_l$|\.l$|^l_/i.test(bone.name);
      bone.rotation.z += isLeft ? angle : -angle;
    }
  }

  // ---------------------------------------------------------------- animation / morphs

  playClip(name: string): void {
    if (!this.mixer) return;
    const clip = this.clips.find((c) => c.name === name);
    if (!clip) {
      this.activeAction?.stop();
      this.activeAction = null;
      this.activeClipName = '';
      return;
    }
    if (this.activeClipName === name && this.activeAction) return;
    this.flow?.restore();
    const next = this.mixer.clipAction(clip);
    next.reset();
    next.setLoop(this.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = true;
    next.play();
    if (this.activeAction && this.activeAction !== next) this.activeAction.crossFadeTo(next, 0.2, false);
    this.activeAction = next;
    this.activeClipName = name;
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  setSpeed(speed: number): void {
    this.speed = speed;
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
    this.activeAction?.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  }

  seekTime(t: number): void {
    if (!this.mixer || !this.activeAction) return;
    this.flow?.reset();
    const dur = this.activeAction.getClip().duration;
    this.activeAction.enabled = true;
    this.activeAction.paused = false;
    this.activeAction.time = Math.max(0, Math.min(t, dur));
    this.mixer.update(0);
    if (this.morphOverrides.size) this.applyMorphOverrides();
  }

  getActiveClipDuration(): number {
    return this.activeAction?.getClip().duration ?? 0;
  }

  setMorphWeight(name: string, value: number): void {
    const targets = this.morphTargets.get(name);
    if (!targets) return;
    if (value === 0) this.morphOverrides.delete(name);
    else this.morphOverrides.set(name, value);
    for (const { mesh, index } of targets) {
      if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[index] = value;
    }
  }

  /** Bulk-sync from store; names absent from `weights` are reset to 0. */
  setMorphWeights(weights: Record<string, number>): void {
    for (const name of this.morphTargets.keys()) this.setMorphWeight(name, weights[name] ?? 0);
  }

  resetMorphs(): void {
    this.morphOverrides.clear();
    for (const targets of this.morphTargets.values()) {
      for (const { mesh, index } of targets) if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[index] = 0;
    }
  }

  private applyMorphOverrides(): void {
    for (const [name, value] of this.morphOverrides) {
      const targets = this.morphTargets.get(name);
      if (!targets) continue;
      for (const { mesh, index } of targets) if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[index] = value;
    }
  }

  // ---------------------------------------------------------------- camera / capture

  setCameraPreset(preset: CameraPresetId, immediate = false): void {
    const box = this.modelBox.isEmpty() ? new THREE.Box3(new THREE.Vector3(-0.4, 0, -0.4), new THREE.Vector3(0.4, 1.8, 0.4)) : this.modelBox;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const h = Math.max(size.y, 0.01);
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const fitDist = (extent: number) => (extent / 2 / Math.tan(fov / 2)) * 1.18 + Math.max(size.x, size.z) / 2;

    const target = center.clone();
    let dir = new THREE.Vector3(0, 0, 1);
    let dist = fitDist(Math.max(h, size.x / this.camera.aspect));
    switch (preset) {
      case 'front':
        break;
      case 'back':
        dir.set(0, 0, -1);
        break;
      case 'left':
        dir.set(-1, 0, 0);
        break;
      case 'right':
        dir.set(1, 0, 0);
        break;
      case 'top':
        dir.set(0, 1, 0.0001);
        dist = fitDist(Math.max(size.x, size.z) * 1.4);
        break;
      case 'face': {
        // head region ~ top 12% of a standing figure
        target.y = box.max.y - h * 0.07;
        dist = fitDist(h * 0.16);
        break;
      }
      case '3q':
      default:
        dir = new THREE.Vector3(0.62, 0.12, 0.78).normalize();
        break;
    }
    const pos = target.clone().addScaledVector(dir.normalize(), dist);
    this.camera.near = Math.max(0.005, dist / 200);
    this.camera.far = dist * 50 + 10;
    this.camera.updateProjectionMatrix();
    if (immediate) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.camGoal = null;
      this.controls.update();
    } else {
      this.camGoal = { pos, target };
    }
  }

  captureSnapshotDataUrl(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }
}
