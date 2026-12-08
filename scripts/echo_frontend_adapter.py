"""Build only the reviewed Echo frontend under /echo/ in a disposable copy.

No upstream checkout is installed into, rewritten, or published. Media and font
licenses retain their original bytes. The website's middleware owns authentication;
this adapter neither provisions accounts nor changes the independent applications.
"""
from __future__ import annotations

import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import unquote, urljoin, urlsplit
import warnings

BASE = '/echo/'
ROOT_FILES = ('package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts',
              'playwright.config.ts', 'index.html')
CINE_STEMS = (
    'a4c-normal', 'plax-normal', 'psax-papillary-normal', 'plax-color-mr',
    'a2c-normal', 'a3c-normal', 'a5c-normal', 'psax-apical-normal',
    'subcostal-normal', 'suprasternal-normal',
)
CINE_FILES = tuple(f'{stem}.{ext}' for stem in CINE_STEMS for ext in ('webm', 'mp4', 'jpg'))
MEDIA_FILES = (*CINE_FILES, 'a4c-real.gif', 'plax-color-mr.gif', 'manifest.json',
               'ATTRIBUTION.md', 'README.md')
FONT_FILES = ('Vazirmatn.woff2', 'Vazirmatn-Regular.woff', 'Vazirmatn-Bold.woff',
              'OFL.txt', 'README.md')
VOLUME_FILES = tuple(f'vol-a-aw1-p{phase:02}.jpg' for phase in range(8))
VOLUME_MANIFEST = 'docs/research/volume-assets.json'
VOLUME_SOURCE = {
    'source': 'https://doi.org/10.5281/zenodo.30999',
    'sourceArchive': 'vol_A_aw_1.tar.gz',
    'sourceArchiveSha256': '002c159c498e923c94c37828cf4554bb4c2e1a48b285f9630c06fea98f3797c2',
    'license': 'CC0-1.0',
}
PUBLIC_GROUPS = {'media': MEDIA_FILES, 'fonts': FONT_FILES, 'volume': VOLUME_FILES}
PUBLIC_FILES = tuple(f'{group}/{name}' for group, files in PUBLIC_GROUPS.items() for name in files)
SOURCE_EXTENSIONS = {'.ts', '.tsx', '.css'}
MAX_FILE_BYTES = 4 * 1024 * 1024
MAX_NON_VOLUME_BYTES = 8 * 1024 * 1024
MAX_COMPILED_BYTES = 2 * 1024 * 1024
# First phase 294,307 bytes, complete optional eight-phase study 2,350,085 bytes.
MAX_PHASE_BYTES = 320 * 1024
VOLUME_TARGET_BYTES = 2304 * 1024
MAX_VOLUME_BYTES = 2432 * 1024
CHECK_COMMANDS = (
    ('npm', 'run', 'lint'), ('npm', 'run', 'check'), ('npm', 'test'),
    ('npm', 'run', 'build', '--', '--base=' + BASE),
)
ECHO_CHECKS = [' '.join(command) for command in CHECK_COMMANDS]


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _regular_file(path):
    if path.is_symlink() or any(parent.is_symlink() for parent in path.parents):
        raise ValueError(f'Echo input/output symlink is not allowed: {path.name}')
    if not path.is_file():
        raise ValueError(f'Echo missing reviewed file: {path.name}')


def _source_volume_integrity(source):
    manifest_path = source / VOLUME_MANIFEST
    _regular_file(manifest_path)
    manifest = json.loads(manifest_path.read_text())
    if not isinstance(manifest, dict) or any(manifest.get(k) != v for k, v in VOLUME_SOURCE.items()):
        raise ValueError('Echo volume provenance differs from the reviewed CC0 source')
    atlases = manifest.get('atlases')
    if (not isinstance(atlases, list) or not all(isinstance(atlas, dict) for atlas in atlases)
            or tuple(atlas.get('file') for atlas in atlases) != VOLUME_FILES):
        raise ValueError('Echo volume manifest must describe exactly the eight reviewed phases in order')
    for atlas in atlases:
        path = source / 'research' / 'volume' / atlas['file']
        _regular_file(path)
        if path.stat().st_size != atlas.get('bytes') or digest(path) != atlas.get('sha256'):
            raise ValueError('Echo volume phase integrity differs from its manifest: ' + path.name)


