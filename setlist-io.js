(function (globalScope) {
  'use strict';

  // Mirrors SetlistKeysShared.normalizeHttpUrl — kept local so setlist-io.js stays self-contained for Node tests.
  function normalizeHttpUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;

    try {
      const url = new URL(rawUrl.trim());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      return url.href;
    } catch {
      return null;
    }
  }

  function normalizeSnapshotName(name) {
    return String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function sanitizeFilenamePart(value, fallback) {
    const normalized = String(value ?? '')
      .trim()
      .replace(/[^a-z0-9._-]+/gi, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

    return normalized || fallback;
  }

  function uniqueUrls(rawUrls) {
    const out = [];
    const seen = new Set();

    for (const rawUrl of rawUrls ?? []) {
      const normalized = normalizeHttpUrl(rawUrl);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      out.push(normalized);
    }

    return out;
  }

  function buildSnapshotExport(snapshot) {
    if (!snapshot?.playlist) return '';

    const urls = Array.isArray(snapshot.playlist.setlist) && snapshot.playlist.setlist.length
      ? uniqueUrls(snapshot.playlist.setlist)
      : uniqueUrls(snapshot.playlist.urls);

    const lines = [
      '# Setlist Keys export',
      `# Name: ${snapshot.name || 'Untitled'}`,
      `# Host: ${snapshot.hostname || 'unknown'}`,
      `# Saved: ${snapshot.savedAt ? new Date(snapshot.savedAt).toISOString() : 'unknown'}`,
      `# Mode: ${snapshot.playlist.mode === 'setlist' ? 'setlist' : 'all'}`,
      ''
    ];

    return lines.concat(urls).join('\n');
  }

  function getHeaderValue(lines, label) {
    const prefix = `# ${label}:`;
    const line = lines.find(item => item.startsWith(prefix));
    return line ? line.slice(prefix.length).trim() : '';
  }

  function parseSnapshotImport(text, fallbackHostname = '') {
    const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
    const rawUrls = lines
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#'));
    const urls = uniqueUrls(rawUrls);

    if (!urls.length) {
      return { ok: false, reason: 'empty-import' };
    }

    const name = normalizeSnapshotName(getHeaderValue(lines, 'Name')) || 'Imported setlist';
    const hostname = getHeaderValue(lines, 'Host') || fallbackHostname || 'imported';
    const mode = getHeaderValue(lines, 'Mode') === 'all' ? 'all' : 'setlist';
    const saved = getHeaderValue(lines, 'Saved');
    const savedAt = Date.parse(saved);

    return {
      ok: true,
      snapshot: {
        name,
        hostname,
        savedAt: Number.isFinite(savedAt) ? savedAt : Date.now(),
        playlist: {
          urls,
          index: urls.length ? 0 : -1,
          setlist: mode === 'setlist' ? urls.slice() : [],
          mode
        }
      }
    };
  }

  const api = {
    buildSnapshotExport,
    normalizeHttpUrl,
    normalizeSnapshotName,
    parseSnapshotImport,
    sanitizeFilenamePart,
    uniqueUrls
  };

  globalScope.SetlistKeysIO = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
