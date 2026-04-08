const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildSnapshotExport,
  normalizeHttpUrl,
  normalizeSnapshotName,
  parseSnapshotImport,
  sanitizeFilenamePart,
  uniqueUrls
} = require('../setlist-io.js');

test('normalizeSnapshotName trims, collapses whitespace, and limits length', () => {
  const value = normalizeSnapshotName('   my   long   setlist   name   ' + 'x'.repeat(120));
  assert.equal(value.startsWith('my long setlist name '), true);
  assert.equal(value.length, 80);
});

test('normalizeHttpUrl accepts only http and https urls', () => {
  assert.equal(normalizeHttpUrl('https://example.com/video'), 'https://example.com/video');
  assert.equal(normalizeHttpUrl('http://example.com/video'), 'http://example.com/video');
  assert.equal(normalizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(normalizeHttpUrl('file:///tmp/x'), null);
});

test('uniqueUrls removes invalid entries and duplicates', () => {
  assert.deepEqual(uniqueUrls([
    'https://example.com/a',
    'https://example.com/a',
    'javascript:alert(1)',
    'https://example.com/b'
  ]), [
    'https://example.com/a',
    'https://example.com/b'
  ]);
});

test('buildSnapshotExport prefers setlist items when present', () => {
  const text = buildSnapshotExport({
    name: 'Demo',
    hostname: 'example.com',
    savedAt: Date.UTC(2026, 0, 2, 3, 4, 5),
    playlist: {
      urls: ['https://example.com/a', 'https://example.com/b'],
      setlist: ['https://example.com/b'],
      mode: 'setlist'
    }
  });

  assert.match(text, /# Name: Demo/);
  assert.match(text, /# Host: example\.com/);
  assert.match(text, /https:\/\/example\.com\/b/);
  assert.doesNotMatch(text, /https:\/\/example\.com\/a\nhttps:\/\/example\.com\/b/);
});

test('parseSnapshotImport returns a setlist snapshot from exported text', () => {
  const parsed = parseSnapshotImport([
    '# Setlist Keys export',
    '# Name: Imported Demo',
    '# Host: example.com',
    '# Saved: 2026-04-08T10:00:00.000Z',
    '# Mode: setlist',
    '',
    'https://example.com/a',
    'https://example.com/b'
  ].join('\n'));

  assert.equal(parsed.ok, true);
  assert.equal(parsed.snapshot.name, 'Imported Demo');
  assert.equal(parsed.snapshot.hostname, 'example.com');
  assert.equal(parsed.snapshot.playlist.mode, 'setlist');
  assert.deepEqual(parsed.snapshot.playlist.setlist, [
    'https://example.com/a',
    'https://example.com/b'
  ]);
});

test('parseSnapshotImport rejects files without valid urls', () => {
  const parsed = parseSnapshotImport('# Name: Broken\n# Host: example.com');
  assert.equal(parsed.ok, false);
  assert.equal(parsed.reason, 'empty-import');
});

test('sanitizeFilenamePart keeps safe characters and fallback', () => {
  assert.equal(sanitizeFilenamePart(' My Setlist / Demo ', 'fallback'), 'My-Setlist-Demo');
  assert.equal(sanitizeFilenamePart('***', 'fallback'), 'fallback');
});
