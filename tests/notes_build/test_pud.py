import http.server
import io
import json
import os
import re
import subprocess
import threading
from collections.abc import Iterator
from pathlib import Path

import pytest
from PIL import Image

from notes_build import photos, pud, pud_text
from notes_build.common import CONTENT, ROOT, BuildPaths
from notes_build.site_data import export_pud
from tests.support import build, lint

MINIMAL = """\
id: algebra
title: Алгебра
card: https://www.hse.ru/ba/se/courses/1163594066.html
status: обязательный
modules: [1, 4]
credits: 8
teachers:
  - { name: Михайлец Екатерина Викторовна, url: "https://www.hse.ru/org/persons/229698931" }
grading:
  - modules: [1, 2]
    elements:
      - { name: КР-1, weight: 0.27, when: { modules: [1, 1] } }
      - name: ИДЗ
        weight: 0.12
        parts:
          - { name: ИДЗ-1, when: { modules: [1, 1] } }
          - { name: ИДЗ-2, when: { deadline: 2026-12-25 } }
      - { name: Экзамен, weight: 0.61, when: { session: 2 }, blocking: true }
"""


def load_text(text: str) -> dict:
    return pud.parse(text, "algebra.yaml")


def errors_of(text: str) -> list[str]:
    try:
        load_text(text)
    except pud.PudError as e:
        return str(e).split("; ")
    return []


def test_optional_exam_makes_the_elements_an_accumulated_grade():
    exam = "    optional_exam: { weight: 0.7, when: { session: 2 }, skip_from: 4 }\n    elements:"
    text = MINIMAL.replace("    elements:", exam)
    assert any("'Экзамен' is listed twice" in e for e in errors_of(text))
    text = text.replace("name: Экзамен", "name: СР")
    assert load_text(text)["grading"][0]["optional_exam"]["weight"] == 0.7
    errors = errors_of(text.replace("weight: 0.61", "weight: 0.71"))
    assert any("accumulated grade add up to 1.1, not 1" in e for e in errors), errors


def test_web_marks_keep_their_limits_and_weights():
    page = pud.load(CONTENT / "pud" / "nis-web.yaml")
    stage = pud_text.site_page(page, {})["grading"][0]
    assert [(work["weight"], work.get("input_max", 10)) for work in stage["elements"]] == [
        (0.4, 10),
        (0.5, 8),
        (0.1, 10),
    ]
    exam = stage["optional_exam"]
    assert (exam["weight"], exam["input_max"]) == (0.6, 8)
    assert "Экзамен (по желанию; максимум 8)" in pud_text.markdown(page)


def test_every_calculator_field_has_its_own_key():
    text = MINIMAL.replace("name: ИДЗ-2", "name: ИДЗ-1")
    assert any("'ИДЗ/ИДЗ-1' is listed twice" in e for e in errors_of(text))


def test_a_weight_is_a_finite_number():
    assert any("not a finite number" in e for e in errors_of(MINIMAL.replace("0.27", ".nan")))


def test_a_name_off_the_standard_list_is_marked():
    text = MINIMAL.replace("name: КР-1", "name: Контрольная")
    assert any("'Контрольная' is not a standard name" in e for e in errors_of(text))
    assert errors_of(text.replace("name: Контрольная", "name: Контрольная, custom: true")) == []
    errors = errors_of(MINIMAL.replace("name: КР-1", "name: КР-1, custom: true"))
    assert any("drop custom" in e for e in errors), errors
    assert errors_of(MINIMAL.replace("name: КР-1", "name: Семинары (модуль 1)")) == []
    # Only an abbreviation takes its number with a hyphen.
    assert errors_of(MINIMAL.replace("name: КР-1", "name: Quiz 1")) == []
    assert any("not a standard name" in e for e in errors_of(MINIMAL.replace("name: КР-1", "name: Quiz-1")))


