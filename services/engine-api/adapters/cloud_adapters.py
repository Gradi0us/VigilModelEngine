"""Cloud / remote GPU worker adapters (Tripo v3 API, Hunyuan3D 2.1, TRELLIS.2, custom endpoint)."""
from __future__ import annotations

import base64
import time
from pathlib import Path
from typing import Callable, Optional

from .local_blender_adapter import PipelineError, decode_data_url

try:
    import httpx  # type: ignore
except ImportError:  # pragma: no cover
    httpx = None
try:
    import requests  # type: ignore
except ImportError:  # pragma: no cover
    requests = None

ProgressCb = Callable[[float, str, Optional[str]], None]
HTTP_TIMEOUT_S = 120.0


class _Http:
    """Tiny wrapper so adapters work with httpx or requests."""

    def __init__(self, headers: Optional[dict] = None):
        self.headers = headers or {}
        if httpx is None and requests is None:
            raise PipelineError("Neither httpx nor requests is installed. Run: pip install httpx")

    def _check(self, resp, url: str):
        if resp.status_code >= 400:
            raise PipelineError(f"HTTP {resp.status_code} from {url}: {resp.text[:500]}")
        return resp

    def get(self, url: str, **kw):
        if httpx is not None:
            with httpx.Client(timeout=HTTP_TIMEOUT_S, follow_redirects=True) as c:
                return self._check(c.get(url, headers=self.headers, **kw), url)
        return self._check(requests.get(url, headers=self.headers, timeout=HTTP_TIMEOUT_S, **kw), url)

    def post(self, url: str, **kw):
        if httpx is not None:
            with httpx.Client(timeout=HTTP_TIMEOUT_S, follow_redirects=True) as c:
                return self._check(c.post(url, headers=self.headers, **kw), url)
        return self._check(requests.post(url, headers=self.headers, timeout=HTTP_TIMEOUT_S, **kw), url)

    def download(self, url: str, dest: Path) -> None:
        dest.parent.mkdir(parents=True, exist_ok=True)
        resp = self.get(url)
        dest.write_bytes(resp.content)
        if dest.stat().st_size < 64:
            raise PipelineError(f"Downloaded file from {url} is empty/truncated")


class BaseEngineAdapter:
    backend_id = "base"
    poll_interval_s = 4.0
    max_wait_s = 60 * 30

    def probe(self) -> dict:
        return {}

    def validate(self, request: dict) -> None:
        if not request.get("imageDataUrl"):
            raise PipelineError("imageDataUrl is required.")

    def run(self, job_id: str, request: dict, job_dir: Path, output_dir: Path, progress: ProgressCb) -> dict:
        raise NotImplementedError

    def _save_inputs(self, request: dict, job_dir: Path) -> bytes:
        raw = decode_data_url(request["imageDataUrl"])
        job_dir.mkdir(parents=True, exist_ok=True)
        (job_dir / "reference.jpg").write_bytes(raw)
        return raw


class TripoApiAdapter(BaseEngineAdapter):
    backend_id = "tripo-v3-api"
    BASE_URL = "https://api.tripo3d.ai/v2/openapi"

    def validate(self, request: dict) -> None:
        super().validate(request)
        if not (request.get("cloudApiKey") or "").strip():
            raise PipelineError(
                "Tripo API key missing. Create a key at https://platform.tripo3d.ai and paste it in "
                "Studio > Engine Backend > API Key (sent as cloudApiKey)."
            )

    def run(self, job_id, request, job_dir, output_dir, progress):
        self.validate(request)
        http = _Http({"Authorization": f"Bearer {request['cloudApiKey'].strip()}"})
        raw = self._save_inputs(request, job_dir)

        progress(0.08, "Uploading reference to Tripo", "[tripo] POST /upload")
        up = http.post(f"{self.BASE_URL}/upload", files={"file": ("reference.jpg", raw, "image/jpeg")}).json()
        token = (up.get("data") or {}).get("image_token")
        if not token:
            raise PipelineError(f"Tripo upload returned no image_token: {up}")

        payload = {
            "type": "image_to_model",
            "file": {"type": "jpg", "file_token": token},
            "texture": True, "pbr": True,
        }
        if request.get("polyBudget"):
            payload["face_limit"] = int(request["polyBudget"])
        progress(0.15, "Creating Tripo task", "[tripo] POST /task image_to_model")
        task = http.post(f"{self.BASE_URL}/task", json=payload).json()
        task_id = (task.get("data") or {}).get("task_id")
        if not task_id:
            raise PipelineError(f"Tripo task creation failed: {task}")

        deadline = time.time() + self.max_wait_s
        data = {}
        while time.time() < deadline:
            data = http.get(f"{self.BASE_URL}/task/{task_id}").json().get("data") or {}
            status = data.get("status")
            pct = float(data.get("progress") or 0)
            progress(0.15 + 0.7 * pct / 100.0, f"Tripo {status}", f"[tripo] {task_id} {status} {pct:.0f}%")
            if status == "success":
                break
            if status in ("failed", "cancelled", "banned", "expired", "unknown"):
                raise PipelineError(f"Tripo task {task_id} ended with status '{status}'")
            time.sleep(self.poll_interval_s)
        else:
            raise PipelineError(f"Tripo task {task_id} timed out after {self.max_wait_s}s")

        out = data.get("output") or {}
        url = out.get("pbr_model") or out.get("model") or out.get("base_model")
        if not url:
            raise PipelineError(f"Tripo task succeeded but returned no model URL: {out}")
        progress(0.9, "Downloading GLB (Tripo URLs expire ~7 days)", "[tripo] downloading model")
        http.download(url, output_dir / "model.glb")
        (output_dir / "reference.jpg").write_bytes(raw)
        return {"glbPath": str(output_dir / "model.glb"), "manifest": {}, "remoteTaskId": task_id}


