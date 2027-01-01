import hashlib
import os
import re
import shutil
import subprocess
from fnmatch import fnmatchcase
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


def test_verification_uploads_the_report_before_saving_optional_validators():
    steps = workflow("verify-frontend-deploy.yml")["jobs"]["verify"]["steps"]
    upload = next(
        i for i, step in enumerate(steps) if step.get("uses", "").startswith("actions/upload-artifact@")
    )
    save = next(i for i, step in enumerate(steps) if step.get("uses", "").startswith("actions/cache/save@"))
    assert steps[upload]["if"] == "always()"
    assert upload < save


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
        ("content/legal/popatkus.md", True),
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


def test_skip_closed_preview():
    steps = workflow("pr-preview.yml")["jobs"]["preview"]["steps"]
    checkout = next(i for i, s in enumerate(steps) if s.get("uses", "").startswith("actions/checkout"))
    assert all(s.get("if") == "env.DEPLOY == 'true'" for s in steps[checkout:])


def test_required_inputs():
    notes = workflow("notes.yml")["jobs"]
    for s in notes["build"]["steps"]:
        if s.get("uses", "").startswith("actions/upload-artifact"):
            assert s["with"]["if-no-files-found"] == "error"
    assert any(s.get("uses") == "./.github/actions/setup-web" for s in notes["lint"]["steps"])
    for event in ("push", "pull_request"):
        assert "content/prep/**/*-bank.yaml" in workflow("backend.yml")["on"][event]["paths"]


def release_guard() -> dict:
    return next(
        s for s in workflow("backend.yml")["jobs"]["deploy"]["steps"] if "superseded" in s.get("name", "")
    )


def test_backend_replay(repo):
    """The deploy step, run against a repository whose main moved on after the release was checked out."""
    guard = release_guard()
    (repo / "backend").mkdir()
    worker = repo / "backend/api.ts"
    worker.write_text("v1")
    triggers = workflow("backend.yml")["on"]["push"]["paths"]
    bundled = {}
    for path in guard["env"]["BUNDLED"].split()[1:]:
        file = repo / path / "x.ts" if f"{path}/**" in triggers else repo / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("v1")
        bundled[path] = file
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "release")
    release = git(repo, "rev-parse", "HEAD")
    git(repo, "branch", "release")
    git(repo, "remote", "add", "origin", str(repo))
    cases = [
        (repo / "README.md", 0),
        (worker, 1),
        *[(file, 1) for file in bundled.values()],
        (repo / "web/x.ts", 0),
    ]
    for path, expected in cases:
        git(repo, "switch", "main")
        git(repo, "reset", "-q", "--hard", release)
        path.write_text("v2")
        git(repo, "add", ".")
        git(repo, "commit", "-qm", "update")
        git(repo, "switch", "release")
        run = subprocess.run(
            ["bash", "-ec", guard["run"]],
            cwd=repo,
            env={**os.environ, **guard["env"]},
            capture_output=True,
            text=True,
            check=False,
        )
        assert run.returncode == expected, run.stdout + run.stderr
    index = workflow("chat-index.yml")["jobs"]["chat-index"]
    assert all("init-db" not in s.get("run", "") for s in index["steps"])


IMPORT = re.compile(r'(?:from|import)\s*\(?\s*"(\.[^"]+)"')


def web_modules_bundled_by(worker: Path, web: Path) -> set[str]:
    """Files under `web` that the sources under `worker/src` import, directly or through each other."""
    web = web.resolve()
    seen: set[Path] = set()
    stack = [p for p in worker.rglob("*.ts") if "node_modules" not in p.parts]
    while stack:
        path = stack.pop().resolve()
        if path in seen:
            continue
        seen.add(path)
        for name in IMPORT.findall(path.read_text(encoding="utf-8")):
            target = (path.parent / name).resolve()
            candidates = [target, target.with_suffix(".ts"), target.with_suffix(".tsx"), target / "index.ts"]
            stack.append(next((c for c in candidates if c.is_file()), target))
    return {p.relative_to(web.parent).as_posix() for p in seen if web in p.parents}


