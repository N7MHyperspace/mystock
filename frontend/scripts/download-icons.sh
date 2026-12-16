#!/usr/bin/env bash
# Downloads the Google "Material Symbols Rounded" variable icon font into assets/fonts
# so the site never depends on fonts.googleapis.com at runtime.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)/assets/fonts"
mkdir -p "$DIR"
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
CSS_URL="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24..48,400..700,0..1,0"
FONT_URL=$(curl -fsSL -A "$UA" "$CSS_URL" | grep -o 'https://fonts.gstatic.com[^)]*\.woff2' | head -1)
[ -n "$FONT_URL" ] || { echo "Could not find font URL" >&2; exit 1; }
curl -fsSL -o "$DIR/MaterialSymbolsRounded.woff2" "$FONT_URL"
echo "Saved $DIR/MaterialSymbolsRounded.woff2"