def _source_media_integrity(source):
    _source_volume_integrity(source)
    manifest = json.loads((source / 'research/media/manifest.json').read_text())
    expected = {'research/media/' + name for name in MEDIA_FILES if name.endswith(('.webm', '.gif', '.mp4', '.jpg'))}
    assets = manifest.get('assets') if isinstance(manifest, dict) else None
    if (not isinstance(assets, list) or not all(isinstance(asset, dict) for asset in assets)
            or manifest.get('schema_version') != 2 or len(assets) != len(expected)
            or {asset.get('path') for asset in assets} != expected):
        raise ValueError('Echo media manifest differs from the reviewed asset collection')
    for asset in manifest['assets']:
        path = source / asset['path']
        _regular_file(path)
        if asset.get('license') != 'CC-BY-SA-3.0':
            raise ValueError('Echo media license changed; review the new source before publishing')
        if path.suffix == '.webm':
            stem = asset['path'].rsplit('.', 1)[0]
            if asset.get('fallback_path') != stem + '.mp4' or asset.get('poster_path') != stem + '.jpg':
                raise ValueError('Echo media variant links differ from their reviewed clinical cine: ' + path.name)
        if path.suffix in {'.mp4', '.jpg'} and asset.get('derived_from') != asset['path'].rsplit('.', 1)[0] + '.webm':
            raise ValueError('Echo derivative parent differs from its reviewed original cine: ' + path.name)
        formats = {
            '.mp4': {'media_kind': 'cine', 'format': 'video/mp4', 'codec': 'h264',
                     'profile': 'Constrained Baseline', 'level': 31, 'pixel_format': 'yuv420p'},
            '.jpg': {'media_kind': 'poster', 'format': 'image/jpeg', 'frame_index': 0,
                     'source_timestamp_seconds': 0},
        }
        if (path.suffix in formats and
                (any(asset.get(key) != value for key, value in formats[path.suffix].items())
                 or (path.suffix == '.jpg' and any(key in asset for key in ('duration_seconds', 'frame_rate', 'frames'))))):
            raise ValueError('Echo derivative format differs from the reviewed compatible media: ' + path.name)
        if path.stat().st_size != asset.get('bytes') or digest(path) != asset.get('sha256'):
            raise ValueError('Echo media integrity differs from its manifest: ' + path.name)


