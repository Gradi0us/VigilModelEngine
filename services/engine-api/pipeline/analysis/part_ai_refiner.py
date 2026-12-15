"""Automatic Per-Part AI Quality Auditor, Detail Regenerator & Local Cutout Re-Matter."""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

HERE = Path(__file__).resolve().parent
PLKSR_DEFAULT = Path(r"D:\Vivo\vigil_bench\zoom_models\real_plksr_detail_4x_fp16.onnx")
DEBLOCK_DEFAULT = Path(r"D:\Vivo\vigil_bench\camera_models_export\ultra_stage\srvgg_deblock_1x_fp16.onnx")
VITMATTE_DEFAULT = Path(r"D:\Vivo\vigil_bench\vitmatte_s.onnx")

_SESS_CACHE: dict[str, ort.InferenceSession] = {}


def _weights_dir() -> Path:
    env_w = os.environ.get("VIGIL_WEIGHTS_DIR")
    if env_w and Path(env_w).is_dir():
        return Path(env_w)
    if (HERE / "weights").is_dir():
        return HERE / "weights"
    for p in HERE.parents:
        c = p / "pipeline" / "analysis" / "weights"
        if c.is_dir():
            return c
    return HERE / "weights"


def _find_weight(name: str, fallback: Path | None = None) -> Path | None:
    cand = _weights_dir() / name
    if cand.is_file():
        return cand
    if fallback and fallback.is_file():
        return fallback
    return None


def _get_sess(path: Path) -> ort.InferenceSession:
    key = str(path.resolve())
    if key not in _SESS_CACHE:
        try:
            from gpu_runtime import create_onnx_session
            sess, _ = create_onnx_session(path, preferred="auto")
            _SESS_CACHE[key] = sess
        except Exception:
            _SESS_CACHE[key] = ort.InferenceSession(key, providers=["CPUExecutionProvider"])
    return _SESS_CACHE[key]


def _guided_filter(guide_f32: np.ndarray, src_f32: np.ndarray, radius: int = 4, eps: float = 1e-4) -> np.ndarray:
    k = (2 * radius + 1, 2 * radius + 1)
    mi = cv2.boxFilter(guide_f32, cv2.CV_32F, k)
    mp = cv2.boxFilter(src_f32, cv2.CV_32F, k)
    mip = cv2.boxFilter(guide_f32 * src_f32, cv2.CV_32F, k)
    mii = cv2.boxFilter(guide_f32 * guide_f32, cv2.CV_32F, k)
    a = (mip - mi * mp) / (np.maximum(0.0, mii - mi * mi) + eps)
    b = mp - a * mi
    return np.clip(cv2.boxFilter(a, cv2.CV_32F, k) * guide_f32 + cv2.boxFilter(b, cv2.CV_32F, k), 0.0, 1.0).astype(np.float32)


def run_srvgg_deblock(sess: ort.InferenceSession, crop_bgr: np.ndarray) -> np.ndarray:
    rgb = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    ten = np.transpose(rgb, (2, 0, 1))[None, ...].astype(np.float32)
    out = sess.run(None, {sess.get_inputs()[0].name: ten})[0][0]
    out_rgb = np.clip(np.transpose(out, (1, 2, 0)) * 255.0, 0.0, 255.0).astype(np.uint8)
    return cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR)


