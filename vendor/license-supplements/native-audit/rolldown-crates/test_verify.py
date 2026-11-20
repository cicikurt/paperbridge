"""Local evidence regression tests; no network or crate execution."""
import json
import pathlib
import shutil
import tempfile
import unittest
from verify import HERE, verify


class EvidenceTests(unittest.TestCase):
    def test_complete_evidence(self):
        self.assertEqual(verify(), (18, 33))

    def test_mutations_fail(self):
        with tempfile.TemporaryDirectory(prefix='paperbridge-crate-evidence-') as temp:
            root = pathlib.Path(temp) / 'evidence'
            shutil.copytree(HERE, root)
            index_path = root / 'evidence-index.json'
            index = json.loads(index_path.read_text(encoding='utf8'))
            notice = root / index['packages'][0]['files'][0]['file']
            original = notice.read_bytes()
            notice.write_bytes(original + b'changed')
            with self.assertRaisesRegex(ValueError, 'text hash mismatch'):
                verify(root)
            notice.write_bytes(original)
            index['packages'][0]['archiveSha256'] = '0' * 64
            index_path.write_text(json.dumps(index), encoding='utf8')
            with self.assertRaisesRegex(ValueError, 'checksum'):
                verify(root)


if __name__ == '__main__':
    unittest.main()
