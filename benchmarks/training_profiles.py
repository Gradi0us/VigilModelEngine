"""Fit local cross-section regressors to procedural clothed-figure projections.

The examples are analytical orthographic projections of elliptical body/garment
sections and sleeve volumes. They are synthetic examples, not Blender renders
or real anthropometric measurements. All lengths are normalized by height.
"""
from pathlib import Path
import json
import math
import numpy as np

DEST = Path(__file__).resolve().parents[1] / "apps/web-studio/src/offline/analysis/profile.json"
LEVELS = [[.22,.25,.28], [.40,.43,.46], [.52,.55,.58], [.84,.87,.90]]
NAMES = ["shoulderWidth","waistWidth","hipWidth","hemWidth"]
# millimeter-scale clearances and 1.45-1.85 hem flare are drawn from
# .agents/skills/blender-character-modeling/references/anatomy-garments-pbr.md.
# The template parameters are procedural choices, not measured population data.
TEMPLATES = [
    ("under_robe", 0.004, 1.45, .026),
    ("outer_coat", 0.012, 1.55, .030),
    ("wide_sleeve", 0.014, 1.62, .048),
    ("long_panels", 0.008, 1.85, .036),
    ("wrap_dress", 0.010, 1.73, .032),
    ("held_out_wrap_coat", 0.011, 1.68, .041),
]


def generate(template, rng, samples=240):
    name, clearance, flare, sleeve = template
    features, labels = [], []
    for _ in range(samples):
        stature = rng.uniform(1.47,1.98)
        scale = rng.uniform(.88,1.12)
        shoulder = rng.uniform(.195,.252)*scale
        waist = rng.uniform(.13,.181)*scale
        hip = rng.uniform(.166,.216)*scale
        hem = hip*rng.uniform(flare-.085,flare+.085)
        yaw = math.radians(rng.uniform(-12,12))
        lean = rng.uniform(-.055,.055)
        spread = rng.uniform(-.025,.115)
        arm_radius = sleeve*rng.uniform(.79,1.19)
        clearance_ratio = (clearance+rng.uniform(.002,.008))*2/stature
        rings = [.15,.20,.25,.33,.43,.55,.70,.87,.95]
        widths = [shoulder*.4,shoulder*.79,shoulder,shoulder*.89,waist,hip,.52*(hip+hem),hem,hem*.97]
        row_features=[]
        # All rings project onto a horizontal scanline. Distinct projected
        # intervals retain the air gap when an arm lifts away from the torso.
        for levels in LEVELS:
            f = []
            for y in levels:
                base = np.interp(y,rings,widths)
                garment = base + clearance_ratio * max(0, 1-max(0,(y-.56)/.2))
                r = garment*.5 * math.hypot(math.cos(yaw), .69*math.sin(yaw))
                center=lean*(y-.42)
                segments=[(center-r,center+r)]
                if .22<y<.576:
                    t=(y-.22)/.356
                    ax=shoulder*.47+(spread+.013)*t
                    for side in [-1,1]:
                        x=center+side*ax
                        segments.append((x-arm_radius,x+arm_radius))
                segments.sort()
                merged=[]
                for a,b in segments:
                    if merged and a<=merged[-1][1]: merged[-1][1]=max(merged[-1][1],b)
                    else: merged.append([a,b])
                lower,upper=merged[0][0],merged[-1][1]
                middle=next(b-a for a,b in merged if a<=center<=b)
                f.extend([upper-lower+rng.normal(0,.002),middle+rng.normal(0,.0015)])
            row_features.append(f)
        features.append(row_features)
        labels.append([shoulder,waist,hip,hem])
    return np.array(features),np.array(labels)


def main():
    rows=[generate(t,np.random.default_rng(3810+i)) for i,t in enumerate(TEMPLATES)]
    x,y=(np.concatenate(items) for items in zip(*rows[:-1]))
    test_x,test_y=rows[-1]
    outputs=[]
    for i,name in enumerate(NAMES):
        xi=x[:,i,:]
        center=xi.mean(0)
        scale=np.maximum(xi.std(0),.01)
        design=(xi-center)/scale
        # Ridge regression in standardized feature space, one local model
        # per region so lifting an arm cannot alter a distant hem estimate.
        coef=np.linalg.solve(design.T@design+np.eye(design.shape[1])*8,design.T@(y[:,i]-y[:,i].mean()))
        weights=coef/scale
        bias=float(y[:,i].mean()-weights@center)
        pred=test_x[:,i,:]@weights+bias
        mae=float(np.mean(abs(pred-test_y[:,i])))
        outputs.append(dict(name=name,levels=LEVELS[i],weights=weights.round(8).tolist(),bias=round(bias,8),
                            min=np.percentile(xi,1,axis=0).round(5).tolist(),max=np.percentile(xi,99,axis=0).round(5).tolist(),
                            heldOutMae=round(mae,5)))
        print(f"{name}: held-out MAE = {mae:.5f} x height ({1000*mae*1.8:.1f} mm at 1.8 m)")
    text=json.dumps(dict(version="elliptical-sections-v1",trainCount=len(x),testCount=len(test_x),
                         heldOutTemplate=TEMPLATES[-1][0],models=outputs),indent=2)+"\n"
    DEST.write_text(text,encoding="utf-8")


if __name__=="__main__":
    main()
