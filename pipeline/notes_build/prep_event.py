"""The event a prep page is for: its days come from the course syllabus, `content/pud/<course>.yaml`.

Front matter `event: { semester: 1, work: КР-1 }` names a work of the syllabus, so a day is written in one place
only. A quiz has no work of its own there: its page keeps `date` and `active_until` (`context/markup.md` §11).
"""

import dataclasses
from pathlib import Path

from . import pud, pud_text
from .common import BuildError, Doc


class EventError(Exception):
    pass


@dataclasses.dataclass(frozen=True)
class Event:
    """`first` and `last` are the announced days (ISO), None until then; `label` is the time in words."""

    first: str | None
    last: str | None
    label: str
    # Place among the undated events: the module, then the place in it.
    order: tuple[int, int] | None = None


def _event(when: dict) -> Event:
    label = pud_text.when_label(when)
    match when:
        case {"date": day}:
            return Event(day, day, label)
        case {"dates": [first, last]}:
            return Event(first, last, label)
        case {"modules": [_, module]}:
            return Event(None, None, label, (module, 0))
        case {"end_of": module}:
            return Event(None, None, label, (module, 1))
        case {"session": module}:
            return Event(None, None, label, (module, 2))
    raise EventError(f"the syllabus gives a deadline, not the time of an event ({label})")


def load(src: Path, course: str, ref: object) -> Event:
    """Resolve the front matter `event` of a page of `course`."""
    if not (
        isinstance(ref, dict)
        and ref.keys() == {"semester", "work"}
        and type(ref["semester"]) is int
        and isinstance(ref["work"], str)
    ):
        raise EventError(f"event={ref!r} must be {{ semester: <number>, work: <name in the syllabus> }}")
    path = src / pud.DIR / f"{course}.yaml"
    if not path.exists():
        raise EventError(f"event: no syllabus {pud.DIR.as_posix()}/{path.name}")
    try:
        page = pud.load(path)
    except pud.PudError as e:
        raise EventError(f"event: {e}") from e
    times: dict[str, dict] = {}
    for stage in page.get("grading", []):
        if pud_text.semester_number(stage) != ref["semester"]:
            continue
        for name, when in pud.work_times(stage):
            if times.setdefault(name, when) != when and name == ref["work"]:
                raise EventError(
                    f"event: {pud.DIR.as_posix()}/{path.name} has several works {name!r} "
                    f"in semester {ref['semester']} at different times"
                )
    if ref["work"] not in times:
        known = ", ".join(times) or "none"
        raise EventError(
            f"event: no work {ref['work']!r} in semester {ref['semester']} of {pud.DIR.as_posix()}/{path.name}"
            f" (there are: {known})"
        )
    return _event(times[ref["work"]])


def of_doc(doc: Doc) -> Event | None:
    """The event of a prep page that names one; a broken reference fails the build of the page."""
    if doc.kind != "prep" or "event" not in doc.meta:
        return None
    try:
        return load(doc.src, doc.course, doc.meta["event"])
    except EventError as e:
        raise BuildError(f"{doc.rel}: {e}") from e


def pandoc_args(event: Event | None) -> list[str]:
    """Give the filter the days it otherwise reads from the front matter."""
    if event is None or event.first is None:
        return []
    return ["-M", f"date={event.first}", "-M", f"active_until={event.last}"]
