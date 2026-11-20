"""Offline integrity check for the retained Rolldown crate notice evidence."""
import hashlib
import json
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent


def verify(root=HERE):
    index = json.loads((root / 'evidence-index.json').read_text(encoding='utf8'))
    lock = (HERE.parent / 'rolldown-Cargo.lock.txt').read_bytes()
    if hashlib.sha256(lock).hexdigest() != index['lockSha256']:
        raise ValueError('Cargo.lock hash mismatch')
    blocks = lock.decode('utf8').split('[[package]]')
    records = [index['directDependencyManifest']]
    for package in index['packages']:
        matches = [b for b in blocks if re.search(r'^name = "' + re.escape(package['name']) + '"$', b, re.M) and re.search(r'^version = "' + re.escape(package['version']) + '"$', b, re.M)]
        if len(matches) != 1 or ('checksum = "' + package['archiveSha256'] + '"') not in matches[0]:
            raise ValueError('Archive checksum does not match locked package')
        records.extend(package['files'])
    for record in records:
        name = record['file']
        if pathlib.PurePath(name).name != name or '/' in name or '\\' in name:
            raise ValueError('Expected basename-only evidence file')
        file = root / name
        if file.is_symlink() or not file.is_file() or file.stat().st_size > 1_000_000:
            raise ValueError('Expected bounded regular evidence file')
        if hashlib.sha256(file.read_bytes()).hexdigest() != record['sha256']:
            raise ValueError('Evidence text hash mismatch: ' + name)
    return len(index['packages']), len(records) - 1


if __name__ == '__main__':
    packages, texts = verify()
    print('Verified {} locked packages and {} complete notice files'.format(packages, texts))
