"""Check that every C and C++ code block in the notes compiles.

uv run pipeline/check_c_cpp.py                  # notes, theory, prep and program pages
uv run pipeline/check_c_cpp.py content/notes/aiya/05_dec07_statements.md

A ```c or ```cpp block must be a complete translation unit. Fence attributes (context/markup.md):
  fragment="headers"   prepend the standard headers (declarations, functions);
  fragment="main"      also put the code into the body of main (statements);
  std="c23"        compile as C23 instead of C17 (C++: std="c++23" instead of C++20);
  warns="reason"   warnings are the point of the example: they must appear, only errors fail;
  nocompile="reason"  pseudo-code or a fragment that relies on the text; not compiled.
"""

import argparse
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
DIRS = ("notes", "extra", "theory", "prep", "program")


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

FENCE_RE = re.compile(r"^(?P<indent> {0,3})(?P<fence>`{3,}|~{3,})\s*(?P<info>[^`]*?)\s*$")
ATTR_RE = re.compile(r'\.(?P<cls>[\w-]+)|#[\w:.-]+|(?P<key>[\w-]+)=(?:"(?P<quoted>[^"]*)"|(?P<bare>\S+))')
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


def parse_info(info: str) -> tuple[list[str], dict[str, str]]:
    """Return the classes and key-value attributes of a fence info string."""
    if not info.startswith("{"):
        return info.split()[:1], {}
    classes: list[str] = []
    attrs: dict[str, str] = {}
    for m in ATTR_RE.finditer(info.strip("{}")):
        if m["cls"]:
            classes.append(m["cls"])
        elif m["key"]:
            attrs[m["key"]] = m["quoted"] if m["quoted"] is not None else m["bare"]
    return classes, attrs


def code_blocks(path: Path) -> list[Block]:
    lines = path.read_text(encoding="utf-8").splitlines()
    blocks: list[Block] = []
    i = 0
    while i < len(lines):
        m = FENCE_RE.match(lines[i])
        if not m:
            i += 1
            continue
        fence, indent = m["fence"], len(m["indent"])
        close = re.compile(rf"^ {{0,3}}{re.escape(fence[0])}{{{len(fence)},}}\s*$")
        end = i + 1
        while end < len(lines) and not close.match(lines[end]):
            end += 1
        classes, attrs = parse_info(m["info"])
        language = next((LANGUAGES[c] for c in classes if c in LANGUAGES), None)
        if language is not None:
            body = [ln[indent:] if not ln[:indent].strip() else ln for ln in lines[i + 1 : end]]
            blocks.append(Block(path, language, i + 1, attrs, "\n".join(body) + "\n"))
        i = end + 1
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
    for path in paths:
        for block in code_blocks(path):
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
    with ThreadPoolExecutor() as pool:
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