def test_a_failed_work_may_be_the_grade_only_with_a_threshold():
    text = MINIMAL.replace("blocking: true }", "blocking: true, threshold: 0.3, fail_is_grade: true }")
    assert load_text(text)["grading"][0]["elements"][2]["fail_is_grade"] is True
    with pytest.raises(pud.PudError, match="threshold"):
        load_text(MINIMAL.replace("blocking: true }", "blocking: true, fail_is_grade: true }"))


def test_blocking_threshold_defaults_to_35_percent():
    elements = load_text(MINIMAL)["grading"][0]["elements"]
    assert elements[2]["threshold"] == 0.35
    assert "threshold" not in elements[0]
    text = MINIMAL.replace("blocking: true }", "blocking: true, threshold: 0.4 }")
    assert load_text(text)["grading"][0]["elements"][2]["threshold"] == 0.4


def test_weights_above_one_are_allowed():
    assert errors_of(MINIMAL.replace("weight: 0.61", "weight: 0.71")) == []


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (("modules: [1, 4]", "modules: [3, 2]"), "modules"),
        (("weight: 0.27", "weight: -1"), "weight"),
        (("weight: 0.27", "weight: 27"), "weight"),
        (("weight: 0.61", "weight: 0.5"), "weights add up to 0.89, less than 1"),
        (("name: КР-1", "name: Экзамен"), "'Экзамен' is listed twice"),
        (("deadline: 2026-12-25", "deadline: 2025-12-25"), "when"),
        (("modules: [1, 4]", "modules: [1, 1]"), "outside the course modules"),
        (("card: https://www.hse.ru/", "card: https://example.com/"), "card"),
        (("deadline: 2026-12-25", "deadline: 25.12.2026"), "when"),
        (("deadline: 2026-12-25", 'date: 2026-12-25, time: "10:00"'), "when"),
        (("when: { session: 2 }", "when: { session: 5 }"), "when"),
        (("when: { session: 2 }, ", ""), "'Экзамен' needs when"),
        ((", when: { deadline: 2026-12-25 }", ""), "'ИДЗ' needs when"),
        (("  - modules: [1, 2]", "  - modules: [1, 2]\n    rounding: up"), "rounding"),
        (("status: обязательный", "status: сам"), "status"),
        (("title: Алгебра", 'title: НИС "Алгебра"'), "without quotes"),
        (("title: Алгебра", "title: Линейная алгебра"), "course-names.json"),
        (("when: { modules: [1, 1] }", "when: { modules: [2, 1] }"), "goes backwards"),
        (("credits: 8", "credits: 8\ncolor: red"), "'color' was unexpected"),
        (("id: algebra", "id: calculus"), "file name"),
        (("weight: 0.27,", "weight: 0.27, threshold: 0.4,"), "'blocking' is a required property"),
        (("blocking: true }", "blocking: true, threshold: 35 }"), "threshold"),
        (('url: "https://www.hse.ru/org/persons/229698931"', "url: hse.ru"), "url"),
    ],
)
def test_rejects_bad_fields(change: tuple[str, str], message: str):
    errors = errors_of(MINIMAL.replace(*change))
    assert any(message in e for e in errors), errors


def test_stages_go_in_order():
    stage = MINIMAL[MINIMAL.index("  - modules: [1, 2]") :]
    errors = errors_of(MINIMAL + stage.replace("modules: [1, 2]", "modules: [2, 3]"))
    assert any("overlap" in e for e in errors), errors


def test_several_stages_say_how_the_course_grade_follows():
    stage = MINIMAL[MINIMAL.index("  - modules: [1, 2]") :].replace("modules: [1, 2]", "modules: [3, 4]")
    assert any("final" in e for e in errors_of(MINIMAL + stage))
    assert errors_of(f"{MINIMAL}{stage}final: mean_up\n") == []
    assert any("one grade" in e for e in errors_of(f"{MINIMAL}final: last\n"))


