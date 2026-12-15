"""Explicit, one-time download. Generation never downloads weights."""
from pathlib import Path
import hashlib
import shutil
import sys
import tempfile
import urllib.request

root = Path(__file__).resolve().parents[1]/'services/engine-api'
sys.path.insert(0,str(root/'pipeline/analysis'))
from cloth_parse import SHA as DIGEST, PATH

def install():
    destination = PATH
    destination.parent.mkdir(exist_ok=True)
    if destination.exists():
        with destination.open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest() == DIGEST:
                return
        raise FileExistsError('Different local file, move it before installing SegFormer B2 Clothes')
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        file = Path(tmp)/'weights'
        with urllib.request.urlopen('https://huggingface.co/Xenova/segformer_b2_clothes/resolve/cb6ac44e641faa309f29561c1afe08d87ef52631/onnx/model.onnx', timeout=120) as response, file.open('wb') as f:
            shutil.copyfileobj(response,f)
        with file.open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest() != DIGEST:
                raise ValueError('SHA-256 mismatch')
        file.rename(destination)

if __name__ == '__main__':
    install()
    print('SegFormer B2 Clothes verified')
