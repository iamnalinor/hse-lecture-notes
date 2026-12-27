import shutil
from pathlib import Path

import pytest

DEMO = Path(__file__).resolve().parent / "fixtures" / "demo"


@pytest.fixture()
def demo(tmp_path: Path) -> Path:
    dst = tmp_path / "demo"
    shutil.copytree(DEMO, dst)
    return dst


# No figures: the test must not need TeX.
FIRST_NOTE = """\
---
course: algebra
lecture: 1
date: 2026-09-03
title: Матрицы
---

# Теория

::: {.definition #def:lec01:matrix}
*Матрица* — таблица.
:::

::: {.theorem #thm:lec01:assoc}
$(AB)C = A(BC)$.
:::
"""


@pytest.fixture()
def demo_without_figures(demo: Path) -> Path:
    (demo / "notes" / "algebra" / "01_sep03_matrices.md").write_text(FIRST_NOTE, encoding="utf-8")
    shutil.rmtree(demo / "prep")
    return demo
