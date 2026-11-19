"""Isolated synthetic PB-023 acceptance. Build the image first; requires Docker Compose."""
import concurrent.futures
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import ssl
import subprocess
import time
from uuid import uuid4

repo = Path(__file__).resolve().parents[3]
project = os.environ.get('PB_SYNC_PROJECT', 'pb023-sync-check')
if not re.fullmatch(r'pb[0-9]{3}-sync-[a-z0-9-]+', project):
    raise ValueError('Expected a dedicated PaperBridge sync test project')
work = repo / 'tmp' / ('pb023-acceptance' if project == 'pb023-sync-check' else project)
private = work / 'private'
private.mkdir(parents=True, exist_ok=True)
image = os.environ.get('PB_SYNC_IMAGE', 'paperbridge/memory-hub:pb023-acceptance')
port = int(os.environ.get('PB_SYNC_PORT', '18443'))


def run(command, *, check=True, timeout=120):
    result = subprocess.run(command, cwd=repo, capture_output=True, text=True,
                            encoding='utf-8', errors='replace', timeout=timeout)
    if check and result.returncode:
        # Command output may contain test data. Keep it in the ignored evidence directory.
        (work / 'failure.txt').write_text(result.stdout + result.stderr, encoding='utf-8')
        raise RuntimeError(f'Acceptance command failed; see {work / "failure.txt"}')
    return result


for resource in [['ps', '-aq'], ['volume', 'ls', '-q'], ['network', 'ls', '-q']]:
    existing = run(['docker'] + resource + ['--filter', f'label=com.docker.compose.project={project}']).stdout.strip()
    if existing:
        raise RuntimeError(f'Existing {project} resources need inspection before running this suite')
if any(private.iterdir()):
    raise RuntimeError('Previous private acceptance files need inspection before running this suite')


if os.name == 'nt':
    account = run(['whoami']).stdout.strip()
    run(['icacls', str(private), '/inheritance:r', '/grant:r', f'{account}:(OI)(CI)F'])
else:
    private.chmod(0o700)
for name in ['db-password', 'migrate-password', 'hub-password']:
    (private / name).write_text(secrets.token_hex(32), encoding='utf-8')

override = work / 'acceptance.yml'
override.write_text(f'''services:
  migrate:
    image: {image}
    secrets: [pb_hub_password]
    volumes:
      - {repo.as_posix()}/services/memory-hub/test/sync-postgres-check.mjs:/app/services/memory-hub/sync-postgres-check.mjs:ro
      - {repo.as_posix()}/packages/test-fixtures/sync.json:/app/services/memory-hub/sync-fixture.json:ro
      - {private.as_posix()}:/evidence
  hub:
    image: {image}
  caddy:
    ports: !override ["127.0.0.1:{port}:8443"]
''', encoding='utf-8')
environment = work / 'acceptance.env'
environment.write_text(f'PB_HUB_SECRET_DIR={private.as_posix()}\nPB_HUB_HOST=localhost\n'
                       'PB_HUB_BIND=127.0.0.1\nPB_HUB_PROXY_IP=172.30.23.10\nPB_HUB_SUBNET=172.30.23.0/24\n', encoding='utf-8')
compose = ['docker', 'compose', '-p', project, '-f', 'infra/compose.hub.yml',
           '-f', 'infra/compose.pairing.yml', '-f', str(override), '--env-file', str(environment)]
ca = work / 'root.crt'
results = []
owned = False


def passed(text):
    results.append('PASS ' + text)
    print(results[-1], flush=True)


def request(path, device=None, payload=None, trust=True):
    context = ssl.create_default_context(cafile=str(ca)) if trust else ssl.create_default_context()
    connection = http.client.HTTPConnection('localhost', port, timeout=8)
    raw_socket = socket.create_connection(('127.0.0.1', port), timeout=8)
    headers = {'Authorization': f'Bearer {device["token"]}'} if device else {}
    body = None
    if payload is not None:
        headers['Content-Type'] = 'application/json'
        body = json.dumps(payload, ensure_ascii=True).encode()
    try:
        connection.sock = context.wrap_socket(raw_socket, server_hostname='localhost')
        connection.request('POST' if payload is not None else 'GET', path, body, headers)
        response = connection.getresponse()
        return response.status, json.loads(response.read())
    finally:
        connection.close()
        raw_socket.close()


