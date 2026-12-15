"""Explicit, one-time download. Generation never downloads weights."""
from pathlib import Path
import hashlib
import shutil
import sys
import tempfile
import urllib.request

root = Path(__file__).resolve().parents[1]/'services/engine-api'
sys.path.insert(0,str(root/'pipeline/analysis'))
from rear_fill import DIGEST

def install():
    destination = root/'workspace/lama.onnx'
    destination.parent.mkdir(exist_ok=True)
    if destination.exists():
        with destination.open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest() == DIGEST:
                return
        raise FileExistsError('Different local file, move it before installing LaMa')
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        file = Path(tmp)/'weights'
        with urllib.request.urlopen('https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama.onnx', timeout=120) as response, file.open('wb') as f:
            shutil.copyfileobj(response,f)
        with file.open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest() != DIGEST:
                raise ValueError('SHA-256 mismatch')
        file.rename(destination)

if __name__ == '__main__':
    install()
    print('LaMa verified')
