import re
import unicodedata
from collections.abc import Callable
from itertools import accumulate

MIN_SIZE = 54
MAX_LINES = 4
ORPHAN_PENALTY = 10_000
BREAKS = re.compile(r"(?<= )(?=\S)|(?<=[–—-])(?=[^\W\d_])")
SHORT_WORDS = re.compile(
    r"(?<!\S)([авикосу]|без|во|до|за|из|на|не|об|от|по|под|при|со|над) (?=\S)", re.IGNORECASE
)

type Measure = Callable[[str], float]
type MeasureAtSize = Callable[[str, int], float]
type Layout = tuple[int, float, list[str]]


def graphemes(text: str) -> list[str]:
    clusters: list[str] = []
    for char in text:
        if clusters and (unicodedata.combining(char) or char == "\ufe0f"):
            clusters[-1] += char
        else:
            clusters.append(char)
    return clusters


def split_word(part: str) -> list[str]:
    """Graphemes of an over-width word; its trailing space stays with the last one, never alone."""
    word = part.rstrip()
    pieces = graphemes(word)
    pieces[-1] += part[len(word) :]
    return pieces


def breakable_parts(text: str, width: int, measure: Measure) -> list[str]:
    return [
        piece
        for part in BREAKS.split(text)
        for piece in (split_word(part) if measure(part.rstrip()) > width else [part])
    ]


def wrap_title(text: str, width: int, measure: Measure) -> list[str]:
    lines: list[str] = []
    line = ""
    for part in breakable_parts(text, width, measure):
        candidate = line + part
        if line and measure(candidate.rstrip()) > width:
            lines.append(line.rstrip())
            line = part
        else:
            line = candidate
    return [*lines, line.rstrip()]


def best_ending_at(
    end: int, parts: list[str], layouts: list[Layout | None], width: int, measure: Measure
) -> Layout | None:
    best = None
    for start in range(end):
        preceding = layouts[start]
        if preceding is None:
            continue
        line = "".join(parts[start:end]).rstrip()
        gap = width - measure(line)
        if gap < 0:
            continue
        count, cost, lines = preceding
        is_orphan = end == len(parts) and start == end - 1 and len(parts) > 3
        score = (count + 1, cost + gap**2 + ORPHAN_PENALTY * is_orphan)
        if best is None or score < best[:2]:
            best = (*score, [*lines, line])
    return best


def balance(text: str, width: int, measure: Measure) -> list[str]:
    parts = breakable_parts(text, width, measure)
    layouts: list[Layout | None] = [(0, 0, [])]
    for end in range(1, len(parts) + 1):
        layouts.append(best_ending_at(end, parts, layouts, width, measure))
    best = layouts[-1]
    return best[2] if best is not None else wrap_title(text, width, measure)


def fits(text: str, width: int, measure: Measure) -> bool:
    lines = wrap_title(text, width, measure)
    return len(lines) <= MAX_LINES and all(measure(line) <= width for line in lines)


def shorten(title: str, width: int, measure: Measure) -> list[str]:
    first_word = title.split(" ", 1)[0]
    first_word_ends = accumulate(map(len, graphemes(first_word)[:-1]), initial=0)
    ends = [*first_word_ends, *(match.start() for match in re.finditer(r" +", title))]
    for end in reversed(ends):
        prefix = title[:end].rstrip(" .,:;!?…–—-\u00a0") + "…"
        if fits(prefix, width, measure):
            return balance(prefix, width, measure)
    return ["…"]


def fit_title(
    text: str, width: int, start_size: int, measure_at_size: MeasureAtSize
) -> tuple[int, list[str]]:
    title = SHORT_WORDS.sub(r"\1" + "\u00a0", text.strip())
    minimum = min(MIN_SIZE, start_size)
    for size in range(start_size, minimum - 1, -2):

        def measure(line: str, size: int = size) -> float:
            return measure_at_size(line, size)

        if fits(title, width, measure):
            return size, balance(title, width, measure)
    return minimum, shorten(title, width, lambda line: measure_at_size(line, minimum))
