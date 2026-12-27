# hse-notes

Lecture notes for HSE Faculty of Computer Science, Software Engineering (ПИ ФКН ВШЭ), 2026/27: algebra, calculus, discrete mathematics, algorithms and algorithmic languages (АиАЯ), C++. Pandoc Markdown → PDF (xelatex) and HTML data for the site. The notes, the course rules and all user-facing text are in Russian.

**Before any work, read `context/README.md` and `context/process.md`.** They say what else to read for your task. Rules for text and design live in `context/style/` and do not depend on which skills are installed in the session (originals: `./pipeline/fetch-skills.sh`). Layout:

- top-level roles: `content/` holds only Markdown/YAML/JSON sources; `pipeline/` is the Python/Lua/LaTeX build; `web/` site; `backend/` worker; `tests/` Python tests mirroring `pipeline/`;
- rules and per-course context: `context/` (`context/courses/<course>.md` is the source of truth for plan, sources and status of a course);
- lecture notes: `content/notes/<course>/<week_id>.md`; notes outside the course catalog (no link from the catalog or home page): `content/extra/<course>/<week_id>.md`; course theory: `content/theory/<course>.md`;
- KR and colloquium preparation: `content/prep/<course>/krN.md`, `colloqN.md` (ticket bank: `colloqN-bank.yaml`);
- course syllabi (ПУД): data in `content/pud/<id>.yaml`, pages `/programs/<id>/`; the Markdown version, search and chat texts are generated from it (`context/prompts/pud.md`);
- pipeline: `pipeline/filters/notes.lua` (numbering, blocks, references), `pipeline/templates/` (LaTeX style, templates, macros), `pipeline/` (build, lint); CI: `.github/workflows/notes.yml` shared by PR previews and Pages deployments.

`build/`, `.cache/` and `sources/` are not committed.

```bash
./pipeline/setup.sh && export PATH="$HOME/.TinyTeX/bin/x86_64-linux:$PATH"
uv run pipeline/check_data.py    # registered YAML and JSON data (optional file paths)
uv run yamllint --strict $(git ls-files '*.yaml' '*.yml')  # tracked YAML style
uv run pipeline/lint.py          # note schema (whole repo: ~25 min; pass files to check only those)
uv run pipeline/build.py         # PDF and site-data in build/ (--only <file> for one note)
uv run pipeline/check_c_cpp.py   # every ```c and ```cpp block in the notes compiles (also run in CI)
uv run pytest -q                 # tests of the filter, build and lint (~1 h in full)
uv run ruff check . && uv run ruff format --check .   # Python style
uv run ty check                  # Python types (pipeline/, tests/)
```

## Language

Use English for all code: identifiers, comments, docstrings, and messages only developers read (logs, internal errors, output of scripts and CI checks). Keep comments and docstrings where a constraint or contract needs explanation. Preserve the language of user-facing text (the site, the chat, error messages shown to users, release notes, the PR preview comment) and test data. Commit messages and PR titles are always in English. Write PR descriptions in Russian, including automated ones. Describe the observable behavior before and after the change and who it affects, or explicitly state that behavior is unchanged. See `context/process.md` for the language rules.

## Codebase ownership

You own this codebase: the notes, the rules in `context/`, the pipeline, the site and CI. It is not someone else's code to add to from the side. When you see duplication, an outdated rule, dead code or a structure that gets in the way of the task, fix the cause instead of working around it: merge repeats, rename, move, delete what is no longer needed, correct `context/` itself. If you see that something can be better, make it better, but the main task comes first: fix what you run into, do not go looking through neighbouring files just for this (`context/process.md` П8). Do not wait for separate permission for a refactor that the current task needs or that clearly improves what you are touching.

Limits: a change must be verifiable (linter, tests, build, see `context/process.md` П2) and described in your report. Large rewrites unrelated to the task, changes to the public site data format, and anything irreversible or visible outside the checkout (push, PR, merge) are done when the repository owner asks. Disputed decisions about note content go to the owner as "Вопросы владельцу" (`context/process.md` П6), not silently.

## Environment

