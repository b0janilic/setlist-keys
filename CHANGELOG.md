# Changelog

## 0.1.0 - 2026-04-08

### Added

- Renamed the extension to Setlist Keys.
- Added `F` as a fullscreen toggle shortcut.
- Added plain-text setlist export from the popup.
- Added plain-text setlist import from the popup.
- Added generated extension icons in `16`, `32`, `48`, and `128` sizes.
- Added privacy and Chrome Web Store listing documents.
- Added Node-based tests for import/export utility behavior.

### Changed

- Hardened popup rendering to avoid HTML injection patterns.
- Restricted content scripts to `http` and `https` pages.
- Improved URL validation and state handling in the background worker.

### Notes

- Automatic fullscreen restore after navigation remains best-effort because browser user-activation rules vary by site.
