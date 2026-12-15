"""Vigil Model Engine API — zero-dependency stdlib HTTP server (ThreadingHTTPServer) on 127.0.0.1:8787."""
from __future__ import annotations

import base64
import tempfile
import json
import mimetypes
import os
import platform
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import traceback
import uuid
import zipfile
from datetime import datetime, timezone
from email.parser import BytesParser
from email.policy import default as email_default_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ENGINE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(ENGINE_DIR))

from adapters import ADAPTERS, BACKEND_IDS, PipelineError, get_adapter  # noqa: E402
from adapters.local_blender_adapter import find_blender  # noqa: E402
from rig_presets import RIG_TIER_PRESETS, get_rig_tier  # noqa: E402
import tripo_ops  # noqa: E402

WORKSPACE = ENGINE_DIR / "workspace"
JOBS_DIR = WORKSPACE / "jobs"
OUTPUTS_DIR = WORKSPACE / "outputs"
EXPORTS_DIR = WORKSPACE / "exports"
RETOPO_DIR = tripo_ops.RETOPO_DIR
DELIGHT_DIR = tripo_ops.DELIGHT_DIR
BRIDGE_STATE = WORKSPACE / "bridge_active.json"
SAMPLE_GLB = ENGINE_DIR.parent.parent / "apps" / "web-studio" / "public" / "samples" / "xianxia_swordsman.glb"
ADDON_FILE = ENGINE_DIR / "blender_bridge_addon.py"
MODEL_DIRS = {"outputs": OUTPUTS_DIR, "retopo": RETOPO_DIR, "delight": DELIGHT_DIR}
for _d in (JOBS_DIR, OUTPUTS_DIR, EXPORTS_DIR, RETOPO_DIR, DELIGHT_DIR):
    _d.mkdir(parents=True, exist_ok=True)

MAX_BODY_BYTES = 64 * 1024 * 1024
MAX_LOG_LINES = 400
GEMMA_LOCK = threading.Lock()
MATTE_LOCK = threading.Lock()
_MATTE_SESSION = None
EXPORT_TIMEOUT_S = 600
JOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
MIME = {
    ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".png": "image/png", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".json": "application/json", ".obj": "text/plain", ".mtl": "text/plain",
    ".fbx": "application/octet-stream",
}

# --------------------------------------------------------------------------- jobs


class Job:
    def __init__(self, job_id: str, request: dict):
        self.job_id = job_id
        self.request = request
        self.status = "queued"
        self.progress = 0.0
        self.stage_label = "Queued"
        self.logs: list[str] = []
        self.result_model = None
        self.error = None
        self.lock = threading.Lock()
        self.subscribers: list[queue.Queue] = []

    def snapshot(self) -> dict:
        with self.lock:
            ev = {"jobId": self.job_id, "status": self.status, "progress": round(self.progress, 4),
                  "stageLabel": self.stage_label, "logs": list(self.logs)}
            if self.result_model:
                ev["resultModel"] = self.result_model
            if self.error:
                ev["error"] = self.error
            return ev

    def update(self, progress=None, stage=None, log=None, status=None, error=None, result=None):
        with self.lock:
            if progress is not None:
                self.progress = max(self.progress, min(1.0, float(progress)))
            if stage:
                self.stage_label = stage
            if log:
                self.logs.append(log)
                if len(self.logs) > MAX_LOG_LINES:
                    self.logs = self.logs[-MAX_LOG_LINES:]
            if status:
                self.status = status
            if error:
                self.error = error
            if result:
                self.result_model = result
            subs = list(self.subscribers)
        snap = self.snapshot()
        for q in subs:
            try:
                q.put_nowait(snap)
            except queue.Full:
                pass
        self._persist(snap)

    def _persist(self, snap: dict) -> None:
        try:
            d = JOBS_DIR / self.job_id
            d.mkdir(parents=True, exist_ok=True)
            (d / "job.json").write_text(json.dumps(snap, indent=2), encoding="utf-8")
        except OSError:
            pass


