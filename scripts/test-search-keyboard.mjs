// Run after npm run build, with playwright-core and CHROME_BIN available.
// Serve only local build files. No analytics, tiles or live comments.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://map.invalid') return route.abort();
      if (url.pathname === '/') return route.fulfill({ path: 'dist/index.html' });
      if (url.pathname.startsWith('/assets/')) return route.fulfill({ path: 'dist' + url.pathname });
      if (url.pathname === '/comments-snapshot.json') return route.fulfill({ json: { comments: [] } });
      return route.abort();
    });
    await page.goto('https://map.invalid/');
    const input = page.locator('#map-search input');
    await input.fill('臺北市');
    const first = page.locator('#directory [data-result]').first();
    const focusedAndVisible = () => first.evaluate((el) => {
      const row = el.getBoundingClientRect();
      const panel = el.closest('#panel-content').getBoundingClientRect();
      return el === document.activeElement && row.top >= panel.top - 1 && row.bottom <= panel.bottom + 1;
    });
    const collapse = async () => {
      await page.locator('#panel-toggle').click();
      await page.locator('#map-panel').evaluate((panel) =>
        Promise.allSettled(panel.getAnimations().map((animation) => animation.finished)));
    };
    await first.waitFor();
    await collapse();
    await input.focus();
    // Dispatch in one task so the pending search cannot finish before the key.
    const focused = await input.evaluate((field) => {
      field.value = '大學';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      return document.activeElement === document.querySelector('#directory [aria-label="機構"] [data-result]');
    });
    assert.ok(focused, '↓ should focus a result for the new query immediately');
    await page.waitForTimeout(300); // Past both the search debounce and the sheet transition.
    assert.ok(await focusedAndVisible(), 'the first result should keep focus and stay in view');

    const institutions = page.getByRole('button', { name: /^機構\s*\d/ });
    await institutions.click();
    for (const key of ['ArrowDown', 'Enter']) {
      await collapse();
      await input.press(key);
      assert.equal(await page.locator('#panel-toggle').getAttribute('aria-expanded'), 'true', key);
      assert.equal(await institutions.getAttribute('aria-pressed'), 'true', key);
      assert.ok(await focusedAndVisible(), key);
    }
    await page.close();
    console.log(width, 'search keyboard passed');
  }
} finally {
  await browser.close();
}
