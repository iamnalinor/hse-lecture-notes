"""What a syllabus says in words: labels for the site data, and the whole syllabus as Markdown.

The site draws `pud/<id>.json` with its own components. The Markdown of the page, the chat and the site search
have no such components, so they take the syllabus as the sections made here, from the same YAML.
"""

import copy
import dataclasses
import datetime as dt
import json
import math
import re
from collections.abc import Mapping

from .common import CONTENT
from .pud import EXAM, dated_works

ROUNDING_CLAUSE = json.loads((CONTENT / "legal/rounding-clause.json").read_text(encoding="utf-8"))
ROUNDING_URL = f"/legal/{ROUNDING_CLAUSE['slug']}/#{ROUNDING_CLAUSE['anchor']}"
SCOPE = "programs"  # the first segment of a page's path, `/programs/<id>/`
NBSP = "\u00a0"
MONTHS = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
]
ROUNDING = {
    "arithmetic": "Арифметическое",
    "floor": "Вниз, дробная часть отбрасывается",
    "floor_below_4": "Ниже 4,0 вниз, от 4,0 арифметическое",
}
FAILED_BLOCKING = (
    "Если оценка за блокирующую работу ниже порога, итог равен этой оценке, "
    "а если таких работ несколько — самой низкой из них."
)
# HSE rounds arithmetically when a syllabus does not say how (`/legal/popatkus/#p_14`).
DEFAULT_ROUNDING = "arithmetic"


@dataclasses.dataclass(frozen=True)
class Section:
    anchor: str  # an id on the page
    heading: str
    text: str  # Markdown without headings


def _day(iso: str) -> str:
    date = dt.date.fromisoformat(iso)
    return f"{date.day}{NBSP}{MONTHS[date.month - 1]}"


def _dates(first: str, last: str) -> str:
    if first == last:
        return _day(first)
    if first[:7] == last[:7]:
        return f"{int(first[8:])}–{_day(last)}"
    return f"{_day(first)} – {_day(last)}"


def _modules(first: int, last: int) -> str:
    """Two modules of one semester are named by it."""
    if first == last:
        return f"модуль {first}"
    if first % 2 == 1 and last == first + 1:
        return "в течение семестра"
    return f"модули {first}–{last}"


def when_label(when: dict) -> str:
    """Announced dates as they are, the rest by the module: a guessed date would be read as a real one."""
    match when:
        case {"date": date}:
            return _day(date)
        case {"dates": [first, last]}:
            return _dates(first, last)
        case {"deadline": date}:
            return f"до {_day(date)}"
        case {"modules": [first, last]}:
            return _modules(first, last)
        case {"session": module}:
            return f"сессия модуля {module}"
        case {"end_of": module}:
            return f"конец модуля {module}"
    raise ValueError(f"unknown time of a work: {when}")


def semester_number(stage: dict) -> int:
    return (stage["modules"][1] + 1) // 2


def semester(stage: dict) -> str:
    return f"{semester_number(stage)} семестр"


def _course_grade(page: dict) -> str:
    if page["final"] == "last":
        return f"Равна оценке за {semester(page['grading'][-1])}"
    return "Среднее двух семестров, округляется в пользу студента"


def _rounded_works(stage: dict) -> str:
    """Works whose own marks are rounded before they are weighed, as a sentence after the rounding of the grade."""
    names = [el["name"] for el in stage["elements"] if el.get("rounded")]
    return f". До целого округляют и оценки за работы: {', '.join(names)}" if names else ""


def site_page(page: dict, photo_paths: Mapping[str, str]) -> dict:
    """The page data of the site: times, rounding and the course grade are already words.

    `rounding_mode` keeps the rounding for the calculator.

    `photo_paths` maps the address of a teacher's photo to its copy on the site; a photo without one is left out.
    """
    data = copy.deepcopy(page)
    for stage in data.get("grading", []):
        stage["rounding_by_default"] = "rounding" not in stage
        stage["rounding_mode"] = stage.get("rounding", DEFAULT_ROUNDING)
        stage["rounding"] = ROUNDING[stage["rounding_mode"]] + _rounded_works(stage)
        for work in dated_works(stage):
            if "when" in work:
                work["when"] = when_label(work["when"])
    if "final" in data:
        data["final"] = _course_grade(page)
    for teacher in data["teachers"]:
        photo = photo_paths.get(teacher.pop("photo", ""))
        if photo is not None:
            teacher["photo"] = photo
    return data


def _decimal(value: float) -> str:
    return f"{round(value, 6):g}".replace(".", ",")


def _tenths(count: float) -> float:
    """One decimal place, halves up, as `Math.round` of the site does (`web/src/domain/pud-grading.ts`)."""
    return math.floor(count + 0.5) / 10


def _percent(weight: float) -> str:
    return f"{_decimal(_tenths(weight * 1000))} %"


def _formula(stage: dict) -> list[str]:
    coefficient = _percent if stage.get("in_points") else _decimal
    works = " + ".join(f"{coefficient(el['weight'])} · {el['name']}" for el in stage["elements"])
    exam = stage.get("optional_exam")
    if exam is None:
        return [f"Оценка = {works}"]
    enough = f"{_decimal(exam['skip_from'])}{' после округления' if exam.get('skip_rounded') else ''}"
    skipped = (
        f"{exam['skip_grade']}, если {works} ≥ {enough}"
        if "skip_grade" in exam
        else f"{works}. Экзамен можно не сдавать, если это не ниже {enough}"
    )
    share = 1 - exam["weight"]
    taken = f"{_decimal(exam['weight'])} · {EXAM}"
    if share > 1e-9:
        taken = f"{_decimal(share)} · ({works}) + {taken}"
    if exam.get("skip_needs_all"):
        skipped += " и нет пропущенных работ"
    return [f"Без экзамена: оценка = {skipped}.", f"С экзаменом: оценка = {taken}."]