@pytest.mark.parametrize("event", ["push", "pull_request"])
def test_the_release_guard_sees_everything_the_worker_bundles(event: str):
    """A module the Worker takes from web/ is compared by the guard and starts a newer run when it changes."""
    config = workflow("backend.yml")
    triggers = config["on"][event]["paths"]
    bundled = release_guard()["env"]["BUNDLED"].split()
    assert bundled[0] == "backend"
    for path in bundled:
        assert path in triggers or f"{path}/**" in triggers, path
    for module in sorted(
        web_modules_bundled_by(WORKFLOWS.parents[1] / "backend/src", WORKFLOWS.parents[1] / "web")
    ):
        assert any(module == path or module.startswith(f"{path}/") for path in bundled), module
        assert any(fnmatchcase(module, pattern) for pattern in triggers), module


@pytest.mark.parametrize("mode", ["delete", "move"])
def test_change_leaving_web(repo, mode):
    (repo / "web").mkdir()
    git(repo, "mv", "README.md", "web/file")
    git(repo, "commit", "-qm", "web")
    base = git(repo, "rev-parse", "HEAD")
    if mode == "delete":
        git(repo, "rm", "web/file")
    else:
        git(repo, "mv", "web/file", "outside")
    git(repo, "commit", "-qm", "change")
    assert detect_web_changes(repo, base, "HEAD") == (0, "web=true\n")


@pytest.mark.parametrize("mode", ["404", "bad", "old", "stale-courses", "ok"])
def test_pages_waits_for_release(tmp_path, mode):
    steps = workflow("pages.yml")["jobs"]["deploy"]["steps"]
    smoke = next(s["run"] for s in steps if s.get("name") == "Smoke test")
    check = smoke[smoke.index("fetch_json()") : smoke.index('curl --fail --silent "${URL}" |')]
    for name, body in [
        ("sleep", "exit 0"),
        (
            "curl",
            """echo 200
        case "$*" in
        *courses.json*) [[ $MODE != 404 ]] || exit 22
          if [[ $MODE == stale-courses ]]; then echo '{"config":{},"lectures":{"old":[]}}'; exit; fi
          [[ $MODE == bad ]] && echo html || echo '{"config":{},"lectures":{}}';;
        *build-info.json*) echo '{"sourceSha":"abc","run":42,"attempt":1}';;
        *) exit 1;;
    esac > "$5"
""",
        ),
    ]:
        path = tmp_path / name
        path.write_text("#!/bin/bash\n" + body + "\n")
        path.chmod(0o755)
    env = {
        **os.environ,
        "PATH": f"{tmp_path}:{os.environ['PATH']}",
        "MODE": mode,
        "RUNNER_TEMP": str(tmp_path),
        "COURSES_SHA": hashlib.sha256(b'{"config":{},"lectures":{}}\n').hexdigest(),
        "GITHUB_SHA": "old" if mode == "old" else "abc",
        "GITHUB_RUN_ID": "42",
        "GITHUB_RUN_ATTEMPT": "1",
    }
    assert (
        subprocess.run(["bash", "-eo", "pipefail", "-c", check], env=env, check=False).returncode == 0
    ) == (mode == "ok")


@pytest.mark.parametrize("applied", [True, False])
def test_index_requires_all_migrations(tmp_path, applied):
    steps = workflow("chat-index.yml")["jobs"]["chat-index"]["steps"]
    command = next(s["run"] for s in steps if "d1_migrations" in s.get("run", ""))
    (tmp_path / "migrations").mkdir()
    (tmp_path / "migrations/0010_next.sql").touch()
    for name, body in [
        ("bun", "exit 0"),
        (
            "bunx",
            """echo '[{"results":[{"name":"0010_next.sql"}]}]'"""
            if applied
            else """echo '[{"results":[]}]'""",
        ),
    ]:
        path = tmp_path / name
        path.write_text("#!/bin/bash\n" + body + "\n")
        path.chmod(0o755)
    env = {**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}", "RUNNER_TEMP": str(tmp_path)}
    result = subprocess.run(["bash", "-ec", command], cwd=tmp_path, env=env, check=False)
    assert (result.returncode == 0) == applied


