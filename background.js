// background.js — service worker
// Stores per-tab video playlists in chrome.storage.session
// (persists even when service worker sleeps, cleared on browser close)
// Depends on shared.js (loaded via importScripts).

importScripts('shared.js');

const { getCanonicalVideoKey, normalizeHttpUrl, findMatchIndex } = SetlistKeysShared;

function normalizeUrlList(rawUrls) {
  if (!Array.isArray(rawUrls)) return [];

  const normalized = [];
  for (const rawUrl of rawUrls) {
    const url = normalizeHttpUrl(rawUrl);
    if (!url || findMatchIndex(normalized, url) !== -1) continue;
    normalized.push(url);
  }

  return normalized;
}

function isValidTabId(tabId) {
  return Number.isInteger(tabId) && tabId >= 0;
}

function getActiveUrls(state) {
  if (state.mode !== 'setlist') {
    return state.urls;
  }

  if (!Array.isArray(state.setlist) || state.setlist.length === 0) {
    return [];
  }

  return state.urls.filter(url => findMatchIndex(state.setlist, url) !== -1);
}

function mergeUniqueUrls(existingUrls, incomingUrls) {
  const merged = [];

  for (const url of normalizeUrlList(existingUrls)) {
    if (findMatchIndex(merged, url) !== -1) continue;
    merged.push(url);
  }

  for (const url of normalizeUrlList(incomingUrls)) {
    if (findMatchIndex(merged, url) !== -1) continue;
    merged.push(url);
  }

  return merged;
}

function getWrappedActiveIndex(activeUrls, currentUrl, fallbackUrl, direction) {
  if (!Array.isArray(activeUrls) || activeUrls.length === 0) return -1;

  let currentActiveIndex = findMatchIndex(activeUrls, currentUrl);
  if (currentActiveIndex === -1 && fallbackUrl) {
    currentActiveIndex = findMatchIndex(activeUrls, fallbackUrl);
  }

  if (currentActiveIndex === -1) {
    return direction === 1 ? 0 : activeUrls.length - 1;
  }

  return (currentActiveIndex + direction + activeUrls.length) % activeUrls.length;
}

