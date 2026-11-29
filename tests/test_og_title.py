import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "web/scripts/og"))

from title import fit_title, wrap_title


def width(text: str, _size: int) -> float:
    return len(text)


def test_title_uses_one_ellipsis_at_a_word_boundary():
    text = "Alpha Beta. Gamma Zeta. Delta Zeta. Alpha Zeta. Epsilon Theta."
    assert fit_title(text, 11, 54, width) == (
        54,
        ["Alpha Beta.", "Gamma Zeta.", "Delta Zeta.", "Alpha Zeta…"],
    )


def test_title_keeps_a_short_preposition_with_the_next_word():
    assert fit_title("Пределы в точке", 10, 54, width)[1] == ["Пределы", "в\u00a0точке"]


def test_title_breaks_after_a_dash_in_a_compound_name():
    assert fit_title("Кронекера–Капелли", 11, 54, width)[1] == ["Кронекера–", "Капелли"]


def test_title_balances_the_lines_without_adding_a_line():
    assert fit_title("alpha beta gamma delta", 16, 54, width)[1] == ["alpha beta", "gamma delta"]


def test_title_keeps_a_long_identifier():
    text = "an ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    assert "".join(fit_title(text, 10, 54, width)[1]).replace(" ", "") == text.replace(" ", "")


def test_title_never_starts_a_line_with_a_space():
    text = "ABCDEFGHIJKLMNOPQRST cdefghijk"
    for lines in (fit_title(text, 10, 54, width)[1], wrap_title(text, 10, len)):
        assert all(line == line.lstrip() for line in lines)