def prepare_source(source: Path, destination: Path) -> Path:
    """Copy the explicit frontend input set; reconstruct only reviewed public links."""
    source, destination = Path(source).resolve(), Path(destination).resolve()
    if destination == source or source in destination.parents or destination in source.parents:
        raise ValueError('Echo build copy must be separate from the source checkout')
    if destination.exists() and any(destination.iterdir()):
        raise ValueError('Echo build copy must be empty')
    destination.mkdir(parents=True, exist_ok=True)
    for name in (*ROOT_FILES, VOLUME_MANIFEST):
        original = source / name
        _regular_file(original)
        (destination / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(original, destination / name)
    for directory in ('src', 'tests'):
        original = source / directory
        if original.is_symlink() or not original.is_dir():
            raise ValueError('Echo source directory is missing or a symlink: ' + directory)
        for path in sorted(original.rglob('*')):
            if path.is_symlink():
                raise ValueError('Echo source symlink is not allowed: ' + str(path.relative_to(source)))
            if path.is_dir():
                if path.name.startswith('.'):
                    raise ValueError('Unreviewed Echo source directory: ' + str(path.relative_to(source)))
                continue
            if path.suffix not in SOURCE_EXTENSIONS or any(part.startswith('.') for part in path.relative_to(original).parts):
                raise ValueError('Unreviewed Echo source file: ' + str(path.relative_to(source)))
            target = destination / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
    public = source / 'public'
    if public.is_symlink() or not public.is_dir() or {p.name for p in public.iterdir()} != set(PUBLIC_GROUPS):
        raise ValueError('Echo public directory differs from the reviewed media, fonts and volume links')
    (destination / 'public').mkdir()
    for name, files in PUBLIC_GROUPS.items():
        folder = source / 'research' / name
        if folder.is_symlink() or not folder.is_dir() or {p.name for p in folder.iterdir()} != set(files):
            raise ValueError('Echo research directory differs from reviewed files: ' + name)
        link = public / name
        if not link.is_symlink() or link.readlink().as_posix() != '../research/' + name or link.resolve() != folder.resolve():
            raise ValueError('Echo public directory link changed: ' + name)
        target = destination / 'research' / name
        target.mkdir(parents=True)
        for filename in files:
            original = folder / filename
            _regular_file(original)
            shutil.copyfile(original, target / filename)
        # Construct known links ourselves; never copy arbitrary upstream links.
        (destination / 'public' / name).symlink_to('../research/' + name, target_is_directory=True)
    _source_media_integrity(destination)
    return destination


class _EntryAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.references = []
        self.root = False
        self.script = False
        self.inline_styles = []
        self.in_style = False

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if attributes.get('id') == 'root':
            self.root = True
        if tag == 'style':
            self.in_style = True
        if tag == 'script':
            if attributes.get('src'):
                self.references.append(attributes['src'])
                if attributes.get('type') == 'module':
                    self.script = True
            else:
                raise ValueError('Echo output must use compiled local modules, not inline script')
        if tag == 'link' and attributes.get('rel') in {'stylesheet', 'modulepreload', 'preload', 'icon'}:
            self.references.append(attributes.get('href', ''))
        if tag in {'video', 'source', 'img'} and attributes.get('src'):
            self.references.append(attributes['src'])
        if tag == 'video' and attributes.get('poster'):
            self.references.append(attributes['poster'])
        if tag == 'a':
            target = urlsplit(attributes.get('href', ''))
            # Ordinary outbound attribution remains a link, never an embedded
            # resource. Local basic-viewer downloads must stay within /echo/.
            if not target.scheme and not target.netloc and target.path.endswith(('.mp4', '.webm', '.jpg')):
                self.references.append(attributes['href'])

    def handle_endtag(self, tag):
        if tag == 'style':
            self.in_style = False

    def handle_data(self, data):
        if self.in_style:
            self.inline_styles.append(data)


def _local_asset(reference, parent, output):
    parts = urlsplit(reference)
    resolved = urlsplit(urljoin('https://echo.invalid' + BASE + parent, reference))
    decoded = unquote(resolved.path)
    if parts.scheme or parts.netloc or not decoded.startswith(BASE):
        raise ValueError('Echo entry asset escapes /echo/: ' + reference)
    target = output / decoded[len(BASE):]
    if not target.resolve().is_relative_to(output.resolve()) or not target.is_file():
        raise ValueError('Echo entry asset is missing or escapes /echo/: ' + reference)


def validate_dist(output: Path, source: Path) -> dict:
    """Reject unreviewed output, changed licenses/media, escaped assets, and size drift."""
    output, source = Path(output).resolve(), Path(source).resolve()
    if not output.is_dir():
        raise ValueError('Echo build output is missing')
    _source_media_integrity(source)
    total, compiled, volume, names = 0, 0, 0, set()
    for path in sorted(output.rglob('*')):
        if path.is_symlink():
            raise ValueError('Echo output symlink is not allowed: ' + str(path.relative_to(output)))
        if path.is_dir():
            if path.relative_to(output).as_posix() not in {'assets', *PUBLIC_GROUPS}:
                raise ValueError('Unreviewed Echo output directory: ' + str(path.relative_to(output)))
            continue
        relative = path.relative_to(output).as_posix()
        if relative not in {'index.html', *PUBLIC_FILES} and not re.fullmatch(r'assets/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.(?:js|css)', relative):
            raise ValueError('Unreviewed Echo output file: ' + relative)
        names.add(relative)
        size = path.stat().st_size
        if size > MAX_FILE_BYTES:
            raise ValueError('Echo single-file transfer budget exceeded: ' + relative)
        total += size
        if relative.startswith('assets/'):
            compiled += size
        if relative.startswith('volume/'):
            if size > MAX_PHASE_BYTES:
                raise ValueError('Echo volume phase transfer budget exceeded: ' + relative)
            volume += size
    for required in ('index.html', *PUBLIC_FILES):
        if required not in names:
            raise ValueError('Echo missing reviewed output: ' + required)
    if compiled > MAX_COMPILED_BYTES:
        raise ValueError('Echo compiled transfer budget exceeded')
    if total - volume > MAX_NON_VOLUME_BYTES:
        raise ValueError('Echo non-volume transfer budget exceeded')
    if volume > MAX_VOLUME_BYTES:
        raise ValueError('Echo volume study transfer budget exceeded')
    if volume > VOLUME_TARGET_BYTES:
        warnings.warn(f'Echo volume is {volume} bytes, above its {VOLUME_TARGET_BYTES}-byte target')
    for relative in PUBLIC_FILES:
        original = source / 'research' / relative
        _regular_file(original)
        if digest(original) != digest(output / relative):
            raise ValueError('Echo changed reviewed media/font/attribution: ' + relative)
    parser = _EntryAssets()
    parser.feed((output / 'index.html').read_text())
    if not parser.root or not parser.script:
        raise ValueError('Echo output must contain its React root and compiled module entry')
    for reference in parser.references:
        _local_asset(reference, 'index.html', output)
    stylesheets = [(stylesheet.read_text(), 'assets/' + stylesheet.name) for stylesheet in (output / 'assets').glob('*.css')]
    stylesheets.append((''.join(parser.inline_styles), 'index.html'))
    for css, parent in stylesheets:
        for reference in re.findall(r'url\(\s*[\'"]?([^\s)\'"]+)', css):
            if reference.startswith('data:'):
                continue
            _local_asset(reference, parent, output)
    if not any(name.startswith('assets/') and name.endswith('.js') for name in names):
        raise ValueError('Echo compiled JavaScript is missing')
    return {'files': len(names), 'bytes': total, 'compiled_bytes': compiled, 'volume_bytes': volume}


def prepare_and_build(source: Path, output: Path) -> dict:
    """Run the pinned dependency and source gates in isolation; publish reviewed dist only."""
    source, output = Path(source).resolve(), Path(output).resolve()
    if output == source or source in output.parents or output in source.parents:
        raise ValueError('Echo output must be separate from source checkout')
    if output.exists() and any(output.iterdir()):
        raise ValueError('Echo output must be empty')
    with tempfile.TemporaryDirectory(prefix='gerami-echo-frontend-') as temporary:
        work = prepare_source(source, Path(temporary) / 'frontend')
        # Never inherit accidental Vite values from a website deployment environment.
        environment = {key: value for key, value in os.environ.items() if not key.startswith('VITE_')}
        subprocess.run(['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], cwd=work, env=environment, check=True)
        for command in CHECK_COMMANDS:
            subprocess.run(command, cwd=work, env=environment, check=True)
        report = validate_dist(work / 'dist', source)
        shutil.copytree(work / 'dist', output, dirs_exist_ok=True)
    return {**report, 'checks': ECHO_CHECKS}
