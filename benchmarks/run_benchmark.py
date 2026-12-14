"""Automated Multi-Sample Benchmark Runner for Vigil Model Engine."""
from __future__ import annotations

import argparse
import base64
import json
import subprocess
import time
import urllib.request
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SAMPLES_DIR = ROOT / "benchmarks" / "samples"
OUT_DIR = ROOT / "screenshots" / "benchmark_v4"
API_BASE = "http://127.0.0.1:8787"
STUDIO_CAPTURE = ROOT / "benchmarks" / "capture_benchmark_3d.mjs"
OUTPUTS_ROOT = ROOT / "services" / "engine-api" / "workspace" / "outputs"
JOBS_ROOT = ROOT / "services" / "engine-api" / "workspace" / "jobs"


def _fit_panel(img: np.ndarray, target_h: int = 384, target_w: int = 240, label: str = "") -> np.ndarray:
    if img is None:
        panel = np.full((target_h, target_w, 3), 24, dtype=np.uint8)
    else:
        h, w = img.shape[:2]
        sc = min(target_w / max(1, w), target_h / max(1, h))
        nw, nh = max(1, int(round(w * sc))), max(1, int(round(h * sc)))
        rs = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA)
        panel = np.full((target_h, target_w, 3), 20, dtype=np.uint8)
        ox, oy = (target_w - nw) // 2, (target_h - nh) // 2
        panel[oy : oy + nh, ox : ox + nw] = rs
    if label:
        cv2.rectangle(panel, (0, 0), (target_w, 24), (11, 13, 15), -1)
        cv2.putText(panel, label, (8, 17), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (61, 194, 174), 1, cv2.LINE_AA)
    return panel


