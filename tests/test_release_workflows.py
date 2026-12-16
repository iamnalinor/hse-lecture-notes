import subprocess
from pathlib import Path

import pytest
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


REQUIRED_WEB_CHECKS = {
    "Lint, tests, build": ("checks-result", "checks"),
    "Browser E2E": ("e2e-result", "e2e"),
}


def run_result_step(step: dict, **env: str) -> int:
    return subprocess.run(
        ["bash", "-e", "-c", step["run"]], env=env, capture_output=True, check=False
    ).returncode


def test_required_web_checks_are_result_jobs_that_always_report():
    web = workflow("web.yml")
    jobs = web["jobs"]
    # A path filter on pull_request would leave the required checks pending on notes-only PRs.
    assert "paths" not in (web["on"]["pull_request"] or {})
    for name, (result_id, heavy_id) in REQUIRED_WEB_CHECKS.items():
        assert [job_id for job_id, job in jobs.items() if job.get("name") == name] == [result_id]
        result = jobs[result_id]
        assert set(result["needs"]) == {"changes", heavy_id}
        assert result["if"] == "always()"
        assert jobs[heavy_id]["if"] == "needs.changes.outputs.web == 'true'"
        (step,) = result["steps"]
        assert step["env"] == {
            "CHANGES": "${{ needs.changes.result }}",
            "WEB": "${{ needs.changes.outputs.web }}",
            "RESULT": f"${{{{ needs.{heavy_id}.result }}}}",
        }


@pytest.mark.parametrize("check", sorted(REQUIRED_WEB_CHECKS))
@pytest.mark.parametrize(
    ("changes", "web", "result", "passes"),
    [
        ("success", "true", "success", True),
        ("success", "true", "failure", False),
        ("success", "true", "cancelled", False),
        ("success", "true", "skipped", False),
        ("success", "false", "skipped", True),  # confirmed: nothing for the web changed
        ("failure", "", "skipped", False),
        ("cancelled", "", "skipped", False),
        ("success", "", "skipped", False),  # detection passed but gave no answer
    ],
)
def test_required_web_check_result(check: str, changes: str, web: str, result: str, passes: bool):
    (step,) = workflow("web.yml")["jobs"][REQUIRED_WEB_CHECKS[check][0]]["steps"]
    code = run_result_step(step, CHANGES=changes, WEB=web, RESULT=result)
    assert (code == 0) == passes


def test_browser_e2e_runs_in_shards():
    steps = workflow("web.yml")["jobs"]["e2e"]["steps"]
    assert "--shard=" in " ".join(step.get("run", "") for step in steps)


@pytest.mark.parametrize(
    ("path", "web"),
    [
        ("web/src/main.tsx", True),
        ("web/tests/e2e/chat.spec.ts", True),
        ("backend/src/index.ts", True),
        ("scripts/verify.ts", True),
        ("scripts/frontend-integrity/check.ts", True),
        (".github/workflows/web.yml", True),
        (".github/actions/setup-playwright/action.yml", True),
        ("notes/algebra/14_dec09.md", False),
        ("scripts/build.py", False),
        (".github/workflows/build.yml", False),
    ],
)
def test_web_change_detection_paths(path: str, web: bool):
    (_, step) = workflow("web.yml")["jobs"]["changes"]["steps"]
    found = subprocess.run(
        ["grep", "-qE", step["env"]["WEB_PATHS"]], input=path + "\n", text=True, check=False
    )
    assert (found.returncode == 0) == web
