import shutil
from pathlib import Path

import pytest

import check_c

pytestmark = pytest.mark.skipif(shutil.which("gcc") is None, reason="gcc is not installed")

PROGRAM = '#include <stdio.h>\n\nint main(void)\n{\n    printf("%d\\n", 42);\n    return 0;\n}\n'


def note(tmp_path: Path, *blocks: tuple[str, str]) -> Path:
    """Write a note whose C blocks start after a two-line preamble."""
    parts = ["# Теория", ""]
    for info, code in blocks:
        parts += [f"```{info}", code.rstrip("\n"), "```", ""]
    path = tmp_path / "note.md"
    path.write_text("\n".join(parts), encoding="utf-8")
    return path


def test_complete_program_compiles(tmp_path: Path):
    res = check_c.check([note(tmp_path, ("c", PROGRAM))])
    assert res.errors == []
    assert (res.checked, res.wrapped, res.skipped) == (1, 0, 0)


def test_broken_block_is_reported_with_the_note_line(tmp_path: Path):
    broken = PROGRAM.replace("return 0;", "return 0")
    path = note(tmp_path, ("c", PROGRAM), ("c", broken))
    res = check_c.check([path])
    assert len(res.errors) == 1
    # The second fence is on line 13, so the sixth code line ("return 0") is line 19 of the note.
    assert res.errors[0].startswith(f"{path}:13: ERROR:"), res.errors
    assert f"{path}:19:" in res.errors[0]


def test_warning_fails_unless_marked(tmp_path: Path):
    code = "int f(void)\n{\n    int unused;\n    return 0;\n}\n"
    assert check_c.check([note(tmp_path, ("c", code))]).errors
    res = check_c.check([note(tmp_path, ('{.c warns="нарочно"}', code))])
    assert res.errors == []


def test_stale_warns_mark_is_an_error(tmp_path: Path):
    path = note(tmp_path, ('{.c warns="нарочно"}', PROGRAM))
    res = check_c.check([path])
    assert len(res.errors) == 1
    assert res.errors[0].startswith(f"{path}:3: ERROR:"), res.errors


def test_gnu_extensions_are_not_c17(tmp_path: Path):
    code = "int x = 0b101;\n"
    assert check_c.check([note(tmp_path, ("c", code))]).errors
    assert check_c.check([note(tmp_path, ('{.c std="c23"}', code))]).errors == []


def test_nocompile_block_is_skipped(tmp_path: Path):
    res = check_c.check([note(tmp_path, ('{.c nocompile="схема оператора"}', "for (выражение) ;\n"))])
    assert res.errors == []
    assert (res.checked, res.skipped) == (0, 1)


@pytest.mark.parametrize(
    "info",
    ['{.c nocompile=""}', '{.c fragment="body"}', '{.c std="c99"}', '{.c nocompile="x" fragment="main"}'],
)
def test_bad_marker_is_an_error(tmp_path: Path, info: str):
    res = check_c.check([note(tmp_path, (info, "int x;\n"))])
    assert len(res.errors) == 1
    assert ":3: ERROR:" in res.errors[0]


def test_statement_fragment_is_wrapped_in_main(tmp_path: Path):
    code = 'int i = 5;\nint j = i++;\nprintf("%d\\n", i);\n'
    assert check_c.check([note(tmp_path, ("c", code))]).errors
    res = check_c.check([note(tmp_path, ('{.c fragment="main"}', code))])
    assert res.errors == []
    assert (res.checked, res.wrapped) == (1, 1)


def test_wrapped_fragment_reports_the_note_line(tmp_path: Path):
    path = note(tmp_path, ('{.c fragment="main"}', "int i = 0;\ni = j;\n"))
    res = check_c.check([path])
    assert len(res.errors) == 1
    assert f"{path}:5:" in res.errors[0]


def test_declaration_fragment_gets_headers(tmp_path: Path):
    code = "static size_t len(const char *s)\n{\n    return strlen(s);\n}\n"
    assert check_c.check([note(tmp_path, ("c", code))]).errors
    assert check_c.check([note(tmp_path, ('{.c fragment="headers"}', code))]).errors == []


def test_other_languages_are_ignored(tmp_path: Path):
    res = check_c.check([note(tmp_path, ("python", "print(1)\n"), ("{=latex}", "\\relax\n"))])
    assert (res.errors, res.checked, res.skipped) == ([], 0, 0)


def test_missing_gcc_is_a_clear_error(tmp_path: Path, capsys: pytest.CaptureFixture[str]):
    code = check_c.main([str(note(tmp_path, ("c", PROGRAM))), "--gcc", "no-such-gcc-binary"])
    assert code == 2
    assert "no-such-gcc-binary" in capsys.readouterr().out


def test_main_prints_counts(tmp_path: Path, capsys: pytest.CaptureFixture[str]):
    path = note(tmp_path, ("c", PROGRAM), ('{.c nocompile="схема"}', "x"))
    assert check_c.main([str(path)]) == 0
    assert "1 checked" in capsys.readouterr().out