def run_plksr_4x(sess: ort.InferenceSession, crop_bgr: np.ndarray, tile: int = 192, overlap: int = 16, max_in_edge: int = 224) -> np.ndarray:
    h0, w0 = crop_bgr.shape[:2]
    if max(h0, w0) > max_in_edge:
        sc = float(max_in_edge) / float(max(h0, w0))
        crop_bgr = cv2.resize(crop_bgr, (max(16, int(round(w0 * sc))), max(16, int(round(h0 * sc)))), interpolation=cv2.INTER_AREA)
    h, w = crop_bgr.shape[:2]
    in_name = sess.get_inputs()[0].name
    rgb = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    if max(h, w) <= tile:
        ten = np.transpose(rgb, (2, 0, 1))[None, ...].astype(np.float32)
        pred = sess.run(None, {in_name: ten})[0][0]
        sr_rgb = np.clip(np.transpose(pred, (1, 2, 0)) * 255.0, 0.0, 255.0).astype(np.uint8)
        return cv2.cvtColor(sr_rgb, cv2.COLOR_RGB2BGR)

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
            ten = np.transpose(rgb[y0:y1, x0:x1], (2, 0, 1))[None, ...].astype(np.float32)
            pred = np.clip(np.transpose(sess.run(None, {in_name: ten})[0][0], (1, 2, 0)), 0.0, 1.0)
            ph, pw = pred.shape[:2]
            wy = np.hanning(ph)[:, None] if ph > 8 else np.ones((ph, 1), np.float32)
            wx = np.hanning(pw)[None, :] if pw > 8 else np.ones((1, pw), np.float32)
            wm = np.maximum((wy * wx)[..., None], 0.05).astype(np.float32)
            out_acc[y0 * 4 : y1 * 4, x0 * 4 : x1 * 4] += pred * wm
            out_w[y0 * 4 : y1 * 4, x0 * 4 : x1 * 4] += wm
    sr_rgb = np.clip(out_acc / np.maximum(out_w, 1e-6), 0.0, 1.0)
    return cv2.cvtColor((sr_rgb * 255.0).astype(np.uint8), cv2.COLOR_RGB2BGR)


