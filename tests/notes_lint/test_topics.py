"""Lecture topics belong to the checked source tree."""

from pathlib import Path

import lint
from tests.support import lint as run_lint


def test_lint_reads_the_selected_course_topics_once(demo, monkeypatch, capsys):
    path = demo / "program" / "topics.yaml"
    path.write_text("algebra: [{id: local, title: Местная тема}]\n")
    reads = []
    read = Path.read_text

    def track(self, *args, **kwargs):
        if self.name == "topics.yaml":
            reads.append(self)
        return read(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", track)
    monkeypatch.setattr(lint.sys, "argv", ["lint.py", "--src", str(demo)])
    assert lint.main() == 1
    assert reads == [path]
    assert capsys.readouterr().out.count("from topics.yaml: local") == 2


def test_duplicate_topic_ids_name_both_entries(demo):
    path = demo / "program" / "topics.yaml"
    path.write_text("algebra: [{id: matrices, title: Одна}, {id: matrices, title: Другая}]\n")
    result = run_lint(demo)
    assert result.returncode == 1
    assert "matrices" in result.stdout
    assert "algebra[0]" in result.stdout and "algebra[1]" in result.stdout
