import datetime as dt
import html
import json
from pathlib import Path

from search_index.site import (
    legal_search_entries,
    prep_search_entry,
    search_entries,
    syllabus_search_entries,
)

from . import curriculum, photos, pud, pud_text
from .common import (
    CONFIG,
    EXTRA_SCOPE,
    BuildError,
    BuildPaths,
    find_cheatsheets,
    katex_macros,
    write_json,
)
from .course_names import NAMES
from .legal import LEGAL_SCOPE, legal_catalog_data

HIGHLIGHT_DAYS = 14


def highlight_default(date: str | None) -> str | None:
    try:
        day = dt.date.fromisoformat(date or "")
    except ValueError:
        return None
    return (day - dt.timedelta(days=HIGHLIGHT_DAYS)).isoformat()


def export_curriculum(paths: BuildPaths) -> None:
    path = paths.src / curriculum.FILE
    if not path.exists():
        return
    try:
        write_json(paths.site / "curriculum.json", curriculum.export(path))
    except curriculum.CurriculumError as e:
        raise BuildError(f"{curriculum.FILE.as_posix()}: {e}") from e


def load_syllabi(paths: BuildPaths) -> list[dict]:
    try:
        return pud.load_all(paths.src)
    except pud.PudError as e:
        raise BuildError(str(e)) from e


def export_pud(paths: BuildPaths, pages: list[dict]) -> None:
    if not pages:
        return
    out = paths.site / "pud"
    out.mkdir(parents=True, exist_ok=True)
    write_json(out / "index.json", pud.index_entries(pages))
    urls = {t["photo"] for page in pages for t in page["teachers"] if "photo" in t}
    photo_paths = {url: f"pud/photos/{name}" for url, name in photos.export(urls, out / "photos").items()}
    for page in pages:
        write_json(out / f"{page['id']}.json", pud_text.site_page(page, photo_paths))
        (out / f"{page['id']}.md").write_text(pud_text.markdown(page), encoding="utf-8")


def _event_order(m: dict) -> tuple:
    """Events in time: by day, then those without a day yet by their place in the year."""
    if m.get("date"):
        return (0, m["date"], m["week_id"])
    return (1, *(m.get("event_order") or (0, 0)), m["week_id"])


def prep_entries(src: Path, metas: list[dict]) -> dict[str, list[dict]]:
    preps: dict[str, list[dict]] = {}
    for m in sorted((m for m in metas if m.get("kind") == "prep"), key=_event_order):
        preps.setdefault(m["course"], []).append(
            {
                "id": m["week_id"],
                "title": m.get("title"),
                "date": m.get("date"),
                "active_until": m.get("active_until") or m.get("date"),
                "highlight_from": m.get("highlight_from") or highlight_default(m.get("date")),
                "cheatsheets": [c.variant for c in find_cheatsheets(src, m["course"], m["week_id"])],
                "bank": bool(m.get("bank")),
            }
            | ({"archived": True} if m.get("archived") else {})
            | ({"when": m["when"]} if m.get("when") and not m.get("date") else {})
            | ({"pdf": False} if m.get("pdf") is False else {})
            | ({"quiz_topic": m["quiz_topic"]} if m.get("quiz_topic") else {})
            | ({"quiz_number": int(m["quiz_number"])} if m.get("quiz_number") else {})
        )
    return preps


def search_index(
    site: Path, metas: list[dict], syllabi: list[dict], legal_catalog: dict | None = None
) -> list[dict]:
    entries = []
    syllabus_of = {page["id"]: page for page in syllabi}
    for m in sorted(metas, key=lambda m: (m["course"], m["kind"], m["lecture"], m["week_id"])):
        # An extra note's page lives under `extra/<course>/`, which is also its course in a hit's path.
        extra = m["kind"] == EXTRA_SCOPE
        course = f"{EXTRA_SCOPE}/{m['course']}" if extra else m["course"]
        fragment = (site / course / m["week_id"] / "fragment.html").read_text(encoding="utf-8")
        found = search_entries(course, m["week_id"], m["lecture"], fragment)
        if m["kind"] == "prep":
            entries.append(prep_search_entry(m, syllabus_of.get(m["course"])))
        entries += [e | {"course_name": m["course_name"]} for e in found] if extra else found
    for page in syllabi:
        entries += syllabus_search_entries(page)
    for doc in (legal_catalog or {}).get("documents", []):
        frag_path = site / LEGAL_SCOPE / doc["slug"] / "fragment.html"
        if frag_path.exists():
            entries += legal_search_entries(
                doc["slug"],
                doc["short_title"],
                doc["title"],
                doc.get("aliases") or [],
                frag_path.read_text(encoding="utf-8"),
                official_title=doc.get("official_title"),
            )
    return entries


def review_links(site: Path, index: dict, preps: dict[str, list[dict]]) -> list[str]:
    links = []
    for course, lst in sorted(index["lectures"].items()):
        links.append(f"<h2>{html.escape(course)}</h2><ul>")
        links.extend(
            f'<li><a href="{course}/{lec["week_id"]}/">{lec["lecture"]}. {html.escape(lec["title"] or "")}</a></li>'
            for lec in lst
        )
        if (site / course / "theory").exists():
            links.append(f'<li><a href="{course}/theory/">Теория</a></li>')
        links.extend(
            f'<li><a href="{course}/{p["id"]}/">{html.escape(p["title"] or "")}</a></li>'
            for p in preps.get(course, [])
        )
        links.append("</ul>")
    return links


def course_config() -> dict:
    """`courses.json` of the templates with the official names of the courses."""
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    courses = {key: {"name": NAMES[key]["name"], **course} for key, course in config["courses"].items()}
    return {**config, "courses": courses}


def write_site_data(
    paths: BuildPaths, index: dict, metas: list[dict], legal_metas: list[dict] | None = None
) -> None:
    paths.site.mkdir(parents=True, exist_ok=True)
    write_json(paths.site / "index.json", index["labels"])
    preps = prep_entries(paths.src, metas)
    syllabi = load_syllabi(paths)
    legal_catalog = legal_catalog_data(paths.src)
    write_json(
        paths.site / "courses.json",
        {
            "config": course_config(),
            "lectures": index["lectures"],
            "preps": preps,
            "programs": [page["id"] for page in syllabi],
            "legal": legal_catalog,
        },
    )
    write_json(paths.site / "katex-macros.json", katex_macros())
    export_curriculum(paths)
    export_pud(paths, syllabi)
    (paths.site / "search.json").write_text(
        json.dumps(
            search_index(paths.site, metas, syllabi, legal_catalog if legal_metas is not None else None),
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    (paths.site / "index.html").write_text(
        "<!doctype html><meta charset='utf-8'><title>Конспекты — превью</title>"
        "<body style='font-family:sans-serif;max-width:40em;margin:2em auto'>"
        "<h1>Превью html-версии</h1>" + "".join(review_links(paths.site, index, preps)),
        encoding="utf-8",
    )
