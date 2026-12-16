# hse-notes

Конспекты лекций ПИ ФКН ВШЭ 2026/27 (алгебра, матанализ, дискретная математика, алгоритмы и алгоритмические языки): Pandoc Markdown → PDF (xelatex) и HTML-данные для сайта.

**Перед любой работой прочитай `context/README.md` и `context/process.md`.** Правила текста и дизайна — `context/style/` (не зависят от того, какие скиллы стоят в сессии; оригиналы — `./scripts/fetch_skills.sh`). Там сказано, что читать для твоей задачи. Правила — в `context/`, конспекты — `notes/<course>/<week_id>.md`, теория курса — `theory/<course>.md`, подготовка к КР и коллоквиуму — `prep/<course>/krN.md`, `colloqN.md` (банк билетов — `colloqN-bank.yaml`), план учебной дисциплины (ПУД) — `program/<course>.md`.

```bash
./scripts/setup.sh && export PATH="$HOME/.TinyTeX/bin/x86_64-linux:$PATH"
uv run scripts/lint.py          # схема конспектов
uv run scripts/build.py         # PDF и site-data в build/
uv run pytest -q                # тесты фильтра, сборки, линтера
uv run ruff check . && uv run ruff format --check .   # стиль Python
uv run ty check                 # типы Python (scripts/, tests/)
```

Use English for all code: identifiers, comments, docstrings, and messages only developers read (logs, internal errors, output of scripts and CI checks). Keep comments and docstrings where a constraint or contract needs explanation. Preserve the language of user-facing text (the site, the chat, error messages shown to users, release notes, the PR preview comment) and test data.

## Владение кодовой базой

Ты — владелец этой кодовой базы: конспектов, правил в `context/`, пайплайна, сайта и CI. Это не чужой код, куда добавляют сбоку. Если при работе видишь дублирование, устаревшее правило, мёртвый код или структуру, которая мешает задаче, исправляй причину, а не обходи её: объединяй повторы, переименовывай, переноси, удаляй лишнее, правь сам `context/`. Не жди отдельного разрешения на рефакторинг, который нужен для текущей задачи или явно улучшает то, чего ты касаешься.

Границы: правка должна быть проверяемой (линтер, тесты, сборка по `context/process.md` П2) и описанной в отчёте. Крупное, не связанное с задачей переписывание, смену публичного формата данных сайта и всё, что необратимо или видно снаружи (пуш, PR, слияние), делай по просьбе владельца репозитория. Спорные решения по содержанию конспектов выноси в «Вопросы владельцу» (`context/process.md` П6).

## Работа агентов

Писатели конспектов — Opus (medium); ревьюер — Astro (`gpt-6.3-astra`, medium), он только ревьюит и ничего не пишет, правки по ревью вносит Opus. Не больше двух агентов одновременно, обычно по одному. Писатель не коммитит: diff, линтер и сборку проверяет, а коммитит ведущий. Статус конспекта «готов (ревью пройдено)» ставится только после пройденного ревью; `synced` — только по материалу, который реально использован.

## Окружение в новой сессии

Контейнер свежий: TeX, Python-зависимости и `node_modules` не поставлены. Перед работой:

1. `./scripts/setup.sh` (идемпотентен, первый раз ~5 минут: качает TinyTeX и пакеты TeX Live, делает `uv sync --locked`). Без него `build.py` и часть `pytest` падают с `FileNotFoundError: 'xelatex'`. PATH не сохраняется между командами: в каждой, где нужен TeX, — `export PATH="$HOME/.TinyTeX/bin/x86_64-linux:$PATH"`.
2. `cd web && bun install` — иначе `bun run lint`/`test` падают с `biome: command not found`. Он же ставит git-хуки lefthook: pre-commit гоняет `bun run lint`, pre-push — `bun run test` (только при правках в `web/`).
3. Сайт с настоящими данными: `uv run scripts/build.py`, затем `rm -rf web/public/data && cp -r build/site-data web/public/data && find web/public/data -name index.html -delete` (как в `pages.yml`; `web/public/data` в `.gitignore`), `bun run build` и `bunx vite preview` из `web/`. Без данных `bun run build` собирает только оболочку и `404.html`.
4. Playwright с Chromium в контейнере стоит не всегда. Для разовых проверок в браузере годится тот, что есть: `node -e "require('playwright').chromium.launch().then(b => b.close())"` из корня. Если упало, ставь из `web/`. `bun run test:e2e` берёт версию Playwright, закреплённую в `web/package.json`, и ей нужен свой Chromium: если та же проверка из `web/` падает, выполни там `bunx playwright install --with-deps chromium`, как в CI (`web.yml`).
5. Если `setup.sh` не нашёл `uv` (PEP 668 не даёт `pip install --user`; `/tmp` бывает без права запуска): `python3 -m venv ~/.cache/bootstrap && ~/.cache/bootstrap/bin/python -m pip install uv`, затем `PATH="$HOME/.cache/bootstrap/bin:$PATH"`. `bun` без root: `npm install -g --prefix ~/.local bun@<версия из web/package.json>`. Инструменты для материалов (yt-dlp для субтитров, PyMuPDF вместо `pdftotext`) ставь в отдельный venv вне репозитория.
6. Время команд: сборка одного конспекта 6–11 минут, `scripts/lint.py` по всему репозиторию около 25, полный `pytest` около часа (`test_python_ts_stemmer_parity` нужен `bun`). Долгое запускай в фоне и дожидайся результата; в работе линти и собирай только затронутые файлы, всё остальное оставь CI.
7. Токен `gh` без права `workflow` не пушит правки в `.github/workflows/`. Выдать: `gh auth refresh -h github.com -s workflow`, владелец подтверждает код на `https://github.com/login/device`.
8. Блоки ```` ```c ```` в конспектах проверяет `uv run scripts/check_c.py` (его гоняет CI); атрибуты `fragment`, `nocompile`, `warns`, `std` описаны в `context/conventions.md` → «Код на C».

Код пайплайна: `filters/notes.lua` (нумерация, блоки, ссылки), `templates/` (LaTeX-стиль, шаблоны, макросы), `scripts/` (сборка, линт). CI — `.github/workflows/build.yml`. `build/`, `.cache/`, `sources/` не коммитятся.

Правовые документы ВШЭ лежат в `legal/`. Реестр — `legal/manifest.yaml`, редакции и контрольные суммы — `legal/lock.json`. Для проверки источников запускай `uv run python scripts/sync_legal.py --check`, для обновления — `--update`. По понедельникам `.github/workflows/sync-legal.yml` проверяет ВШЭ и открывает PR при изменениях. Для этого в репозитории должно быть разрешено создание PR из GitHub Actions. Если GitHub запросит подтверждение запуска проверок в PR бота, их может запустить участник с доступом на запись.

## Сайт (`web/`)

Фронтенд — React + Vite + Bun. Читай `web/README.md`. После любой правки в `web/` запускай `bun run lint` (из `web/`): это единственная точка входа, она сама чинит формат и сортировку. Правила линтера не ослаблять — чинить код; отключать правило можно только с причиной. Тесты — `bun run test`. Деплой — `.github/workflows/pages.yml` на каждый push в `main` (после «Build notes»); статус смотреть через `gh run list --workflow Pages`.

## Git

PR в `main` вливать только squash-мержем. Сообщения коммитов (и заголовки PR) — всегда на английском.
