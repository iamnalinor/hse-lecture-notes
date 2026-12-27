"""Update the managed preview link or legal-sync report in a pull request body."""

import argparse
import json
import os
import re
import time
from collections.abc import Callable
from html import escape
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

START = "<!-- site-preview:start -->"
END = "<!-- site-preview:end -->"
REPORT_START = "<!-- legal-sync:start -->"
REPORT_END = "<!-- legal-sync:end -->"
REPORT = re.compile(f"{REPORT_START}.*?{REPORT_END}", re.DOTALL)
REPORT_TITLE = "## Обновление документов ВШЭ"
PREVIEW = re.compile(f"{START}.*?{END}", re.DOTALL)
DUPLICATE = re.compile(r"(?:\r?\n){0,2}" + PREVIEW.pattern, re.DOTALL)
MAX_ATTEMPTS = 4


class RetryableError(Exception):
    def __init__(self, delay: float = 0):
        self.delay = delay


def request(method: str, path: str, payload: dict[str, str] | None = None) -> Any:
    api_request = Request(
        f"https://api.github.com{path}",
        data=json.dumps(payload).encode() if payload is not None else None,
        method=method,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {os.environ['GH_TOKEN']}",
            "Content-Type": "application/json",
            "User-Agent": "hse-notes-pr-description",
        },
    )
    try:
        with urlopen(api_request, timeout=15) as response:
            data = response.read()
            return json.loads(data) if data else None
    except HTTPError as exc:
        remaining = exc.headers.get("X-RateLimit-Remaining")
        retry_after = exc.headers.get("Retry-After")
        rate_limited = exc.code == 429 or (
            exc.code == 403
            and (retry_after is not None or remaining == "0" or b"rate limit" in exc.read().lower())
        )
        if rate_limited:
            delay = int(retry_after) if retry_after is not None else 60
            if remaining == "0" and (reset := exc.headers.get("X-RateLimit-Reset")):
                delay = max(delay, int(reset) - time.time())
            raise RetryableError(delay) from exc
        if exc.code >= 500:
            raise RetryableError(int(retry_after or "0")) from exc
        raise
    except (TimeoutError, URLError) as exc:
        raise RetryableError() from exc


def retry(operation: Callable[[], bool]) -> bool:
    for attempt in range(MAX_ATTEMPTS):
        try:
            if operation():
                return True
        except RetryableError as exc:
            delay = max(exc.delay, 2**attempt)
            if attempt == MAX_ATTEMPTS - 1 or delay > 60:
                raise RuntimeError("GitHub API retry budget exhausted") from exc
            time.sleep(delay)
    return False


def append_block(body: str, block: str) -> str:
    return f"{body}\n\n{block}" if body else block


def with_preview(body: str, block: str) -> str:
    if first := PREVIEW.search(body):
        return body[: first.start()] + block + DUPLICATE.sub("", body[first.end() :])
    return append_block(body, block)


def with_report(body: str, report: str) -> str:
    """Replace only the marked report: the rest of the description belongs to people and the preview.

    A sync PR older than the markers has the report for its whole description, the preview after it;
    the report is known by its first line.
    """
    block = f"{REPORT_START}\n{report.strip()}\n{REPORT_END}"
    if first := REPORT.search(body):
        return body[: first.start()] + block + body[first.end() :]
    if body.lstrip().startswith(REPORT_TITLE):
        preview = PREVIEW.search(body)
        return f"{block}\n\n{preview[0]}" if preview else block
    return append_block(body, block)


def update_body(path: str, transform: Callable[[str], str]) -> bool:
    def attempt() -> bool:
        current = request("GET", path)["body"] or ""
        updated = transform(current)
        if updated == current:
            return True
        # The PR update endpoint has no conditional PATCH. Rebase on any edit observed before writing.
        if (request("GET", path)["body"] or "") != current:
            return False
        request("PATCH", path, {"body": updated})
        return True

    return retry(attempt)


def migrate_comments(repo_path: str, number: str) -> None:
    def migrate() -> bool:
        page = 1
        while True:
            comments = request("GET", f"{repo_path}/issues/{number}/comments?per_page=100&page={page}")
            for comment in comments:
                if comment["user"]["login"] == "github-actions[bot]" and (comment["body"] or "").startswith(
                    "<!-- site-preview -->"
                ):
                    request(
                        "PATCH",
                        f"{repo_path}/issues/comments/{comment['id']}",
                        {"body": "Ссылка на превью сайта теперь в описании PR."},
                    )
            if len(comments) < 100:
                return True
            page += 1

    retry(migrate)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pr", type=int)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--preview", nargs=2, metavar=("URL", "IMAGE"))
    mode.add_argument("--report", type=Path)
    args = parser.parse_args()
    repo_path = f"/repos/{os.environ['GITHUB_REPOSITORY']}"
    number = str(args.pr)
    path = f"{repo_path}/pulls/{number}"
    if args.preview:
        url, image = (escape(value, quote=True) for value in args.preview)
        block = (
            f'{START}\n<a href="{url}" data-no-image-dialog="true"><img src="{image}"'
            f' alt="Открыть превью" width="160" height="32"></a>\n{END}'
        )
        updated = update_body(path, lambda body: with_preview(body, block))
        if updated:
            migrate_comments(repo_path, number)
    else:
        report = args.report.read_text(encoding="utf-8")
        updated = update_body(path, lambda body: with_report(body, report))
    if not updated:
        print("::warning::PR description changed repeatedly during the update. Leaving it as-is.")


if __name__ == "__main__":
    main()