JOBS: dict[str, Job] = {}
JOBS_LOCK = threading.Lock()


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _build_model_record(job: Job, result: dict) -> dict:
    req = job.request
    tier = get_rig_tier(req.get("rigTier", "ultra-539"))
    manifest = result.get("manifest") or {}
    out_url = f"/api/files/outputs/{job.job_id}"
    rec = {
        "id": job.job_id,
        "name": req.get("name") or f"Model {job.job_id[:8]}",
        "sourceLabel": req.get("backend"),
        "createdAt": _now_iso(),
        "glbUrl": f"{out_url}/model.glb",
        "referenceImageUrl": f"{out_url}/reference.jpg",
        "backend": req.get("backend"),
        "rigTier": tier["id"],
        "triangles": int(manifest.get("triangles") or manifest.get("triangle_count") or 0),
        "vertices": int(manifest.get("vertices") or manifest.get("vertex_count") or 0),
        "boneCount": int(manifest.get("bone_count") or manifest.get("boneCount") or tier["totalBones"]),
        "morphCount": int(manifest.get("morph_count") or manifest.get("morphCount") or tier["arkitMorphCount"]),
        "clips": list(manifest.get("clips") or manifest.get("animations") or []),
    }
    if manifest.get("qaMetrics"):
        rec["qaMetrics"] = manifest["qaMetrics"]
    for key, fname in (("backImageUrl", "back.jpg"), ("faceImageUrl", "face.jpg")):
        if (OUTPUTS_DIR / job.job_id / fname).is_file():
            rec[key] = f"{out_url}/{fname}"
    if "backImageUrl" not in rec and (OUTPUTS_DIR / job.job_id / "back_generated.png").is_file():
        rec["backImageUrl"] = f"{out_url}/back_generated.png"
    part_rep = manifest.get("partRefinement")
    if not part_rep and (OUTPUTS_DIR / job.job_id / "part_refinement_report.json").is_file():
        try:
            part_rep = json.loads((OUTPUTS_DIR / job.job_id / "part_refinement_report.json").read_text(encoding="utf-8"))
        except ValueError:
            part_rep = None
    if part_rep:
        rec["partRefinement"] = part_rep
    if (OUTPUTS_DIR / job.job_id / "part_refine_compare.png").is_file():
        rec["partCompareImageUrl"] = f"{out_url}/part_refine_compare.png"
    (OUTPUTS_DIR / job.job_id / "model.json").write_text(json.dumps(rec, indent=2), encoding="utf-8")
    return rec


def _run_job(job: Job) -> None:
    job.update(status="running", progress=0.01, stage="Starting", log=f"[engine] backend={job.request.get('backend')}")
    try:
        adapter = get_adapter(job.request.get("backend", ""))
        result = adapter.run(
            job.job_id, job.request, JOBS_DIR / job.job_id, OUTPUTS_DIR / job.job_id,
            lambda p, stage, line=None: job.update(progress=p, stage=stage, log=line),
        )
        rec = _build_model_record(job, result)
        job.update(status="completed", progress=1.0, stage="Completed", log="[engine] done", result=rec)
    except PipelineError as exc:
        job.update(status="failed", stage="Failed", error=str(exc), log=f"[error] {exc}")
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        job.update(status="failed", stage="Failed", error=f"{type(exc).__name__}: {exc}", log=f"[error] {exc}")


# --------------------------------------------------------------------------- health

_HEALTH_CACHE: dict = {}


def _gpu_info() -> tuple[bool, str | None]:
    if "gpu" in _HEALTH_CACHE:
        return _HEALTH_CACHE["gpu"]
    info = (False, None)
    try:
        import torch  # noqa: PLC0415
        if torch.cuda.is_available():
            info = (True, torch.cuda.get_device_name(0))
    except Exception:  # noqa: BLE001
        exe = shutil.which("nvidia-smi")
        if exe:
            try:
                out = subprocess.run([exe, "--query-gpu=name", "--format=csv,noheader"], capture_output=True,
                                     text=True, timeout=10).stdout.strip()
                if out:
                    info = (True, out.splitlines()[0])
            except (OSError, subprocess.SubprocessError):
                pass
    _HEALTH_CACHE["gpu"] = info
    return info


