#!/usr/bin/env bash
# Install the pinned TinyTeX distribution and the Python build dependencies. Safe to rerun.
set -euo pipefail

TINYTEX_VERSION="${TINYTEX_VERSION:-v2026.10}"
TINYTEX_DIR="${TINYTEX_DIR:-$HOME/.TinyTeX}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

PACKAGES=(
  collection-langcyrillic babel-russian hyphen-russian cm-unicode fontspec
  tcolorbox tikzfill pdfcol environ etoolbox pgf pgfplots tikz-cd fancyhdr geometry hyperref xcolor
  enumitem booktabs caption float titlesec amsmath amsfonts tools mathtools
  bookmark zref needspace setspace parskip microtype
  # Cheat-sheet dependencies (prep/<course>/cheatsheet).
  ragged2e
  latexmk dvisvgm standalone luatex85 xetex
)

if [[ ! -x "$TINYTEX_DIR/bin/x86_64-linux/xelatex" ]]; then
  echo ">> Downloading TinyTeX $TINYTEX_VERSION"
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/tinytex.tar.xz" \
    "https://github.com/rstudio/tinytex-releases/releases/download/${TINYTEX_VERSION}/TinyTeX-1-linux-x86_64-${TINYTEX_VERSION}.tar.xz"
  tar -xJf "$tmp/tinytex.tar.xz" -C "$tmp"
  rm -rf "$TINYTEX_DIR"
  mv "$tmp/.TinyTeX" "$TINYTEX_DIR"
  rm -rf "$tmp"
fi

export PATH="$TINYTEX_DIR/bin/x86_64-linux:$PATH"

# One tlmgr call lists every installed package: a call per package costs ~0.7 s each.
installed=" $(tlmgr info --only-installed --data name | tr '\n' ' ') "
missing=()
for p in "${PACKAGES[@]}"; do
  [[ "$installed" == *" $p "* ]] || missing+=("$p")
done
if (( ${#missing[@]} )); then
  tlmgr update --self
  # Upgrade texlive-scripts to keep fmtutil compatible with the new tlmgr.
  tlmgr update texlive-scripts
  echo ">> tlmgr install ${missing[*]}"
  tlmgr install "${missing[@]}"
fi

if command -v uv >/dev/null; then
  (cd "$ROOT" && uv sync --locked)
fi

echo ">> Done. Add to PATH: $TINYTEX_DIR/bin/x86_64-linux"
