// Run against a build from the repository's sample data. No live snapshot,
// analytics, map tiles or comment endpoints are used.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { commentBoardId } from '../src/comment-board-id.js';

const origin = 'https://puma-academic.observe.tw';
const roster = JSON.parse(readFileSync('data/signatories.json'));
const ids = new Set();
for (const [section, group] of Object.entries(roster.sections)) {
  for (const { raw } of group.entries) {
    ids.add(await commentBoardId({ section, raw }));
    if (ids.size === 15) break;
  }
  if (ids.size === 15) break;
}
const comments = [...ids, [...ids][0]].map((person, i) => ({
  id: i + 1, person, body: 'fixture-' + i, createdAt: 1700000000000 + i,
}));
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    // Older mobile engines still need to initialize the map and read the archive.
    if (width === 390) await page.addInitScript(() => { delete Promise.withResolvers; });
    const violations = [];
    let failSnapshot = width === 390;
    page.on('pageerror', (error) => violations.push(error.name));
    page.setDefaultTimeout(8000);
    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== 'GET' || url.pathname.startsWith('/api/')) {
        violations.push(request.method());
        return route.abort();
      }
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/comments-snapshot.json') {
        return failSnapshot ? route.fulfill({ status: 503 }) : route.fulfill({ json: { comments } });
      }
      if (url.pathname === '/roster-status.json') {
        return route.fulfill({ json: { roster_fetched_at: roster.fetched_at, checked_at: roster.fetched_at } });
      }
      if (url.pathname === '/') return route.fulfill({ path: 'dist/index.html' });
      if (url.pathname.startsWith('/assets/')) return route.fulfill({ path: 'dist' + decodeURIComponent(url.pathname) });
      return route.abort();
    });
    await page.goto(origin);
    await page.locator('.atlas-heat-circle').first().waitFor();
    await page.locator('#home-checked[datetime]').waitFor({ state: 'attached' });
    assert.ok(await page.locator('#home-checked').getAttribute('datetime'));
    const search = page.locator('#map-search input');
    await search.fill('臺大');
    await page.locator('.atlas-heat-circle').first().waitFor({ state: 'detached' });
    await page.locator('.atlas-cluster, .atlas-single').first().waitFor();
    assert.match(await page.locator('#map-caption').textContent(), /「臺大」134 筆/);
    await search.press('Escape');
    await page.locator('.atlas-heat-circle').first().waitFor();
    await page.locator('[data-overview="comments"]').click();
    if (failSnapshot) {
      await page.locator('#public-comments-more', { hasText: '重新載入' }).waitFor();
      failSnapshot = false;
      await page.locator('#public-comments-more').click();
    }
    await page.locator('.map-public-comments__body').nth(15).waitFor();
    assert.deepEqual(await page.locator('.map-public-comments__body').allTextContents(), comments.map((c) => c.body));
    assert.equal(await page.locator('#overview-comments').textContent(), '16');
    assert.equal(await page.locator('.leaflet-comment-density-pane').getAttribute('hidden'), null);
    failSnapshot = true;
    await page.goto(origin + '/?person=' + [...ids][0]);
    const retry = page.getByRole('button', { name: '重新載入留言' });
    await retry.waitFor();
    failSnapshot = false;
    await retry.click();
    await page.locator('.person-comments__body').first().waitFor();
    assert.equal(await page.locator('#overview-comments').textContent(), '16');
    for (const person of width === 390 ? [[...ids][0]] : ids) {
      await page.goto(origin + '/?person=' + person);
      await page.locator('.person-comments__body').first().waitFor();
      assert.deepEqual(await page.locator('.person-comments__body').allTextContents(),
        comments.filter((c) => c.person === person).map((c) => c.body));
      assert.match(await page.locator('.person-comments').textContent(), /留言已關閉/);
      assert.equal(await page.locator('.person-comments form, .person-comments textarea').count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    if (width === 1440) {
      // Restore a campus preview and check both the visual and spoken comment indicators.
      await page.addInitScript(() => sessionStorage.setItem('puma-atlas-view-v2', JSON.stringify({
        camera: { lat: 25.017, lng: 121.535, zoom: 15 }, panel: { view: 'home', open: true },
      })));
      await page.goto(origin);
      const preview = page.locator('.atlas-campus__person[aria-label$="有公開留言"]').first();
      await preview.waitFor();
      assert.match(await preview.evaluate((item) => getComputedStyle(item).boxShadow), /rgb\(255, 223, 66\)/);
      await preview.hover();
      await page.locator('#atlas-person-tooltip').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#atlas-person-tooltip').waitFor({ state: 'hidden' });
    }
    assert.deepEqual(violations, []);
    await page.close();
    console.log(width, 'px: static comments, legacy links, heat and search passed');
  }
} finally {
  await browser.close();
}
