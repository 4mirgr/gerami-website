"""Publishing-boundary regressions for the isolated Echo frontend importer."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from echo_frontend_adapter import prepare_source, validate_dist


class EchoFrontendAdapterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / 'source'
        self.source.mkdir()
        for name in ('package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts',
                     'playwright.config.ts', 'index.html'):
            (self.source / name).write_text('{}' if name.endswith('.json') else 'fixture')
        (self.source / 'src').mkdir()
        (self.source / 'src/main.tsx').write_text('export const fixture = true;')
        (self.source / 'tests').mkdir()
        (self.source / 'tests/workstation.spec.ts').write_text('export {};')
        media = self.source / 'research/media'
        media.mkdir(parents=True)
        records = []
        for name in ('a4c-normal.webm', 'plax-normal.webm', 'psax-papillary-normal.webm',
                     'plax-color-mr.webm', 'a4c-real.gif', 'plax-color-mr.gif'):
            payload = ('media fixture ' + name).encode()
            (media / name).write_bytes(payload)
            records.append({'path': 'research/media/' + name, 'bytes': len(payload),
                            'sha256': hashlib.sha256(payload).hexdigest(), 'license': 'CC-BY-SA-3.0'})
        (media / 'manifest.json').write_text(json.dumps({'schema_version': 2, 'assets': records}))
        for name in ('ATTRIBUTION.md', 'README.md'):
            (media / name).write_text('CC BY-SA 3.0 fixture')
        fonts = self.source / 'research/fonts'
        fonts.mkdir()
        for name in ('Vazirmatn.woff2', 'OFL.txt', 'README.md'):
            (fonts / name).write_text('font fixture')
        (self.source / 'public').mkdir()
        (self.source / 'public/media').symlink_to('../research/media', target_is_directory=True)
        (self.source / 'public/fonts').symlink_to('../research/fonts', target_is_directory=True)
        self.work = self.root / 'work'

    def output_fixture(self):
        prepare_source(self.source, self.work)
        dist = self.root / 'dist'
        dist.mkdir()
        import shutil
        shutil.copytree(self.source / 'research/media', dist / 'media')
        shutil.copytree(self.source / 'research/fonts', dist / 'fonts')
        (dist / 'assets').mkdir()
        (dist / 'assets/index-abcdefgh.js').write_text('console.log("fixture")')
        (dist / 'assets/index-abcdefgh.css').write_text('@font-face{src:url(/echo/fonts/Vazirmatn.woff2)}')
        (dist / 'index.html').write_text('<div id="root"></div><script type="module" src="/echo/assets/index-abcdefgh.js"></script><link rel="stylesheet" href="/echo/assets/index-abcdefgh.css">')
        return dist

    def test_only_reviewed_inputs_enter_build_copy(self):
        (self.source / '.env').write_text('SECRET=must-not-copy')
        (self.source / 'private').mkdir()
        (self.source / 'private/key.pem').write_text('not-public')
        (self.source / 'node_modules').mkdir()
        (self.source / 'node_modules/unreviewed.js').write_text('not copied')
        prepare_source(self.source, self.work)
        self.assertFalse((self.work / '.env').exists())
        self.assertFalse((self.work / 'private').exists())
        self.assertFalse((self.work / 'node_modules').exists())
        self.assertTrue((self.work / 'public/media/a4c-normal.webm').is_file())
        self.assertEqual((self.source / 'src/main.tsx').read_bytes(), (self.work / 'src/main.tsx').read_bytes())

    def test_unexpected_source_extension_is_rejected(self):
        (self.source / 'src/private.pem').write_text('not-public')
        with self.assertRaisesRegex(ValueError, 'Unreviewed Echo source'):
            prepare_source(self.source, self.work)

    def test_symlinked_code_is_rejected(self):
        (self.source / 'src/main.tsx').unlink()
        (self.source / 'src/main.tsx').symlink_to('../../outside.tsx')
        with self.assertRaisesRegex(ValueError, 'symlink'):
            prepare_source(self.source, self.work)

    def test_only_reviewed_public_symlinks_are_reconstructed(self):
        (self.source / 'public/private.txt').write_text('not-public')
        with self.assertRaisesRegex(ValueError, 'public directory'):
            prepare_source(self.source, self.work)

    def test_media_hash_mismatch_stops_before_build(self):
        (self.source / 'research/media/a4c-normal.webm').write_bytes(b'tampered')
        with self.assertRaisesRegex(ValueError, 'media integrity'):
            prepare_source(self.source, self.work)

    def test_valid_compiled_artifact_passes(self):
        dist = self.output_fixture()
        report = validate_dist(dist, self.source)
        self.assertGreater(report['bytes'], 0)
        self.assertEqual(report['files'], 15)

    def test_source_and_secret_files_cannot_be_published(self):
        dist = self.output_fixture()
        (dist / '.env').write_text('SECRET=unreviewed')
        with self.assertRaisesRegex(ValueError, 'Unreviewed Echo output'):
            validate_dist(dist, self.source)

    def test_output_symlink_is_rejected(self):
        dist = self.output_fixture()
        target = dist / 'fonts/Vazirmatn.woff2'
        target.unlink()
        target.symlink_to(self.source / 'research/fonts/Vazirmatn.woff2')
        with self.assertRaisesRegex(ValueError, 'symlink'):
            validate_dist(dist, self.source)

    def test_missing_real_cine_and_modified_attribution_are_rejected(self):
        dist = self.output_fixture()
        (dist / 'media/a4c-normal.webm').unlink()
        with self.assertRaisesRegex(ValueError, 'missing reviewed'):
            validate_dist(dist, self.source)
        (dist / 'media/a4c-normal.webm').write_bytes((self.source / 'research/media/a4c-normal.webm').read_bytes())
        (dist / 'media/ATTRIBUTION.md').write_text('stripped credits')
        with self.assertRaisesRegex(ValueError, 'changed reviewed'):
            validate_dist(dist, self.source)

    def test_root_absolute_assets_cannot_escape_echo_mount(self):
        dist = self.output_fixture()
        (dist / 'index.html').write_text('<div id="root"></div><script type="module" src="/assets/index-abcdefgh.js"></script>')
        with self.assertRaisesRegex(ValueError, 'escapes /echo/'):
            validate_dist(dist, self.source)

    def test_transfer_budget_is_enforced(self):
        dist = self.output_fixture()
        with (dist / 'assets/index-abcdefgh.js').open('wb') as stream:
            stream.truncate(3 * 1024 * 1024)
        with self.assertRaisesRegex(ValueError, 'compiled transfer budget'):
            validate_dist(dist, self.source)


if __name__ == '__main__':
    unittest.main()
