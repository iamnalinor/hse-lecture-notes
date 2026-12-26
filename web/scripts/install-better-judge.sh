#!/usr/bin/env bash
# Installs web dependencies without a GitHub Packages token: builds @iamnalinor/better-judge from its public
# repository at the release commit pinned in better-judge-provenance.json. package.json and bun.lock stay as they are.
# Usage: scripts/install-better-judge.sh (from web/); BETTER_JUDGE_CACHE overrides the build directory.
set -euo pipefail

web="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
release="$(bun --print 'require(process.argv[1]).release' "$web/better-judge-provenance.json")"
if [[ ! "$release" =~ ^[0-9a-f]{40}$ ]]; then
  echo "better-judge-provenance.json: the release is not a commit hash: $release" >&2
  exit 1
fi
cache="${BETTER_JUDGE_CACHE:-$HOME/.cache/better-judge}"
mkdir -p "$cache"
cache="$(cd "$cache" && pwd)" # the build changes directories: a relative path would move with it
archive="$cache/$release.tgz"

if [[ ! -f "$archive" ]]; then
  source="$(mktemp -d "$cache/build.XXXXXX")"
  trap 'rm -rf "$source"' EXIT
  git init --quiet "$source"
  export GIT_LFS_SKIP_SMUDGE=1
  git -C "$source" fetch --quiet --depth=1 https://github.com/iamnalinor/better-judge.git "$release"
  git -C "$source" checkout --quiet FETCH_HEAD
  cd "$source"
  bun install --frozen-lockfile --ignore-scripts
  bunx --no-install tsc -b
  bun packages/better-judge/scripts/build.ts
  # The published manifest is not the committed one: it also has the dependencies of the bundled workspaces.
  cd packages/better-judge
  bun --eval '
    const { packageManifest } = await import("./scripts/package-manifest.ts");
    await Bun.write("package.json", JSON.stringify(packageManifest, null, 2));
  '
  bun pm pack --quiet --ignore-scripts --filename "$archive.tmp"
  mv "$archive.tmp" "$archive"
  cd "$web"
  rm -rf "$source"
fi

cd "$web"
# The registry answers 401 for this one package only; everything else is installed from the lockfile.
manifests="$(mktemp -d)"
cp package.json bun.lock "$manifests"
trap 'cp "$manifests/package.json" "$manifests/bun.lock" "$web"; rm -rf "$manifests"' EXIT
bun remove @iamnalinor/better-judge >/dev/null || true
bun add --exact "$archive"
