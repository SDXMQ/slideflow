#!/usr/bin/env bash
# 소개 페이지를 _site/ 로 모은다. GitHub Pages 워크플로와 로컬 미리보기가 함께 쓴다.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$root/_site}"
rm -rf "$out"
mkdir -p "$out/demo" "$out/media"
cp "$root/web/index.html" "$root/web/style.css" "$root/web/script.js" "$out/"
cp "$root/src-tauri/icons/app-icon.svg" "$out/icon.svg"
cp -R "$root/docs/demo/." "$out/demo/"
cp -R "$root/docs/media/." "$out/media/"
touch "$out/.nojekyll"
echo "built: $out"
