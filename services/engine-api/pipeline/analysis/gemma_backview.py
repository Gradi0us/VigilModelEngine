"""Gemma 4 Vision-Guided Single-Image Back-View Analyzer & Multi-Zone Texture Synthesizer."""
from __future__ import annotations

import json
import math
import os
import re
import subprocess
import time
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
DEFAULT_SPIKE_DIR = Path(r"D:\vigil-llm-spike")
GEMMA_PROMPT = (
    "Inspect this single front character/object reference image carefully. "
    "Return ONLY valid minified JSON matching this exact schema, no prose or markdown fences:\n"
    '{"subject_type":"humanoid|creature|object",'
    '"hair_style":"high_ponytail|long_loose|mid_length|short|bun|none",'
    '"hair_length_to":"neck|upper_back|mid_back|waist|hips",'
    '"hair_width_ratio":0.22,'
    '"has_hairpin":true,'
    '"has_v_neck_or_collar_opening":true,'
    '"has_chest_pendant_or_necklace":true,'
    '"has_front_belt_knot":true,'
    '"has_hanging_waist_tassel_or_ornament":true,'
    '"tassel_side":"left|right|center|none",'
    '"back_robe_description":"short English description of the expected 180-degree back view",'
    '"back_diffusion_prompt":"single-line prompt for back-view multi-view synthesis"}'
)

_DEFAULT_SPEC = {
    "subject_type": "humanoid",
    "hair_style": "high_ponytail",
    "hair_length_to": "mid_back",
    "hair_width_ratio": 0.22,
    "has_hairpin": True,
    "has_v_neck_or_collar_opening": True,
    "has_chest_pendant_or_necklace": True,
    "has_front_belt_knot": True,
    "has_hanging_waist_tassel_or_ornament": True,
    "tassel_side": "right",
    "back_robe_description": "Clean back view of flowing multi-layer traditional robe with continuous waist sash and hair drape.",
    "back_diffusion_prompt": "180-degree rear view orthographic character turnaround, back of hair flowing down upper-to-mid back, continuous wrapped waist sash, layered brocade robe pleats, matching neutral studio light.",
}


def resolve_weights_dir() -> Path:
    env_w = os.environ.get("VIGIL_WEIGHTS_DIR")
    if env_w and Path(env_w).is_dir():
        return Path(env_w)
    if (HERE / "weights").is_dir():
        return HERE / "weights"
    for p in HERE.parents:
        cand = p / "pipeline" / "analysis" / "weights"
        if cand.is_dir():
            return cand
    return HERE / "weights"


def find_gemma4_vision_assets() -> tuple[Path | None, Path | None, Path | None]:
    spike = Path(os.environ.get("VIGIL_GEMMA_DIR") or DEFAULT_SPIKE_DIR)
    cli = spike / "vk" / "llama-mtmd-cli.exe"
    model = None
    for cand in (spike / "gemma-Q3_K_M.gguf", spike / "gemma-Q4_K_M.gguf"):
        if cand.is_file():
            model = cand
            break
    wdir = resolve_weights_dir()
    mmproj = None
    for cand in (wdir / "mmproj-gemma-4-E2B-it-Q8_0.gguf", spike / "mmproj-gemma-4-E2B-it-Q8_0.gguf"):
        if cand.is_file():
            mmproj = cand
            break
    return (cli if cli.is_file() else None, model, mmproj)


def _extract_json_block(text: str) -> dict | None:
    if "<channel|>" in text:
        text = text.split("<channel|>")[-1]
    text = re.sub(r"<\|channel>thought.*?(?:<channel\|>|$)", "", text, flags=re.DOTALL)
    cleaned = re.sub(r"```(?:json)?", "", text).replace("```", "").strip()
    matches = list(re.finditer(r"\{[^{}]*\}", cleaned, flags=re.DOTALL))
    for m in reversed(matches):
        try:
            obj = json.loads(m.group(0))
            if isinstance(obj, dict):
                return obj
        except ValueError:
            continue
    first, last = cleaned.find("{"), cleaned.rfind("}")
    if first != -1 and last > first:
        try:
            obj = json.loads(cleaned[first : last + 1])
            if isinstance(obj, dict):
                return obj
        except ValueError:
            pass
    return None


