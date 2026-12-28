import os
import subprocess
from pathlib import Path

import pytest
import yaml

ACTION = Path(__file__).resolve().parents[2] / ".github/actions/setup-playwright/action.yml"


@pytest.mark.parametrize(
    ("failures", "expected"),
    [
        (0, ["download azure", "install azure"]),
        (1, ["download azure", "download archive", "install archive"]),
        (2, ["download azure", "download archive"]),
    ],
)
def test_playwright_retries_only_downloads(tmp_path, failures, expected):
    steps = yaml.safe_load(ACTION.read_text())["runs"]["steps"]
    script = next(step["run"] for step in steps if step.get("name") == "Install browser system dependencies")
    script = script.replace("${{ inputs.browsers }}", "webkit").replace("/etc/apt", str(tmp_path))
    (tmp_path / "apt.conf.d").mkdir()
    mirrors = tmp_path / "apt-mirrors.txt"
    original = "http://azure.archive.ubuntu.com/ubuntu/\nhttps://archive.ubuntu.com/ubuntu/\n"
    mirrors.write_text(original)
    # Exercise GNU timeout against a stalled download without touching the host's APT configuration.
    (tmp_path / "bunx").write_text("""#!/bin/bash
set -eu
[[ "$*" == "playwright install-deps webkit" ]]
mirror=archive
if grep -q azure apt-mirrors.txt; then mirror=azure; fi
if grep -q Download-Only apt.conf.d/99playwright-cache; then
  echo "download $mirror" >> calls
  if (( $(wc -l < calls) <= FAILURES )); then sleep 10; fi
else
  echo "install $mirror" >> calls
fi
""")
    (tmp_path / "bunx").chmod(0o755)
    script = 'sudo() { "$@"; }\n' + script.replace("timeout 3m", "timeout 0.3s")
    result = subprocess.run(
        ["bash", "-eo", "pipefail", "-c", script],
        cwd=tmp_path,
        check=False,
        env={
            **os.environ,
            "RUNNER_TEMP": str(tmp_path),
            "PATH": f"{tmp_path}:{os.environ['PATH']}",
            "FAILURES": str(failures),
        },
        timeout=5,
    )
    assert result.returncode == (124 if failures == 2 else 0)
    assert (tmp_path / "calls").read_text().splitlines() == expected
    assert mirrors.read_text() == original
    assert not (tmp_path / "apt.conf.d/99playwright-cache").exists()