def run_gfpgan_face(sess: ort.InferenceSession, face_bgr: np.ndarray) -> np.ndarray:
    """Restore crisp facial features (eyes, lashes, brows, lips) using GFPGAN 1.4 RGB [-1, 1] ONNX."""
    fh, fw = face_bgr.shape[:2]
    rs = cv2.resize(face_bgr, (512, 512), interpolation=cv2.INTER_CUBIC)
    rgb = cv2.cvtColor(rs, cv2.COLOR_BGR2RGB).astype(np.float32)
    ten = ((rgb / 255.0) - 0.5) / 0.5
    ten = np.transpose(ten, (2, 0, 1))[None, ...].astype(np.float32)
    out = sess.run(None, {sess.get_inputs()[0].name: ten})[0][0]
    out_rgb = np.clip((np.transpose(out, (1, 2, 0)) * 0.5 + 0.5) * 255.0, 0.0, 255.0).astype(np.uint8)
    out_bgr = cv2.cvtColor(out_rgb, cv2.COLOR_RGB2BGR)

    # Gentle chroma lock preserves exact skin tone & studio lighting from input crop
    lab_ref = cv2.cvtColor(rs, cv2.COLOR_BGR2LAB).astype(np.float32)
    lab_out = cv2.cvtColor(out_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    for ch in (1, 2):
        lab_out[:, :, ch] += 0.45 * (np.mean(lab_ref[:, :, ch]) - np.mean(lab_out[:, :, ch]))
    out_bgr = cv2.cvtColor(np.clip(lab_out, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
    return cv2.resize(out_bgr, (fw, fh), interpolation=cv2.INTER_AREA if max(fw, fh) < 512 else cv2.INTER_LANCZOS4)


def run_local_birefnet_vitmatte(
    biref_sess: ort.InferenceSession | None,
    vit_sess: ort.InferenceSession | None,
    crop_bgr_hr: np.ndarray,
    target_hw: tuple[int, int],
) -> np.ndarray | None:
    """Dedicated local neural cutout on a single AI-sharpened crop -> crisp finger/hairpin/boot alpha."""
    if biref_sess is None:
        return None
    th, tw = target_hw
    hh0, hw0 = crop_bgr_hr.shape[:2]
    if max(hh0, hw0) > 768:
        sc0 = 768.0 / float(max(hh0, hw0))
        crop_bgr_hr = cv2.resize(crop_bgr_hr, (max(32, int(round(hw0 * sc0))), max(32, int(round(hh0 * sc0)))), interpolation=cv2.INTER_AREA)
    rgb_hr = cv2.cvtColor(crop_bgr_hr, cv2.COLOR_BGR2RGB)
    inp_1024 = cv2.resize(rgb_hr, (1024, 1024), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    ten = np.transpose((inp_1024 - mean) / std, (2, 0, 1))[None, ...].astype(np.float32)
    logits = np.squeeze(biref_sess.run(None, {biref_sess.get_inputs()[0].name: ten})[0]).astype(np.float32)
    prob = 1.0 / (1.0 + np.exp(-np.clip(logits, -30.0, 30.0)))

    if vit_sess is not None:
        hh, hw = rgb_hr.shape[:2]
        sc = min(1.0, 768.0 / max(1, hh, hw))
        wh, ww = max(32, int(round(hh * sc))), max(32, int(round(hw * sc)))
        rgb_w = cv2.resize(rgb_hr, (ww, wh), interpolation=cv2.INTER_AREA) if sc < 1.0 else rgb_hr
        a_w = cv2.resize(prob, (ww, wh), interpolation=cv2.INTER_LINEAR)
        k_sz = max(3, int(round(5 * sc)) | 1)
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_sz, k_sz))
        sure_fg = cv2.erode((a_w > 0.88).astype(np.uint8), k) > 0
        sure_bg = cv2.erode((a_w < 0.08).astype(np.uint8), k) > 0
        trimap = np.full((wh, ww), 0.5, dtype=np.float32)
        trimap[sure_fg] = 1.0
        trimap[sure_bg] = 0.0
        rgb_norm = (rgb_w.astype(np.float32) / 255.0 - 0.5) / 0.5
        inp4 = np.concatenate([rgb_norm, trimap[..., None]], axis=-1)
        pad_h, pad_w = (32 - (wh % 32)) % 32, (32 - (ww % 32)) % 32
        if pad_h or pad_w:
            inp4 = np.pad(inp4, ((0, pad_h), (0, pad_w), (0, 0)), mode="constant", constant_values=0.0)
        ten_v = np.transpose(inp4, (2, 0, 1))[None, ...].astype(np.float32)
        alpha_v = np.clip(vit_sess.run(None, {vit_sess.get_inputs()[0].name: ten_v})[0][0, 0, :wh, :ww], 0.0, 1.0).astype(np.float32)
        alpha_v[sure_bg] = 0.0
        alpha_v[sure_fg] = 1.0
        alpha_tgt = cv2.resize(alpha_v, (tw, th), interpolation=cv2.INTER_LINEAR).astype(np.float32)
    else:
        alpha_tgt = cv2.resize(prob, (tw, th), interpolation=cv2.INTER_LINEAR).astype(np.float32)

    guide = cv2.resize(cv2.cvtColor(crop_bgr_hr, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255.0, (tw, th), interpolation=cv2.INTER_AREA)
    return _guided_filter(guide, alpha_tgt, radius=3, eps=1e-4)


def _measure_roi_quality(img_bgr: np.ndarray, alpha: np.ndarray, box: tuple[int, int, int, int]) -> tuple[float, float]:
    x0, y0, x1, y1 = box
    crop_g = cv2.cvtColor(img_bgr[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY).astype(np.float32)
    a_c = alpha[y0:y1, x0:x1]
    fg = a_c > 0.65
    sharp = float(np.var(cv2.Laplacian(crop_g, cv2.CV_32F)[fg])) if int(fg.sum()) > 32 else 0.0

    # Edge cutout uncertainty around alpha ~ 0.5 boundary band
    b_bin = (a_c >= 0.5).astype(np.uint8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    ring = (cv2.dilate(b_bin, k) - cv2.erode(b_bin, k)) > 0
    if int(ring.sum()) > 16:
        r_vals = a_c[ring]
        unc = float(((r_vals > 0.12) & (r_vals < 0.88)).mean())
    else:
        unc = 0.0
    return sharp, unc


def _clamp_box(x0: int, y0: int, x1: int, y1: int, w: int, h: int, min_s: int = 96) -> tuple[int, int, int, int]:
    if x1 - x0 < min_s:
        cx = (x0 + x1) // 2
        x0, x1 = cx - min_s // 2, cx + min_s // 2
    if y1 - y0 < min_s:
        cy = (y0 + y1) // 2
        y0, y1 = cy - min_s // 2, cy + min_s // 2
    x0 = max(0, min(w - 32, x0))
    y0 = max(0, min(h - 32, y0))
    x1 = min(w, max(x0 + 32, x1))
    y1 = min(h, max(y0 + 32, y1))
    return int(x0), int(y0), int(x1), int(y1)


def _overlap_frac(tb: tuple[int, int, int, int], other: tuple[int, int, int, int]) -> float:
    ix0, iy0 = max(tb[0], other[0]), max(tb[1], other[1])
    ix1, iy1 = min(tb[2], other[2]), min(tb[3], other[3])
    if ix1 <= ix0 or iy1 <= iy0:
        return 0.0
    inter = float((ix1 - ix0) * (iy1 - iy0))
    area_tb = float(max(1, (tb[2] - tb[0]) * (tb[3] - tb[1])))
    return inter / area_tb


def audit_parts(
    img_bgr: np.ndarray,
    alpha: np.ndarray,
    keypoints: list[dict],
    hand_boxes: list[dict],
) -> list[dict]:
    """Identify semantic body parts + automatically detect any extra blurry or unclear-cutout regions."""
    h, w = img_bgr.shape[:2]
    kp = {k["name"]: k for k in keypoints if k.get("conf", 0.0) > 0.25}
    candidates: list[dict] = []

    def kpx(name: str) -> tuple[int, int] | None:
        k = kp.get(name)
        return (int(k["u"] * w), int((1.0 - k["v"]) * h)) if k else None

    nose = kpx("nose")
    l_ear, r_ear = kpx("left_ear"), kpx("right_ear")
    l_sh, r_sh = kpx("left_shoulder"), kpx("right_shoulder")
    l_hp, r_hp = kpx("left_hip"), kpx("right_hip")
    l_ak, r_ak = kpx("left_ankle"), kpx("right_ankle")

    # 1. Head & Face (always hero detail priority -> GFPGAN 1.4 + PLKSR 4x + local matting)
    if nose:
        nx, ny = nose
        ear_w = abs(r_ear[0] - l_ear[0]) if (l_ear and r_ear) else max(70, w // 6)
        sh_y = int(0.5 * (l_sh[1] + r_sh[1])) if (l_sh and r_sh) else min(h - 1, ny + int(0.11 * h))
        hh = max(72, int(0.9 * max(28, sh_y - ny)))
        pad_x = max(72, int(ear_w * 0.92))
        box = _clamp_box(nx - pad_x, ny - int(1.35 * hh), nx + pad_x, ny + int(0.75 * hh), w, h, min_s=180)
        candidates.append({"id": "head_face", "labelVi": "Khuôn mặt & Tóc", "box": box, "hero": True, "cutout": False})

    # 2. Left & Right Hands (expanded 32% around handBoxesUV so adjacent sleeve/skirt gap is visible)
    for hb in hand_boxes:
        side = hb.get("side", "left")
        hx0, hx1 = int(hb["u0"] * w), int(hb["u1"] * w)
        hy0, hy1 = int((1.0 - hb["v1"]) * h), int((1.0 - hb["v0"]) * h)
        px = max(24, int(0.35 * (hx1 - hx0)))
        py = max(24, int(0.35 * (hy1 - hy0)))
        box = _clamp_box(hx0 - px, hy0 - py, hx1 + px, hy1 + py, w, h, min_s=150)
        candidates.append({
            "id": f"{side}_hand",
            "labelVi": "Bàn tay trái" if side == "left" else "Bàn tay phải",
            "box": box,
            "hero": True,
            "cutout": True,
        })

    # 3. Chest / Collar & Pendant
    if l_sh and r_sh and nose:
        cx = int(0.5 * (l_sh[0] + r_sh[0]))
        sh_w = max(80, abs(r_sh[0] - l_sh[0]))
        top_y = int(0.5 * (nose[1] + l_sh[1]))
        box = _clamp_box(cx - int(0.45 * sh_w), top_y, cx + int(0.45 * sh_w), l_sh[1] + int(0.60 * sh_w), w, h, min_s=160)
        candidates.append({"id": "chest_collar", "labelVi": "Cổ áo & Mặt ngọc", "box": box, "hero": False, "cutout": False})

    # 4. Waist sash & Jade ornaments
    if l_hp and r_hp and l_sh and r_sh:
        hcx = int(0.5 * (l_hp[0] + r_hp[0]))
        hy = int(0.5 * (l_hp[1] + r_hp[1]))
        sh_w = max(80, abs(r_sh[0] - l_sh[0]))
        box = _clamp_box(hcx - int(0.46 * sh_w), hy - int(0.85 * sh_w), hcx + int(0.46 * sh_w), hy + int(0.95 * sh_w), w, h, min_s=180)
        candidates.append({"id": "waist_ornament", "labelVi": "Đai lưng & Ngọc bội", "box": box, "hero": False, "cutout": False})

    # 5. Boots & Lower Hem Silhouette
    if l_ak and r_ak:
        fx = int(0.5 * (l_ak[0] + r_ak[0]))
        ay = int(0.5 * (l_ak[1] + r_ak[1]))
        fw_box = max(130, int(1.85 * abs(r_ak[0] - l_ak[0])))
        ys_fg = np.where(alpha > 0.45)[0]
        bot_y = min(h, int(ys_fg.max()) + 20) if ys_fg.size else min(h, ay + int(0.10 * h))
        box = _clamp_box(fx - fw_box // 2, ay - int(0.06 * h), fx + fw_box // 2, bot_y, w, h, min_s=180)
        candidates.append({"id": "boots_feet", "labelVi": "Giày & Gấu váy", "box": box, "hero": True, "cutout": True})

    # Sliding-window auto scanner catches extra blurry/unclear regions outside named parts
    tile_s, step_s = max(160, min(w, h) // 3), max(110, min(w, h) // 4)
    tile_scores = []
    for y0 in range(0, max(1, h - tile_s + 1), step_s):
        for x0 in range(0, max(1, w - tile_s + 1), step_s):
            tb = (x0, y0, min(w, x0 + tile_s), min(h, y0 + tile_s))
            if float((alpha[tb[1]:tb[3], tb[0]:tb[2]] > 0.5).mean()) < 0.22:
                continue
            sh_t, unc_t = _measure_roi_quality(img_bgr, alpha, tb)
            tile_scores.append((tb, sh_t, unc_t))
    if tile_scores:
        med_sh = float(np.median([s for _, s, _ in tile_scores]))
        bad_tiles = [
            (tb, sh_t, unc_t, (unc_t * 2.5) + max(0.0, 1.0 - sh_t / max(1.0, med_sh)))
            for tb, sh_t, unc_t in tile_scores
            if (sh_t < 0.65 * med_sh or unc_t > 0.25) and all(_overlap_frac(tb, c["box"]) < 0.35 for c in candidates)
        ]
        bad_tiles.sort(key=lambda item: item[3], reverse=True)
        for idx, (tb, _, _, _) in enumerate(bad_tiles[:2], start=1):
            candidates.append({"id": f"auto_region_{idx}", "labelVi": f"Vùng mờ/rìa #{idx}", "box": tb, "hero": False, "cutout": False})

    # Evaluate final metrics & trigger flags
    all_sh = []
    for c in candidates:
        sh, unc = _measure_roi_quality(img_bgr, alpha, c["box"])
        c["sharpnessBefore"] = round(sh, 1)
        c["edgeUncertaintyBefore"] = round(unc, 3)
        all_sh.append(sh)
    med_part_sh = float(np.median(all_sh)) if all_sh else 80.0

    for c in candidates:
        reasons = []
        if c["hero"]:
            reasons.append("hero_detail")
        if c["sharpnessBefore"] < 0.72 * med_part_sh or c["sharpnessBefore"] < 75.0:
            reasons.append("blurry")
        if c["edgeUncertaintyBefore"] > 0.22 or c["cutout"]:
            reasons.append("unclear_cutout")
        c["reasons"] = reasons
        c["needsDetailRegen"] = bool(reasons)
        c["needsCutoutRegen"] = bool("unclear_cutout" in reasons or c["cutout"])
    return candidates


def _feather_paste(dst_bgr: np.ndarray, patch_bgr: np.ndarray, box: tuple[int, int, int, int], margin: int = 18) -> None:
    x0, y0, x1, y1 = box
    ch, cw = y1 - y0, x1 - x0
    if ch < 8 or cw < 8:
        return
    # Match outer ring lightness gently so tile box never leaves rectangular tone shift
    orig_roi = dst_bgr[y0:y1, x0:x1]
    ring = np.ones((ch, cw), dtype=bool)
    m_in = min(margin, ch // 4, cw // 4)
    if m_in >= 2:
        ring[m_in:-m_in, m_in:-m_in] = False
        l_orig = cv2.cvtColor(orig_roi, cv2.COLOR_BGR2LAB)[:, :, 0].astype(np.float32)
        l_new = cv2.cvtColor(patch_bgr, cv2.COLOR_BGR2LAB)[:, :, 0].astype(np.float32)
        dl = float(np.median(l_orig[ring]) - np.median(l_new[ring]))
        if abs(dl) > 0.5:
            lab_p = cv2.cvtColor(patch_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
            lab_p[:, :, 0] = np.clip(lab_p[:, :, 0] + 0.65 * dl, 0.0, 255.0)
            patch_bgr = cv2.cvtColor(lab_p.astype(np.uint8), cv2.COLOR_LAB2BGR)

    mask = np.zeros((ch, cw), dtype=np.uint8)
    mask[1:-1, 1:-1] = 1
    dist = cv2.distanceTransform(mask, cv2.DIST_L2, 5).astype(np.float32)
    alpha_blend = np.clip(dist / max(4.0, float(margin)), 0.0, 1.0)[..., None]
    blended = orig_roi.astype(np.float32) * (1.0 - alpha_blend) + patch_bgr.astype(np.float32) * alpha_blend
    dst_bgr[y0:y1, x0:x1] = np.clip(blended, 0, 255).astype(np.uint8)


def _save_compare_grid(
    out_dir: Path,
    orig_bgr: np.ndarray,
    new_bgr: np.ndarray,
    orig_alpha: np.ndarray,
    new_alpha: np.ndarray,
    refined_items: list[dict],
) -> None:
    show = [r for r in refined_items if r.get("regenerated")][:4]
    if not show:
        return
    cell_s = 224
    rows = []
    for r in show:
        x0, y0, x1, y1 = r["box"]
        c_ob = cv2.resize(orig_bgr[y0:y1, x0:x1], (cell_s, cell_s), interpolation=cv2.INTER_AREA)
        c_nb = cv2.resize(new_bgr[y0:y1, x0:x1], (cell_s, cell_s), interpolation=cv2.INTER_AREA)
        c_oa = cv2.cvtColor(cv2.resize((orig_alpha[y0:y1, x0:x1] * 255).astype(np.uint8), (cell_s, cell_s), interpolation=cv2.INTER_AREA), cv2.COLOR_GRAY2BGR)
        c_na = cv2.cvtColor(cv2.resize((new_alpha[y0:y1, x0:x1] * 255).astype(np.uint8), (cell_s, cell_s), interpolation=cv2.INTER_AREA), cv2.COLOR_GRAY2BGR)
        cv2.putText(c_ob, f"{r['id']}: BEFORE", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (0, 220, 255), 1, cv2.LINE_AA)
        cv2.putText(c_nb, f"AI REFINED ({r['sharpnessAfter']:.0f})", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (120, 255, 160), 1, cv2.LINE_AA)
        cv2.putText(c_oa, "MATTE BEFORE", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (0, 220, 255), 1, cv2.LINE_AA)
        cv2.putText(c_na, "AI MATTE HD", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (120, 255, 160), 1, cv2.LINE_AA)
        rows.append(np.hstack([c_ob, c_nb, c_oa, c_na]))
    cv2.imwrite(str(out_dir / "part_refine_compare.png"), np.vstack(rows))


def refine_parts_with_ai(
    img_bgr: np.ndarray,
    alpha: np.ndarray,
    delta_e_poly: np.ndarray,
    is_uniform_bg: bool,
    keypoints: list[dict],
    hand_boxes: list[dict],
    out_dir: Path,
    is_humanoid: bool = True,
) -> tuple[np.ndarray, np.ndarray, dict]:
    """Audit semantic & spatial parts, then AI-regenerate blurry/unclear parts + local HD cutouts."""
    t0 = time.time()
    print("[5b/6] Auditing & AI-regenerating blurry / unclear parts (Deblock + PLKSR 4x + GFPGAN + Local BiRefNet)...", flush=True)

    deblock_p = _find_weight("srvgg_deblock_1x_fp16.onnx", DEBLOCK_DEFAULT)
    plksr_p = _find_weight("real_plksr_detail_4x_fp16.onnx", PLKSR_DEFAULT)
    gfpgan_p = _find_weight("gfpgan_1.4.onnx")
    biref_p = _find_weight("birefnet_lite.onnx")
    vit_p = _find_weight("vitmatte_s.onnx", VITMATTE_DEFAULT)

    deblock_sess = _get_sess(deblock_p) if deblock_p else None
    plksr_sess = _get_sess(plksr_p) if plksr_p else None
    gfpgan_sess = _get_sess(gfpgan_p) if gfpgan_p else None
    biref_sess = _get_sess(biref_p) if biref_p else None
    vit_sess = _get_sess(vit_p) if vit_p else None

    orig_bgr = img_bgr.copy()
    orig_alpha = alpha.copy()
    work_bgr = img_bgr.copy()
    work_alpha = alpha.copy()

    parts = audit_parts(orig_bgr, orig_alpha, keypoints, hand_boxes)
    models_used_all: set[str] = set()
    kp = {k["name"]: k for k in keypoints if k.get("conf", 0.0) > 0.25}
    h, w = img_bgr.shape[:2]

    for p in parts:
        p["regenerated"] = False
        p["models"] = []
        if not p["needsDetailRegen"]:
            p["sharpnessAfter"] = p["sharpnessBefore"]
            p["edgeUncertaintyAfter"] = p["edgeUncertaintyBefore"]
            continue

        x0, y0, x1, y1 = p["box"]
        cw, ch = x1 - x0, y1 - y0
        crop = orig_bgr[y0:y1, x0:x1].copy()
        models_part: list[str] = []

        # Step A1: Deblock compression artifacts before 4x hallucination
        if deblock_sess is not None:
            crop = run_srvgg_deblock(deblock_sess, crop)
            models_part.append("SRVGG-Deblock")

        # Step A2: Real-PLKSR 4x AI detail regeneration (also kept at 4x resolution for HD local matting!)
        if plksr_sess is not None:
            crop_4x = run_plksr_4x(plksr_sess, crop)
            models_part.append("Real-PLKSR-4x")
        else:
            crop_4x = cv2.resize(crop, (cw * 4, ch * 4), interpolation=cv2.INTER_LANCZOS4)

        crop_refined = cv2.resize(crop_4x, (cw, ch), interpolation=cv2.INTER_AREA)

        # Step A3: GFPGAN 1.4 facial restoration inside tight face ellipse on head_face (humanoids only)
        if is_humanoid and p["id"] == "head_face" and gfpgan_sess is not None:
            gfp = run_gfpgan_face(gfpgan_sess, crop_refined)
            fmask = np.zeros((ch, cw), dtype=np.float32)
            nose = kp.get("nose")
            if nose:
                fcx = int(np.clip(nose["u"] * w - x0, cw * 0.25, cw * 0.75))
                fcy = int(np.clip((1.0 - nose["v"]) * h - y0, ch * 0.30, ch * 0.78))
            else:
                fcx, fcy = cw // 2, int(ch * 0.56)
            cv2.ellipse(fmask, (fcx, fcy), (max(16, int(cw * 0.34)), max(20, int(ch * 0.36))), 0, 0, 360, 0.68, -1)
            fmask = cv2.GaussianBlur(fmask, (0, 0), sigmaX=max(5.0, cw * 0.08))[..., None]
            crop_refined = np.clip(crop_refined.astype(np.float32) * (1.0 - fmask) + gfp.astype(np.float32) * fmask, 0, 255).astype(np.uint8)
            crop_4x = cv2.resize(crop_refined, (crop_4x.shape[1], crop_4x.shape[0]), interpolation=cv2.INTER_CUBIC)
            models_part.append("GFPGAN-1.4")

        # Blend regenerated RGB seamlessly back onto canvas
        _feather_paste(work_bgr, crop_refined, p["box"], margin=max(14, min(cw, ch) // 9))

        # Step B: Local HD Cutout Re-Matting on the AI-sharpened 4x crop
        if p["needsCutoutRegen"] and biref_sess is not None:
            local_a = run_local_birefnet_vitmatte(biref_sess, vit_sess, crop_4x, (ch, cw))
            if local_a is not None:
                glob_a = work_alpha[y0:y1, x0:x1]
                # Guard against weird crop framing confusion with IoU check
                g_bin, l_bin = glob_a >= 0.48, local_a >= 0.48
                inter = float((g_bin & l_bin).sum())
                union = float((g_bin | l_bin).sum())
                iou = inter / max(1.0, union)
                if iou >= 0.52:
                    m_u8 = np.zeros((ch, cw), dtype=np.uint8)
                    m_u8[2:-2, 2:-2] = 1
                    dist_m = cv2.distanceTransform(m_u8, cv2.DIST_L2, 5).astype(np.float32)
                    in_w = np.clip(dist_m / max(8.0, float(min(ch, cw) // 8)), 0.0, 1.0)
                    # Restrict gap carving strictly near existing boundaries (never slash deep inside skirt/coat!)
                    dist_to_bg = cv2.distanceTransform((glob_a >= 0.5).astype(np.uint8), cv2.DIST_L2, 5)
                    near_fg = cv2.dilate(g_bin.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))) > 0
                    de_roi = delta_e_poly[y0:y1, x0:x1]
                    unc_band = (glob_a > 0.04) & (glob_a < 0.94) & (dist_to_bg <= 10.0)
                    carve_gap = (local_a < 0.20) & (dist_to_bg <= 14.0) & (de_roi < 9.0) & (glob_a < 0.92)
                    rescue_wisp = (local_a > 0.78) & near_fg & is_uniform_bg & (dist_to_bg <= 6.0)
                    take_local = unc_band | carve_gap | rescue_wisp
                    target_a = np.where(take_local, local_a, glob_a)
                    merged = np.clip(glob_a * (1.0 - in_w) + target_a * in_w, 0.0, 1.0).astype(np.float32)
                    # Drop detached tiny floating specks created by local crop edges
                    m_bin = (merged >= 0.48).astype(np.uint8)
                    nc, lmap, lstats, _ = cv2.connectedComponentsWithStats(m_bin, connectivity=8)
                    if nc > 1:
                        max_ca = int(lstats[1:, cv2.CC_STAT_AREA].max())
                        keep_c = np.zeros_like(m_bin)
                        for lbl in range(1, nc):
                            if lstats[lbl, cv2.CC_STAT_AREA] >= max(64, int(0.015 * max_ca)):
                                keep_c[lmap == lbl] = 1
                        merged *= np.where(keep_c > 0, 1.0, 0.0).astype(np.float32)
                    work_alpha[y0:y1, x0:x1] = merged
                    models_part.append("BiRefNet+ViTMatte-HD")

        sh_after, unc_after = _measure_roi_quality(work_bgr, work_alpha, p["box"])
        p["sharpnessAfter"] = round(sh_after, 1)
        p["edgeUncertaintyAfter"] = round(unc_after, 3)
        p["regenerated"] = True
        p["models"] = models_part
        models_used_all.update(models_part)
        print(
            f"  -> AI Refined [{p['id']}]: sharp {p['sharpnessBefore']}->{p['sharpnessAfter']}, "
            f"edgeUnc {p['edgeUncertaintyBefore']}->{p['edgeUncertaintyAfter']} ({'+'.join(models_part)})",
            flush=True,
        )

    regen_parts = [p for p in parts if p["regenerated"]]
    gains = [
        (p["sharpnessAfter"] - p["sharpnessBefore"]) / max(1.0, p["sharpnessBefore"]) * 100.0
        for p in regen_parts
        if p["sharpnessBefore"] > 0
    ]
    report = {
        "enabled": True,
        "parts": [
            {
                "id": p["id"],
                "labelVi": p["labelVi"],
                "boxPx": list(p["box"]),
                "reasons": p["reasons"],
                "regenerated": p["regenerated"],
                "sharpnessBefore": p["sharpnessBefore"],
                "sharpnessAfter": p["sharpnessAfter"],
                "edgeUncertaintyBefore": p["edgeUncertaintyBefore"],
                "edgeUncertaintyAfter": p["edgeUncertaintyAfter"],
                "models": p["models"],
            }
            for p in parts
        ],
        "regeneratedCount": len(regen_parts),
        "avgSharpnessGainPct": round(float(np.mean(gains)) if gains else 0.0, 1),
        "modelsUsed": sorted(models_used_all),
        "latencySec": round(time.time() - t0, 2),
    }

    (out_dir / "part_refinement_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    _save_compare_grid(out_dir, orig_bgr, work_bgr, orig_alpha, work_alpha, parts)
    return work_bgr, work_alpha, report
