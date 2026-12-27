import shutil
from pathlib import Path

import pytest

import check_c_cpp

needs_c = pytest.mark.skipif(not shutil.which("gcc"), reason="gcc is not installed")
needs_cpp = pytest.mark.skipif(not shutil.which("g++"), reason="g++ is not installed")

PROGRAM = '#include <stdio.h>\n\nint main(void)\n{\n    printf("%d\\n", 42);\n    return 0;\n}\n'

CPP_PROGRAM = "#include <iostream>\n\nint main() {\n    std::cout << 42 << std::endl;\n}\n"


def note(tmp_path: Path, *blocks: tuple[str, str]) -> Path:
    """Write a note whose C blocks start after a two-line preamble."""
    parts = ["# Теория", ""]
    for info, code in blocks:
        parts += [f"```{info}", code.rstrip("\n"), "```", ""]
    path = tmp_path / "note.md"
    path.write_text("\n".join(parts), encoding="utf-8")
    return path


@needs_c
def test_complete_program_compiles(tmp_path: Path):
    res = check_c_cpp.check([note(tmp_path, ("c", PROGRAM))])
    assert res.errors == []
    assert (res.checked, res.wrapped, res.skipped) == (1, 0, 0)


@needs_c
def test_broken_block_is_reported_with_the_note_line(tmp_path: Path):
    broken = PROGRAM.replace("return 0;", "return 0")
    path = note(tmp_path, ("c", PROGRAM), ("c", broken))
    res = check_c_cpp.check([path])
    assert len(res.errors) == 1
    # The second fence is on line 13, so the sixth code line ("return 0") is line 19 of the note.
    assert res.errors[0].startswith(f"{path}:13: ERROR:"), res.errors
    assert f"{path}:19:" in res.errors[0]


@needs_c
def test_warning_fails_unless_marked(tmp_path: Path):
    code = "int f(void)\n{\n    int unused;\n    return 0;\n}\n"
    assert check_c_cpp.check([note(tmp_path, ("c", code))]).errors
    res = check_c_cpp.check([note(tmp_path, ('{.c warns="нарочно"}', code))])
    assert res.errors == []


@needs_c
def test_stale_warns_mark_is_an_error(tmp_path: Path):
    path = note(tmp_path, ('{.c warns="нарочно"}', PROGRAM))
    res = check_c_cpp.check([path])
    assert len(res.errors) == 1
    assert res.errors[0].startswith(f"{path}:3: ERROR:"), res.errors


@needs_c
def test_gnu_extensions_are_not_c17(tmp_path: Path):
    code = "int x = 0b101;\n"
    assert check_c_cpp.check([note(tmp_path, ("c", code))]).errors
    assert check_c_cpp.check([note(tmp_path, ('{.c std="c23"}', code))]).errors == []


def test_nocompile_block_is_skipped(tmp_path: Path):
    res = check_c_cpp.check([note(tmp_path, ('{.c nocompile="схема оператора"}', "for (выражение) ;\n"))])
    assert res.errors == []
    assert (res.checked, res.skipped) == (0, 1)


@pytest.mark.parametrize(
    "info",
    ['{.c nocompile=""}', '{.c fragment="body"}', '{.c std="c99"}', '{.c nocompile="x" fragment="main"}'],
)
def test_bad_marker_is_an_error(tmp_path: Path, info: str):
    res = check_c_cpp.check([note(tmp_path, (info, "int x;\n"))])
    assert len(res.errors) == 1
    assert ":3: ERROR:" in res.errors[0]


@needs_c
def test_statement_fragment_is_wrapped_in_main(tmp_path: Path):
    code = 'int i = 5;\nint j = i++;\nprintf("%d\\n", i);\n'
    assert check_c_cpp.check([note(tmp_path, ("c", code))]).errors
    res = check_c_cpp.check([note(tmp_path, ('{.c fragment="main"}', code))])
    assert res.errors == []
    assert (res.checked, res.wrapped) == (1, 1)


@needs_c
def test_wrapped_fragment_reports_the_note_line(tmp_path: Path):
    path = note(tmp_path, ('{.c fragment="main"}', "int i = 0;\ni = j;\n"))
    res = check_c_cpp.check([path])
    assert len(res.errors) == 1
    assert f"{path}:5:" in res.errors[0]


@needs_c
def test_declaration_fragment_gets_headers(tmp_path: Path):
    code = "static size_t len(const char *s)\n{\n    return strlen(s);\n}\n"
    assert check_c_cpp.check([note(tmp_path, ("c", code))]).errors
    assert check_c_cpp.check([note(tmp_path, ('{.c fragment="headers"}', code))]).errors == []


