"""Сводные данные сайта и список страниц для предпросмотра."""

from __future__ import annotations

import datetime as dt
import html
import json
from pathlib import Path

import curriculum
from site_search import search_entries

from .common import CONFIG, BuildError, BuildPaths, find_cheatsheets, katex_macros, write_json

HIGHLIGHT_DAYS = 14


def highlight_default(date: str | None) -> str | None:
    """День, с которого подготовка выделена цветом, если в front matter нет highlight_from: date − 14 дней."""
    try:
        day = dt.date.fromisoformat(date or "")
    except ValueError:  # формат даты проверяет линтер
        return None
    return (day - dt.timedelta(days=HIGHLIGHT_DAYS)).isoformat()


def export_curriculum(paths: BuildPaths) -> None:
    """program/curriculum-2026-y1.yaml → curriculum.json (диаграмма учебного плана внизу главной; файл необязателен)."""
    path = paths.src / curriculum.FILE
    if not path.exists():
        return
    try:
        write_json(paths.site / "curriculum.json", curriculum.export(path))
    except curriculum.CurriculumError as e:
        raise BuildError(f"{curriculum.FILE.as_posix()}: {e}") from e


def prep_entries(src: Path, metas: list[dict]) -> dict[str, list[dict]]:
    """Подготовки к КР, коллоквиумам, экзаменам и квизам по курсам, в порядке дат."""
    preps: dict[str, list[dict]] = {}
    for m in sorted(metas, key=lambda m: (m.get("date") or "", m["week_id"])):
        if m.get("kind") == "prep":
            preps.setdefault(m["course"], []).append(
                {
                    "id": m["week_id"],
                    "title": m.get("title"),
                    "date": m.get("date"),
                    # последний день, когда КР (коллоквиум) на сайте активна (плитка на главной,
                    # цветная кнопка); по умолчанию — день date
                    "active_until": m.get("active_until") or m.get("date"),
                    # с какого дня кнопка и плитка выделены цветом (до active_until включительно);
                    # по умолчанию — за две недели до date
                    "highlight_from": m.get("highlight_from") or highlight_default(m.get("date")),
                    "cheatsheets": [c.variant for c in find_cheatsheets(src, m["course"], m["week_id"])],
                    # есть банк билетов → на странице генератор (bank.json рядом с fragment.html)
                    "bank": bool(m.get("bank")),
                }
                # номер и тема квиза: сайт пишет «Квиз 4», тема — в скобках рядом; у КР полей нет
                | ({"quiz_topic": m["quiz_topic"]} if m.get("quiz_topic") else {})
                | ({"quiz_number": int(m["quiz_number"])} if m.get("quiz_number") else {})
            )
    return preps


def search_index(site: Path, metas: list[dict]) -> list[dict]:
    entries = []
    for m in sorted(metas, key=lambda m: (m["course"], m["kind"], m["lecture"], m["week_id"])):
        fragment = (site / m["course"] / m["week_id"] / "fragment.html").read_text(encoding="utf-8")
        entries += search_entries(m["course"], m["week_id"], m["lecture"], fragment)
    return entries


def review_links(site: Path, index: dict, preps: dict[str, list[dict]]) -> list[str]:
    """Список страниц для ревью html-версии."""
    links = []
    for course, lst in sorted(index["lectures"].items()):
        links.append(f"<h2>{html.escape(course)}</h2><ul>")
        links.extend(
            f'<li><a href="{course}/{lec["week_id"]}/">{lec["lecture"]}. {html.escape(lec["title"] or "")}</a></li>'
            for lec in lst
        )
        if (site / course / "theory").exists():
            links.append(f'<li><a href="{course}/theory/">Теория</a></li>')
        if (site / course / "program").exists():
            links.append(f'<li><a href="{course}/program/">План учебной дисциплины</a></li>')
        links.extend(
            f'<li><a href="{course}/{p["id"]}/">{html.escape(p["title"] or "")}</a></li>'
            for p in preps.get(course, [])
        )
        links.append("</ul>")
    return links


def write_site_data(paths: BuildPaths, index: dict, metas: list[dict]) -> None:
    paths.site.mkdir(parents=True, exist_ok=True)
    write_json(paths.site / "index.json", index["labels"])
    preps = prep_entries(paths.src, metas)
    write_json(
        paths.site / "courses.json",
        {
            "config": json.loads(CONFIG.read_text(encoding="utf-8")),
            "lectures": index["lectures"],
            "preps": preps,
            # курсы со страницей «План учебной дисциплины» (program/<course>.md)
            "programs": sorted(m["course"] for m in metas if m.get("kind") == "program"),
        },
    )
    write_json(paths.site / "katex-macros.json", katex_macros())
    export_curriculum(paths)
    (paths.site / "search.json").write_text(
        json.dumps(search_index(paths.site, metas), ensure_ascii=False), encoding="utf-8"
    )
    (paths.site / "index.html").write_text(
        "<!doctype html><meta charset='utf-8'><title>Конспекты — превью</title>"
        "<body style='font-family:sans-serif;max-width:40em;margin:2em auto'>"
        "<h1>Превью html-версии</h1>" + "".join(review_links(paths.site, index, preps)),
        encoding="utf-8",
    )
