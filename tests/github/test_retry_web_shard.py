import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github/workflows"
SETUP = "Run ./.github/actions/setup-playwright"
TIMEOUT = "The job has exceeded the maximum execution time of 15m0s"


def shard(job_id, step=SETUP, attempt=1):
    return {
        "id": job_id,
        "name": f"Browser E2E (webkit, shard {job_id % 10}/3)",
        "run_attempt": attempt,
        "conclusion": "cancelled",
        "steps": [{"name": step, "conclusion": "cancelled"}],
    }


@pytest.mark.parametrize(
    ("event", "jobs", "message", "current", "expected"),
    [
        ("push", [shard(3)], TIMEOUT, True, 3),
        ("push", [shard(1), shard(2)], {2: "The operation was canceled."}, True, None),
        ("push", [shard(1), shard(2)], TIMEOUT, True, 1),
        ("push", [shard(3)], TIMEOUT, False, None),
        ("workflow_dispatch", [shard(3)], TIMEOUT, False, None),
        ("pull_request", [shard(3)], TIMEOUT, False, None),
        ("pull_request", [shard(3)], "The operation was canceled.", True, None),
        ("push", [shard(3, "Run bun run build")], TIMEOUT, True, None),
        ("push", [shard(3, "Run bun run test:e2e")], TIMEOUT, True, None),
        ("pull_request", [shard(1), shard(2), shard(11, attempt=2)], TIMEOUT, True, 2),
        (
            "push",
            [shard(1), shard(2), shard(11, "Run bun run build", 2)],
            {11: "The operation was canceled."},
            True,
            None,
        ),
        ("push", [shard(1), shard(2), shard(11, attempt=2)], {11: "The operation was canceled."}, True, None),
        ("push", [shard(1), shard(11, attempt=2)], TIMEOUT, True, None),
    ],
)
def test_retry_request(tmp_path, event, jobs, message, current, expected):
    assert shutil.which("jq"), "Install jq to run GitHub workflow tests"
    script = yaml.safe_load((WORKFLOWS / "retry-web-shard.yml").read_text())["jobs"]["retry"]["steps"][0][
        "run"
    ]
    # Supply GitHub API responses, leaving job selection and the actual POST arguments to the workflow.
    responses = {
        "jobs": {"jobs": jobs},
        "run": {"status": "completed", "run_attempt": max(j["run_attempt"] for j in jobs)},
        "pr": {"state": "open", "head": {"sha": "abc" if current else "def"}},
        "runs": {"workflow_runs": [{"id": 42 if current else 43, "event": event}]},
    }
    for job in jobs:
        detail = message.get(job["id"], TIMEOUT) if isinstance(message, dict) else message
        responses[f"annotations-{job['id']}"] = [{"message": detail, "annotation_level": "failure"}]
    for key, value in responses.items():
        (tmp_path / key).write_text(json.dumps(value))
    stub = """
    gh() {
      case "$2" in
        */jobs*) cat jobs ;;
        */annotations) id=${2%/annotations}; jq -r "$4" "annotations-${id##*/}" ;;
        */runs/42) jq -r "$4" run ;;
        */pulls/7) jq -r "$4" pr ;;
        */workflows/web.yml/runs) cat runs ;;
        --method) echo "$3 $4" >> requests ;;
        *) exit 99 ;;
      esac
    }
    """
    (tmp_path / "requests").touch()
    subprocess.run(
        ["bash", "-ec", stub + script],
        cwd=tmp_path,
        check=True,
        env=dict(
            os.environ,
            GITHUB_REPOSITORY="a/b",
            RUN_ID="42",
            EVENT=event,
            PR="7",
            SHA="abc",
            BRANCH="main",
            ATTEMPT=str(responses["run"]["run_attempt"]),
        ),
    )
    assert (tmp_path / "requests").read_text().splitlines() == (
        [f"POST repos/a/b/actions/jobs/{expected}/rerun"] if expected else []
    )
