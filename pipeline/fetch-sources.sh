#!/usr/bin/env bash
# Clone public course repositories. See context/sources.md for materials on Google Drive.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
failed=()
clone() {  # clone <url> <dir>
  local url="$1" dir="$ROOT/sources/$2"
  if [[ -d "$dir/.git" ]]; then
    git -C "$dir" pull --ff-only -q || failed+=("$2 (not updated, the old copy stays)")
    return
  fi
  mkdir -p "$(dirname "$dir")"
  GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 -q "$url" "$dir" || failed+=("$2 (not downloaded)")
}
clone https://github.com/vasyukov1/HSE-FCS-SE-1-year common/vasyukov1
clone https://github.com/i80287/Calculus-HSE-SE calculus/i80287-2023
if (( ${#failed[@]} )); then
  printf 'ERROR: %s\n' "${failed[@]}" >&2
  exit 1
fi
echo "Done: $(ls "$ROOT/sources")"