def _normalize_spec(raw: dict | None, is_humanoid: bool) -> dict:
    spec = dict(_DEFAULT_SPEC)
    if not is_humanoid:
        spec.update(
            {
                "subject_type": "object",
                "hair_style": "none",
                "hair_length_to": "neck",
                "hair_width_ratio": 0.0,
                "has_hairpin": False,
                "has_v_neck_or_collar_opening": False,
                "has_chest_pendant_or_necklace": False,
                "has_front_belt_knot": False,
                "has_hanging_waist_tassel_or_ornament": False,
                "tassel_side": "none",
                "back_robe_description": "Coherent 180-degree rear surface reconstruction matching front silhouette and lighting.",
            }
        )
    if not isinstance(raw, dict):
        return spec

    def _pick(key: str, allowed: tuple[str, ...]) -> str:
        val = str(raw.get(key, spec[key])).strip().lower()
        return val if val in allowed else str(spec[key])

    def _bool(key: str) -> bool:
        val = raw.get(key, spec[key])
        if isinstance(val, bool):
            return val
        if isinstance(val, str):
            return val.strip().lower() in ("true", "1", "yes")
        return bool(val)

    spec["subject_type"] = _pick("subject_type", ("humanoid", "creature", "object"))
    spec["hair_style"] = _pick("hair_style", ("high_ponytail", "long_loose", "mid_length", "short", "bun", "none"))
    spec["hair_length_to"] = _pick("hair_length_to", ("neck", "upper_back", "mid_back", "waist", "hips"))
    try:
        spec["hair_width_ratio"] = float(np.clip(float(raw.get("hair_width_ratio", spec["hair_width_ratio"])), 0.12, 0.42))
    except (TypeError, ValueError):
        pass
    for bk in (
        "has_hairpin",
        "has_v_neck_or_collar_opening",
        "has_chest_pendant_or_necklace",
        "has_front_belt_knot",
        "has_hanging_waist_tassel_or_ornament",
    ):
        spec[bk] = _bool(bk)
    spec["tassel_side"] = _pick("tassel_side", ("left", "right", "center", "none"))
    for tk in ("back_robe_description", "back_diffusion_prompt"):
        txt = str(raw.get(tk) or "").strip()
        if txt:
            spec[tk] = txt[:400]
    return spec