def test_push_and_pr_web_paths():
    web = workflow("web.yml")
    for path in web["on"]["push"]["paths"]:
        assert re.search(web["jobs"]["changes"]["steps"][1]["env"]["WEB_PATHS"], path.replace("**", "file"))


@pytest.mark.parametrize("changed", [True, False])
@pytest.mark.parametrize("stale", [True, False])
@pytest.mark.parametrize("failed", ["", "broken\n"])
def test_legal_sync_publishes_or_closes_only_from_current_main(repo, changed, stale, failed):
    legal = repo / "content/legal"
    legal.mkdir(parents=True)
    source = legal / "rules.md"
    source.write_text("original")
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "legal")
    git(repo, "branch", "release")
    git(repo, "remote", "add", "origin", str(repo))
    if stale:
        git(repo, "commit", "--allow-empty", "-qm", "new main")
    git(repo, "switch", "release")
    if changed:
        source.write_text("new document")

    gh = repo / "gh"
    gh.write_text(
        '#!/bin/bash\ncase "$1 $2" in "pr list") echo 7;; "pr close") touch closed;; *) exit 2;; esac\n'
    )
    gh.chmod(0o755)
    description = repo / "pipeline/update_pr_description.py"
    description.parent.mkdir()
    description.write_text('from pathlib import Path\nPath("updated").touch()')
    (repo / "legal-failed.txt").write_text(failed)
    steps = workflow("sync-legal.yml")["jobs"]["sync"]["steps"]
    step = next(step for step in steps if "publish-legal-sync.sh" in step.get("run", ""))
    command = step["run"].replace(".github/scripts/", f"{WORKFLOWS.parent}/scripts/")
    run = subprocess.run(
        ["bash", "-ec", command],
        cwd=repo,
        env={
            **os.environ,
            "PATH": f"{repo}:{os.environ['PATH']}",
            "GITHUB_REPOSITORY": "test/repo",
            "RUNNER_TEMP": str(repo),
            "GITHUB_SHA": git(repo, "rev-parse", "HEAD"),
        },
        capture_output=True,
        text=True,
        check=False,
    )
    # With a failed document, no changes is not a reason to close the pull request.
    keeps_pr = failed and not changed
    assert (run.returncode != 0) == (stale and not keeps_pr), run.stdout + run.stderr
    assert (repo / "closed").exists() == (not stale and not changed and not keeps_pr)
    assert (repo / "updated").exists() == (not stale and changed)
    assert bool(git(repo, "branch", "--list", "bot/sync_legal")) == (not stale and changed)


