"""Pose-relative evidence, with local masks in source pixel coordinates.

Masks are candidate regions, not ground truth. Confidence is a heuristic
combining anchor reliability, semantic evidence and foreground support.
"""
import base64
from pathlib import Path

import cv2
import numpy as np

DIGITS = ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky')


def hand_points(image, pose, height):
    import mediapipe as mp
    task = Path(__file__).resolve().parents[4]/'apps/web-studio/public/face/hand_landmarker.task'
    vision = mp.tasks.vision
    opts = vision.HandLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(task)),
        min_hand_detection_confidence=.27, min_hand_presence_confidence=.37)
    span = max(32, round(.19*height))
    with vision.HandLandmarker.create_from_options(opts) as detector:
        for wrist in (9, 10):
            x, y, score = pose[wrist]
            if score < .3:
                continue
            offset = np.array([x, y]) - span/2
            transform = np.column_stack([np.eye(2), -offset]) * (384/span)
            view = cv2.warpAffine(image, transform, (384,384), flags=cv2.INTER_CUBIC)
            data = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(view, cv2.COLOR_BGR2RGB))
            result = detector.detect(data)
            for hand in result.hand_landmarks:
                points = offset + span*np.array([[p.x,p.y] for p in hand])
                if np.linalg.norm(points[0]-[x,y]) < .32*span:
                    yield wrist, points.round().astype(np.int32)


