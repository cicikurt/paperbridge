"""Fetch only locked crate archives and preserve root license/notice files. Never execute crates."""
import hashlib
import io
import json
import pathlib
import re
import tarfile
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
COMMIT = 'b9c75ddc8bd50f2c1a4c7be0b548bdab5cba85ab'
LOCK_HASH = '53b61b7076839e2c9c4d906eeeee4d49509be6b93d6ce93a6d1388a467b81657'
NAMES = 'anyhow append-only-vec arcstr dashmap bitflags futures indexmap itertools itoa memchr rayon rustc-hash serde serde_json smallvec tokio tracing xxhash-rust'.split()
MAX_ARCHIVE = 5_000_000
MAX_TEXT = 1_000_000


def sha(data):
    return hashlib.sha256(data).hexdigest()


def fetch(url, limit):
    request = urllib.request.Request(url, headers={'User-Agent': 'PaperBridge-license-evidence/1.0'})
    with urllib.request.urlopen(request, timeout=45) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError('Download exceeds bounded size: ' + url)
    return data


def field(block, name):
    matches = re.findall(r'^' + re.escape(name) + r' = "([^"]+)"$', block, re.M)
    if len(matches) != 1:
        raise ValueError('Expected one TOML string field: ' + name)
    return matches[0]


def collect():
    lock = (HERE.parent / 'rolldown-Cargo.lock.txt').read_bytes()
    if sha(lock) != LOCK_HASH:
        raise ValueError('Pinned Cargo.lock changed')
    url = 'https://raw.githubusercontent.com/rolldown/rolldown/' + COMMIT + '/crates/rolldown/Cargo.toml'
    manifest = fetch(url, MAX_TEXT)
    # This pinned manifest has flat workspace dependency entries in this exact section.
    direct = manifest.decode('utf8').split('[dependencies]\n')[1].split('\n[')[0]
    (HERE / 'rolldown-runtime-Cargo.toml.txt').write_bytes(manifest)
    entries = []
    for name in NAMES:
        if not re.search(r'^' + re.escape(name) + r' = ', direct, re.M):
            raise ValueError('Not a direct normal dependency: ' + name)
        blocks = [b for b in lock.decode('utf8').split('[[package]]') if re.search(r'^name = "' + re.escape(name) + r'"$', b, re.M)]
        if len(blocks) != 1:
            raise ValueError('Ambiguous lock resolution: ' + name)
        block = blocks[0]
        version, checksum = field(block, 'version'), field(block, 'checksum')
        if field(block, 'source') != 'registry+https://github.com/rust-lang/crates.io-index':
            raise ValueError('Not the crates.io registry')
        archive_url = 'https://static.crates.io/crates/{0}/{0}-{1}.crate'.format(name, version)
        archive = fetch(archive_url, MAX_ARCHIVE)
        if sha(archive) != checksum:
            raise ValueError('Cargo.lock checksum mismatch: ' + name)
        prefix = name + '-' + version + '/'
        files = []
        with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as package:
            count = 0
            total = 0
            for member in package:
                count += 1
                total += member.size
                if count > 5000 or total > 50_000_000:
                    raise ValueError('Archive metadata limit exceeded')
                path = pathlib.PurePosixPath(member.name)
                if path.is_absolute() or '..' in path.parts or '\\' in member.name or not member.name.startswith(prefix):
                    raise ValueError('Unsafe archive path')
                relative = member.name[len(prefix):]
                if '/' in relative or not re.match(r'^(LICENSE|LICENCE|COPYING|NOTICE|COPYRIGHT)(?:[._-].*)?$', relative, re.I):
                    continue
                if not member.isfile() or member.size > MAX_TEXT:
                    raise ValueError('Notice is not a bounded regular file')
                data = package.extractfile(member).read(MAX_TEXT + 1)
                data.decode('utf8')
                target = name + '-' + version + '-' + relative + '.txt'
                (HERE / target).write_bytes(data)
                files.append({'file': target, 'archivePath': member.name, 'sha256': sha(data), 'bytes': len(data)})
        if not files:
            raise ValueError('No complete root license/notice file: ' + name)
        entries.append({'name': name, 'version': version, 'sourceUrl': archive_url, 'archiveSha256': checksum, 'files': files})
        print(name + '@' + version + ': ' + str(len(files)) + ' complete notice files', flush=True)
    result = {
        'schemaVersion': 1,
        'scope': 'Selected direct normal registry dependencies of rolldown 1.2.19; not a reconstructed native binary linkage inventory.',
        'upstreamCommit': COMMIT,
        'lockSha256': LOCK_HASH,
        'directDependencyManifest': {'file': 'rolldown-runtime-Cargo.toml.txt', 'sourceUrl': url, 'sha256': sha(manifest)},
        'limitations': ['Only selected direct normal dependencies are covered; transitive crates, build dependencies, platform/feature selection and statically linked binary contents are not fully established.', 'All root LICENSE/LICENCE/COPYING/NOTICE/COPYRIGHT files are preserved; nested third-party notices and per-source headers may require separate review.', 'Archive hashes match the pinned Cargo.lock; this is content verification, not independent publisher-signature verification.'],
        'packages': entries,
    }
    (HERE / 'evidence-index.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
    aggregate = bytearray(('Rolldown 1.2.19 selected direct crate notices\n\nScope: 18 selected normal direct registry dependencies, not a complete native-binary linkage or license inventory. Archive checksums were verified against pinned Cargo.lock at ' + COMMIT + '. Transitive/build dependencies, feature/platform linkage and nested source notices remain subject to review.\n\n').encode('utf8'))
    for package in entries:
        for notice in package['files']:
            heading = '\n===== ' + package['name'] + '@' + package['version'] + ' / ' + notice['archivePath'] + ' =====\nSource: ' + package['sourceUrl'] + '\nArchive SHA256: ' + package['archiveSha256'] + '\nOriginal text SHA256: ' + notice['sha256'] + '\n\n'
            aggregate.extend(heading.encode('utf8'))
            aggregate.extend((HERE / notice['file']).read_bytes())
            aggregate.extend(b'\n')
    (HERE.parent.parent / 'rolldown-1.2.19-DIRECT-CRATE-NOTICES.txt').write_bytes(aggregate)


if __name__ == '__main__':
    collect()
