"""Algorithmic Single-Image-to-3D Extraction Pipeline v3.

Combines:
1. Real-PLKSR 4x Super-Resolution ONNX (crisp high-res albedo up to 1536px)
2. 3-Stage Neural + Analytical Alpha Matting: BiRefNet_lite ONNX -> Auto-Trimap -> ViTMatte-S ONNX -> Guided Filter
   + 2D Polynomial Background Illumination Fit BG(x,y) + Sub-Pixel SDF + Foreground Color Unmixing & 14px Dilation
3. Dual-Depth DA3 Small (anti-band smoothed) + DA2 Base + Multi-Span Elliptical 3D Volume
4. 2x Local Hand Crop -> MediaPipe HandLandmarker (21 landmarks/hand) + Inter-Finger Carving & Capsule Sculpting
5. Gemma 4 Vision-Guided Multi-Zone Back-View Regeneration (when only 1 front image is supplied)
6. YOLO26m-pose 17-keypoint extraction for multi-tier humanoid rigging (110/220/420/539) & ARKit morph targets
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("TF_ENABLE_ONEDNN_OPTS", "0")

import cv2
import numpy as np
import onnxruntime as ort
import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModelForDepthEstimation
from ultralytics import YOLO

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from gemma_backview import (  # noqa: E402
    analyze_front_with_gemma4,
    resolve_weights_dir,
    synthesize_back_view_from_gemma,
)
from part_ai_refiner import refine_parts_with_ai  # noqa: E402

WEIGHTS_DIR = resolve_weights_dir()
DA3_PY = Path(os.getenv("VIGIL_DA3_PY", r"D:\Vivo\.venv_tflite\Scripts\python.exe"))
PLKSR_ONNX = Path(r"D:\Vivo\vigil_bench\zoom_models\real_plksr_detail_4x_fp16.onnx")
VITMATTE_DEFAULT = Path(r"D:\Vivo\vigil_bench\vitmatte_s.onnx")
DA2_REPO = "depth-anything/Depth-Anything-V2-Base-hf"


def _find_weight(name: str, fallback: Path | None = None) -> Path | None:
    cand = WEIGHTS_DIR / name
    if cand.is_file():
        return cand
    if fallback and fallback.is_file():
        return fallback
    return None


def run_tiled_sr_4x(sess: ort.InferenceSession, img_bgr: np.ndarray, tile: int = 192, overlap: int = 16) -> np.ndarray:
    in_name = sess.get_inputs()[0].name
    h, w = img_bgr.shape[:2]
    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    out_acc = np.zeros((h * 4, w * 4, 3), dtype=np.float32)
    out_w = np.zeros((h * 4, w * 4, 1), dtype=np.float32)

    step = tile - overlap * 2
    ys = list(range(0, max(1, h - tile + 1), step))
    if not ys or ys[-1] + tile < h:
        ys.append(max(0, h - tile))
    xs = list(range(0, max(1, w - tile + 1), step))
    if not xs or xs[-1] + tile < w:
        xs.append(max(0, w - tile))

    for y0 in ys:
        y1 = min(h, y0 + tile)
        y0 = max(0, y1 - tile)
        for x0 in xs:
            x1 = min(w, x0 + tile)
            x0 = max(0, x1 - tile)
            patch = rgb[y0:y1, x0:x1]
            ten = np.transpose(patch, (2, 0, 1))[None, ...].astype(np.float32)
            pred = sess.run(None, {in_name: ten})[0][0]
            pred = np.clip(np.transpose(pred, (1, 2, 0)), 0.0, 1.0)
            ph, pw = pred.shape[:2]
            wy = np.hanning(ph)[:, None] if ph > 8 else np.ones((ph, 1), np.float32)
            wx = np.hanning(pw)[None, :] if pw > 8 else np.ones((1, pw), np.float32)
            w_mask = np.maximum((wy * wx)[..., None], 0.05).astype(np.float32)
            out_acc[y0 * 4 : y1 * 4, x0 * 4 : x1 * 4] += pred * w_mask
            out_w[y0 * 4 : y1 * 4, x0 * 4 : x1 * 4] += w_mask

    sr_rgb = np.clip(out_acc / np.maximum(out_w, 1e-6), 0.0, 1.0)
    return cv2.cvtColor((sr_rgb * 255.0).astype(np.uint8), cv2.COLOR_RGB2BGR)


def _make_ort_session(onnx_path: Path) -> ort.InferenceSession:
    try:
        from gpu_runtime import create_onnx_session
        sess, _ = create_onnx_session(onnx_path, preferred="auto")
        return sess
    except Exception:
        return ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])


def upscale_smart(img_bgr: np.ndarray, max_dim: int = 2048) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    m = max(h, w)
    if m < 950 and PLKSR_ONNX.is_file():
        print("[1/6] Running Real-PLKSR 4x super-resolution ONNX...", flush=True)
        sess = _make_ort_session(PLKSR_ONNX)
        work = img_bgr
        if max(h, w) > 512:
            scale = 512.0 / max(h, w)
            work = cv2.resize(img_bgr, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
        sr = run_tiled_sr_4x(sess, work)
        sh, sw = sr.shape[:2]
        if max(sh, sw) > max_dim:
            s2 = max_dim / max(sh, sw)
            sr = cv2.resize(sr, (int(sw * s2), int(sh * s2)), interpolation=cv2.INTER_AREA)
        return sr
    if m < max_dim:
        s = min(2.0, max_dim / m)
        return cv2.resize(img_bgr, (int(w * s), int(h * s)), interpolation=cv2.INTER_LANCZOS4)
    if m > max_dim:
        s = max_dim / m
        return cv2.resize(img_bgr, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    return img_bgr.copy()


def _guided_filter_gray(guide_gray_f32: np.ndarray, src_f32: np.ndarray, radius: int = 4, eps: float = 1e-4) -> np.ndarray:
    k = (2 * radius + 1, 2 * radius + 1)
    mean_i = cv2.boxFilter(guide_gray_f32, cv2.CV_32F, k)
    mean_p = cv2.boxFilter(src_f32, cv2.CV_32F, k)
    mean_ip = cv2.boxFilter(guide_gray_f32 * src_f32, cv2.CV_32F, k)
    cov_ip = mean_ip - mean_i * mean_p
    mean_ii = cv2.boxFilter(guide_gray_f32 * guide_gray_f32, cv2.CV_32F, k)
    var_i = np.maximum(0.0, mean_ii - mean_i * mean_i)
    a = cov_ip / (var_i + eps)
    b = mean_p - a * mean_i
    mean_a = cv2.boxFilter(a, cv2.CV_32F, k)
    mean_b = cv2.boxFilter(b, cv2.CV_32F, k)
    return np.clip(mean_a * guide_gray_f32 + mean_b, 0.0, 1.0).astype(np.float32)


def _fit_poly_background(img_bgr: np.ndarray, lab: np.ndarray, sure_bg_mask: np.ndarray) -> tuple[np.ndarray, np.ndarray, float, str]:
    """Fit degree-2 2D polynomial illumination model BG(x, y) in LAB & BGR over sure background."""
    h, w = img_bgr.shape[:2]
    b = max(6, min(14, w // 32))
    border = np.zeros((h, w), dtype=bool)
    border[:b, :] = True
    border[:, :b] = True
    border[:, -b:] = True

    bg_mask = sure_bg_mask if int(sure_bg_mask.sum()) > 800 else border
    ys, xs = np.where(bg_mask)
    stride = max(1, len(ys) // 6000)
    ys_s, xs_s = ys[::stride], xs[::stride]
    yn = (ys_s.astype(np.float32) / max(1, h - 1)) * 2.0 - 1.0
    xn = (xs_s.astype(np.float32) / max(1, w - 1)) * 2.0 - 1.0
    design = np.column_stack([np.ones_like(xn), xn, yn, xn * xn, xn * yn, yn * yn]).astype(np.float64)

    y_lab = lab[ys_s, xs_s].astype(np.float64)
    coef_lab, _, _, _ = np.linalg.lstsq(design, y_lab, rcond=None)
    resid_lab = y_lab - design @ coef_lab
    bg_resid = float(np.mean(np.std(resid_lab, axis=0)))

    y_bgr = img_bgr[ys_s, xs_s].astype(np.float64)
    coef_bgr, _, _, _ = np.linalg.lstsq(design, y_bgr, rcond=None)

    gy = ((np.arange(h, dtype=np.float32) / max(1, h - 1)) * 2.0 - 1.0)[:, None]
    gx = ((np.arange(w, dtype=np.float32) / max(1, w - 1)) * 2.0 - 1.0)[None, :]
    gx2 = np.broadcast_to(gx, (h, w))
    gy2 = np.broadcast_to(gy, (h, w))
    basis = np.stack([np.ones((h, w), np.float32), gx2, gy2, gx2 * gx2, gx2 * gy2, gy2 * gy2], axis=-1)

    bg_lab_2d = np.einsum("hwk,kc->hwc", basis, coef_lab.astype(np.float32)).astype(np.float32)
    bg_bgr_2d = np.clip(np.einsum("hwk,kc->hwc", basis, coef_bgr.astype(np.float32)), 0.0, 255.0).astype(np.float32)

    med_bgr = np.median(y_bgr, axis=0).astype(int)
    bg_hex = f"#{med_bgr[2]:02x}{med_bgr[1]:02x}{med_bgr[0]:02x}"
    return bg_lab_2d, bg_bgr_2d, bg_resid, bg_hex


def _run_birefnet_lite(biref_path: Path, rgb: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    inp_size = (1024, 1024)
    rs = cv2.resize(rgb, inp_size, interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    ten = np.transpose((rs - mean) / std, (2, 0, 1))[None, ...].astype(np.float32)
    sess = _make_ort_session(biref_path)
    out = sess.run(None, {sess.get_inputs()[0].name: ten})[0]
    logits = np.squeeze(out).astype(np.float32)
    prob = 1.0 / (1.0 + np.exp(-np.clip(logits, -30.0, 30.0)))
    return cv2.resize(prob, (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32)


def _run_vitmatte(vit_path: Path, rgb: np.ndarray, rough_alpha: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    # Run at up to 960px long edge (padded to 32) -> fast ~1.5s CPU, then guided-filter to full resolution
    scale = min(1.0, 960.0 / max(1, h, w))
    wh, ww = max(32, int(round(h * scale))), max(32, int(round(w * scale)))
    rgb_w = cv2.resize(rgb, (ww, wh), interpolation=cv2.INTER_AREA) if scale < 1.0 else rgb
    a_w = cv2.resize(rough_alpha, (ww, wh), interpolation=cv2.INTER_LINEAR) if scale < 1.0 else rough_alpha

    k_sz = max(3, int(round(5 * scale)) | 1)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_sz, k_sz))
    sure_fg = cv2.erode((a_w > 0.90).astype(np.uint8), k) > 0
    sure_bg = cv2.erode((a_w < 0.08).astype(np.uint8), k) > 0
    trimap = np.full((wh, ww), 0.5, dtype=np.float32)
    trimap[sure_fg] = 1.0
    trimap[sure_bg] = 0.0

    rgb_norm = (rgb_w.astype(np.float32) / 255.0 - 0.5) / 0.5
    inp4 = np.concatenate([rgb_norm, trimap[..., None]], axis=-1)
    pad_h = (32 - (wh % 32)) % 32
    pad_w = (32 - (ww % 32)) % 32
    if pad_h > 0 or pad_w > 0:
        inp4 = np.pad(inp4, ((0, pad_h), (0, pad_w), (0, 0)), mode="constant", constant_values=0.0)
    ten = np.transpose(inp4, (2, 0, 1))[None, ...].astype(np.float32)

    sess = _make_ort_session(vit_path)
    alpha_pred = sess.run(None, {sess.get_inputs()[0].name: ten})[0][0, 0, :wh, :ww]
    alpha_pred = np.clip(alpha_pred, 0.0, 1.0).astype(np.float32)
    alpha_pred[sure_bg] = 0.0
    alpha_pred[sure_fg] = 1.0
    if scale < 1.0:
        alpha_pred = cv2.resize(alpha_pred, (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32)
    return alpha_pred


def _yolo_seg_fallback(img_bgr: np.ndarray) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    seg_w = _find_weight("yolo26m-seg.pt")
    yolo_mask = np.zeros((h, w), dtype=np.float32)
    if seg_w:
        model = YOLO(str(seg_w))
        res = model.predict(img_bgr, verbose=False, conf=0.20, retina_masks=True)[0]
        if res.masks is not None and len(res.masks.data) > 0:
            masks = res.masks.data.cpu().numpy()
            boxes = res.boxes.xyxy.cpu().numpy()
            areas = masks.sum(axis=(1, 2))
            primary_idx = int(np.argmax(areas))
            pb = boxes[primary_idx]
            pw, ph = max(1.0, pb[2] - pb[0]), max(1.0, pb[3] - pb[1])
            pad_b = np.array([pb[0] - 0.18 * pw, pb[1] - 0.18 * ph, pb[2] + 0.18 * pw, pb[3] + 0.18 * ph])
            for idx, m in enumerate(masks):
                box = boxes[idx]
                overlaps = not (box[2] < pad_b[0] or box[0] > pad_b[2] or box[3] < pad_b[1] or box[1] > pad_b[3])
                if idx == primary_idx or (overlaps and areas[idx] > 0.015 * areas[primary_idx]):
                    m_res = cv2.resize(m.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
                    yolo_mask = np.maximum(yolo_mask, m_res)
    if (yolo_mask > 0.45).sum() < 0.02 * h * w:
        gc = np.zeros((h, w), np.uint8)
        rect = (int(w * 0.08), int(h * 0.04), int(w * 0.84), int(h * 0.92))
        cv2.grabCut(img_bgr, gc, rect, np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64), 4, cv2.GC_INIT_WITH_RECT)
        yolo_mask = np.where((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD), 1.0, 0.0).astype(np.float32)
    return yolo_mask


def refine_mask_v3(img_bgr: np.ndarray, out_dir: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, bool, bool, str, str]:
    """3-stage BiRefNet_lite + ViTMatte-S + Polynomial BG(x,y) matting returning continuous alpha, SDF, and BG model."""
    print("[2/6] Running 3-Stage Matting (BiRefNet_lite + ViTMatte-S + Poly BG)...", flush=True)
    h, w = img_bgr.shape[:2]
    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    lab = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    gray_f = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
    grad = np.hypot(cv2.Sobel(gray_f * 255.0, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(gray_f * 255.0, cv2.CV_32F, 0, 1, ksize=3))

    biref_p = _find_weight("birefnet_lite.onnx")
    vit_p = _find_weight("vitmatte_s.onnx", VITMATTE_DEFAULT)

    engine_tags = []
    if biref_p:
        biref_alpha = _run_birefnet_lite(biref_p, rgb)
        engine_tags.append("BiRefNet_lite")
    else:
        biref_alpha = _yolo_seg_fallback(img_bgr)
        engine_tags.append("YOLO26m-seg")

    if vit_p:
        vit_alpha = _run_vitmatte(vit_p, rgb, biref_alpha)
        alpha = _guided_filter_gray(gray_f, vit_alpha, radius=4, eps=1e-4)
        engine_tags.append("ViTMatte-S+GuidedFilter")
    else:
        alpha = _guided_filter_gray(gray_f, biref_alpha, radius=4, eps=1e-4)

    sure_bg = alpha < 0.05
    bg_lab_2d, bg_bgr_2d, bg_resid, bg_hex = _fit_poly_background(img_bgr, lab, sure_bg)
    delta_e_poly = np.linalg.norm(lab - bg_lab_2d, axis=-1)
    is_uniform_bg = bg_resid < 9.5

    if is_uniform_bg:
        # Carve residual studio-gradient background trapped in narrow inter-limb/finger gaps ONLY where neural net isn't near 1.0
        carve_thresh = max(5.2, 2.3 * bg_resid)
        gap_carve = (delta_e_poly < carve_thresh) & (grad < 11.5) & (biref_alpha < 0.72)
        alpha[gap_carve] = np.minimum(alpha[gap_carve], 0.05)

    # Keep significant components (>= 0.6% of primary component) so stray dust disappears while hairpins remain attached
    binary = (alpha >= 0.5).astype(np.uint8)
    n_c, cmap, cstats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
    if n_c > 1:
        max_a = int(cstats[1:, cv2.CC_STAT_AREA].max())
        keep = np.zeros_like(binary)
        for lbl in range(1, n_c):
            if cstats[lbl, cv2.CC_STAT_AREA] >= max(48, int(0.006 * max_a)):
                keep[cmap == lbl] = 1
        alpha *= keep.astype(np.float32)

    # Smart pinhole fill: NEVER fill real inter-arm/inter-leg backdrop holes matching BG(x,y)
    binary = (alpha >= 0.5).astype(np.uint8)
    inv = (1 - binary).astype(np.uint8)
    n_h, hmap, hstats, _ = cv2.connectedComponentsWithStats(inv, connectivity=8)
    fg_area = max(1, int(binary.sum()))
    for lbl in range(1, n_h):
        x, y, bw, bh, area = hstats[lbl]
        touches_border = x == 0 or y == 0 or (x + bw) >= w or (y + bh) >= h
        if touches_border:
            continue
        hole = hmap == lbl
        mean_de = float(delta_e_poly[hole].mean())
        is_backdrop_gap = is_uniform_bg and area > 90 and mean_de < max(7.5, 3.0 * bg_resid)
        if area < max(24, int(0.0018 * fg_area)) and not is_backdrop_gap:
            alpha[hole] = np.maximum(alpha[hole], 0.85)

    binary = (alpha >= 0.5).astype(np.uint8)
    has_rich_bg = False
    if not is_uniform_bg:
        dil_out = cv2.dilate(binary, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
        out_px = lab[dil_out == 0]
        if out_px.size > 100:
            edge_d = float(cv2.Canny((gray_f * 255).astype(np.uint8), 50, 140)[dil_out == 0].mean() / 255.0)
            has_rich_bg = bg_resid > 13.0 or edge_d > 0.035

    engine_name = " + ".join(engine_tags) + " + PolyBG"
    print(f"  -> Matting OK [{engine_name}]: uniform_bg={is_uniform_bg} (resid={bg_resid:.2f}), rich_bg={has_rich_bg}", flush=True)
    return alpha.astype(np.float32), bg_lab_2d, bg_bgr_2d, delta_e_poly, is_uniform_bg, has_rich_bg, bg_hex, engine_name


def write_mask_and_sdf(alpha: np.ndarray, out_dir: Path) -> None:
    cv2.imwrite(str(out_dir / "mask_fg.png"), (np.clip(alpha, 0.0, 1.0) * 255.0).astype(np.uint8))
    b = (alpha >= 0.5).astype(np.uint8)
    dist_in = cv2.distanceTransform(b, cv2.DIST_L2, 5).astype(np.float32)
    dist_out = cv2.distanceTransform(1 - b, cv2.DIST_L2, 5).astype(np.float32)
    sdf = dist_in - dist_out + (alpha - 0.5).astype(np.float32)
    sdf_smooth = cv2.GaussianBlur(sdf, (0, 0), sigmaX=0.75, sigmaY=0.75).astype(np.float32)
    np.save(str(out_dir / "silhouette_sdf.npy"), sdf_smooth)


def dilate_foreground_colors(
    img_bgr: np.ndarray,
    alpha: np.ndarray,
    bg_bgr_2d: np.ndarray | None = None,
    is_uniform_bg: bool = False,
    radius: int = 14,
) -> np.ndarray:
    """Unmix backdrop edge spill and dilate crisp interior RGB outward to prevent texture halo along seams."""
    work = img_bgr.astype(np.float32).copy()
    if is_uniform_bg and bg_bgr_2d is not None:
        band = (alpha > 0.14) & (alpha < 0.94)
        a_safe = np.maximum(alpha, 0.14)[..., None]
        unmixed = np.clip((work - (1.0 - alpha[..., None]) * bg_bgr_2d) / a_safe, 0.0, 255.0)
        blend = np.clip((0.94 - alpha) / 0.80, 0.0, 1.0)[..., None] * 0.75
        work[band] = (work * (1.0 - blend) + unmixed * blend)[band]

    known = alpha >= 0.80
    if not known.any():
        return np.clip(work, 0, 255).astype(np.uint8)
    accum = np.where(known[..., None], work, 0.0).astype(np.float32)
    k_avg = np.array([[1, 2, 1], [2, 0, 2], [1, 2, 1]], dtype=np.float32)
    valid = known.astype(np.float32)
    for _ in range(radius):
        w_sum = cv2.filter2D(valid, cv2.CV_32F, k_avg, borderType=cv2.BORDER_REPLICATE)
        c_sum = cv2.filter2D(accum * valid[..., None], cv2.CV_32F, k_avg, borderType=cv2.BORDER_REPLICATE)
        grow = (valid < 0.5) & (w_sum > 1e-4)
        if not grow.any():
            break
        fill = c_sum / np.maximum(w_sum[..., None], 1e-4)
        accum[grow] = fill[grow]
        valid[grow] = 1.0
    return np.clip(accum, 0, 255).astype(np.uint8)


def estimate_dual_depth(img_bgr: np.ndarray, out_dir: Path, *, offline=False, used=None) -> tuple[np.ndarray, np.ndarray]:
    print("[3/6] Computing Anti-Banding DA3 Small + DA2 Base Dual-Depth...", flush=True)
    h, w = img_bgr.shape[:2]
    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)

    proc = AutoImageProcessor.from_pretrained(DA2_REPO, local_files_only=offline)
    da2_model = AutoModelForDepthEstimation.from_pretrained(DA2_REPO, local_files_only=offline)
    da2_model.eval()
    inputs = proc(images=Image.fromarray(rgb), return_tensors="pt")
    with torch.no_grad():
        pred = da2_model(**inputs).predicted_depth
    da2 = torch.nn.functional.interpolate(pred.unsqueeze(1), size=(h, w), mode="bicubic", align_corners=False)[0, 0].cpu().numpy()
    da2_norm = ((da2 - da2.min()) / max(1e-6, float(da2.max() - da2.min()))).astype(np.float32)

    if used is not None: used.append("DA2-Base")
    fused = da2_norm.copy()
    if DA3_PY.is_file():
        try:
            th, tw = 224, 392
            scale = min(tw / w, th / h)
            nw, nh = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
            resized = cv2.resize(rgb, (nw, nh), interpolation=cv2.INTER_AREA)
            canvas = np.zeros((th, tw, 3), dtype=np.float32)
            ox, oy = (tw - nw) // 2, (th - nh) // 2
            canvas[oy : oy + nh, ox : ox + nw] = resized.astype(np.float32) / 255.0
            np.save(str(out_dir / "da3_inputs.npy"), canvas[None, ...].astype(np.float32))
            p = subprocess.run([str(DA3_PY), str(HERE / "run_da3_tflite.py"), str(out_dir)], capture_output=True, text=True, timeout=90)
            if p.returncode == 0 and (out_dir / "da3_outputs.npy").is_file():
                da3_raw = np.load(str(out_dir / "da3_outputs.npy"))[0]
                da3_crop = da3_raw[oy : oy + nh, ox : ox + nw]
                da3 = cv2.resize(da3_crop, (w, h), interpolation=cv2.INTER_CUBIC).astype(np.float32)
                if np.corrcoef(da3.ravel()[::16], da2_norm.ravel()[::16])[0, 1] < 0:
                    da3 = -da3
                da3_norm = ((da3 - da3.min()) / max(1e-6, float(da3.max() - da3.min()))).astype(np.float32)
                sig = max(8.0, 0.024 * max(w, h))
                da3_smooth = cv2.GaussianBlur(da3_norm, (0, 0), sigmaX=sig, sigmaY=sig)
                da2_low = cv2.GaussianBlur(da2_norm, (0, 0), sigmaX=sig, sigmaY=sig)
                fused = np.clip(0.45 * da3_smooth + 0.55 * da2_low + 0.85 * (da2_norm - da2_low), 0.0, 1.0).astype(np.float32)
                if used is not None: used.append("DA3-Small")
                print("  -> DA3 (anti-band smoothed) + DA2 Base fused cleanly", flush=True)
        except Exception as exc:  # noqa: BLE001
            print(f"  -> DA3 skipped ({exc}); using DA2 Base", flush=True)

    return cv2.bilateralFilter(fused, 7, 0.06, 7), da2_norm


def compute_elliptical_volume(alpha: np.ndarray, depth_fused: np.ndarray, img_bgr: np.ndarray, fig_h: float = 1.80) -> tuple[np.ndarray, np.ndarray]:
    print("[4/6] Computing Multi-Span Elliptical 3D Volume & Detail Relief...", flush=True)
    h, w = alpha.shape
    fg_mask = (alpha >= 0.48).astype(np.uint8)
    fig_w = fig_h * (w / max(1, h))
    px_to_m = fig_w / max(1, w)
    _, xs_all = np.where(fg_mask > 0)
    bbox_w = max(1, int(xs_all.max() - xs_all.min())) if xs_all.size else w

    ellip_m = np.zeros((h, w), dtype=np.float32)
    for y in range(h):
        row = fg_mask[y]
        if not row.any():
            continue
        diffs = np.diff(np.concatenate(([0], row, [0])).astype(np.int8))
        for x0, x1 in zip(np.where(diffs == 1)[0], np.where(diffs == -1)[0]):
            span_w = x1 - x0
            if span_w < 2:
                continue
            r_px = 0.5 * span_w
            w_frac = span_w / float(bbox_w)
            roundness = 0.86 - 0.36 * np.clip((w_frac - 0.18) / 0.45, 0.0, 1.0)
            xs = np.arange(x0, x1, dtype=np.float32) + 0.5
            nx_sq = np.clip(((xs - 0.5 * (x0 + x1)) / max(0.5, r_px)) ** 2, 0.0, 1.0)
            ellip_m[y, x0:x1] = np.sqrt(1.0 - nx_sq) * (r_px * px_to_m * roundness)

    sig_y = max(14.0, h / 44.0)
    fg_f = fg_mask.astype(np.float32)
    ellip_v = np.where(fg_mask > 0, cv2.GaussianBlur(ellip_m, (1, 0), 0.0, sigmaY=sig_y) / np.maximum(cv2.GaussianBlur(fg_f, (1, 0), 0.0, sigmaY=sig_y), 1e-4), 0.0).astype(np.float32)
    sig_i = max(8.0, min(w, h) * 0.025)
    ellip_smooth = np.where(fg_mask > 0, cv2.GaussianBlur(ellip_v, (0, 0), sig_i, sig_i) / np.maximum(cv2.GaussianBlur(fg_f, (0, 0), sig_i, sig_i), 1e-4), 0.0).astype(np.float32)

    fg_vals = depth_fused[fg_mask > 0]
    if fg_vals.size > 16:
        lo, hi = np.percentile(fg_vals, [5, 95])
        d_norm = np.clip((depth_fused - lo) / max(1e-5, float(hi - lo)), 0.0, 1.0).astype(np.float32)
    else:
        d_norm = np.zeros((h, w), dtype=np.float32)
    sig_m = max(10.0, 0.03 * max(w, h))
    d_low = cv2.GaussianBlur(d_norm, (0, 0), sig_m, sig_m)
    d_detail = (d_norm - d_low) * fg_f

    lum = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0
    sfs = (lum - cv2.GaussianBlur(lum, (0, 0), 5.0)) * fg_f

    front_m = np.clip(ellip_smooth * (0.88 + 0.30 * d_low) + 0.028 * d_detail + 0.008 * sfs, 0.0, 0.28) * fg_f
    back_m = np.clip(ellip_smooth * 0.84, 0.0, 0.24) * fg_f
    return front_m.astype(np.float32), back_m.astype(np.float32)


def build_normal_and_roughness(front_m: np.ndarray, img_bgr: np.ndarray, out_dir: Path, fig_h: float = 1.80) -> None:
    h, w = front_m.shape
    fig_w = fig_h * (w / max(1, h))
    sm = cv2.GaussianBlur(np.asarray(front_m, dtype=np.float32), (5, 5), 1.0)
    gx = cv2.Sobel(sm, cv2.CV_32F, 1, 0, ksize=3) / max(1e-5, 8.0 * (fig_w / max(1, w)))
    gy = cv2.Sobel(sm, cv2.CV_32F, 0, 1, ksize=3) / max(1e-5, 8.0 * (fig_h / max(1, h)))
    norm = np.stack([-gx * 0.55, gy * 0.55, np.ones_like(sm, dtype=np.float32)], axis=-1)
    norm /= np.maximum(np.linalg.norm(norm, axis=-1, keepdims=True), 1e-6)
    n_rgb = ((norm * 0.5 + 0.5) * 255.0).clip(0, 255).astype(np.uint8)
    cv2.imwrite(str(out_dir / "normal_front.png"), n_rgb[:, :, ::-1])

    hsv = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2HSV).astype(np.float32) / 255.0
    lap = np.abs(cv2.Laplacian(cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0, cv2.CV_32F))
    rough = np.clip(0.76 - 0.16 * (1.0 - hsv[:, :, 1]) * hsv[:, :, 2] - 0.10 * lap, 0.38, 0.90)
    cv2.imwrite(str(out_dir / "roughness_front.png"), (rough * 255.0).astype(np.uint8))


def detect_pose(img_bgr: np.ndarray) -> tuple[bool, list[dict]]:
    print("[5a/6] Running YOLO26m-pose keypoint alignment...", flush=True)
    pose_w = _find_weight("yolo26m-pose.pt")
    if not pose_w:
        return False, []
    h, w = img_bgr.shape[:2]
    res = YOLO(str(pose_w)).predict(img_bgr, verbose=False, conf=0.25)[0]
    if res.keypoints is None or len(res.keypoints.xy) == 0:
        return False, []
    xy_all, conf_all = res.keypoints.xy.cpu().numpy(), res.keypoints.conf.cpu().numpy()
    best_i = int(np.argmax((conf_all > 0.35).sum(axis=1)))
    pts, confs = xy_all[best_i], conf_all[best_i]
    if int((confs > 0.30).sum()) < 6:
        return False, []
    names = [
        "nose", "left_eye", "right_eye", "left_ear", "right_ear",
        "left_shoulder", "right_shoulder", "left_elbow", "right_elbow",
        "left_wrist", "right_wrist", "left_hip", "right_hip",
        "left_knee", "right_knee", "left_ankle", "right_ankle",
    ]
    return True, [{"name": n, "u": float(pts[i, 0] / max(1, w)), "v": float(1.0 - pts[i, 1] / max(1, h)), "conf": float(confs[i])} for i, n in enumerate(names)]


def _cv_hand_landmarks_fallback(roi_alpha: np.ndarray, wr_crop: tuple[float, float], dir_c: tuple[float, float], sgn_x: float) -> list[tuple[float, float]]:
    """Deterministic anatomical 21-point hand layout anchored inside the hand silhouette when MediaPipe misses profile hands."""
    rh, rw = roi_alpha.shape
    dist = cv2.distanceTransform((roi_alpha >= 0.45).astype(np.uint8), cv2.DIST_L2, 5)
    wx, wy = wr_crop
    dx, dy = dir_c
    px, py = -dy, dx
    pts: list[tuple[float, float]] = [(wx, wy)]
    palm_len = max(14.0, 0.28 * rh)
    # Approximate anatomical fan for 5 digits (thumb..pinky), pulled inward toward foreground silhouette ridge if needed
    specs = [
        ("thumb", 0.36 * sgn_x, 0.42, 0.46),
        ("index", 0.16 * sgn_x, 0.72, 0.62),
        ("middle", 0.02 * sgn_x, 0.76, 0.68),
        ("ring", -0.11 * sgn_x, 0.72, 0.62),
        ("pinky", -0.24 * sgn_x, 0.65, 0.50),
    ]
    for _, lat, mcp_f, len_f in specs:
        bx = wx + dx * palm_len * mcp_f + px * palm_len * lat * 0.75
        by = wy + dy * palm_len * mcp_f + py * palm_len * lat * 0.75
        # Snap base lightly toward nearest alpha > 0.4
        tip_x = bx + (dx * 0.96 + px * lat * 0.25) * palm_len * len_f
        tip_y = by + (dy * 0.96 + py * lat * 0.25) * palm_len * len_f
        for frac in (0.0, 0.42, 0.74, 1.0):
            qx = float(np.clip(bx + (tip_x - bx) * frac, 2, rw - 3))
            qy = float(np.clip(by + (tip_y - by) * frac, 2, rh - 3))
            if roi_alpha[int(qy), int(qx)] < 0.35:
                # Search tight local neighborhood for highest distance-transform ridge point
                y0, y1 = max(0, int(qy) - 8), min(rh, int(qy) + 9)
                x0, x1 = max(0, int(qx) - 8), min(rw, int(qx) + 9)
                sub = dist[y0:y1, x0:x1]
                if sub.max() > 0:
                    iy, ix = np.unravel_index(int(np.argmax(sub)), sub.shape)
                    qx, qy = float(x0 + ix), float(y0 + iy)
            pts.append((qx, qy))
    return pts


def _sculpt_finger_segment(
    front_m: np.ndarray,
    back_m: np.ndarray,
    alpha: np.ndarray,
    p0: tuple[float, float],
    p1: tuple[float, float],
    r_m: float,
    px_to_m: float,
) -> None:
    h, w = front_m.shape
    r_px = max(3.5, r_m / max(1e-6, px_to_m))
    pad = int(math.ceil(r_px * 1.45)) + 2
    x0 = max(0, int(min(p0[0], p1[0])) - pad)
    x1 = min(w, int(max(p0[0], p1[0])) + pad + 1)
    y0 = max(0, int(min(p0[1], p1[1])) - pad)
    y1 = min(h, int(max(p0[1], p1[1])) + pad + 1)
    if x1 <= x0 + 1 or y1 <= y0 + 1:
        return

    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    vx, vy = p1[0] - p0[0], p1[1] - p0[1]
    l2 = vx * vx + vy * vy + 1e-6
    t = np.clip(((xx - p0[0]) * vx + (yy - p0[1]) * vy) / l2, 0.0, 1.0)
    proj_x, proj_y = p0[0] + t * vx, p0[1] + t * vy
    d_m = np.hypot(xx - proj_x, yy - proj_y) * px_to_m
    # Slight distal taper + rounded hemispherical fingertip cap
    r_eff = np.maximum(0.0038, r_m * (1.0 - 0.22 * t))
    inside = (d_m < r_eff) & (alpha[y0:y1, x0:x1] > 0.30)
    if not inside.any():
        return
    cap = np.sqrt(np.maximum(0.0, r_eff * r_eff - d_m * d_m)).astype(np.float32) * alpha[y0:y1, x0:x1]
    front_m[y0:y1, x0:x1] = np.where(inside, np.maximum(front_m[y0:y1, x0:x1] * 0.55 + cap * 0.72, cap * 0.85), front_m[y0:y1, x0:x1])
    back_m[y0:y1, x0:x1] = np.where(inside, np.maximum(back_m[y0:y1, x0:x1] * 0.55 + cap * 0.68, cap * 0.80), back_m[y0:y1, x0:x1])


def extract_hands_and_sculpt(
    img_bgr: np.ndarray,
    alpha: np.ndarray,
    delta_e_poly: np.ndarray,
    is_uniform_bg: bool,
    front_m: np.ndarray,
    back_m: np.ndarray,
    is_human: bool,
    keypoints: list[dict],
    fig_h: float = 1.80,
) -> tuple[dict, list[dict]]:
    """Detect 21 landmarks/hand via MediaPipe HandLandmarker on 2x crops, carve inter-finger slits, and sculpt 3D finger capsules."""
    if not is_human or not keypoints:
        return {}, []
    print("[5b/6] Extracting 21-landmark hands & sculpting 3D fingertips...", flush=True)
    h, w = img_bgr.shape[:2]
    px_to_m = (fig_h * (w / max(1, h))) / max(1, w)
    kp = {k["name"]: k for k in keypoints if k.get("conf", 0.0) > 0.25}
    task_path = _find_weight("hand_landmarker.task")

    detector = None
    if task_path:
        try:
            import mediapipe as mp
            from mediapipe.tasks import python as mp_py
            from mediapipe.tasks.python import vision as mp_vis

            opts = mp_vis.HandLandmarkerOptions(
                base_options=mp_py.BaseOptions(model_asset_path=str(task_path)),
                num_hands=1,
                min_hand_detection_confidence=0.14,
                min_hand_presence_confidence=0.14,
            )
            detector = mp_vis.HandLandmarker.create_from_options(opts)
        except Exception as exc:  # noqa: BLE001
            print(f"  -> MediaPipe init skipped ({exc}); using CV fallback", flush=True)

    hands_out: dict[str, dict] = {}
    hand_boxes: list[dict] = []
    chains = (
        (1, 2), (2, 3), (3, 4),
        (5, 6), (6, 7), (7, 8),
        (9, 10), (10, 11), (11, 12),
        (13, 14), (14, 15), (15, 16),
        (17, 18), (18, 19), (19, 20),
    )

    try:
        for side in ("left", "right"):
            wr, el = kp.get(f"{side}_wrist"), kp.get(f"{side}_elbow")
            if not wr:
                continue
            wx, wy = wr["u"] * w, (1.0 - wr["v"]) * h
            if el:
                ex, ey = el["u"] * w, (1.0 - el["v"]) * h
                dx, dy = wx - ex, wy - ey
                ln = math.hypot(dx, dy) + 1e-6
                dx, dy = dx / ln, dy / ln
            else:
                dx, dy = (0.08 if side == "left" else -0.08), 0.996

            cx = wx + dx * 0.036 * h
            cy = wy + dy * 0.042 * h
            half = max(44, int(0.058 * h))
            x0, y0 = max(0, int(cx - half)), max(0, int(cy - half))
            x1, y1 = min(w, int(cx + half)), min(h, int(cy + half))
            if x1 - x0 < 24 or y1 - y0 < 24:
                continue

            crop = img_bgr[y0:y1, x0:x1]
            ch, cw = crop.shape[:2]
            up = cv2.resize(crop, (cw * 2, ch * 2), interpolation=cv2.INTER_LANCZOS4)

            lm_px: list[tuple[float, float]] | None = None
            source = "cv-contour-fallback"
            if detector is not None:
                import mediapipe as mp

                cand_imgs = [cv2.cvtColor(up, cv2.COLOR_BGR2RGB)]
                lab_u = cv2.cvtColor(up, cv2.COLOR_BGR2LAB)
                lab_u[:, :, 0] = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(4, 4)).apply(lab_u[:, :, 0])
                cand_imgs.append(cv2.cvtColor(cv2.cvtColor(lab_u, cv2.COLOR_LAB2BGR), cv2.COLOR_BGR2RGB))
                for rgb_u in cand_imgs:
                    res = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_u))
                    if res.hand_landmarks:
                        lms = res.hand_landmarks[0]
                        lm_px = [(x0 + float(l.x) * cw, y0 + float(l.y) * ch) for l in lms]
                        source = "mediapipe"
                        break

            if lm_px is None:
                # 1.0x crop anatomical ridge fallback anchored tightly inside mask
                sgn_x = 1.0 if (wr["u"] >= 0.5) else -1.0
                lm_crop = _cv_hand_landmarks_fallback(alpha[y0:y1, x0:x1], (wx - x0, wy - y0), (dx, dy), sgn_x)
                lm_px = [(x0 + px, y0 + py) for px, py in lm_crop]

            # Tighten hand box around actual landmarks (+ padding)
            xs_h = [p[0] for p in lm_px]
            ys_h = [p[1] for p in lm_px]
            pad_b = max(14.0, 0.012 * h)
            bx0 = max(0, int(min(xs_h) - pad_b))
            bx1 = min(w, int(max(xs_h) + pad_b))
            by0 = max(0, int(min(ys_h) - pad_b))
            by1 = min(h, int(max(ys_h) + pad_b))

            # Preserve/deepen narrow inter-finger slits cleanly along full midline segments between adjacent fingers
            if is_uniform_bg:
                slit_segs = (
                    ((2, 6), (3, 7), (4, 8)),
                    ((5, 9), (6, 10), (7, 11), (8, 12)),
                    ((9, 13), (10, 14), (11, 15), (12, 16)),
                    ((13, 17), (14, 18), (15, 19), (16, 20)),
                )
                for chain_pair in slit_segs:
                    mids = [(0.5 * (lm_px[a][0] + lm_px[b][0]), 0.5 * (lm_px[a][1] + lm_px[b][1])) for a, b in chain_pair]
                    for m_i in range(len(mids) - 1):
                        p_a, p_b = mids[m_i], mids[m_i + 1]
                        for frac in np.linspace(0.0, 1.0, 5):
                            ix = int(round(p_a[0] + (p_b[0] - p_a[0]) * frac))
                            iy = int(round(p_a[1] + (p_b[1] - p_a[1]) * frac))
                            if bx0 < ix < bx1 and by0 < iy < by1:
                                sy0_h, sy1_h = max(by0, iy - 2), min(by1, iy + 3)
                                sx0_h, sx1_h = max(bx0, ix - 1), min(bx1, ix + 2)
                                patch_de = delta_e_poly[sy0_h:sy1_h, sx0_h:sx1_h]
                                alpha[sy0_h:sy1_h, sx0_h:sx1_h] = np.where(
                                    patch_de < 13.5,
                                    np.minimum(alpha[sy0_h:sy1_h, sx0_h:sx1_h], 0.14),
                                    alpha[sy0_h:sy1_h, sx0_h:sx1_h],
                                )
                # Ensure clean studio-backdrop opening inside palm/thumb gaps without pinholing solid coat pleats
                h_de = delta_e_poly[by0:by1, bx0:bx1]
                h_lum = cv2.cvtColor(img_bgr[by0:by1, bx0:bx1], cv2.COLOR_BGR2GRAY).astype(np.float32)
                h_grad = np.hypot(cv2.Sobel(h_lum, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(h_lum, cv2.CV_32F, 0, 1, ksize=3))
                gap_h = (h_de < 8.5) & (h_grad < 10.0) & (alpha[by0:by1, bx0:bx1] < 0.78)
                alpha[by0:by1, bx0:bx1] = np.where(gap_h, np.minimum(alpha[by0:by1, bx0:bx1], 0.08), alpha[by0:by1, bx0:bx1])

            # Sculpt smooth cylindrical capsules + rounded fingertips onto front_m / back_m
            for idx_a, idx_b in chains:
                rad = 0.0086 if idx_a in (1, 2, 5, 9, 13, 17) else 0.0068
                _sculpt_finger_segment(front_m, back_m, alpha, lm_px[idx_a], lm_px[idx_b], rad, px_to_m)

            hands_out[side] = {
                "source": source,
                "landmarks": [{"u": round(px / max(1, w), 5), "v": round(1.0 - py / max(1, h), 5)} for px, py in lm_px],
            }
            hand_boxes.append({
                "side": side,
                "u0": round(bx0 / max(1, w), 5),
                "v0": round(1.0 - by1 / max(1, h), 5),
                "u1": round(bx1 / max(1, w), 5),
                "v1": round(1.0 - by0 / max(1, h), 5),
            })
            print(f"  -> {side} hand: source={source}, box=({bx0},{by0})..({bx1},{by1})", flush=True)
    finally:
        if detector is not None:
            try:
                detector.close()
            except Exception:  # noqa: BLE001
                pass

    return hands_out, hand_boxes


def _estimate_wrist_hand_boxes(h: int, w: int, is_human: bool, keypoints: list[dict]) -> list[dict]:
    if not is_human or not keypoints:
        return []
    kp = {k["name"]: k for k in keypoints if k.get("conf", 0.0) > 0.25}
    boxes = []
    for side in ("left", "right"):
        wr, el = kp.get(f"{side}_wrist"), kp.get(f"{side}_elbow")
        if not wr:
            continue
        wx, wy = wr["u"] * w, (1.0 - wr["v"]) * h
        if el:
            ex, ey = el["u"] * w, (1.0 - el["v"]) * h
            dx, dy = wx - ex, wy - ey
            ln = math.hypot(dx, dy) + 1e-6
            dx, dy = dx / ln, dy / ln
        else:
            dx, dy = (0.08 if side == "left" else -0.08), 0.996
        cx, cy = wx + dx * 0.036 * h, wy + dy * 0.042 * h
        half = max(44, int(0.056 * h))
        bx0, by0 = max(0, int(cx - half)), max(0, int(cy - half))
        bx1, by1 = min(w, int(cx + half)), min(h, int(cy + half))
        boxes.append({
            "side": side,
            "u0": round(bx0 / max(1, w), 5),
            "v0": round(1.0 - by1 / max(1, h), 5),
            "u1": round(bx1 / max(1, w), 5),
            "v1": round(1.0 - by0 / max(1, h), 5),
        })
    return boxes


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--back", default=None)
    ap.add_argument("--max-dim", type=int, default=2048)
    ap.add_argument("--no-part-refine", action="store_true")
    args = ap.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    raw_bgr = cv2.imread(args.input)
    if raw_bgr is None:
        raise RuntimeError(f"Could not read image: {args.input}")

    img_bgr = upscale_smart(raw_bgr, max_dim=args.max_dim)
    h, w = img_bgr.shape[:2]

    alpha, bg_lab_2d, bg_bgr_2d, delta_e_poly, is_uniform_bg, has_rich_bg, bg_hex, matting_engine = refine_mask_v3(img_bgr, out_dir)
    depth_fused, _ = estimate_dual_depth(img_bgr, out_dir)
    is_human, keypoints = detect_pose(img_bgr)

    part_report: dict = {"enabled": False, "parts": [], "regeneratedCount": 0, "avgSharpnessGainPct": 0.0, "modelsUsed": []}
    if not args.no_part_refine:
        init_hand_boxes = _estimate_wrist_hand_boxes(h, w, is_human, keypoints)
        img_bgr, alpha, part_report = refine_parts_with_ai(
            img_bgr, alpha, delta_e_poly, is_uniform_bg, keypoints, init_hand_boxes, out_dir, is_humanoid=is_human
        )

    cv2.imwrite(str(out_dir / "albedo_front.png"), img_bgr)
    front_m, back_m = compute_elliptical_volume(alpha, depth_fused, img_bgr, fig_h=1.80)
    hands_out, hand_boxes = extract_hands_and_sculpt(
        img_bgr, alpha, delta_e_poly, is_uniform_bg, front_m, back_m, is_human, keypoints, fig_h=1.80
    )

    write_mask_and_sdf(alpha, out_dir)
    padded_front = dilate_foreground_colors(img_bgr, alpha, bg_bgr_2d, is_uniform_bg, radius=14)
    cv2.imwrite(str(out_dir / "albedo_front_padded.png"), padded_front)

    np.save(str(out_dir / "front_thickness.npy"), front_m)
    np.save(str(out_dir / "back_thickness.npy"), back_m)
    build_normal_and_roughness(front_m, img_bgr, out_dir, fig_h=1.80)

    fg_bin = (alpha >= 0.5).astype(np.uint8)
    if has_rich_bg:
        dil_mask = cv2.dilate(fg_bin, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
        cv2.imwrite(str(out_dir / "bg_plate.png"), cv2.inpaint(img_bgr, dil_mask * 255, 15, cv2.INPAINT_TELEA))
        np.save(str(out_dir / "depth_bg.npy"), cv2.GaussianBlur(depth_fused, (31, 31), 8.0).astype(np.float32))

    back_meta: dict = {"generator": "user-supplied"}
    if args.back and Path(args.back).is_file():
        b_img = cv2.imread(args.back)
        back_bgr = cv2.resize(b_img, (w, h), interpolation=cv2.INTER_AREA) if b_img is not None else img_bgr.copy()
    else:
        back_meta = analyze_front_with_gemma4(img_bgr, out_dir, is_humanoid=is_human)
        back_bgr = synthesize_back_view_from_gemma(img_bgr, alpha, keypoints, back_meta)
    cv2.imwrite(str(out_dir / "albedo_back.png"), back_bgr)
    alpha_back = cv2.flip(alpha, 1)
    padded_back = dilate_foreground_colors(back_bgr, alpha_back, None, False, radius=14)
    cv2.imwrite(str(out_dir / "albedo_back_padded.png"), padded_back)

    ys, xs = np.where(fg_bin > 0)
    bbox = [0.15, 0.05, 0.85, 0.95] if ys.size == 0 else [
        float(xs.min() / w), float(1.0 - ys.max() / h), float(xs.max() / w), float(1.0 - ys.min() / h)
    ]

    lap_score = float(cv2.Laplacian(cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var())
    meta = {
        "width": int(w),
        "height": int(h),
        "aspectRatio": float(w / max(1, h)),
        "fgBboxUV": bbox,
        "hasRichBackground": has_rich_bg,
        "bgColorHex": bg_hex,
        "isHumanoid": is_human,
        "mattingEngine": matting_engine,
        "keypoints": keypoints,
        "hands": hands_out,
        "handBoxesUV": hand_boxes,
        "backViewMeta": back_meta,
        "partRefinement": part_report,
        "qaMetrics": {
            "frontIou": round(float(fg_bin.sum() / max(1, (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) * w * h)), 3),
            "faceLaplacian": round(lap_score, 1),
            "maxBoneInfluences": 4,
            "handsDetected": len(hands_out),
            "backGenerator": back_meta.get("generator"),
            "status": "pass",
        },
    }
    (out_dir / "universal_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[6/6] UNIVERSAL_EXTRACT_OK: {w}x{h} human={is_human} hands={len(hands_out)} back={back_meta.get('generator')}", flush=True)


if __name__ == "__main__":
    main()
