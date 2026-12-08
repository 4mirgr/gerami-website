"""Publishing-boundary regressions for the isolated Echo frontend importer."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from echo_frontend_adapter import (CINE_FILES, VOLUME_FILES, VOLUME_MANIFEST, VOLUME_SOURCE,
                                   prepare_source, validate_dist)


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
        for name in (*CINE_FILES, 'a4c-real.gif', 'plax-color-mr.gif'):
            payload = ('media fixture ' + name).encode()
            (media / name).write_bytes(payload)
            records.append({'path': 'research/media/' + name, 'bytes': len(payload),
                            'sha256': hashlib.sha256(payload).hexdigest(), 'license': 'CC-BY-SA-3.0'})
            if name.endswith('.webm'):
                stem = 'research/media/' + name.rsplit('.', 1)[0]
                records[-1].update(fallback_path=stem + '.mp4', poster_path=stem + '.jpg')
            if name.endswith(('.mp4', '.jpg')):
                records[-1]['derived_from'] = 'research/media/' + name.rsplit('.', 1)[0] + '.webm'
                if name.endswith('.mp4'):
                    records[-1].update(media_kind='cine', format='video/mp4', codec='h264',
                                       profile='Constrained Baseline', level=31, pixel_format='yuv420p')
                else:
                    records[-1].update(media_kind='poster', format='image/jpeg', frame_index=0,
                                       source_timestamp_seconds=0)
        (media / 'manifest.json').write_text(json.dumps({'schema_version': 2, 'assets': records}))
        for name in ('ATTRIBUTION.md', 'README.md'):
            (media / name).write_text('CC BY-SA 3.0 fixture')
        fonts = self.source / 'research/fonts'
        fonts.mkdir()
        for name in ('Vazirmatn.woff2', 'Vazirmatn-Regular.woff', 'Vazirmatn-Bold.woff', 'OFL.txt', 'README.md'):
            (fonts / name).write_text('font fixture')
        volume = self.source / 'research/volume'
        volume.mkdir()
        atlases = []
        for name in VOLUME_FILES:
            data = name.encode()
            (volume / name).write_bytes(data)
            atlases.append({'file': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
        self.volume_manifest = self.source / VOLUME_MANIFEST
        self.volume_manifest.parent.mkdir(parents=True)
        self.volume_manifest.write_text(json.dumps({**VOLUME_SOURCE, 'atlases': atlases}))
        (self.source / 'public').mkdir()
        (self.source / 'public/media').symlink_to('../research/media', target_is_directory=True)
        (self.source / 'public/fonts').symlink_to('../research/fonts', target_is_directory=True)
        (self.source / 'public/volume').symlink_to('../research/volume', target_is_directory=True)
        self.work = self.root / 'work'

    def output_fixture(self):
        prepare_source(self.source, self.work)
        dist = self.root / 'dist'
        dist.mkdir()
        import shutil
        shutil.copytree(self.source / 'research/media', dist / 'media')
        shutil.copytree(self.source / 'research/fonts', dist / 'fonts')
        shutil.copytree(self.source / 'research/volume', dist / 'volume')
        (dist / 'assets').mkdir()
        (dist / 'assets/index-abcdefgh.js').write_text('console.log("fixture")')
        (dist / 'assets/index-abcdefgh.css').write_text('@font-face{src:url(/echo/fonts/Vazirmatn-Regular.woff)}@font-face{src:url(/echo/fonts/Vazirmatn-Bold.woff)}@font-face{src:url(/echo/fonts/Vazirmatn.woff2)}')
        (dist / 'index.html').write_text('<style>@font-face{font-family:EchoFallback;src:url(/echo/fonts/Vazirmatn-Regular.woff)}</style><div id="root"></div><section id="compatibility-fallback"><video poster="/echo/media/a4c-normal.jpg"><source src="/echo/media/a4c-normal.mp4" type="video/mp4"><source src="/echo/media/a4c-normal.webm" type="video/webm"></video><img src="/echo/media/a4c-normal.jpg" loading="lazy"><a href="/echo/media/a4c-normal.mp4">Open cine</a><a href="https://commons.wikimedia.org/wiki/File:A4C_normal.webm">Original source</a></section><script type="module" src="/echo/assets/index-abcdefgh.js"></script><link rel="stylesheet" href="/echo/assets/index-abcdefgh.css">')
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
        self.assertEqual(report['volume_bytes'], sum(len(name.encode()) for name in VOLUME_FILES))
        for relative in ('media/a4c-normal.mp4', 'media/plax-normal.jpg',
                         'fonts/Vazirmatn-Regular.woff', 'fonts/Vazirmatn-Bold.woff',
                         'volume/vol-a-aw1-p00.jpg', 'volume/vol-a-aw1-p07.jpg'):
            self.assertEqual((dist / relative).read_bytes(), (self.source / 'research' / relative).read_bytes())

    def test_derivative_parent_must_be_the_corresponding_original_cine(self):
        manifest_path = self.source / 'research/media/manifest.json'
        manifest = json.loads(manifest_path.read_text())
        next(asset for asset in manifest['assets'] if asset['path'].endswith('a4c-normal.mp4'))['derived_from'] = 'research/media/plax-color-mr.webm'
        manifest_path.write_text(json.dumps(manifest))
        with self.assertRaisesRegex(ValueError, 'derivative parent'):
            prepare_source(self.source, self.work)

    def test_reference_variant_links_cannot_change_the_selected_clinical_cine(self):
        manifest_path = self.source / 'research/media/manifest.json'
        original = manifest_path.read_text()
        for field, value in (('fallback_path', 'research/media/plax-color-mr.mp4'),
                             ('poster_path', 'research/media/plax-color-mr.jpg')):
            with self.subTest(field=field):
                manifest = json.loads(original)
                next(asset for asset in manifest['assets'] if asset['path'].endswith('a4c-normal.webm'))[field] = value
                manifest_path.write_text(json.dumps(manifest))
                with self.assertRaisesRegex(ValueError, 'variant links'):
                    prepare_source(self.source, self.root / field)
        manifest_path.write_text(original)

    def test_duplicate_manifest_record_cannot_masquerade_as_reviewed_collection(self):
        manifest_path = self.source / 'research/media/manifest.json'
        manifest = json.loads(manifest_path.read_text())
        manifest['assets'].append(manifest['assets'][0].copy())
        manifest_path.write_text(json.dumps(manifest))
        with self.assertRaisesRegex(ValueError, 'manifest differs'):
            prepare_source(self.source, self.work)

    def test_derivatives_cannot_claim_an_unreviewed_codec_or_poster_role(self):
        manifest_path = self.source / 'research/media/manifest.json'
        original = manifest_path.read_text()
        for filename, field, value in (('a4c-normal.mp4', 'codec', 'hevc'),
                                       ('a4c-normal.mp4', 'pixel_format', 'yuv444p'),
                                       ('a4c-normal.jpg', 'media_kind', 'cine'),
                                       ('a4c-normal.jpg', 'frame_index', 5)):
            with self.subTest(filename=filename, field=field):
                manifest = json.loads(original)
                next(asset for asset in manifest['assets'] if asset['path'].endswith(filename))[field] = value
                manifest_path.write_text(json.dumps(manifest))
                with self.assertRaisesRegex(ValueError, 'derivative format'):
                    prepare_source(self.source, self.root / (filename + field))
        manifest_path.write_text(original)

    def test_reviewed_derivative_and_font_bytes_cannot_change(self):
        dist = self.output_fixture()
        for relative in ('media/a4c-normal.mp4', 'media/a4c-normal.jpg', 'fonts/Vazirmatn-Bold.woff',
                         'volume/vol-a-aw1-p00.jpg'):
            with self.subTest(relative=relative):
                published = dist / relative
                original = published.read_bytes()
                published.write_bytes(b'tampered derivative or font')
                with self.assertRaisesRegex(ValueError, 'changed reviewed'):
                    validate_dist(dist, self.source)
                published.write_bytes(original)

    def test_unreviewed_mp4_poster_and_font_names_are_rejected(self):
        dist = self.output_fixture()
        for relative in ('media/unreviewed.mp4', 'media/unreviewed.jpg', 'fonts/Unreviewed.woff',
                         'volume/vol-a-aw1-p08.jpg', 'volume/vol_A_aw_1.raw'):
            with self.subTest(relative=relative):
                extra = dist / relative
                extra.write_bytes(b'not reviewed')
                with self.assertRaisesRegex(ValueError, 'Unreviewed Echo output'):
                    validate_dist(dist, self.source)
                extra.unlink()

    def test_only_ordered_reviewed_volume_files_and_provenance_are_accepted(self):
        manifest = json.loads(self.volume_manifest.read_text())
        invalid = [
            ({'license': 'CC-BY-NC-4.0'}, 'provenance'),
            ({'sourceArchiveSha256': 'wrong'}, 'provenance'),
            ({'atlases': manifest['atlases'][:-1]}, 'eight reviewed phases'),
            ({'atlases': list(reversed(manifest['atlases']))}, 'eight reviewed phases'),
        ]
        for index, (changes, error) in enumerate(invalid):
            with self.subTest(changes=changes):
                self.volume_manifest.write_text(json.dumps({**manifest, **changes}))
                with self.assertRaisesRegex(ValueError, error):
                    prepare_source(self.source, self.root / str(index))
        self.volume_manifest.write_text(json.dumps(manifest))
        (self.source / 'research/volume' / VOLUME_FILES[0]).write_bytes(b'tampered')
        with self.assertRaisesRegex(ValueError, 'volume phase integrity'):
            prepare_source(self.source, self.work)

    def test_volume_source_folder_cannot_include_other_research_material(self):
        (self.source / 'research/volume/scan.mhd').write_text('unreviewed')
        with self.assertRaisesRegex(ValueError, 'research directory differs'):
            prepare_source(self.source, self.work)

    def test_volume_has_separate_per_phase_and_whole_study_budgets(self):
        dist = self.output_fixture()
        with patch('echo_frontend_adapter.VOLUME_TARGET_BYTES', 1):
            with self.assertWarnsRegex(UserWarning, 'above its .* target'):
                validate_dist(dist, self.source)
        with patch('echo_frontend_adapter.MAX_VOLUME_BYTES', 1):
            with self.assertRaisesRegex(ValueError, 'volume study transfer budget'):
                validate_dist(dist, self.source)
        with patch('echo_frontend_adapter.MAX_PHASE_BYTES', 1):
            with self.assertRaisesRegex(ValueError, 'volume phase transfer budget'):
                validate_dist(dist, self.source)

    def test_artifact_verification_also_checks_source_manifest_integrity(self):
        dist = self.output_fixture()
        relative = 'media/a4c-normal.mp4'
        (self.source / 'research' / relative).write_bytes(b'tampered source')
        (dist / relative).write_bytes(b'tampered source')
        with self.assertRaisesRegex(ValueError, 'media integrity'):
            validate_dist(dist, self.source)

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

    def test_basic_viewer_media_and_fonts_cannot_escape_echo_mount(self):
        dist = self.output_fixture()
        original = (dist / 'index.html').read_text()
        for local, escaped in (('poster="/echo/media/a4c-normal.jpg"', 'poster="https://external.test/a4c-normal.jpg"'),
                               ('src="/echo/media/a4c-normal.mp4"', 'src="/media/a4c-normal.mp4"'),
                               ('src="/echo/media/a4c-normal.jpg"', 'src="https://external.test/a4c-normal.jpg"'),
                               ('href="/echo/media/a4c-normal.mp4"', 'href="/media/a4c-normal.mp4"'),
                               ('url(/echo/fonts/Vazirmatn-Regular.woff)', 'url(/fonts/Vazirmatn-Regular.woff)')):
            with self.subTest(escaped=escaped):
                (dist / 'index.html').write_text(original.replace(local, escaped))
                with self.assertRaisesRegex(ValueError, 'escapes /echo/'):
                    validate_dist(dist, self.source)
        (dist / 'index.html').write_text(original)

    def test_basic_viewer_does_not_allow_inline_javascript(self):
        dist = self.output_fixture()
        with (dist / 'index.html').open('a') as output:
            output.write('<script nomodule>alert("unreviewed")</script>')
        with self.assertRaisesRegex(ValueError, 'not inline script'):
            validate_dist(dist, self.source)

    def test_transfer_budget_is_enforced(self):
        dist = self.output_fixture()
        with (dist / 'assets/index-abcdefgh.js').open('wb') as stream:
            stream.truncate(3 * 1024 * 1024)
        with self.assertRaisesRegex(ValueError, 'compiled transfer budget'):
            validate_dist(dist, self.source)


if __name__ == '__main__':
    unittest.main()
