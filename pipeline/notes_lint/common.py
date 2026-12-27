import datetime as dt
import functools
import itertools
import json
import re
import subprocess
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pypandoc
from fontTools.ttLib import TTFont

from notes_build.common import MARKDOWN, TEMPLATES, tex_env

Node = dict[str, Any]
Meta = dict[str, Any]  # front matter
Labels = dict[str, dict[str, Any]]

PREFIX = {
    "definition": "def",
    "axiom": "ax",
    "theorem": "thm",
    "lemma": "lem",
    "proposition": "prop",
    "corollary": "cor",
    "example": "ex",
    "remark": "rem",
    "problem": "prob",
}
AUX_DIVS = {"proof", "solution", "answers"}
GONE_DIVS = {
    "answer": "the ::: answer block is gone: write the answer at the end of the solution as `*Ответ:* …`"
}
TAGS = {"корнер-кейс", "подводный камень", "частое заблуждение", "соглашение курса", "напоминание"}
ISO_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
EQ_LABEL_RE = re.compile(r"\{#eq:[^}]*\}")

PIPELINE_WORDS = re.compile(
    r"(рекомендаци|ревью|ревьюер|чек-?лист|промпт|прошлогодн|режим[а-я]* генерац|"
    r"\bР\d{1,2}\b|сгенерирован|нейросет|\bLLM\b|прогнозн[а-я]* конспект|инстанци)",
    re.IGNORECASE,
)
SOFT_WORDS = re.compile(
    r"(очевидно|несложно|нетрудно|как известно|легко видеть|легко показать)", re.IGNORECASE
)
FORBIDDEN_MATH = [
    (re.compile(r"\\boxed"), r"\boxed does not render in the html version"),
    (re.compile(r"\\xrightarrow"), r"\xrightarrow is forbidden (html, mobile)"),
    (
        re.compile(r"\\begin\{array\}\{[^}]*\|"),
        "array with a vertical bar is forbidden: an augmented matrix is pmatrix with | as a separate column",
    ),
    (re.compile(r"\\left\s*\(\s*\\begin\{array\}"), r"\left( around array is forbidden: use pmatrix"),
    (
        re.compile(r"\\(?:re)?newcommand|\\def\b"),
        "macros in the text are forbidden: shared macros live in pipeline/templates/macros.tex",
    ),
]
TEXT_CMDS = re.compile(
    r"\\(?:text|textbf|textit|mbox|textrm|textsf|texttt|operatorname)\s*\{(?:[^{}]|\{[^{}]*\})*\}"
)
MATH_SNIPPET_CHARS = 60

FACE_RE = re.compile(r"\\set(main|sans|mono)font\{(\w+)\}\[([^\]]*)\]")


def find_fonts(names: list[str]) -> list[str] | None:
    """Paths of the font files in the TeX installation, or None when some are not there."""
    try:
        res = subprocess.run(
            ["kpsewhich", *names], capture_output=True, text=True, env=tex_env(), check=False
        )
    except FileNotFoundError:
        return None
    paths = res.stdout.splitlines()
    return paths if len(paths) == len(names) else None


@functools.cache
def font_glyphs() -> dict[str, set[int]] | None:
    """Characters of the fonts of the PDF, by family: only those that every face of the family has.

    None when TeX does not find the fonts.
    """
    families = {}
    for family, regular, options in FACE_RE.findall((TEMPLATES / "fonts.tex").read_text(encoding="utf-8")):
        paths = find_fonts([f"{face}.otf" for face in (regular, *re.findall(r"\w+Font=(\w+)", options))])
        if paths is None:
            return None
        families[family] = set.intersection(*(set(TTFont(path).getBestCmap() or ()) for path in paths))
    return families


@dataclass
class Report:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def err(self, path: str, msg: str) -> None:
        self.errors.append(f"{path}: ERROR: {msg}")

    def warn(self, path: str, msg: str) -> None:
        self.warnings.append(f"{path}: WARN: {msg}")


