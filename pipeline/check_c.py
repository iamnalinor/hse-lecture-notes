"""Check that every C code block in the notes compiles.

uv run pipeline/check_c.py                  # notes, theory, prep and program pages
uv run pipeline/check_c.py content/notes/aiya/05_dec07_statements.md

A ```c block must be a complete translation unit. Fence attributes (context/markup.md):
  fragment="headers"   prepend the standard headers (declarations, functions);
  fragment="main"      also put the code into the body of int main(void) (statements);
  std="c23"        compile as C23 instead of C17;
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

HEADERS = (
    "assert",
    "ctype",
    "errno",
    "float",
    "inttypes",
    "limits",
    "math",
    "stdarg",
    "stdbool",
    "stddef",
    "stdint",
    "stdio",
    "stdlib",
    "string",
)
PRELUDE = "".join(f"#include <{h}.h>\n" for h in HEADERS)
# -pedantic keeps GNU extensions (nested functions, 0b literals) out of "C17".
FLAGS = ["-fsyntax-only", "-Wall", "-Wextra", "-pedantic", "-fdiagnostics-color=never"]
# A wrapped fragment's variables are used in the prose that follows, not in the code.
MAIN_FLAGS = ["-Wno-unused-variable", "-Wno-unused-but-set-variable"]
STD = {"c17": "c17", "c23": "c2x"}  # c2x: GCC 13 on ubuntu-latest has no -std=c23 yet.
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


def c_blocks(path: Path) -> list[Block]:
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
        if "c" in classes:
            body = [ln[indent:] if not ln[:indent].strip() else ln for ln in lines[i + 1 : end]]
            blocks.append(Block(path, i + 1, attrs, "\n".join(body) + "\n"))
        i = end + 1
    return blocks


def marker_error(attrs: dict[str, str]) -> str | None:
    if "nocompile" in attrs:
        if not attrs["nocompile"].strip():
            return 'nocompile needs a reason: nocompile="…"'
        others = sorted(set(attrs) & {"fragment", "std", "warns"})
        return f"nocompile excludes {', '.join(others)}" if others else None
    if attrs.get("fragment", "headers") not in FRAGMENTS:
        return f'unknown fragment="{attrs["fragment"]}"; allowed: {", ".join(FRAGMENTS)}'
    if attrs.get("std", "c17") not in STD:
        return f'unknown std="{attrs["std"]}"; allowed: {", ".join(STD)}'
    if "warns" in attrs and not attrs["warns"].strip():
        return 'warns needs a reason: warns="…"'
    return None


def translation_unit(block: Block) -> tuple[str, int, list[str]]:
    """Return the source, the number of lines added before the code, and extra flags."""
    fragment = block.attrs.get("fragment")
    if fragment == "main":
        head = PRELUDE + "int main(void)\n{\n"
        return head + block.code + "}\n", head.count("\n"), MAIN_FLAGS
    if fragment == "headers":
        return PRELUDE + block.code, PRELUDE.count("\n"), []
    return block.code, 0, []


def compile_block(block: Block, gcc: str) -> str | None:
    """Return the error report for a block that does not compile, None if it does."""
    source, offset, extra = translation_unit(block)
    std = STD[block.attrs.get("std", "c17")]
    flags = [f"-std={std}", *FLAGS, *extra]
    if "warns" not in block.attrs:
        flags.append("-Werror")
    proc = subprocess.run(
        [gcc, *flags, "-x", "c", "-"], input=source, capture_output=True, text=True, check=False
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
    return f"{block.path}:{block.line}: ERROR: C block does not compile (gcc -std={std}):\n    {shown}"


def check(paths: list[Path], gcc: str = "gcc") -> Result:
    res = Result()
    todo: list[Block] = []
    for path in paths:
        for block in c_blocks(path):
            problem = marker_error(block.attrs)
            if problem:
                res.errors.append(f"{block.path}:{block.line}: ERROR: {problem}")
            elif "nocompile" in block.attrs:
                res.skipped += 1
            else:
                todo.append(block)
    res.checked = len(todo)
    res.wrapped = sum("fragment" in b.attrs for b in todo)
    with ThreadPoolExecutor() as pool:
        res.errors += [e for e in pool.map(lambda b: compile_block(b, gcc), todo) if e]
    return res


def find_gcc(name: str) -> str:
    found = shutil.which(name)
    if found is None:
        raise CheckError(
            f"{name} not found: C blocks are checked with GCC (apt install gcc), or pass --gcc PATH"
        )
    return found


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="*", type=Path)
    ap.add_argument("--gcc", default="gcc", help="compiler to run (default: gcc from PATH)")
    args = ap.parse_args(argv)
    try:
        gcc = find_gcc(args.gcc)
    except CheckError as e:
        print(f"ERROR: {e}")
        return 2
    paths = args.files or sorted(p.relative_to(ROOT) for d in DIRS for p in (CONTENT / d).rglob("*.md"))
    res = check([p if p.exists() else ROOT / p for p in paths], gcc)
    for line in res.errors:
        print(line)
    print(
        f"\nC blocks: {res.checked} checked ({res.wrapped} wrapped), "
        f"{res.skipped} nocompile, {len(res.errors)} errors"
    )
    return 1 if res.errors else 0


if __name__ == "__main__":
    sys.exit(main())
