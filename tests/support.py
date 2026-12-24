import shutil
import subprocess
import sys
from pathlib import Path

from notes_build.common import TINYTEX_BIN

ROOT = Path(__file__).resolve().parents[1]
HAS_TEX = shutil.which("xelatex") is not None or (TINYTEX_BIN / "xelatex").exists()


def run(script: str, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(ROOT / "pipeline" / script), *args],
        capture_output=True,
        text=True,
        cwd=ROOT,
        check=False,
    )


def build(src: Path, *extra: str) -> subprocess.CompletedProcess[str]:
    return run("build.py", "--src", str(src), "--out", str(src / "build"), *extra)


def lint(src: Path, *extra: str) -> subprocess.CompletedProcess[str]:
    return run("lint.py", "--src", str(src), *extra)


COLLOQ_TICKETS = """# Билеты

## 1. Ассоциативность умножения {#sec:NAME:assoc}

::: {.theorem ref="thm:lec01:assoc"}
$(AB)C = A(BC)$.
:::

::: {.remark #rem:NAME:proof-assoc title="доказательство"}
Элементы обеих частей равны одной и той же двойной сумме.
:::

"""


def make_colloq(demo: Path, name: str = "colloq1") -> Path:
    src = (demo / "prep" / "algebra" / "kr1.md").read_text(encoding="utf-8")
    text = (
        src.replace(":kr1:", f":{name}:")
        .replace("# О контрольной", "# О коллоквиуме")
        .replace("Подготовка к КР-1", "Подготовка к коллоквиуму 1")
        .replace(
            "date: 2026-11-07",
            "date: 2026-11-09\nactive_until: 2026-11-20\nhighlight_from: 2026-11-16",
        )
        .replace("# Задачи", COLLOQ_TICKETS.replace("NAME", name) + "# Задачи")
    )
    dst = demo / "prep" / "algebra" / f"{name}.md"
    dst.write_text(text, encoding="utf-8")
    return dst
