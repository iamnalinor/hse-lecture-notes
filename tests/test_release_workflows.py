from pathlib import Path

import yaml

WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"


def workflow(name: str) -> dict:
    return yaml.load((WORKFLOWS / name).read_text(), Loader=yaml.BaseLoader)


def test_publishing_and_indexing_can_finish_independently():
    notes = workflow("build.yml")
    pages = workflow("pages.yml")
    index = workflow("chat-index.yml")
    for consumer in (pages, index):
        trigger = consumer["on"]["workflow_run"]
        assert trigger["workflows"] == [notes["name"]]
        assert trigger["types"] == ["completed"]
        assert trigger["branches"] == ["main"]
    assert "chat-index" not in notes["jobs"]
    assert "success" in index["jobs"]["chat-index"]["if"]
    assert "head_repository.full_name" in index["jobs"]["chat-index"]["if"]


def test_notes_are_published_only_after_the_tests_pass():
    jobs = workflow("build.yml")["jobs"]
    # Tests run in their own job, next to the build, so nothing that publishes may skip them.
    assert not any("pytest" in step.get("run", "") for step in jobs["build"]["steps"])
    assert any("pytest" in step.get("run", "") for step in jobs["test"]["steps"])
    for publisher in ("release", "preview"):
        assert {"build", "test"} <= set(jobs[publisher]["needs"])
    assert "refs/heads/main" in jobs["release"]["if"]


def test_production_d1_writers_wait_in_the_same_queue():
    index = workflow("chat-index.yml")["jobs"]["chat-index"]
    deploy = workflow("backend.yml")["jobs"]["deploy"]
    for job in (index, deploy):
        assert job["concurrency"] == {
            "group": "cloudflare-d1",
            "queue": "max",
            "cancel-in-progress": "false",
        }
