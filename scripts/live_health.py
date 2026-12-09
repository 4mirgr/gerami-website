"""Read-only production probes. Never authenticate, submit forms or log secrets."""
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError
from urllib.parse import urlsplit, urljoin, parse_qs
from xml.etree import ElementTree

ORIGIN = 'https://drgerami-md.ir'
MAINTENANCE_PAGES = ('/', '/pages/appointments', '/projects', '/topics/pulmonology/')
CHECKS = {
    '/sitemap.xml': b'http://www.sitemaps.org/schemas/sitemap/0.9',
    '/llms.txt': b'/projects#ventilator',
    '/pages/account': b'id="account-forms"',
    '/api/cms/status': b'"configured":true',
    '/respiratory/': b'data-app-entry href="/respiratory/ventilator/"',
    '/intmed/': b'<title>IntMed</title>',
    '/respiratory/spirometry/': b'rel="canonical" href="https://drgerami-md.ir/respiratory/spirometry/"',
    '/respiratory/spirometry/app.mjs': b"from './locale.mjs'",
    '/aus/': b'/aus/assets/',
    '/assets/fonts/Vazirmatn.woff2': b'wOF2',
}


def probe_maintenance(path):
    request = Request(ORIGIN + path, headers={'User-Agent': 'Gerami-Website-Health/1.0', 'Cache-Control': 'no-cache'})
    try:
        with urlopen(request, timeout=20):
            raise RuntimeError(f'Expected the temporary development page: {path}')
    except HTTPError as error:
        with error:
            if (error.code != 503 or b'id="site-maintenance"' not in error.read(100_000)
                    or not error.headers.get('Retry-After') or 'no-store' not in error.headers.get('Cache-Control', '')):
                raise RuntimeError(f'Unexpected maintenance response: {path}') from error
    return f'PASS production maintenance: {path}'


def probe(item):
    path, marker = item
    request = Request(ORIGIN + path, headers={'User-Agent':'Gerami-Website-Health/1.0', 'Cache-Control':'no-cache'})
    with urlopen(request, timeout=20) as response:
        body = response.read(2_000_000)
        if response.status != 200 or marker not in body:
            raise RuntimeError(f'Health check failed: {path}')
    if path == '/sitemap.xml':
        namespace = '{http://www.sitemaps.org/schemas/sitemap/0.9}'
        urls = [loc.text for loc in ElementTree.fromstring(body).findall(f'{namespace}url/{namespace}loc')]
        required = {ORIGIN + path for path in ('/', '/pages/about', '/projects', '/pages/blog', '/topics/', '/respiratory/spirometry/')}
        if not required.issubset(urls) or len(urls) != len(set(urls)):
            raise RuntimeError('Missing canonical pages or duplicate URLs in the sitemap')
    return f'PASS production: {path}'


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


def probe_admin(path):
    request=Request(ORIGIN+path,headers={'User-Agent':'Gerami-Website-Health/1.0','Accept':'text/html','Cache-Control':'no-cache'})
    try:
        with build_opener(NoRedirect).open(request,timeout=20):
            raise RuntimeError(f'Expected the sign-in redirect for {path}')
    except HTTPError as error:
        location=urlsplit(urljoin(ORIGIN+'/',error.headers.get('Location','')))
        if error.code!=302 or location.path not in ('/pages/account','/pages/account.html') or location.scheme!='https' or location.netloc!=urlsplit(ORIGIN).netloc or location.username is not None or location.password is not None:
            raise RuntimeError('Administrator document did not require the local login gate') from error
        if path in ('/respiratory/ventilator/','/echo/') and parse_qs(location.query).get('next') != [path]:
            raise RuntimeError('Educational sign-in lost its return destination')
    return f'PASS production: {path} require authentication'


def probe_echo_media():
    path='/echo/media/a4c-normal.webm'
    request=Request(ORIGIN+path,headers={'User-Agent':'Gerami-Website-Health/1.0','Cache-Control':'no-cache'})
    try:
        with build_opener(NoRedirect).open(request,timeout=20):
            raise RuntimeError('Echo cine must require a verified account')
    except HTTPError as error:
        if error.code!=401 or 'no-store' not in error.headers.get('Cache-Control','') or 'cookie' not in error.headers.get('Vary','').lower():
            raise RuntimeError('Echo cine did not preserve the private account boundary') from error
    return 'PASS production: Echo cine requires authentication and private no-store'


if __name__ == '__main__':
    with ThreadPoolExecutor(max_workers=3) as pool:
        for result in pool.map(probe, CHECKS.items()):
            print(result)
    for path in MAINTENANCE_PAGES:
        print(probe_maintenance(path))
    for path in ('/admin/','/admin/editor.html','/dash/','/respiratory/ventilator/','/echo/'):
        print(probe_admin(path))
    print(probe_echo_media())
