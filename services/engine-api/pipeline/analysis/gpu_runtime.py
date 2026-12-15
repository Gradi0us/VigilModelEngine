"""Cross-vendor GPU runtime resolver (Vigil WebEdit-style zero vendor lock-in).

Probe priority on Desktop Python ONNX Runtime:
  1. CUDAExecutionProvider    (NVIDIA RTX/GTX/Tesla)
  2. ROCMExecutionProvider    (AMD Linux ROCm)
  3. CoreMLExecutionProvider  (Apple Silicon M1-M4 / ANE)
  4. DmlExecutionProvider     (DirectML - ANY DX12 GPU on Windows: AMD, NVIDIA, Intel, Qualcomm)
  5. OpenVINOExecutionProvider(Intel Arc / Iris Xe / NPU)
  6. CPUExecutionProvider     (universal reference fallback)

For local llama.cpp / Gemma 4 Vision, callers should also enforce Vulkan with:
  GGML_VK_FORCE_MAX_ALLOCATION_SIZE=268435456 (256 MB cap)
to avoid large-allocation stalls on AMD ReBAR drivers while staying safe across vendors.
"""
from __future__ import annotations

import ctypes
import json
import os
import platform
import time
from ctypes import wintypes
from pathlib import Path
from typing import Any, Callable

UNIVERSAL_EP_ORDER = (
    "CUDAExecutionProvider",
    "ROCMExecutionProvider",
    "CoreMLExecutionProvider",
    "DmlExecutionProvider",
    "OpenVINOExecutionProvider",
    "CPUExecutionProvider",
)

VENDOR_NAMES = {
    0x1002: "AMD",
    0x10DE: "NVIDIA",
    0x8086: "Intel",
    0x4D4F: "Qualcomm",
    0x1414: "Microsoft",
}

VIRTUAL_ADAPTER_KEYWORDS = (
    "microsoft basic render",
    "mumu",
    "virtual",
    "parsec",
    "remote desktop",
    "citrix",
    "spacedesk",
    "vmware",
    "vbox",
)


