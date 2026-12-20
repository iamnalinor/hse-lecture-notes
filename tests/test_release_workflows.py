import os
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
    assert {"build", "lint"} <= set(jobs["preview"]["needs"])
    assert "github.event.workflow_run.conclusion == 'success'" in workflow("pages.yml")["jobs"]["build"]["if"]


def test_pdfs_are_shared_as_artifacts_without_a_rolling_release():
    notes = workflow("build.yml")
    assert "release" not in notes["jobs"]
    assert notes["permissions"]["contents"] == "read"
    for job, action in (
        (notes["jobs"]["build"], "actions/upload-artifact@"),
        (notes["jobs"]["preview"], "actions/download-artifact@"),
        (workflow("pages.yml")["jobs"]["build"], "actions/download-artifact@"),
    ):
        assert any(
            step.get("uses", "").startswith(action) and step.get("with", {}).get("name") == "pdf"
            for step in job["steps"]
        )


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


def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True, check=True).stdout.strip()


def detect_web_changes(repo: Path, base: str, head: str) -> tuple[int, str]:
    """Run the `changes` step of web.yml in repo; return its exit code and GITHUB_OUTPUT."""
    (_, step) = workflow("web.yml")["jobs"]["changes"]["steps"]
    output = repo.parent / "github-output"
    output.write_text("")
    env = {
        "PATH": os.environ["PATH"],
        "HOME": str(repo.parent),
        "EVENT": "pull_request",
        "BASE": base,
        "HEAD": head,
        "WEB_PATHS": step["env"]["WEB_PATHS"],
        "GITHUB_OUTPUT": str(output),
    }
    res = subprocess.run(
        ["bash", "-e", "-c", step["run"]], cwd=repo, env=env, capture_output=True, check=False
    )
    return res.returncode, output.read_text()


@pytest.fixture()
def repo(tmp_path: Path) -> Path:
    repo = tmp_path / "repo"
    repo.mkdir()
    git(repo, "init", "-q", "-b", "main")
    git(repo, "config", "user.email", "ci@example.test")
    git(repo, "config", "user.name", "CI")
    (repo / "README.md").write_text("base\n")
    git(repo, "add", ".")
    git(repo, "commit", "-q", "-m", "base")
    return repo


@pytest.mark.parametrize(
    ("path", "web"),
    [
        ("web/src/main.tsx", True),
        ("web/src/тест.ts", True),  # git quotes non-ASCII paths unless -z
        ("web/tests/e2e/chat.spec.ts", True),
        ("backend/src/index.ts", True),
        ("scripts/verify.ts", True),
        ("scripts/frontend-integrity/check.ts", True),
        ("legal/title-format.json", True),
        (".github/workflows/web.yml", True),
        (".github/actions/setup-playwright/action.yml", True),
        ("notes/algebra/14_dec09.md", False),
        ("notes/algebra/лекция.md", False),
        ("legal/manifest.yaml", False),
        ("scripts/build.py", False),
        (".github/workflows/build.yml", False),
    ],
)
def test_web_change_detection(repo: Path, path: str, web: bool):
    base = git(repo, "rev-parse", "HEAD")
    git(repo, "switch", "-q", "-c", "pr")
    (repo / path).parent.mkdir(parents=True, exist_ok=True)
    (repo / path).write_text("change\n", encoding="utf-8")
    git(repo, "add", ".")
    git(repo, "commit", "-q", "-m", "change")

    code, output = detect_web_changes(repo, base, git(repo, "rev-parse", "HEAD"))

    assert code == 0
    assert output == f"web={str(web).lower()}\n"


def test_web_change_detection_fails_when_git_diff_fails(repo: Path):
    code, output = detect_web_changes(repo, "0" * 40, git(repo, "rev-parse", "HEAD"))
    assert code != 0
    assert output == ""
