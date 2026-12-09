"""Check the assembled artifact and that imported app files retain their content."""
import argparse
import hashlib
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

from build_cloudflare import STATIC_APPS, STATIC_APP_CHECK
from echo_frontend_adapter import ECHO_CHECKS, validate_dist as validate_echo_dist
from intmed_shared_account_adapter import expected_adapted_files

ROOT = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--site', type=Path, default=ROOT / '_site')
parser.add_argument('--intmed-source', type=Path, required=True)
parser.add_argument('--aus-source', type=Path, required=True)
parser.add_argument('--echo-source', type=Path, required=True)
for name in STATIC_APPS:
    parser.add_argument(f'--{name}-source', type=Path, required=True)
args = parser.parse_args()
site = args.site.resolve()
pins = json.loads((ROOT / 'deploy/projects.json').read_text())
static_entries = {pins[name]['mount'] + '/index.html' for name in (*STATIC_APPS, 'echo')}
errors = []


def digest(path):
    return hashlib.sha256(path.read_bytes()).digest()


class Assets(HTMLParser):
    def __init__(self, include_images=False):
        super().__init__()
        self.refs = []
        self.entries = []
        self.canonical = []
        self.include_images = include_images

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if (tag == 'script' or (tag == 'img' and self.include_images)) and 'src' in attributes:
            self.refs.append(attributes['src'])
        if tag == 'link' and attributes.get('rel') in ('stylesheet', 'icon', 'manifest', 'apple-touch-icon'):
            self.refs.append(attributes.get('href', ''))
        if tag == 'link' and attributes.get('rel') == 'canonical':
            self.canonical.append(attributes.get('href', ''))
        if tag == 'a' and 'data-app-entry' in attributes:
            self.entries.append(attributes.get('href'))


for path in ('index.html', 'projects.html', 'pages/projects.html', 'aus/index.html', 'intmed/index.html',
             'connection-check.html', 'asset-check.html', 'respiratory/index.html', *sorted(static_entries)):
    file = site / path
    is_static_app = path in static_entries
    assets = Assets(include_images=is_static_app)
    assets.feed(file.read_text())
    for reference in assets.refs:
        url = urlsplit(reference)
        if url.scheme or url.netloc:
            errors.append(f'{path}: external entry-point asset {reference}')
            continue
        target = site / unquote(url.path).lstrip('/') if url.path.startswith('/') else file.parent / unquote(url.path)
        if is_static_app and not target.resolve().is_relative_to(file.parent):
            errors.append(f'{path}: asset escapes its mount {reference}')
        if not target.is_file():
            errors.append(f'{path}: missing local asset {reference}')
    expected_entries = {
        'index.html': ['/intmed/', '/echo/'],
        'respiratory/index.html': ['/respiratory/ventilator/', '/respiratory/spirometry/'],
        'projects.html': ['/intmed/', '/echo/', '/respiratory/spirometry/'],
        'pages/projects.html': ['/intmed/', '/echo/', '/respiratory/spirometry/'],
    }
    if path in expected_entries and assets.entries != expected_entries[path]:
        errors.append(f'{path}: project buttons must stay on the preview/production origin')
    if path == 'projects.html' and assets.canonical != ['https://drgerami-md.ir/projects']:
        errors.append('Storefront canonical must match /projects')
    if path == 'respiratory/spirometry/index.html':
        if assets.canonical != ['https://drgerami-md.ir/respiratory/spirometry/']:
            errors.append(f'{path}: expected the published course as its canonical URL')
        for style in ('styles.css', 'notebook.css'):
            stylesheet = file.parent / style
            if stylesheet.is_file():
                version = digest(stylesheet).hex()[:12]
                if f'./{style}?v={version}' not in assets.refs:
                    errors.append(f'{path}: {style} URL must carry its content fingerprint')

# IntMed retains original bytes except the scoped worker and reviewed account
# adapter. Reconstruct the expected public files from the pinned source.
expected_intmed = expected_adapted_files(args.intmed_source)
for target in (site / 'intmed').rglob('*'):
    if target.is_file() and target != site / 'intmed/sw.js':
        relative = target.relative_to(site / 'intmed').as_posix()
        original = args.intmed_source / 'docs' / relative
        expected = expected_intmed.get(relative)
        if expected is not None:
            unchanged = hashlib.sha256(expected).digest() == digest(target)
        else:
            unchanged = original.is_file() and digest(original) == digest(target)
        if not unchanged:
            errors.append(f'Imported IntMed file changed: {target.relative_to(site)}')
