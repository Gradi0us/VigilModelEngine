from pathlib import Path
import hashlib
import json
import os
import subprocess
import time
import tempfile
import cv2
import numpy as np
from gemma_backview import find_gemma4_vision_assets, _extract_json_block

CHOICES = {
    "hair": ("bun", "loose", "ponytail", "short"),
    "headpiece": ("pin", "crown", "both", "none"),
    "necklace": ("round", "drop", "none"),
    "sleeves": ("puffed", "straight", "flared"),
    "cuffs": ("wrapped", "plain", "none"),
    "belt": ("knotted", "buckle", "plain"),
    "hanging": ("viewer_right", "viewer_left", "both", "none"),
    "skirt": ("pleated", "smooth", "trousers"),
    "embroidery": ("floral", "cloud", "geometric", "none"),
    "trim": ("sage", "gold", "silver", "red", "black", "blue", "white"),
}
PROMPT = (
    "Inspect the actual costume in this photo from top to bottom. "
    "Classify the hairstyle, headpiece, chest pendant, sleeves, cuffs, belt, "
    "hanging waist ornaments (screen side), lower garment (trousers for separate pant legs), fabric motif and border colour. "
    "Return one flat JSON object. Pick one literal value per field from these options. "
    "Do not copy lists or add prose. " + json.dumps(CHOICES)
)


REGIONAL = {
    'fabric':('satin','matte','leather','metal'),
    'frontLayers':('single','overlap','double'),
    'edge':('bound','plain','embroidered'),
    'folds':('soft','pleats','smooth'),
    'hemEdge':('plain','border','pattern'),
    'leftPose':('relaxed','spread','curled','hidden'),
    'rightPose':('relaxed','spread','curled','hidden'),
    'leftCover':('skin','glove','hidden'),
    'rightCover':('skin','glove','hidden'),
    'shoe':('tallBoot','ankleBoot','slipper','hidden'),
    'toe':('round','pointed','square')
}

DIGITS = ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky')
for side in ('left', 'right'):
    REGIONAL[side+'Ear'] = ('visible', 'covered', 'unknown')
    for digit in DIGITS:
        REGIONAL[side+digit] = ('extended', 'bent', 'hidden', 'unknown')
REGIONAL['neck'] = ('skin', 'covered', 'unknown')
for part in ('inner', 'outer', 'collar', 'buttons', 'belt', 'trousers', 'shoes', 'accessories'):
    REGIONAL[part+'Material'] = ('cloth','satin','leather','metal','stone','plastic','hidden','unknown')

# Horizontal offsets are relative to the fitted head axis, in units of body height.
REGIONS=[
 ('outline',.1,.94,-.29,.29,'silhouette','straight tapered flared'),
 ('ratio',.02,.98,-.3,.3,'build','slim medium broad'),
 ('portrait',.01,.16,-.071,.071,'faceForm','oval round angular'),
 ('eyeLeft',.04,.11,-.052,.003,'eyeLeft','open closed narrow'),
 ('eyeRight',.04,.11,-.003,.052,'eyeRight','open closed narrow'),
 ('nose',.065,.127,-.024,.024,'bridge','low medium high'),
 ('mouth',.083,.143,-.034,.034,'mouth','closed open smile'),
 ('chin',.096,.164,-.049,.049,'jaw','soft angular pointed'),
 ('roots',0,.103,-.079,.079,'hairline','swept fringe parted'),
 ('sideHair',.02,.218,-.112,.112,'locks','smooth wavy curly'),
 ('backHair',.065,.43,-.163,.163,'fall','short loose tied'),
 ('neck',.11,.21,-.073,.073,'neckline','high open crossed'),
 ('shoulders',.128,.258,-.225,.225,'shoulderShape','soft square padded'),
 ('sleeveLeft',.16,.48,-.26,-.065,'leftGather','smooth light dense'),
 ('sleeveRight',.16,.48,.065,.26,'rightGather','smooth light dense'),
 ('inner',.3,.9,-.082,.082,'innerDrape','flat vertical diagonal'),
 ('outer',.32,.955,-.25,.25,'outerDrape','flat vertical diagonal'),
 ('ornaments',.12,.56,-.14,.14,'ornament','cord metal stone none')]
