"""V6.5 Multi-GPU Depth Exporter & Benchmark Trial (CPU vs DirectML/CUDA/ROCm/CoreML/OpenVINO).

Usage:
  1. Export frozen V2 Large & V3 Mono Large to FP32 ONNX (in main Python with torch/transformers):
       python benchmarks/depth65_gpu_trial.py --export v3 v2
  2. Benchmark auto-selected GPU vs CPU ONNX (e.g. in .venv-gpu with onnxruntime-directml):
       .venv-gpu\\Scripts\\python.exe benchmarks/depth65_gpu_trial.py --bench v3 v2
"""
from __future__ import annotations

import argparse
import gc
import json
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("YOLO_OFFLINE", "true")
os.environ.setdefault("YOLO_AUTOINSTALL", "false")

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
ANALYSIS_DIR = ROOT / "services" / "engine-api" / "pipeline" / "analysis"
sys.path.insert(0, str(ANALYSIS_DIR))

from gpu_runtime import (  # noqa: E402
    create_onnx_session,
    enumerate_windows_gpus,
    load_or_benchmark_choice,
    select_best_windows_adapter,
)

ONNX_DIR = ROOT / "services" / "engine-api" / "workspace" / "onnx_gpu"
OUT_DIR = ROOT / "services" / "engine-api" / "workspace" / "exports" / "v6.5"
CACHE_PATH = ROOT / "services" / "engine-api" / "workspace" / "gpu_cache" / "runtime_choice.json"

V2_REPO = "depth-anything/Depth-Anything-V2-Large-hf"
V3_REPO = "depth-anything/DA3MONO-LARGE"
V2_REV = "7581137eff8d4e94f6e796d3baea0e9fa79b22d2"
V3_REV = "f465978e618db8cc79c83b8bbf24964857db1875"

MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def _find_sample_image() -> Path:
    candidates = [
        ROOT / "services" / "engine-api" / "workspace" / "exports" / "v6.1" / "compare" / "posed" / "player" / "0.png",
        ROOT / "benchmarks" / "samples" / "01_xianxia_studio_front.jpg",
    ]
    for p in candidates:
        if p.is_file():
            return p
    raise FileNotFoundError("No sample image found for depth65 GPU trial.")


