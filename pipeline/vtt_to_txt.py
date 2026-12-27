"""Convert YouTube auto-subtitles (.ru.vtt) into timestamped plain text.

uv run pipeline/vtt_to_txt.py sources/calculus/2026-subs [more dirs]

Every `lecNN.ru.vtt` in a directory becomes `lecNN.txt` next to it: tags and repeated
caption lines are dropped, text is grouped in blocks of about 30 seconds, each block starts
with a `[hh:mm:ss]` timestamp (the format described in context/subtitles.md).
"""

import re
import sys
from pathlib import Path

BLOCK_SECONDS = 30
CUE_START = re.compile(r"(?:(\d+):)?(\d+):(\d+)\.\d+\s+-->")
TAG = re.compile(r"<[^>]+>")


def convert(vtt: str) -> str:
    """Return the text of one .vtt file, one `[hh:mm:ss] ...` line per ~30 s block.

    A cue may have an identifier line before its timestamp. A file without any text is an error.
    """
    blocks: list[list[str]] = []
    previous = ""
    block_start = None
    for cue in re.split(r"\n{2,}", vtt.replace("\r\n", "\n")):
        lines = cue.strip().split("\n")
        if len(lines) > 1 and not CUE_START.match(lines[0]):
            lines = lines[1:]
        match = CUE_START.match(lines[0])
        if not match:
            continue
        seconds = int(match[1] or 0) * 3600 + int(match[2]) * 60 + int(match[3])
        for raw in lines[1:]:
            line = TAG.sub("", raw).strip()
            if not line or line == previous:
                continue
            if block_start is None or seconds - block_start >= BLOCK_SECONDS:
                block_start = seconds
                stamp = f"[{seconds // 3600:02d}:{seconds % 3600 // 60:02d}:{seconds % 60:02d}]"
                blocks.append([stamp])
            blocks[-1].append(line)
            previous = line
    if not blocks:
        raise ValueError("no captions found")
    return "\n".join(" ".join(block) for block in blocks) + "\n"


def convert_dir(directory: Path) -> tuple[list[Path], list[str]]:
    """Return the written files and the errors. A file that failed keeps its previous text."""
    written, errors = [], []
    for vtt in sorted(directory.glob("lec*.ru.vtt")):
        target = vtt.with_name(vtt.name.removesuffix(".ru.vtt") + ".txt")
        try:
            text = convert(vtt.read_text(encoding="utf-8"))
        except ValueError as e:
            errors.append(f"{vtt}: {e}")
            continue
        target.write_text(text, encoding="utf-8")
        written.append(target)
    if not written and not errors:
        errors.append(f"{directory}: no lec*.ru.vtt files")
    return written, errors


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    failed = False
    for arg in sys.argv[1:]:
        written, errors = convert_dir(Path(arg))
        for path in written:
            print(path)
        for error in errors:
            failed = True
            print(f"ERROR: {error}", file=sys.stderr)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