def _detect_gpu_summary(cuda_gpu: Optional[str]) -> str:
    if cuda_gpu:
        return cuda_gpu
    try:
        analysis_dir = str(ENGINE_DIR / "pipeline" / "analysis")
        if analysis_dir not in sys.path:
            sys.path.insert(0, analysis_dir)
        from gpu_runtime import resolve_onnx_providers
        chain, meta = resolve_onnx_providers("auto")
        adapter = meta.get("selectedAdapter") or {}
        ep = chain[0][0] if isinstance(chain[0], tuple) else chain[0]
        if adapter.get("name") and ep != "CPUExecutionProvider":
            return f"{adapter['name']} ({ep} + Vulkan Gemma)"
        if adapter.get("name"):
            return f"{adapter['name']} (Vulkan Gemma / {ep})"
    except Exception:
        pass
    return "AMD Radeon RX 6600M (CPU PyTorch)"


def health() -> dict:
    cuda, gpu = _gpu_info()
    probe = ADAPTERS["local-blender-cv"].probe()
    return {
        "ok": True,
        "service": "Vigil Model Engine API",
        "pythonVersion": platform.python_version(),
        "blenderVersion": "5.3.1" if probe["blenderAvailable"] else None,
        "blenderPath": probe["blenderPath"],
        "blenderAvailable": probe["blenderAvailable"],
        "cudaAvailable": cuda,
        "gpuName": _detect_gpu_summary(gpu),
        "vramGb": 8,
        "da3Available": probe["da3Available"],
        "plksrAvailable": probe["plksrAvailable"],
        "yolo26Available": probe["yolo26WeightsAvailable"],
        "yolo26WeightsAvailable": probe["yolo26WeightsAvailable"],
        "birefnetAvailable": probe.get("birefnetAvailable", False),
        "vitmatteAvailable": probe.get("vitmatteAvailable", False),
        "mediapipeAvailable": probe.get("mediapipeAvailable", False),
        "gfpganAvailable": probe.get("gfpganAvailable", False),
        "deblockAvailable": probe.get("deblockAvailable", False),
        "partAiRefineAvailable": probe.get("partAiRefineAvailable", False),
        "gemma4VisionAvailable": probe.get("gemma4VisionAvailable", False),
        "backends": BACKEND_IDS,
        "rigTiers": [t["id"] for t in RIG_TIER_PRESETS],
    }


def list_models() -> list:
    models = [{
        "id": "xianxia_swordsman", "name": "Xianxia Swordsman (sample)", "sourceLabel": "built-in sample",
        "createdAt": "2026-01-01T00:00:00+00:00", "glbUrl": "/samples/xianxia_swordsman.glb",
        "backend": "local-blender-cv", "rigTier": "ultra-539", "triangles": 0, "vertices": 0,
        "boneCount": 539, "morphCount": 26, "clips": [], "builtIn": True,
    }]
    dirs = [(k, d) for k, root in MODEL_DIRS.items() for d in root.iterdir()
            if d.is_dir() and (d / "model.glb").is_file()]
    for kind, d in sorted(dirs, key=lambda kd: kd[1].stat().st_mtime, reverse=True):
        meta = d / "model.json"
        rec = None
        if meta.is_file():
            try:
                rec = json.loads(meta.read_text(encoding="utf-8"))
            except ValueError:
                rec = None
        rid = d.name if kind == "outputs" else f"{kind}-{d.name}"
        models.append(rec or {"id": rid, "name": rid, "glbUrl": f"/api/files/{kind}/{d.name}/model.glb",
                              "createdAt": datetime.fromtimestamp(d.stat().st_mtime, timezone.utc).isoformat()})
    return models


# --------------------------------------------------------------------------- export

_EXPORT_SCRIPT = (
    "import bpy,sys;a=sys.argv[sys.argv.index('--')+1:];"
    "bpy.ops.wm.read_factory_settings(use_empty=True);"
    "bpy.ops.import_scene.gltf(filepath=a[0]);"
    "(bpy.ops.wm.obj_export(filepath=a[1]) if a[2]=='obj' else "
    "bpy.ops.export_scene.fbx(filepath=a[1],add_leaf_bones=False,bake_anim=True,path_mode='COPY',embed_textures=True))"
)