@pytest.mark.parametrize(
    "pending,pr,merged,kept",
    [
        ("failed.md", True, False, True),
        ("assets/failed/image1.png", True, False, True),
        ("lock.json", True, False, True),
        ("synced.md", True, False, False),
        # The branch outlives its pull request, and main may get the same version in another way.
        ("failed.md", False, False, False),
        ("failed.md", True, True, False),
        ("generator", True, False, False),
    ],
)
def test_partial_legal_sync_keeps_the_pending_update_of_a_failed_document(
    repo, tmp_path, pending, pr, merged, kept
):
    legal = repo / "content/legal"
    (legal / "assets/failed").mkdir(parents=True)
    for name in ("failed.md", "synced.md", "assets/failed/image1.png"):
        (legal / name).write_text("old")
    (legal / "lock.json").write_text('{"documents": {"failed": {"size": 1, "generator_sha256": "a"}}}')
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "legal")
    git(repo, "switch", "-qc", "bot/sync_legal")
    pending, version = {
        "lock.json": ("lock.json", '{"documents": {"failed": {"size": 2, "generator_sha256": "b"}}}'),
        # The converter changed, the document did not.
        "generator": ("lock.json", '{"documents": {"failed": {"size": 1, "generator_sha256": "b"}}}'),
    }.get(pending, (pending, "pending"))
    (legal / pending).write_text(version)
    git(repo, "commit", "-qam", "bot")
    previous = git(repo, "rev-parse", "HEAD")
    git(repo, "switch", "-q", "main")
    if merged:
        (legal / pending).write_text(version)
        git(repo, "commit", "-qam", "squash")
    # The workflow checks out one commit of main.
    git(repo, "clone", "-q", "--depth=1", "--branch=main", f"file://{repo}", str(clone := tmp_path / "clone"))
    (clone / "content/legal/synced.md").write_text("new")

    gh = clone / "gh"
    gh.write_text(
        f'#!/bin/bash\ncase "$1 $2" in "pr list") echo {7 if pr else ""};; "pr create") echo pull/8;; api*) ;;\n'
        "*) exit 2;; esac\n"
    )
    gh.chmod(0o755)
    description = clone / "pipeline/update_pr_description.py"
    description.parent.mkdir(exist_ok=True)
    description.write_text("")
    (clone / "failed.txt").write_text("failed\n")
    run = subprocess.run(
        ["bash", str(WORKFLOWS.parent / "scripts/publish-legal-sync.sh"), "report.md", "failed.txt"],
        cwd=clone,
        env={**os.environ, "PATH": f"{clone}:{os.environ['PATH']}", "GITHUB_REPOSITORY": "test/repo"},
        capture_output=True,
        text=True,
        check=False,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    assert (git(repo, "rev-parse", "bot/sync_legal") == previous) == kept
    assert ("::warning::" in run.stdout) == kept


def test_legal_sync_does_not_publish_when_git_cannot_compare(repo):
    git(repo, "remote", "add", "origin", str(repo))
    (repo / "content/legal").mkdir(parents=True)
    (repo / "content/legal/rules.md").write_text("new")
    real = shutil.which("git")
    for name, script in {
        "git": f'if [[ "$1" == diff ]]; then exit 128; fi\nexec {real} "$@"',
        "gh": 'if [[ "$1 $2" != "pr list" ]]; then exit 2; fi',
    }.items():
        (repo / name).write_text(f"#!/bin/bash\n{script}\n")
        (repo / name).chmod(0o755)
    (repo / "failed.txt").write_text("")
    run = subprocess.run(
        ["bash", str(WORKFLOWS.parent / "scripts/publish-legal-sync.sh"), "report.md", "failed.txt"],
        cwd=repo,
        env={**os.environ, "PATH": f"{repo}:{os.environ['PATH']}", "GITHUB_REPOSITORY": "test/repo"},
        capture_output=True,
        text=True,
        check=False,
    )
    assert run.returncode == 1, run.stdout + run.stderr
    assert not git(repo, "branch", "--list", "bot/sync_legal")


def test_legal_sync_publishes_the_rest_and_stays_red_after_a_failed_document():
    steps = workflow("sync-legal.yml")["jobs"]["sync"]["steps"]
    sync, publish, last = (
        next(step for step in steps if part in step.get("run", ""))
        for part in ("sync_legal.py --update", "publish-legal-sync.sh", "exit 1")
    )
    assert sync["continue-on-error"] == "true"
    assert "if" not in publish
    assert last is steps[-1] and last["if"] == "steps.sync.outcome == 'failure'"


@pytest.mark.parametrize("code,expected", [(0, 0), (1, 1), (2, 0)])
def test_legal_check_fails_only_on_errors(tmp_path, code, expected):
    config = workflow("check-legal-sync.yml")
    assert {"pipeline/legal_sync/**", "pipeline/sync_legal.py"} <= set(config["on"]["pull_request"]["paths"])
    uv = tmp_path / "uv"
    uv.write_text(f'#!/bin/bash\necho report > "${{@: -1}}"\nexit {code}\n')
    uv.chmod(0o755)
    summary = tmp_path / "summary.md"
    env = {
        **os.environ,
        "PATH": f"{tmp_path}:{os.environ['PATH']}",
        "RUNNER_TEMP": str(tmp_path),
        "GITHUB_STEP_SUMMARY": str(summary),
    }
    command = config["jobs"]["check"]["steps"][-1]["run"]
    run = subprocess.run(["bash", "-ec", command], env=env, check=False)
    assert run.returncode == expected
    assert summary.read_text() == "report\n"

    # argparse also exits with 2, but then there is no report.
    (tmp_path / "legal-report.md").unlink()
    uv.write_text(f"#!/bin/bash\nexit {code}\n")
    assert subprocess.run(["bash", "-ec", command], env=env, check=False).returncode == code
