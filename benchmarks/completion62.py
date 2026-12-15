import sys,hashlib,json
from pathlib import Path
sys.path.insert(0,str(Path('services/engine-api/pipeline/analysis').resolve()))
from gemma_details import completion,session,find_gemma4_vision_assets
root=Path(sys.argv[1])
try:
    for parent in [root,root/'local']:
        for src in sorted(parent.glob('*/input.*')):
            dst=src.parent/'gemma.json'
            digest=hashlib.sha256(src.read_bytes()).hexdigest()
            profile=json.loads(dst.read_text(encoding='utf8')) if dst.exists() else dict(engine='gemma-4-e2b-it-vision',sha256=digest,details={},zones={},weights=find_gemma4_vision_assets()[1].name)
            assert digest==profile['sha256']
            vote=completion(src)
            print(src.parent.name,vote,flush=True)
            profile['zones']['completion']=vote
            profile['details'].update(vote)
            dst.write_text(json.dumps(profile,indent=2),encoding='utf8')
finally:
    session.close()
