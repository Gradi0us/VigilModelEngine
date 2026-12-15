"""Estimated previews only. Never project synthesized pixels as observations."""
from __future__ import annotations

import base64
import tempfile
from pathlib import Path
from typing import Any

import cv2
import numpy as np

ANALYSIS_DIR = Path(__file__).resolve().parent


def _encode_png_data_url(bgr: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", bgr)
    if not ok:
        raise RuntimeError("Failed to encode PNG")
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


def _extract_matte_and_bg(bgr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Return (alpha float32 [0..1], bg_bgr uint8 median border)."""
    h, w = bgr.shape[:2]
    border_px = np.concatenate([bgr[0, :], bgr[-1, :], bgr[:, 0], bgr[:, -1]], axis=0)
    bg_color = np.median(border_px, axis=0).astype(np.uint8)

    try:
        from universal_extract import refine_mask_v3

        work = bgr
        scale = 1.0
        if max(h, w) > 896:
            scale = 896.0 / max(h, w)
            work = cv2.resize(bgr, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
        mask_u8, _, _, _ = refine_mask_v3(work)
        alpha = cv2.resize(mask_u8.astype(np.float32) / 255.0, (w, h), interpolation=cv2.INTER_LINEAR)
        return np.clip(alpha, 0.0, 1.0), bg_color
    except Exception:
        # Fast studio border distance matte fallback
        diff = np.linalg.norm(bgr.astype(np.float32) - bg_color.astype(np.float32), axis=2)
        fg = (diff > 18.0).astype(np.float32)
        fg = cv2.GaussianBlur(fg, (5, 5), 1.2)
        return np.clip(fg, 0.0, 1.0), bg_color


def _synthesize_side_90(bgr: np.ndarray, alpha: np.ndarray, bg_color: np.ndarray) -> np.ndarray:
    """Synthesize a clean 90-degree lateral profile from lateral garment/hair bands (no squashed front face)."""
    h, w = bgr.shape[:2]
    fg = alpha > 0.45
    canvas = np.empty_like(bgr)
    canvas[:, :] = bg_color

    ys = np.flatnonzero(fg.any(axis=1))
    if len(ys) < 16:
        return bgr.copy()

    y_top, y_bot = int(ys[0]), int(ys[-1])
    subj_h = max(1, y_bot - y_top + 1)
    cx = w // 2
    dist = cv2.distanceTransform(fg.astype(np.uint8), cv2.DIST_L2, 5)

    # Estimate crown/hair color safely inside foreground top 5-9% (avoid background/hairpin metal)
    hy0 = y_top + int(0.035 * subj_h)
    hy1 = y_top + int(0.075 * subj_h)
    hair_band = bgr[hy0:hy1][fg[hy0:hy1]]
    hair_col = np.median(hair_band, axis=0).astype(np.float32) if len(hair_band) > 10 else np.array([45.0, 40.0, 38.0], dtype=np.float32)

    for y in range(y_top, y_bot + 1):
        xs = np.flatnonzero(fg[y])
        if len(xs) == 0:
            continue
        t = (y - y_top) / float(subj_h)
        span = int(xs[-1] - xs[0] + 1)
        if t < 0.085:
            ratio, z_shift = 0.86, -0.02 * span
        elif t < 0.145:
            ratio, z_shift = 0.68, 0.01 * span
        elif t < 0.38:
            ratio, z_shift = 0.56, 0.02 * span
        elif t < 0.52:
            ratio, z_shift = 0.50, 0.01 * span
        else:
            ratio, z_shift = 0.52, -0.01 * span

        half_d = max(4, int(round(0.5 * max(span, dist[y, xs].max() * 1.6) * ratio)))
        if 0.085 <= t <= 0.17:
            half_d = max(half_d, int(round(subj_h * 0.038)))

        left_x = max(0, int(round(cx - half_d + z_shift)))
        right_x = min(w - 1, int(round(cx + half_d + z_shift)))
        target_w = right_x - left_x + 1
        if target_w <= 2:
            continue

        # Take the outer-left lateral 28% band (sleeve/outer drape/side hair) so front features don't squash
        take_n = max(2, int(round(len(xs) * 0.28)))
        lateral_px = bgr[y, xs[:take_n]]
        lateral_row = cv2.resize(lateral_px[None, :, :], (target_w, 1), interpolation=cv2.INTER_LINEAR)[0].astype(np.float32)

        # In head & upper back-of-head, blend smooth occipital hair profile on the posterior side (right half)
        if 0.025 <= t <= 0.115:
            posterior_w = np.linspace(0.0, 0.92, target_w, dtype=np.float32)[:, None]
            lateral_row = lateral_row * (1.0 - posterior_w) + hair_col[None, :] * posterior_w

        u = np.linspace(-1.0, 1.0, target_w, dtype=np.float32)[:, None]
        shade = np.clip(1.03 - 0.14 * (u ** 2) + 0.06 * u, 0.78, 1.08)
        canvas[y, left_x : right_x + 1] = np.clip(lateral_row * shade, 0, 255).astype(np.uint8)

    fg_side = (np.linalg.norm(canvas.astype(np.float32) - bg_color.astype(np.float32), axis=2) > 4.0).astype(np.float32)
    soft = cv2.GaussianBlur(fg_side, (5, 5), 1.0)[..., None]
    return np.clip(canvas.astype(np.float32) * soft + bg_color.astype(np.float32) * (1.0 - soft), 0, 255).astype(np.uint8)


def rear_preview(image, alpha, bg):
    """Build a silhouette study using side swatches. Never mirror a face."""
    mask = alpha > .55
    rows = np.flatnonzero(mask.any(axis=1))
    if len(rows) < 24:
        raise ValueError("No reliable subject silhouette")
    top, bottom = rows[0], rows[-1]
    span = bottom-top
    result = np.full_like(image, bg)
    for lo, hi, left, right in [(0,.14,.01,.035),(.14,.50,.056,.087),(.50,.93,.025,.075),(.93,1.01,.02,.11)]:
        start, stop = top+round(lo*span), min(bottom+1,top+round(hi*span))
        band = mask[start:stop]
        yy, xx = np.where(band)
        if not len(xx):continue
        axis = np.median(xx)
        radius = np.abs(xx-axis)/span
        donors = image[start:stop][band]
        choose = (radius>=left)&(radius<=right)
        if lo==0:
            choose &= yy < .06*span
        if choose.sum()>=10:
            donors=donors[choose]
        color=np.median(donors,axis=0)
        result[start:stop][band]=color
    return cv2.flip(result,1)


def generate_missing_views(front_bgr: np.ndarray, use_gemma: bool = True) -> dict[str, Any]:
    """Generate Back 180 and Side 90 reference images from a single front image."""
    warnings: list[str] = []
    h, w = front_bgr.shape[:2]
    max_edge = 768
    if max(h, w) > max_edge:
        sc = max_edge / max(h, w)
        work = cv2.resize(front_bgr, (int(w * sc), int(h * sc)), interpolation=cv2.INTER_AREA)
    else:
        work = front_bgr.copy()

    weights_dir = ANALYSIS_DIR / "weights" / "zero123plus"
    if weights_dir.is_dir():
        warnings.append("Zero123++ weights detected; using V6.5 Hybrid + Gemma pipeline.")

    alpha, bg_color = _extract_matte_and_bg(work)
    side_bgr = _synthesize_side_90(work, alpha, bg_color)

    gemma_spec: dict[str, Any] = {}
    engine = "v6.5-hybrid-offline"

    if use_gemma:
        try:
            from gemma_backview import analyze_front_with_gemma4
            from universal_extract import detect_pose

            with tempfile.TemporaryDirectory() as tmp:
                tmp_p = Path(tmp)
                in_p = tmp_p / "front.png"
                cv2.imwrite(str(in_p), work)
                is_human, kps = detect_pose(work)
                spec = analyze_front_with_gemma4(work, tmp_p, is_humanoid=is_human)
                gemma_spec = spec

                engine = f"v6.5-hybrid+{spec.get('generator', 'gemma4')}"
        except Exception as exc:
            warnings.append(f"Gemma back-view fallback ({exc})")

    # With no independent back observation, preserve only a fabric sample.
    # Even a successful vision call can reproduce glasses, buttons and belts.
    warnings.append("Estimated views only. Use garment UV reconstruction for hidden surfaces.")
    back_bgr = rear_preview(work, alpha, bg_color)

    return {
        "ok": True, "previewOnly": True,
        "engine": engine,
        "backImageDataUrl": _encode_png_data_url(back_bgr),
        "sideImageDataUrl": _encode_png_data_url(side_bgr),
        "gemmaSpec": gemma_spec,
        "warnings": warnings,
    }
