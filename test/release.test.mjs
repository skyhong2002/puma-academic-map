import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { verifyRelease } from '../scripts/verify-release.mjs';
import { commentBoardId } from '../src/comment-board-id.js';

test('preserves the archive and legacy links while allowing rebuilt bundles', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'map-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = join(root, 'previous');
  const next = join(root, 'candidate');
  for (const dir of ['assets', 'data', 'dist/assets', 'public']) mkdirSync(join(base, dir), { recursive: true });
  const entries = Array.from({ length: 15 }, (_, i) => ({ raw: 'fixture-' + i }));
  const comments = await Promise.all(entries.map(async ({ raw }) => ({
    person: await commentBoardId({ section: 'test', raw }), body: 'test',
  })));
  comments.push(comments[0]);
  const roster = () => JSON.stringify({ sections: { test: { entries } } });
  writeFileSync(join(base, 'data/signatories.json'), roster());
  writeFileSync(join(base, 'assets/extra.webp'), 'fixture');
  writeFileSync(join(base, 'dist/assets/extra.webp'), 'fixture');
  const html = '<link href="/assets/index-abcdefgh.css"><script src="/assets/index-abcdefgh.js"></script>';
  writeFileSync(join(base, 'dist/index.html'), html);
  writeFileSync(join(base, 'dist/assets/index-abcdefgh.js'), 'old');
  writeFileSync(join(base, 'dist/assets/index-abcdefgh.css'), 'style');
  for (const dir of ['public', 'dist']) {
    writeFileSync(join(base, dir, 'comments-snapshot.json'), JSON.stringify({ comments }));
    for (const file of ['_headers', 'roster-status.json', 'site-thumbnail.png']) writeFileSync(join(base, dir, file), 'fixture');
  }
  cpSync(base, next, { recursive: true });
  writeFileSync(join(next, 'dist/index.html'), html.replace('abcdefgh.js', '12345678.js'));
  await assert.rejects(verifyRelease(base, next), /Missing entry bundle/);
  writeFileSync(join(next, 'dist/assets/index-12345678.js'), 'import(`./leaflet.markercluster-src-DzTCKk0Q.js`)');
  await assert.rejects(verifyRelease(base, next), /Missing dynamic bundle/);
  writeFileSync(join(next, 'dist/assets/leaflet.markercluster-src-DzTCKk0Q.js'), 'module');
  assert.deepEqual(await verifyRelease(base, next), { sources: 2, staticFiles: 5, comments: 16, boards: 15 });
  await assert.rejects(verifyRelease(base, base), /separate staging/);

  for (const [path, message] of [
    ['assets/extra.webp', /assets inventory/],
    ['dist/assets/extra.webp', /dist inventory/],
    ['dist/comments-snapshot.json', /dist inventory/],
    ['public/comments-snapshot.json', /public inventory/],
  ]) {
    writeFileSync(join(next, path), 'changed');
    await assert.rejects(verifyRelease(base, next), message);
    cpSync(join(base, path), join(next, path));
  }
  entries.pop();
  for (const dir of [base, next]) writeFileSync(join(dir, 'data/signatories.json'), roster());
  await assert.rejects(verifyRelease(base, next), /Unmatched legacy board/);
  symlinkSync(join(base, 'assets'), join(next, 'assets/another'));
  await assert.rejects(verifyRelease(base, next), /Unexpected link/);
});
