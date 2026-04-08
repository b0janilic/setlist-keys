const SNAPSHOTS_STORAGE_KEY = 'saved_playlists';
const MAX_SAVED_SNAPSHOTS = 100;
const io = globalThis.SetlistKeysIO;

let activeTab = null;
let activeHostname = '';
let savedSnapshots = [];

function getElement(id) {
  return document.getElementById(id);
}

function setStatusContent(parts) {
  const statusEl = getElement('status');
  statusEl.replaceChildren();

  for (const part of parts) {
    if (typeof part === 'string') {
      statusEl.appendChild(document.createTextNode(part));
      continue;
    }

    if (part?.type === 'strong') {
      const strong = document.createElement('strong');
      strong.textContent = part.text;
      statusEl.appendChild(strong);
      continue;
    }

    if (part?.type === 'break') {
      statusEl.appendChild(document.createElement('br'));
    }
  }
}

function getActiveTab() {
  return new Promise(resolve => {
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      resolve(tabs?.[0] ?? null);
    });
  });
}

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function sendRuntimeMessage(message) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage(message, response => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response);
    });
  });
}

function sendTabMessage(tabId, message) {
  return new Promise(resolve => {
    chrome.tabs.sendMessage(tabId, message, { frameId: 0 }, response => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response);
    });
  });
}

function storageGet(area, keys) {
  return new Promise(resolve => {
    chrome.storage[area].get(keys, result => resolve(result));
  });
}

function storageSet(area, value) {
  return new Promise(resolve => {
    chrome.storage[area].set(value, () => resolve());
  });
}

function storageRemove(area, keys) {
  return new Promise(resolve => {
    chrome.storage[area].remove(keys, () => resolve());
  });
}

function getHostnameFromUrl(rawUrl) {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname || '';
  } catch {
    return '';
  }
}