def test_index_sorts_by_first_module_then_title():
    a = load_text(MINIMAL)
    b = {**a, "id": "cpp", "title": "C++", "modules": [3, 4]}
    c = {**a, "id": "calculus", "title": "Математический анализ", "modules": [1, 4]}
    assert [e["id"] for e in pud.index_entries([b, c, a])] == ["algebra", "calculus", "cpp"]


def test_real_files_are_valid():
    files = sorted((CONTENT / pud.DIR).glob("*.yaml"))
    assert files
    for path in files:
        pud.load(path)


def put(demo: Path, text: str = MINIMAL) -> None:
    (demo / pud.DIR).mkdir(exist_ok=True)
    (demo / pud.DIR / "algebra.yaml").write_text(text, encoding="utf-8")


def test_build_writes_index_and_pages(demo_without_figures: Path):
    demo = demo_without_figures
    put(demo)
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    out = demo / "build" / "site-data" / "pud"
    index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    assert index == [
        {
            "id": "algebra",
            "title": "Алгебра",
            "modules": [1, 4],
            "credits": 8,
            "status": "обязательный",
            "hasGrading": True,
        }
    ]
    page = json.loads((out / "algebra.json").read_text(encoding="utf-8"))
    assert page["grading"][0]["elements"][1]["parts"][1]["when"] == "до 25\u00a0декабря"
    assert page["grading"][0]["rounding_mode"] == "arithmetic"
    assert page["grading"][0]["rounding_by_default"]
    text = (out / "algebra.md").read_text(encoding="utf-8")
    assert text.startswith('---\ntitle: "Алгебра: программа учебной дисциплины"\n')
    hits = json.loads((out.parent / "search.json").read_text(encoding="utf-8"))
    hit = next(h for h in hits if h["course"] == "programs" and h["anchor"] == "grading")
    assert (hit["doc"], hit["course_name"]) == ("algebra", "Алгебра")
    assert "0,27 · КР-1" in hit["excerpt"]


@pytest.mark.parametrize(
    ("when", "label"),
    [
        ({"modules": [1, 2]}, "в течение семестра"),
        ({"modules": [3, 3]}, "модуль 3"),
        ({"modules": [1, 3]}, "модули 1–3"),
        ({"session": 2}, "сессия модуля 2"),
        ({"end_of": 3}, "конец модуля 3"),
        ({"date": "2026-12-25"}, "25 декабря"),
        ({"dates": ["2026-10-22", "2026-10-23"]}, "22–23 октября"),
        ({"dates": ["2026-10-30", "2026-11-02"]}, "30 октября – 2 ноября"),
        ({"deadline": "2026-11-07"}, "до 7 ноября"),
    ],
)
def test_when_label_writes_dates_only_when_they_are_announced(when: dict, label: str):
    assert pud_text.when_label(when).replace("\u00a0", " ") == label


def test_markdown_has_the_whole_syllabus():
    exam = "    optional_exam: { weight: 0.7, when: { session: 2 }, skip_from: 4 }\n    elements:"
    text = MINIMAL.replace("    elements:", exam).replace("name: Экзамен", "name: СР")
    works = "0,27 · КР-1 + 0,12 · ИДЗ + 0,61 · СР"
    markdown = pud_text.markdown(load_text(text))
    assert "# Оценка {#grading}" in markdown
    assert f"Без экзамена: оценка = {works}. Экзамен можно не сдавать, если это не ниже 4." in markdown
    assert f"С экзаменом: оценка = 0,3 · ({works}) + 0,7 · Экзамен." in markdown
    assert "| СР (блокирующий, порог 3,5) | сессия модуля 2 | 61 % |" in markdown
    assert "| — ИДЗ-2 | до 25 декабря | 6 % |" in markdown
    assert "[по ПОПАТКУС](/legal/popatkus/#p_14)" in markdown


def test_marks_in_grade_points_have_weights_in_percent():
    text = MINIMAL.replace("  - modules: [1, 2]\n", "  - modules: [1, 2]\n    in_points: true\n")
    markdown = pud_text.markdown(load_text(text))
    assert "Оценка = 27 % · КР-1 + 12 % · ИДЗ + 61 % · Экзамен" in markdown