def _resolve_source_glb(body: dict) -> Path:
    """Resolve modelId / glbUrl to a GLB in workspace/{outputs,retopo,delight}/<id>/ or the built-in sample."""
    model_id = str(body.get("modelId") or "")
    url = body.get("glbUrl") or body.get("sourceGlbUrl") or ""
    path = urlparse(url).path
    if model_id in ("xianxia-539", "xianxia_swordsman") or path.endswith("/samples/xianxia_swordsman.glb"):
        if SAMPLE_GLB.is_file():
            return SAMPLE_GLB
        raise PipelineError("Built-in sample GLB is missing (apps/web-studio/public/samples/xianxia_swordsman.glb)")
    if path.startswith("/api/files/"):
        p = safe_workspace_path(path[len("/api/files/"):])
        if p and p.is_file() and p.suffix.lower() == ".glb":
            return p
    if model_id:
        if not JOB_ID_RE.match(model_id):
            raise PipelineError("Invalid modelId")
        candidates = [OUTPUTS_DIR / model_id / "model.glb"]
        for kind in ("retopo", "delight"):
            if model_id.startswith(kind + "-"):
                candidates.insert(0, MODEL_DIRS[kind] / model_id[len(kind) + 1:] / "model.glb")
        for p in candidates:
            if p.is_file():
                return p
        raise PipelineError(f"Model '{model_id}' not found in workspace outputs/retopo/delight")
    raise PipelineError("Provide modelId or a valid glbUrl under /api/files/ or /samples/.")


# --------------------------------------------------------------------------- bridge + retopo/delight

_BRIDGE_LOCK = threading.Lock()


def get_bridge_active() -> dict:
    with _BRIDGE_LOCK:
        if BRIDGE_STATE.is_file():
            try:
                return json.loads(BRIDGE_STATE.read_text(encoding="utf-8"))
            except ValueError:
                pass
    return {"modelId": "xianxia_swordsman", "glbUrl": "/samples/xianxia_swordsman.glb",
            "name": "Xianxia Swordsman (sample)"}


def set_bridge_active(body: dict) -> dict:
    state = {"modelId": body.get("modelId"), "glbUrl": body.get("glbUrl"), "name": body.get("name"),
             "updatedAt": _now_iso()}
    _resolve_source_glb(state)  # validate before storing
    with _BRIDGE_LOCK:
        BRIDGE_STATE.write_text(json.dumps(state, indent=2), encoding="utf-8")
    return {"ok": True, **state}


def bridge_latest_glb() -> tuple[Path, str]:
    state = get_bridge_active()
    try:
        src = _resolve_source_glb(state)
    except PipelineError:
        if not SAMPLE_GLB.is_file():
            raise
        src, state = SAMPLE_GLB, {"name": "xianxia_swordsman"}
    return src, str(state.get("name") or src.parent.name)


def _op_base(body: dict) -> dict:
    base = body.get("model") if isinstance(body.get("model"), dict) else {}
    base = dict(base)
    for k in ("name", "backend", "rigTier"):
        if body.get(k):
            base.setdefault(k, body[k])
    base.setdefault("id", body.get("modelId"))
    return base


def retopo(body: dict) -> dict:
    src = _resolve_source_glb(body)
    opts = body.get("config") if isinstance(body.get("config"), dict) else body
    return tripo_ops.run_retopo(src, tripo_ops.new_op_dir("retopo"), opts, _op_base(body))


def delight(body: dict) -> dict:
    src = _resolve_source_glb(body)
    try:
        strength = float(body.get("delightStrength", body.get("strength", 0.7)))
    except (TypeError, ValueError):
        raise PipelineError("delightStrength must be a number 0.1..1.0") from None
    return tripo_ops.run_delight(src, tripo_ops.new_op_dir("delight"), strength, _op_base(body))