def analyze_front_with_gemma4(img_bgr: np.ndarray, out_dir: Path, is_humanoid: bool = True) -> dict:
    """Inspect front image using local Gemma 4 E2B-IT Vision via llama-mtmd-cli.exe and save back_view_spec.json."""
    h, w = img_bgr.shape[:2]
    scale = min(1.0, 512.0 / max(1, h, w))
    preview = cv2.resize(img_bgr, (max(64, int(round(w * scale))), max(64, int(round(h * scale)))), interpolation=cv2.INTER_AREA)
    img_path = out_dir / "gemma_input.jpg"
    cv2.imwrite(str(img_path), preview, [cv2.IMWRITE_JPEG_QUALITY, 92])

    cli, model, mmproj = find_gemma4_vision_assets()
    t0 = time.time()
    meta_out: dict = {}

    if cli and model and mmproj:
        print(f"[5c/6] Analyzing front view with Gemma 4 Vision ({model.name}) on Vulkan GPU...", flush=True)
        ngl = os.getenv("VIGIL_GEMMA_NGL", "99").strip() or "99"
        env = dict(os.environ, GGML_VK_FORCE_MAX_ALLOCATION_SIZE="268435456")
        env["PATH"] = f"{cli.parent}{os.pathsep}{env.get('PATH', '')}"
        last_rc = -1
        parsed = None
        for ngl_val, extra in ((ngl, []), ("0", ["--no-mmproj-offload"])):
            cmd = [
                str(cli),
                "-m", str(model),
                "--mmproj", str(mmproj),
                "--image", str(img_path),
                "-ngl", ngl_val,
                *extra,
                "--jinja",
                "--no-warmup",
                "-t", "6",
                "-c", "4096",
                "-n", "768",
                "--temp", "0.10",
                "-sys", "You are a 3D character turnaround analyzer. Output ONLY raw minified JSON with no thinking, no markdown fences, and no extra prose.",
                "-p", GEMMA_PROMPT,
            ]
            try:
                proc = subprocess.run(
                    cmd,
                    cwd=str(cli.parent),
                    env=env,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=120,
                )
                last_rc = proc.returncode
                combined = (proc.stdout or "") + "\n" + (proc.stderr or "")
                parsed = _extract_json_block(combined)
                if proc.returncode == 0 and parsed is not None:
                    meta_out = _normalize_spec(parsed, is_humanoid)
                    meta_out["generator"] = "gemma-4-e2b-it-vision"
                    meta_out["modelFile"] = model.name
                    meta_out["latencySec"] = round(time.time() - t0, 2)
                    meta_out["ngl"] = ngl_val
                    print(
                        f"  -> Gemma 4 Vision OK (ngl={ngl_val}, {meta_out['latencySec']}s): hair={meta_out['hair_style']}->{meta_out['hair_length_to']}, "
                        f"pendant={meta_out['has_chest_pendant_or_necklace']}, tassel={meta_out['tassel_side']}",
                        flush=True,
                    )
                    break
            except Exception as exc:  # noqa: BLE001
                print(f"  -> Gemma 4 Vision exception (ngl={ngl_val}): {exc}", flush=True)
        if not meta_out:
            meta_out = _normalize_spec(None, is_humanoid)
            meta_out["generator"] = "heuristic-fallback"
            meta_out["fallbackReason"] = f"rc={last_rc} json_parsed={parsed is not None}"
            print(f"  -> Gemma 4 Vision fallback ({meta_out['fallbackReason']})", flush=True)
            meta_out = _normalize_spec(None, is_humanoid)
            meta_out["generator"] = "heuristic-fallback"
            meta_out["fallbackReason"] = f"{type(exc).__name__}: {exc}"
            print(f"  -> Gemma 4 Vision fallback ({meta_out['fallbackReason']})", flush=True)
    else:
        meta_out = _normalize_spec(None, is_humanoid)
        meta_out["generator"] = "heuristic-fallback"
        meta_out["fallbackReason"] = f"missing_assets cli={bool(cli)} model={bool(model)} mmproj={bool(mmproj)}"
        print(f"  -> Gemma 4 assets missing ({meta_out['fallbackReason']}); using heuristic back spec", flush=True)

    (out_dir / "back_view_spec.json").write_text(json.dumps(meta_out, indent=2), encoding="utf-8")
    return meta_out


def _kp_px(kp_map: dict[str, dict], name: str, w: int, h: int, flip_x: bool = True) -> tuple[int, int] | None:
    k = kp_map.get(name)
    if not k or k.get("conf", 0.0) < 0.25:
        return None
    u = (1.0 - float(k["u"])) if flip_x else float(k["u"])
    x = int(np.clip(round(u * w), 0, w - 1))
    y = int(np.clip(round((1.0 - float(k["v"])) * h), 0, h - 1))
    return (x, y)


def _feather_blend(dst: np.ndarray, patch: np.ndarray, mask_f32: np.ndarray) -> np.ndarray:
    a = np.clip(mask_f32, 0.0, 1.0)[..., None]
    return np.clip(dst.astype(np.float32) * (1.0 - a) + patch.astype(np.float32) * a, 0, 255).astype(np.uint8)


