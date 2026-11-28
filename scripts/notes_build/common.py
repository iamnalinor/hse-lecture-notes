"""Пути, документы и инструменты сборки, общие для PDF, HTML и линтера."""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import pypandoc
import yaml

ROOT = Path(__file__).resolve().parents[2]
TEMPLATES = ROOT / "templates"
FILTER = ROOT / "filters" / "notes.lua"
CONFIG = TEMPLATES / "courses.json"


@dataclass(frozen=True)
class BuildPaths:
    """Исходники и каталог вывода одного запуска сборки."""

    src: Path
    out: Path

    @classmethod
    def from_dirs(cls, src: Path, out: Path | None = None) -> BuildPaths:
        return cls(src.resolve(), (out if out is not None else src / "build").resolve())

    @property
    def index_file(self) -> Path:
        return self.out / "index.json"

    @property
    def site(self) -> Path:
        return self.out / "site-data"

    @property
    def pdf(self) -> Path:
        return self.out / "pdf"

    @property
    def tex(self) -> Path:
        return self.out / "tex"


PANDOC = pypandoc.get_pandoc_path()
TINYTEX_BIN = Path.home() / ".TinyTeX" / "bin" / "x86_64-linux"

MARKDOWN = "markdown+tex_math_dollars+fenced_divs+citations-implicit_figures"


def tex_env() -> dict[str, str]:
    env = dict(os.environ)
    if TINYTEX_BIN.is_dir():
        env["PATH"] = f"{TINYTEX_BIN}{os.pathsep}{env['PATH']}"
    env["TEXINPUTS"] = f"{TEMPLATES}//{os.pathsep}"
    return env


# Подготовка к контрольной (krN), коллоквиуму (colloqN), экзамену (examN) или квизу (quiz-<slug>):
# имя файла = id страницы на сайте. Id квиза — по теме (quiz-o-symbols), номер («Квиз 4») — в front matter quiz_number.
# = PREP_IDS в web/src/domain/preps.ts (маршруты сайта)
# synced в front matter: с чем сверен конспект. Порядок в courses.json фиксированный (сначала лекция).
SYNCED_PARTS = ("lecture", "seminars")


def synced_parts(value: object) -> list[str]:
    """Список из front matter `synced` в каноническом порядке; нет поля — пустой список."""
    if not isinstance(value, list):
        return []
    return [p for p in SYNCED_PARTS if p in value]


PREP_ID_RE = re.compile(r"(?P<kind>kr|colloq|exam)(?P<n>\d+)|(?P<quiz>quiz)-[a-z0-9][a-z0-9-]*")
PREP_IDS = ("kr1", "kr2", "kr3", "colloq1", "colloq2", "exam1", "exam2", "quiz-o-symbols", "quiz-limits")
PREP_FILES = ", ".join(f"{i}.md" for i in PREP_IDS)


def prep_kind(prep_id: str) -> str:
    """kr1 → kr, colloq1 → colloq, exam1 → exam, quiz-o-symbols → quiz."""
    m = PREP_ID_RE.fullmatch(prep_id)
    if not m:
        return ""
    return m.group("kind") or m.group("quiz")


# Документы курса, по одному на курс: <kind>/<course>.md → site-data/<course>/<kind>/, pdf/<course>/<kind>.pdf
COURSE_DOCS = ("theory", "program")


@dataclass
class Doc:
    path: Path
    kind: str  # notes | theory | program | prep
    course: str
    week_id: str
    meta: dict
    src: Path

    @property
    def rel(self) -> str:
        # временный файл (страница с дописанным банком билетов) может лежать вне исходников
        return (
            self.path.relative_to(self.src).as_posix()
            if self.path.is_relative_to(self.src)
            else self.path.name
        )

    @property
    def out_name(self) -> str:
        if self.kind in COURSE_DOCS:
            return self.kind
        return self.week_id  # prep: week_id = kr1, colloq1…


class BuildError(Exception):
    pass


