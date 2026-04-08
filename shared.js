// shared.js — utilities shared between background.js and content.js
// Exposed as globalThis.SetlistKeysShared (browser) and module.exports (Node tests).

(function (globalScope) {
  'use strict';

  // Optional baseUrl lets content.js resolve relative hrefs against location.href.
  // Background service worker always passes absolute URLs so baseUrl is unused there.
  function getCanonicalVideoKey(rawUrl, baseUrl) {
    if (!rawUrl) return null;

    try {
      const url = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
      const path = url.pathname;

      const videoTokenMatch = path.match(/\/video\.([a-z0-9]+)/i);
      if (videoTokenMatch) return `video:${videoTokenMatch[1].toLowerCase()}`;

      const watchIdMatch = url.searchParams.get('v');
      if (watchIdMatch) return `watch:${watchIdMatch.toLowerCase()}`;

      const shortsMatch = path.match(/^\/shorts\/([^/?#]+)/i);
      if (shortsMatch) return `watch:${shortsMatch[1].toLowerCase()}`;

      const liveMatch = path.match(/^\/live\/([^/?#]+)/i);
      if (liveMatch) return `watch:${liveMatch[1].toLowerCase()}`;

      const normalizedPath = path.replace(/\/+$/, '').toLowerCase();
      if (normalizedPath) return `${url.host.toLowerCase()}${normalizedPath}`;
    } catch {
      return null;
    }

    return null;
  }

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

  function findMatchIndex(urls, current) {
    if (!Array.isArray(urls) || !current) return -1;

    const exactIndex = urls.indexOf(current);
    if (exactIndex !== -1) return exactIndex;

    const currentKey = getCanonicalVideoKey(current);

    try {
      const cur = new URL(current);
      for (let i = 0; i < urls.length; i++) {
        try {
          const candidate = new URL(urls[i]);
          if (candidate.host === cur.host && candidate.pathname === cur.pathname) {
            if (!currentKey || getCanonicalVideoKey(urls[i]) === currentKey) return i;
          }

          if (currentKey && getCanonicalVideoKey(urls[i]) === currentKey) return i;

          for (const [, value] of candidate.searchParams) {
            try {
              const decoded = new URL(value);
              if (decoded.host === cur.host && decoded.pathname === cur.pathname) {
                if (!currentKey || getCanonicalVideoKey(value) === currentKey) return i;
              }
              if (currentKey && getCanonicalVideoKey(value) === currentKey) return i;
            } catch {
              // ignore non-URL params
            }
          }
        } catch {
          // ignore malformed URLs
        }
      }
    } catch {
      return -1;
    }

    return -1;
  }

  const api = { getCanonicalVideoKey, normalizeHttpUrl, findMatchIndex };
  globalScope.SetlistKeysShared = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
