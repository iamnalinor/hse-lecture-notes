"""Fetch and parse HSE document pages (https://www.hse.ru/docs/<id>.html).

Required fields: the main "Скачать" DOCX URL and appendix DOCX links.
Optional (best-effort) metadata: official title, adoption/effective dates, amendment orders,
scope note, and active/expired status — used for display and PR summaries without making sync brittle.

The status is `None` when the page has no line about it. The sync then keeps the status it already knows, so a
document marked as expired becomes active again only when the page says so.
"""

from __future__ import annotations

import dataclasses
import datetime as dt
import re
import time
import urllib.parse
import urllib.request
from html.parser import HTMLParser

USER_AGENT = "hse-lecture-notes-sync/1.0 (+https://hse.nalinor.dev)"
_TIMEOUT_SEC = 30
_RETRIES = 3
_HSE_HOSTS = {"www.hse.ru", "hse.ru"}

_DATE_RE = re.compile(r"\b(\d{1,2})\.(\d{2})\.(\d{4})\b")
_APP_NUM_RE = re.compile(r"^Приложение\s+(\d+)\b", re.IGNORECASE)
_ORDER_NUM_RE = re.compile(r"№\s*([0-9A-Za-zА-Яа-я./-]+)")
_STATUS_RE = re.compile(
    r"^(?:Статус(?:\s+документа)?\s*[:–—-]?\s*)?"
    r"(?:(?:Документ|(?:Настоящ\w+\s+)?(?:Положение|Порядок|Регламент|Правила|Приказ))\s+)?"
    r"(?:(?P<expired>утратил[аои]?\s+силу|не\s+действу[ею]т|недействующ\w+)|(?P<active>действу[ею]т|действующ\w+))"
    # What follows may be a date or a ground, but not the name of another document.
    r"(?=\s*(?:$|[.,;(]|(?:с|до)\s+\d|\d|на\s+основании|в\s+связи|согласно|приказом))",
    re.IGNORECASE,
)
_EXPIRED_TITLE_RE = re.compile(
    r"[(,.]\s*(?:утратил[аои]?\s+силу|не\s+действу[ею]т)\b[^)]*\)?$", re.IGNORECASE
)
_OTHER_DOCUMENTS = ("Приложения к документу", "Изменения", "Связанные документы", "Копия документа")
_SIZE_RE = re.compile(r"\((?:DOCX|PDF|DOC|RTF)[^)]*\)", re.IGNORECASE)


@dataclasses.dataclass(frozen=True)
class AppendixLink:
    number: int | None
    title: str
    url: str
    size: str = ""


@dataclasses.dataclass(frozen=True)
class AmendmentInfo:
    date: str | None
    number: str | None
    title: str
    url: str


@dataclasses.dataclass(frozen=True)
class HsePageInfo:
    url: str
    official_title: str
    download_url: str
    adopted_date: str | None = None
    effective_date: str | None = None
    last_amendment_date: str | None = None
    status: str | None = None
    scope_note: str = ""
    amendments: list[AmendmentInfo] = dataclasses.field(default_factory=list)
    appendices: list[AppendixLink] = dataclasses.field(default_factory=list)


def encode_url(url: str) -> str:
    """Percent-encode non-ASCII characters and spaces in URL paths."""
    parts = urllib.parse.urlsplit(url)
    path = urllib.parse.quote(urllib.parse.unquote(parts.path), safe="/:@!$&'()*+,;=-._~")
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, path, parts.query, parts.fragment))


def _official_url(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != "https" or parts.netloc.lower() not in _HSE_HOSTS:
        raise ValueError(f"Expected an official HTTPS HSE URL: {url}")
    return url


class _HseRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, _official_url(newurl))


def fetch_bytes(url: str) -> bytes:
    """Download URL with retry for transient network errors."""
    target = encode_url(_official_url(url))
    opener = urllib.request.build_opener(_HseRedirects())
    last_err: Exception | None = None
    for attempt in range(_RETRIES):
        try:
            req = urllib.request.Request(target, headers={"User-Agent": USER_AGENT})
            with opener.open(req, timeout=_TIMEOUT_SEC) as resp:
                return resp.read()
        except Exception as exc:
            last_err = exc
            if attempt + 1 < _RETRIES:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}") from last_err


