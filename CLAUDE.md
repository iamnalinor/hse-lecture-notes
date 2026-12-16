# hse-notes

Lecture notes for HSE Faculty of Computer Science, Software Engineering (ПИ ФКН ВШЭ), 2026/27: algebra, calculus, discrete mathematics, algorithms and algorithmic languages (АиАЯ). Pandoc Markdown → PDF (xelatex) and HTML data for the site. The notes, the course rules and all user-facing text are in Russian.

**Before any work, read `context/README.md` and `context/process.md`.** They say what else to read for your task. Rules for text and design live in `context/style/` and do not depend on which skills are installed in the session (originals: `./scripts/fetch_skills.sh`). Layout:

- rules and per-course context: `context/` (`context/courses/<course>.md` is the source of truth for plan, sources and status of a course);
- lecture notes: `notes/<course>/<week_id>.md`; course theory: `theory/<course>.md`;
- KR and colloquium preparation: `prep/<course>/krN.md`, `colloqN.md` (ticket bank: `colloqN-bank.yaml`);
- course program page (ПУД): `program/<course>.md`;
- pipeline: `filters/notes.lua` (numbering, blocks, references), `templates/` (LaTeX style, templates, macros), `scripts/` (build, lint); CI: `.github/workflows/build.yml`.

`build/`, `.cache/` and `sources/` are not committed.

```bash
./scripts/setup.sh && export PATH="$HOME/.TinyTeX/bin/x86_64-linux:$PATH"
uv run scripts/lint.py          # note schema (whole repo: ~25 min; pass files to check only those)
uv run scripts/build.py         # PDF and site-data in build/ (--only <file> for one note)
uv run scripts/check_c.py       # every ```c block in the notes compiles (also run in CI)
uv run pytest -q                # tests of the filter, build and lint (~1 h in full)
uv run ruff check . && uv run ruff format --check .   # Python style
uv run ty check                 # Python types (scripts/, tests/)
```

## Language

Use English for all code: identifiers, comments, docstrings, and messages only developers read (logs, internal errors, output of scripts and CI checks). Keep comments and docstrings where a constraint or contract needs explanation. Preserve the language of user-facing text (the site, the chat, error messages shown to users, release notes, the PR preview comment) and test data. Commit messages and PR titles are always in English.

## Codebase ownership

You own this codebase: the notes, the rules in `context/`, the pipeline, the site and CI. It is not someone else's code to add to from the side. When you see duplication, an outdated rule, dead code or a structure that gets in the way of the task, fix the cause instead of working around it: merge repeats, rename, move, delete what is no longer needed, correct `context/` itself. Do not wait for separate permission for a refactor that the current task needs or that clearly improves what you are touching.

Limits: a change must be verifiable (linter, tests, build, see `context/process.md` П2) and described in your report. Large rewrites unrelated to the task, changes to the public site data format, and anything irreversible or visible outside the checkout (push, PR, merge) are done when the repository owner asks. Disputed decisions about note content go to the owner as "Вопросы владельцу" (`context/process.md` П6), not silently.

## Agents

Note writers are Opus (medium effort). The reviewer is Astro (`gpt-6.3-astra`, medium effort); it only reviews and never writes, and Opus applies the fixes from its review. Run at most two agents at the same time, usually one. A writer does not commit: the lead inspects the diff, lint and build, then commits. A note gets the status "готов (ревью пройдено)" only after a review has passed; `synced` is set only for material that was really used. Each agent brief must be self-contained (paths, done criteria, report format), because the agent does not see the session history.

## Environment

Do not assume the environment is fresh or populated: sessions start both in clean containers and in checkouts with leftovers from earlier work. Probe first (`command -v uv xelatex bun`, `ls web/node_modules sources`, `gh auth status`) and install only what is missing. `PATH` does not persist between commands: export it in each command that needs TeX, `uv` or `bun`. State of the environment ("downloaded", "cloned", "installed") never goes into `context/`; record only what survives re-creation (see `context/process.md` П0).

1. TeX and Python: `./scripts/setup.sh` (idempotent; the first run takes ~5 minutes: TinyTeX, TeX Live packages, `uv sync --locked`). Without TeX, `build.py` and part of `pytest` fail with `FileNotFoundError: 'xelatex'`. TeX is on `PATH` via `export PATH="$HOME/.TinyTeX/bin/x86_64-linux:$PATH"`.
2. If `uv` is missing (PEP 668 forbids `pip install --user`; `/tmp` may be mounted without exec): `python3 -m venv ~/.cache/bootstrap && ~/.cache/bootstrap/bin/python -m pip install uv`, then `PATH="$HOME/.cache/bootstrap/bin:$PATH"`. `bun` without root: `npm install -g --prefix ~/.local bun@<version from web/package.json>`. Tools for source material (yt-dlp for subtitles, PyMuPDF instead of the missing `pdftotext`) go into a separate venv outside the repository.
3. Site work: `cd web && bun install`, otherwise `bun run lint`/`test` fail with `biome: command not found`. It also installs the lefthook git hooks: pre-commit runs `bun run lint`, pre-push runs `bun run test` (only for changes in `web/`).
4. Site with real data: `uv run scripts/build.py`, then `rm -rf web/public/data && cp -r build/site-data web/public/data && find web/public/data -name index.html -delete` (as in `pages.yml`; `web/public/data` is in `.gitignore`), then `bun run build` and `bunx vite preview` from `web/`. Without data, `bun run build` produces only the shell and `404.html`.
5. Playwright and Chromium may be missing. For one-off browser checks any available one works: `node -e "require('playwright').chromium.launch().then(b => b.close())"` from the root. If it fails, install from `web/`. `bun run test:e2e` uses the Playwright version pinned in `web/package.json` and needs its own Chromium: if the same check fails from `web/`, run `bunx playwright install --with-deps chromium` there, as CI does (`web.yml`).
6. Command durations: one note build takes 6–11 minutes, whole-repo `scripts/lint.py` about 25, full `pytest` about an hour (`test_python_ts_stemmer_parity` needs `bun`). Run long commands in the background and wait for the result. While working, lint and build only the files you touched and leave the rest to CI.
7. A `gh` token without the `workflow` scope cannot push changes to `.github/workflows/`. Grant it with `gh auth refresh -h github.com -s workflow`; the owner confirms the code at `https://github.com/login/device`.
8. Telegram (MCP) is the usual channel for materials from the owner: `get_file`, then `curl` the link (valid for 15 minutes). Material files go under `sources/<course>/` (layout: `sources/README.md`); record their origin in `context/courses/<course>.md` right away.

