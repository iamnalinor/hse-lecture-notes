import os
import shutil
import subprocess
from pathlib import Path

import pytest

from render_pages import parse_pages

ROOT = Path(__file__).resolve().parents[1]


def stub(directory, name, body):
    path = directory / name
    path.write_text("#!/bin/bash\n" + body + "\n")
    path.chmod(0o755)


def run(directory, script, *args, **env):
    return subprocess.run(
        ["bash", str(script), *args],
        cwd=directory,
        env={**os.environ, "PATH": f"{directory}:/usr/bin:/bin", **env},
        capture_output=True,
        text=True,
        check=False,
    )


@pytest.mark.parametrize("known", [True, False])
def test_setup_preserves_files_on_failure(tmp_path, known):
    dest = tmp_path / "tex"
    dest.mkdir()
    (dest / "keep").touch()
    if known:
        (dest / "tlpkg").mkdir()
        (dest / "tlpkg/texlive.tlpdb").touch()
        (dest / "texmf-dist").mkdir()
    stub(tmp_path, "curl", "touch downloaded")
    stub(tmp_path, "tar", 'mkdir -p "$4/.TinyTeX/bin/x86_64-linux"')
    stub(tmp_path, "tlmgr", "exit 1")
    result = run(tmp_path, ROOT / "pipeline/setup.sh", TINYTEX_DIR=str(dest))
    assert result.returncode and (dest / "keep").exists()
    assert (tmp_path / "downloaded").exists() == known


@pytest.mark.parametrize("script", ["fetch-sources.sh", "fetch-skills.sh"])
def test_failed_fetch(tmp_path, script):
    target = tmp_path / "pipeline" / script
    target.parent.mkdir()
    shutil.copy(ROOT / "pipeline" / script, target)
    (tmp_path / "sources/common/vasyukov1/.git").mkdir(parents=True)
    stub(tmp_path, "git", 'case " $* " in *" pull "*|*" fetch "*) exit 1;; esac')
    result = run(tmp_path, target)
    assert result.returncode and "ERROR" in result.stderr


@pytest.mark.parametrize(
    "line",
    [
        "abc human@example.test",
        "abc 41898282+github-actions[bot]@users.noreply.github.com human@example.test",
        "abc human@example.test 41898282+github-actions[bot]@users.noreply.github.com",
    ],
)
def test_a_commit_of_anyone_but_the_sync_stops_it(tmp_path, line):
    stub(tmp_path, "gh", f'if [[ $1 == api ]]; then echo "{line}"; fi')
    stub(tmp_path, "git", "if [[ $1 == ls-remote ]]; then echo abc; else touch modified; fi")
    script = ROOT / ".github/scripts/publish-legal-sync.sh"
    result = run(tmp_path, script, "report.md", "failed.txt", GITHUB_REPOSITORY="test/repo")
    assert result.returncode and "abc" in result.stdout and not (tmp_path / "modified").exists()


def test_a_symlink_is_refused_with_any_number_of_trailing_slashes(tmp_path):
    real = tmp_path / "real"
    real.mkdir()
    link = tmp_path / "tex"
    link.symlink_to(real, target_is_directory=True)
    stub(tmp_path, "curl", "touch downloaded")
    result = run(tmp_path, ROOT / "pipeline/setup.sh", TINYTEX_DIR=f"{link}//")
    assert "Refusing to replace a symlink" in result.stderr
    assert not (tmp_path / "downloaded").exists()


def test_reversed_pages():
    with pytest.raises(ValueError):
        parse_pages("4-2", 5)


def test_unknown_directory_with_a_binary_is_not_an_installation(tmp_path):
    dest = tmp_path / "tex"
    binaries = dest / "bin/x86_64-linux"
    binaries.mkdir(parents=True)
    stub(binaries, "xelatex", "touch ran")
    stub(binaries, "tlmgr", "touch ran; exit 1")
    result = run(tmp_path, ROOT / "pipeline/setup.sh", TINYTEX_DIR=str(dest))
    assert result.returncode and not (tmp_path / "ran").exists()