def atlas(image, mask, pose, depth, details, detect=hand_points):
    h,w = mask.shape
    if depth.shape != mask.shape or not mask.any():
        raise ValueError('invalid atlas fields')
    regions = {}
    result = dict(width=w, height=h, regions=regions, sides='screen',
                  depthUnit='relative', confidenceType='heuristic')
    rows = np.flatnonzero(mask.any(axis=1))
    height = max(1, int(np.ptp(rows)))
    shoulder = pose[[5,6],:2].mean(axis=0)
    hip = pose[[11,12],:2].mean(axis=0)
    length = max(1., hip[1]-shoulder[1])
    breadth = max(.07*height, abs(pose[5,0]-pose[6,0]))
    y,x = np.ogrid[:h,:w]
    v = (y-shoulder[1])/length
    u = (x-shoulder[0]-np.clip(v,0,1)*(hip[0]-shoulder[0]))/breadth
    anchor = float(min(pose[[5,6,11,12],2]))

    def add(name, area, score, material='unknown', key=None, source='pose'):
        hint = details.get(key or name+'Material', 'unknown')
        hidden = hint in ('hidden','covered')
        if hint not in ('unknown','hidden','covered'):
            source += '+gemma'
            if not key:
                material = hint
        keep = (area & mask) if area is not None and not hidden else None
        item = regions[name] = dict(material=material, hint=hint, confidence=0.,
                                    depth=None, box=None, maskPng=None, source='unresolved')
        if keep is None or np.count_nonzero(keep)<3:
            return
        a,b,c,d = cv2.boundingRect(keep.astype(np.uint8))
        local = keep[b:b+d,a:a+c].astype(np.uint8)*255
        support = np.count_nonzero(keep)/max(1,np.count_nonzero(np.broadcast_to(area,mask.shape)))
        confidence = score*(.6+.4*support)*(.8 if hint=='unknown' else 1)
        item.update(box=[a,b,c,d], depth=round(float(np.median(depth[keep])),5),
                    confidence=round(float(np.clip(confidence,0,1)),3), source=source,
                    maskPng=base64.b64encode(cv2.imencode('.png',local)[1]).decode())

    nose = pose[0]
    if nose[2]>.35:
        head = ((x-nose[0])/(height*.046))**2 + ((y-nose[1])/(height*.055))**2
        add('face', head<1, nose[2]*.8,'skin','faceForm')
        add('hair', (head<3)&((head>=1)|(y<nose[1]-.033*height))&(y<nose[1]+.021*height),
            nose[2]*.6,'hair','hair')
    else:
        add('face',None,0)
        add('hair',None,0)
    for side,i in zip(('left','right'),sorted((3,4),key=lambda j:pose[j,0])):
        a,b,s = pose[i]
        add(side+'Ear', (x-a)**2+(y-b)**2<(.012*height)**2 if s>.3 else None,
            .75*s,'skin',side+'Ear')
    add('neck', (abs(u)<.16)&(v>-.15)&(v<.017), anchor*.6,'skin','neck')
    chest = (abs(u)<.52)&(v>-.02)&(v<.85)
    collar = chest&(abs(u)<.27)&(v<.22)
    inner = chest&(abs(u)<.16)&~collar
    outer = chest&~inner&~collar
    single = details.get('frontLayers')=='single'
    add('outer', chest&~collar if single else outer, .64*anchor, details.get('fabric','unknown'))
    add('inner', None if single else inner, .46*anchor)
    add('collar', collar, .56*anchor)
    add('belt', (v>=.85)&(v<1)&(abs(u)<.55),.5*anchor)
    add('trousers', (v>=1)&(abs(u)<.76)&(y<rows[-1]-.067*height)
        if details.get('skirt','trousers')=='trousers' else None,.55*anchor)
    add('shoes', y>=rows[-1]-.067*height if details.get('shoe')!='hidden' else None,.6*anchor)
    gray = cv2.cvtColor(image,cv2.COLOR_BGR2GRAY).astype(np.float32)
    residual = gray-cv2.GaussianBlur(gray,(0,0),max(1,height*.012))
    interior = cv2.erode(mask.astype(np.uint8),np.ones((3,3),np.uint8))>0
    accent = (abs(residual)>20)&interior&chest
    dots = np.zeros_like(gray, dtype=np.uint8)
    # Require a repeated vertical run of same-polarity compact components.
    # A single high-contrast pixel or pendant must not become a button.
    for sign in (-1,1):
        candidates = []
        band = (v>0)&(v<1.13)&(abs(u)<.47)&interior
        contours,_ = cv2.findContours(((residual*sign>22)&band).astype(np.uint8),
                                      cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            a,b,cw,ch = cv2.boundingRect(contour)
            if (2<=cw<height*.023 and .68<cw/ch<1.45 and
                    cv2.contourArea(contour)>.38*cw*ch):
                candidates.append((a+cw/2,b+ch/2,cw,contour))
        for cx,cy,width,contour in candidates[:128]:
            linked = [yy for xx,yy,size,_ in candidates[:128]
                      if abs(xx-cx)<height*.016 and .6<size/width<1.65]
            if len(linked)>=3 and np.ptp(linked)>.07*height:
                cv2.drawContours(dots,[contour],0,1,-1)
    add('buttons', dots>0, .48*anchor,source='contrast')
    add('accessories',accent&(abs(u)<.17)&(dots==0), .4*anchor,source='contrast')
    add('motif',accent&outer&(dots==0) if details.get('motif') not in ('plain','unknown',None)
        else None,.5*anchor,details.get('fabric','unknown'),'motif','contrast')
    try:
        hands = dict(detect(image,pose,height))
    except (ImportError,AttributeError,RuntimeError,ValueError,OSError,cv2.error) as exc:
        result['handDetectorSkip'] = type(exc).__name__
        hands = {}
    for side,i in zip(('left','right'),sorted((9,10),key=lambda j:pose[j,0])):
        points = hands.get(i)
        palm = np.zeros((h,w),np.uint8)
        if points is not None:
            cv2.fillConvexPoly(palm,cv2.convexHull(points[[0,1,5,9,13,17]]),1)
        cover = details.get(side+'Cover','unknown')
        material = cover if cover!='hidden' else 'unknown'
        if cover=='hidden':
            points = None
        for j,digit in enumerate(DIGITS):
            part = np.zeros_like(palm)
            if points is not None:
                radius = max(1,round(.16*np.linalg.norm(points[5]-points[17])))
                cv2.polylines(part,[points[1+4*j:5+4*j]],False,1,radius)
                palm |= part
            # Reduce trust in fingers whose projections collapse together.
            span = np.linalg.norm(points[5]-points[17]) if points is not None else 0
            score = .84*pose[i,2]*min(1,span/max(6,.02*height))
            add(side+digit, part>0, score,material,side+digit,'landmarks')
        add(side+'Hand',palm>0,.87*pose[i,2],material,side+'Cover','landmarks')
    return result