## Code blocks in the notes

Every ```` ```c ```` block must compile; `scripts/check_c.py` checks it and CI runs it. Fragments, intentional failures and expected warnings are marked with the block attributes `fragment`, `nocompile`, `warns`, `std`; the rules are in `context/conventions.md` → «Код на C».

## HSE legal documents

They live in `legal/`. The registry is `legal/manifest.yaml`, revisions and checksums are in `legal/lock.json`. Check the sources with `uv run python scripts/sync_legal.py --check`, update with `--update`. On Mondays `.github/workflows/sync-legal.yml` checks HSE and opens a PR if something changed; this needs permission to create PRs from GitHub Actions in the repository. If GitHub asks to approve check runs on a bot PR, a member with write access can start them.

## Site (`web/`)

The frontend is React + Vite + Bun. Read `web/README.md`. After any change in `web/`, run `bun run lint` (from `web/`): it is the single entry point and fixes formatting and sorting itself. Do not weaken linter rules, fix the code; a rule may be disabled only with a stated reason. Tests: `bun run test`. Deploy: `.github/workflows/pages.yml` on every push to `main` (after "Build notes"); check the status with `gh run list --workflow Pages`.

## Git

Merge PRs into `main` only with a squash merge. Work in your own branch; `main` changes only through a PR. Before a PR, run the checks from `context/process.md` П7. After opening a PR, the lead watches it until the owner says to stop; failed CI checks (including "Site preview") are investigated and fixed, not ignored. Never unwatch or unsubscribe from a PR's checks (`unwatch_pull_request` and the like) unless the owner explicitly says so; handing work back does not end the watch.