def write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def read_front_matter(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n(---|\.\.\.)\n", text, re.DOTALL)
    if not m:
        raise BuildError(f"{path}: нет YAML front matter")
    return yaml.safe_load(m.group(1)) or {}


def discover(src: Path) -> list[Doc]:
    docs = []
    for p in sorted((src / "notes").glob("*/*.md")):
        meta = read_front_matter(p)
        docs.append(Doc(p, "notes", p.parent.name, p.stem, meta, src))
    for p in sorted((src / "theory").glob("*.md")):
        meta = read_front_matter(p)
        docs.append(Doc(p, "theory", p.stem, "theory", meta, src))
    # план учебной дисциплины курса (context/markup.md §12): program/<course>.md → /<course>/program
    for p in sorted((src / "program").glob("*.md")):
        meta = read_front_matter(p)
        docs.append(Doc(p, "program", p.stem, "program", meta, src))
    for p in sorted((src / "prep").glob("*/*.md")):
        if p.stem not in PREP_IDS:  # линтер скажет то же
            raise BuildError(f"{p}: подготовка называется {PREP_FILES}")
        meta = read_front_matter(p)
        docs.append(Doc(p, "prep", p.parent.name, p.stem, meta, src))
    return docs


def run_pandoc(doc: Doc, to: str, out: Path, extra: list[str]) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        PANDOC,
        "-f",
        MARKDOWN,
        "-t",
        to,
        "-o",
        str(out),
        "--eol=lf",  # pandoc на Windows иначе пишет CRLF, и `<span\r\nclass=…>` ломает разбор фрагмента на сайте
        "--lua-filter",
        str(FILTER),
        "-M",
        f"week_id={doc.week_id}",
        "-M",
        f"kind={doc.kind}",
        "-M",
        f"course={doc.course}",
        "-M",
        f"notes_config={CONFIG}",
        *extra,
        "--",  # путь к исходнику всегда передается как позиционный аргумент
        str(doc.path),
    ]
    # Pandoc выбирает локальный тулчейн, а пути и метаданные передаются отдельными аргументами без оболочки.
    res = subprocess.run(  # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-audit
        cmd, capture_output=True, text=True, cwd=ROOT, check=False, shell=False
    )
    if res.stderr.strip():
        sys.stderr.write(f"--- pandoc {doc.rel} ({to}) ---\n{res.stderr}")
    if res.returncode != 0:
        raise BuildError(f"pandoc упал на {doc.rel} ({to})")


# вариант печати → ровно столько страниц (context/prompts/cheatsheet.md §2)
CHEATSHEET_PAGES = {"1side": 1, "2side": 2}


@dataclass
class Cheatsheet:
    """prep/<course>/cheatsheet/<prep>-cheatsheet-<variant>.tex — готовый LaTeX, не pandoc."""

    path: Path
    course: str
    prep: str  # kr1, kr2…
    variant: str  # 1side | 2side
    src: Path

    @property
    def rel(self) -> str:
        return self.path.relative_to(self.src).as_posix()

    @property
    def out_name(self) -> str:
        return f"{self.prep}-cheatsheet-{self.variant}"


def find_cheatsheets(src: Path, course: str, prep: str) -> list[Cheatsheet]:
    found = []
    for p in sorted((src / "prep" / course / "cheatsheet").glob(f"{prep}-cheatsheet-*.tex")):
        variant = p.stem.removeprefix(f"{prep}-cheatsheet-")
        if variant not in CHEATSHEET_PAGES:
            raise BuildError(f"{p}: вариант читлиста — {' или '.join(CHEATSHEET_PAGES)}, а не {variant!r}")
        found.append(Cheatsheet(p, course, prep, variant, src))
    return found


def katex_macros() -> dict[str, str]:
    macros = {}
    for line in (TEMPLATES / "macros.tex").read_text(encoding="utf-8").splitlines():
        m = re.match(r"\\(?:re)?newcommand\{(\\[A-Za-z]+)\}(?:\[\d\])?\{(.*)\}\s*$", line)
        if m:
            macros[m.group(1)] = m.group(2)
    return macros
