# Release Plan — Setlist Keys v0.1.0

This file describes every step needed to fix outstanding issues and prepare the extension for open-source release on GitHub + Chrome Web Store submission. Each task is self-contained and can be executed in order.

---

## Task 1: Add `dist/` to `.gitignore`

**File:** `.gitignore`

Append `dist/` on a new line. The packaging script writes build output there and it must not be committed.

---

## Task 2: Remove the `G` key binding from content.js

**File:** `content.js`

The keyboard handler currently maps both `G` and `S` to `toggleSetlistPlayback()`. `G` is undocumented and was likely a leftover. Remove the `case 'g': case 'G':` line so only `S` triggers setlist playback.

Current code (around line 834):

```js
      case 'g': case 'G':
      case 's': case 'S': toggleSetlistPlayback(); e.preventDefault(); break;
```

Change to:

```js
      case 's': case 'S': toggleSetlistPlayback(); e.preventDefault(); break;
```

---

## Task 3: Extract shared utilities into `shared.js`

The functions `getCanonicalVideoKey`, `normalizeHttpUrl`, and the `findMatchIndex` / `matchIndex` logic are duplicated between `background.js` and `content.js`. Extract them into a single shared module to eliminate divergence risk.

### 3a: Create `shared.js`

Create a new file `shared.js` with an IIFE that exposes its API on `globalThis.SetlistKeysShared` (same pattern as `setlist-io.js`). Also export via `module.exports` for Node tests.

Extract these functions from `background.js` into `shared.js`:

- `getCanonicalVideoKey(rawUrl)` — copy verbatim from `background.js` (lines 5-33). Note: the content.js version uses `new URL(rawUrl, location.href)` as a second argument. The shared version should accept an optional `baseUrl` parameter: `getCanonicalVideoKey(rawUrl, baseUrl)` and pass it to `new URL(rawUrl, baseUrl)`. If `baseUrl` is not provided, omit the second argument (same as current background.js behavior).
- `normalizeHttpUrl(rawUrl)` — copy verbatim from `background.js` (lines 35-45). This is also in `setlist-io.js`; remove it from `setlist-io.js` and import from shared instead.
- `findMatchIndex(urls, current, getCanonicalVideoKeyFn)` — copy verbatim from `background.js` (lines 63-96). This is the same logic as `matchIndex` in content.js.

The module structure:

```js
(function (globalScope) {
  'use strict';

  function getCanonicalVideoKey(rawUrl, baseUrl) { /* ... */ }
  function normalizeHttpUrl(rawUrl) { /* ... */ }
  function findMatchIndex(urls, current) { /* ... uses getCanonicalVideoKey internally */ }

  const api = { getCanonicalVideoKey, normalizeHttpUrl, findMatchIndex };
  globalScope.SetlistKeysShared = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

### 3b: Update `background.js`

- Remove the local definitions of `getCanonicalVideoKey`, `normalizeHttpUrl`, `findMatchIndex`, and `isValidTabId` helper stays.
- At the top of the file, add a comment: `// Depends on shared.js (loaded via importScripts)`
- Add `importScripts('shared.js');` as the first executable line.
- Replace all calls to the removed functions with references to `SetlistKeysShared.getCanonicalVideoKey`, `SetlistKeysShared.normalizeHttpUrl`, `SetlistKeysShared.findMatchIndex`. Or destructure at the top: `const { getCanonicalVideoKey, normalizeHttpUrl, findMatchIndex } = SetlistKeysShared;`
- The `normalizeUrlList` function uses `normalizeHttpUrl` and `findMatchIndex` — it should now reference the shared versions.

### 3c: Update `content.js`

- Remove the local definitions of `getCanonicalVideoKey` and `matchIndex`.
- Inside the IIFE, destructure from `SetlistKeysShared`: `const { getCanonicalVideoKey, normalizeHttpUrl, findMatchIndex } = globalThis.SetlistKeysShared;`
- Replace all calls to the deleted `matchIndex(urls, current)` with `findMatchIndex(urls, current)`.
- Where content.js currently calls `getCanonicalVideoKey` with a relative URL (passing `location.href` as base), change to `getCanonicalVideoKey(rawUrl, location.href)`.

