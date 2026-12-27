"""`.github/scripts/remove-preview.sh` against a fake Cloudflare API (a `curl` stub on PATH)."""

import json
import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / ".github/scripts/remove-preview.sh"
WORKER = "hse-preview-pr-7"

FAKE_CURL = r"""#!/usr/bin/env bash
# Answers from $FAKE_DIR/<key>.json; <key>.status holds a non-200 code. DELETEs are logged.
url="${@: -1}"
method=GET
for arg in "$@"; do [[ "$prev" == -X ]] && method=$arg; prev=$arg; done
case "$url" in
  */zones\?name=*) key=zones ;;
  */workers/routes/*) key=delete-route ;;
  */workers/routes) key=routes ;;
  */workers/scripts/*) key=delete-script ;;
  */workers/scripts) key=scripts ;;
  *) key=unknown ;;
esac
if [[ "$method" == DELETE ]]; then echo "$key ${url##*/}" >> "$FAKE_DIR/deleted"; fi
if [[ -f "$FAKE_DIR/$key.status" ]]; then
  cat "$FAKE_DIR/$key.json" 2>/dev/null
  echo "curl: (22) The requested URL returned error: $(cat "$FAKE_DIR/$key.status")" >&2
  exit 22
fi
cat "$FAKE_DIR/$key.json" 2>/dev/null || echo '{"success":true,"result":null}'
"""


def ok(result: object) -> str:
    return json.dumps({"success": True, "result": result})


@pytest.fixture
def api(tmp_path: Path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    curl = bin_dir / "curl"
    curl.write_text(FAKE_CURL)
    curl.chmod(0o755)
    answers = {
        "zones": ok([{"id": "zone"}]),
        "routes": ok([{"id": "r1", "script": WORKER}, {"id": "r2", "script": "hse-api"}]),
        "scripts": ok([{"id": WORKER}, {"id": "hse-api"}]),
    }
    for key, body in answers.items():
        (tmp_path / f"{key}.json").write_text(body)

    def run(**overrides: str) -> tuple[subprocess.CompletedProcess[str], list[str]]:
        for key, body in overrides.items():
            name, _, kind = key.partition("_")
            (tmp_path / f"{name}.{kind or 'json'}").write_text(body)
        env = {
            **os.environ,
            "PATH": f"{bin_dir}:{os.environ['PATH']}",
            "FAKE_DIR": str(tmp_path),
            "CLOUDFLARE_API_TOKEN": "token",
            "CLOUDFLARE_ACCOUNT_ID": "account",
            "PR": "7",
        }
        result = subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True, check=False)
        log = tmp_path / "deleted"
        deleted = log.read_text().splitlines() if log.exists() else []
        log.unlink(missing_ok=True)
        return result, deleted

    return run


def test_removes_only_this_previews_route_and_worker(api) -> None:
    result, deleted = api()
    assert result.returncode == 0, result.stderr
    assert deleted == ["delete-route r1", f"delete-script {WORKER}?force=true"]


@pytest.mark.parametrize("failing", ["routes", "scripts"])
def test_an_api_failure_fails_before_deleting_anything(api, failing: str) -> None:
    result, deleted = api(**{f"{failing}_status": "503", failing: '{"success":false,"errors":[]}'})
    assert result.returncode != 0
    assert deleted == []
    assert "::error::" in result.stderr


@pytest.mark.parametrize(
    "body", ["not json", '{"success":true,"result":{}}', '{"success":false,"result":[]}']
)
def test_an_unexpected_answer_fails_before_deleting_anything(api, body: str) -> None:
    result, deleted = api(scripts=body)
    assert result.returncode != 0
    assert deleted == []


def test_a_route_without_a_script_is_left_alone(api) -> None:
    # A route of another kind, to a page, has no `script` at all.
    routes = ok([{"id": "r1", "script": WORKER}, {"id": "r2"}, {"id": "r3", "script": None}])
    result, deleted = api(routes=routes)
    assert result.returncode == 0, result.stderr
    assert deleted == ["delete-route r1", f"delete-script {WORKER}?force=true"]


def test_a_preview_that_is_already_gone_is_a_notice(api) -> None:
    result, deleted = api(routes=ok([{"id": "r2", "script": "hse-api"}]), scripts=ok([{"id": "hse-api"}]))
    assert result.returncode == 0, result.stderr
    assert deleted == []
    assert f"{WORKER} is already removed" in result.stdout


def test_a_second_run_after_a_partial_cleanup_removes_the_rest(api) -> None:
    result, deleted = api(routes=ok([]))
    assert result.returncode == 0, result.stderr
    assert deleted == [f"delete-script {WORKER}?force=true"]


@pytest.mark.parametrize("key", ["scripts", "routes", "zones"])
def test_missing_id_fails_before_deletion(api, key):
    result, deleted = api(**{key: ok([{}])})
    assert result.returncode and not deleted


@pytest.mark.parametrize("key", ["delete-route", "delete-script"])
def test_rejected_delete_stops_cleanup(api, key):
    result, deleted = api(**{key: '{"success":false}'})
    assert result.returncode and deleted[-1].startswith(key)
    assert f"removed {WORKER}" not in result.stdout
