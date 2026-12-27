import os
import re
import subprocess
from pathlib import Path

import pytest
import yaml

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"


def workflow(name: str) -> dict:
    return yaml.load((WORKFLOWS / name).read_text(), Loader=yaml.BaseLoader)


def test_pages_reports_on_the_push_and_indexes_only_published_content():
    pages = workflow("pages.yml")
    assert pages["on"]["push"] == {"branches": ["main"]}
    assert "workflow_run" not in pages["on"]
    assert "workflow_dispatch" in pages["on"]
    assert pages["jobs"]["deploy"]["concurrency"] == workflow("verify-frontend-deploy.yml")["concurrency"]
    index = workflow("chat-index.yml")
    trigger = index["on"]["workflow_run"]
    assert trigger == {"workflows": [pages["name"]], "types": ["completed"], "branches": ["main"]}
    assert "success" in index["jobs"]["chat-index"]["if"]
    assert "head_repository.full_name" in index["jobs"]["chat-index"]["if"]
    assert "--workflow pages.yml" in index["jobs"]["chat-index"]["steps"][0]["run"]


def test_pr_and_production_require_the_same_notes_checks():
    notes = workflow("notes.yml")
    assert list(notes["on"]) == ["workflow_call"]
    assert set(notes["jobs"]) == {"build", "lint"}
    checks = [step.get("run", "") for step in notes["jobs"]["lint"]["steps"]]
    assert any("pytest" in run for run in checks)
    assert any("pipeline/lint.py" in run for run in checks)
    for name, consumer in (("pr-preview.yml", "preview"), ("pages.yml", "build")):
        jobs = workflow(name)["jobs"]
        assert jobs["notes"]["uses"] == "./.github/workflows/notes.yml"
        assert jobs[consumer]["needs"] == "notes"
        for step in jobs[consumer]["steps"]:
            if step.get("uses", "").startswith("actions/download-artifact@"):
                assert "run-id" not in step["with"]


def test_pr_checks_the_same_package_proof_as_pages():
    check = workflow("web.yml")["jobs"]["package-proof"]
    assert "pull_request" in check["if"]
    assert set(check["permissions"].values()) == {"read"}
    for job in (check, workflow("pages.yml")["jobs"]["build"]):
        assert any("web/scripts/integrity/install-package.ts" in step.get("run", "") for step in job["steps"])


def test_pdfs_are_shared_as_artifacts_without_a_rolling_release():
    notes = workflow("notes.yml")
    assert "release" not in notes["jobs"]
    assert notes["permissions"]["contents"] == "read"
    for job, action in (
        (notes["jobs"]["build"], "actions/upload-artifact@"),
        (workflow("pr-preview.yml")["jobs"]["preview"], "actions/download-artifact@"),
        (workflow("pages.yml")["jobs"]["build"], "actions/download-artifact@"),
    ):
        assert any(
            step.get("uses", "").startswith(action) and step.get("with", {}).get("name") == "pdf"
            for step in job["steps"]
        )


def test_notes_run_once_per_pull_request_push():
    on = workflow("pr-preview.yml")["on"]
    # A branch push with an open PR would otherwise start a second, identical run.
    assert "push" not in on
    assert "pull_request" in on


def test_verification_triggers_backend_checks_without_deploy_or_issue_writes():
    name = "verify-frontend-deploy.yml"
    triggers = workflow("backend.yml")["on"]
    path = f".github/workflows/{name}"
    assert path in triggers["pull_request"]["paths"]
    assert path not in triggers["push"]["paths"]
    config = workflow(name)
    for scope in (config, *config["jobs"].values()):
        permissions = scope.get("permissions", {})
        assert permissions != "write-all"
        if isinstance(permissions, dict):
            assert permissions.get("issues") != "write"
    assert "gh issue" not in (WORKFLOWS / name).read_text()


def test_production_d1_writers_wait_in_the_same_queue():
    index = workflow("chat-index.yml")["jobs"]["chat-index"]
    deploy = workflow("backend.yml")["jobs"]["deploy"]
    for job in (index, deploy):
        assert job["concurrency"] == {
            "group": "cloudflare-d1",
            "queue": "max",
            "cancel-in-progress": "false",
        }


def test_web_jobs_report_their_own_results():
    jobs = workflow("web.yml")["jobs"]
    assert set(jobs) == {"changes", "checks", "package-proof", "e2e", "contests-e2e"}
    for name in ("checks", "package-proof", "e2e", "contests-e2e"):
        job = jobs[name]
        assert job["needs"] == "changes"
        condition = "needs.changes.outputs.web == 'true'"
        if name == "package-proof":
            condition = f"github.event_name == 'pull_request' && {condition}"
        assert job["if"] == condition
        assert job.get("continue-on-error", "false") == "false"


def test_browser_e2e_runs_every_project_in_shards():
    jobs = workflow("web.yml")["jobs"]
    commands = {name: " ".join(step.get("run", "") for step in job["steps"]) for name, job in jobs.items()}
    matrix = jobs["e2e"]["strategy"]["matrix"]
    browsers = (WORKFLOWS.parents[1] / "web/tests/e2e/support/browsers.ts").read_text()
    assert set(matrix["browser"]) == set(re.findall(r'\bname: "(\w+)"', browsers))
    assert (
        f"--project=${{{{ matrix.browser }}}} --shard=${{{{ matrix.shard }}}}/{len(matrix['shard'])}"
        in commands["e2e"]
    )
    assert f"/{len(matrix['shard'])})" in jobs["e2e"]["name"]
    assert "--project=node" in commands["checks"]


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
        ("verify.ts", False),
        ("web/scripts/integrity/verify.ts", True),
        ("web/tests/scripts/integrity/verify-cli.test.ts", True),
        ("content/legal/title-format.json", True),
        (".github/workflows/web.yml", True),
        (".github/actions/setup-playwright/action.yml", True),
        ("content/notes/algebra/14_dec09.md", False),
        ("content/notes/algebra/лекция.md", False),
        ("content/legal/manifest.yaml", False),
        ("pipeline/build.py", False),
        (".github/workflows/pr-preview.yml", False),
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
