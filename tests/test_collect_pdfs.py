from pathlib import Path

import pytest

from collect_pdfs import collect


def test_collect_checks_targets_before_replacing_previous_copy(tmp_path: Path):
    src = tmp_path / "content"
    pdf = tmp_path / "pdf"
    dest = tmp_path / "public"
    dest.mkdir()
    (dest / "a_theory.pdf").write_bytes(b"old")
    (dest / "a_gone.pdf").write_bytes(b"stale")
    (src / "theory").mkdir(parents=True)
    (src / "theory/a.md").write_text("---\ncourse: a\n---\n")
    (src / "prep/a").mkdir(parents=True)
    (src / "prep/a/kr1.md").write_text("---\npdf: false\n---\n")
    with pytest.raises(FileNotFoundError):
        collect(src, pdf, dest)
    assert (dest / "a_theory.pdf").read_bytes() == b"old"
    (pdf / "a").mkdir(parents=True)
    (pdf / "a/theory.pdf").write_bytes(b"new")
    foreign = dest / "README.md"
    foreign.write_text("keep")
    with pytest.raises(ValueError, match=r"README\.md"):
        collect(src, pdf, dest)
    assert foreign.read_text() == "keep"
    assert (dest / "a_theory.pdf").read_bytes() == b"old"
    assert (dest / "a_gone.pdf").read_bytes() == b"stale"
    foreign.unlink()
    collect(src, pdf, dest)
    assert (dest / "a_theory.pdf").read_bytes() == b"new"
    assert not (dest / "a_gone.pdf").exists()


def test_rejects_flattened_collisions(tmp_path):
    for name in ("a-b", "a_b"):
        (tmp_path / "theory").mkdir(exist_ok=True)
        (tmp_path / "theory" / f"{name}.md").write_text("---\ncourse: a\n---\n")
        (tmp_path / name).mkdir()
        (tmp_path / name / "theory.pdf").write_bytes(b"pdf")
    with pytest.raises(ValueError, match="collision"):
        collect(tmp_path, tmp_path, tmp_path / "out")
