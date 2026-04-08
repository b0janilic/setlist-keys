// content.js — runs in every frame (all_frames: true)
// Keyboard shortcuts:
//   ← / →     seek -10s / +10s
//   Home       go to start (0s)
//   End        go to last 30s
//   N / P      next / previous video in playlist
//   S           start setlist from first marked / disable setlist mode
//   M           add/remove current video from setlist

(function () {
  'use strict';

  const IS_TOP = window === window.top;
  const LINK_BADGE_ATTR = 'data-setlist-keys-badge';
  let listingPlaylistLinks = [];
  let lastHandledUrl = location.href;
  let syncTimer = null;
  let allLinksMode = false;
  let endOffset = 30;
  const ALL_LINKS_STORAGE_KEY = 'alllinks_' + location.hostname;
  const END_OFFSET_STORAGE_KEY = 'endoffset_' + location.hostname;

  function isYouTubeHost(hostname = location.hostname) {
    return /(^|\.)youtube\.com$/i.test(hostname) || /^youtu\.be$/i.test(hostname);
  }

  // Wrap shared getCanonicalVideoKey with location.href as base so relative hrefs resolve correctly.
  const { findMatchIndex } = globalThis.SetlistKeysShared;
  const getCanonicalVideoKey = rawUrl => globalThis.SetlistKeysShared.getCanonicalVideoKey(rawUrl, location.href);

  function isFullscreenActive() {
    return Boolean(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.msFullscreenElement
    );
  }

  function isSafeNavigationUrl(rawUrl) {
    try {
      const url = new URL(rawUrl, location.href);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  // ── Video finder ────────────────────────────────────────────────────

  function findVideo() {
    const all = Array.from(document.querySelectorAll('video'));
    if (!all.length) return null;
    return (
      all.find(v => !v.paused && v.readyState >= 2) ||
      all.find(v => v.src || v.currentSrc || v.querySelector('source')) ||
      all[0]
    );
  }

  // ── OSD (on-screen display) ──────────────────────────────────────────

  let _osd = null;
  let _osdTimer = null;

  function showOSD(text) {
    if (!document.body) return;
    if (!_osd) {
      _osd = document.createElement('div');
      _osd.style.cssText = [
        'position:fixed', 'bottom:64px', 'left:50%',
        'transform:translateX(-50%)',
        'background:rgba(0,0,0,.80)', 'color:#fff',
        'font:bold 15px/1.5 system-ui,sans-serif',
        'padding:6px 20px', 'border-radius:8px',
        'z-index:2147483647', 'pointer-events:none',
        'white-space:nowrap', 'opacity:0',
        'transition:opacity .2s'
      ].join(';');
      document.body.appendChild(_osd);
    }
    _osd.textContent = text;
    _osd.style.opacity = '1';
    clearTimeout(_osdTimer);
    _osdTimer = setTimeout(() => { if (_osd) _osd.style.opacity = '0'; }, 1800);
  }

  function fmt(s) {
    if (!isFinite(s)) return '?:??';
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }

  function requestFullscreenFor(video) {
    if (!video) return Promise.resolve(false);

    const request =
      video.requestFullscreen?.bind(video) ||
      video.webkitRequestFullscreen?.bind(video) ||
      video.webkitEnterFullscreen?.bind(video) ||
      video.msRequestFullscreen?.bind(video);

    if (!request) return Promise.resolve(false);

    try {
      const result = request();
      return Promise.resolve(result).then(
        () => true,
        () => false
      );
    } catch {
      return Promise.resolve(false);
    }
  }

  function exitFullscreen() {
    const exit =
      document.exitFullscreen?.bind(document) ||
      document.webkitExitFullscreen?.bind(document) ||
      document.msExitFullscreen?.bind(document);

    if (!exit) return Promise.resolve(false);

    try {
      const result = exit();
      return Promise.resolve(result).then(
        () => true,
        () => false
      );
    } catch {
      return Promise.resolve(false);
    }
  }

  function requestPlayFor(video) {
    if (!video) return Promise.resolve(false);

    try {
      const result = video.play();
      return Promise.resolve(result).then(
        () => true,
        () => false
      );
    } catch {
      return Promise.resolve(false);
    }
  }

  function restoreAudioFor(video, playbackState) {
    if (!video || !playbackState) return false;

    if (typeof playbackState.volume === 'number') {
      video.volume = Math.max(0, Math.min(1, playbackState.volume));
    }
    video.muted = Boolean(playbackState.muted);

    return !video.muted;
  }

  function restorePlaybackIfNeeded() {
    if (!IS_TOP) return;

    chrome.runtime.sendMessage({ type: 'CONSUME_PLAYBACK_STATE' }, playbackState => {
      if (chrome.runtime.lastError || !playbackState?.restorePlayback) return;

      const tryRestore = (attempt = 0) => {
        const video = findVideo();
        if (!video) {
          if (attempt < 20) setTimeout(() => tryRestore(attempt + 1), 250);
          return;
        }

        requestPlayFor(video).then(success => {
          if (success) {
            const audioRestored = restoreAudioFor(video, playbackState);
            showOSD(audioRestored ? '▶  Playback + audio restored' : '▶  Playback restored');
            return;
          }

          // Last-resort fallback for autoplay-restricted sites.
          video.muted = true;
          requestPlayFor(video).then(mutedSuccess => {
            if (mutedSuccess) {
              const audioRestored = restoreAudioFor(video, playbackState);
              showOSD(audioRestored ? '▶  Playback + audio restored' : '▶  Playback restored (muted)');
              return;
            }

            restoreAudioFor(video, playbackState);
            if (attempt < 20) {
              setTimeout(() => tryRestore(attempt + 1), 250);
            }
          });
        });
      };

      tryRestore();
    });
  }

  function restoreFullscreenIfNeeded() {
    if (!IS_TOP) return;

    chrome.runtime.sendMessage({ type: 'CONSUME_FULLSCREEN_STATE' }, state => {
      if (chrome.runtime.lastError || !state?.restoreFullscreen) return;

      const tryRestore = (attempt = 0) => {
        const video = findVideo();
        if (!video) {
          if (attempt < 20) setTimeout(() => tryRestore(attempt + 1), 250);
          return;
        }

        requestFullscreenFor(video).then(success => {
          if (!success && attempt < 20) {
            setTimeout(() => tryRestore(attempt + 1), 250);
            return;
          }
          if (success) showOSD('⛶  Fullscreen restored');
        });
      };

      tryRestore();
    });
  }

  // ── Video controls ───────────────────────────────────────────────────

  function seek(delta) {
    const v = findVideo();
    if (!v) return false;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
    showOSD(`${delta > 0 ? '▶ +' : '◀ '}${Math.abs(delta)}s  ${fmt(v.currentTime)}`);
    return true;
  }

  function goToStart() {
    const v = findVideo();
    if (!v) return false;
    v.currentTime = 0;
    showOSD('⏮  Start');
    return true;
  }

  function parseTimeToSeconds(raw) {
    if (!raw) return null;
    if (/^\d+$/.test(raw)) return Number(raw);

    const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
    if (!m) return null;

    const h = Number(m[1] || 0);
    const min = Number(m[2] || 0);
    const s = Number(m[3] || 0);
    return h * 3600 + min * 60 + s;
  }

  function getValueAtPath(obj, path) {
    return path.reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : undefined), obj);
  }

  function getYouTubeLastSegmentStart(videoDuration) {
    if (!isYouTubeHost()) return null;

    const starts = [];
    const sources = [window.ytInitialPlayerResponse, window.ytInitialData];
    const paths = [
      ['playerOverlays', 'playerOverlayRenderer', 'decoratedPlayerBarRenderer', 'decoratedPlayerBarRenderer', 'playerBar', 'chapteredPlayerBarRenderer', 'chapters'],
      ['playerOverlays', 'playerOverlayRenderer', 'playerBar', 'chapteredPlayerBarRenderer', 'chapters'],
      ['playerOverlays', 'playerOverlayRenderer', 'decoratedPlayerBarRenderer', 'playerBar', 'chapteredPlayerBarRenderer', 'chapters']
    ];

    for (const source of sources) {
      if (!source) continue;
      for (const path of paths) {
        const chapters = getValueAtPath(source, path);
        if (!Array.isArray(chapters)) continue;
        for (const chapter of chapters) {
          const ms = chapter?.chapterRenderer?.timeRangeStartMillis;
          if (typeof ms === 'number') starts.push(ms / 1000);
        }
      }
    }

    // DOM fallback: chapter links in description/chapters panel with ?t= or &t=
    const chapterLinks = document.querySelectorAll(
      'ytd-macro-markers-list-item-renderer a[href*="t="], #description a[href*="t="], ytd-watch-metadata a[href*="t="]'
    );
    for (const link of chapterLinks) {
      try {
        const url = new URL(link.href, location.href);
        const t = parseTimeToSeconds(url.searchParams.get('t'));
        if (typeof t === 'number') starts.push(t);
      } catch {
        // ignore invalid link
      }
    }

    const uniqueSorted = Array.from(new Set(starts))
      .filter(t => Number.isFinite(t) && t > 0 && t < (videoDuration || Infinity))
      .sort((a, b) => a - b);

    if (!uniqueSorted.length) return null;
    return uniqueSorted[uniqueSorted.length - 1];
  }

  function goToNearEnd() {
    const v = findVideo();
    if (!v) return false;

    const ytSegmentStart = getYouTubeLastSegmentStart(v.duration || 0);
    if (typeof ytSegmentStart === 'number' && ytSegmentStart > 0) {
      v.currentTime = ytSegmentStart;
      showOSD(`⏭  Last segment  (${fmt(ytSegmentStart)})`);
      return true;
    }

    const t = Math.max(0, (v.duration || 0) - endOffset);
    v.currentTime = t;
    showOSD(`⏭  -${endOffset}s  (${fmt(t)})`);
    return true;
  }

  function toggleFullscreen() {
    if (!IS_TOP) return false;

    if (isFullscreenActive()) {
      exitFullscreen().then(success => {
        if (success) showOSD('⛶  Fullscreen off');
      });
      return true;
    }

    const video = findVideo();
    if (!video) return false;

    requestFullscreenFor(video).then(success => {
      showOSD(success ? '⛶  Fullscreen on' : '— Fullscreen unavailable —');
    });
    return true;
  }

  // ── Playlist detection (top frame only) ─────────────────────────────

  // Many sites wrap video links in out.php?l=<actualUrl> or similar redirects
  function resolveHref(a) {
    try {
      const u = new URL(a.href);
      for (const p of ['l', 'url', 'to', 'u', 'v', 'link', 'target', 'href']) {
        const val = u.searchParams.get(p);
        if (val && /^https?:\/\//i.test(val)) return val;
      }
      return a.href;
    } catch { return a.href; }
  }

  function isVideoUrl(href) {
    try {
      const url = new URL(href, location.href);
      const { pathname } = url;
      // Per-domain "all links" mode
      if (allLinksMode && url.hostname === location.hostname && pathname.length > 1) return true;
      // Direct video files
      if (/\.(mp4|mkv|avi|mov|wmv|flv|webm|m4v|ogv)(\?|$)/i.test(pathname)) return true;
      if (pathname === '/watch' && url.searchParams.get('v')) return true;
      if (/^\/(shorts|live)\/[a-z0-9_-]+/i.test(pathname)) return true;
      // Common video page URL patterns
      if (/\/video[s]?(\/|\.)[a-z0-9]/i.test(pathname)) return true;   // /video.abc123, /videos/123
      if (/\/(watch|play|film|movie|clip)(\/|\.)[a-z0-9]/i.test(pathname)) return true;
      if (/\/v\/[a-z0-9]/i.test(pathname)) return true;                 // /v/abc123
      return false;
    } catch { return false; }
  }

  function collectLinks() {
    const seen = new Set();
    const out = [];
    for (const a of document.querySelectorAll('a[href]')) {
      const href = resolveHref(a);
      if (!href || seen.has(href)) continue;
      if (isVideoUrl(href)) { seen.add(href); out.push(href); }
    }
    return out;
  }

  function collectLinkEntries() {
    if (isYouTubeHost()) {
      const seen = new Set();
      const entries = [];
      const cards = document.querySelectorAll(
        'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-playlist-video-renderer'
      );

      for (const card of cards) {
        const titleAnchor = card.querySelector('a#video-title[href], a#video-title-link[href]');
        const videoAnchor = titleAnchor || card.querySelector(
          'a#thumbnail[href], ytd-thumbnail a[href], a#video-title[href], a#video-title-link[href], a[href*="/watch?v="], a[href*="/shorts/"], a[href*="/live/"]'
        );
        if (!videoAnchor) continue;

        const href = resolveHref(videoAnchor);
        if (!href || !isVideoUrl(href)) continue;

        const key = getCanonicalVideoKey(href) || href;
        if (seen.has(key)) continue;
        seen.add(key);

        entries.push({ anchor: titleAnchor || videoAnchor, href, host: null });
      }

      return entries;
    }

    const seen = new Set();
    const entries = [];

    for (const anchor of document.querySelectorAll('a[href]')) {
      const href = resolveHref(anchor);
      if (!href || seen.has(href) || !isVideoUrl(href)) continue;
      seen.add(href);
      entries.push({ anchor, href, host: null });
    }

    return entries;
  }

  function isListingPage() {
    if (isYouTubeHost()) {
      const path = location.pathname || '/';
      const isWatchLike =
        path === '/watch' ||
        /^\/shorts\//i.test(path) ||
        /^\/live\//i.test(path);
      return !isWatchLike && listingPlaylistLinks.length > 1;
    }
    return !findVideo() && listingPlaylistLinks.length > 1;
  }

  function getBadgeHost(anchor, preferredHost = null) {
    if (isYouTubeHost()) return null;
    if (preferredHost) return preferredHost;

    const rect = anchor.getBoundingClientRect();
    const hasMedia = Boolean(anchor.querySelector('img, picture, video, canvas'));
    const canOverlay = hasMedia || (rect.width >= 120 && rect.height >= 60);

    if (!canOverlay) return null;
    return anchor;
  }

  function upsertBadge(anchor, href, order, preferredHost = null) {
    const host = getBadgeHost(anchor, preferredHost);
    let badge = host
      ? host.querySelector(`[${LINK_BADGE_ATTR}="${href}"]`)
      : anchor.parentElement?.querySelector(`[${LINK_BADGE_ATTR}="${href}"]`);

    if (!badge) {
      badge = document.createElement('span');
      badge.setAttribute('role', 'button');
      badge.tabIndex = 0;
      badge.setAttribute(LINK_BADGE_ATTR, href);

      const activate = event => {
        event.preventDefault();
        event.stopPropagation();
        toggleSetlistItem(href, true);
      };

      badge.addEventListener('click', activate);
      badge.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          activate(event);
        }
      });

      if (host) {
        if (getComputedStyle(host).position === 'static') {
          host.style.position = 'relative';
        }
        badge.style.cssText = [
          'position:absolute',
          'top:8px',
          'left:50%',
          'transform:translateX(-50%)',
          'display:flex',
          'align-items:center',
          'justify-content:center',
          'min-width:28px',
          'height:28px',
          'padding:0 7px',
          'border:1px solid rgba(255,255,255,.28)',
          'border-radius:999px',
          'background:rgba(15,15,15,.34)',
          'backdrop-filter:blur(4px)',
          '-webkit-backdrop-filter:blur(4px)',
          'color:#f6d365',
          'font:700 12px/1 system-ui,sans-serif',
          'cursor:pointer',
          'z-index:2147483646',
          'user-select:none',
          'box-shadow:0 2px 8px rgba(0,0,0,.22)'
        ].join(';');
        host.appendChild(badge);
      } else {
        const ytInlineTitle = isYouTubeHost();
        badge.style.cssText = [
          'display:inline-flex',
          'align-items:center',
          'justify-content:center',
          'min-width:1.5em',
          'height:1.5em',
          ytInlineTitle ? 'margin-left:6px' : 'margin-right:6px',
          'border:1px solid rgba(255,255,255,.24)',
          'border-radius:999px',
          'background:rgba(0,0,0,.26)',
          'color:#f6d365',
          'font:700 12px/1 system-ui,sans-serif',
          'cursor:pointer',
          'vertical-align:middle',
          'padding:0 4px',
          'user-select:none'
        ].join(';');

        if (ytInlineTitle) {
          anchor.insertAdjacentElement('afterend', badge);
        } else {
          anchor.parentNode?.insertBefore(badge, anchor);
        }
      }
    }

    const selected = Number.isInteger(order);
    badge.textContent = selected ? String(order + 1) : '☆';
    badge.title = selected
      ? `Remove from setlist (#${order + 1})`
      : 'Add to setlist';
    badge.style.opacity = selected ? '0.92' : '0.4';
    badge.style.color = selected ? '#ffe08a' : 'rgba(255,255,255,.9)';
    badge.style.background = selected ? 'rgba(246, 211, 101, .24)' : 'rgba(0,0,0,.20)';
    badge.style.borderColor = selected ? 'rgba(246, 211, 101, .55)' : 'rgba(255,255,255,.18)';
  }

  function renderListingBadges(state) {
    if (!IS_TOP || !isListingPage()) return;

    const selectedOrder = new Map();
    const selectedItems = Array.isArray(state?.setlist) ? state.setlist : [];
    selectedItems.forEach((url, index) => {
      const key = getCanonicalVideoKey(url) || url;
      if (!selectedOrder.has(key)) selectedOrder.set(key, index);
    });

    for (const { anchor, href, host } of collectLinkEntries()) {
      const key = getCanonicalVideoKey(href) || href;
      upsertBadge(anchor, href, selectedOrder.has(key) ? selectedOrder.get(key) : null, host);
    }
  }

  function refreshListingBadges() {
    if (!IS_TOP || !isListingPage()) return;
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }, state => {
      if (chrome.runtime.lastError || !state?.urls?.length) return;
      renderListingBadges(state);
    });
  }

  // Try to find current page's position in a list of URLs
  // (delegates to SetlistKeysShared.findMatchIndex)

  function navigateToUrl(rawUrl, delay = 0) {
    if (!isSafeNavigationUrl(rawUrl)) return;

    setTimeout(() => {
      window.top.location.href = rawUrl;
    }, delay);
  }

  // ── Navigation ───────────────────────────────────────────────────────

  function navVideo(direction) {
    const type = direction === 1 ? 'NAV_NEXT' : 'NAV_PREV';
    const video = findVideo();
    chrome.runtime.sendMessage({
      type,
      currentUrl: location.href,
      preserveFullscreen: isFullscreenActive(),
      preservePlayback: Boolean(video && !video.paused),
      audioState: video ? { muted: video.muted, volume: video.volume } : null
    }, res => {
      if (chrome.runtime.lastError) return;
      if (res && res.url) {
        const prefix = direction === 1 ? '▶▶' : '◀◀';
        const mode = res.mode === 'setlist' ? 'SET' : 'ALL';
        showOSD(`${prefix}  [${res.index + 1} / ${res.total}]  ${mode}`);
        navigateToUrl(res.url, 350);
      } else {
        showOSD(direction === 1 ? '— No next video —' : '— No previous video —');
      }
    });
  }

  function toggleSetlistItem(targetUrl = location.href, fromListing = false) {
    chrome.runtime.sendMessage({ type: 'TOGGLE_SETLIST_ITEM', currentUrl: targetUrl }, res => {
      if (chrome.runtime.lastError || !res?.ok) {
        showOSD('— Cannot mark video —');
        return;
      }

      if (fromListing) refreshListingBadges();

      showOSD(res.selected
        ? `★  Added to setlist (${res.count})`
        : `☆  Removed from setlist (${res.count})`);
    });
  }

  function toggleSetlistPlayback() {
    chrome.runtime.sendMessage({ type: 'TOGGLE_SETLIST_PLAYBACK', currentUrl: location.href }, res => {
      if (chrome.runtime.lastError || !res?.ok) {
        showOSD(res?.reason === 'empty-setlist'
          ? '— Setlist is empty —'
          : '— No playlist to start setlist —');
        return;
      }

      if (res.mode === 'setlist' && res.url) {
        showOSD(`SET start  [1 / ${res.total}]`);
        navigateToUrl(res.url, 250);
        return;
      }

      showOSD(`SET off  (${res.count} marked)`);
    });
  }

  function syncPlaylistState() {
    if (!IS_TOP) return;

    const links = collectLinks();
    listingPlaylistLinks = links;
    const listingRoute = isListingPage();

    chrome.runtime.sendMessage({ type: 'GET_PLAYLIST' }, p => {
      if (chrome.runtime.lastError) return;

      if (p?.urls?.length) {
        const idx = findMatchIndex(p.urls, location.href);
        if (idx !== -1) {
          chrome.runtime.sendMessage({ type: 'SET_INDEX', index: idx });
          return;
        }
      }

      const hasVideo = Boolean(findVideo());
      const idx = findMatchIndex(links, location.href);

      if (links.length > 1 && (listingRoute || !hasVideo || !p?.urls?.length)) {
        chrome.runtime.sendMessage({
          type: 'REGISTER_PLAYLIST',
          urls: links,
          index: idx
        }, () => {
          if (chrome.runtime.lastError) return;
          if (listingRoute && links.length > 1) refreshListingBadges();
        });
        return;
      }

      if (listingRoute && links.length > 1) {
        renderListingBadges(p);
      }
    });
  }

  function scheduleSyncPlaylistState(delay = 150) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncPlaylistState();
    }, delay);
  }

  function handleRouteChange() {
    if (!IS_TOP || location.href === lastHandledUrl) return;

    lastHandledUrl = location.href;
    scheduleSyncPlaylistState(120);
    restoreFullscreenIfNeeded();
    restorePlaybackIfNeeded();
  }

  function installRouteWatchers() {
    if (!IS_TOP) return;

    window.addEventListener('popstate', handleRouteChange, true);
    window.addEventListener('hashchange', handleRouteChange, true);
    document.addEventListener('yt-navigate-finish', handleRouteChange, true);
    document.addEventListener('yt-page-data-updated', handleRouteChange, true);

    const originalPushState = history.pushState;
    history.pushState = function (...args) {
      const result = originalPushState.apply(this, args);
      handleRouteChange();
      return result;
    };

    const originalReplaceState = history.replaceState;
    history.replaceState = function (...args) {
      const result = originalReplaceState.apply(this, args);
      handleRouteChange();
      return result;
    };

    setInterval(handleRouteChange, isYouTubeHost() ? 500 : 1000);

    if (isYouTubeHost()) {
      const observer = new MutationObserver(() => {
        scheduleSyncPlaylistState(250);
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  // ── Init: register playlist on listing pages ─────────────────────────

  if (IS_TOP) {
    // Load per-domain settings
    chrome.storage.local.get([ALL_LINKS_STORAGE_KEY, END_OFFSET_STORAGE_KEY], r => {
      allLinksMode = Boolean(r[ALL_LINKS_STORAGE_KEY]);
      if (allLinksMode) scheduleSyncPlaylistState(200);
      const stored = Number(r[END_OFFSET_STORAGE_KEY]);
      if (stored > 0) endOffset = stored;
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (ALL_LINKS_STORAGE_KEY in changes) {
        allLinksMode = Boolean(changes[ALL_LINKS_STORAGE_KEY].newValue);
        scheduleSyncPlaylistState(200);
      }
      if (END_OFFSET_STORAGE_KEY in changes) {
        const v = Number(changes[END_OFFSET_STORAGE_KEY].newValue);
        endOffset = v > 0 ? v : 30;
      }
    });

    syncPlaylistState();
    installRouteWatchers();

    restoreFullscreenIfNeeded();
    restorePlaybackIfNeeded();
  }

  // Respond to popup asking for this frame's hostname
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'GET_HOSTNAME') {
      sendResponse({ hostname: location.hostname });
      return true;
    }
  });

  // ── Keyboard handler ─────────────────────────────────────────────────

  function isEditableElement(element) {
    const tag = element?.tagName?.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(element?.isContentEditable);
  }

  document.addEventListener('keydown', function (e) {
    // Ignore synthetic or modified key events so page scripts cannot drive extension actions.
    if (!e.isTrusted || e.altKey || e.ctrlKey || e.metaKey) return;
    if (isEditableElement(document.activeElement)) return;

    switch (e.key) {
      case 'ArrowLeft':  if (seek(-10))      e.preventDefault(); break;
      case 'ArrowRight': if (seek(10))       e.preventDefault(); break;
      case 'Home':       if (goToStart())    e.preventDefault(); break;
      case 'End':        if (goToNearEnd())  e.preventDefault(); break;
      case 'f': case 'F': if (toggleFullscreen()) e.preventDefault(); break;
      case 'n': case 'N': navVideo(1);  e.preventDefault(); break;
      case 'p': case 'P': navVideo(-1); e.preventDefault(); break;
      case 'm': case 'M': toggleSetlistItem(); e.preventDefault(); break;
      case 's': case 'S': toggleSetlistPlayback(); e.preventDefault(); break;
    }
  }, true); // capture phase — intercepts before site's own handlers

})();