def _work_rows(el: dict) -> list[str]:
    details = [
        *(["по желанию"] if "skip_from" in el else []),
        *([f"максимум {_decimal(el['input_max'])}"] if "input_max" in el else []),
        *(
            [f"блокирующий, порог {_tenths(el['threshold'] * 100):.1f}".replace(".", ",")]
            if el.get("blocking")
            else []
        ),
        *([el["note"]] if "note" in el else []),
    ]
    name = f"{el['name']} ({'; '.join(details)})" if details else el["name"]
    parts = el.get("parts", [])
    dated_by_parts = parts and all("when" in part for part in parts)
    when = when_label(el["when"]) if "when" in el and not dated_by_parts else ""
    rows = [f"| {name} | {when} | {_percent(el['weight'])} |"]
    rows += [
        f"| — {part['name']} | {when_label(part['when']) if 'when' in part else ''} "
        f"| {_percent(el['weight'] / len(parts))} |"
        for part in parts
    ]
    return rows


def _stage(stage: dict) -> str:
    exam = stage.get("optional_exam")
    works = [row for el in stage["elements"] for row in _work_rows(el)]
    if exam is not None:
        works.extend(_work_rows({**exam, "name": EXAM}))
    rounding = ROUNDING[stage.get("rounding", DEFAULT_ROUNDING)].lower()
    if stage.get("sum_rounded_up"):
        rounding = f"сумма — вверх до сотых, как в ведомости курса, затем {rounding}"
    source = "" if "rounding" in stage else f" ([по ПОПАТКУС]({ROUNDING_URL}))"
    return "\n\n".join(
        [
            *_formula(stage),
            "\n".join(["| Элемент | Когда | Вес |", "|---|---|---|", *works]),
            *(["Веса работ в таблице — для тех, кто не идет на экзамен."] if exam is not None else []),
            *([FAILED_BLOCKING] if any(el.get("blocking") for el in stage["elements"]) else []),
            f"Округление: {rounding}{source}{_rounded_works(stage)}.",
        ]
    )


def _grading(page: dict) -> str:
    stages = page["grading"]
    if len(stages) == 1:
        return _stage(stages[0])
    named = [f"**{semester(stage)}.**\n\n{_stage(stage)}" for stage in stages]
    return "\n\n".join([*named, f"Оценка за курс: {_course_grade(page).lower()}."])


def _about(page: dict) -> str:
    first, last = page["modules"]
    kind = "научно-исследовательский семинар по выбору" if page.get("group") == "nis" else page["status"]
    credits = page["credits"]
    word = "кредит" if credits == 1 else "кредита" if 2 <= credits <= 4 else "кредитов"
    facts = [
        "Программа учебной дисциплины (ПУД), 1 курс ПИ ФКН ВШЭ, 2026/27",
        kind,
        f"модуль {first}" if first == last else f"модули {first}–{last}",
        *([f"{credits} {word}"] if credits else []),
        *([page["volume"]] if "volume" in page else []),
    ]
    teachers = [f"{t['name']} (лектор)" if t.get("lecturer") else t["name"] for t in page["teachers"]]
    return "\n\n".join(
        [
            f"{', '.join(facts)}.",
            *([page["summary"].strip()] if "summary" in page else []),
            *([f"Язык: {page['language']}."] if "language" in page else []),
            *([f"Преподаватели: {', '.join(teachers)}."] if teachers else []),
            f"[Курс на hse.ru]({page['card']})",
        ]
    )


def _rules(page: dict) -> str:
    return "\n\n".join(
        "\n".join([f"**{rule['title']}.**", "", *(f"- {item}" for item in rule["items"])])
        for rule in page["rules"]
    )


def _content(page: dict) -> str:
    return "\n".join(
        f"{n}. {section['title']}{': ' + section['topics'] if 'topics' in section else ''}"
        for n, section in enumerate(page["sections"], start=1)
    )


def sections(page: dict) -> list[Section]:
    """The syllabus in the order of its page."""
    found = [Section("about", "О курсе", _about(page))]
    if "grading" in page:
        found.append(Section("grading", "Оценка", _grading(page)))
    if page.get("rules"):
        found.append(Section("rules", "Как сдавать", _rules(page)))
    if page.get("sections"):
        found.append(Section("topics", "Содержание", _content(page)))
    return [dataclasses.replace(section, text=section.text.replace(NBSP, " ")) for section in found]


def keywords(page: dict) -> str:
    """The words a student looks the course up by, apart from its title."""
    seminar = ["НИС"] if page.get("group") == "nis" else []
    return " ".join([*page.get("aliases", []), *seminar, "ПУД программа учебной дисциплины"])


def plain(text: str) -> str:
    """The text of a section on one line, without Markdown marks."""
    text = re.sub(r"^\|[-|]+\|$", "", text, flags=re.MULTILINE)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    return " ".join(re.sub(r"\*\*|\||^- ", " ", text, flags=re.MULTILINE).split())


def full_title(page: dict) -> str:
    return f"{page['title']}: программа учебной дисциплины"


def body(page: dict) -> str:
    return "\n\n".join(f"# {s.heading} {{#{s.anchor}}}\n\n{s.text}" for s in sections(page))


def markdown(page: dict) -> str:
    title = json.dumps(full_title(page), ensure_ascii=False)
    return f"---\ntitle: {title}\nsource: {page['card']}\n---\n\n{body(page)}\n"
