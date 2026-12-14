"""Vigil Self-Hosted Open-Source Tripo-Stack GPU Worker (TripoSG + TripoSF + MV-Adapter + UniRig).

Designed for remote NVIDIA GPUs (16-24 GB VRAM: RunPod, Colab, Vast.ai, or Linux workstation).
Talks to Vigil Model Engine API (`services/engine-api`) via `POST /generate` and `GET /status/<job_id>`.
"""
from __future__ import annotations

import base64
import json
import os
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

WORKDIR = Path(os.environ.get("VIGIL_GPU_WORKDIR", "/tmp/vigil_gpu_worker"))
WORKDIR.mkdir(parents=True, exist_ok=True)

TRIPOSG_DIR = os.environ.get("TRIPOSG_DIR", "")
TRIPOSF_DIR = os.environ.get("TRIPOSF_DIR", "")
MVADAPTER_DIR = os.environ.get("MVADAPTER_DIR", "")
UNIRIG_DIR = os.environ.get("UNIRIG_DIR", "")

JOBS: dict[str, dict] = {}
JOBS_LOCK = threading.Lock()


def _detect_cuda() -> tuple[bool, str, float]:
    try:
        import torch  # noqa: PLC0415

        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            return True, props.name, round(props.total_memory / (1024**3), 1)
    except Exception:  # noqa: BLE001
        pass
    return False, "No CUDA GPU detected", 0.0


def _run_step(cmd: list[str], cwd: str, timeout_s: int = 900) -> None:
    proc = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout_s)
    if proc.returncode != 0:
        raise RuntimeError(f"Command {' '.join(cmd)} failed ({proc.returncode}): {proc.stderr[-1200:]}")


def _execute_pipeline(job_id: str, payload: dict) -> None:
    def upd(progress: float, stage: str, **extra):
        with JOBS_LOCK:
            JOBS[job_id].update({"progress": progress, "stage": stage, **extra})

    try:
        upd(0.05, "Decoding input reference image")
        job_dir = WORKDIR / job_id
        job_dir.mkdir(parents=True, exist_ok=True)

        img_b64 = payload.get("imageBase64") or ""
        if "," in img_b64:
            _, _, img_b64 = img_b64.partition(",")
        if not img_b64:
            raise RuntimeError("Missing imageBase64")
        img_path = job_dir / "input.png"
        img_path.write_bytes(base64.b64decode(img_b64))

        cuda_ok, gpu_name, vram = _detect_cuda()
        if not cuda_ok:
            raise RuntimeError(
                f"GPU Worker requires NVIDIA CUDA GPU (>=16GB VRAM). Detected: {gpu_name}. "
                "Deploy services/gpu-worker on RunPod/Vast.ai/Linux CUDA or switch back to local-blender-cv."
            )

        raw_mesh = job_dir / "raw_mesh.glb"
        tex_mesh = job_dir / "textured_mesh.glb"
        final_glb = job_dir / "rigged_output.glb"

        if not TRIPOSG_DIR or not Path(TRIPOSG_DIR).is_dir():
            raise RuntimeError("TRIPOSG_DIR is not configured. See services/gpu-worker/README.md to mount weights.")

        upd(0.20, f"Running TripoSG geometry diffusion on {gpu_name} ({vram}GB)")
        _run_step(
            ["python", "scripts/inference_triposg.py", "--image-input", str(img_path), "--output-path", str(raw_mesh)],
            cwd=TRIPOSG_DIR,
        )

        if MVADAPTER_DIR and Path(MVADAPTER_DIR).is_dir():
            upd(0.55, "Synthesizing multi-view PBR textures with MV-Adapter")
            _run_step(
                ["python", "scripts/texture_i2tex.py", "--mesh", str(raw_mesh), "--image", str(img_path), "--out", str(tex_mesh)],
                cwd=MVADAPTER_DIR,
            )
        else:
            tex_mesh = raw_mesh

        if UNIRIG_DIR and Path(UNIRIG_DIR).is_dir():
            upd(0.80, "Predicting skeleton & skinning weights with UniRig")
            _run_step(
                ["python", "launch/infer_end2end.py", "--input", str(tex_mesh), "--output", str(final_glb)],
                cwd=UNIRIG_DIR,
            )
        else:
            final_glb = tex_mesh

        b64_glb = base64.b64encode(final_glb.read_bytes()).decode("ascii")
        upd(1.0, "Completed", status="completed", glbBase64=b64_glb)
    except Exception as exc:  # noqa: BLE001
        upd(1.0, "Failed", status="failed", error=str(exc))


class GpuWorkerHandler(BaseHTTPRequestHandler):
    def _json(self, code: int, data: dict) -> None:
        raw = json.dumps(data).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        path = urlparse(self.path).path.rstrip("/") or "/"
        if path == "/health":
            cuda_ok, gpu_name, vram = _detect_cuda()
            return self._json(
                200,
                {
                    "ok": True,
                    "service": "Vigil Tripo-Stack GPU Worker",
                    "cudaAvailable": cuda_ok,
                    "gpuName": gpu_name,
                    "vramGb": vram,
                    "repos": {
                        "triposg": bool(TRIPOSG_DIR and Path(TRIPOSG_DIR).is_dir()),
                        "triposf": bool(TRIPOSF_DIR and Path(TRIPOSF_DIR).is_dir()),
                        "mvadapter": bool(MVADAPTER_DIR and Path(MVADAPTER_DIR).is_dir()),
                        "unirig": bool(UNIRIG_DIR and Path(UNIRIG_DIR).is_dir()),
                    },
                },
            )
        if path.startswith("/status/"):
            job_id = path.split("/")[-1]
            with JOBS_LOCK:
                job = JOBS.get(job_id)
            if not job:
                return self._json(404, {"error": "Job not found"})
            return self._json(200, job)
        return self._json(404, {"error": f"Unknown route {path}"})

    def do_POST(self):
        if urlparse(self.path).path.rstrip("/") != "/generate":
            return self._json(404, {"error": "Not found"})
        length = int(self.headers.get("Content-Length") or 0)
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        job_id = uuid.uuid4().hex[:12]
        with JOBS_LOCK:
            JOBS[job_id] = {"jobId": job_id, "status": "running", "progress": 0.0, "stage": "Queued", "createdAt": time.time()}
        threading.Thread(target=_execute_pipeline, args=(job_id, payload), daemon=True).start()
        return self._json(202, {"jobId": job_id})


if __name__ == "__main__":
    port = int(os.environ.get("VIGIL_GPU_WORKER_PORT", "8790"))
    print(f"Vigil GPU Worker listening on http://0.0.0.0:{port}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), GpuWorkerHandler).serve_forever()
