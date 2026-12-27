import datetime
import functools
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Self

import pypandoc
import yaml

from .course_names import NAMES

ROOT = Path(__file__).resolve().parents[2]
CONTENT = ROOT / "content"
CACHE = ROOT / ".cache"
PIPELINE = ROOT / "pipeline"
TEMPLATES = PIPELINE / "templates"
FILTER = PIPELINE / "filters" / "notes.lua"
CONFIG = TEMPLATES / "courses.json"


@dataclass(frozen=True)
class BuildPaths:
    src: Path
    out: Path

    @classmethod
    def from_dirs(cls, src: Path, out: Path | None = None) -> Self:
        src = src.resolve()
        if out is None:
            out = (ROOT if src == CONTENT else src) / "build"
        return cls(src, out.resolve())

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


SITE_URL = "https://hse.nalinor.dev"  # links from a PDF to other lectures

PANDOC = pypandoc.get_pandoc_path()
TINYTEX_BIN = Path.home() / ".TinyTeX" / "bin" / "x86_64-linux"

MARKDOWN = "markdown+tex_math_dollars+fenced_divs+citations-implicit_figures"
LEGAL_MARKDOWN = MARKDOWN + "+autolink_bare_uris"


def tex_env() -> dict[str, str]:
    env = dict(os.environ)
    if TINYTEX_BIN.is_dir():
        env["PATH"] = f"{TINYTEX_BIN}{os.pathsep}{env['PATH']}"
    env["TEXINPUTS"] = f"{TEMPLATES}//{os.pathsep}"
    return env


# Keep the lecture before the seminars in site data.
SYNCED_PARTS = ("lecture", "seminars")


def synced_parts(value: object) -> list[str]:
    if not isinstance(value, list):
        return []
    return [p for p in SYNCED_PARTS if p in value]


PREP_ID_RE = re.compile(r"(?P<kind>kr|colloq|exam)(?P<n>\d+)|(?P<quiz>quiz)_[a-z0-9][a-z0-9_]*")
# Keep in sync with PREP_IDS in web/src/domain/preps.ts.
PREP_IDS = ("kr1", "kr2", "kr3", "colloq1", "colloq2", "exam1", "exam2", "quiz_o_symbols", "quiz_limits")
PREP_FILES = ", ".join(f"{i}.md" for i in PREP_IDS)


def prep_kind(prep_id: str) -> str:
    m = PREP_ID_RE.fullmatch(prep_id)
    if not m:
        return ""
    return m.group("kind") or m.group("quiz")


# Notes outside the course catalog: built to HTML only and opened on the site by a direct link.
EXTRA_SCOPE = "extra"


@dataclass
class Doc:
    path: Path
    kind: str  # notes | theory | prep | legal | extra
    course: str
    week_id: str
    meta: dict
    src: Path

    @property
    def rel(self) -> str:
        # Temporary bank render files can live outside the source tree.
        return (
            self.path.relative_to(self.src).as_posix()
            if self.path.is_relative_to(self.src)
            else self.path.name
        )

    @property
    def out_name(self) -> str:
        return self.week_id  # prep: week_id = kr1, colloq1…

    @property
    def has_pdf(self) -> bool:
        """A prep page built around the generator has no PDF: front matter `pdf: false`."""
        return self.meta.get("pdf") is not False

    @property
    def site_dir(self) -> Path:
        """Directory of the document's page data, relative to `site-data/`."""
        if self.kind == EXTRA_SCOPE:
            return Path(EXTRA_SCOPE, self.course, self.week_id)
        return Path(self.course, self.out_name)


class BuildError(Exception):
    pass


def write_atomic(path: Path, data: bytes) -> None:
    """Replace the file at once: an interrupted write must not leave half of it in a cache."""
    # The name starts with a dot so that no glob over the outputs takes it.
    tmp = path.with_name(f".{path.name}.{os.getpid()}")
    try:
        tmp.write_bytes(data)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1, allow_nan=False), encoding="utf-8")


