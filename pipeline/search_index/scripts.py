"""Raised and lowered text in the plain text of the search indexes."""


def script_to_text(tag: str, inner: str) -> str:
    """10<sup>2</sup> becomes 10^2: without the tag the text would read 102.

    The mark of a footnote in a table, <sup>[1]</sup>, reads well without the tag.
    """
    inner = inner.strip()
    if not inner or inner.startswith("["):
        return inner
    return ("^" if tag == "sup" else "_") + (inner if len(inner) == 1 else f"({inner})")
