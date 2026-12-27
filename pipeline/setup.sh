#!/usr/bin/env bash
# Install the pinned TinyTeX distribution and the Python build dependencies. Safe to rerun.
set -euo pipefail

TINYTEX_VERSION="${TINYTEX_VERSION:-v2026.10}"
TINYTEX_DIR="${TINYTEX_DIR:-$HOME/.TinyTeX}"
# Every trailing slash, so that `link/` is seen as the link it is.
while [[ "$TINYTEX_DIR" == */ && "$TINYTEX_DIR" != "/" ]]; do
  TINYTEX_DIR="${TINYTEX_DIR%/}"
done
: "${TINYTEX_DIR:?Unsafe installation path}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# The version this script installed. An installation without the file is used as it is.
VERSION_FILE="$TINYTEX_DIR/.hse-notes-version"

PACKAGES=(
  collection-langcyrillic babel-russian hyphen-russian cm-unicode fontspec
  tcolorbox tikzfill pdfcol environ etoolbox pgf pgfplots tikz-cd fancyhdr geometry hyperref xcolor
  enumitem booktabs caption float titlesec amsmath amsfonts tools mathtools
  bookmark zref needspace setspace parskip microtype
  # Cheat-sheet dependencies (prep/<course>/cheatsheet).
  ragged2e
  latexmk dvisvgm standalone luatex85 xetex
)

is_empty_or_absent() {
  [[ ! -e "$1" ]] || { [[ -d "$1" ]] && [[ -z "$(ls -A "$1")" ]]; }
}

needs_install() {
  [[ -x "$TINYTEX_DIR/bin/x86_64-linux/xelatex" ]] || return 0
  [[ -f "$VERSION_FILE" && "$(<"$VERSION_FILE")" != "$TINYTEX_VERSION" ]]
}

tmp=""
backup=""
finish() {
  local code=$?
  [[ -z "$tmp" ]] || rm -rf "$tmp"
  # The new installation failed halfway: put the old one back.
  if (( code != 0 )) && [[ -n "$backup" ]]; then
    rm -rf "$TINYTEX_DIR"
    mv "$backup" "$TINYTEX_DIR"
    echo "!! Installation failed, the previous TinyTeX is back in $TINYTEX_DIR" >&2
  fi
  exit "$code"
}
trap finish EXIT

if [[ -L "$TINYTEX_DIR" ]]; then echo "Refusing to replace a symlink" >&2; exit 1; fi
if ! is_empty_or_absent "$TINYTEX_DIR" &&
  [[ ! -f "$TINYTEX_DIR/tlpkg/texlive.tlpdb" || ! -d "$TINYTEX_DIR/texmf-dist" ]]; then
  echo "!! $TINYTEX_DIR is not empty and is not a TinyTeX installation. Nothing was changed:" >&2
  echo "   move it away or set TINYTEX_DIR to another directory." >&2
  exit 1
fi

fresh=false
if needs_install; then
  if [[ "$(uname -s)-$(uname -m)" != Linux-x86_64 ]]; then
    echo "!! Only TinyTeX for Linux x86_64 is supported, this is $(uname -s) $(uname -m)" >&2
    exit 1
  fi
  echo ">> Downloading TinyTeX $TINYTEX_VERSION"
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/tinytex.tar.xz" \
    "https://github.com/rstudio/tinytex-releases/releases/download/${TINYTEX_VERSION}/TinyTeX-1-linux-x86_64-${TINYTEX_VERSION}.tar.xz"
  tar -xJf "$tmp/tinytex.tar.xz" -C "$tmp"
  if is_empty_or_absent "$TINYTEX_DIR"; then
    [[ ! -d "$TINYTEX_DIR" ]] || rmdir "$TINYTEX_DIR"
    mkdir -p "$(dirname "$TINYTEX_DIR")"
  else
    previous="$TINYTEX_DIR.previous-$$"
    [[ ! -e "$previous" && ! -L "$previous" ]] || exit 1
    mv "$TINYTEX_DIR" "$previous"
    backup="$previous"
  fi
  mv "$tmp/.TinyTeX" "$TINYTEX_DIR"
  fresh=true
  [[ -x "$TINYTEX_DIR/bin/x86_64-linux/xelatex" && -x "$TINYTEX_DIR/bin/x86_64-linux/tlmgr" ]] || exit 1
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

# The old copy goes only after the new one has all the packages and starts.
xelatex --version >/dev/null
if [[ "$fresh" == true ]]; then
  echo "$TINYTEX_VERSION" > "$VERSION_FILE"
  if [[ -n "$backup" ]]; then
    old="$backup"
    backup=""
    rm -rf "$old"
  fi
fi

if command -v uv >/dev/null; then
  (cd "$ROOT" && uv sync --locked)
fi

echo ">> Done. Add to PATH: $TINYTEX_DIR/bin/x86_64-linux"
