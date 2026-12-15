"""Run after vigil_hq.py. Keep all private models and portraits local."""
import json
from pathlib import Path
import shutil
import struct

dist = Path("apps/web-studio/dist")
root = Path("services/engine-api/workspace/exports/v6.4")
html = (dist/"hq.html").read_text(encoding="utf8")
for mode, title in [("dual","V6.4 · Dual Large"),("v3","V6.4 · Mono Large")]:
    for name in ["player","original"]:
        d = root/mode/name
        meta = json.loads((d/"meta.json").read_text(encoding="utf8"))
        assert meta["grip"]["passed"] and meta["triangles"] == 400000
        with (d/"model.glb").open("rb") as stream:
            stream.seek(12)
            length = struct.unpack("<I",stream.read(4))[0]
            stream.seek(20)
            glb = json.loads(stream.read(length))
        trial = next(n["extras"]["depthTrial"] for n in glb["nodes"] if "depthTrial" in n.get("extras",{}))
        assert 0 < trial["peakMm"] <= 2.701
        print(mode,name,trial)
        shutil.copyfile(d/"model.glb",dist/f"depth-{mode}-{name}.glb")
    page = html.replace("V6.3","V6.3 HQ").replace("Desktop HQ",title)
    page = page.replace("'hq-':'base-'",f"'depth-{mode}-':'hq-'")
    page = page.replace("'/hq-'+id+'.glb'",f"'/depth-{mode}-'+id+'.glb'").replace("Vigil-6.3-",f"Vigil-6.4-{mode}-")
    page = page.replace("VIGIL / 6.3","VIGIL / 6.4")
    (dist/f"depth-{mode}.html").write_text(page,encoding="utf8")