def check_fields(rep: Report, rel: str, meta: Meta, allowed: Iterable[str]) -> None:
    for k in meta:
        if k not in allowed:
            rep.err(rel, f"unknown front matter field {k}; allowed: {', '.join(allowed)}")


def parse_day(rep: Report, rel: str, meta: Meta, key: str) -> dt.date | None:
    """The day of the field, or None when it is empty or wrong (the latter is reported)."""
    value = meta.get(key)
    # The site compares dates lexicographically, so a day with a time does not fit.
    if value in (None, "") or type(value) is dt.date:
        return value or None
    if isinstance(value, str) and ISO_DATE_RE.fullmatch(value):
        try:
            return dt.date.fromisoformat(value)
        except ValueError:
            rep.err(rel, f"{key}={value!r}: no such date")
    else:
        rep.err(rel, f"{key}={value!r} is not in YYYY-MM-DD format")
    return None


def stringify(inlines: Any, code: bool = True) -> str:
    """Extract inline text, optionally omitting code that prose checks should ignore."""
    out = []

    def go(x: Any) -> None:
        if isinstance(x, list):
            for y in x:
                go(y)
        elif isinstance(x, dict):
            t = x.get("t")
            c = x.get("c")
            if t == "Str":
                out.append(c)
            elif t in ("Space", "SoftBreak", "LineBreak"):
                out.append(" ")
            elif t == "Math":
                out.append("$" + c[1] + "$")
            elif t == "Code":
                if code:
                    out.append(c[1])
            elif t == "Cite":
                go(c[1])
            elif c is not None:
                go(c)

    go(inlines)
    return "".join(out)


def walk(node: Any, fn: Callable[[Node], None]) -> None:
    if isinstance(node, list):
        for x in node:
            walk(x, fn)
    elif isinstance(node, dict):
        if "t" in node:
            fn(node)
        for v in node.values():
            if isinstance(v, (list, dict)):
                walk(v, fn)


def iter_nodes(node: Any) -> list[Node]:
    found: list[Node] = []
    walk(node, found.append)
    return found


def ast_of(path: Path) -> Node:
    return json.loads(pypandoc.convert_file(str(path), "json", format=MARKDOWN, extra_args=["--quiet"]))


def attribute_refs(blocks: list[Node]) -> list[Node]:
    """References in the titles of blocks and the captions of figures: the filter reads them as Markdown."""
    texts = [
        value
        for n in iter_nodes(blocks)
        if n["t"] in ("Div", "CodeBlock")
        for key, value in n["c"][0][2]
        if key in ("title", "caption") and "@" in value
    ]
    asts = (json.loads(pypandoc.convert_text(text, "json", format=MARKDOWN)) for text in texts)
    return [n for ast in asts for n in iter_nodes(ast["blocks"]) if n["t"] == "Cite"]


def sibling_lists(node: Any) -> Iterator[list[Node]]:
    """Every list of blocks in the tree."""
    if isinstance(node, list):
        if node and all(isinstance(x, dict) and "t" in x for x in node):
            yield node
        for x in node:
            yield from sibling_lists(x)
    elif isinstance(node, dict):
        for v in node.values():
            yield from sibling_lists(v)


def is_h1(block: Node) -> bool:
    return block["t"] == "Header" and block["c"][0] == 1


def split_sections(blocks: list[Node]) -> list[tuple[str, list[Node]]]:
    sections: list[tuple[str, list[Node]]] = []
    current: tuple[str, list[Node]] | None = None
    for b in blocks:
        if is_h1(b):
            current = (stringify(b["c"][2]).strip(), [])
            sections.append(current)
        elif current is not None:
            current[1].append(b)
    return sections