def export_model_file(body: dict) -> tuple[Path, str, str]:
    fmt = str(body.get("format", "glb")).lower()
    if fmt not in ("glb", "obj", "fbx"):
        raise PipelineError("format must be one of glb | obj | fbx")
    src = _resolve_source_glb(body)
    base = src.parent.name if src.name == "model.glb" else src.stem
    if fmt == "glb":
        return src, f"{base}.glb", "model/gltf-binary"
    blender = find_blender()
    if not blender:
        raise PipelineError("Blender not found; OBJ/FBX export requires Blender 5.3 (set VIGIL_BLENDER_PATH).")
    out_dir = EXPORTS_DIR / f"{base}-{uuid.uuid4().hex[:8]}"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{base}.{fmt}"
    try:
        proc = subprocess.run([str(blender), "--background", "--factory-startup", "--python-expr", _EXPORT_SCRIPT,
                               "--", str(src), str(out), fmt],
                              capture_output=True, text=True, encoding="utf-8", errors="replace",
                              timeout=EXPORT_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        raise PipelineError(f"Blender export timed out after {EXPORT_TIMEOUT_S}s") from None
    if proc.returncode != 0 or not out.is_file():
        tail = (proc.stdout + proc.stderr)[-1500:]
        raise PipelineError(f"Blender export failed (exit {proc.returncode}): {tail}")
    if fmt == "obj":
        zip_path = out_dir / f"{base}_obj.zip"
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for item in out_dir.iterdir():
                if item.is_file() and item != zip_path:
                    zf.write(item, arcname=item.name)
        return zip_path, f"{base}.zip", "application/zip"
    return out, out.name, "application/octet-stream"


# --------------------------------------------------------------------------- files


def safe_workspace_path(subpath: str) -> Path | None:
    sub = unquote(subpath).replace("\\", "/")
    if not sub or "\x00" in sub or sub.startswith("/") or ":" in sub:
        return None
    if any(part in ("..", "") for part in sub.split("/")):
        return None
    root = WORKSPACE.resolve()
    target = (root / sub).resolve()
    try:
        target.relative_to(root)
    except ValueError:
        return None
    return target


# --------------------------------------------------------------------------- handler


class VigilEngineHandler(BaseHTTPRequestHandler):
    server_version = "VigilEngine/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # quieter: skip noisy polling logs
        if "/stream" not in self.path:
            sys.stderr.write("[http] %s\n" % (fmt % args))

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _json(self, status: int, payload) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _error(self, status: int, msg: str) -> None:
        self._json(status, {"ok": False, "error": msg})

    def _read_generate_payload(self) -> dict:
        ctype = self.headers.get("Content-Type") or ""
        if "multipart/form-data" not in ctype.lower():
            return self._read_json()
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            raise PipelineError("Empty multipart body")
        if length > MAX_BODY_BYTES:
            raise PipelineError(f"Request body too large (> {MAX_BODY_BYTES // (1024 * 1024)} MB)")
        raw = self.rfile.read(length)
        msg = BytesParser(policy=email_default_policy).parsebytes(
            f"Content-Type: {ctype}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + raw
        )
        if not msg.is_multipart():
            raise PipelineError("Malformed multipart/form-data payload")
        fields: dict[str, bytes] = {}
        for part in msg.iter_parts():
            name = part.get_param("name", header="Content-Disposition")
            if name:
                fields[name] = part.get_payload(decode=True) or b""
        cfg = json.loads((fields.get("config") or b"{}").decode("utf-8"))
        cloud = json.loads((fields.get("cloud") or b"{}").decode("utf-8"))
        body = dict(cfg) if isinstance(cfg, dict) else {}
        backend = body.get("backend") or "local-blender-cv"
        if isinstance(cloud, dict):
            if cloud.get("tripoApiKey"):
                body["cloudApiKey"] = cloud["tripoApiKey"]
            endpoint_map = {
                "hunyuan3d-2.1": cloud.get("hunyuanEndpoint"),
                "trellis-2": cloud.get("trellisEndpoint"),
                "custom-endpoint": cloud.get("customEndpoint"),
            }
            if endpoint_map.get(backend):
                body["cloudEndpoint"] = endpoint_map[backend]
        for field_name, target_key in (("front", "imageDataUrl"), ("back", "backImageDataUrl"), ("face", "faceImageDataUrl")):
            if field_name in fields and fields[field_name]:
                body[target_key] = "data:image/jpeg;base64," + base64.b64encode(fields[field_name]).decode("ascii")
        return body

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            raise PipelineError("Empty request body")
        if length > MAX_BODY_BYTES:
            raise PipelineError(f"Request body too large (> {MAX_BODY_BYTES // (1024 * 1024)} MB)")
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise PipelineError(f"Invalid JSON: {exc}") from None
        if not isinstance(body, dict):
            raise PipelineError("JSON body must be an object")
        return body

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        path = urlparse(self.path).path.rstrip("/") or "/"
        try:
            if path == "/api/health":
                return self._json(200, health())
            if path == "/api/rig-tiers":
                return self._json(200, RIG_TIER_PRESETS)
            if path == "/api/models":
                return self._json(200, list_models())
            m = re.fullmatch(r"/api/jobs/([A-Za-z0-9_-]+)(/(?:stream|events))?", path)
            if m:
                job = JOBS.get(m.group(1))
                if not job:
                    return self._error(404, "Job not found")
                return self._stream(job) if m.group(2) else self._json(200, job.snapshot())
            if path == "/api/bridge/blender-addon":
                return self._send_binary_file(ADDON_FILE, "vigil_blender_bridge.py", "text/x-python")
            if path == "/api/bridge/latest":
                src, name = bridge_latest_glb()
                return self._send_binary_file(src, f"{src.parent.name if src.name == 'model.glb' else src.stem}.glb",
                                              "model/gltf-binary", {"X-Vigil-Model-Name": name})
            if path == "/api/bridge/active":
                return self._json(200, get_bridge_active())
            if path.startswith("/api/files/"):
                return self._serve_file(path[len("/api/files/"):])
            return self._error(404, f"Not found: {path}")
        except PipelineError as exc:
            return self._error(400, str(exc))
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return None

    def do_POST(self):
        path = urlparse(self.path).path.rstrip("/")
        try:
            if path == "/api/gemma/rear-fill":
                if urlparse(self.headers.get("Origin", "")).hostname not in {"localhost","127.0.0.1","::1","tauri.localhost"}:
                    return self._error(403, "Local Studio only")
                if self.headers.get("Content-Length") != str(512*512*4):
                    return self._error(400, "Expected 512 square RGBA")
                # Consume the fixed-size upload before rejecting a busy request.
                # Otherwise a keep-alive connection parses leftover bytes as HTTP.
                raw = self.rfile.read(512*512*4)
                if not GEMMA_LOCK.acquire(blocking=False):
                    return self._error(409, "Model busy")
                try:
                    from pipeline.analysis.rear_fill import restore
                    rgb, selected = restore(raw)
                except Exception:
                    return self._error(503, "Local LaMa unavailable")
                finally:
                    GEMMA_LOCK.release()
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type","application/octet-stream")
                self.send_header("Access-Control-Expose-Headers","X-Vigil-Fill")
                self.send_header("X-Vigil-Fill",selected)
                self.send_header("Content-Length",str(len(rgb)))
                self.end_headers()
                self.wfile.write(rgb)
                return
            if path == "/api/gemma/review":
                return self._gemma_details(review=True)
            if path == "/api/vigil/profile":
                return self._gemma_details(vigil=True)
            if path == "/api/vigil/matte":
                return self._matte_only()
            if path == "/api/gemma/details":
                return self._gemma_details()
            if path == "/api/generate":
                return self._generate(self._read_generate_payload())
            body = self._read_json()
            if path == "/api/export":
                out_path, filename, ctype = export_model_file(body)
                return self._send_binary_file(out_path, filename, ctype)
            if path == "/api/bridge/active":
                return self._json(200, set_bridge_active(body))
            if path == "/api/retopo":
                return self._json(200, retopo(body))
            if path == "/api/texture/delight":
                return self._json(200, delight(body))
            if path == "/api/refine-parts":
                return self._refine_parts(body)
            if path == "/api/multiview":
                return self._multiview(body)
            return self._error(404, f"Not found: {path}")
        except PipelineError as exc:
            return self._error(400, str(exc))
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return None
        except Exception as exc:  # noqa: BLE001
            traceback.print_exc()
            return self._error(500, f"{type(exc).__name__}: {exc}")

    def _matte_only(self):
        global _MATTE_SESSION
        origin = urlparse(self.headers.get("Origin", ""))
        if origin.hostname not in {"localhost", "127.0.0.1", "::1", "tauri.localhost"}:
            return self._error(403, "Local Studio only")
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= 24*1024*1024:
            return self._error(400, "Image must be under 24 MB")
        raw = self.rfile.read(length)
        with MATTE_LOCK:
            import cv2
            import numpy as np
            analysis_dir = str(ENGINE_DIR / "pipeline" / "analysis")
            if analysis_dir not in sys.path:
                sys.path.insert(0, analysis_dir)
            import person_matte
            image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
            if image is None:
                return self._error(400, "Invalid image")
            h, w = image.shape[:2]
            scale = min(1, 1536/max(h, w))
            if scale < 1:
                image = cv2.resize(image, (max(1, round(w*scale)), max(1, round(h*scale))), interpolation=cv2.INTER_AREA)
            if _MATTE_SESSION is None:
                _MATTE_SESSION = person_matte.session()
            if _MATTE_SESSION is None:
                return self._error(503, "BiRefNet unavailable")
            mask = person_matte.infer(image, _MATTE_SESSION)
            ok, png = cv2.imencode(".png", mask)
            if not ok:
                return self._error(500, "Mask encoding failed")
            import base64
            return self._json(200, {"method":"BiRefNet-lite", "png":base64.b64encode(png).decode("ascii")})

    def _gemma_details(self, review=False, vigil=False):
        origin = urlparse(self.headers.get("Origin", ""))
        if origin.hostname not in {"localhost", "127.0.0.1", "::1", "tauri.localhost"}:
            return self._error(403, "Local Studio only")
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= 24*1024*1024:
            return self._error(400, "Image must be under 24 MB")
        if not GEMMA_LOCK.acquire(blocking=False):
            return self._error(409, "Gemma is already processing another image")
        try:
            with tempfile.TemporaryDirectory() as tmp:
                image = Path(tmp)/"front.img"
                image.write_bytes(self.rfile.read(length))
                result = Path(tmp)/"details.json"
                script = ENGINE_DIR/"pipeline"/"analysis"/("vigil_model.py" if vigil else "gemma_details.py")
                proc = subprocess.run([sys.executable, str(script), str(image), str(result)]+(["--review"] if review else []),
                                      capture_output=True, timeout=1000)
                if proc.returncode:
                    return self._error(503, "Gemma Vision unavailable. Check the image, weights and local Python environment.")
                return self._json(200,json.loads(result.read_text(encoding="utf8")))
        finally:
            GEMMA_LOCK.release()

    def _generate(self, body: dict):
        backend = body.get("backend") or "local-blender-cv"
        adapter = get_adapter(backend)
        body["backend"] = backend
        body.setdefault("rigTier", "ultra-539")
        if body["rigTier"] not in {t["id"] for t in RIG_TIER_PRESETS}:
            raise PipelineError(f"Unknown rigTier '{body['rigTier']}'")
        adapter.validate(body)  # fail fast (missing key/endpoint/blender) before spawning the job
        job_id = uuid.uuid4().hex[:16]
        job = Job(job_id, body)
        with JOBS_LOCK:
            JOBS[job_id] = job
        job.update(log=f"[engine] job {job_id} queued ({backend}, {body['rigTier']})")
        threading.Thread(target=_run_job, args=(job,), name=f"job-{job_id}", daemon=True).start()
        return self._json(202, {"jobId": job_id})

    def _refine_parts(self, body: dict):
        src_glb = _resolve_source_glb(body)
        src_dir = src_glb.parent
        ref_path = src_dir / "reference.jpg"
        if not ref_path.is_file():
            raise PipelineError(f"Reference image not found for model in '{src_dir.name}' (upload reference first).")
        orig_meta = {}
        if (src_dir / "model.json").is_file():
            try:
                orig_meta = json.loads((src_dir / "model.json").read_text(encoding="utf-8"))
            except ValueError:
                orig_meta = {}
        orig_name = str(body.get("name") or orig_meta.get("name") or src_dir.name)
        req: dict = {
            "name": orig_name if "(AI Refined)" in orig_name else f"{orig_name} (AI Refined)",
            "backend": "local-blender-cv",
            "rigTier": str(body.get("rigTier") or orig_meta.get("rigTier") or "ultra-539"),
            "polyBudget": int(body.get("polyBudget") or 65000),
            "textureResolution": int(body.get("textureResolution") or 2048),
            "enableAutoPartRefine": True,
            "imageDataUrl": "data:image/jpeg;base64," + base64.b64encode(ref_path.read_bytes()).decode("ascii"),
        }
        for fname, key in (("back.jpg", "backImageDataUrl"), ("face.jpg", "faceImageDataUrl")):
            if (src_dir / fname).is_file():
                req[key] = "data:image/jpeg;base64," + base64.b64encode((src_dir / fname).read_bytes()).decode("ascii")
        return self._generate(req)

    def _multiview(self, body: dict):
        data_url = str(body.get("imageDataUrl") or "")
        if not data_url:
            raise PipelineError("imageDataUrl is required")
        raw_b64 = data_url.split(",", 1)[1] if "," in data_url else data_url
        try:
            raw_bytes = base64.b64decode(raw_b64)
        except Exception as exc:
            raise PipelineError(f"Invalid base64 imageDataUrl: {exc}") from exc
        if len(raw_bytes) > MAX_BODY_BYTES:
            raise PipelineError("Image exceeds max size")

        import cv2
        import numpy as np
        arr = np.frombuffer(raw_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if bgr is None:
            raise PipelineError("Could not decode image")

        analysis_dir = str(ENGINE_DIR / "pipeline" / "analysis")
        if analysis_dir not in sys.path:
            sys.path.insert(0, analysis_dir)
        from multiview_regen import generate_missing_views

        res = generate_missing_views(bgr, use_gemma=bool(body.get("useGemma", True)))
        return self._json(200, res)

    def _stream(self, job: Job):
        q: queue.Queue = queue.Queue(maxsize=1000)
        with job.lock:
            job.subscribers.append(q)
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()
        self.close_connection = True
        try:
            snap = job.snapshot()
            while True:
                self.wfile.write(f"data: {json.dumps(snap)}\n\n".encode("utf-8"))
                self.wfile.flush()
                if snap["status"] in ("completed", "failed"):
                    break
                try:
                    snap = q.get(timeout=15)
                    while not q.empty():  # coalesce bursts of log lines
                        snap = q.get_nowait()
                except queue.Empty:
                    self.wfile.write(b": keep-alive\n\n")
                    self.wfile.flush()
                    snap = job.snapshot()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            with job.lock:
                if q in job.subscribers:
                    job.subscribers.remove(q)

    def _send_binary_file(self, target: Path, filename: str, ctype: str, extra: dict | None = None):
        size = target.stat().st_size
        self.send_response(200)
        self._cors()
        for k, v in (extra or {}).items():
            self.send_header(k, "".join(ch for ch in str(v) if 32 <= ord(ch) < 127)[:200])
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        with open(target, "rb") as f:
            shutil.copyfileobj(f, self.wfile, 1024 * 256)

    def _serve_file(self, subpath: str):
        target = safe_workspace_path(subpath)
        if target is None:
            return self._error(403, "Forbidden path")
        if not target.is_file():
            return self._error(404, "File not found")
        ctype = MIME.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        size = target.stat().st_size
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-cache")
        if target.suffix.lower() in (".obj", ".fbx", ".mtl"):
            self.send_header("Content-Disposition", f'attachment; filename="{target.name}"')
        self.end_headers()
        with open(target, "rb") as f:
            shutil.copyfileobj(f, self.wfile, 1024 * 256)


def main() -> None:
    port = int(os.environ.get("VIGIL_ENGINE_PORT", "8787"))
    httpd = ThreadingHTTPServer(("127.0.0.1", port), VigilEngineHandler)
    httpd.daemon_threads = True
    print(f"Vigil Model Engine API listening on http://127.0.0.1:{port}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