def healthy():
    for _ in range(70):
        try:
            if request('/health')[0] == 200:
                return
        except (OSError, ssl.SSLError, json.JSONDecodeError):
            pass
        time.sleep(.3)
    raise RuntimeError('Hub did not become healthy')


cli = ['run', '--rm', '--no-deps', '-T', 'migrate', 'node', 'dist/pairing-admin.js']


def paired(label):
    path = f'/evidence/{label}-code.json'
    run(compose + cli + ['issue-code', path])
    code = json.loads((private / f'{label}-code.json').read_text())['code']
    status, device = request('/v1/pair', payload={'code': code, 'displayName': 'Synthetic ' + label})
    assert status == 201
    return device


def sql(statement):
    result = run(compose + ['exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'paperbridge', '-v', 'ON_ERROR_STOP=1', '-c', statement])
    return result.stdout


def android_check(serial, matrix_epoch=None):
    if not re.fullmatch(r'emulator-[0-9]+', serial):
        raise ValueError('PB_SYNC_ANDROID_SERIAL must be the dedicated test emulator serial')
    adb = str(Path(os.environ['ANDROID_HOME']) / 'platform-tools' / ('adb.exe' if os.name == 'nt' else 'adb'))
    target = [adb, '-s', serial]
    assert run(target + ['shell', 'getprop', 'ro.build.version.sdk']).stdout.strip() == '35'
    trust = work / 'android-trust'
    (trust / 'xml').mkdir(parents=True, exist_ok=False)
    (trust / 'raw').mkdir()
    shutil.copyfile(ca, trust / 'raw' / 'pb026_test_ca.pem')
    (trust / 'xml' / 'pb_hub_network_security.xml').write_text(
        '<network-security-config><base-config cleartextTrafficPermitted="false"><trust-anchors>'
        '<certificates src="system"/><certificates src="@raw/pb026_test_ca"/>'
        '</trust-anchors></base-config></network-security-config>', encoding='utf-8')
    gradle = [str(repo / 'apps/android' / ('gradlew.bat' if os.name == 'nt' else 'gradlew')), '-p', 'apps/android']
    gradle += json.loads(os.environ.get('PB_SYNC_ANDROID_GRADLE_ARGS', '[]'))
    forwarded = []
    try:
        run(gradle + [f'-Ppb025TrustRes={trust}', ':app:assembleDebug', ':app:assembleDebugAndroidTest'], timeout=300)
        run(target + ['install', '-r', 'apps/android/app/build/outputs/apk/debug/app-debug.apk'])
        run(target + ['install', '-r', 'apps/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk'])
        codes = []
        label_prefix = 'android' if matrix_epoch is None else 'android-epoch'
        for label in [f'{label_prefix}-peer', f'{label_prefix}-app']:
            run(compose + cli + ['issue-code', f'/evidence/{label}-code.json'])
            codes.append(json.loads((private / f'{label}-code.json').read_text())['code'])
        with socket.socket() as server:
            server.bind(('127.0.0.1', 19448))
            server.listen()
            server.settimeout(45)
            for destination in [port, 19448]:
                mapping = f'tcp:{destination}'
                run(target + ['reverse', '--no-rebind', mapping, mapping])
                forwarded.append(mapping)

            def serve_test():
                for code in codes:
                    client, _ = server.accept()
                    with client:
                        client.sendall((code + '\n').encode('ascii'))
                if matrix_epoch is None:
                    return
                for epoch in range(matrix_epoch, matrix_epoch + 4):
                    client, _ = server.accept()
                    with client, client.makefile('rb') as messages:
                        client.settimeout(5)
                        assert messages.readline(64) == f'clear {epoch}\n'.encode('ascii')
                        cleared = run(compose + cli + [
                            'clear-vault', '--expected-epoch', str(epoch), '--confirm-clear-vault',
                        ])
                        assert json.loads(cleared.stdout)['vaultEpoch'] == epoch + 1
                        client.sendall(f'{epoch + 1}\n'.encode('ascii'))

            runner = 'com.paperbridge.android.test/androidx.test.runner.AndroidJUnitRunner'
            instrumentation = target + ['shell', 'am', 'instrument', '-w', '-r']
            arguments = ['-e', 'pb026Port', str(port)]
            if matrix_epoch is None:
                test = 'com.paperbridge.android.SyncLiveResponseTest#realComposeReviewRestoresAHubTombstone'
                arguments += ['-e', 'pb026Live', 'true', '-e', 'pb026Epoch', '2']
                evidence = 'android-live.txt'
            else:
                test = 'com.paperbridge.android.SyncLiveResponseTest#allOldHubResponsesStayIsolatedAfterEpochChange'
                persisted = str(uuid4())
                arguments += ['-e', 'pb026EpochMatrix', 'true', '-e', 'pb026Epoch', str(matrix_epoch),
                              '-e', 'pb026RetainEpochDb', persisted]
                evidence = 'android-epoch.txt'

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
                delivery = executor.submit(serve_test)
                result = run(instrumentation + ['-e', 'class', test] + arguments + [runner], timeout=180)
                (work / evidence).write_text(result.stdout, encoding='utf-8')
                delivery.result()
                assert re.search(r'^OK \(1 test\)', result.stdout, re.MULTILINE)
            if matrix_epoch is not None:
                run(target + ['shell', 'am', 'force-stop', 'com.paperbridge.android'])
                verify = 'com.paperbridge.android.SyncLivePersistedStateTest#freshProcessVerifiesEpochMatrixClear'
                result = run(instrumentation + [
                    '-e', 'class', verify, '-e', 'pb026Epoch', str(matrix_epoch + 4),
                    '-e', 'pb026RetainEpochDb', persisted, runner,
                ])
                (work / 'android-epoch-fresh-process.txt').write_text(result.stdout, encoding='utf-8')
                assert re.search(r'^OK \(1 test\)', result.stdout, re.MULTILINE)
    finally:
        for mapping in forwarded:
            run(target + ['reverse', '--remove', mapping], check=False)
        assert trust.resolve().parent == work.resolve() and trust.resolve().is_relative_to(repo / 'tmp')
        shutil.rmtree(trust)
        run(gradle + [':app:assembleDebug'], timeout=300)


try:
    run(compose + ['config', '--quiet'])
    owned = True
    run(compose + ['up', '-d', '--no-build', '--pull', 'never', '--wait', 'db'])
    database = run(compose + ['run', '--rm', '--no-deps', '-T', 'migrate', 'node', 'sync-postgres-check.mjs'])
    print(database.stdout.strip(), flush=True)
    results.extend(line for line in database.stdout.splitlines() if line.startswith('PASS '))
    run(compose + ['up', '-d', '--no-build', '--pull', 'never'])
    for _ in range(60):
        if run(compose + ['cp', 'caddy:/data/caddy/pki/authorities/local/root.crt', str(ca)], check=False).returncode == 0:
            break
        time.sleep(.3)
    healthy()
    expected_image = run(['docker', 'image', 'inspect', image, '--format', '{{.Id}}']).stdout.strip()
    for service in ['hub', 'migrate']:
        container = run(compose + ['ps', '-aq', service]).stdout.strip()
        info = json.loads(run(['docker', 'inspect', container]).stdout)[0]
        assert info['Image'] == expected_image
        assert info['Config']['User'] == 'node'
        assert all(m['Destination'] not in ['/app/services/memory-hub/dist', '/app/services/memory-hub/migrations', '/app/packages/contracts'] for m in info['Mounts'])
    for service in ['hub', 'db']:
        container = run(compose + ['ps', '-aq', service]).stdout.strip()
        ports = json.loads(run(['docker', 'inspect', container]).stdout)[0]['NetworkSettings']['Ports']
        assert all(not value for value in ports.values())
    passed('actual image runtime/contracts, non-root user, /health and no Hub/database host ports: ' + expected_image)

    a, b = paired('https-a'), paired('https-b')
    fixture = json.loads((repo / 'packages/test-fixtures/sync.json').read_text(encoding='utf-8'))
    original = {**fixture['operation'], 'opId': 'https-original', 'deviceId': a['deviceId'], 'vaultEpoch': 1, 'noteId': 'https-note', 'memory': {**fixture['operation']['memory'], 'id': 'https-note'}}
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        receipts = list(executor.map(lambda _: request('/v1/sync/push', a, original), range(2)))
    assert receipts[0] == receipts[1] and receipts[0][0] == 200
    assert receipts[0][1]['serverRevision'] == 1
    assert request('/v1/sync/pull?vaultEpoch=1', b)[0] == 200
    deletion = {**original, 'opId': 'https-delete', 'baseRevision': 1, 'memory': {**original['memory'], 'revision': 8, 'deleted': True, 'markdown': '', 'facts': []}}
    assert request('/v1/sync/push', a, deletion)[0] == 200
    assert request('/v1/sync/push', b, {**original, 'deviceId': b['deviceId'], 'opId': 'https-resurrect'})[0] == 409
    page = request('/v1/sync/pull?vaultEpoch=1&after=0&limit=50', b)
    deleted = next(c for c in page[1]['changes'] if c['noteId'] == 'https-note')['memory']
    assert deleted['deleted'] and deleted['facts'] == [] and deleted['markdown'] == ''
    passed('CLI-issued pairing for two devices, real HTTPS concurrent push/replay, pull, tombstone and resurrection rejection')

    try:
        request('/health', trust=False)
        raise AssertionError('Untrusted CA accepted')
    except ssl.SSLCertVerificationError:
        pass
    try:
        connection = http.client.HTTPSConnection('127.0.0.1', port, context=ssl.create_default_context(cafile=str(ca)), timeout=5)
        try:
            connection.request('GET', '/health')
        finally:
            connection.close()
        raise AssertionError('Wrong certificate identity accepted')
    except ssl.SSLError:
        pass
    assert request('/v1/sync/pull?vaultEpoch=1')[0] == 401
    assert request('/v1/sync/pull?vaultEpoch=1', {'token': secrets.token_urlsafe(32)})[0] == 401
    assert request('/v1/sync/push', a, {**original, 'extra': True}) == (400, {'ok': False, 'code': 'INVALID_INPUT'})
    assert request('/v1/sync/push', a, {**original, 'padding': 'x' * (1024 * 1024)})[0] == 413
    direct = run(compose + ['run', '--rm', '--no-deps', '-T', 'migrate', 'node', '--input-type=module', '-e',
                            "const r=await fetch('http://hub:3000/v1/sync/pull?vaultEpoch=1',{headers:{'X-Forwarded-Proto':'https'}});if(r.status!==403)process.exit(1)"])
    assert direct.returncode == 0
    revoked, expired = paired('revoked'), paired('expired')
    run(compose + cli + ['revoke', revoked['deviceId']])
    sql("UPDATE hub.device_credentials SET created_at=clock_timestamp()-interval '31 days', expires_at=clock_timestamp()-interval '2 days' WHERE device_id='" + expired['deviceId'] + "'")
    assert request('/v1/sync/pull?vaultEpoch=1', revoked)[0] == 401
    assert request('/v1/sync/pull?vaultEpoch=1', expired)[0] == 401
    passed('real TLS rejects untrusted CA/wrong identity; sync rejects absent/wrong/revoked/expired credentials, spoofed proxy, unknown fields and >1 MiB')

    run(compose + ['stop', 'db'])
    started = time.monotonic()
    assert request('/v1/sync/push', a, original) == (503, {'ok': False, 'code': 'STORAGE_FAILED'})
    assert time.monotonic() - started < 5
    run(compose + ['start', 'db'])
    healthy()
    assert request('/v1/sync/push', a, original) == receipts[0]
    run(compose + ['up', '-d', '--no-build', '--pull', 'never', '--force-recreate', 'db', 'hub'])
    healthy()
    assert request('/v1/sync/push', a, original) == receipts[0]
    assert request('/v1/sync/pull?vaultEpoch=1&after=0&limit=50', b) == page
    assert request('/v1/sync/pull?vaultEpoch=1', revoked)[0] == 401
    passed('database outage fails within 5 seconds; retry and container reconstruction preserve receipt, mirror, tombstone, cursor and revocation')

    run(compose + ['restart', 'hub'])
    healthy()
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        statuses = list(executor.map(lambda _: request('/v1/sync/pull?vaultEpoch=1', a)[0], range(121)))
    assert statuses.count(200) == 120 and statuses.count(429) == 1
    passed('process-wide authentication limiter rejects 121st sync request with 429')

    run(compose + ['restart', 'hub'])
    healthy()
    note = '/v1/sync/note?vaultEpoch=1&noteId=https-note'
    assert request(note, a)[1]['memory'] == deleted
    assert request(note, revoked)[0] == 401
    assert request(note, expired)[0] == 401
    assert request(note + '&noteId=duplicate', a)[0] == 400
    restore = {**original, 'opId': 'https-restore', 'baseRevision': 2}
    assert request('/v1/sync/restore', revoked, restore)[0] == 401
    assert request('/v1/sync/restore', expired, restore)[0] == 401
    response = request('/v1/sync/restore', a, restore)
    assert response[0] == 200 and response[1]['serverRevision'] == 3
    assert request('/v1/sync/restore', a, restore) == response
    metadata = json.loads(run(compose + cli + ['vault-status']).stdout)
    assert metadata['vaultEpoch'] == 1
    clear = ['clear-vault', '--expected-epoch', '1', '--confirm-clear-vault']
    cleared = json.loads(run(compose + cli + clear).stdout)
    assert cleared['vaultEpoch'] == 2 and cleared['highWatermark'] == metadata['highWatermark']
    assert request(note, a) == (409, {'ok': False, 'code': 'STALE', 'vaultEpoch': 2})
    assert request('/v1/sync/restore', a, restore) == (409, {'ok': False, 'code': 'STALE', 'vaultEpoch': 2})
    assert request('/v1/sync/pull?vaultEpoch=2', b)[1]['nextCursor'] == metadata['highWatermark']
    assert request('/v1/device', revoked)[0] == 401
    assert request('/v1/device', expired)[0] == 401
    fresh = {**original, 'opId': 'https-new-generation', 'vaultEpoch': 2}
    assert request('/v1/sync/push', a, fresh)[0] == 200
    assert run(compose + cli + clear, check=False).returncode != 0
    assert request('/v1/sync/note?vaultEpoch=2&noteId=https-note', b)[0] == 200
    passed('PB-026 real HTTPS note/restore, credential rejection, actual vault CLI and stale command retry preserve fresh writes')

    android = os.environ.get('PB_SYNC_ANDROID_SERIAL')
    if android:
        android_check(android)
        passed('API 35 Compose with production HTTPS Hub: real pairing, conflict comparison and explicit restore')

    browser = os.environ.get('PB_SYNC_BROWSER_EXECUTABLE')
    if browser:
        run(compose + cli + ['issue-code', '/evidence/browser-code.json'])
        browser_input = dict(
            executable=browser, work=str(work), origin=f'https://localhost:{port}',
            ca=str(ca), code=json.loads((private / 'browser-code.json').read_text())['code'],
            peer=b, compose=compose[1:] + cli, android=bool(android),
        )
        result = subprocess.run(
            ['node', 'services/memory-hub/test/chrome-sync-check.mjs'], cwd=repo,
            input=json.dumps(browser_input), capture_output=True, text=True,
            encoding='utf-8', timeout=180,
        )
        if result.returncode:
            (work / 'browser-failure.txt').write_text(result.stdout + result.stderr, encoding='utf-8')
            raise RuntimeError('Chrome fixture failed; see browser-failure.txt in the ignored evidence directory')
        for line in result.stdout.splitlines():
            passed(line)

    if android and os.environ.get('PB_SYNC_ANDROID_EPOCH_MATRIX') == '1':
        status = json.loads(run(compose + cli + ['vault-status']).stdout)
        android_check(android, matrix_epoch=status['vaultEpoch'])
        passed('API 35 Room: four late HTTPS responses after Hub epoch change, followed by fresh-process verification')

    logs = run(compose + ['logs', '--no-color']).stdout
    sensitive = [a['token'], b['token'], revoked['token'], expired['token'], fixture['operation']['memory']['facts'][1]['value'], 'SYNTHETIC_SQL_MUST_NOT_LOG']
    sensitive += [p.read_text().strip() for p in private.glob('*password')]
    sensitive += [json.loads(p.read_text())['code'] for p in private.glob('*code.json')]
    assert all(value not in logs for value in sensitive)
    passed('service logs exclude synthetic fact body, tokens, pairing codes, passwords and injected SQL error')
finally:
    # The suite only creates/deletes resources in this fixed, dedicated Compose project.
    if owned:
        cleanup = run(compose + ['down', '--volumes', '--remove-orphans'], check=False)
        if cleanup.returncode:
            print('CLEANUP FAILED: inspect dedicated pb023-sync-check resources', flush=True)
    if private.exists():
        assert private.resolve().parent == work.resolve() and work.resolve().is_relative_to(repo.resolve() / 'tmp')
        shutil.rmtree(private)
    ca.unlink(missing_ok=True)
    (work / 'RESULTS.txt').write_text('\n'.join(results) + '\n', encoding='utf-8')