def text_of_block(b: Node, code: bool = True) -> str:
    parts = []

    def collect(n: Node) -> None:
        if n["t"] in ("Para", "Plain", "Header"):
            inl = n["c"][2] if n["t"] == "Header" else n["c"]
            parts.append(stringify(inl, code))

    walk(b, collect)
    return "\n".join(parts)


def headings(blocks: list[Node], level: int) -> list[str]:
    return [text_of_block(b).strip() for b in blocks if b["t"] == "Header" and b["c"][0] == level]


def without_math(text: str) -> str:
    return re.sub(r"\$[^$]*\$", "", text)


def check_math(rep: Report, rel: str, tex: str) -> None:
    for rx, msg in FORBIDDEN_MATH:
        if rx.search(tex):
            rep.err(rel, f"{msg}: ${tex[:MATH_SNIPPET_CHARS]}$")
    if re.search(r"(?<![\\\w])@[a-z]+:\w+:", tex):
        rep.err(
            rel,
            f"an @label reference inside a formula is not resolved: move it outside $…$: ${tex[:MATH_SNIPPET_CHARS]}$",
        )
    stripped = TEXT_CMDS.sub("", tex)
    bad = sorted({ch for ch in stripped if ord(ch) > 127})
    if bad:
        rep.err(
            rel,
            f"non-ASCII characters in a formula ({''.join(bad)}): Cyrillic only in \\text{{}}, "
            f"Greek letters and signs as commands (\\varepsilon, \\le): ${tex[:MATH_SNIPPET_CHARS]}$",
        )


def check_cite(rep: Report, rel: str, cite: Node, course_labels: dict[str, Any]) -> None:
    for c in cite["c"][0]:
        if c["citationId"] not in course_labels:
            rep.err(rel, f"reference @{c['citationId']} leads nowhere")


def check_raw(rep: Report, rel: str, n: Node) -> None:
    """Raw markup reaches only one of the outputs, the PDF or the site, and gets lost in the other."""
    if n["t"] in ("RawInline", "RawBlock"):
        fmt, text = n["c"]
        rep.err(rel, f"raw {fmt} outside a formula: `{text.strip()[:MATH_SNIPPET_CHARS]}`")


def check_tikz_code(rep: Report, rel: str, ident: str, code: str) -> None:
    code = re.sub(r"(?<!\\)%.*", "", code)
    marks = re.findall(r"\\(begin|end)\{tikzpicture\}", code)
    if marks != ["begin", "end"]:
        rep.err(
            rel,
            f"figure {ident or '(no label)'}: a tikz block must contain exactly one "
            "\\begin{tikzpicture}…\\end{tikzpicture}",
        )


# A backslash before `"` or another backslash is the way to write them in an attribute.
ATTRIBUTE_RE = re.compile(r'\b(title|caption)="((?:\\.|[^"\\])*)"')
LOST_SLASH_RE = re.compile(r"\\\\|\\([!#-/:-@\[\]^-`{-~])")


def check_attribute_slashes(rep: Report, rel: str, source: str) -> None:
    """Pandoc drops a single backslash before punctuation in an attribute: `\\,` in a formula becomes a comma."""
    for name, value in ATTRIBUTE_RE.findall(source):
        for m in LOST_SLASH_RE.finditer(value):
            if m[1]:
                near = value[max(0, m.start() - 20) : m.end() + 10]
                rep.err(rel, f"{name}: pandoc drops the backslash of `{m[0]}` in `{near}`: write `\\{m[0]}`")


def check_block_type(rep: Report, rel: str, ref: str, classes: list[str], labels: dict[str, Any]) -> None:
    """The page shows the class as the name of the block and takes the number from the notes."""
    kinds = [c for c in classes if c in PREFIX]
    actual = labels[ref]["type"]
    if kinds and kinds[0] != actual:
        rep.err(rel, f"ref={ref} is a block of type {actual} in the notes, not {kinds[0]}")


