#!/usr/bin/env bash
# Clone public course repositories. See context/sources.md for materials on Google Drive.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
clone() {  # clone <url> <dir>
  local url="$1" dir="$ROOT/sources/$2"
  if [[ -d "$dir/.git" ]]; then git -C "$dir" pull --ff-only -q || true; return; fi
  mkdir -p "$(dirname "$dir")"
  GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 -q "$url" "$dir"
}
clone https://github.com/vasyukov1/HSE-FCS-SE-1-year common/vasyukov1
clone https://github.com/i80287/Calculus-HSE-SE calculus/i80287-2023
echo "Готово: $(ls "$ROOT/sources")"
