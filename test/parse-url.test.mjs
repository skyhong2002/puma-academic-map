import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseUrl } from '../src/parse-url.js';

test('absolute links still work without URL.parse', (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(URL, 'parse');
  if (descriptor) {
    t.after(() => Object.defineProperty(URL, 'parse', descriptor));
    delete URL.parse;
  }

  assert.equal(parseUrl('HTTPS://EXAMPLE.invalid:443/a b?q=1#ref').href, 'https://example.invalid/a%20b?q=1#ref');
  assert.equal(parseUrl('http://example.invalid').href, 'http://example.invalid/');
  for (const value of [undefined, null, '', '/relative', 'invalid', 'https://[']) {
    assert.equal(parseUrl(value), null);
  }
});

test('parsing preserves the protocol and credentials checked by comment links', () => {
  assert.equal(parseUrl('ftp://example.invalid').protocol, 'ftp:');
  assert.equal(parseUrl('https://user@example.invalid').username, 'user');
  assert.equal(parseUrl('https://:pass@example.invalid').password, 'pass');
});