def test_markdown_tells_that_the_sheet_rounds_the_sum_first():
    """6.491 is a 7 by the sheet and a 6 by plain rounding."""
    text = MINIMAL.replace("  - modules: [1, 2]\n", "  - modules: [1, 2]\n    sum_rounded_up: true\n")
    assert "вверх до сотых" in pud_text.markdown(load_text(text))
    assert "вверх до сотых" not in pud_text.markdown(load_text(MINIMAL))


def test_works_rounded_on_their_own_are_marked_in_the_table():
    text = MINIMAL.replace("weight: 0.27,", "weight: 0.27, rounded: true,")
    assert "| КР-1 (округляется до целого) |" in pud_text.markdown(load_text(text))
    stage = pud_text.site_page(load_text(text), {})["grading"][0]
    assert stage["rounding"] == "Арифметическое"
    assert stage["elements"][0]["rounded"] is True
    assert "округляется до целого" not in pud_text.markdown(load_text(MINIMAL))


def test_the_site_and_the_markdown_count_the_grade_alike():
    """The formula is built twice: in Python for the Markdown and the chat, in TypeScript for the page."""
    pages = pud.load_all(CONTENT)
    stages = [
        {**stage, "elements": [{"parts": [], **el} for el in stage["elements"]]}
        for page in pages
        for stage in pud_text.site_page(page, {}).get("grading", [])
    ]
    script = f"""
        import {{ formatWeight, formulaText, gradeFormula, gradeRows }} from "./web/src/domain/pud-grading.ts";
        const stages = {json.dumps(stages, ensure_ascii=False)};
        console.log(JSON.stringify(stages.map((stage) => ({{
          formulas: [false, true].map((isTaken) => formulaText(gradeFormula(stage, isTaken))),
          weights: [
            ...gradeRows(stage, false).flatMap((row) => [row, ...row.parts].map((r) => formatWeight(r.weight))),
            ...(stage.optional_exam ? [formatWeight(stage.optional_exam.weight)] : []),
          ],
        }}))));
    """
    run = subprocess.run(["bun", "-e", script], cwd=ROOT, capture_output=True, text=True, check=True)
    counted = iter(json.loads(run.stdout))
    for page in pages:
        sections = {s.anchor: s.text for s in pud_text.sections(page)}
        weights = []
        for _ in page.get("grading", []):
            site = next(counted)
            formulas = [formula.replace(pud_text.NBSP, " ") for formula in site["formulas"]]
            assert all(f"ценка = {formula}" in sections["grading"] for formula in formulas), page["id"]
            weights += [weight.replace(pud_text.NBSP, " ") for weight in site["weights"]]
        assert re.findall(r"\| ([\d,]+ %) \|$", sections.get("grading", ""), re.MULTILINE) == weights, page[
            "id"
        ]


def test_the_site_reads_the_data_of_every_syllabus(tmp_path: Path):
    """The shape is written twice: by the export in Python and by the schema the page parses it with."""
    pages = pud.load_all(CONTENT)
    data = tmp_path / "pud.json"
    photos = {
        teacher["photo"]: "/data/pud/photos/1.webp"
        for page in pages
        for teacher in page["teachers"]
        if "photo" in teacher
    }
    assert photos
    exported = {
        "index": pud.index_entries(pages),
        "pages": [pud_text.site_page(page, photos) for page in pages],
    }
    data.write_text(json.dumps(exported), encoding="utf-8")
    script = """
        import { PudIndexSchema, PudPageSchema } from "./web/src/domain/pud.ts";
        const { index, pages } = await Bun.file(process.argv.at(-1)).json();
        const unread = new Set();
        const compare = (sent, read) => {
          for (const [key, value] of Object.entries(sent)) {
            if (!(key in read)) unread.add(key);
            else if (typeof value === "object") compare(value, read[key]);
          }
        };
        compare(index, PudIndexSchema.parse(index));
        compare(pages, pages.map((page) => PudPageSchema.parse(page)));
        console.log(JSON.stringify([...unread].sort()));
    """
    run = subprocess.run(
        ["bun", "-e", script, str(data)], cwd=ROOT, capture_output=True, text=True, check=False
    )
    assert run.returncode == 0, run.stderr
    # The page needs none of these. A field renamed on one side only would show up here.
    assert json.loads(run.stdout) == ["aliases", "custom", "format"]