for relative in expected_intmed:
    if not (site / 'intmed' / relative).is_file():
        errors.append('Missing reviewed IntMed shared-account output: ' + relative)

# AUS is compiled from its pinned React source; only dist assets belong here.
aus = site / 'aus'
if 'id="root"' not in (aus / 'index.html').read_text():
    errors.append('AUS must contain the authenticated React entry point')
if not (aus / 'assets').is_dir() or (aus / 'app.js').exists() or (aus / 'data/tasks.json').exists():
    errors.append('AUS must publish the authenticated build, never the old static dashboard')
for forbidden in ('cloud', 'src', 'tests', 'private', 'node_modules', 'wrangler.jsonc', 'package.json'):
    if (aus / forbidden).exists():
        errors.append(f'Nonpublic AUS source published: {forbidden}')

try:
    validate_echo_dist(site / pins['echo']['mount'], args.echo_source)
except (ValueError, OSError) as error:
    errors.append('Echo artifact validation failed: ' + str(error))

for name, files in STATIC_APPS.items():
    spec = pins[name]
    mount = site / spec['mount']
    published = {file.relative_to(mount).as_posix() for file in mount.rglob('*') if file.is_file()}
    if published != set(files):
        errors.append(f'{name} artifact differs from the reviewed public file allowlist')
    source = getattr(args, f'{name}_source') / spec['public_directory']
    for filename in published.intersection(files):
        original = source / filename
        if not original.is_file() or digest(original) != digest(mount / filename):
            errors.append(f'Imported {name} file changed: {filename}')

manifest = json.loads((site / 'intmed/manifest.webmanifest').read_text())
if manifest['start_url'] != './' or manifest['scope'] != './':
    errors.append('IntMed install manifest no longer supports subpaths')
report = json.loads((site / 'build-info.json').read_text())
if report['projects'] != pins:
    errors.append('Build pins differ from deployment manifest')
expected_intmed_hashes = {name: hashlib.sha256(payload).hexdigest() for name, payload in expected_intmed.items()}
if report.get('intmed_shared_account_files') != expected_intmed_hashes:
    errors.append('IntMed shared-account adapter outputs differ from the pinned reconstruction')
redirects = (site / '_redirects').read_text()
if (not (site / '404.html').is_file()
        or any(f'/{mount} /{mount}/ 308' not in redirects for mount in ('intmed', pins['echo']['mount'], *(pins[name]['mount'] for name in STATIC_APPS)))
        or (site / 'spirometry').exists()
        or any(line.split()[:1] == ['/aus'] for line in redirects.splitlines())):
    errors.append('Missing routing configuration')
if report.get('aus_checks') != ['--test tests/cloud_auth.mjs']:
    errors.append('AUS authentication and owner-isolation release checks were not recorded')
if report.get('echo_checks') != ECHO_CHECKS:
    errors.append('Echo lint, type, model and mounted-build release checks were not recorded')
headers = (site / '_headers').read_text()
for path in ('/echo', '/echo/*'):
    if f'{path}\n  Cache-Control: private, no-store\n  Vary: Cookie\n  X-Robots-Tag: noindex, nofollow\n' not in headers:
        errors.append('Echo access-gated documents and cine must not use a shared cache')
for name in STATIC_APPS:
    if report.get(f'{name}_checks') != [' '.join(STATIC_APP_CHECK)]:
        errors.append(f'{name} simulation release checks were not recorded')
routes = json.loads((site / '_routes.json').read_text())
if routes != {'version': 1, 'include': ['/*'], 'exclude': ['/aus/assets/*', '/aus/fonts/*']}:
    errors.append('Protected documents and encoded aliases must pass the server access gate')
for asset in (aus / 'assets').glob('*'):
    if not asset.is_file() or not re.fullmatch(r'[A-Za-z0-9_-]+-[A-Z0-9]{8}\.(?:js|css)', asset.name):
        errors.append(f'Only fingerprinted compiled files may use the AUS immutable asset route: {asset.name}')
if any(path.name == '.git' for path in site.rglob('*')):
    errors.append('Git metadata must not be published')
if errors:
    raise SystemExit('\n'.join(errors))
print('PASS: local entry assets, same-origin project buttons, pinned AUS and Echo builds, unchanged Ventilator and Spirometry public files, restricted API routes, IntMed manifest and scoped worker.')
