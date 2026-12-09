import unittest
from unittest.mock import MagicMock, patch
from live_health import CHECKS, probe, probe_maintenance, probe_admin, probe_echo_media
from urllib.error import HTTPError
from io import BytesIO


class LiveHealth(unittest.TestCase):
    def response(self, body):
        context = MagicMock()
        context.__enter__.return_value.status = 200
        context.__enter__.return_value.read.return_value = body
        return context

    def test_valid_intmed_document_does_not_require_explicit_html_tag(self):
        with patch('live_health.urlopen', return_value=self.response(b'<meta charset="utf-8"><title>IntMed</title>')):
            self.assertEqual(probe(('/intmed/', CHECKS['/intmed/'])), 'PASS production: /intmed/')

    def test_an_unrelated_success_page_is_still_rejected(self):
        with patch('live_health.urlopen', return_value=self.response(b'<html><title>Unavailable</title></html>')):
            with self.assertRaises(RuntimeError):
                probe(('/intmed/', CHECKS['/intmed/']))

    def test_maintenance_requires_branded_temporary_response(self):
        headers = {'Retry-After': '3600', 'Cache-Control': 'no-store'}
        for status, body, valid in [(503, b'<main id="site-maintenance">', True),
                                    (503, b'Bad gateway', False),
                                    (502, b'<main id="site-maintenance">', False)]:
            error = HTTPError('https://drgerami-md.ir/', status, 'fixture', headers, BytesIO(body))
            with self.subTest(status=status, body=body), patch('live_health.urlopen', side_effect=error):
                if valid:
                    self.assertIn('PASS', probe_maintenance('/'))
                else:
                    with self.assertRaises(RuntimeError):
                        probe_maintenance('/')

    def test_partial_sitemap_is_reported(self):
        sample=b'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://drgerami-md.ir/</loc></url></urlset>'
        with patch('live_health.urlopen', return_value=self.response(sample)):
            with self.assertRaises(RuntimeError):
                probe(('/sitemap.xml', CHECKS['/sitemap.xml']))

    def test_aus_requires_its_mounted_application_assets(self):
        with patch('live_health.urlopen', return_value=self.response(b'<script src="/aus/assets/app.js"></script>')):
            self.assertEqual(probe(('/aus/', CHECKS['/aus/'])), 'PASS production: /aus/')

    def test_spirometry_document_and_module_require_course_markers(self):
        for path in ('/respiratory/spirometry/', '/respiratory/spirometry/app.mjs'):
            with self.subTest(path=path):
                with patch('live_health.urlopen', return_value=self.response(CHECKS[path])):
                    self.assertEqual(probe((path, CHECKS[path])), 'PASS production: ' + path)
                with patch('live_health.urlopen', return_value=self.response(b'<html>Unexpected content</html>')):
                    with self.assertRaises(RuntimeError):
                        probe((path, CHECKS[path]))

    def test_admin_health_accepts_only_the_local_login_gate(self):
        redirect=HTTPError('https://drgerami-md.ir/admin/',302,'redirect',{'Location':'/pages/account.html?next=%2Fadmin%2F'},BytesIO())
        with patch('live_health.build_opener') as opener:
            opener.return_value.open.side_effect=redirect
            self.assertIn('require authentication',probe_admin('/admin/'))

    def test_public_admin_shell_or_external_login_redirect_fails_health(self):
        with patch('live_health.build_opener') as opener:
            opener.return_value.open.return_value=self.response(b'private-editor-document')
            with self.assertRaises(RuntimeError):probe_admin('/admin/')
            for target in ['https://evil.test/admin/login.html','http://drgerami-md.ir/admin/login.html','javascript:/admin/login.html','https://user@drgerami-md.ir/admin/login.html']:
                opener.return_value.open.side_effect=HTTPError('https://drgerami-md.ir/admin/',302,'redirect',{'Location':target},BytesIO())
                with self.assertRaises(RuntimeError):probe_admin('/admin/')

    def test_echo_return_destination_and_media_privacy_are_required(self):
        with patch('live_health.build_opener') as opener:
            opener.return_value.open.side_effect=HTTPError('https://drgerami-md.ir/echo/',302,'redirect',{'Location':'/pages/account.html?next=%2Fecho%2F'},BytesIO())
            self.assertIn('require authentication',probe_admin('/echo/'))
            opener.return_value.open.side_effect=HTTPError('https://drgerami-md.ir/echo/',302,'redirect',{'Location':'/pages/account.html?next=%2Fadmin%2F'},BytesIO())
            with self.assertRaises(RuntimeError):probe_admin('/echo/')
            for status,headers in [(200,{}),(302,{'Location':'/pages/account'}),(401,{'Cache-Control':'public, max-age=3600'}),(401,{'Cache-Control':'no-store'})]:
                opener.return_value.open.side_effect=HTTPError('https://drgerami-md.ir/echo/media/a4c-normal.webm',status,'fixture',headers,BytesIO())
                with self.assertRaises(RuntimeError):probe_echo_media()
            opener.return_value.open.side_effect=HTTPError('https://drgerami-md.ir/echo/media/a4c-normal.webm',401,'private',{'Cache-Control':'private, no-store','Vary':'Cookie'},BytesIO())
            self.assertIn('private no-store',probe_echo_media())


if __name__ == '__main__':
    unittest.main()