def test_other_languages_are_ignored(tmp_path: Path):
    res = check_c_cpp.check([note(tmp_path, ("python", "print(1)\n"), ("{=latex}", "\\relax\n"))])
    assert (res.errors, res.checked, res.skipped) == ([], 0, 0)


def test_missing_gcc_is_a_clear_error(tmp_path: Path, capsys: pytest.CaptureFixture[str]):
    code = check_c_cpp.main([str(note(tmp_path, ("c", PROGRAM))), "--gcc", "no-such-gcc-binary"])
    assert code == 2
    assert "no-such-gcc-binary" in capsys.readouterr().out


@needs_c
def test_main_prints_counts(tmp_path: Path, capsys: pytest.CaptureFixture[str]):
    path = note(tmp_path, ("c", PROGRAM), ('{.c nocompile="схема"}', "x"))
    assert check_c_cpp.main([str(path)]) == 0
    assert "1 checked" in capsys.readouterr().out


@needs_cpp
def test_cpp_program_compiles_as_cpp20(tmp_path: Path):
    cpp20 = (
        "#include <compare>\n\nstruct P {\n    int x;\n    auto operator<=>(const P&) const = default;\n};\n"
    )
    res = check_c_cpp.check([note(tmp_path, ("cpp", CPP_PROGRAM), ("cpp", cpp20))])
    assert (res.errors, res.checked) == ([], 2)


@needs_cpp
def test_broken_cpp_block_is_reported_with_the_note_line(tmp_path: Path):
    path = note(tmp_path, ("cpp", CPP_PROGRAM.replace("42", "missing")))
    res = check_c_cpp.check([path])
    assert len(res.errors) == 1
    assert res.errors[0].startswith(f"{path}:3: ERROR: C++ block")
    assert f"{path}:7:" in res.errors[0]


@needs_cpp
def test_cpp_fragments_are_wrapped(tmp_path: Path):
    declaration = "std::size_t length(const std::string& s) {\n    return s.size();\n}\n"
    statements = 'std::vector<int> v{1, 2};\nstd::cout << v.size() << "\\n";\n'
    path = note(tmp_path, ('{.cpp fragment="headers"}', declaration), ('{.cpp fragment="main"}', statements))
    res = check_c_cpp.check([path])
    assert (res.errors, res.checked, res.wrapped) == ([], 2, 2)


@needs_cpp
def test_cpp23_needs_its_mark(tmp_path: Path):
    code = "int f(int x) {\n    if consteval {\n        return 0;\n    }\n    return x;\n}\n"
    assert check_c_cpp.check([note(tmp_path, ("cpp", code))]).errors
    assert check_c_cpp.check([note(tmp_path, ('{.cpp std="c++23"}', code))]).errors == []


@pytest.mark.parametrize("info", ['{.cpp std="c23"}', '{.c std="c++23"}'])
def test_standard_of_the_other_language_is_an_error(tmp_path: Path, info: str):
    res = check_c_cpp.check([note(tmp_path, (info, "int x;\n"))])
    assert len(res.errors) == 1
    assert "unknown std" in res.errors[0]


def test_missing_gxx_is_a_clear_error(tmp_path: Path, capsys: pytest.CaptureFixture[str]):
    code = check_c_cpp.main([str(note(tmp_path, ("cpp", CPP_PROGRAM))), "--gxx", "no-such-gxx-binary"])
    assert code == 2
    assert "no-such-gxx-binary" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("block", "option"),
    [
        pytest.param(("c", PROGRAM), "--gxx", marks=needs_c),
        pytest.param(("cpp", CPP_PROGRAM), "--gcc", marks=needs_cpp),
    ],
)
def test_compiler_of_an_absent_language_is_not_needed(tmp_path: Path, block: tuple[str, str], option: str):
    assert check_c_cpp.main([str(note(tmp_path, block)), option, "no-such-binary"]) == 0


@pytest.mark.parametrize("trailing", ["", "  ", "\t"])
def test_quoted_and_nested_code(tmp_path, trailing):
    path = tmp_path / "note.md"
    path.write_text(
        f"> ```c\n> int x;{trailing}\n> ```\n\n- list\n\n    ```cpp\n    int y;{trailing}\n    ```\n"
    )
    assert [b.line for b in check_c_cpp.code_blocks(path)] == [1, 7]


def test_warning_diagnostics_use_the_c_locale(tmp_path, monkeypatch):
    monkeypatch.setenv("LC_ALL", "POSIX")
    compiler = tmp_path / "compiler"
    compiler.write_text('#!/bin/sh\n[ "$LC_ALL" = C ] && echo "warning: example" >&2\nexit 0\n')
    compiler.chmod(0o755)
    path = note(tmp_path, ('{.c warns="example"}', "int x;"))
    assert not check_c_cpp.check([path], gcc=str(compiler)).errors
