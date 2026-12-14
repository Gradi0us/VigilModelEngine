"""Local CV + Blender 5.3 adapter: runs the analysis + Blender build pipeline inside a per-job sandbox."""
from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path
from typing import Callable, Optional

ENGINE_DIR = Path(__file__).resolve().parent.parent
PIPELINE_DIR = ENGINE_DIR / "pipeline"
WORKSPACE_DIR = ENGINE_DIR / "workspace"

BLENDER_DEFAULT = Path(r"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe")
DA3_PYTHON = Path(r"D:\Vivo\.venv_tflite\Scripts\python.exe")
DA3_MODEL_NAME = "depth_anything_v3_small_392x224_fp32.tflite"
PLKSR_ONNX = Path(r"D:\Vivo\vigil_bench\zoom_models\real_plksr_detail_4x_fp16.onnx")
YOLO_WEIGHT_NAMES = ("yolo26m-pose.pt", "yolo26m-seg.pt")
YOLO_CACHE_DIRS = (
    PIPELINE_DIR / "analysis" / "weights",
)

ProgressCb = Callable[[float, str, Optional[str]], None]


class PipelineError(RuntimeError):
    pass


def find_blender() -> Optional[Path]:
    env = os.environ.get("VIGIL_BLENDER_PATH")
    for cand in (Path(env) if env else None, BLENDER_DEFAULT):
        if cand and cand.is_file():
            return cand
    found = shutil.which("blender")
    return Path(found) if found else None


def find_da3_model() -> Optional[Path]:
    candidates = [
        PIPELINE_DIR / "analysis" / DA3_MODEL_NAME,
        Path(r"D:\Vivo") / DA3_MODEL_NAME,
        Path(r"D:\Vivo\vigil_bench") / DA3_MODEL_NAME,
        Path(r"D:\Vivo\vigil_bench\depth_models") / DA3_MODEL_NAME,
    ]
    for c in candidates:
        if c.is_file():
            return c
    # Pipeline script may resolve the model itself; consider DA3 available if the venv exists.
    return None


def find_yolo_weights_dir() -> Optional[Path]:
    for d in YOLO_CACHE_DIRS:
        if all((d / n).is_file() for n in YOLO_WEIGHT_NAMES):
            return d
    return None


def decode_data_url(data: str) -> bytes:
    if not data:
        raise PipelineError("Empty image data")
    if data.startswith("data:"):
        _, _, data = data.partition(",")
    try:
        return base64.b64decode(data, validate=False)
    except Exception as exc:  # noqa: BLE001
        raise PipelineError(f"Invalid base64 image data: {exc}") from exc


def save_image_as_jpeg(data_url: str, dest: Path) -> None:
    raw = decode_data_url(data_url)
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        from io import BytesIO
        from PIL import Image
        Image.open(BytesIO(raw)).convert("RGB").save(dest, "JPEG", quality=95)
    except Exception:  # noqa: BLE001 - PIL missing or odd format: write raw bytes
        dest.write_bytes(raw)


def run_streamed(cmd: list, cwd: Path, on_line: Callable[[str], None], timeout: float) -> int:
    """Run subprocess, stream merged stdout/stderr lines; kill on timeout."""
    env = dict(os.environ, PYTHONUNBUFFERED="1", PYTHONIOENCODING="utf-8")
    env.setdefault("VIGIL_WEIGHTS_DIR", str(PIPELINE_DIR / "analysis" / "weights"))
    proc = subprocess.Popen(
        [str(c) for c in cmd], cwd=str(cwd), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL, env=env, text=True, encoding="utf-8", errors="replace", bufsize=1,
    )
    timer = threading.Timer(timeout, proc.kill)
    timer.start()
    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            line = line.rstrip()
            if line:
                on_line(line)
        rc = proc.wait()
    finally:
        timer.cancel()
    return rc