### 3d: Update `setlist-io.js`

- Remove the local `normalizeHttpUrl` function.
- At the top of the IIFE, read from shared: `const normalizeHttpUrl = globalScope.SetlistKeysShared?.normalizeHttpUrl || function(raw) { /* inline fallback for Node test compat */ };`
- Actually, since both files export via `module.exports`, in Node tests require order matters. Simpler approach: in `setlist-io.js`, keep `normalizeHttpUrl` as-is but add a note that it mirrors `shared.js`. OR: make `setlist-io.js` require `shared.js` when in Node context. Recommended: keep the `normalizeHttpUrl` in `setlist-io.js` unchanged for now. The duplication is limited to one trivial 8-line function that is unlikely to diverge, and removing it would complicate the module loading. Add a comment `// Mirrors SetlistKeysShared.normalizeHttpUrl` above it.

### 3e: Update `manifest.json`

The service worker in manifest V3 does not support multiple scripts directly. Change the background configuration to use `importScripts`:

```json
"background": {
  "service_worker": "background.js"
}
```

This stays the same — `background.js` will call `importScripts('shared.js')` at runtime, which is supported in service workers.

### 3f: Update `popup.html`

Add `<script src="shared.js"></script>` before the existing `<script src="setlist-io.js">` line so the popup context also has access if needed (setlist-io.js references it).

Actually, check if popup.js uses any of the shared functions. It does not directly — it delegates to background.js via messages. `setlist-io.js` in popup context would need `normalizeHttpUrl` but we decided to keep it local there. So no change needed to popup.html unless setlist-io.js starts depending on shared.js. **Skip this sub-step.**

### 3g: Update `content_scripts` in manifest.json

Add `shared.js` before `content.js` in the content scripts array:

```json
"content_scripts": [
  {
    "matches": ["http://*/*", "https://*/*"],
    "js": ["shared.js", "content.js"],
    "all_frames": true,
    "run_at": "document_end"
  }
]
```

### 3h: Update `scripts/package_extension.sh`

Add a line to copy `shared.js` into the package:

```sh
cp "$ROOT_DIR/shared.js" "$TMP_DIR/"
```

---

## Task 4: Add tests for shared.js

**File:** `tests/shared.test.js`

Add a test file covering the extracted shared functions:

- `getCanonicalVideoKey` returns correct keys for YouTube watch URLs, shorts, live, and generic paths. Returns `null` for empty/invalid input.
- `getCanonicalVideoKey` with `baseUrl` resolves relative URLs.
- `normalizeHttpUrl` accepts http/https, rejects others, handles whitespace.
- `findMatchIndex` finds exact matches, host+path matches, canonical key matches, and redirect-encoded URLs. Returns -1 for no match.

Use `node:test` and `node:assert/strict` (same pattern as existing test file).

Update `package.json` — no change needed since `npm test` runs `node --test` which auto-discovers `tests/*.test.js`.

---

## Task 5: Verify all tests pass

Run `npm test` and confirm all tests (old + new) pass with 0 failures.

---

## Task 6: Clean up `IMPLEMENTATION_LOG.md`

This is an internal dev log. It should not be in the release zip and arguably not prominent in the repo. 

- The packaging script already excludes it (only copies specific files). Confirmed — no action needed for the zip.
- Keep it in the repo for history. No change.

---

## Task 7: Create initial git commit

Run the following:

```sh
git add -A
git commit -m "v0.1.0: initial release of Setlist Keys"
git tag v0.1.0
```

---

## Task 8: Verify packaging still works

Run `npm run package` and confirm the zip is created in `dist/` with all required files including `shared.js`.

---

## Summary of files changed

| File | Action |
|------|--------|
| `.gitignore` | Add `dist/` |
| `shared.js` | **New** — extracted shared utilities |
| `background.js` | Remove duplicated functions, importScripts shared.js |
| `content.js` | Remove duplicated functions, use SetlistKeysShared; remove G key |
| `setlist-io.js` | Add comment about normalizeHttpUrl mirroring shared.js |
| `manifest.json` | Add shared.js to content_scripts.js array |
| `scripts/package_extension.sh` | Add shared.js to copy list |
| `tests/shared.test.js` | **New** — tests for shared utilities |
