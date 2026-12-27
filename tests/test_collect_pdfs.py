from pathlib import Path

import pytest

from collect_pdfs import collect


def test_collect_checks_targets_before_replacing_previous_copy(tmp_path: Path):
    src = tmp_path / "content"
    pdf = tmp_path / "pdf"
    dest = tmp_path / "public"
    dest.mkdir()

    (src / "theory").mkdir(parents=True)
    (src / "theory/a.md").write_text("---\ncourse: a\n---\n")
    (src / "prep/a").mkdir(parents=True)
    (src / "prep/a/kr1.md").write_text("---\npdf: false\n---\n")
    (pdf / "a").mkdir(parents=True)
    (pdf / "a/theory.pdf").write_bytes(b"old")
    (src / "prep/a/kr2.md").write_text("---\npdf: true\n---\n")
    (pdf / "a/kr2.pdf").write_bytes(b"stale")
    collect(src, pdf, dest)
    (src / "prep/a/kr2.md").unlink()
    (pdf / "a/theory.pdf").unlink()
    with pytest.raises(FileNotFoundError):
        collect(src, pdf, dest)
    assert (dest / "a_theory.pdf").read_bytes() == b"old"
    (pdf / "a/theory.pdf").write_bytes(b"new")
    foreign = dest / "README.md"
    foreign.write_text("keep")
    with pytest.raises(ValueError, match=r"README\.md"):
        collect(src, pdf, dest)
    assert foreign.read_text() == "keep"
    assert (dest / "a_theory.pdf").read_bytes() == b"old"
    assert (dest / "a_kr2.pdf").read_bytes() == b"stale"
    foreign.unlink()
    collect(src, pdf, dest)
    assert (dest / "a_theory.pdf").read_bytes() == b"new"
    assert not (dest / "a_kr2.pdf").exists()
    (dest / "a_theory.pdf").write_bytes(b"manual replacement")
    with pytest.raises(ValueError, match="a_theory"):
        collect(src, pdf, dest)
    assert (dest / "a_theory.pdf").read_bytes() == b"manual replacement"


def test_rejects_flattened_collisions(tmp_path):
    for name in ("a-b", "a_b"):
        (tmp_path / "theory").mkdir(exist_ok=True)
        (tmp_path / "theory" / f"{name}.md").write_text("---\ncourse: a\n---\n")
        (tmp_path / name).mkdir()
        (tmp_path / name / "theory.pdf").write_bytes(b"pdf")
    with pytest.raises(ValueError, match="collision"):
        collect(tmp_path, tmp_path, tmp_path / "out")


@pytest.mark.parametrize("filename", ["manual.pdf", "a_theory.pdf"])
def test_preserves_unowned_pdf(tmp_path, filename):
    (tmp_path / "theory").mkdir()
    (tmp_path / "theory/a.md").write_text("---\ncourse: a\n---\n")
    (tmp_path / "a").mkdir()
    (tmp_path / "a/theory.pdf").write_bytes(b"new")
    dest = tmp_path / "out"
    dest.mkdir()
    foreign = dest / filename
    foreign.write_bytes(b"private")
    with pytest.raises(ValueError, match=filename):
        collect(tmp_path, tmp_path, dest)
    assert list(dest.iterdir()) == [foreign]
    assert foreign.read_bytes() == b"private"