class LocalBlenderCvAdapter:
    backend_id = "local-blender-cv"
    ANALYSIS_TIMEOUT_S = 60 * 30
    BLENDER_TIMEOUT_S = 60 * 60

    def probe(self) -> dict:
        blender = find_blender()
        wdir = PIPELINE_DIR / "analysis" / "weights"
        return {
            "blenderPath": str(blender) if blender else None,
            "blenderAvailable": blender is not None,
            "da3Available": DA3_PYTHON.is_file(),
            "da3ModelPath": str(find_da3_model() or ""),
            "plksrAvailable": PLKSR_ONNX.is_file(),
            "yolo26WeightsAvailable": find_yolo_weights_dir() is not None,
            "birefnetAvailable": (wdir / "birefnet_lite.onnx").is_file(),
            "vitmatteAvailable": (wdir / "vitmatte_s.onnx").is_file() or Path(r"D:\Vivo\vigil_bench\vitmatte_s.onnx").is_file(),
            "mediapipeAvailable": (wdir / "hand_landmarker.task").is_file(),
            "gfpganAvailable": (wdir / "gfpgan_1.4.onnx").is_file(),
            "deblockAvailable": Path(r"D:\Vivo\vigil_bench\camera_models_export\ultra_stage\srvgg_deblock_1x_fp16.onnx").is_file(),
            "partAiRefineAvailable": PLKSR_ONNX.is_file() and (wdir / "gfpgan_1.4.onnx").is_file() and (wdir / "birefnet_lite.onnx").is_file(),
            "gemma4VisionAvailable": (
                Path(r"D:\vigil-llm-spike\vk\llama-mtmd-cli.exe").is_file()
                and (wdir / "mmproj-gemma-4-E2B-it-Q8_0.gguf").is_file()
                and (Path(r"D:\vigil-llm-spike\gemma-Q3_K_M.gguf").is_file() or Path(r"D:\vigil-llm-spike\gemma-Q4_K_M.gguf").is_file())
            ),
        }

    def validate(self, request: dict) -> None:
        if not request.get("imageDataUrl"):
            raise PipelineError("imageDataUrl is required for the local pipeline.")
        if find_blender() is None:
            raise PipelineError(
                f"Blender not found. Install Blender 5.3 at '{BLENDER_DEFAULT}', add it to PATH, "
                "or set VIGIL_BLENDER_PATH."
            )

    def _prepare_sandbox(self, job_dir: Path, request: dict) -> Path:
        """Mirror the layout expected by the scripts: <job>/analysis, <job>/blender, <job>/public/..."""
        sandbox = job_dir / "sandbox"
        if sandbox.exists():
            shutil.rmtree(sandbox, ignore_errors=True)
        ignore = shutil.ignore_patterns("__pycache__", "*.pyc", "*.blend", "*.blend1", "textures_cache", "weights")
        shutil.copytree(PIPELINE_DIR / "analysis", sandbox / "analysis", ignore=ignore)
        shutil.copytree(PIPELINE_DIR / "blender", sandbox / "blender", ignore=ignore)
        (sandbox / "public" / "models").mkdir(parents=True, exist_ok=True)

        save_image_as_jpeg(request["imageDataUrl"], sandbox / "public" / "reference.jpg")
        shutil.copy2(sandbox / "public" / "reference.jpg", job_dir / "reference.jpg")
        for key, name in (("backImageDataUrl", "back.jpg"), ("faceImageDataUrl", "face.jpg")):
            if request.get(key):
                save_image_as_jpeg(request[key], job_dir / name)
                shutil.copy2(job_dir / name, sandbox / "public" / name)

        weights_src = find_yolo_weights_dir()
        weights_dst = sandbox / "analysis" / "weights"
        weights_dst.mkdir(parents=True, exist_ok=True)
        if weights_src:
            for n in YOLO_WEIGHT_NAMES:
                shutil.copy2(weights_src / n, weights_dst / n)
        da3 = find_da3_model()
        if da3 and not (sandbox / "analysis" / DA3_MODEL_NAME).exists():
            shutil.copy2(da3, sandbox / "analysis" / DA3_MODEL_NAME)
        (sandbox / "job_request.json").write_text(
            json.dumps({k: v for k, v in request.items() if not k.endswith("DataUrl") and k != "cloudApiKey"}, indent=2),
            encoding="utf-8",
        )
        return sandbox

    def run(self, job_id: str, request: dict, job_dir: Path, output_dir: Path, progress: ProgressCb) -> dict:
        self.validate(request)
        blender = find_blender()
        progress(0.04, "Preparing sandbox", f"[sandbox] {job_dir}")
        sandbox = self._prepare_sandbox(job_dir, request)

        rig_tier = str(request.get("rigTier", "ultra-539"))
        poly_budget = int(request.get("polyBudget") or 60000)
        tex_res = int(request.get("textureResolution") or 2048)
        max_dim = max(1024, min(2048, tex_res))
        work_dir = sandbox / "work"
        work_dir.mkdir(parents=True, exist_ok=True)
        out_glb = sandbox / "public" / "models" / "universal_model.glb"

        state = {"p": 0.08}

        def analysis_line(line: str) -> None:
            if line.startswith("[") and "/" in line[:6]:
                try:
                    step, total = line[1:line.index("]")].split("/")
                    state["p"] = 0.08 + 0.40 * int(step) / int(total)
                except ValueError:
                    pass
            progress(state["p"], "CV + 4x SR + AI Part Refine + DA3/DA2", f"[analysis] {line}")

        cmd_ext = [
            sys.executable,
            sandbox / "analysis" / "universal_extract.py",
            "--input", sandbox / "public" / "reference.jpg",
            "--out", work_dir,
            "--max-dim", str(max_dim),
        ]
        if request.get("enableAutoPartRefine") is False:
            cmd_ext.append("--no-part-refine")
        if (sandbox / "public" / "back.jpg").is_file():
            cmd_ext.extend(["--back", sandbox / "public" / "back.jpg"])

        progress(0.08, "CV + 4x SR + YOLO26 + DA3/DA2", "[analysis] universal_extract.py")
        rc = run_streamed(cmd_ext, sandbox / "analysis", analysis_line, self.ANALYSIS_TIMEOUT_S)
        if rc != 0:
            raise PipelineError(f"universal_extract.py failed (exit {rc})")

        state["p"] = 0.50

        def blender_line(line: str) -> None:
            state["p"] = min(0.92, state["p"] + 0.008)
            progress(state["p"], "Blender 3D mesh + background + rig", f"[blender] {line}")

        progress(0.50, "Blender 3D mesh + background + rig", f"[blender] {blender}")
        rc = run_streamed(
            [
                blender, "--background", "--factory-startup", "--python",
                sandbox / "blender" / "build_universal_model.py", "--",
                "--work", work_dir,
                "--out", out_glb,
                "--rig-tier", rig_tier,
                "--poly-budget", str(poly_budget),
            ],
            sandbox / "blender",
            blender_line,
            self.BLENDER_TIMEOUT_S,
        )
        glb = out_glb
        if rc != 0 or not glb.is_file():
            raise PipelineError(f"Blender build failed (exit {rc}); GLB {'missing' if not glb.is_file() else 'present'}")

        progress(0.95, "Collecting outputs", None)
        output_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(glb, output_dir / "model.glb")
        manifest = {}
        man_src = sandbox / "public" / "models" / "rig_manifest.json"
        if man_src.is_file():
            shutil.copy2(man_src, output_dir / "rig_manifest.json")
            try:
                manifest = json.loads(man_src.read_text(encoding="utf-8"))
            except ValueError:
                manifest = {}
        shutil.copy2(job_dir / "reference.jpg", output_dir / "reference.jpg")
        for n in ("back.jpg", "face.jpg"):
            if (job_dir / n).is_file():
                shutil.copy2(job_dir / n, output_dir / n)
        if not (output_dir / "back.jpg").is_file() and (work_dir / "albedo_back.png").is_file():
            shutil.copy2(work_dir / "albedo_back.png", output_dir / "back_generated.png")
        for extra in ("back_view_spec.json", "mask_fg.png", "normal_front.png", "albedo_back.png", "part_refinement_report.json", "part_refine_compare.png"):
            if (work_dir / extra).is_file():
                shutil.copy2(work_dir / extra, output_dir / extra)
        return {"glbPath": str(output_dir / "model.glb"), "manifest": manifest}