1. TeX and Python: `./pipeline/setup.sh` (idempotent; the first run takes ~5 minutes: TinyTeX, TeX Live packages, `uv sync --locked`). Without TeX, `build.py` and part of `pytest` fail with `FileNotFoundError: 'xelatex'`. TeX is on `PATH` via `export PATH="$HOME/.TinyTeX/bin/x86_64-linux:$PATH"`.
2. If `uv` is missing (PEP 668 forbids `pip install --user`; `/tmp` may be mounted without exec): `python3 -m venv ~/.cache/bootstrap && ~/.cache/bootstrap/bin/python -m pip install uv`, then `PATH="$HOME/.cache/bootstrap/bin:$PATH"`. `bun` without root: `npm install -g --prefix ~/.local bun@<version from web/package.json>`. Tools for source material (yt-dlp for subtitles, PyMuPDF instead of the missing `pdftotext`) go into a separate venv outside the repository.
3. Site work: `cd web && bun install`. If it fails with 401 on `@iamnalinor/better-judge` (GitHub Packages needs a token even for public packages, and cloud sessions have none), run `./scripts/install-better-judge.sh` from `web/` instead: it builds the package from its public repository at the pinned release and installs everything else from the lockfile, leaving `package.json` and `bun.lock` unchanged (~10 s). Do not ask for a token. Without dependencies `bun run lint`/`test` fail with `biome: command not found`. The web `prepare` script installs Lefthook when lifecycle scripts are enabled. Before working in `backend/`, run `cd backend && bun install --frozen-lockfile` separately. The hooks check formatting and lint without rewriting files, then run tests before push for the affected project. They cover only part of CI. Use `bun run lint` explicitly to apply fixes. Python tests of the PUD TypeScript consumer need web dependencies (including zod) from `web/bun.lock` and the Bun version in `web/.bun-version`.
4. Site with real data: for the latest successful Pages build, run `bun data:pull` in `web/` (see `web/README.md`). For local content run these commands from the root (`collect_pdfs.py` refuses PDFs it did not put there itself, such as those of `data:pull`, so the generated folder is cleared first), then run `bun run build` and `bunx vite preview` in `web/`. Without data the build produces only the shell and `404.html`.

   ```bash
   uv run pipeline/build.py --strict &&
     rm -rf web/public/pdf &&
     uv run pipeline/collect_pdfs.py web/public/pdf &&
     rm -rf web/public/data &&
     cp -r build/site-data web/public/data &&
     find web/public/data -name index.html -delete
   ```

5. Playwright and its browsers may be missing. For one-off browser checks any available one works: `node -e "require('playwright').chromium.launch().then(b => b.close())"` from the root. If it fails, install from `web/`. `bun run test:e2e` uses the Playwright version pinned in `web/package.json` and needs its own Chromium, WebKit and Firefox builds. Run `bunx playwright install --with-deps chromium webkit firefox` there, as CI does (`web.yml`).
6. Command durations: one note build takes 6–11 minutes, whole-repo `pipeline/lint.py` about 25, full `pytest` about an hour (`test_python_ts_stemmer_parity` needs `bun`). Run long commands in the background and wait for the result. While working, lint and build only the files you touched and leave the rest to CI.
7. A `gh` token without the `workflow` scope cannot push changes to `.github/workflows/`. Grant it with `gh auth refresh -h github.com -s workflow`; the owner confirms the code at `https://github.com/login/device`.
8. Telegram (MCP) is the usual channel for materials from the owner: `get_file`, then `curl` the link (valid for 15 minutes). Material files go under `sources/<course>/` (layout: `sources/README.md`); record their origin in `context/courses/<course>.md` right away.

## Site (`web/`)

The frontend is React + Vite + Bun. Read `web/README.md`. After any change in `web/`, run `bun run lint` (from `web/`): it is the single entry point and fixes formatting and sorting itself. Do not weaken linter rules, fix the code; a rule may be disabled only with a stated reason. Tests: `bun run test`. Deploy: `.github/workflows/pages.yml` on every push to `main` (includes the notes build); check the status with `gh run list --workflow Pages`.

## Code review

Always use `superpowers:requesting-code-review` and its `code-reviewer.md` template for every code review, including repeat reviews, regardless of the reviewer model. The reviewer's prompt is the template text itself, complete, with its placeholders filled in and its output format kept; never write your own brief that only links to the template. Append extra rules or focus points at the end. For a full PR review, cover the entire diff from the merge base with the target branch to the current head. Add the reviewer rules from `context/process.md` П5 to the template: the scope is the resulting code, not only the changed lines. Verify each finding against the current code before acting on it.

When you disagree with a comment from a review agent on GitHub (cubic and others), reply in its thread with the reason, then resolve the thread. Never ignore it or resolve it silently: these agents learn from the replies. Details: `context/process.md` П5, «Приемка».

## Git

Merge PRs into `main` only with a squash merge. Work in your own branch; `main` changes only through a PR. Before a PR, run the checks from `context/process.md` П7. Failed CI checks on a PR (including "Site preview") are investigated and fixed, not ignored.

Use kebab-case for multiword file and directory names across the repo. Keep Python names in snake_case and preserve content IDs, migration names and tool-required filenames. Keep tests outside production code and prefer end-to-end scenarios for scripts (see `context/process.md`).
