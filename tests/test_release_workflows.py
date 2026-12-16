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


def test_notes_are_published_only_after_the_lint_and_tests_pass():
    jobs = workflow("build.yml")["jobs"]
    # Lint and tests run in one job next to the build, so nothing that publishes may skip it.
    assert not any("pytest" in step.get("run", "") for step in jobs["build"]["steps"])
    checks = [step.get("run", "") for step in jobs["lint"]["steps"]]
    assert any("pytest" in run for run in checks)
    assert any("scripts/lint.py" in run for run in checks)
    for publisher in ("release", "preview"):
        assert {"build", "lint"} <= set(jobs[publisher]["needs"])
    assert "refs/heads/main" in jobs["release"]["if"]


def test_notes_run_once_per_pull_request_push():
    on = workflow("build.yml")["on"]
    # A branch push with an open PR would otherwise start a second, identical run.
    assert on["push"] == {"branches": ["main"]}
    assert "pull_request" in on


def test_production_d1_writers_wait_in_the_same_queue():
    index = workflow("chat-index.yml")["jobs"]["chat-index"]
    deploy = workflow("backend.yml")["jobs"]["deploy"]
    for job in (index, deploy):
        assert job["concurrency"] == {
            "group": "cloudflare-d1",
            "queue": "max",
            "cancel-in-progress": "false",
        }


def test_browser_e2e_is_one_required_check_over_all_shards():
    jobs = workflow("web.yml")["jobs"]
    # Branch protection requires the exact name "Browser E2E"; shards must not take it.
    named = [job_id for job_id, job in jobs.items() if job.get("name") == "Browser E2E"]
    assert named == ["e2e-result"]
    result = jobs["e2e-result"]
    assert result["needs"] == "e2e"
    assert result["if"] == "always()"
    assert "success" in result["steps"][0]["run"]
    assert "--shard=" in " ".join(step.get("run", "") for step in jobs["e2e"]["steps"])