function formatSnapshotTime(savedAt) {
  if (!savedAt) return '';
  const date = new Date(savedAt);
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function setFeedback(message, tone = 'info') {
  const feedbackEl = getElement('snapshot-feedback');
  feedbackEl.textContent = message || '';
  feedbackEl.style.color = tone === 'error' ? '#ef9a9a' : '#80cbc4';
}

function updateStatus(state) {
  const statusEl = getElement('status');
  const dot = getElement('dot');

  if (state && Array.isArray(state.urls) && state.urls.length > 0) {
    dot.classList.add('active');
    const pos = state.index >= 0 ? state.index + 1 : '?';
    const mode = state.mode === 'setlist' ? 'SET' : 'ALL';
    const marked = Array.isArray(state.setlist) ? state.setlist.length : 0;
    setStatusContent([
      'Playlist: ',
      { type: 'strong', text: `${pos} / ${state.urls.length}` },
      { type: 'break' },
      'Mode: ',
      { type: 'strong', text: mode },
      ' · Marked: ',
      { type: 'strong', text: String(marked) }
    ]);
    return;
  }

  dot.classList.remove('active');
  statusEl.textContent = 'No playlist detected on this tab.';
}

function getSnapshotsForHost() {
  return savedSnapshots
    .filter(snapshot => snapshot.hostname === activeHostname)
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

function getSelectedSnapshot() {
  const selectedId = getElement('snapshot-select').value;
  return getSnapshotsForHost().find(item => item.id === selectedId) ?? null;
}

function renderSnapshotOptions() {
  const select = getElement('snapshot-select');
  const loadButton = getElement('load-snapshot');
  const exportButton = getElement('export-snapshot');
  const deleteButton = getElement('delete-snapshot');
  const hostSnapshots = getSnapshotsForHost();
  const previousValue = select.value;

  select.innerHTML = '';

  if (!hostSnapshots.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No saved lists for this site';
    select.appendChild(option);
    loadButton.disabled = true;
    exportButton.disabled = true;
    deleteButton.disabled = true;
    return;
  }

  for (const snapshot of hostSnapshots) {
    const option = document.createElement('option');
    option.value = snapshot.id;
    option.textContent = `${snapshot.name} · ${snapshot.playlist.urls.length} items · ${formatSnapshotTime(snapshot.savedAt)}`;
    select.appendChild(option);
  }

  select.value = hostSnapshots.some(snapshot => snapshot.id === previousValue)
    ? previousValue
    : hostSnapshots[0].id;
  loadButton.disabled = false;
  exportButton.disabled = false;
  deleteButton.disabled = false;
}

async function refreshSnapshots() {
  const result = await storageGet('local', SNAPSHOTS_STORAGE_KEY);
  savedSnapshots = Array.isArray(result[SNAPSHOTS_STORAGE_KEY]) ? result[SNAPSHOTS_STORAGE_KEY] : [];
  renderSnapshotOptions();
}

async function refreshStatus() {
  if (!activeTab?.id) return;
  const state = await sendRuntimeMessage({ type: 'GET_STATUS', tabId: activeTab.id });
  updateStatus(state);
}

async function saveSnapshot() {
  if (!activeTab?.id || !activeHostname) return;

  const state = await sendRuntimeMessage({ type: 'GET_STATUS', tabId: activeTab.id });
  if (!state?.urls?.length) {
    setFeedback('Nothing to save on this tab.', 'error');
    return;
  }

  const nameInput = getElement('snapshot-name');
  const manualName = io.normalizeSnapshotName(nameInput.value);
  const snapshotName = manualName || `${activeHostname} ${new Date().toLocaleString()}`;
  const snapshot = {
    id: `snapshot_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    hostname: activeHostname,
    name: snapshotName,
    savedAt: Date.now(),
    playlist: {
      urls: Array.isArray(state.urls) ? state.urls : [],
      index: Number.isInteger(state.index) ? state.index : -1,
      setlist: Array.isArray(state.setlist) ? state.setlist : [],
      mode: state.mode === 'setlist' ? 'setlist' : 'all'
    }
  };

  const nextSnapshots = [snapshot].concat(
    savedSnapshots.filter(existing => !(existing.hostname === snapshot.hostname && existing.name === snapshot.name))
  ).slice(0, MAX_SAVED_SNAPSHOTS);

  await storageSet('local', { [SNAPSHOTS_STORAGE_KEY]: nextSnapshots });
  nameInput.value = snapshotName;
  await refreshSnapshots();
  setFeedback(`Saved "${snapshotName}".`);
}

async function loadSnapshot() {
  if (!activeTab?.id) return;

  const snapshot = getSelectedSnapshot();
  if (!snapshot) {
    setFeedback('Choose a saved list first.', 'error');
    return;
  }

  const result = await sendRuntimeMessage({
    type: 'LOAD_PLAYLIST',
    tabId: activeTab.id,
    playlist: snapshot.playlist
  });

  if (!result?.ok) {
    setFeedback('Saved list is empty or invalid.', 'error');
    return;
  }

  await refreshStatus();
  setFeedback(`Loaded "${snapshot.name}".`);
}

async function deleteSnapshot() {
  const snapshot = getSelectedSnapshot();
  if (!snapshot) {
    setFeedback('Choose a saved list first.', 'error');
    return;
  }

  const nextSnapshots = savedSnapshots.filter(item => item.id !== snapshot.id);
  await storageSet('local', { [SNAPSHOTS_STORAGE_KEY]: nextSnapshots });
  await refreshSnapshots();
  setFeedback(`Deleted "${snapshot.name}".`);
}

function exportSnapshot() {
  const snapshot = getSelectedSnapshot();
  if (!snapshot) {
    setFeedback('Choose a saved list first.', 'error');
    return;
  }

  const exportText = io.buildSnapshotExport(snapshot);
  const filename = `${io.sanitizeFilenamePart(snapshot.hostname, 'site')}--${io.sanitizeFilenamePart(snapshot.name, 'setlist')}.txt`;
  downloadTextFile(filename, exportText);
  setFeedback(`Exported "${snapshot.name}".`);
}

function upsertImportedSnapshot(importedSnapshot) {
  const snapshot = {
    ...importedSnapshot,
    id: `snapshot_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    hostname: activeHostname || importedSnapshot.hostname,
    name: io.normalizeSnapshotName(importedSnapshot.name)
  };

  savedSnapshots = [snapshot].concat(
    savedSnapshots.filter(existing => !(existing.hostname === snapshot.hostname && existing.name === snapshot.name))
  ).slice(0, MAX_SAVED_SNAPSHOTS);

  return storageSet('local', { [SNAPSHOTS_STORAGE_KEY]: savedSnapshots });
}

async function importSnapshotFile(file) {
  if (!file) return;

  const text = await file.text();
  const parsed = io.parseSnapshotImport(text, activeHostname);
  if (!parsed.ok) {
    setFeedback('Import file does not contain valid URLs.', 'error');
    return;
  }

  await upsertImportedSnapshot(parsed.snapshot);
  await refreshSnapshots();
  setFeedback(`Imported "${parsed.snapshot.name}".`);
}

async function clearCurrentPlaylist() {
  if (!activeTab?.id) return;

  await sendRuntimeMessage({ type: 'CLEAR_PLAYLIST', tabId: activeTab.id });
  await refreshStatus();
  setFeedback('Cleared playlist for this tab.');
}

async function loadDomainSettings() {
  const section = getElement('domain-section');
  const label = getElement('domain-label');
  const toggle = getElement('alllinks-toggle');
  const offsetInput = getElement('end-offset-input');

  if (!activeHostname) {
    section.style.display = 'none';
    return;
  }

  section.style.display = 'block';
  label.textContent = activeHostname;

  const storageKey = `alllinks_${activeHostname}`;
  const endKey = `endoffset_${activeHostname}`;
  const result = await storageGet('local', [storageKey, endKey]);

  toggle.checked = Boolean(result[storageKey]);
  offsetInput.value = result[endKey] > 0 ? String(result[endKey]) : '';

  toggle.onchange = async () => {
    await storageSet('local', { [storageKey]: toggle.checked });
  };

  offsetInput.onchange = async () => {
    const value = parseInt(offsetInput.value, 10);
    if (value > 0) {
      const clampedValue = Math.min(600, value);
      await storageSet('local', { [endKey]: clampedValue });
      offsetInput.value = String(clampedValue);
      return;
    }

    await storageRemove('local', endKey);
    offsetInput.value = '';
  };
}

async function init() {
  activeTab = await getActiveTab();
  if (!activeTab?.id) {
    updateStatus(null);
    return;
  }

  const hostResponse = await sendTabMessage(activeTab.id, { type: 'GET_HOSTNAME' });
  activeHostname = hostResponse?.hostname || getHostnameFromUrl(activeTab.url);

  getElement('snapshot-section').style.display = activeHostname ? 'block' : 'none';
  getElement('save-snapshot').addEventListener('click', saveSnapshot);
  getElement('load-snapshot').addEventListener('click', loadSnapshot);
  getElement('import-snapshot').addEventListener('click', () => getElement('import-file').click());
  getElement('export-snapshot').addEventListener('click', exportSnapshot);
  getElement('delete-snapshot').addEventListener('click', deleteSnapshot);
  getElement('clear-current').addEventListener('click', clearCurrentPlaylist);
  getElement('import-file').addEventListener('change', async event => {
    await importSnapshotFile(event.target.files?.[0] ?? null);
    event.target.value = '';
  });

  await refreshStatus();
  await loadDomainSettings();
  await refreshSnapshots();

  if (activeHostname) {
    setFeedback('');
  } else {
    setFeedback('Saved lists are unavailable on this page.', 'error');
  }

  getElement('snapshot-name').placeholder = activeHostname
    ? `Snapshot name for ${activeHostname}`
    : 'Snapshot name';
}

init();