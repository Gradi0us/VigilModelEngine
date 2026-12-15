"""bench659: offline validator old vs new. Image metrics are PROXIES, not ground truth.
Usage: python bench659.py OLD_ROOT NEW_ROOT
meta.json keys used: digest, triangles,
observed[{covered,restored,verified}] (new only), completion."""
import hashlib, json, struct, sys
from pathlib import Path
import cv2, numpy as np

FILES = ["model.glb", "meta.json", "input.png", "gemma.json", "0.png", "90.png", "180.png", "270.png"]
VIEWS = ["0", "90", "180", "270"]
ALPHA = 200  # "high alpha" threshold
errors = []

def fail(msg): errors.append(msg); print("FAIL", msg)

def cases(root):
    ds = sorted(d for d in Path(root).iterdir() if d.is_dir())
    if len(ds) not in (1, 4): fail(f"{root}: expected 1 or 4 case dirs, got {len(ds)}")
    return {d.name: d for d in ds}

def glb(path):
    b = path.read_bytes()
    if b[:4] != b"glTF": raise ValueError("not GLB")
    n, kind = struct.unpack_from("<II", b, 12)
    if kind != 0x4E4F534A: raise ValueError("first chunk not JSON")
    g = json.loads(b[20:20 + n]); acc = g.get("accessors", [])
    tris, arms = 0, []
    for m in g.get("meshes", []):
        for p in m.get("primitives", []):
            if p.get("mode", 4) != 4: continue
            i = p.get("indices", p["attributes"]["POSITION"])
            tris += acc[i]["count"] // 3
    arms = [node["name"] for node in g["nodes"] if "mesh" in node and node.get("name","").startswith("body_forearm_")]
    return tris, arms

def rgba(path):
    im = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if im is None or im.ndim != 3 or im.shape[2] != 4: raise ValueError(f"{path.name}: not RGBA")
    return im

def check(case, d, is_new):
    for f in FILES:
        if not (d / f).is_file(): fail(f"{case}/{d.parent.name}: missing {f}"); return None
    try:
        meta = json.loads((d / "meta.json").read_text("utf-8")); profile = json.loads((d / "gemma.json").read_text("utf-8"))
        tris, arms = glb(d / "model.glb"); ims = {v: rgba(d / f"{v}.png") for v in VIEWS}
    except Exception as e: fail(f"{case}: invalid output: {e}"); return None
    dig = hashlib.sha256((d / "input.png").read_bytes()).hexdigest()
    if meta.get("digest") != dig or profile.get("sha256") != dig: fail(f"{case}: digest mismatch meta vs input.png")
    if tris != 400000 or tris != meta.get("triangles"):
        fail(f"{case}: triangles {tris} != expected {meta.get('triangles')}")
    if len({im.shape for im in ims.values()}) != 1: fail(f"{case}: view sizes differ")
    if any((im[..., 3] > ALPHA).sum() == 0 for im in ims.values()): fail(f"{case}: empty view")
    print(f"  {d.parent.name}: tris={tris} arm_meshes={arms or 'none'}")
    if is_new:
        if not any(z.get("seam",{}).get("model") in {"LaMa","MI-GAN"} for _,z in meta.get("completion",[])):
            fail(f"{case}: no offline seam restoration recorded")
        obs = meta.get("observed")
        if not isinstance(obs, list) or not obs: fail(f"{case}: meta.observed missing/empty"); obs = []
        bad = [o for o in obs if not isinstance(o, dict) or not {"covered", "restored", "verified"} <= o.keys()]
        if bad: fail(f"{case}: malformed observed entries {len(bad)}")
        unver = [o for o in obs if isinstance(o, dict) and o.get("verified") is not True]
        if unver: fail(f"{case}: {len(unver)} unverified guard(s)")
        cov = sum(int(o.get("covered",0)) for o in obs if isinstance(o, dict))
        res = sum(int(o.get("restored",0)) for o in obs if isinstance(o, dict))
        print(f"  guards n={len(obs)} covered={cov} restored={res} verified={len(obs) - len(unver)}")
        print(f"  seam/completion: {[z['seam']['model'] for _,z in meta.get('completion',[]) if 'seam' in z]}")
    return dig, ims

def front_diff(a, b):
    if a.shape != b.shape: return None
    m = (a[..., 3] > ALPHA) & (b[..., 3] > ALPHA)
    if not m.any(): return None
    return float(np.abs(a[..., :3].astype(np.float32) - b[..., :3])[m].mean() / 255)

def hip_seam(im):
    m = im[..., 3] > ALPHA; ys, xs = np.nonzero(m)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max(); h = y1 - y0 + 1
    rows = range(y0 + int(0.40 * h), y0 + int(0.65 * h))  # assumed hip band of bbox
    g = cv2.cvtColor(im[..., :3], cv2.COLOR_BGR2GRAY).astype(np.float32)
    mean = np.array([g[r, x0:x1 + 1][m[r, x0:x1 + 1]].mean() if m[r, x0:x1 + 1].any() else np.nan for r in rows])
    j = np.abs(np.diff(mean)); j = j[~np.isnan(j)]
    if j.size == 0: return None
    med = np.median(j); mad = np.median(np.abs(j - med)) + 1e-6
    return {"max_jump": round(float(j.max()) / 255, 4), "jump_rows_per_h": round(float((j > med + 6 * mad).sum()) / h, 4)}

def main(old, new):
    o, n = cases(old), cases(new)
    if o.keys() != n.keys(): fail(f"case names differ: {sorted(o)} vs {sorted(n)}")
    for c in sorted(o.keys() & n.keys()):
        print(f"[{c}]"); ro, rn = check(c, o[c], False), check(c, n[c], True)
        if not ro or not rn: continue
        if ro[0] != rn[0]: fail(f"{c}: input.png digest differs old vs new")
        print(f"  PROXY front_rgb_mae(old,new)={front_diff(ro[1]['0'], rn[1]['0'])}")
        print(f"  PROXY back_hip_seam old={hip_seam(ro[1]['180'])} new={hip_seam(rn[1]['180'])}")
    print("RESULT", "FAIL" if errors else "PASS", f"({len(errors)} errors)"); return 1 if errors else 0

if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    sys.exit(main(sys.argv[1], sys.argv[2]))
