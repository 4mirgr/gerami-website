import json
import shutil
import tempfile
import unittest
from pathlib import Path
from validate_content import ROOT, validate


class ContentValidation(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        for folder in ('content', 'deploy'):
            (self.root / folder).mkdir()
        for name in ('content/site.json', 'content/articles.json', 'deploy/projects.json'):
            shutil.copy2(ROOT / name, self.root / name)

    def tearDown(self):
        self.temp.cleanup()

    def write(self, name, data):
        (self.root / name).write_text(json.dumps(data))

    def test_empty_site_is_valid_without_invented_content(self):
        self.write('content/articles.json', {'articles': []})
        self.assertEqual(validate(self.root), 0)

    def test_missing_translations_and_bad_links_block_publication(self):
        item = {'slug':'sample', 'status':'published', 'audience':'patients'}
        self.write('content/articles.json', {'articles':[item]})
        with self.assertRaises(ValueError):
            validate(self.root)
        profile = json.loads((self.root / 'content/site.json').read_text())
        profile['appointment'] = 'javascript:alert(1)'
        self.write('content/site.json', profile)
        with self.assertRaises(ValueError):
            validate(self.root)

    def test_draft_can_be_incomplete_but_slug_is_unique(self):
        item = {'slug':'draft', 'status':'draft', 'audience':'professional'}
        self.write('content/articles.json', {'articles':[item]})
        self.assertEqual(validate(self.root), 1)
        self.write('content/articles.json', {'articles':[item, item]})
        with self.assertRaises(ValueError):
            validate(self.root)

    def test_publication_dates_use_sortable_iso_format(self):
        item={'slug':'dated', 'status':'published', 'audience':'patients',
              **{key:'Verified' for key in ('title_fa','title_en','body_fa','body_en','author','category')},
              'published_at':'2026-11-12','reviewed_at':'2026-11-12','sources':[]}
        self.write('content/articles.json', {'articles':[item]})
        self.assertEqual(validate(self.root), 1)
        item['published_at']='20261112'
        self.write('content/articles.json', {'articles':[item]})
        with self.assertRaises(ValueError):
            validate(self.root)

    def test_automatic_updates_cannot_change_repository_or_mount(self):
        pins = json.loads((self.root / 'deploy/projects.json').read_text())
        pins['aus']['mount'] = 'intmed'
        self.write('deploy/projects.json', pins)
        with self.assertRaises(ValueError):
            validate(self.root)

    def test_echo_publishing_boundary_cannot_expand_to_source_or_another_mount(self):
        self.write('content/articles.json', {'articles': []})
        original=json.loads((self.root / 'deploy/projects.json').read_text())
        self.assertIn('echo', original)
        for field,value in [('public_directory','.'),('mount','admin'),('repository','https://example.test/other.git'),('commit','main')]:
            pins=json.loads(json.dumps(original));pins['echo'][field]=value
            self.write('deploy/projects.json',pins)
            with self.subTest(field=field), self.assertRaises(ValueError):validate(self.root)
        self.write('deploy/projects.json',original)
        validate(self.root)

    def test_published_post_requires_both_languages_and_review_date_remains_optional(self):
        item={'slug':'persian-post','status':'published','audience':'patients',
              'title_fa':'عنوان آزمایشی','body_fa':'متن آزمایشی','published_at':'2026-11-16',
              'title_en':'','body_en':'','author':'','category':'','reviewed_at':'','sources':[]}
        self.write('content/articles.json',{'articles':[item]})
        with self.assertRaisesRegex(ValueError,'both Persian and English'):validate(self.root)
        item.update(title_en='Test title',body_en='Complete English article')
        self.write('content/articles.json',{'articles':[item]})
        self.assertEqual(validate(self.root),1)
        item['body_fa']=''
        self.write('content/articles.json',{'articles':[item]})
        with self.assertRaises(ValueError):validate(self.root)

    def test_article_cover_accepts_https_query_urls_and_preserves_local_file_checks(self):
        item={'slug':'image-test','status':'published','audience':'patients',
              'title_fa':'عنوان آزمایشی','body_fa':'متن آزمایشی','published_at':'2026-11-16',
              'title_en':'Test image','body_en':'Approved text','image':'https://images.example.test/image?id=1&format=webp'}
        self.write('content/articles.json',{'articles':[item]})
        self.assertEqual(validate(self.root),1)
        for image in ['http://example.test/a.jpg','//example.test/a.jpg','https://user:pass@example.test/a.jpg','https://example.test/a\n.jpg','https://example.test/\\a.jpg','data:image/png;base64,eA==','/assets/uploads/missing.webp']:
            with self.subTest(image=image):
                item['image']=image
                self.write('content/articles.json',{'articles':[item]})
                with self.assertRaises(ValueError):validate(self.root)


if __name__ == '__main__':
    unittest.main()
