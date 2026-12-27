import update_pr_description as pr

OLD = f"{pr.START}\nold\n{pr.END}"
NEW = f"{pr.START}\nnew\n{pr.END}"


def test_replaces_first_preview_and_removes_duplicate_without_losing_prose():
    current = f"Intro\n\n{OLD}\n\nDetails\n\n{OLD}\n\nWrap-up"
    assert pr.with_preview(current, NEW) == f"Intro\n\n{NEW}\n\nDetails\n\nWrap-up"


def test_replacing_sync_report_preserves_the_preview():
    first = pr.with_report(f"Intro\n\n{OLD}", "Old report")
    updated = pr.with_report(first + "\nManual", "New report\n")
    assert updated == first.replace("Old report", "New report") + "\nManual"
    assert "Intro" in updated and OLD in updated


def test_a_sync_pr_older_than_the_markers_keeps_unmarked_prose():
    legacy = f"## Обновление документов ВШЭ\n\nOld report\nManual intro\n\n{OLD}"
    legacy += "\nManual"
    updated = pr.with_report(legacy, "New report")
    assert updated == f"{legacy}\n\n{pr.REPORT_START}\nNew report\n{pr.REPORT_END}"
    unknown_end = "## Обновление документов ВШЭ\n\nOld report\nManual"
    assert pr.with_report(unknown_end, "New report\n") == (
        f"{unknown_end}\n\n{pr.REPORT_START}\nNew report\n{pr.REPORT_END}"
    )


def test_rereads_before_retrying_after_a_concurrent_edit_and_failed_patch(monkeypatch):
    bodies = iter(["Old", "Edited", "Edited again", "Edited again", "After timeout", "After timeout"])
    writes = []

    def request(method, _path, payload=None):
        if method == "GET":
            return {"body": next(bodies)}
        writes.append(payload)
        if len(writes) == 1:
            raise pr.RetryableError(0)
        return None

    monkeypatch.setattr(pr, "request", request)
    monkeypatch.setattr(pr.time, "sleep", lambda _: None)
    assert pr.update_body("/pulls/1", lambda body: pr.with_preview(body, NEW))
    assert writes == [
        {"body": f"Edited again\n\n{NEW}"},
        {"body": f"After timeout\n\n{NEW}"},
    ]


def test_only_migrates_generated_preview_comments(monkeypatch):
    writes = []

    def request(method, path, payload=None):
        if method == "GET":
            return [
                {"id": 1, "user": {"login": "github-actions[bot]"}, "body": "<!-- site-preview -->\nOld"},
                {"id": 2, "user": {"login": "user"}, "body": "<!-- site-preview -->\nKeep"},
                {"id": 3, "user": {"login": "github-actions[bot]"}, "body": "Other"},
            ]
        writes.append((path, payload))
        return None

    monkeypatch.setattr(pr, "request", request)
    pr.migrate_comments("/repos/test/repo", "1")
    assert [path for path, _ in writes] == ["/repos/test/repo/issues/comments/1"]
    assert writes[0][1] == {"body": "Ссылка на превью сайта теперь в описании PR."}
