"""Quantitative 1:1 Visual Diff Gate comparing v2 Three.js renders vs reference sheet using YOLO26-Seg & OpenCV."""
import json
from pathlib import Path

import cv2
import numpy as np
from ultralytics import YOLO

HERE = Path(__file__).resolve().parent
SHOWCASE = HERE.parent
SHOTS = SHOWCASE / "screenshots"
WEIGHTS_SEG = HERE / "weights" / "yolo26m-seg.pt"


def segment_person(img_bgr, yolo_seg):
    h, w = img_bgr.shape[:2]
    corners = np.concatenate(
        [
            img_bgr[:20, :20].reshape(-1, 3),
            img_bgr[:20, -20:].reshape(-1, 3),
            img_bgr[-20:, :20].reshape(-1, 3),
            img_bgr[-20:, -20:].reshape(-1, 3),
        ],
        axis=0,
    )
    bg = np.median(corners, axis=0).astype(np.float32)
    dist = np.linalg.norm(img_bgr.astype(np.float32) - bg[None, None, :], axis=2)
    bg_mask = (dist > 14.0).astype(np.uint8)

    res = yolo_seg.predict(img_bgr, classes=[0], conf=0.20, verbose=False)[0]
    yolo_mask = np.zeros((h, w), dtype=np.uint8)
    if res.masks is not None and len(res.masks.data) > 0:
        areas = [float(m.sum()) for m in res.masks.data]
        best_m = res.masks.data[int(np.argmax(areas))].cpu().numpy()
        yolo_mask = (cv2.resize(best_m, (w, h), interpolation=cv2.INTER_LINEAR) > 0.35).astype(np.uint8)

    comb = np.where((bg_mask > 0) | ((yolo_mask > 0) & (dist > 5.0)), 1, 0).astype(np.uint8)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    comb = cv2.morphologyEx(comb, cv2.MORPH_CLOSE, kernel)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(comb)
    if n > 1:
        best = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        comb = (labels == best).astype(np.uint8)
    return comb


def extract_crop_and_metrics(img_bgr, mask):
    ys, xs = np.where(mask > 0)
    y0, y1, x0, x1 = int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())
    ch = max(1, y1 - y0 + 1)
    cw = max(1, x1 - x0 + 1)
    prof = {}
    for frac, name in [(0.09, "head"), (0.215, "shoulder"), (0.375, "waist"), (0.65, "mid_skirt"), (0.86, "hem")]:
        row = mask[min(y1, int(y0 + frac * ch)), x0 : x1 + 1]
        rx = np.where(row > 0)[0]
        prof[name] = round(float(rx.max() - rx.min()) / ch, 3) if len(rx) else 0.0

    # Pad crop symmetrically onto fixed 240x520 aspect-preserving canvas centered horizontally
    can_h, can_w = 520, 240
    scale = (can_h - 20) / ch
    nw, nh = min(can_w - 8, max(1, int(round(cw * scale)))), min(can_h - 20, max(1, int(round(ch * scale))))
    crop_img = cv2.resize(img_bgr[y0 : y1 + 1, x0 : x1 + 1], (nw, nh), interpolation=cv2.INTER_AREA)
    crop_msk = cv2.resize(mask[y0 : y1 + 1, x0 : x1 + 1], (nw, nh), interpolation=cv2.INTER_NEAREST)

    bg_col = np.median(img_bgr[:12, :12], axis=(0, 1)).astype(np.uint8)
    img_canvas = np.full((can_h, can_w, 3), bg_col, dtype=np.uint8)
    msk_canvas = np.zeros((can_h, can_w), dtype=np.uint8)
    ox = (can_w - nw) // 2
    oy = 10
    img_canvas[oy : oy + nh, ox : ox + nw] = crop_img
    msk_canvas[oy : oy + nh, ox : ox + nw] = crop_msk
    return {"aspect": round(cw / ch, 3), "prof": prof, "img": img_canvas, "mask": msk_canvas}