def _iso_date(text: str) -> str | None:
    m = _DATE_RE.search(text)
    if not m:
        return None
    day, month, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return dt.date(year, month, day).isoformat()
    except ValueError:
        return None


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\xa0", " ")).strip()


class _PageScanner(HTMLParser):
    """Lightweight DOM-free extractor of headings, links, and flat text lines from HSE doc pages."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.h1_parts: list[str] = []
        self._in_h1 = False
        self._skip_depth = 0
        self._in_link_href: str | None = None
        self._link_parts: list[str] = []
        self.links: list[tuple[str, str, int]] = []  # (text, href, line_index)
        self.lines: list[str] = []
        self.unlinked_lines: list[str] = []
        self._unlinked: list[str] = []
        self._cur_line: list[str] = []

    def _flush_line(self) -> None:
        text = _clean("".join(self._cur_line))
        if text:
            self.lines.append(text)
            self.unlinked_lines.append(_clean("".join(self._unlinked)))
        self._unlinked = []
        self._cur_line = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("script", "style", "noscript"):
            self._skip_depth += 1
            return
        if self._skip_depth:
            return
        if tag in ("p", "div", "li", "tr", "br", "h1", "h2", "h3", "h4", "dt", "dd", "section"):
            self._flush_line()
        if tag == "h1":
            self._in_h1 = True
        elif tag == "a":
            href = dict(attrs).get("href") or ""
            self._in_link_href = href
            self._link_parts = []

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "noscript"):
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        if self._skip_depth:
            return
        if tag == "h1":
            self._in_h1 = False
            self._flush_line()
        elif tag == "a" and self._in_link_href is not None:
            text = _clean("".join(self._link_parts))
            self.links.append((text, self._in_link_href, len(self.lines)))
            self._in_link_href = None
            self._link_parts = []
        elif tag in ("p", "div", "li", "tr", "h2", "h3", "h4", "dt", "dd", "section"):
            self._flush_line()

    def handle_data(self, data: str) -> None:
        if self._skip_depth:
            return
        if self._in_h1:
            self.h1_parts.append(data)
        if self._in_link_href is not None:
            self._link_parts.append(data)
        self._unlinked.append(data if self._in_link_href is None else re.sub(r"\S", "#", data))
        self._cur_line.append(data)

    def finalize(self) -> None:
        self._flush_line()


def _abs_url(base: str, href: str) -> str:
    return _official_url(urllib.parse.urljoin(base, href))


def _extract_label_date(lines: list[str], label_prefix: str) -> str | None:
    for i, line in enumerate(lines):
        if line.startswith(label_prefix):
            same = _iso_date(line)
            if same:
                return same
            if i + 1 < len(lines):
                return _iso_date(lines[i + 1])
    return None


def _extract_scope_note(lines: list[str]) -> str:
    for i, line in enumerate(lines):
        if line.startswith("Действие Положения распространяется на"):
            rest = line
            if i + 1 < len(lines) and len(lines[i + 1]) > 20 and not lines[i + 1].startswith("Приложения"):
                rest = f"{rest} {lines[i + 1]}"
            return _clean(rest)
    return ""


def _extract_appendices(base_url: str, scanner: _PageScanner) -> list[AppendixLink]:
    start_idx = next((i for i, ln in enumerate(scanner.lines) if ln.startswith("Приложения к документу")), -1)
    if start_idx == -1:
        return []
    end_idx = len(scanner.lines)
    for i in range(start_idx + 1, len(scanner.lines)):
        if scanner.lines[i].startswith(
            (
                "Изменения",
                "Копия документа, заверенная электронной подписью",
                "Связанные документы",
            )
        ):
            end_idx = i
            break
    seen: set[str] = set()
    result: list[AppendixLink] = []
    links = [
        (text, href, i) for text, href, i in scanner.links if start_idx <= i < end_idx and "/data/" in href
    ]
    for (text, href, line_idx), (_, _, next_idx) in zip(links, [*links[1:], ("", "", end_idx)], strict=False):
        if not (start_idx <= line_idx < end_idx):
            continue
        if "/data/" not in href or href.lower().endswith(".sig"):
            continue
        full_url = _abs_url(base_url, href)
        if full_url in seen:
            continue
        seen.add(full_url)
        num_m = _APP_NUM_RE.match(text)
        num = int(num_m.group(1)) if num_m else None
        size = ""
        for line in scanner.lines[line_idx : min(line_idx + 2, next_idx)]:
            if sm := _SIZE_RE.search(line):
                size = sm.group(0).strip("()")
                break
        result.append(AppendixLink(number=num, title=text, url=full_url, size=size))
    return result


def _extract_amendments(base_url: str, scanner: _PageScanner) -> list[AmendmentInfo]:
    start_idx = next((i for i, ln in enumerate(scanner.lines) if ln == "Изменения"), -1)
    if start_idx == -1:
        return []
    end_idx = len(scanner.lines)
    for i in range(start_idx + 1, len(scanner.lines)):
        if scanner.lines[i].startswith(
            ("Копия документа, заверенная электронной подписью", "Связанные документы", "Нашли опечатку")
        ):
            end_idx = i
            break
    amendments: list[AmendmentInfo] = []
    links = [
        (text, href, i)
        for text, href, i in scanner.links
        if start_idx <= i < end_idx and "/data/" in href and not href.lower().endswith(".sig")
    ]
    for (text, href, line_idx), (_, _, next_idx) in zip(links, [*links[1:], ("", "", end_idx)], strict=False):
        if "Выписка" in text or "протокол" in text.lower():
            continue
        window = " ".join(scanner.lines[line_idx : min(next_idx, line_idx + 4)])
        date = _iso_date(window)
        num_m = _ORDER_NUM_RE.search(window)
        amendments.append(
            AmendmentInfo(
                date=date,
                number=num_m.group(1) if num_m else None,
                title=text,
                url=_abs_url(base_url, href),
            )
        )
    return amendments


def _extract_status(title: str, scanner: _PageScanner) -> str | None:
    """Read the status from its own line; links and the lists of other documents do not count."""
    if _EXPIRED_TITLE_RE.search(title):
        return "expired"
    for line, unlinked in zip(scanner.lines, scanner.unlinked_lines, strict=True):
        if line.startswith(_OTHER_DOCUMENTS):
            break
        # A link may supply the grounds for expiry, but not the status itself.
        if (match := _STATUS_RE.match(line)) and unlinked.startswith(match[0]):
            return "expired" if match["expired"] else "active"
    return None


def parse_hse_page(url: str, html_text: str) -> HsePageInfo:
    """Parse an HSE document HTML page into required download URLs and optional metadata."""
    scanner = _PageScanner()
    scanner.feed(html_text)
    scanner.finalize()

    official_title = _clean("".join(scanner.h1_parts))
    download_url = ""
    for text, href, _ in scanner.links:
        if text == "Скачать" and "/data/" in href and not href.lower().endswith(".sig"):
            download_url = _abs_url(url, href)
            break
    if not download_url:
        raise ValueError(f"Could not find 'Скачать' document link on {url}")

    adopted = _extract_label_date(scanner.lines, "Дата принятия:")
    effective = _extract_label_date(scanner.lines, "Вступил в силу:")
    amendments = _extract_amendments(url, scanner)
    amendment_dates = sorted([a.date for a in amendments if a.date], reverse=True)
    last_amendment = amendment_dates[0] if amendment_dates else None

    return HsePageInfo(
        url=url,
        official_title=official_title,
        download_url=download_url,
        adopted_date=adopted,
        effective_date=effective,
        last_amendment_date=last_amendment,
        status=_extract_status(official_title, scanner),
        scope_note=_extract_scope_note(scanner.lines),
        amendments=amendments,
        appendices=_extract_appendices(url, scanner),
    )