class HttpGpuWorkerAdapter(BaseEngineAdapter):
    """Generic self-hosted worker: POST {endpoint}/generate, poll {endpoint}/status/<id>, fetch GLB."""
    backend_id = "custom-endpoint"
    model_label = "Custom Endpoint"

    def validate(self, request: dict) -> None:
        super().validate(request)
        ep = (request.get("cloudEndpoint") or "").strip()
        if not ep.startswith(("http://", "https://")):
            raise PipelineError(
                f"{self.model_label} requires a GPU worker URL (cloudEndpoint), e.g. http://gpu-box:8000. "
                "The worker must expose POST /generate and GET /status/<id>."
            )

    def run(self, job_id, request, job_dir, output_dir, progress):
        self.validate(request)
        ep = request["cloudEndpoint"].strip().rstrip("/")
        headers = {"Authorization": f"Bearer {request['cloudApiKey']}"} if request.get("cloudApiKey") else {}
        http = _Http(headers)
        raw = self._save_inputs(request, job_dir)
        payload = {
            "model": self.backend_id,
            "image": base64.b64encode(raw).decode("ascii"),
            "rigTier": request.get("rigTier"),
            "textureResolution": request.get("textureResolution"),
            "polyBudget": request.get("polyBudget"),
            "jobId": job_id,
        }
        progress(0.08, f"Submitting to {self.model_label}", f"[worker] POST {ep}/generate")
        resp = http.post(f"{ep}/generate", json=payload)
        ctype = resp.headers.get("content-type", "")
        dest = output_dir / "model.glb"
        output_dir.mkdir(parents=True, exist_ok=True)
        if "json" not in ctype:  # worker returned GLB synchronously
            dest.write_bytes(resp.content)
            (output_dir / "reference.jpg").write_bytes(raw)
            return {"glbPath": str(dest), "manifest": {}}

        body = resp.json()
        remote_id = body.get("jobId") or body.get("id") or body.get("task_id")
        deadline = time.time() + self.max_wait_s
        while not self._result_url(body, ep):
            if body.get("glbBase64"):
                break
            status = str(body.get("status", "")).lower()
            if status in ("failed", "error"):
                raise PipelineError(f"{self.model_label} worker failed: {body.get('error') or body}")
            if not remote_id:
                raise PipelineError(f"{self.model_label} worker response has no jobId or result: {body}")
            if time.time() > deadline:
                raise PipelineError(f"{self.model_label} job {remote_id} timed out")
            pct = float(body.get("progress") or 0)
            pct = pct * 100 if pct <= 1 else pct
            progress(0.1 + 0.75 * pct / 100.0, f"{self.model_label} {status or 'running'}",
                     f"[worker] {remote_id} {status} {pct:.0f}%")
            time.sleep(self.poll_interval_s)
            body = http.get(f"{ep}/status/{remote_id}").json()

        progress(0.9, "Downloading GLB", "[worker] fetching result")
        if body.get("glbBase64"):
            dest.write_bytes(base64.b64decode(body["glbBase64"]))
        else:
            http.download(self._result_url(body, ep), dest)
        (output_dir / "reference.jpg").write_bytes(raw)
        return {"glbPath": str(dest), "manifest": body.get("manifest") or {}, "remoteTaskId": remote_id}

    @staticmethod
    def _result_url(body: dict, ep: str) -> Optional[str]:
        url = body.get("glbUrl") or body.get("resultUrl") or body.get("model_url")
        if url and url.startswith("/"):
            url = ep + url
        return url


