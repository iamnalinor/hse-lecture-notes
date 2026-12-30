import re
from html.parser import HTMLParser

from notes_build import pud_text

from .scripts import script_to_text

BLOCK_TAGS = {"p", "div", "li", "section", "br", "td", "th", "tr", "figcaption", "summary", "blockquote"}
SEARCH_SKIP = {"nb-answers", "nb-solution"}
VOID_TAGS = {"br", "img", "hr", "input"}


class SearchChunks(HTMLParser):
    """Extract searchable text under the nearest section or block anchor.

    Keep inline math in dollar delimiters. Skip display math, answers, and theory copies of lecture blocks.
    """

    def __init__(self) -> None:
        super().__init__()
        self.chunks: dict[str, dict] = {}
        self.stack: list[tuple[str, str | None]] = []
        self.anchors: list[str] = []
        self.heading = 0
        self.skip = 0
        self.scripts: list[tuple[list[str], int]] = []  # Where the text of each open <sup> or <sub> begins.

    def _target(self) -> list[str] | None:
        if self.skip or not self.anchors:
            return None
        return self.chunks[self.anchors[-1]]["heading" if self.heading else "text"]

    def handle_starttag(self, tag, attrs):
        if tag in BLOCK_TAGS or re.fullmatch(r"h[1-6]", tag):
            self.handle_data(" ")
        a = dict(attrs)
        classes = (a.get("class") or "").split()
        role = None
        if SEARCH_SKIP & set(classes) or (a.get("id") or "").startswith("reg-"):
            self.skip += 1
            role = "skip"
        elif a.get("id") and (tag == "section" or {"nb", "clause", "legal-table"} & set(classes)):
            self.anchors.append(a["id"])
            entry = self.chunks.setdefault(a["id"], {"heading": [], "text": []})
            if "clause" in classes:
                if num := a.get("data-number"):
                    entry["heading"].append(f"П. {num}")
                elif term := a.get("data-term"):
                    entry["heading"].append(term)
            elif "legal-table" in classes and (label := a.get("data-table-label")):
                entry["heading"].append(label)
            elif "footnotes" in classes:
                entry["heading"].append("Сноски")
            role = "anchor"
        elif re.fullmatch(r"h[1-6]", tag) or (
            "nb-name" in classes and self.anchors and not self.chunks[self.anchors[-1]]["heading"]
        ):
            self.heading += 1
            role = "heading"
        elif tag == "math":
            self.skip += 1
            role = "skip" if a.get("display") == "block" else "mathml_inline"
        elif (
            tag == "annotation"
            and a.get("encoding") == "application/x-tex"
            and any(r == "mathml_inline" for _, r in self.stack)
            and not any(r == "skip" for _, r in self.stack)
        ):
            self.skip -= 1
            self.handle_data("$")
            role = "mathml_tex"
        elif "math" in classes and "display" in classes:
            self.skip += 1
            role = "skip"
        elif "math" in classes:
            self.handle_data("$")
            role = "math"
        elif "footnote-ref" in classes:
            # The number of a footnote would read as a part of the word or the formula before it.
            self.skip += 1
            role = "skip"
        elif tag in ("sup", "sub") and (target := self._target()) is not None:
            self.scripts.append((target, len(target)))
            role = "script"
        if tag not in VOID_TAGS:
            self.stack.append((tag, role))

    def handle_endtag(self, tag):
        if tag in VOID_TAGS:
            return
        if tag in BLOCK_TAGS:
            self.handle_data(" ")
        while self.stack:
            open_tag, role = self.stack.pop()
            if role == "anchor":
                self.anchors.pop()
            elif role == "heading":
                self.heading -= 1
            elif role in ("skip", "mathml_inline"):
                self.skip -= 1
            elif role == "mathml_tex":
                self.handle_data("$")
                self.skip += 1
            elif role == "math":
                self.handle_data("$")
            elif role == "script":
                target, start = self.scripts.pop()
                target[start:] = [script_to_text(open_tag, "".join(target[start:]), "".join(target[:start]))]
            if open_tag == tag:
                break

    def handle_data(self, data):
        if (target := self._target()) is not None:
            target.append(data)


def squash(parts: list[str]) -> str:
    text = re.sub(r"\s+", " ", "".join(parts)).strip()
    text = re.sub(r"\$\s*(.*?)\s*\$", r"$\1$", text)
    return re.sub(r"\s+([,.;:!?)])", r"\1", text)


def search_entries(course: str, doc: str, lecture: int, fragment: str) -> list[dict]:
    parser = SearchChunks()
    parser.feed(fragment)
    entries = []
    for anchor, chunk in parser.chunks.items():
        heading, text = squash(chunk["heading"]), squash(chunk["text"])
        if heading or text:
            entries.append(
                {
                    "course": course,
                    "doc": doc,
                    "lecture": lecture,
                    "anchor": anchor,
                    "heading": heading,
                    "text": text,
                }
            )
    return entries


def legal_search_entries(
    slug: str,
    short_title: str,
    title: str,
    aliases: list[str],
    fragment: str,
    *,
    official_title: str | None = None,
) -> list[dict]:
    """Extract top-level document entry plus section/clause entries for a legal document."""
    alias_text = " ".join(aliases)
    excerpt = squash([title, " ", alias_text])
    # Older clients search text directly, so keep the official title there.
    text = squash([official_title, " ", alias_text]) if official_title else excerpt
    entries: list[dict] = [
        {
            "course": "legal",
            "doc": slug,
            "lecture": 0,
            "anchor": "",
            "heading": short_title,
            "text": text,
            **({"excerpt": excerpt} if excerpt != text else {}),
        }
    ]
    entries.extend(search_entries("legal", slug, 0, fragment))
    return entries


def prep_search_entry(meta: dict, syllabus: dict | None) -> dict:
    """The page itself: its sections do not have the name of the event or of the course in their text."""
    course = [syllabus["title"], *syllabus.get("aliases", [])] if syllabus else []
    return {
        "course": meta["course"],
        "doc": meta["week_id"],
        "lecture": meta["lecture"],
        "anchor": "",
        "heading": meta["title"],
        "text": " ".join([*course, meta.get("quiz_topic") or ""]).strip(),
        "excerpt": "",
    }


def syllabus_search_entries(page: dict) -> list[dict]:
    """One entry per section of a syllabus page, found by the short names of the course as well."""
    return [
        {
            "course": pud_text.SCOPE,
            "doc": page["id"],
            "lecture": 0,
            "anchor": section.anchor,
            "heading": page["title"] if section.anchor == "about" else section.heading,
            "text": squash([" ".join([pud_text.keywords(page), page["title"]])]),
            "excerpt": pud_text.plain(section.text),
            "course_name": page["title"],
        }
        for section in pud_text.sections(page)
    ]