def enumerate_windows_gpus() -> list[dict[str, Any]]:
    """Enumerate DXGI adapters on Windows in exact DirectML `device_id` order."""
    if os.name != "nt":
        return []

    class LUID(ctypes.Structure):
        _fields_ = [("LowPart", wintypes.DWORD), ("HighPart", wintypes.LONG)]

    class DXGI_ADAPTER_DESC1(ctypes.Structure):
        _fields_ = [
            ("Description", ctypes.c_wchar * 128),
            ("VendorId", ctypes.c_uint32),
            ("DeviceId", ctypes.c_uint32),
            ("SubSysId", ctypes.c_uint32),
            ("Revision", ctypes.c_uint32),
            ("DedicatedVideoMemory", ctypes.c_size_t),
            ("DedicatedSystemMemory", ctypes.c_size_t),
            ("SharedSystemMemory", ctypes.c_size_t),
            ("AdapterLuid", LUID),
            ("Flags", ctypes.c_uint32),
        ]

    class GUID(ctypes.Structure):
        _fields_ = [
            ("Data1", ctypes.c_uint32),
            ("Data2", ctypes.c_uint16),
            ("Data3", ctypes.c_uint16),
            ("Data4", ctypes.c_ubyte * 8),
        ]

    adapters: list[dict[str, Any]] = []
    factory = ctypes.c_void_p()
    try:
        iid = GUID(
            0x770AAE78,
            0xF26F,
            0x4DBA,
            (ctypes.c_ubyte * 8)(0xA8, 0x29, 0x25, 0x3C, 0x83, 0xD1, 0xB3, 0x87),
        )
        dxgi = ctypes.windll.dxgi
        if dxgi.CreateDXGIFactory1(ctypes.byref(iid), ctypes.byref(factory)) != 0:
            return []
        vtbl = ctypes.cast(
            ctypes.cast(factory, ctypes.POINTER(ctypes.c_void_p))[0],
            ctypes.POINTER(ctypes.c_void_p),
        )
        enum_adapters1 = ctypes.WINFUNCTYPE(
            ctypes.c_long, ctypes.c_void_p, ctypes.c_uint32, ctypes.POINTER(ctypes.c_void_p)
        )(vtbl[12])
        idx = 0
        while True:
            adapter = ctypes.c_void_p()
            if enum_adapters1(factory, idx, ctypes.byref(adapter)) != 0:
                break
            avtbl = ctypes.cast(
                ctypes.cast(adapter, ctypes.POINTER(ctypes.c_void_p))[0],
                ctypes.POINTER(ctypes.c_void_p),
            )
            get_desc1 = ctypes.WINFUNCTYPE(
                ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(DXGI_ADAPTER_DESC1)
            )(avtbl[10])
            arelease = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(avtbl[2])
            desc = DXGI_ADAPTER_DESC1()
            get_desc1(adapter, ctypes.byref(desc))
            arelease(adapter)

            name = desc.Description.strip()
            lname = name.lower()
            is_software = bool(desc.Flags & 0x2) or desc.VendorId == 0x1414
            is_virtual = any(k in lname for k in VIRTUAL_ADAPTER_KEYWORDS)
            adapters.append(
                {
                    "deviceId": idx,
                    "name": name,
                    "vendorId": f"0x{desc.VendorId:04x}",
                    "vendor": VENDOR_NAMES.get(desc.VendorId, "Other"),
                    "vramMb": int(desc.DedicatedVideoMemory // (1024 * 1024)),
                    "sharedMb": int(desc.SharedSystemMemory // (1024 * 1024)),
                    "isSoftware": is_software,
                    "isVirtual": is_virtual,
                }
            )
            idx += 1
        ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vtbl[2])(factory)
    except Exception:
        return adapters
    return adapters


def select_best_windows_adapter(adapters: list[dict[str, Any]] | None = None) -> dict[str, Any] | None:
    """Pick highest-VRAM physical GPU, ignoring software and virtual display adapters."""
    items = adapters if adapters is not None else enumerate_windows_gpus()
    physical = [a for a in items if not a["isSoftware"] and not a["isVirtual"]]
    if not physical:
        return None
    physical.sort(key=lambda a: (-a["vramMb"], -a["sharedMb"], a["deviceId"]))
    return physical[0]


def resolve_onnx_providers(
    preferred: str = "auto",
    device_id: int | None = None,
) -> tuple[list[Any], dict[str, Any]]:
    """Build ONNX Runtime provider list + metadata for the current hardware."""
    import onnxruntime as ort

    available = list(ort.get_available_providers())
    adapters = enumerate_windows_gpus()
    best_adapter = select_best_windows_adapter(adapters)
    chosen_id = device_id if device_id is not None else (best_adapter["deviceId"] if best_adapter else 0)

    if preferred == "cpu":
        return ["CPUExecutionProvider"], {
            "requested": "cpu",
            "availableProviders": available,
            "adapters": adapters,
            "selectedAdapter": None,
            "deviceId": None,
        }

    chain: list[Any] = []
    if preferred != "auto":
        if preferred in available:
            if preferred in ("DmlExecutionProvider", "CUDAExecutionProvider", "ROCMExecutionProvider"):
                chain.append((preferred, {"device_id": int(chosen_id)}))
            else:
                chain.append(preferred)
    else:
        for ep in UNIVERSAL_EP_ORDER:
            if ep not in available or ep == "CPUExecutionProvider":
                continue
            if ep in ("DmlExecutionProvider", "CUDAExecutionProvider", "ROCMExecutionProvider"):
                chain.append((ep, {"device_id": int(chosen_id)}))
            else:
                chain.append(ep)

    if "CPUExecutionProvider" in available:
        chain.append("CPUExecutionProvider")

    return chain, {
        "requested": preferred,
        "availableProviders": available,
        "adapters": adapters,
        "selectedAdapter": best_adapter,
        "deviceId": int(chosen_id),
    }


def _cached_preference(model_path: str | Path, meta: dict[str, Any]) -> str | None:
    """Return 'cpu' if runtime_choice.json previously benchmarked GPU as slower/inaccurate here."""
    cache_path = Path(__file__).resolve().parents[2] / "workspace" / "gpu_cache" / "runtime_choice.json"
    if not cache_path.is_file():
        return None
    try:
        cache = json.loads(cache_path.read_text(encoding="utf-8"))
        stem = Path(model_path).stem
        adapter_name = (meta.get("selectedAdapter") or {}).get("name", "")
        for fp, entry in cache.items():
            if not isinstance(entry, dict):
                continue
            if (entry.get("modelKey") == stem or fp.startswith(f"{stem}::")) and (
                not adapter_name or entry.get("adapter") == adapter_name
            ):
                return str(entry.get("chosen") or "").lower() or None
    except Exception:
        pass
    return None


def create_onnx_session(
    model_path: str | Path,
    preferred: str = "auto",
    device_id: int | None = None,
    cpu_threads: int = 8,
) -> tuple[Any, dict[str, Any]]:
    """Create an ORT InferenceSession with DML-safe options, cache check, and CPU fallback."""
    import onnxruntime as ort

    providers, meta = resolve_onnx_providers(preferred=preferred, device_id=device_id)
    primary_ep = providers[0][0] if isinstance(providers[0], tuple) else providers[0]
    stem_l = Path(model_path).stem.lower()
    # ViTMatte uses window/deformable ops that crash natively inside onnxruntime-directml on Windows
    if preferred == "auto" and primary_ep == "DmlExecutionProvider" and "vitmatte" in stem_l:
        providers, meta = resolve_onnx_providers(preferred="cpu", device_id=device_id)
        meta["cacheOverride"] = "vitmatte_dml_crash_guard"
    elif preferred == "auto" and os.getenv("VIGIL_IGNORE_RUNTIME_CACHE", "0") != "1":
        cached = _cached_preference(model_path, meta)
        if cached == "cpu":
            providers, meta = resolve_onnx_providers(preferred="cpu", device_id=device_id)
            meta["cacheOverride"] = "cpu_faster_in_benchmark"
    primary_ep = providers[0][0] if isinstance(providers[0], tuple) else providers[0]

    def _make_opts(is_dml: bool) -> ort.SessionOptions:
        so = ort.SessionOptions()
        so.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        so.intra_op_num_threads = max(1, min(cpu_threads, os.cpu_count() or 4))
        # DirectML requires memory pattern disabled for stable allocation & multi-run reuse
        so.enable_mem_pattern = not is_dml
        return so

    fallback_reason = None
    try:
        t0 = time.perf_counter()
        sess = ort.InferenceSession(
            str(model_path),
            sess_options=_make_opts(primary_ep == "DmlExecutionProvider"),
            providers=providers,
        )
        load_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    except Exception as exc:
        fallback_reason = f"{primary_ep} init failed: {exc}"
        t0 = time.perf_counter()
        sess = ort.InferenceSession(
            str(model_path),
            sess_options=_make_opts(False),
            providers=["CPUExecutionProvider"],
        )
        load_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    active_eps = sess.get_providers()
    active_primary = active_eps[0] if active_eps else "CPUExecutionProvider"
    is_gpu = active_primary != "CPUExecutionProvider"
    if not is_gpu and primary_ep != "CPUExecutionProvider" and not fallback_reason:
        fallback_reason = f"{primary_ep} fell back silently to {active_primary}"

    info = {
        **meta,
        "activeProvider": active_primary,
        "activeProviders": active_eps,
        "isGpu": is_gpu,
        "loadMs": load_ms,
        "fallbackReason": fallback_reason,
    }
    return sess, info


def hardware_fingerprint(runtime_info: dict[str, Any]) -> str:
    adapter = runtime_info.get("selectedAdapter") or {}
    adapter_name = adapter.get("name", "none")
    return f"{platform.system()}|{platform.machine()}|{adapter_name}|{runtime_info.get('activeProvider')}"


def load_or_benchmark_choice(
    cache_path: Path,
    model_key: str,
    runtime_info: dict[str, Any],
    run_cpu_ms: Callable[[], float],
    run_gpu_ms_and_mae: Callable[[], tuple[float, float]] | None = None,
    max_mae: float = 0.005,
    rebench: bool = False,
) -> dict[str, Any]:
    """WebEdit-style first-run CPU vs GPU micro-benchmark cached to JSON."""
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache: dict[str, Any] = {}
    if cache_path.is_file() and not rebench:
        try:
            cache = json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            cache = {}

    fp = f"{model_key}::{hardware_fingerprint(runtime_info)}"
    if not rebench and fp in cache:
        entry = dict(cache[fp])
        entry["fromCache"] = True
        return entry

    cpu_ms = float(run_cpu_ms())
    chosen = "cpu"
    gpu_ms = None
    mae = 0.0
    reason = "cpu_only_or_no_gpu_runner"

    if runtime_info.get("isGpu") and run_gpu_ms_and_mae is not None:
        gpu_ms, mae = run_gpu_ms_and_mae()
        if mae > max_mae:
            chosen = "cpu"
            reason = f"mae_exceeded ({mae:.5f} > {max_mae:.5f})"
        elif gpu_ms >= cpu_ms:
            chosen = "cpu"
            reason = f"gpu_slower_than_cpu ({gpu_ms:.1f}ms >= {cpu_ms:.1f}ms)"
        else:
            chosen = "gpu"
            reason = f"gpu_faster ({gpu_ms:.1f}ms vs {cpu_ms:.1f}ms, mae={mae:.5f})"

    entry = {
        "modelKey": model_key,
        "fingerprint": fp,
        "chosen": chosen,
        "reason": reason,
        "activeProvider": runtime_info.get("activeProvider"),
        "adapter": (runtime_info.get("selectedAdapter") or {}).get("name"),
        "cpuWarmMs": round(cpu_ms, 2),
        "gpuWarmMs": round(gpu_ms, 2) if gpu_ms is not None else None,
        "normalizedMaeVsCpu": round(mae, 6),
        "measuredAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "fromCache": False,
    }
    cache[fp] = entry
    cache_path.write_text(json.dumps(cache, indent=2, ensure_ascii=False), encoding="utf-8")
    return entry
