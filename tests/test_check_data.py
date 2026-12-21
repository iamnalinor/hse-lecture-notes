import subprocess
import sys
from pathlib import Path

from schemas import registry


def run_check(*paths: str):
    return subprocess.run(
        [sys.executable, "pipeline/check_data.py", *paths],
        cwd=registry.ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def test_check_selected():
    result = run_check("backend/policy.json", "content/pud/algebra.yaml")
    assert result.returncode == 0, result.stderr


def test_report_all_bad_paths():
    result = run_check("content/pud/missing.yaml", "unknown.json")
    assert result.returncode == 1
    assert "missing.yaml" in result.stderr
    assert "unknown.json" in result.stderr
    assert "Traceback" not in result.stderr


def test_invalid_data(tmp_path: Path):
    path = tmp_path / "courses.json"
    path.write_text('{"program": true}')
    assert any("program:" in error for error in registry.errors(path, "courses"))
    path.write_text('{"program": "a", "program": "b"}')
    assert registry.errors(path, "courses") == ["duplicate JSON key 'program'"]
    path.write_text('{"weekday": NaN}')
    assert registry.errors(path, "courses") == ["invalid JSON number NaN"]
    path.write_text("program: true")
    assert registry.errors(path, "courses")


def test_yaml_header(tmp_path: Path):
    path = tmp_path / "pud.yaml"
    path.write_text("{}")
    assert any("yaml-language-server" in error for error in registry.errors(path, "pud"))