def _clone_inward_fabric(
    back: np.ndarray,
    fg_f: np.ndarray,
    y0: int,
    y1: int,
    cx: int,
    half_clear: int,
    outer_pad: int,
) -> np.ndarray:
    """Erase front-only center openings (V-neck, pendant, front belt knot) by tiling clean side fabric inward."""
    h, w = back.shape[:2]
    y0, y1 = max(0, y0), min(h, y1)
    if y1 <= y0 + 4 or half_clear < 4:
        return back
    x0 = max(0, cx - half_clear)
    x1 = min(w, cx + half_clear)
    if x1 <= x0 + 2:
        return back

    out = back.copy()
    synth = back[y0:y1, x0:x1].astype(np.float32)
    cw = x1 - x0
    mid = max(1, cx - x0)

    # Sample clean left & right fabric bands strictly inside foreground
    l_a, l_b = max(0, x0 - outer_pad), max(1, x0 - 2)
    r_a, r_b = min(w - 1, x1 + 2), min(w, x1 + outer_pad)

    for row_rel in range(y1 - y0):
        yy = y0 + row_rel
        l_valid = np.where(fg_f[yy, l_a:l_b] > 0.65)[0]
        r_valid = np.where(fg_f[yy, r_a:r_b] > 0.65)[0]
        l_strip = back[yy, l_a + l_valid] if l_valid.size >= 4 else None
        r_strip = back[yy, r_a + r_valid] if r_valid.size >= 4 else None
        if l_strip is None and r_strip is None:
            continue
        if l_strip is None:
            l_strip = r_strip[::-1]
        if r_strip is None:
            r_strip = l_strip[::-1]

        # Mirror-tile left outward strip rightward, right outward strip leftward, crossfade cleanly across center
        left_fill = np.vstack([l_strip[::-1], l_strip] * ((cw // max(2, len(l_strip) * 2)) + 2))[:cw]
        right_fill = np.vstack([r_strip, r_strip[::-1]] * ((cw // max(2, len(r_strip) * 2)) + 2))[-cw:]
        # Re-index evenly from outer borders inward
        idx_l = np.arange(cw) % max(1, len(l_strip))
        idx_r = (cw - 1 - np.arange(cw)) % max(1, len(r_strip))
        left_row = l_strip[len(l_strip) - 1 - idx_l].astype(np.float32)
        right_row = r_strip[idx_r].astype(np.float32)
        t = np.linspace(0.0, 1.0, cw, dtype=np.float32)[:, None]
        # Smoothstep crossfade
        t_s = t * t * (3.0 - 2.0 * t)
        synth[row_rel] = left_row * (1.0 - t_s) + right_row * t_s

    # Smooth synthetic patch gently along X/Y then preserve fine weave micro-texture
    synth_blur = cv2.GaussianBlur(synth, (7, 5), 1.6)
    mask_box = np.zeros((h, w), dtype=np.float32)
    cv2.ellipse(mask_box, (cx, (y0 + y1) // 2), (max(6, int(half_clear * 0.96)), max(6, (y1 - y0) // 2)), 0, 0, 360, 1.0, -1)
    mask_box = cv2.GaussianBlur(mask_box, (0, 0), sigmaX=max(4.0, half_clear * 0.16), sigmaY=max(2.0, (y1 - y0) * 0.14)) * fg_f
    patch_full = out.copy()
    patch_full[y0:y1, x0:x1] = np.clip(synth_blur, 0, 255).astype(np.uint8)
    return _feather_blend(out, patch_full, mask_box)


def _sample_hair_palette(back: np.ndarray, fg_f: np.ndarray, nx: int, ny: int, ear_span: int, head_h: int) -> tuple[np.ndarray, np.ndarray]:
    h, w = back.shape[:2]
    cy0 = max(0, ny - int(1.18 * head_h))
    cy1 = max(cy0 + 8, ny - int(0.42 * head_h))
    cx0 = max(0, nx - ear_span // 2)
    cx1 = min(w, nx + ear_span // 2)
    patch = back[cy0:cy1, cx0:cx1]
    pmask = fg_f[cy0:cy1, cx0:cx1] > 0.65
    valid = patch[pmask]
    if valid.size < 45:
        return np.array([28.0, 26.0, 28.0], np.float32), np.array([56.0, 52.0, 56.0], np.float32)
    lum = valid.mean(axis=1)
    dark = valid[lum <= np.percentile(lum, 58)]
    hi = valid[(lum >= np.percentile(lum, 62)) & (lum <= np.percentile(lum, 82))]
    base_col = np.median(dark if len(dark) >= 12 else valid, axis=0).astype(np.float32)
    hi_col = np.median(hi if len(hi) >= 12 else valid, axis=0).astype(np.float32)
    return base_col, hi_col


def _build_strand_canvas(h: int, w: int, base_col: np.ndarray, hi_col: np.ndarray, nx: int) -> np.ndarray:
    """Create natural 2D anisotropic flowing hair strands with subtle wave shimmer (avoiding flat 1D barcode streaks)."""
    rng = np.random.default_rng(1337)
    raw = rng.normal(0.0, 14.0, (h // 2 + 2, w, 1)).astype(np.float32)
    raw_full = cv2.resize(raw, (w, h), interpolation=cv2.INTER_LINEAR)[..., None]
    # Motion-blur vertically along strands while keeping fine 2-3px strand frequency
    k_vert = np.zeros((25, 3), dtype=np.float32)
    k_vert[:, 1] = 1.0 / 25.0
    strands = cv2.filter2D(raw_full, cv2.CV_32F, k_vert, borderType=cv2.BORDER_REFLECT).reshape(h, w, 1)

    ys = np.arange(h, dtype=np.float32)[:, None, None]
    xs = np.arange(w, dtype=np.float32)[None, :, None]
    dx = (xs - float(nx)) / max(12.0, 0.042 * w)
    # Lock-to-lock tonal flow + gentle diagonal wave highlight band
    lock_wave = 8.0 * np.sin(xs * 0.24 + np.sin(ys * 0.018) * 1.4)
    sheen = np.exp(-0.5 * (dx * dx)) * np.exp(-0.5 * ((ys % 260.0 - 110.0) / 55.0) ** 2) * 0.34
    # Center back crown highlights slightly darker at edges for 3D volumetric cylinder illusion
    edge_shade = np.clip(1.0 - 0.14 * np.clip(np.abs(dx) * 0.65, 0.0, 1.0), 0.80, 1.0)
    canvas = (base_col[None, None, :] + strands * 1.1 + lock_wave) * edge_shade
    canvas = canvas * (1.0 - sheen) + hi_col[None, None, :] * sheen
    return np.clip(canvas, 0, 255).astype(np.uint8)


def synthesize_back_view_from_gemma(
    img_bgr: np.ndarray,
    alpha_f32: np.ndarray,
    keypoints: list[dict],
    spec: dict,
) -> np.ndarray:
    """Synthesize a clean 180-degree back-view albedo driven by Gemma 4 Vision back_view_spec."""
    h, w = img_bgr.shape[:2]
    back = cv2.flip(img_bgr, 1)
    fg_f = np.clip(cv2.flip(alpha_f32.astype(np.float32), 1), 0.0, 1.0)

    if spec.get("subject_type") != "humanoid" or not keypoints:
        return back

    kp_map = {k["name"]: k for k in keypoints}
    nose = _kp_px(kp_map, "nose", w, h, flip_x=True)
    if not nose:
        return back
    nx, ny = nose

    l_ear = _kp_px(kp_map, "left_ear", w, h, flip_x=True)
    r_ear = _kp_px(kp_map, "right_ear", w, h, flip_x=True)
    l_sh = _kp_px(kp_map, "left_shoulder", w, h, flip_x=True)
    r_sh = _kp_px(kp_map, "right_shoulder", w, h, flip_x=True)
    l_hp = _kp_px(kp_map, "left_hip", w, h, flip_x=True)
    r_hp = _kp_px(kp_map, "right_hip", w, h, flip_x=True)
    l_kn = _kp_px(kp_map, "left_knee", w, h, flip_x=True)
    r_kn = _kp_px(kp_map, "right_knee", w, h, flip_x=True)
    l_ak = _kp_px(kp_map, "left_ankle", w, h, flip_x=True)
    r_ak = _kp_px(kp_map, "right_ankle", w, h, flip_x=True)

    ear_span = int(abs(r_ear[0] - l_ear[0])) if (l_ear and r_ear) else max(26, w // 8)
    sh_y = int(0.5 * (l_sh[1] + r_sh[1])) if (l_sh and r_sh) else min(h - 1, ny + int(0.11 * h))
    sh_cx = int(0.5 * (l_sh[0] + r_sh[0])) if (l_sh and r_sh) else nx
    sh_span = int(abs(r_sh[0] - l_sh[0])) if (l_sh and r_sh) else int(ear_span * 2.3)
    head_h = max(24, int(0.84 * max(16, sh_y - ny)))

    hip_y = int(0.5 * (l_hp[1] + r_hp[1])) if (l_hp and r_hp) else min(h - 1, sh_y + int(0.28 * h))
    hip_cx = int(0.5 * (l_hp[0] + r_hp[0])) if (l_hp and r_hp) else sh_cx
    torso_h = max(32, hip_y - sh_y)
    knee_y = int(0.5 * (l_kn[1] + r_kn[1])) if (l_kn and r_kn) else min(h - 1, hip_y + int(0.22 * h))
    ankle_y = int(0.5 * (l_ak[1] + r_ak[1])) if (l_ak and r_ak) else min(h - 1, knee_y + int(0.20 * h))

    # Region B (FIRST, under hair!): Erase V-neck skin & front chest pendant with clean shoulder fabric strips
    if spec.get("has_v_neck_or_collar_opening") or spec.get("has_chest_pendant_or_necklace"):
        col_y0 = max(0, ny + int(0.50 * head_h))
        col_y1 = min(h, sh_y + int(1.18 * head_h))
        half_c = max(16, int(sh_span * 0.28))
        back = _clone_inward_fabric(back, fg_f, col_y0, col_y1, sh_cx, half_c, max(20, int(sh_span * 0.36)))

    # Region D1: Detect anatomical waist belt band (above COCO hip keypoints) & erase crossed front belt tie cleanly
    waist_y = sh_y + int(0.62 * torso_h)
    belt_search_y0 = max(0, sh_y + int(0.45 * torso_h))
    belt_search_y1 = min(h, sh_y + int(0.82 * torso_h))
    if belt_search_y1 > belt_search_y0 + 12:
        band_g = cv2.cvtColor(back[belt_search_y0:belt_search_y1], cv2.COLOR_BGR2GRAY).astype(np.float32)
        inner_l = max(0, hip_cx - max(16, int(sh_span * 0.25)))
        inner_r = min(w, hip_cx + max(16, int(sh_span * 0.25)))
        row_lum = band_g[:, inner_l:inner_r].mean(axis=1)
        row_lum_sm = cv2.GaussianBlur(row_lum.reshape(-1, 1), (1, 15), 4.0).ravel()
        waist_y = belt_search_y0 + int(np.argmin(row_lum_sm))

    belt_y0 = max(0, waist_y - int(0.06 * torso_h))
    belt_y1 = min(h, waist_y + int(0.11 * torso_h))
    if spec.get("has_front_belt_knot"):
        mid_by = int(0.5 * (belt_y0 + belt_y1))
        wl = hip_cx
        while wl > 0 and fg_f[mid_by, wl] > 0.82:
            wl -= 1
        wr = hip_cx
        while wr < w - 1 and fg_f[mid_by, wr] > 0.82:
            wr += 1
        waist_w = max(24, wr - wl)
        back = _clone_inward_fabric(back, fg_f, belt_y0, belt_y1, hip_cx, max(16, int(waist_w * 0.30)), max(14, int(waist_w * 0.18)))

    # Region D2: Erase hanging front-only waist jade/tassel ornament strictly from belt bottom downward
    if spec.get("has_hanging_waist_tassel_or_ornament"):
        hem_safe_y = int(ankle_y - 0.36 * max(20, ankle_y - knee_y))
        sy0 = min(h - 24, belt_y1 + 2)
        sy1 = min(hem_safe_y - 24, knee_y - int(0.04 * torso_h))
        top_y1 = min(sy1, sy0 + max(48, int(0.56 * (sy1 - sy0))))
        if sy1 > sy0 + 48 and sh_span > 20 and l_hp and r_hp:
            gray_top = cv2.cvtColor(back[sy0:top_y1], cv2.COLOR_BGR2GRAY).astype(np.float32)
            hsv_top = cv2.cvtColor(back[sy0:top_y1], cv2.COLOR_BGR2HSV).astype(np.float32)
            lap_top = np.abs(cv2.Laplacian(gray_top, cv2.CV_32F, ksize=3))

            # Scan off-center hanging-ornament zones cleanly on both left & right sides (0.14..0.46 sh_span from hip_cx)
            mid_sy = int(0.5 * (sy0 + sy1))
            sw_l, sw_r = hip_cx, hip_cx
            while sw_l > 0 and fg_f[mid_sy, sw_l] > 0.80:
                sw_l -= 1
            while sw_r < w - 1 and fg_f[mid_sy, sw_r] > 0.80:
                sw_r += 1
            best_score = -1.0
            tx = int(hip_cx - 0.22 * sh_span)
            step_x = 6
            for cand_x in range(max(12, hip_cx - int(0.42 * sh_span)), min(w - 12, hip_cx + int(0.42 * sh_span)), step_x):
                if abs(cand_x - hip_cx) < max(14, int(0.14 * sh_span)):
                    continue
                ax0, ax1 = max(0, cand_x - 14), min(w, cand_x + 15)
                if ax0 < sw_l + 6 or ax1 > sw_r - 6:
                    continue
                fg_sub = fg_f[sy0:top_y1, ax0:ax1] > 0.72
                if int(fg_sub.sum()) < 40:
                    continue
                sat_m = float(hsv_top[:, ax0:ax1, 1][fg_sub].mean())
                lap_m = float(lap_top[:, ax0:ax1][fg_sub].mean())
                circ_sub = gray_top[:, max(0, cand_x - 22):min(w, cand_x + 23)].astype(np.uint8)
                circles = cv2.HoughCircles(circ_sub, cv2.HOUGH_GRADIENT, 1.2, 12, param1=90, param2=17, minRadius=6, maxRadius=22)
                n_circ = 0 if circles is None else len(circles[0])
                sc = 0.7 * sat_m + 5.0 * float(n_circ) + 0.35 * lap_m
                if sc > best_score:
                    best_score = sc
                    tx = cand_x

            tw = max(18, int(sh_span * 0.115))
            tx0, tx1 = max(0, tx - tw), min(w, tx + tw)

            clean_y0 = min(hem_safe_y - 60, sy1 + 10)
            clean_y1 = min(hem_safe_y, clean_y0 + max(80, int(0.55 * (sy1 - sy0))))
            if clean_y1 > clean_y0 + 32 and (tx1 - tx0) >= 6:
                clean_src = back[clean_y0:clean_y1, tx0:tx1]
                tiled = cv2.resize(clean_src, (tx1 - tx0, sy1 - sy0), interpolation=cv2.INTER_CUBIC)
                top_ref = np.median(back[max(0, sy0 - 4):sy0 + 2, tx0:tx1].astype(np.float32), axis=0, keepdims=True)
                src_top = np.median(tiled[:6].astype(np.float32), axis=0, keepdims=True)
                bot_ref = np.median(back[sy1 - 2:min(h, sy1 + 4), tx0:tx1].astype(np.float32), axis=0, keepdims=True)
                src_bot = np.median(tiled[-6:].astype(np.float32), axis=0, keepdims=True)
                t_v = np.linspace(0.0, 1.0, sy1 - sy0, dtype=np.float32)[:, None, None]
                gain = (top_ref - src_top) * (1.0 - t_v) + (bot_ref - src_bot) * t_v
                tiled_corr = np.clip(tiled.astype(np.float32) + gain * 0.65, 0, 255).astype(np.uint8)

                orn_mask = np.zeros((h, w), dtype=np.float32)
                cv2.ellipse(
                    orn_mask,
                    (tx, (sy0 + sy1) // 2),
                    (tw, max(16, int((sy1 - sy0) * 0.50))),
                    0, 0, 360, 0.99, -1,
                )
                orn_mask = cv2.GaussianBlur(orn_mask, (0, 0), sigmaX=max(4.0, tw * 0.30), sigmaY=max(4.0, (sy1 - sy0) * 0.08)) * fg_f
                patch_orn = back.copy()
                patch_orn[sy0:sy1, tx0:tx1] = tiled_corr
                back = _feather_blend(back, patch_orn, orn_mask)

    # Region A & C: Back-of-head crown hair + Gemma-guided back ponytail/hair drape down the spine
    base_col, hi_col = _sample_hair_palette(back, fg_f, nx, ny, ear_span, head_h)
    hair_canvas = _build_strand_canvas(h, w, base_col, hi_col, nx)

    # Cover mirrored face & neck cleanly
    head_mask = np.zeros((h, w), dtype=np.float32)
    cv2.ellipse(
        head_mask,
        (nx, ny + int(0.08 * head_h)),
        (max(12, int(ear_span * 0.52)), max(16, int(head_h * 0.64))),
        0, 0, 360, 1.0, -1,
    )
    head_mask = cv2.GaussianBlur(head_mask, (0, 0), sigmaX=max(4.0, ear_span * 0.10)) * fg_f
    back = _feather_blend(back, hair_canvas, head_mask)

    hair_style = spec.get("hair_style", "high_ponytail")
    if hair_style in ("high_ponytail", "long_loose", "mid_length"):
        len_map = {
            "neck": sh_y + int(0.05 * torso_h),
            "upper_back": sh_y + int(0.38 * torso_h),
            "mid_back": sh_y + int(0.68 * torso_h),
            "waist": hip_y - int(0.04 * torso_h),
            "hips": hip_y + int(0.24 * max(16, knee_y - hip_y)),
        }
        drape_y0 = max(0, ny - int(0.15 * head_h))
        drape_y1 = min(h - 2, len_map.get(spec.get("hair_length_to", "mid_back"), sh_y + int(0.65 * torso_h)))
        width_ratio = float(spec.get("hair_width_ratio", 0.22))
        max_half_w = max(14.0, sh_span * width_ratio * 1.15)
        if drape_y1 > drape_y0 + 16:
            rng = np.random.default_rng(77)
            col_tip_jitter = cv2.GaussianBlur(rng.uniform(-0.14, 0.10, (1, w)).astype(np.float32), (5, 1), 1.2).ravel()
            drape_mask = np.zeros((h, w), dtype=np.float32)
            span_h = float(drape_y1 - drape_y0)
            for yy in range(drape_y0, drape_y1):
                t = (yy - drape_y0) / span_h
                # High ponytail narrows slightly at nape then fans smoothly then tapers into wispy strands
                envelope = (0.78 + 0.36 * np.sin(np.pi * min(1.0, t * 1.08))) * (1.0 - 0.55 * (t ** 2.4))
                hw = max(6.0, max_half_w * envelope)
                sway = math.sin(t * 2.8) * (0.04 * sh_span)
                xs = np.arange(w, dtype=np.float32)
                dist = np.abs(xs - (nx + sway)) / hw
                row_alpha = np.clip(1.0 - (dist ** 2.6), 0.0, 1.0)
                # Bottom wispy strand feathering
                end_t = np.clip((1.0 - t + col_tip_jitter) / 0.22, 0.0, 1.0)
                drape_mask[yy] = row_alpha * end_t
            drape_mask = cv2.GaussianBlur(drape_mask, (0, 0), sigmaX=2.2) * fg_f

            # Soft cast shadow slightly outside/below hair on robe fabric
            shadow_mask = cv2.dilate(drape_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 15)))
            shadow_mask = cv2.GaussianBlur(shadow_mask, (0, 0), sigmaX=5.0) * (1.0 - drape_mask) * fg_f * 0.22
            back = np.clip(back.astype(np.float32) * (1.0 - shadow_mask[..., None]), 0, 255).astype(np.uint8)
            back = _feather_blend(back, hair_canvas, drape_mask)

    return back
