"""Measure sleeves on a front-facing, upright figure. Skip uncertain poses."""
import numpy as np


def sleeves(image,mask):
    rows=np.flatnonzero(mask.any(axis=1))
    if len(rows)<120:
        return {}
    m=mask[rows[0]:rows[-1]+1].astype(bool)
    h,w=m.shape
    left=m.argmax(1)
    right=w-1-m[:,::-1].argmax(1)
    shoulder=slice(int(.18*h),int(.26*h))
    center=np.median((left+right)[shoulder])*.5
    # A long outer sleeve extends past the hand while the other arm is
    # visibly bare. Check persistence over multiple bands, not a single pixel.
    bands=np.linspace(.545,.645,19)
    ix=(bands*h).astype(int)
    reach=np.array([center-left[ix],right[ix]-center])/h
    if not m[ix].any(axis=1).all():
        return {}
    diff=reach[1]-reach[0]
    longer=int(np.median(diff)>0)
    support=float(np.mean((reach[longer]>.136)&(reach[longer]-reach[1-longer]>.022)))
    if support<.75:
        even=float(np.mean(abs(diff)<.019))
        if even<.8:
            return {}
        # Verify matching extents at the elbows too.
        j=(np.linspace(.29,.455,21)*h).astype(int)
        sym=float(np.mean(abs(right[j]+left[j]-2*center)<.023*h))
        return dict(value='even',support=min(sym,even)) if sym>=.8 else {}
    # Compare the forearm with the upper sleeve. Avoid overriding Gemma
    # when a similarly coloured cape is the only cue.
    pos=np.linspace(.23,.46,47)
    y=(pos*h).astype(int)
    pixels=[]
    for edge,sign in ((left,1),(right,-1)):
        x=np.clip(edge[y]+sign*round(.015*h),0,w-1)
        pixels.append(image[rows[0]+y,x,:3].astype(float))
    short=pixels[1-longer]
    contrast=np.linalg.norm(short-np.median(short[:7],axis=0),axis=1)
    opposite=np.linalg.norm(short-pixels[longer],axis=1)
    visible=(contrast>55)&(opposite>54)
    if np.mean(visible[-18:])<.72:
        return {}
    for i in range(7,28):
        if np.mean(visible[i:i+7])>=.85:
            return dict(value=('left_long','right_long')[longer],support=round(support,3),
                        shortHem=round(float(pos[i]),3))
    return {}
