"""Check that every C and C++ code block in the notes compiles.

uv run pipeline/check_c_cpp.py                  # notes, extra notes, theory and prep pages
uv run pipeline/check_c_cpp.py content/notes/aiya/05_dec07_statements.md

A ```c or ```cpp block must be a complete translation unit. Fence attributes (context/markup.md):
  fragment="headers"   prepend the standard headers (declarations, functions);
  fragment="main"      also put the code into the body of main (statements);
  std="c23"        compile as C23 instead of C17 (C++: std="c++23" instead of C++20);
  warns="reason"   warnings are the point of the example: they must appear, only errors fail;
  nocompile="reason"  pseudo-code or a fragment that relies on the text; not compiled.
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import pypandoc

from notes_build.common import MARKDOWN

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
DIRS = ("notes", "extra", "theory", "prep")


def includes(*headers: str) -> str:
    return "".join(f"#include <{h}>\n" for h in headers)


@dataclass(frozen=True)
class Language:
    title: str
    gcc_name: str  # value of -x
    prelude: str  # standard headers prepended to fragments
    main_head: str
    std: dict[str, str]  # allowed std="…" → -std=…; the first one is the default


# The class of a fence → its language.
LANGUAGES = {
    "c": Language(
        title="C",
        gcc_name="c",
        prelude=includes(
            "assert.h",
            "ctype.h",
            "errno.h",
            "float.h",
            "inttypes.h",
            "limits.h",
            "math.h",
            "stdarg.h",
            "stdbool.h",
            "stddef.h",
            "stdint.h",
            "stdio.h",
            "stdlib.h",
            "string.h",
        ),
        main_head="int main(void)\n{\n",
        # c2x: GCC 13 on ubuntu-latest has no -std=c23 yet.
        std={"c17": "c17", "c23": "c2x"},
    ),
    "cpp": Language(
        title="C++",
        gcc_name="c++",
        prelude=includes(
            "algorithm",
            "array",
            "cassert",
            "cmath",
            "cstddef",
            "cstdint",
            "functional",
            "iomanip",
            "iostream",
            "iterator",
            "limits",
            "map",
            "memory",
            "numeric",
            "optional",
            "set",
            "sstream",
            "stdexcept",
            "string",
            "string_view",
            "tuple",
            "unordered_map",
            "unordered_set",
            "utility",
            "variant",
            "vector",
        ),
        main_head="int main() {\n",
        std={"c++20": "c++20", "c++23": "c++23"},
    ),
}
# -pedantic keeps GNU extensions (nested functions, 0b literals) out of "C17".
FLAGS = ["-fsyntax-only", "-Wall", "-Wextra", "-pedantic", "-fdiagnostics-color=never"]
# A wrapped fragment's variables are used in the prose that follows, not in the code.
MAIN_FLAGS = ["-Wno-unused-variable", "-Wno-unused-but-set-variable"]
FRAGMENTS = ("headers", "main")
MAX_DIAGNOSTICS = 6
COMPILE_TIMEOUT_SECONDS = 60
MAX_WORKERS = min(4, os.cpu_count() or 1)

# An opening fence of a C or C++ block, possibly inside a quote or a list item.
FENCE_RE = re.compile(r"(?:`{3,}|~{3,})\s*(?:\{[^}]*\.)?(?P<cls>c|cpp)\b")
STDIN_RE = re.compile(r"^<stdin>:(\d+):")


class CheckError(Exception):
    pass


@dataclass(frozen=True)
class Block:
    path: Path
    language: Language
    line: int  # line of the opening fence, 1-based
    attrs: dict[str, str]
    code: str


@dataclass
class Result:
    checked: int = 0
    wrapped: int = 0
    skipped: int = 0
    errors: list[str] = field(default_factory=list)


def _pandoc_code_blocks(text: str) -> list[tuple[list[str], dict[str, str], str]]:
    """Classes, attributes and code of every code block, however deep it is nested."""
    ast = json.loads(
        subprocess.check_output(
            [pypandoc.get_pandoc_path(), "-f", MARKDOWN, "-t", "json"],
            input=text,
            text=True,
            encoding="utf-8",
        )
    )
    found: list[tuple[list[str], dict[str, str], str]] = []

    def walk(node: object) -> None:
        if isinstance(node, list):
            for item in node:
                walk(item)
        elif isinstance(node, dict):
            if node.get("t") == "CodeBlock":
                (_, classes, attrs), code = node["c"]
                found.append((classes, dict(attrs), code))
            else:
                walk(list(node.values()))

    walk(ast["blocks"])
    return found


def code_blocks(path: Path) -> list[Block]:
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    fences = [(i, m["cls"]) for i, ln in enumerate(lines, 1) if (m := FENCE_RE.search(ln))]
    if not fences:
        return []
    blocks: list[Block] = []
    for classes, attrs, code in _pandoc_code_blocks(text):
        name = next((c for c in classes if c in LANGUAGES), None)
        if name is None:
            continue
        # Pandoc gives no positions: take the next fence of the language followed by the first line of the code.
        first = code.partition("\n")[0].strip()
        while fences and not (fences[0][1] == name and lines[fences[0][0]].rstrip().endswith(first)):
            fences.pop(0)
        if not fences:
            raise CheckError(f"{path}: cannot find the fence of a {LANGUAGES[name].title} block: {first}")
        blocks.append(Block(path, LANGUAGES[name], fences.pop(0)[0], attrs, code + "\n"))
    return blocks


def marker_error(language: Language, attrs: dict[str, str]) -> str | None:
    if "nocompile" in attrs:
        if not attrs["nocompile"].strip():
            return 'nocompile needs a reason: nocompile="…"'
        others = sorted(set(attrs) & {"fragment", "std", "warns"})
        return f"nocompile excludes {', '.join(others)}" if others else None
    if attrs.get("fragment", "headers") not in FRAGMENTS:
        return f'unknown fragment="{attrs["fragment"]}"; allowed: {", ".join(FRAGMENTS)}'
    if "std" in attrs and attrs["std"] not in language.std:
        return f'unknown std="{attrs["std"]}"; allowed: {", ".join(language.std)}'
    if "warns" in attrs and not attrs["warns"].strip():
        return 'warns needs a reason: warns="…"'
    return None


def translation_unit(block: Block) -> tuple[str, int, list[str]]:
    """Return the source, the number of lines added before the code, and extra flags."""
    fragment = block.attrs.get("fragment")
    prelude = block.language.prelude
    if fragment == "main":
        head = prelude + block.language.main_head
        return head + block.code + "}\n", head.count("\n"), MAIN_FLAGS
    if fragment == "headers":
        return prelude + block.code, prelude.count("\n"), []
    return block.code, 0, []


def compile_block(block: Block, compiler: str) -> str | None:
    """Return the error report for a block that does not compile, None if it does."""
    try:
        return _compile_block(block, compiler)
    except subprocess.TimeoutExpired:
        return f"{block.path}:{block.line}: ERROR: {Path(compiler).name} did not finish in {COMPILE_TIMEOUT_SECONDS} s"


def _compile_block(block: Block, compiler: str) -> str | None:
    source, offset, extra = translation_unit(block)
    language = block.language
    std = language.std[block.attrs.get("std", next(iter(language.std)))]
    flags = [f"-std={std}", *FLAGS, *extra]
    if "warns" not in block.attrs:
        flags.append("-Werror")
    proc = subprocess.run(
        [compiler, *flags, "-x", language.gcc_name, "-"],
        input=source,
        capture_output=True,
        text=True,
        check=False,
        timeout=COMPILE_TIMEOUT_SECONDS,
        # Diagnostics are recognised by their English words.
        env={**os.environ, "LC_ALL": "C"},
    )
    if proc.returncode == 0:
        if "warns" in block.attrs and "warning:" not in proc.stderr:
            return f"{block.path}:{block.line}: ERROR: stale warns mark: the block compiles cleanly, remove the attribute"
        return None

    def note_line(m: re.Match[str]) -> str:
        return f"{block.path}:{block.line + int(m[1]) - offset}:"

    diagnostics = [
        STDIN_RE.sub(note_line, ln)
        for ln in proc.stderr.splitlines()
        if STDIN_RE.match(ln) and ("error:" in ln or "warning:" in ln)
    ]
    shown = "\n    ".join(diagnostics[:MAX_DIAGNOSTICS] or [proc.stderr.strip()])
    return f"{block.path}:{block.line}: ERROR: {language.title} block does not compile ({Path(compiler).name} -std={std}):\n    {shown}"


def check(paths: list[Path], gcc: str = "gcc", gxx: str = "g++") -> Result:
    compilers = {"c": gcc, "c++": gxx}
    res = Result()
    todo: list[Block] = []
    with ThreadPoolExecutor(MAX_WORKERS) as pool:
        blocks_by_path = list(pool.map(code_blocks, paths))
    for blocks in blocks_by_path:
        for block in blocks:
            problem = marker_error(block.language, block.attrs)
            if problem:
                res.errors.append(f"{block.path}:{block.line}: ERROR: {problem}")
            elif "nocompile" in block.attrs:
                res.skipped += 1
            else:
                todo.append(block)
    # Only the languages present need a compiler: a C note is checked without g++.
    if any(b.language.gcc_name == "c" for b in todo):
        require_compiler(gcc, "gcc", "--gcc")
    if any(b.language.gcc_name == "c++" for b in todo):
        require_compiler(gxx, "g++", "--gxx")
    res.checked = len(todo)
    res.wrapped = sum("fragment" in b.attrs for b in todo)
    with ThreadPoolExecutor(MAX_WORKERS) as pool:
        res.errors += [
            e for e in pool.map(lambda b: compile_block(b, compilers[b.language.gcc_name]), todo) if e
        ]
    return res


def require_compiler(name: str, package: str, option: str) -> None:
    if shutil.which(name) is None:
        raise CheckError(
            f"{name} not found: code blocks are checked with GCC (apt install {package}), or pass {option} PATH"
        )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="*", type=Path)
    ap.add_argument("--gcc", default="gcc", help="C compiler to run (default: gcc from PATH)")
    ap.add_argument("--gxx", default="g++", help="C++ compiler to run (default: g++ from PATH)")
    args = ap.parse_args(argv)
    paths = args.files or sorted(p.relative_to(ROOT) for d in DIRS for p in (CONTENT / d).rglob("*.md"))
    try:
        res = check([p if p.exists() else ROOT / p for p in paths], args.gcc, args.gxx)
    except CheckError as e:
        print(f"ERROR: {e}")
        return 2
    for line in res.errors:
        print(line)
    print(
        f"\nC and C++ blocks: {res.checked} checked ({res.wrapped} wrapped), "
        f"{res.skipped} nocompile, {len(res.errors)} errors"
    )
    return 1 if res.errors else 0


if __name__ == "__main__":
    sys.exit(main())
