"""Download only the pinned q4 model and tokenizer; never run remote code."""
import hashlib
import json
import pathlib
import urllib.request
import argparse

ROOT = pathlib.Path(__file__).resolve().parent
MODEL = 'onnx-community/Qwen2.5-0.5B-Instruct'
REVISION = '22942cb7d7ba4cc81bb4673549ca4d4614469b5e'
parser = argparse.ArgumentParser()
parser.add_argument('--dtype', choices=['q4', 'q4f16'], default='q4')
dtype = parser.parse_args().dtype
FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_' + dtype + '.onnx']
limit = 999_000_000
total = 0
evidence = []
tree = json.load(urllib.request.urlopen('https://huggingface.co/api/models/' + MODEL + '/tree/' + REVISION + '/onnx'))
weight = next(x for x in tree if x['path'] == 'onnx/model_' + dtype + '.onnx')
for name in FILES:
    target = ROOT / 'models' / 'qwen' / name
    target.parent.mkdir(parents=True, exist_ok=True)
    url = 'https://huggingface.co/' + MODEL + '/resolve/' + REVISION + '/' + name
    if not target.exists():
        partial = target.with_suffix(target.suffix + '.partial')
        with urllib.request.urlopen(url, timeout=120) as source, partial.open('wb') as output:
            size = 0
            while True:
                chunk = source.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if total + size > limit:
                    raise ValueError('Model download exceeds 1 GB limit')
                output.write(chunk)
        partial.replace(target)
    total += target.stat().st_size
    if total > limit:
        raise ValueError('Model exceeds limit')
    digest = hashlib.sha256()
    with target.open('rb') as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b''):
            digest.update(chunk)
    if name.endswith('.onnx') and (digest.hexdigest() != weight['lfs']['oid'] or target.stat().st_size != weight['size']):
        raise ValueError('Pinned model LFS hash/size mismatch')
    evidence.append({'path': name, 'url': url, 'bytes': target.stat().st_size, 'sha256': digest.hexdigest()})
    print(name, target.stat().st_size, flush=True)
(ROOT / ('model-manifest.json' if dtype == 'q4' else 'model-manifest-q4f16.json')).write_text(json.dumps({'model': MODEL, 'revision': REVISION, 'totalBytes': total, 'files': evidence}, indent=2) + '\n', encoding='utf8')
