"""Raised and lowered text in the plain text of the search indexes."""

import re

# The start of the text, the number of a table note or the back link that ends the previous footnote.
_NOTE_START_RE = re.compile(r"(?:^\s*|\]\s+|↩\ufe0e?\s*)$")


def script_to_text(tag: str, inner: str, before: str) -> str:
    """10<sup>2</sup> becomes 10^2: without the tag the text would read 102.

    The mark of a footnote in a table, <sup>[1]</sup>, reads well without the tag.
    So does a typed mark that opens a note, «[9] <sup>2</sup> Текст»: `before` is the text up to it.
    """
    inner = inner.strip()
    opens_note = tag == "sup" and _NOTE_START_RE.search(before) is not None
    if not inner or inner.startswith("[") or opens_note:
        return inner
    return ("^" if tag == "sup" else "_") + (inner if len(inner) == 1 else f"({inner})")
