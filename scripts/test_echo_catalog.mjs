import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = process.env.APPEARANCE_TEST_ORIGIN || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
const applications = [
  ['account-intmed-link', '/intmed/'],
  ['account-ventilator-link', '/respiratory/ventilator/'],
  ['account-echo-link', '/echo/'],
];

try {
  // A missing catalogue entry must fail before any authentication fixture can
  // make the test appear to pass. Both source and generated pages retain it.
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await page.route('**/api/account/*', route => route.fulfill({ json: { authenticated: false } }));
    for (const language of ['fa', 'en']) {
      await page.goto(origin + '/');
      await page.waitForSelector('#account-trigger');
      if (await page.locator('html').getAttribute('lang') !== language) await page.locator('[data-language-toggle]').click();
      await page.waitForFunction(lang => document.documentElement.lang === lang, language);
      const cards = page.locator('.showcase-products .showcase-product');
      assert.equal(await cards.count(), 5, 'The four existing projects and EchoLab remain accessible');
      assert((await cards.nth(0).getAttribute('href')).endsWith('/intmed/'), 'IntMed remains first');
      assert((await cards.nth(1).getAttribute('href')).includes('ventilator'), 'Ventilator remains second');
      const homeEcho = page.locator('.showcase-products a[href="/echo/"]');
      assert.equal(await homeEcho.count(), 1, 'Home offers one direct Echo mount entry');
      assert(await homeEcho.isVisible());
      assert((await homeEcho.innerText()).includes(language === 'fa' ? 'اکوکاردیوگرافی' : 'Echo training'));
      assert.equal(await homeEcho.locator('img').evaluate(image => image.complete && image.naturalWidth > 0), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'Home remains within the mobile viewport');

      await page.goto(origin + '/projects');
      await page.waitForSelector('#account-trigger');
      await page.waitForFunction(lang => document.documentElement.lang === lang, language);
      assert.deepEqual(await page.locator('.project-feature').evaluateAll(nodes => nodes.slice(0, 2).map(node => node.id)), ['intmed', 'ventilator']);
      const echo = page.locator('#echo');
      await echo.waitFor({ state: 'visible' });
      await echo.scrollIntoViewIfNeeded();
      await echo.locator('img').evaluate(image => image.decode());
      assert.equal(await echo.locator('a[href="/echo/"]').count(), 1, 'Catalogue launches Echo without a foreign origin');
      assert((await echo.innerText()).includes(language === 'fa' ? 'مدل آموزشی' : 'teaching model'));
      assert.equal(await echo.locator('img').evaluate(image => image.complete && image.naturalWidth > 0), true);
      assert.equal(await page.locator('.project-index a[href="#echo"]').count(), 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'Catalogue remains within the mobile viewport');
    }
    await page.close();
  }

  for (const width of [390, 1280]) {
    for (const role of [null, 'user', 'secretary', 'admin']) {
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      await page.route('**/api/account/*', route => route.fulfill({ json: {
        authenticated: Boolean(role),
        account: role ? { id: 'synthetic-menu-member', role, name: 'Menu test member', username: 'member' } : null,
      } }));
      await page.goto(origin + '/');
      await page.waitForSelector(role ? '.account-signin.is-authenticated' : '#account-trigger');
      if (!role) await page.locator('#account-sign-in').waitFor({ state: 'attached' });
      for (const language of ['fa', 'en']) {
        if (await page.locator('html').getAttribute('lang') !== language) await page.locator('[data-language-toggle]').click();
        await page.waitForFunction(lang => document.documentElement.lang === lang, language);
        const trigger = page.locator('#account-trigger');
        await trigger.focus(); await trigger.press('ArrowDown');
        await page.locator('#account-menu').waitFor({ state: 'visible' });
        for (const [id, path] of applications) {
          const link = page.locator('#' + id);
          assert.equal(await link.count(), 1, `${role || 'guest'} can find ${id}`);
          const expected = role ? path : '/pages/account.html?next=' + encodeURIComponent(path);
          assert.equal(await link.getAttribute('href'), expected);
          assert(await link.isVisible());
        }
        assert((await page.locator('#account-echo-link').innerText()).includes(language === 'fa' ? 'اکو' : 'EchoLab'));
        assert.equal(await page.locator('#account-dashboard-link').count(), role === 'admin' ? 1 : 0);
        const menu = await page.locator('#account-menu').boundingBox();
        assert(menu.x >= 0 && menu.x + menu.width <= width + 1, 'Account project menu stays in the viewport');
        await trigger.press('Escape');
      }
      await page.close();
    }
  }
  console.log('PASS Echo catalogue and common account menu: FA/EN, mobile/desktop, preserved project order, direct same-origin mount and all verified roles.');
} finally {
  await browser.close();
}