def make_diff_overlay(ref_m, ren_m):
    h, w = ref_m.shape
    out = np.full((h, w, 3), 30, dtype=np.uint8)
    match = (ref_m > 0) & (ren_m > 0)
    extra = (ref_m == 0) & (ren_m > 0)
    miss = (ref_m > 0) & (ren_m == 0)
    out[match] = [70, 200, 110]   # Green = exact silhouette overlap
    out[extra] = [60, 70, 230]    # Red = extra geometry in render
    out[miss] = [230, 140, 50]    # Blue = missing relative to reference
    iou = float(match.sum()) / max(1.0, float(np.logical_or(ref_m > 0, ren_m > 0).sum()))
    return out, round(iou, 3)


def main():
    yolo_seg = YOLO(str(WEIGHTS_SEG))

    ref_front = cv2.imread(str(HERE / "sr_front.png"))
    ref_back = cv2.imread(str(HERE / "sr_back.png"))
    ref_3q = cv2.imread(str(HERE / "panel_3q.png"))
    ref_face = cv2.imread(str(HERE / "sr_face.png"))

    v2_front = cv2.imread(str(SHOTS / "02_front.png"))[78:895, 335:1125]
    v2_back = cv2.imread(str(SHOTS / "03_back.png"))[78:895, 335:1125]
    v2_3q = cv2.imread(str(SHOTS / "01_hero_3q.png"))[78:895, 335:1125]
    v2_face = cv2.imread(str(SHOTS / "04_face_closeup.png"))[85:860, 380:1060]

    pairs = [
        ("FRONT", ref_front, v2_front),
        ("BACK", ref_back, v2_back),
        ("HERO_3Q", ref_3q, v2_3q),
    ]

    rows_viz = []
    report = {}
    for label, r_img, v_img in pairs:
        rm = segment_person(r_img, yolo_seg)
        vm = segment_person(v_img, yolo_seg)
        rd = extract_crop_and_metrics(r_img, rm)
        vd = extract_crop_and_metrics(v_img, vm)
        diff_vis, iou = make_diff_overlay(rd["mask"], vd["mask"])
        report[label] = {"iou": iou, "ref": rd["prof"], "v2": vd["prof"], "ref_aspect": rd["aspect"], "v2_aspect": vd["aspect"]}
        print(f"{label:8s} | IoU={iou:.3f} | Ref={rd['prof']} | v2={vd['prof']}")

        strip = np.concatenate([rd["img"], vd["img"], diff_vis], axis=1)
        cv2.putText(strip, f"{label} IoU={iou:.3f}", (10, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.72, (255, 255, 255), 2)
        rows_viz.append(strip)

    # Face detail & side-by-side comparison row
    f_h, f_w = 360, 360
    r_face_rs = cv2.resize(ref_face, (f_w, f_h), interpolation=cv2.INTER_AREA)
    v_face_rs = cv2.resize(v2_face, (f_w, f_h), interpolation=cv2.INTER_AREA)
    lap_ref = round(float(cv2.Laplacian(cv2.cvtColor(r_face_rs, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var()), 1)
    lap_v2 = round(float(cv2.Laplacian(cv2.cvtColor(v_face_rs, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var()), 1)
    report["FACE_LAPLACIAN"] = {"ref": lap_ref, "v2": lap_v2}
    print(f"FACE_DETAIL_LAPLACIAN | Ref={lap_ref} | v2={lap_v2}")

    face_row = np.concatenate([r_face_rs, v_face_rs], axis=1)
    cv2.putText(face_row, f"FACE Ref ({lap_ref}) vs v2 ({lap_v2})", (10, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)

    # Pad face_row to match 3*240 = 720px width
    top_stack = np.concatenate(rows_viz, axis=0)  # (1560, 720, 3)
    face_pad = cv2.resize(face_row, (720, 360))
    full_sheet = np.concatenate([top_stack, face_pad], axis=0)
    cv2.imwrite(str(HERE / "comparison_v2_vs_ref.png"), full_sheet)
    with open(HERE / "diff_gate_report.json", "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print("DIFF_GATE_SAVED:", HERE / "comparison_v2_vs_ref.png")


if __name__ == "__main__":
    main()