def read_front_matter(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    m = re.match(r"^---\n(.*?)\n(---|\.\.\.)\n", text, re.DOTALL)
    if not m:
        raise BuildError(f"{path}: no YAML front matter")
    try:
        meta = yaml.safe_load(m.group(1))
        if meta is None:  # No fields at all is a document without metadata; any other value is an error.
            meta = {}
    except (yaml.YAMLError, ValueError) as e:
        raise BuildError(f"{path}: front matter is not valid YAML: {e}") from e
    if not isinstance(meta, dict):
        raise BuildError(f"{path}: front matter must be a list of `field: value` lines")
    return meta


def discover(src: Path) -> list[Doc]:
    docs = []
    for p in sorted((src / "notes").glob("*/*.md")):
        meta = read_front_matter(p)
        docs.append(Doc(p, "notes", p.parent.name, p.stem, meta, src))
    for p in sorted((src / "theory").glob("*.md")):
        meta = read_front_matter(p)
        docs.append(Doc(p, "theory", p.stem, "theory", meta, src))
    for p in sorted((src / "prep").glob("*/*.md")):
        if p.stem not in PREP_IDS:
            raise BuildError(f"{p}: prep file must be named {PREP_FILES}")
        meta = read_front_matter(p)
        docs.append(Doc(p, "prep", p.parent.name, p.stem, meta, src))
    return docs


def discover_extra(src: Path) -> list[Doc]:
    """Notes in `extra/<course>/<week_id>.md`: not in the course catalog or the label index, no PDF.

    The site search does find them (`site_data.py`)."""
    return [
        Doc(p, EXTRA_SCOPE, p.parent.name, p.stem, read_front_matter(p), src)
        for p in sorted((src / EXTRA_SCOPE).glob("*/*.md"))
    ]


def _git(*args: str, cwd: Path) -> str | None:
    # Fixed git arguments, no shell.
    res = subprocess.run(  # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-audit
        ["git", *args], capture_output=True, text=True, cwd=cwd, check=False, shell=False
    )
    return res.stdout.strip() if res.returncode == 0 else None


@functools.cache
def _has_full_history(cwd: Path) -> bool:
    return _git("rev-parse", "--is-shallow-repository", cwd=cwd) == "false"


def pdf_env(source: Path) -> dict[str, str]:
    """Use the last committed change to the source, or its directory for shared TeX inputs.

    Local edits keep the committed date. Without full history, leave SOURCE_DATE_EPOCH
    to the caller or TeX rather than dating every file by the shallow boundary.
    """
    env = tex_env()
    env["TZ"] = "UTC"
    cwd = source.parent
    if _has_full_history(cwd):
        epoch = _last_edit(source, "%ct")
        if epoch:
            env["SOURCE_DATE_EPOCH"] = epoch
    return env


def _is_content_move(status: str | None, former: str) -> bool:
    if not status:
        return False
    for line in status.splitlines():
        fields = line.split("\t")
        if len(fields) != 3:
            return False
        kind, old, new = fields
        if kind != "R100" or new != "content/" + old or not (old == former or old.startswith(former + "/")):
            return False
    return True


def _last_edit(path: Path, fmt: str) -> str | None:
    path = path.resolve()
    root = _git("rev-parse", "--show-toplevel", cwd=path.parent)
    if not root:
        return None
    repo = Path(root)
    rel = path.relative_to(repo).as_posix()
    head = _git("log", "-1", "--format=%H", "--", rel, cwd=repo)
    if not head:
        return None

    # A pure migration into content/ is not an edit. All other changes count, including renames.
    if rel.startswith("content/"):
        former = rel.removeprefix("content/")
        status = _git(
            "-c",
            "core.quotePath=false",
            "show",
            "--format=",
            "--name-status",
            "-M",
            head,
            "--",
            rel,
            former,
            cwd=repo,
        )
        if _is_content_move(status, former):
            previous = _git("log", "-1", f"--format={fmt}", f"{head}^", "--", former, cwd=repo)
            if previous:
                return previous
    return _git("log", "-1", f"--format={fmt}", head, cwd=repo) or None


def updated_date(path: Path) -> str | None:
    """Date of the last change to the file (YYYY-MM-DD): today if it has uncommitted edits, else its last commit.

    None outside a git checkout or in a shallow one, where every file would get the date of the last commit.
    """
    cwd = path.resolve().parent
    if not _has_full_history(cwd):
        return None
    if _git("status", "--porcelain", "--", str(path.resolve()), cwd=cwd):
        return datetime.date.today().isoformat()
    return _last_edit(path, "%cs")


def catalog_name(course: str) -> str:
    """Official name of a catalog course from `course-names.json`; fail loudly if absent."""
    entry = NAMES.get(course)
    if entry is None:
        raise BuildError(f"course {course!r} has no name in course-names.json")
    return entry["name"]


def run_pandoc(doc: Doc, to: str, out: Path, extra: list[str]) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    course_meta = (
        ["-M", f"course_name={catalog_name(doc.course)}"]
        if doc.kind not in (EXTRA_SCOPE, "legal") and not doc.path.is_relative_to(doc.src / EXTRA_SCOPE)
        else []
    )
    cmd = [
        PANDOC,
        "-f",
        LEGAL_MARKDOWN if doc.kind == "legal" else MARKDOWN,
        "-t",
        to,
        "-o",
        str(out),
        "--eol=lf",  # Pandoc emits CRLF on Windows, which breaks HTML fragment parsing.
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
        "-M",
        f"site_url={SITE_URL}",
        *course_meta,
        *(["-M", f"updated={d}"] if doc.kind == "notes" and (d := updated_date(doc.path)) else []),
        *extra,
        "--",  # Keep the input path out of Pandoc's option parsing.
        str(doc.path),
    ]
    # The local toolchain selects Pandoc. Paths and metadata are separate arguments.
    res = subprocess.run(  # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-audit
        cmd, capture_output=True, text=True, cwd=ROOT, check=False, shell=False
    )
    if res.stderr.strip():
        sys.stderr.write(f"--- pandoc {doc.rel} ({to}) ---\n{res.stderr}")
    if res.returncode != 0:
        raise BuildError(f"pandoc failed on {doc.rel} ({to})")


# The print variants, then the layouts of a two-page sheet whose first page is enough on its own.
CHEATSHEET_PAGES = {"1side": 1, "2side": 2, "columns": 2, "cards": 2, "table": 2}


@dataclass
class Cheatsheet:
    path: Path
    course: str
    prep: str  # kr1, kr2…
    variant: str  # a key of CHEATSHEET_PAGES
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
            raise BuildError(
                f"{p}: cheatsheet variant must be {' or '.join(CHEATSHEET_PAGES)}, not {variant!r}"
            )
        found.append(Cheatsheet(p, course, prep, variant, src))
    return found


def katex_macros() -> dict[str, str]:
    macros = {}
    for line in (TEMPLATES / "macros.tex").read_text(encoding="utf-8").splitlines():
        m = re.match(r"\\(?:re)?newcommand\{(\\[A-Za-z]+)\}(?:\[\d\])?\{(.*)\}\s*$", line)
        if m:
            macros[m.group(1)] = m.group(2)
    return macros