def _preprocess_v3(bgr: np.ndarray, fixed_hw: tuple[int, int] = (504, 504)) -> np.ndarray:
    """Match desktop_depth.py V3 ImageNet RGB CHW preprocessing (fixed multiple-of-14 shape)."""
    th, tw = fixed_hw
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    x = cv2.resize(rgb, (tw, th), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255.0
    x = (x - MEAN) / STD
    return x.transpose(2, 0, 1)[None, ...].copy()


def _preprocess_v2(bgr: np.ndarray, fixed_hw: tuple[int, int] = (518, 518)) -> np.ndarray:
    """Match Depth-Anything-V2-Large HuggingFace ImageNet RGB CHW 518x518 preprocessing."""
    th, tw = fixed_hw
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    x = cv2.resize(rgb, (tw, th), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255.0
    x = (x - MEAN) / STD
    return x.transpose(2, 0, 1)[None, ...].copy()


def _foreground_mask(rgba_or_bgr: np.ndarray) -> np.ndarray:
    if rgba_or_bgr.ndim == 3 and rgba_or_bgr.shape[2] == 4:
        return rgba_or_bgr[:, :, 3] > 127
    h, w = rgba_or_bgr.shape[:2]
    m = np.zeros((h, w), dtype=bool)
    m[int(h * 0.05) : int(h * 0.95), int(w * 0.15) : int(w * 0.85)] = True
    return m


def _normalize_depth(field: np.ndarray, mask: np.ndarray) -> np.ndarray:
    lo, hi = np.percentile(field[mask], [2, 98])
    if hi - lo < 1e-6:
        raise ValueError("Insufficient foreground depth variation")
    return np.clip((field - lo) / (hi - lo), 0.0, 1.0).astype(np.float32)


def export_model(key: str) -> Path:
    import torch
    from huggingface_hub import snapshot_download

    ONNX_DIR.mkdir(parents=True, exist_ok=True)
    torch.set_num_threads(min(8, os.cpu_count() or 4))

    if key == "v3":
        folder = Path(snapshot_download(V3_REPO, revision=V3_REV, allow_patterns=["*.json", "*.safetensors"], local_files_only=True))
        workspace = ROOT / "services" / "engine-api" / "workspace"
        sys.path[:0] = [str(workspace / "da3-lib"), str(workspace / "da3-src" / "src")]
        from depth_anything_3.cfg import create_object
        from omegaconf import OmegaConf
        from safetensors.torch import load_file

        cfg = OmegaConf.load(workspace / "da3-src" / "src" / "depth_anything_3" / "configs" / "da3mono-large.yaml")
        net = create_object(cfg)
        weights = load_file(folder / "model.safetensors")
        net.load_state_dict({k.removeprefix("model."): v for k, v in weights.items()}, assign=True)
        net.eval()

        class V3InverseDepthWrapper(torch.nn.Module):
            def __init__(self, inner: torch.nn.Module) -> None:
                super().__init__()
                self.inner = inner

            def forward(self, image: torch.Tensor) -> torch.Tensor:
                # DA3 expects [B, 1, 3, H, W]; return 1/depth (viewer-positive disparity)
                out = self.inner(image.unsqueeze(1))
                d = out.depth.squeeze(1)
                return 1.0 / torch.clamp(d, min=1e-5)

        wrapper = V3InverseDepthWrapper(net).eval()
        dummy = torch.randn(1, 3, 504, 504, dtype=torch.float32)
        out_path = ONNX_DIR / "da3_mono_large_fp32.onnx"
        with torch.inference_mode():
            torch.onnx.export(
                wrapper,
                dummy,
                str(out_path),
                input_names=["image"],
                output_names=["inv_depth"],
                opset_version=17,
                do_constant_folding=True,
                dynamo=False,
            )
        print(f"EXPORT_OK v3 -> {out_path} ({out_path.stat().st_size / (1024*1024):.1f} MB)", flush=True)
        del net, wrapper
        gc.collect()
        return out_path

    if key == "v2":
        from transformers import AutoModelForDepthEstimation

        folder = snapshot_download(V2_REPO, revision=V2_REV, allow_patterns=["*.json", "*.safetensors"], local_files_only=True)
        net = AutoModelForDepthEstimation.from_pretrained(folder, local_files_only=True).eval()

        class V2Wrapper(torch.nn.Module):
            def __init__(self, inner: torch.nn.Module) -> None:
                super().__init__()
                self.inner = inner

            def forward(self, pixel_values: torch.Tensor) -> torch.Tensor:
                return self.inner(pixel_values=pixel_values).predicted_depth

        wrapper = V2Wrapper(net).eval()
        dummy = torch.randn(1, 3, 518, 518, dtype=torch.float32)
        out_path = ONNX_DIR / "da2_large_fp32.onnx"
        with torch.inference_mode():
            torch.onnx.export(
                wrapper,
                dummy,
                str(out_path),
                input_names=["pixel_values"],
                output_names=["predicted_depth"],
                opset_version=17,
                do_constant_folding=True,
                dynamo=False,
            )
        print(f"EXPORT_OK v2 -> {out_path} ({out_path.stat().st_size / (1024*1024):.1f} MB)", flush=True)
        del net, wrapper
        gc.collect()
        return out_path

    raise ValueError(f"Unknown model key: {key}")


def _run_ort_bench(onnx_path: Path, inp: np.ndarray, orig_hw: tuple[int, int], mask: np.ndarray, preferred: str, runs: int = 5):
    sess, info = create_onnx_session(onnx_path, preferred=preferred)
    in_name = sess.get_inputs()[0].name
    out_name = sess.get_outputs()[0].name

    # Warmup
    t_cold = time.perf_counter()
    first = sess.run([out_name], {in_name: inp})[0]
    cold_ms = round((time.perf_counter() - t_cold) * 1000.0, 2)

    latencies: list[float] = []
    last = first
    for _ in range(runs):
        t0 = time.perf_counter()
        last = sess.run([out_name], {in_name: inp})[0]
        latencies.append((time.perf_counter() - t0) * 1000.0)

    field = np.squeeze(last).astype(np.float32)
    h, w = orig_hw
    field = cv2.resize(field, (w, h), interpolation=cv2.INTER_CUBIC)
    if not np.isfinite(field).all() or np.ptp(field) < 1e-6:
        raise RuntimeError(f"Invalid depth output on {info['activeProvider']}")
    norm = _normalize_depth(field, mask)

    del sess
    gc.collect()
    return {
        "info": info,
        "coldInferMs": cold_ms,
        "warmMedianMs": round(float(np.median(latencies)), 2),
        "warmP95Ms": round(float(np.percentile(latencies, 95)), 2),
        "normMap": norm,
    }


def benchmark_models(keys: list[str], runs: int = 5, rebench: bool = False) -> dict:
    sample_path = _find_sample_image()
    raw = cv2.imread(str(sample_path), cv2.IMREAD_UNCHANGED)
    bgr = raw[:, :, :3] if raw.shape[2] == 4 else raw
    h, w = bgr.shape[:2]
    mask = _foreground_mask(raw)

    adapters = enumerate_windows_gpus()
    best = select_best_windows_adapter(adapters)
    print("DXGI_ADAPTERS:", json.dumps(adapters, indent=2), flush=True)
    print("SELECTED_PHYSICAL_GPU:", json.dumps(best), flush=True)

    summary: dict = {
        "sampleImage": str(sample_path),
        "imageShape": [h, w],
        "adapters": adapters,
        "selectedPhysicalGpu": best,
        "models": {},
    }

    for key in keys:
        if key == "v3":
            onnx_path = ONNX_DIR / "da3_mono_large_fp32.onnx"
            inp = _preprocess_v3(bgr, (504, 504))
            rev = V3_REV
        elif key == "v2":
            onnx_path = ONNX_DIR / "da2_large_fp32.onnx"
            inp = _preprocess_v2(bgr, (518, 518))
            rev = V2_REV
        else:
            raise ValueError(key)

        if not onnx_path.is_file():
            raise FileNotFoundError(f"Missing ONNX file {onnx_path}. Run --export {key} first.")

        cpu_res = _run_ort_bench(onnx_path, inp, (h, w), mask, preferred="cpu", runs=runs)
        gpu_res = _run_ort_bench(onnx_path, inp, (h, w), mask, preferred="auto", runs=runs)
        mae = float(np.mean(np.abs(gpu_res["normMap"][mask] - cpu_res["normMap"][mask])))
        speedup = round(cpu_res["warmMedianMs"] / max(0.01, gpu_res["warmMedianMs"]), 2)

        choice = load_or_benchmark_choice(
            CACHE_PATH,
            f"{key}:{rev[:8]}",
            gpu_res["info"],
            run_cpu_ms=lambda c=cpu_res: c["warmMedianMs"],
            run_gpu_ms_and_mae=lambda g=gpu_res, m=mae: (g["warmMedianMs"], m),
            max_mae=0.005,
            rebench=rebench,
        )

        # Save side-by-side comparison PNG cleanly
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        cpu_vis = cv2.applyColorMap((cpu_res["normMap"] * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)
        gpu_vis = cv2.applyColorMap((gpu_res["normMap"] * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)
        cv2.putText(cpu_vis, f"{key.upper()} CPU {cpu_res['warmMedianMs']}ms", (12, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
        cv2.putText(
            gpu_vis,
            f"{key.upper()} {gpu_res['info']['activeProvider']} {gpu_res['warmMedianMs']}ms (MAE={mae*100:.3f}%)",
            (12, 28),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.58,
            (255, 255, 255),
            2,
        )
        cv2.imwrite(str(OUT_DIR / f"depth65_{key}_cpu_vs_gpu.png"), np.hstack([cpu_vis, gpu_vis]))

        summary["models"][key] = {
            "onnxPath": str(onnx_path),
            "onnxSizeMb": round(onnx_path.stat().st_size / (1024 * 1024), 2),
            "cpu": {k: v for k, v in cpu_res.items() if k != "normMap"},
            "gpu": {k: v for k, v in gpu_res.items() if k != "normMap"},
            "normalizedMaeVsCpu": round(mae, 6),
            "normalizedMaePct": round(mae * 100.0, 4),
            "speedupVsCpu": speedup,
            "within05PctMae": mae < 0.005,
            "runtimeChoice": choice,
        }
        print(
            f"BENCH_{key.upper()}: provider={gpu_res['info']['activeProvider']} "
            f"adapter={(best or {}).get('name')} cpu={cpu_res['warmMedianMs']}ms "
            f"gpu={gpu_res['warmMedianMs']}ms speedup={speedup}x mae={mae*100:.4f}% chosen={choice['chosen']}",
            flush=True,
        )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    res_file = OUT_DIR / "gpu_trial_results.json"
    res_file.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"TRIAL_RESULTS_SAVED: {res_file}", flush=True)
    return summary


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", nargs="+", choices=["v2", "v3"], default=[])
    ap.add_argument("--bench", nargs="+", choices=["v2", "v3"], default=[])
    ap.add_argument("--runs", type=int, default=5)
    ap.add_argument("--rebench", action="store_true")
    args = ap.parse_args()

    for key in args.export:
        export_model(key)
    if args.bench:
        benchmark_models(args.bench, runs=args.runs, rebench=args.rebench)


if __name__ == "__main__":
    main()
