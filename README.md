# Setlist Keys

Setlist Keys is a Chrome extension that adds keyboard-first navigation for video pages.

## What It Does

- Seek backward and forward with the arrow keys.
- Jump to the start or near the end of the current video.
- Toggle fullscreen with a single key.
- Move to the next or previous detected video on listing pages.
- Mark videos into a setlist and play only marked items.
- Save, reload, import, and export playlists per site in the popup.

## Default Shortcuts

- `Left` / `Right`: seek `-10s` / `+10s`
- `Home`: jump to start
- `End`: jump to last chapter or configured end offset
- `F`: toggle fullscreen
- `N` / `P`: next / previous video
- `M`: mark or unmark current video
- `S`: start or stop setlist playback

## Import And Export

- Export creates a plain-text `.txt` file from the selected saved list.
- Import reads a plain-text `.txt` file with one URL per line.
- If the file contains Setlist Keys metadata headers, name and mode are restored as well.

## Permissions

- `storage`: used to store playlist state, setlists, and per-site settings locally in Chrome.
- Content script access on `http://*/*` and `https://*/*`: needed to detect videos and navigate between links on pages where the user wants keyboard control.

## Privacy Disclosure Draft

Setlist Keys processes page URLs and video link URLs inside the browser to build playlists and setlists for the active tab.

Setlist Keys stores the following data locally using Chrome storage:

- current playlist state per tab
- saved playlists per hostname
- per-site settings such as end-offset and all-links mode

Setlist Keys does not send browsing data, saved playlists, or page content to any remote server.

## Chrome Web Store Draft Copy

### Short Description

Keyboard-first navigation for video pages: seek, jump, next/previous, setlists, and saved playlists.

### Full Description

Setlist Keys makes video browsing faster when you prefer the keyboard over the mouse.

Features:

- Seek backward and forward with left and right arrow keys.
- Jump to the start with `Home`.
- Jump to the last chapter or a configurable offset from the end with `End`.
- Toggle fullscreen with `F`.
- Navigate to the next or previous detected video with `N` and `P`.
- Mark videos into a setlist and play only the marked items.
- Save playlists per site, reload them later, and import or export them as plain text.

Data handling:

- Playlist data and settings are stored locally in Chrome storage.
- No analytics, no remote sync, and no server-side processing.

## Release Checklist

1. Increase `version` in [manifest.json](manifest.json).
2. Test the unpacked extension in Chrome on at least:
   - YouTube watch page
   - YouTube listing page
   - one non-YouTube video site
   - one non-video site to confirm no accidental interference
3. Verify popup actions: save, load, delete, clear current.
4. Verify setlist flow: mark items, start setlist, next/previous, exit setlist mode.
5. Confirm there are no console errors in the popup, content script, or service worker.
6. Add store assets before submission:
   - screenshots
   - promotional images if needed
7. Zip the project contents for upload to Chrome Web Store.

## Tests

- Run `npm test` to execute the import/export utility tests with Node's built-in test runner.

## Packaging

- Run `npm run package` to create a release zip in `dist/`.

## Assets

- Extension icons are generated from [scripts/generate_icons.py](scripts/generate_icons.py).
- Re-run `python3 scripts/generate_icons.py` if you update the icon design.

## Recommended Next Improvements Before Public Release

- Add a small privacy policy page or GitHub README section you can link from the store listing.
- Consider narrowing site access later if you decide to support only a smaller set of video platforms.

## Git Recommendation

This project should be kept in Git even if it stays private.

Reasons:

- release history is easier to manage
- Store review fixes are easier to compare and revert
- tags let you map each published package to exact source code
- it reduces the chance of shipping accidental local changes

Open source is optional. A private Git repository is already enough to get the operational benefits.