def test_the_split_of_hours_keeps_the_form_the_site_reads():
    volume = "volume: 304 часа, 68 — лекции\n"
    assert any("volume" in e for e in errors_of(MINIMAL + volume))
    assert errors_of(MINIMAL + 'volume: "304 часа: 68 — лекции, 236 — самостоятельная работа"\n') == []


def test_lint_reports_bad_file(demo: Path):
    put(demo, MINIMAL.replace("weight: 0.27", "weight: 0"))
    res = lint(demo)
    assert res.returncode == 1
    assert "pud/algebra.yaml" in res.stdout


def test_lint_checks_a_syllabus_passed_alone(demo: Path):
    put(demo, MINIMAL.replace("weight: 0.27", "weight: 0"))
    res = lint(demo, str(demo / pud.DIR / "algebra.yaml"))
    assert res.returncode == 1
    assert "pud/algebra.yaml" in res.stdout


def test_index_takes_total_hours_from_volume():
    page = {**load_text(MINIMAL), "volume": "304 часа: 68 — лекции, 236 — самостоятельная работа"}
    assert pud.index_entries([page])[0]["hours"] == 304
    assert "hours" not in pud.index_entries([{**page, "volume": "по выбору"}])[0]


def test_lecturers_come_first():
    text = MINIMAL.replace(
        "grading:", "  - { name: Дашков Евгений Владимирович, lecturer: true }\ngrading:", 1
    )
    names = [teacher["name"].split()[0] for teacher in load_text(text)["teachers"]]
    assert names == ["Дашков", "Михайлец"]


def _photo(fmt: str, color: str = "white") -> bytes:
    data = io.BytesIO()
    Image.new("RGB", (4, 4), color).save(data, format=fmt)
    return data.getvalue()


