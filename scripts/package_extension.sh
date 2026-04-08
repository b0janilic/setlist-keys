#!/bin/sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
DIST_DIR="$ROOT_DIR/dist"
TMP_DIR="$DIST_DIR/setlist-keys"
VERSION=$(python3 - <<'PY'
import json
from pathlib import Path
manifest = json.loads(Path('manifest.json').read_text())
print(manifest['version'])
PY
)
ZIP_NAME="setlist-keys-$VERSION.zip"
ZIP_PATH="$DIST_DIR/$ZIP_NAME"

rm -rf "$TMP_DIR"
mkdir -p "$TMP_DIR"
mkdir -p "$DIST_DIR"

cp "$ROOT_DIR/manifest.json" "$TMP_DIR/"
cp "$ROOT_DIR/background.js" "$TMP_DIR/"
cp "$ROOT_DIR/shared.js" "$TMP_DIR/"
cp "$ROOT_DIR/content.js" "$TMP_DIR/"
cp "$ROOT_DIR/popup.html" "$TMP_DIR/"
cp "$ROOT_DIR/popup.js" "$TMP_DIR/"
cp "$ROOT_DIR/setlist-io.js" "$TMP_DIR/"
cp -R "$ROOT_DIR/icons" "$TMP_DIR/icons"

rm -f "$ZIP_PATH"
cd "$TMP_DIR"
zip -qr "$ZIP_PATH" .

echo "$ZIP_PATH"