REGIONAL.update({key:tuple(options.split())+('unknown',) for _,_,_,_,_,key,options in REGIONS})
from local_vision import session

RELATION_FIELDS = {
    "closure": ("wrap","open","closed","unknown"),
    "waistTie": ("knot","buckle","none","unknown"),
    "pendantSide": ("left","right","both","none","unknown"),
    "sleeveBalance": ("left_long","right_long","even","unknown"),
}


def infer_relations(frame):
    """Resolve overlaps in context and recheck small waist ornaments separately."""
    h,w=frame.shape[:2]
    with tempfile.TemporaryDirectory() as tmp:
        def crop(label,lo,hi,fields,prompt):
            region=frame[int(lo*h):int(hi*h)]
            scale=min(2.,672/max(region.shape[:2]))
            target=Path(tmp)/(label+'.png')
            cv2.imwrite(str(target),cv2.resize(region,None,fx=scale,fy=scale,interpolation=cv2.INTER_CUBIC))
            try:
                return infer(target,fields,prompt)
            except (RuntimeError,subprocess.TimeoutExpired,ValueError):
                return {key:"unknown" for key in fields}
        context=crop('layers',.1,.74,['closure','sleeveBalance'],
            'Inspect the visible outfit. Crossing lapels indicate wrap, exposed inner shirt between separated fronts indicates open. '
            'Compare sleeve ends relative to elbows and wrists, including hanging cloth. left_long means longer on image LEFT, right_long image RIGHT. Ignore hair. Use unknown if obscured.')
        waist=crop('waist',.27,.64,['waistTie','pendantSide'],
            'Check the waist belt and hanging ornaments below it. Distinguish tied cords from a rigid buckle. '
            'Count only hard pendants suspended below the belt, not ribbons, folds, embroidery or the necklace. '
            'Use screen coordinates, left means image LEFT. Use none if absent and unknown when ambiguous.')
    return {**context,**waist}


def infer(image: Path, fields, description):
    cli, model, projector = find_gemma4_vision_assets()
    if not (cli and model and projector):
        raise RuntimeError("Missing local Gemma Vision weights or llama-mtmd-cli")
    choices = {k:(CHOICES|REGIONAL|RELATION_FIELDS)[k] for k in fields}
    schema = {"type":"object","properties":{key:{"enum":list(options)} for key,options in choices.items()},
              "required":list(choices), "additionalProperties":False}
    answer=session.infer(cli,model,projector,image,description,schema)
    if answer:return answer
    ngl = os.getenv("VIGIL_GEMMA_NGL", "99").strip() or "99"
    vk_env = dict(os.environ, PATH=str(cli.parent) + os.pathsep + os.getenv("PATH", ""), GGML_VK_FORCE_MAX_ALLOCATION_SIZE="268435456")
    for ngl_val, extra in ((ngl, []), ("0", ["--no-mmproj-offload"])):
        args = [str(cli), "-m", str(model), "--mmproj", str(projector),
                "--image", str(image.resolve()), "-ngl", ngl_val, *extra,
                "--jinja", "--no-warmup", "-t", "5", "-c", "4096", "-n", "512",
                "--temp", "0", "--json-schema", json.dumps(schema), "-sys", "Classify visible details. Output raw JSON only.",
                "-p", description + " Output one JSON object. Use only these options: " + json.dumps(choices)]
        proc = subprocess.run(args, cwd=cli.parent, timeout=240, capture_output=True,
                              env=vk_env, text=True, encoding="utf8", errors="replace")
        raw = _extract_json_block(proc.stdout) or _extract_json_block(proc.stderr)
        if proc.returncode == 0 and raw:
            break
    else:
        raise RuntimeError(f"Gemma returned no valid JSON (exit {proc.returncode})")
    details = {k:raw[k] for k, options in choices.items() if raw.get(k) in options}
    return details


