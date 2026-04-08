const test = require('node:test');
const assert = require('node:assert/strict');

const {
  getCanonicalVideoKey,
  normalizeHttpUrl,
  findMatchIndex
} = require('../shared.js');

// ── getCanonicalVideoKey ────────────────────────────────────────────────

test('getCanonicalVideoKey returns watch key for YouTube ?v= URL', () => {
  assert.equal(
    getCanonicalVideoKey('https://www.youtube.com/watch?v=AbCdEfGhIjK'),
    'watch:abcdefghijk'
  );
});

test('getCanonicalVideoKey returns watch key for YouTube shorts URL', () => {
  assert.equal(
    getCanonicalVideoKey('https://www.youtube.com/shorts/AbCdEfGhIjK'),
    'watch:abcdefghijk'
  );
});

test('getCanonicalVideoKey returns watch key for YouTube live URL', () => {
  assert.equal(
    getCanonicalVideoKey('https://www.youtube.com/live/AbCdEfGhIjK'),
    'watch:abcdefghijk'
  );
});

test('getCanonicalVideoKey returns video key for /video.TOKEN path', () => {
  assert.equal(
    getCanonicalVideoKey('https://example.com/video.abc123'),
    'video:abc123'
  );
});

test('getCanonicalVideoKey returns host+path key for generic video URLs', () => {
  assert.equal(
    getCanonicalVideoKey('https://example.com/watch/abc123'),
    'example.com/watch/abc123'
  );
});

test('getCanonicalVideoKey ignores trailing slashes in path', () => {
  assert.equal(
    getCanonicalVideoKey('https://example.com/video/abc123/'),
    'example.com/video/abc123'
  );
});

test('getCanonicalVideoKey returns null for empty input', () => {
  assert.equal(getCanonicalVideoKey(''), null);
  assert.equal(getCanonicalVideoKey(null), null);
  assert.equal(getCanonicalVideoKey(undefined), null);
});

test('getCanonicalVideoKey returns null for non-URL input', () => {
  assert.equal(getCanonicalVideoKey('not a url at all'), null);
});

test('getCanonicalVideoKey with baseUrl resolves relative paths', () => {
  assert.equal(
    getCanonicalVideoKey('/watch?v=xYz123', 'https://www.youtube.com/'),
    'watch:xyz123'
  );
});

// ── normalizeHttpUrl ─────────────────────────────────────────────────────

test('normalizeHttpUrl accepts https URLs', () => {
  assert.equal(
    normalizeHttpUrl('https://example.com/video'),
    'https://example.com/video'
  );
});

test('normalizeHttpUrl accepts http URLs', () => {
  assert.equal(
    normalizeHttpUrl('http://example.com/video'),
    'http://example.com/video'
  );
});

test('normalizeHttpUrl rejects javascript: protocol', () => {
  assert.equal(normalizeHttpUrl('javascript:alert(1)'), null);
});

test('normalizeHttpUrl rejects file: protocol', () => {
  assert.equal(normalizeHttpUrl('file:///tmp/x'), null);
});

test('normalizeHttpUrl trims surrounding whitespace', () => {
  assert.equal(
    normalizeHttpUrl('  https://example.com/video  '),
    'https://example.com/video'
  );
});

test('normalizeHttpUrl returns null for empty string', () => {
  assert.equal(normalizeHttpUrl(''), null);
  assert.equal(normalizeHttpUrl('   '), null);
});

test('normalizeHttpUrl returns null for non-string input', () => {
  assert.equal(normalizeHttpUrl(null), null);
  assert.equal(normalizeHttpUrl(undefined), null);
  assert.equal(normalizeHttpUrl(42), null);
});

// ── findMatchIndex ────────────────────────────────────────────────────────

test('findMatchIndex returns exact index', () => {
  const urls = ['https://example.com/a', 'https://example.com/b'];
  assert.equal(findMatchIndex(urls, 'https://example.com/b'), 1);
});

test('findMatchIndex matches by host + path ignoring query string', () => {
  const urls = ['https://example.com/watch?autoplay=1'];
  assert.equal(findMatchIndex(urls, 'https://example.com/watch'), 0);
});

test('findMatchIndex matches by canonical video key', () => {
  const urls = ['https://www.youtube.com/watch?v=abc123&list=PL1'];
  assert.equal(findMatchIndex(urls, 'https://www.youtube.com/watch?v=abc123'), 0);
});

test('findMatchIndex matches URL encoded inside redirect param', () => {
  const stored = 'https://example.com/out.php?l=' + encodeURIComponent('https://example.com/video.abc123');
  const urls = [stored];
  assert.equal(findMatchIndex(urls, 'https://example.com/video.abc123'), 0);
});

test('findMatchIndex returns -1 for no match', () => {
  const urls = ['https://example.com/a', 'https://example.com/b'];
  assert.equal(findMatchIndex(urls, 'https://example.com/c'), -1);
});

test('findMatchIndex returns -1 for empty array', () => {
  assert.equal(findMatchIndex([], 'https://example.com/a'), -1);
});

test('findMatchIndex returns -1 for null current', () => {
  assert.equal(findMatchIndex(['https://example.com/a'], null), -1);
});