class Hunyuan3DAdapter(HttpGpuWorkerAdapter):
    backend_id = "hunyuan3d-2.1"
    model_label = "Hunyuan3D 2.1"

    def validate(self, request: dict) -> None:
        BaseEngineAdapter.validate(self, request)
        ep = (request.get("cloudEndpoint") or "").strip()
        if ep.startswith("hf:"):
            return
        if not ep.startswith(("http://", "https://")):
            raise PipelineError(
                "Hunyuan3D 2.1 requires either a GPU Worker URL (http://...) or a HuggingFace Space ID "
                "(e.g. hf:tencent/Hunyuan3D-2.1) in Engine Settings."
            )

    def run(self, job_id, request, job_dir, output_dir, progress):
        ep = (request.get("cloudEndpoint") or "").strip()
        if not ep.startswith("hf:"):
            return super().run(job_id, request, job_dir, output_dir, progress)
        self.validate(request)
        try:
            from gradio_client import Client, handle_file  # type: ignore  # noqa: PLC0415
        except ImportError as exc:
            raise PipelineError("gradio_client is not installed. Run: pip install gradio_client") from exc

        space_id = ep[3:].strip() or "tencent/Hunyuan3D-2.1"
        raw = self._save_inputs(request, job_dir)
        img_path = job_dir / "reference.jpg"
        token = (request.get("cloudApiKey") or "").strip() or None
        progress(0.15, f"Connecting HuggingFace Space {space_id}", f"[hf] Client('{space_id}')")
        client = Client(space_id, token=token)
        progress(0.40, "Running remote ZeroGPU Hunyuan3D inference", "[hf] predict()")
        res = client.predict(image=handle_file(str(img_path)))
        glb_src = None
        if isinstance(res, str) and Path(res).is_file():
            glb_src = Path(res)
        elif isinstance(res, (list, tuple)):
            for item in res:
                cand = item.get("value") if isinstance(item, dict) else item
                if isinstance(cand, str) and Path(cand).is_file() and cand.lower().endswith((".glb", ".gltf", ".obj")):
                    glb_src = Path(cand)
                    break
        if not glb_src:
            raise PipelineError(f"HuggingFace Space {space_id} returned unexpected result: {res}")
        output_dir.mkdir(parents=True, exist_ok=True)
        dest = output_dir / "model.glb"
        dest.write_bytes(glb_src.read_bytes())
        (output_dir / "reference.jpg").write_bytes(raw)
        return {"glbPath": str(dest), "manifest": {}}


class Trellis2Adapter(HttpGpuWorkerAdapter):
    backend_id = "trellis-2"
    model_label = "TRELLIS.2"


class CustomEndpointAdapter(HttpGpuWorkerAdapter):
    backend_id = "custom-endpoint"
    model_label = "Custom Endpoint"


class TripoSgWorkerAdapter(HttpGpuWorkerAdapter):
    """Self-hosted open-source TripoSG / TripoSF / MV-Adapter / UniRig worker (services/gpu-worker)."""
    backend_id = "triposg-worker"
    model_label = "TripoSG Worker"
    DEFAULT_ENDPOINT = "http://127.0.0.1:8790"

    def _endpoint(self, request: dict) -> str:
        ep = (request.get("cloudEndpoint") or request.get("triposgEndpoint") or "").strip()
        return ep if ep.startswith(("http://", "https://")) else self.DEFAULT_ENDPOINT

    def validate(self, request: dict) -> None:
        BaseEngineAdapter.validate(self, request)
        request["cloudEndpoint"] = self._endpoint(request)

    def probe(self) -> dict:
        try:
            body = _Http().get(f"{self.DEFAULT_ENDPOINT}/health").json()
            return {"workerAvailable": True, "worker": body}
        except Exception as exc:  # noqa: BLE001
            return {"workerAvailable": False, "error": str(exc)}