def test_photos_are_served_with_the_site(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    url = "https://www.hse.ru/org/persons/cimage"
    fetched = []

    def fetch(address: str) -> bytes:
        fetched.append(address)
        if address.endswith("/3"):
            raise TimeoutError("hse.ru is down")
        return _photo("JPEG") if address.endswith("/1") else b"<html>"

    monkeypatch.setattr(photos, "DIR", tmp_path / "cache")
    monkeypatch.setattr(photos, "fetch", fetch)
    src = tmp_path / "content"
    (src / pud.DIR).mkdir(parents=True)
    teachers = "".join(f'  - {{ name: Иванов Иван {n}, photo: "{url}/{n}" }}\n' for n in (1, 2, 3))
    text = re.sub(r"teachers:.*\n(?:[ -].*\n)*", f"teachers:\n{teachers}", MINIMAL)
    (src / pud.DIR / "algebra.yaml").write_text(text, encoding="utf-8")

    paths = BuildPaths.from_dirs(src)
    export_pud(paths, pud.load_all(src))
    out = paths.site / "pud"
    page = json.loads((out / "algebra.json").read_text(encoding="utf-8"))
    assert [t.get("photo") for t in page["teachers"]] == ["pud/photos/1.jpg", None, None]
    assert (out / "photos" / "1.jpg").read_bytes() == _photo("JPEG")

    fetched.clear()
    export_pud(paths, pud.load_all(src))
    assert f"{url}/1" not in fetched


def test_an_old_photo_is_fetched_again_and_kept_when_that_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    url = "https://www.hse.ru/org/persons/cimage/1"
    answers = [_photo("JPEG"), TimeoutError("hse.ru is down"), _photo("PNG")]

    def fetch(address: str) -> bytes:
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(photos, "DIR", tmp_path / "cache")
    monkeypatch.setattr(photos, "fetch", fetch)
    out = tmp_path / "out"
    assert photos.export([url], out) == {url: "1.jpg"}
    os.utime(tmp_path / "cache" / "1.jpg", (0, 0))
    assert photos.export([url], out) == {url: "1.jpg"}
    assert photos.export([url], out) == {url: "1.png"}
    assert photos.export([url], out) == {url: "1.png"}
    assert [path.name for path in (tmp_path / "cache").iterdir()] == ["1.png"]


@pytest.fixture
def photo_server() -> Iterator[tuple[str, dict[str, tuple[bytes, int | None]]]]:
    """An address and what it answers with: the body by path and the length it announces."""
    answers: dict[str, tuple[bytes, int | None]] = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            body, length = answers[self.path]
            self.send_response(200)
            if length is not None:
                self.send_header("Content-Length", str(length))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:
            pass

    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        yield f"http://127.0.0.1:{server.server_address[1]}", answers
        server.shutdown()
        thread.join()


def test_a_broken_photo_does_not_replace_the_cached_one(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    photo_server: tuple[str, dict[str, tuple[bytes, int | None]]],
):
    host, answers = photo_server
    monkeypatch.setattr(photos, "DIR", tmp_path / "cache")
    old, new = _photo("JPEG"), _photo("JPEG", "black")
    monkeypatch.setattr(photos, "MAX_BYTES", max(len(old), len(new)))
    cached = tmp_path / "cache" / "1.jpg"
    for body, length, kept in [
        (old, len(old), old),
        (new[:12], len(new), old),
        (new + b"x" * 200, len(new) + 200, old),
        (b"\xff\xd8\xff", None, old),
        (b"\x89PNG", None, old),
        (new, None, new),
    ]:
        answers["/1"] = (body, length)
        photos.export([f"{host}/1"], tmp_path / "out")
        assert cached.read_bytes() == kept
        os.utime(cached, (0, 0))


def test_an_interrupted_write_keeps_the_cached_photo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(photos, "DIR", tmp_path)
    monkeypatch.setattr(photos, "fetch", lambda _url: _photo("PNG"))
    (tmp_path / "1.jpg").write_bytes(_photo("JPEG"))
    os.utime(tmp_path / "1.jpg", (0, 0))

    def fail(path: Path, data: bytes) -> int:
        with path.open("wb") as f:
            f.write(data[:3])
        raise OSError("no space left")

    monkeypatch.setattr(Path, "write_bytes", fail)
    with pytest.raises(OSError, match="no space left"):
        photos.export(["https://www.hse.ru/org/persons/cimage/1"], tmp_path / "out")
    assert [(p.name, p.read_bytes()) for p in tmp_path.glob("*.*")] == [("1.jpg", _photo("JPEG"))]


def test_a_full_build_drops_removed_pages(demo_without_figures: Path):
    """A second build into the same directory must not leave data that the sources no longer have."""
    demo = demo_without_figures
    put(demo, MINIMAL)
    extra = demo / "extra" / "algebra" / "02_sep09_extra.md"
    extra.parent.mkdir(parents=True)
    note = (demo / "notes" / "algebra" / "02_sep09_gauss.md").read_text(encoding="utf-8")
    extra.write_text(note.replace("title:", "course_name: Алгебра\ntitle:", 1), encoding="utf-8")
    site = demo / "build" / "site-data"
    assert build(demo, "--no-pdf").returncode == 0
    page = site / "extra" / "algebra" / "02_sep09_extra"
    assert page.is_dir() and (site / "pud" / "algebra.json").is_file()
    extra.unlink()
    (demo / pud.DIR / "algebra.yaml").unlink()
    assert build(demo, "--no-pdf", "--only", "notes/algebra/02_sep09_gauss.md").returncode == 0
    assert page.is_dir() and (site / "pud" / "algebra.json").is_file()
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    assert not page.exists() and not (site / "pud").exists()