def check_stray_dollar(rep: Report, rel: str, text: str, hint: str = "") -> None:
    rep.err(rel, f"$ in the text: formula not recognized{hint}: `{text}`")


def check_div_classes(rep: Report, rel: str, classes: list[str]) -> bool:
    """Return False for retired block types so callers can skip further checks."""
    gone = [GONE_DIVS[c] for c in classes if c in GONE_DIVS]
    if gone:
        rep.err(rel, gone[0])
        return False
    unknown = [c for c in classes if c not in PREFIX and c not in AUX_DIVS and c != "unnumbered"]
    if unknown:
        rep.err(rel, f"unknown block type ::: {{.{unknown[0]}}} (see context/markup.md)")
    return True


def check_tag(rep: Report, rel: str, tag: str | None) -> None:
    if tag is not None and tag not in TAGS:
        rep.err(rel, f"unknown remark tag: {tag!r}; allowed: {', '.join(sorted(TAGS))}")


def check_double_markers(rep: Report, rel: str, blocks: list[Node]) -> None:
    """Pandoc reads `- (1) text` as a numbered list inside a bullet and prints both markers."""
    for n in iter_nodes(blocks):
        if n["t"] != "BulletList":
            continue
        for item in n["c"]:
            if item and item[0]["t"] == "OrderedList":
                start = text_of_block(item[0]).split("\n")[0][:40]
                rep.err(rel, f"double list marker before `{start}`: write `(1) …` without `- `")


def check_texts(rep: Report, rel: str, blocks: list[Node]) -> None:
    check_double_markers(rep, rel, blocks)
    # Literal dollar signs are ambiguous in headings exported with inline math delimiters.
    for h in (n for n in iter_nodes(blocks) if n["t"] == "Header"):
        literal = (n for n in iter_nodes(h["c"][2]) if n["t"] in ("Str", "Code", "RawInline"))
        if any("$" in (n["c"] if n["t"] == "Str" else n["c"][1]) for n in literal):
            rep.err(rel, f"literal $ in heading `{stringify(h['c'][2])}`: rephrase without it")
    for b in blocks:
        text = text_of_block(b)
        no_math = without_math(text)
        for mm in PIPELINE_WORDS.finditer(no_math):
            rep.err(
                rel, f"service word `{mm.group(0)}` in the text: the notes know nothing about the pipeline"
            )
        for mm in SOFT_WORDS.finditer(no_math):
            rep.warn(rel, f"`{mm.group(0)}`: at least a phrase of why is needed")
        prose = without_math(text_of_block(b, code=False))
        glyphs = font_glyphs()
        if glyphs is not None:
            code = "".join(n["c"][1] for n in iter_nodes(b) if n["t"] == "Code")
            missing = sorted(
                {
                    ch
                    for text, family in ((prose, "main"), (code, "mono"))
                    for ch in text
                    if ord(ch) > 127 and ord(ch) not in glyphs[family] and ch != "\u00a0"
                }
            )
            if missing:
                rep.err(
                    rel,
                    f"characters {''.join(missing)} are missing from the PDF font (boxes will appear): write them in a formula, for example $\\Rightarrow$",
                )
        if "!" in prose:
            at = prose.find("!")
            rep.warn(rel, f"exclamation mark outside a formula: `{prose[max(0, at - 40) : at + 1]}`")


def check_practice(rep: Report, rel: str, body: list[Node]) -> None:
    """The site puts a solution into the card of its problem only when it is the very next block."""
    for siblings in sibling_lists(body):
        for b, following in itertools.pairwise([*siblings, None]):
            if b is None or b["t"] != "Div" or "problem" not in b["c"][0][1]:
                continue
            name = b["c"][0][0] or "(no label)"
            if following is None or following["t"] != "Div" or "solution" not in following["c"][0][1]:
                rep.err(rel, f"problem {name} must be followed by ::: solution")
            elif not following["c"][1]:
                rep.err(rel, f"the solution of problem {name} is empty")
