import shutil
import subprocess
import sys
from pathlib import Path

from notes_build.common import tex_env

ROOT = Path(__file__).resolve().parents[1]


def _has_tools(*names: str) -> bool:
    path = tex_env()["PATH"]
    return all(shutil.which(name, path=path) for name in names)


HAS_TEX = _has_tools("latexmk", "xelatex")  # PDF
HAS_TIKZ = _has_tools("xelatex", "dvisvgm")  # figures of the site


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


BANK = r"""
ticket:
  - kind: proof
    title: Теорема с доказательством
    points: 2 балла
    count: 1
    proofs: true
  - kind: definition
    title: Вопрос на формулировку
    count: 2
questions:
  - id: assoc
    kind: proof
    topic: product
    text: Ассоциативность умножения матриц $(AB)C = A(BC)$; см. [-@thm:lec01:assoc].
    refs: [thm:lec01:assoc, rem:colloq1:order]
  - id: assoc-proof
    kind: proof
    topic: product
    text: Ассоциативность еще раз.
    refs: [thm:lec01:assoc]
  - id: matrix
    kind: definition
    topic: product
    text: Что такое матрица?
    refs: [def:lec01:matrix]
  - id: elem
    kind: definition
    topic: product
    text: Элементарное преобразование.
    answer: >-
      Свое: $\lambda \ne 0$, как в @rem:colloq1:order.
    refs: [def:lec02:elem, prob:colloq1:square]
"""

GENERATOR = """
# Генератор вариантов {#sec:NAME:generator}

```{=latex}
Генератор~--- на сайте: \\url{https://hse.nalinor.dev/algebra/NAME}.
```
"""

QUESTIONS = """
# Теория {#sec:NAME:theory}

## Теоремы {#sec:NAME:all-proof}

## Формулировки {#sec:NAME:all-definition}
"""

MATERIALS = """
# Материалы

## Ассоциативность умножения {#sec:NAME:assoc}

::: {.theorem ref="thm:lec01:assoc"}
$(AB)C = A(BC)$.
:::

::: {.remark #rem:NAME:proof-assoc title="доказательство"}
Элементы обеих частей равны одной и той же двойной сумме.
:::
"""


def make_colloq(demo: Path, name: str = "colloq1") -> Path:
    """A page of the current scheme with its bank, made from the archived kr1.md."""
    src = (demo / "prep" / "algebra" / "kr1.md").read_text(encoding="utf-8")
    for part in (
        ":kr1:",
        "archived: true\n",
        "# О контрольной\n",
        "Подготовка к КР-1",
        "work: КР-1 }",
        "\n# Задачи\n",
    ):
        assert part in src, f"kr1.md of the demo has no {part!r} to replace"
    text = (
        src.replace(":kr1:", f":{name}:")
        .replace("archived: true\n", "pdf: false\n")
        .replace("# О контрольной", "# О коллоквиуме")
        .replace("Подготовка к КР-1", "Подготовка к коллоквиуму 1")
        .replace(
            "work: КР-1 }",
            "work: Коллоквиум 1 }\nhighlight_from: 2026-11-16",
        )
        .replace("\n# Задачи\n", (GENERATOR + QUESTIONS + MATERIALS).replace("NAME", name))
    )
    head, about, rest = text.partition("# О коллоквиуме\n")
    facts, generator, rest = rest.partition("# Генератор вариантов")
    text = f"{head}{generator}{rest.rstrip()}\n\n{about}{facts.rstrip()}\n"  # the facts of the event close the page
    dst = demo / "prep" / "algebra" / f"{name}.md"
    dst.write_text(text, encoding="utf-8")
    dst.with_name(f"{name}-bank.yaml").write_text(BANK.replace(":colloq1:", f":{name}:"), encoding="utf-8")
    return dst