COMPLETION = {
    'armHem': ('upper','elbow','wrist','unknown'),
    'legHem': ('knee','ankle','robe','unknown'),
    'rearFabric': ('solid','striped','repeat','unknown'),
    'drapeWeight': ('light','structured','unknown'),
}
REGIONAL.update(COMPLETION)
COMPLETION_PROMPT = (
    'Inspect only visible clothing. Where does the sleeve end? Where does the lower garment end? '
    'Classify the main textile as solid, striped or repeating motif. Exclude isolated logos, '
    'necklaces, belts and ornaments. Is the fabric flowing and light or stiff and structured? '
    'Choose unknown when obscured. Do not invent a back view.')

PATTERN={'motif':('plain','stripe','floral','geometric','unknown'),
         'repeatAxis':('vertical','horizontal','both','unknown'),
         'evidence':('left','right','both','none'),
         'marking':('isolated','repeated','unknown')}
REGIONAL.update(PATTERN)

def pattern(image):
    frame=cv2.imdecode(np.frombuffer(image.read_bytes(),np.uint8),cv2.IMREAD_COLOR)
    if frame is None:raise ValueError('Invalid pattern image')
    h,w=frame.shape[:2]
    crop=frame[int(.18*h):int(.47*h),int(.32*w):int(.68*w)]
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'material.png'
        cv2.imwrite(str(path),cv2.resize(crop,(384,384),interpolation=cv2.INTER_CUBIC))
        return infer(path,list(PATTERN),
          'Inspect the main shirt only. Identify motif and direction in which copies repeat. '
          'Where are at least two similar motifs visible, left or right or both? '
          'Classify isolated logos and pendants as isolated. Use unknown and none when uncertain.')

def completion(image):
    frame=cv2.imdecode(np.frombuffer(image.read_bytes(),np.uint8),cv2.IMREAD_COLOR)
    if frame is None: raise ValueError('Invalid completion input')
    scale=576/max(frame.shape[:2])
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'completion.png'
        cv2.imwrite(str(path),cv2.resize(frame,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA))
        return infer(path,list(COMPLETION),COMPLETION_PROMPT)

def enrich(profile,frame):
    from garment_graph import build_graph
    from sleeve_evidence import sleeves
    import base64
    if profile.get("matte") and profile["matte"].get("png"):
        data=base64.b64decode(profile["matte"]["png"])
        mask=cv2.imdecode(np.frombuffer(data,np.uint8),0)
        if mask is not None:
            bgr=cv2.resize(frame,(mask.shape[1],mask.shape[0]))
            profile["sleeveEvidence"]=sleeves(bgr,mask>127)
    profile["garmentGraph"]=build_graph(profile)
    return profile