def submit_and_wait(sample: dict, timeout_s: int = 720, existing_job_id: str | None = None) -> dict:
    model_name = f"Bench_{sample['id']}"
    t0 = time.time()
    if existing_job_id:
        jid = existing_job_id
        print(f"[{sample['id']}] attached existing jobId={jid}...", flush=True)
    else:
        img_path = SAMPLES_DIR / sample["file"]
        if not img_path.is_file():
            raise FileNotFoundError(f"Missing sample image: {img_path}")
        b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
        mime = "image/png" if img_path.suffix.lower() == ".png" else "image/jpeg"

        payload = json.dumps({
            "name": model_name,
            "backend": "local-blender-cv",
            "rigTier": sample.get("rigTier", "ultra-539"),
            "polyBudget": 60000,
            "textureResolution": 1536,
            "enableAutoPartRefine": True,
            "imageDataUrl": f"data:{mime};base64,{b64}",
        }).encode("utf-8")

        req = urllib.request.Request(f"{API_BASE}/api/generate", data=payload, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:
            jid = json.loads(r.read().decode("utf-8"))["jobId"]
        print(f"[{sample['id']}] queued jobId={jid}...", flush=True)

    st = {}
    deadline = t0 + timeout_s
    while time.time() < deadline:
        with urllib.request.urlopen(f"{API_BASE}/api/jobs/{jid}", timeout=10) as r:
            st = json.loads(r.read().decode("utf-8"))
        if st.get("status") in ("completed", "failed"):
            break
        time.sleep(3)

    elapsed = round(time.time() - t0, 1)
    if st.get("status") != "completed":
        return {"id": sample["id"], "jobId": jid, "status": "failed", "elapsedSec": elapsed, "error": st.get("error")}

    res = st.get("resultModel") or {}
    out_dir = OUTPUTS_ROOT / jid
    work_dir = JOBS_ROOT / jid / "sandbox" / "work"
    umeta = json.loads((work_dir / "universal_meta.json").read_text(encoding="utf-8")) if (work_dir / "universal_meta.json").is_file() else {}
    back_spec = json.loads((out_dir / "back_view_spec.json").read_text(encoding="utf-8")) if (out_dir / "back_view_spec.json").is_file() else {}

    # Compose 4-panel CV inspection sheet: Input | Matte | Gemma Back | Normal Map
    ref_im = cv2.imread(str(out_dir / "reference.jpg"))
    mask_im = cv2.imread(str(out_dir / "mask_fg.png"))
    back_im = cv2.imread(str(out_dir / "albedo_back.png"))
    norm_im = cv2.imread(str(out_dir / "normal_front.png"))
    audit_row = np.hstack([
        _fit_panel(ref_im, 384, 220, f"{sample['id']}: INPUT"),
        _fit_panel(mask_im, 384, 220, "MATTE"),
        _fit_panel(back_im, 384, 220, "AI BACK"),
        _fit_panel(norm_im, 384, 220, "NORMALS"),
    ])
    cv2.imwrite(str(OUT_DIR / f"{sample['id']}_audit.png"), audit_row)

    cmp_src = out_dir / "part_refine_compare.png"
    if cmp_src.is_file():
        cv2.imwrite(str(OUT_DIR / f"{sample['id']}_part_compare.png"), cv2.imread(str(cmp_src)))

    part_ref = res.get("partRefinement") or {}
    return {
        "id": sample["id"],
        "label": sample["label"],
        "modelName": model_name,
        "jobId": jid,
        "status": "completed",
        "elapsedSec": elapsed,
        "triangles": res.get("triangles", 0),
        "vertices": res.get("vertices", 0),
        "boneCount": res.get("boneCount", 0),
        "morphCount": res.get("morphCount", 0),
        "expectedHumanoid": sample.get("expectedHumanoid"),
        "actualHumanoid": umeta.get("isHumanoid"),
        "expectedRichBg": sample.get("expectedRichBg"),
        "actualRichBg": umeta.get("hasRichBackground"),
        "handsDetected": (res.get("qaMetrics") or {}).get("handsDetected", 0),
        "faceLaplacian": (res.get("qaMetrics") or {}).get("faceLaplacian", 0),
        "backGenerator": back_spec.get("generator"),
        "backSubjectType": back_spec.get("subject_type"),
        "backHair": f"{back_spec.get('hair_style')}->{back_spec.get('hair_length_to')}",
        "avgSharpnessGainPct": part_ref.get("avgSharpnessGainPct", 0.0),
        "regeneratedParts": part_ref.get("regeneratedCount", 0),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", default=None, help="Optional sample ids to run")
    ap.add_argument("--attach", nargs="*", default=[], help="Reuse existing id=jobId pairs instead of re-queueing")
    args = ap.parse_args()

    attach_map = {}
    for pair in args.attach:
        if "=" in pair:
            k, v = pair.split("=", 1)
            attach_map[k.strip()] = v.strip()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    samples = json.loads((SAMPLES_DIR / "manifest.json").read_text(encoding="utf-8"))
    if args.only:
        samples = [s for s in samples if s["id"] in set(args.only)]

    with urllib.request.urlopen(f"{API_BASE}/api/health", timeout=10) as r:
        health = json.loads(r.read().decode("utf-8"))
    print("API_HEALTH:", json.dumps({k: health.get(k) for k in ("ok", "birefnetAvailable", "gfpganAvailable", "partAiRefineAvailable", "gemma4VisionAvailable")}))

    records = []
    for sample in samples:
        rec = submit_and_wait(sample, existing_job_id=attach_map.get(sample["id"]))
        records.append(rec)
        print(
            f"  => {rec['id']}: status={rec['status']} time={rec['elapsedSec']}s "
            f"human={rec.get('actualHumanoid')} rich_bg={rec.get('actualRichBg')} hands={rec.get('handsDetected')} "
            f"gain=+{rec.get('avgSharpnessGainPct')}% back={rec.get('backSubjectType')}/{rec.get('backHair')}",
            flush=True,
        )

    ok_recs = [r for r in records if r["status"] == "completed"]
    if ok_recs and STUDIO_CAPTURE.is_file():
        spec_file = OUT_DIR / "_models_to_capture.json"
        spec_file.write_text(json.dumps(ok_recs, indent=2), encoding="utf-8")
        proc = subprocess.run(["node", str(STUDIO_CAPTURE), str(OUT_DIR), str(spec_file)], capture_output=True, text=True, timeout=360)
        print(proc.stdout)
        if proc.returncode != 0:
            print("CAPTURE_STDERR:", proc.stderr)
        pw_res_p = OUT_DIR / "_playwright_results.json"
        pw_map = {x["id"]: x.get("glErrors", []) for x in json.loads(pw_res_p.read_text(encoding="utf-8"))} if pw_res_p.is_file() else {}
        for r in ok_recs:
            r["glErrors"] = pw_map.get(r["id"], [])
            # Stitch 3D Front | Back | 3Q strip
            p_f = cv2.imread(str(OUT_DIR / "_tmp_3d" / f"{r['id']}_front.png"))
            p_b = cv2.imread(str(OUT_DIR / "_tmp_3d" / f"{r['id']}_back.png"))
            p_3q = cv2.imread(str(OUT_DIR / "_tmp_3d" / f"{r['id']}_3q.png"))
            strip_3d = np.hstack([
                _fit_panel(p_f, 384, 290, f"{r['id']}: 3D FRONT"),
                _fit_panel(p_b, 384, 290, "3D BACK 180"),
                _fit_panel(p_3q, 384, 290, "3D 3/4"),
            ])
            cv2.imwrite(str(OUT_DIR / f"{r['id']}_3d.png"), strip_3d)

    # Assemble single master contact sheet across all completed audit + 3D strips
    rows = []
    for r in ok_recs:
        a_im = cv2.imread(str(OUT_DIR / f"{r['id']}_audit.png"))
        d_im = cv2.imread(str(OUT_DIR / f"{r['id']}_3d.png"))
        if a_im is not None and d_im is not None:
            rows.append(np.hstack([a_im, d_im]))
    if rows:
        cv2.imwrite(str(OUT_DIR / "master_contact_sheet.png"), np.vstack(rows))

    # Merge with existing benchmark_results.json if --only partial re-run
    out_json = OUT_DIR / "benchmark_results.json"
    if args.only and out_json.is_file():
        prev = {r["id"]: r for r in json.loads(out_json.read_text(encoding="utf-8"))}
        for r in records:
            prev[r["id"]] = r
        final_records = list(prev.values())
    else:
        final_records = records
    out_json.write_text(json.dumps(final_records, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"BENCHMARK_DONE: {len(ok_recs)}/{len(records)} completed -> {out_json}")


if __name__ == "__main__":
    main()