function normalizePlaylistState(rawState) {
  const urls = mergeUniqueUrls([], rawState?.urls);
  const setlist = Array.isArray(rawState?.setlist)
    ? normalizeUrlList(rawState.setlist).filter(url => findMatchIndex(urls, url) !== -1)
    : [];
  const index = Number.isInteger(rawState?.index) && rawState.index >= 0 && rawState.index < urls.length
    ? rawState.index
    : (urls.length ? 0 : -1);

  return {
    urls,
    index,
    restoreFullscreen: false,
    restorePlayback: false,
    restoreMuted: false,
    restoreVolume: 1,
    setlist,
    mode: rawState?.mode === 'setlist' && setlist.length ? 'setlist' : 'all'
  };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // tabId comes from content script sender; popup passes it explicitly
  const tabId = msg.tabId ?? sender.tab?.id;
  if (!isValidTabId(tabId)) { sendResponse(null); return true; }

  const key = `playlist_${tabId}`;

  switch (msg.type) {

    case 'REGISTER_PLAYLIST':
      chrome.storage.session.get(key).then(r => {
        const previous = r[key] ?? {};
        const previousSetlist = Array.isArray(previous.setlist) ? previous.setlist : [];
        const mergedUrls = mergeUniqueUrls(previous.urls, msg.urls);
        const filteredSetlist = previousSetlist.filter(url => findMatchIndex(mergedUrls, url) !== -1);
        let nextIndex = previous.index ?? -1;

        if (Number.isInteger(msg.index) && msg.index >= 0 && Array.isArray(msg.urls) && msg.index < msg.urls.length) {
          const currentUrl = msg.urls[msg.index];
          const mergedIndex = findMatchIndex(mergedUrls, currentUrl);
          if (mergedIndex !== -1) nextIndex = mergedIndex;
        }

        chrome.storage.session
          .set({
            [key]: {
              urls: mergedUrls,
              index: nextIndex,
              restoreFullscreen: Boolean(previous.restoreFullscreen),
              restorePlayback: Boolean(previous.restorePlayback),
              restoreMuted: Boolean(previous.restoreMuted),
              restoreVolume: typeof previous.restoreVolume === 'number' ? previous.restoreVolume : 1,
              setlist: filteredSetlist,
              mode: previous.mode === 'setlist' ? 'setlist' : 'all'
            }
          })
          .then(() => sendResponse({ ok: true }));
      });
      return true;

    case 'GET_PLAYLIST':
    case 'GET_STATUS':
      chrome.storage.session.get(key)
        .then(r => sendResponse(r[key] ?? null));
      return true;

    case 'LOAD_PLAYLIST': {
      const nextState = normalizePlaylistState(msg.playlist);
      if (!nextState.urls.length) {
        sendResponse({ ok: false, reason: 'empty-playlist' });
        return true;
      }

      chrome.storage.session
        .set({ [key]: nextState })
        .then(() => sendResponse({ ok: true, state: nextState }));
      return true;
    }

    case 'CLEAR_PLAYLIST':
      chrome.storage.session.remove(key)
        .then(() => sendResponse({ ok: true }));
      return true;

    case 'SET_INDEX':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (p) {
          if (!Number.isInteger(msg.index) || msg.index < 0 || msg.index >= p.urls.length) {
            sendResponse({ ok: false, reason: 'invalid-index' });
            return;
          }

          p.index = msg.index;
          chrome.storage.session.set({ [key]: p }).then(() => sendResponse({ ok: true }));
          return;
        }
        sendResponse({ ok: true });
      });
      return true;

    case 'TOGGLE_SETLIST_ITEM':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (!p?.urls?.length) {
          sendResponse({ ok: false, reason: 'no-playlist' });
          return;
        }

        const currentUrl = normalizeHttpUrl(msg.currentUrl);
        if (!currentUrl) {
          sendResponse({ ok: false, reason: 'invalid-url' });
          return;
        }

        const matchedIndex = findMatchIndex(p.urls, currentUrl);
        const selectedUrl = matchedIndex !== -1 ? p.urls[matchedIndex] : currentUrl;
        const setlistIndex = findMatchIndex(p.setlist ?? [], selectedUrl);

        if (!Array.isArray(p.setlist)) p.setlist = [];

        let selected;
        if (setlistIndex !== -1) {
          p.setlist.splice(setlistIndex, 1);
          selected = false;
        } else {
          p.setlist.push(selectedUrl);
          selected = true;
        }

        chrome.storage.session.set({ [key]: p }).then(() => {
          sendResponse({ ok: true, selected, count: p.setlist.length });
        });
      });
      return true;

    case 'TOGGLE_NAV_MODE':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (!p?.urls?.length) {
          sendResponse({ ok: false, reason: 'no-playlist' });
          return;
        }

        p.mode = p.mode === 'setlist' ? 'all' : 'setlist';
        chrome.storage.session.set({ [key]: p }).then(() => {
          sendResponse({ ok: true, mode: p.mode, count: (p.setlist ?? []).length });
        });
      });
      return true;

    case 'TOGGLE_SETLIST_PLAYBACK':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (!p?.urls?.length) {
          sendResponse({ ok: false, reason: 'no-playlist' });
          return;
        }

        if (!Array.isArray(p.setlist) || p.setlist.length === 0) {
          sendResponse({ ok: false, reason: 'empty-setlist' });
          return;
        }

        if (p.mode === 'setlist') {
          p.mode = 'all';
          const currentUrl = normalizeHttpUrl(msg.currentUrl);
          const matchedIndex = currentUrl ? findMatchIndex(p.urls, currentUrl) : -1;
          if (matchedIndex !== -1) p.index = matchedIndex;
          chrome.storage.session.set({ [key]: p }).then(() => {
            sendResponse({ ok: true, mode: p.mode, count: p.setlist.length });
          });
          return;
        }

        p.mode = 'setlist';
        const activeUrls = getActiveUrls(p);
        if (!activeUrls.length) {
          chrome.storage.session.set({ [key]: p }).then(() => {
            sendResponse({ ok: false, reason: 'empty-setlist' });
          });
          return;
        }

        const firstUrl = activeUrls[0];
        p.index = findMatchIndex(p.urls, firstUrl);
        chrome.storage.session.set({ [key]: p }).then(() => {
          sendResponse({
            ok: true,
            mode: p.mode,
            count: p.setlist.length,
            url: firstUrl,
            index: 0,
            total: activeUrls.length
          });
        });
      });
      return true;

    case 'SET_FULLSCREEN_STATE':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (p) {
          p.restoreFullscreen = Boolean(msg.restoreFullscreen);
          chrome.storage.session.set({ [key]: p }).then(() => sendResponse({ ok: true }));
          return;
        }
        sendResponse({ ok: true });
      });
      return true;

    case 'SET_PLAYBACK_STATE':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (p) {
          p.restorePlayback = Boolean(msg.restorePlayback);
          chrome.storage.session.set({ [key]: p }).then(() => sendResponse({ ok: true }));
          return;
        }
        sendResponse({ ok: true });
      });
      return true;

    case 'CONSUME_FULLSCREEN_STATE':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (!p) {
          sendResponse({ restoreFullscreen: false });
          return;
        }
        const restoreFullscreen = Boolean(p.restoreFullscreen);
        p.restoreFullscreen = false;
        chrome.storage.session
          .set({ [key]: p })
          .then(() => sendResponse({ restoreFullscreen }));
      });
      return true;

    case 'CONSUME_PLAYBACK_STATE':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (!p) {
          sendResponse({ restorePlayback: false, muted: false, volume: 1 });
          return;
        }
        const restorePlayback = Boolean(p.restorePlayback);
        const muted = Boolean(p.restoreMuted);
        const volume = typeof p.restoreVolume === 'number' ? p.restoreVolume : 1;
        p.restorePlayback = false;
        chrome.storage.session
          .set({ [key]: p })
          .then(() => sendResponse({ restorePlayback, muted, volume }));
      });
      return true;

    case 'NAV_NEXT':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (!p?.urls?.length) {
          sendResponse(null);
          return;
        }

        const currentUrl = normalizeHttpUrl(msg.currentUrl);
        const matchedIndex = currentUrl ? findMatchIndex(p.urls, currentUrl) : -1;
        if (matchedIndex !== -1) p.index = matchedIndex;

        const activeUrls = getActiveUrls(p);
        const fallbackUrl = p.index >= 0 && p.index < p.urls.length ? p.urls[p.index] : null;
        const nextActiveIndex = getWrappedActiveIndex(activeUrls, currentUrl, fallbackUrl, 1);

        if (nextActiveIndex === -1) {
          sendResponse(null);
          return;
        }

        const nextUrl = activeUrls[nextActiveIndex];
        p.index = findMatchIndex(p.urls, nextUrl);
        p.restoreFullscreen = Boolean(msg.preserveFullscreen);
        p.restorePlayback = Boolean(msg.preservePlayback);
        p.restoreMuted = Boolean(msg.audioState?.muted);
        p.restoreVolume = typeof msg.audioState?.volume === 'number'
          ? Math.max(0, Math.min(1, msg.audioState.volume))
          : 1;
        chrome.storage.session
          .set({ [key]: p })
          .then(() => sendResponse({
            url: nextUrl,
            index: nextActiveIndex,
            total: activeUrls.length,
            mode: p.mode
          }));
      });
      return true;

    case 'NAV_PREV':
      chrome.storage.session.get(key).then(r => {
        const p = r[key];
        if (!p?.urls?.length) {
          sendResponse(null);
          return;
        }

        const currentUrl = normalizeHttpUrl(msg.currentUrl);
        const matchedIndex = currentUrl ? findMatchIndex(p.urls, currentUrl) : -1;
        if (matchedIndex !== -1) p.index = matchedIndex;

        const activeUrls = getActiveUrls(p);
        const fallbackUrl = p.index >= 0 && p.index < p.urls.length ? p.urls[p.index] : null;
        const prevActiveIndex = getWrappedActiveIndex(activeUrls, currentUrl, fallbackUrl, -1);

        if (prevActiveIndex === -1) {
          sendResponse(null);
          return;
        }

        const prevUrl = activeUrls[prevActiveIndex];
        p.index = findMatchIndex(p.urls, prevUrl);
        p.restoreFullscreen = Boolean(msg.preserveFullscreen);
        p.restorePlayback = Boolean(msg.preservePlayback);
        p.restoreMuted = Boolean(msg.audioState?.muted);
        p.restoreVolume = typeof msg.audioState?.volume === 'number'
          ? Math.max(0, Math.min(1, msg.audioState.volume))
          : 1;
        chrome.storage.session
          .set({ [key]: p })
          .then(() => sendResponse({
            url: prevUrl,
            index: prevActiveIndex,
            total: activeUrls.length,
            mode: p.mode
          }));
      });
      return true;

    default:
      sendResponse(null);
      return true;
  }
});

// Clean up when tab closes
chrome.tabs.onRemoved.addListener(tabId => {
  chrome.storage.session.remove(`playlist_${tabId}`);
});