def analyze(image: Path, previous=None):
    start=time.monotonic()
    _,model,_=find_gemma4_vision_assets()
    data=image.read_bytes()
    bgr=cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_COLOR)
    if bgr is None:
        raise ValueError("Invalid reference image")
    h,w=bgr.shape[:2]
    if min(h,w)<32:
        raise ValueError("Image too small")
    if max(h,w)>2048:
        scale=2048/max(h,w)
        bgr=cv2.resize(bgr,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
        h,w=bgr.shape[:2]
    edge=np.concatenate([bgr[:2].reshape(-1,3),bgr[-2:].reshape(-1,3)])
    fg=np.max(np.abs(bgr.astype(np.float32)-np.median(edge,axis=0)),axis=2)>36
    rows=np.where(fg.sum(axis=1)>max(2,w*.015))[0]
    top,bottom=(rows[0],rows[-1]+1) if len(rows)>.5*h else (0,h)
    height=bottom-top
    spans=np.where(fg[top+int(.08*height):top+int(.23*height)].any(axis=0))[0]
    mid=int(np.median(spans)) if spans.size else w//2
    if previous and previous.get('sha256')!=hashlib.sha256(data).hexdigest():
        raise ValueError('Profile belongs to a different input')
    zones=[
        ('figure',0,1,1,list(CHOICES),PROMPT),
        ('head',0,.15,.115,['hair','headpiece'],'Study the very top of the hairstyle and any horizontal bar through it. Use short for cropped hair with no visible tie. Use bun only for a clearly visible topknot.'),
        ('chest',.11,.35,.122,['necklace','trim'],'Identify a necklace suspended on cords at the centre of the chest. Identify the colour of the darker decorative stripes along the outer lapels, not the shirt.'),
        ('waist',.295,.56,.16,['belt','hanging','cuffs','sleeves'],'Inspect knot and dangling decorative beads below the belt only, not jacket edges. Left or right as seen by the viewer. Look at wrists and volume of fabric near elbows.'),
    ]
    extra=[
        ('lapels',.12,.385,-.13,.13,['fabric','frontLayers','edge'],
         'Inspect visible garment at shoulder, collar and chest. Count overlapping textile layers and identify edge finish and dominant material.'),
        ('lower',.47,.93,-.23,.23,['folds','hemEdge'],
         'Inspect the fabric folds and bottom edge of the visible garment. Use border for a continuous contrasting band.'),
        ('feet',.745,1,-.18,.18,['shoe','toe'],
         'Classify visible footwear and toe shape only. Use hidden if no shoes visible.'),
    ]
    for side,lo,hi in [('left',-.295,-.075),('right',.075,.295)]:
        extra.append((side+'Hand',.37,.612,lo,hi,[side+'Pose',side+'Cover'],
                      'Inspect the hand. Are the fingers relaxed, widely spread, tightly curled, or hidden? Distinguish bare skin from gloves.'))
    extra.extend((name,y1,y2,x1,x2,[key],f'Inspect {name} in the visible crop. Describe {key}. Choose unknown when occluded or ambiguous.')
                 for name,y1,y2,x1,x2,key,_ in REGIONS)
    material_fields = {
        'lapels': ['outerMaterial','innerMaterial','buttonsMaterial','collarMaterial'],
        'lower': ['trousersMaterial'], 'feet': ['shoesMaterial'],
        'portrait': ['leftEar','rightEar','neck'],
        'ornaments': ['accessoriesMaterial','beltMaterial'],
        **{side+'Hand': [side+d for d in DIGITS] for side in ('left','right')}
    }
    votes={}
    warnings=[]
    with tempfile.TemporaryDirectory() as tmp:
        for name,y1,y2,dx,fields,description in zones:
            if previous and previous.get('zones',{}).get(name):
                votes[name]=previous['zones'][name]
                continue
            crop=bgr[top+int(y1*height):top+int(y2*height),max(0,mid-int(dx*height)):min(w,mid+int(dx*height))]
            if not crop.size: continue
            scale=576/max(crop.shape[:2])
            view=cv2.resize(crop,None,fx=scale,fy=scale,interpolation=cv2.INTER_CUBIC if scale>1 else cv2.INTER_AREA)
            path=Path(tmp)/(name+'.png')
            cv2.imwrite(str(path),view)
            votes[name]=infer(path,fields,description)
            print(name,votes[name],flush=True)
        for name,y1,y2,x1,x2,fields,prompt in extra:
            if name in material_fields:
                fields = fields + material_fields[name]
                prompt += (' Also classify each listed feature separately. Left/right are screen sides.'
                           ' Use hidden or unknown for occlusion or insufficient detail.')
            if previous and previous.get('version')==2 and previous.get('zones',{}).get(name):
                votes[name]=previous['zones'][name]
                continue
            crop=bgr[top+round(y1*height):top+round(y2*height),max(0,mid+round(x1*height)):min(w,mid+round(x2*height))]
            if not crop.size:
                warnings.append(name)
                continue
            scale=512/max(crop.shape[:2])
            path=Path(tmp)/(name+'.png')
            cv2.imwrite(str(path),cv2.resize(crop,None,fx=scale,fy=scale,interpolation=cv2.INTER_CUBIC))
            try:
                votes[name]=infer(path,fields,prompt)
                print(name,votes[name],flush=True)
            except (RuntimeError,subprocess.TimeoutExpired,ValueError):
                warnings.append(name)
    # An incomplete pair cannot validate screen-side details. Keep the
    # original region analysis usable even when a vision call times out.
    try:
        relations=infer_relations(bgr)
        mirrored_relations=infer_relations(cv2.flip(bgr,1))
    except (RuntimeError,subprocess.TimeoutExpired,ValueError,cv2.error):
        warnings.append('relations')
        relations,mirrored_relations={},{}
    try:
        votes['completion']=completion(image)
    except (RuntimeError,subprocess.TimeoutExpired,ValueError):
        warnings.append('completion')
    try:
        votes['pattern']=pattern(image)
    except (RuntimeError,subprocess.TimeoutExpired,ValueError,cv2.error):
        warnings.append('pattern')
    finally:
        session.close()
    warnings=sorted(set(warnings)|({z[0] for z in zones+extra}-set(votes)))
    details={k:v for vote in votes.values() for k,v in vote.items()}
    if len(details)<5:
        raise ValueError("Gemma provided insufficient costume details")
    if previous:
        return enrich({**previous,'version':4,'relations':relations,'mirrorRelations':mirrored_relations,'zones':votes,'details':details,'missingZones':warnings,
                'refineSeconds':round(time.monotonic()-start,2)},bgr)
    matte=None
    try:
        from person_matte import profile
        matte=profile(bgr)
    except Exception as exc:
        print("Optional matte unavailable:",exc,flush=True)
    portrait=None
    try:
        from portrait_texture import restore_texture
        portrait=restore_texture(bgr,top,height,mid)
    except Exception as exc:
        print("Optional portrait texture unavailable:",exc,flush=True)
    return enrich({"matte":matte,"portrait":portrait, "version":4, "relations":relations, "mirrorRelations":mirrored_relations, "missingZones":warnings, "engine":"gemma-4-e2b-it-vision", "weights":model.name,
            "sha256":hashlib.sha256(image.read_bytes()).hexdigest(), "details": details, "zones":votes,
            "seconds":round(time.monotonic()-start,2)},bgr)


if __name__ == "__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("image",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument('--refine',type=Path,help='Reuse a matching V5.7 profile and rerun detail regions')
    parser.add_argument('--review',action='store_true')
    args=parser.parse_args()
    previous=json.loads(args.refine.read_text(encoding='utf8')) if args.refine else None
    if args.review:
        REGIONAL.update({'correction':('none','deeper_back','shallower_back','fuller_hair','reduce_hair','stronger_folds','softer_folds'),
                         'hands':('plausible','check','unclear'),'faceMatch':('plausible','check','unclear')})
        result=infer(args.image,['correction','hands','faceMatch'],
            'Top left is the source photo. Read the eight clay renders in row-major order at 0,45,90,135,180,225,270,315 degrees. Check side thickness, rear hair and cloth folds. '
            'Choose a single corrective edit only if clearly justified by these images. Prefer none for uncertain details. '
            'Are the hands plausible and the face proportions similar? Use unclear for tiny features.')
        session.close()
        args.output.write_text(json.dumps(result),encoding='utf8')
        raise SystemExit(0)
    result=analyze(args.image,previous)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,indent=2),encoding="utf8")
    print("GFPGAN", (result.get("portrait") or {}).get("rmsPx"), "time", result["seconds"])
