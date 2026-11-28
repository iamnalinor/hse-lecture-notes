"""Общие CLI-команды и данные для интеграционных тестов."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HAS_TEX = (
    shutil.which("xelatex") is not None
    or (Path.home() / ".TinyTeX" / "bin" / "x86_64-linux" / "xelatex").exists()
)


def run(script: str, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(ROOT / "scripts" / script), *args],
        capture_output=True,
        text=True,
        cwd=ROOT,
        check=False,
    )


def build(src: Path, *extra: str) -> subprocess.CompletedProcess[str]:
    return run("build.py", "--src", str(src), "--out", str(src / "build"), *extra)


def lint(src: Path, *extra: str) -> subprocess.CompletedProcess[str]:
    return run("lint.py", "--src", str(src), *extra)


def make_colloq(demo: Path, name: str = "colloq1") -> Path:
    """prep/algebra/colloq1.md из демо-подготовки к КР: те же блоки, свои метки и первый раздел."""
    src = (demo / "prep" / "algebra" / "kr1.md").read_text(encoding="utf-8")
    text = (
        src.replace(":kr1:", f":{name}:")
        .replace("# О контрольной", "# О коллоквиуме")
        .replace("Подготовка к КР-1", "Подготовка к коллоквиуму 1")
        .replace(
            "date: 2026-11-07",
            "date: 2026-11-09\nactive_until: 2026-11-20\nhighlight_from: 2026-11-16",
        )
    )
    dst = demo / "prep" / "algebra" / f"{name}.md"
    dst.write_text(text, encoding="utf-8")
    return dst
