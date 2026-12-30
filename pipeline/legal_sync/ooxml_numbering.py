"""Deterministic OOXML numbering resolver (word/numbering.xml + word/styles.xml).

Computes exact Word paragraph list/clause markers (1.1., 4.12., II., а), •) without
relying on LibreOffice or external binaries.
"""

from __future__ import annotations

import dataclasses
import re
import xml.etree.ElementTree as ET

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
W = f"{{{W_NS}}}"

_RUSSIAN_LOWER = "абвгдежзиклмнопрстуфхцчшщэюя"
_ROMAN_PAIRS = (
    (1000, "M"),
    (900, "CM"),
    (500, "D"),
    (400, "CD"),
    (100, "C"),
    (90, "XC"),
    (50, "L"),
    (40, "XL"),
    (10, "X"),
    (9, "IX"),
    (5, "V"),
    (4, "IV"),
    (1, "I"),
)
_PLACEHOLDER_RE = re.compile(r"%(\d)")
_DASH_BULLETS = frozenset("-–—−⎯\uf02d")  # The last one is the dash of the Symbol font.


@dataclasses.dataclass(frozen=True)
class LevelSpec:
    ilvl: int
    start: int
    num_fmt: str
    lvl_text: str
    lvl_restart: int | None  # None = default (ilvl - 1); 0 = never restart; k >= 1 = restart on level k-1


@dataclasses.dataclass(frozen=True)
class ListMarker:
    text: str
    is_bullet: bool
    ilvl: int
    num_fmt: str
    is_dash: bool = False  # Word turns a typed «- » into a bullet that looks like a dash.


def _to_roman(n: int) -> str:
    if n <= 0:
        return str(n)
    out: list[str] = []
    rem = n
    for value, symbol in _ROMAN_PAIRS:
        while rem >= value:
            out.append(symbol)
            rem -= value
    return "".join(out)


def _to_alpha(n: int, alphabet: str) -> str:
    if n <= 0:
        return str(n)
    repeat, index = divmod(n - 1, len(alphabet))
    return alphabet[index] * (repeat + 1)


def format_counter(n: int, num_fmt: str) -> str:
    """Format a single integer level counter according to OOXML w:numFmt."""
    formatters = {
        "decimal": str,
        "decimalZero": lambda v: f"{v:02d}",
        "upperRoman": _to_roman,
        "lowerRoman": lambda v: _to_roman(v).lower(),
        "lowerLetter": lambda v: _to_alpha(v, "abcdefghijklmnopqrstuvwxyz"),
        "upperLetter": lambda v: _to_alpha(v, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
        "russianLower": lambda v: _to_alpha(v, _RUSSIAN_LOWER),
        "russianUpper": lambda v: _to_alpha(v, _RUSSIAN_LOWER.upper()),
        "bullet": lambda _v: "",
        "none": lambda _v: "",
    }
    if num_fmt not in formatters:
        raise ValueError(f"Unsupported OOXML numbering format: {num_fmt}")
    return formatters[num_fmt](n)


def _attr(el: ET.Element | None, name: str, default: str = "") -> str:
    if el is None:
        return default
    return el.attrib.get(f"{W}{name}", default)


def _parse_level(lvl_el: ET.Element) -> LevelSpec:
    ilvl = int(_attr(lvl_el, "ilvl", "0"))
    start_s = _attr(lvl_el.find(f"{W}start"), "val", "1")
    start = int(start_s) if start_s.lstrip("-").isdigit() else 1
    num_fmt = _attr(lvl_el.find(f"{W}numFmt"), "val", "decimal")
    lvl_text = _attr(lvl_el.find(f"{W}lvlText"), "val", "")
    restart_el = lvl_el.find(f"{W}lvlRestart")
    lvl_restart: int | None = None
    if restart_el is not None:
        rv = _attr(restart_el, "val", "")
        if rv.isdigit():
            lvl_restart = int(rv)
    return LevelSpec(ilvl=ilvl, start=start, num_fmt=num_fmt, lvl_text=lvl_text, lvl_restart=lvl_restart)


def _parse_style_numpr(styles_xml: bytes | None) -> dict[str, tuple[str | None, int | None]]:
    """Map styleId -> resolved (numId, ilvl) following w:basedOn inheritance."""
    if not styles_xml:
        return {}
    root = ET.fromstring(styles_xml)
    own: dict[str, tuple[str | None, int | None]] = {}
    parent: dict[str, str] = {}
    for st in root.findall(f"{W}style"):
        sid = _attr(st, "styleId")
        if not sid:
            continue
        based = st.find(f"{W}basedOn")
        if based is not None:
            parent[sid] = _attr(based, "val")
        numpr = st.find(f"{W}pPr/{W}numPr")
        if numpr is not None:
            nid = _attr(numpr.find(f"{W}numId"), "val") or None
            ilv_s = _attr(numpr.find(f"{W}ilvl"), "val")
            ilv = int(ilv_s) if ilv_s.isdigit() else None
            own[sid] = (nid, ilv)

    resolved: dict[str, tuple[str | None, int | None]] = {}
    for sid in set(own) | set(parent):
        nid: str | None = None
        ilv: int | None = None
        cur: str | None = sid
        seen: set[str] = set()
        while cur and cur not in seen:
            seen.add(cur)
            if cur in own:
                c_nid, c_ilv = own[cur]
                if nid is None and c_nid is not None:
                    nid = c_nid
                if ilv is None and c_ilv is not None:
                    ilv = c_ilv
            cur = parent.get(cur)
        if nid is not None:
            resolved[sid] = (nid, ilv)
    return resolved


class NumberingTracker:
    """Stateful OOXML numbering evaluator for one DOCX document."""

    def __init__(self, numbering_xml: bytes | None, styles_xml: bytes | None) -> None:
        self._style_numpr = _parse_style_numpr(styles_xml)
        self._num_levels: dict[str, dict[int, LevelSpec]] = {}
        self._num_abstract: dict[str, str] = {}
        self._start_overrides: dict[str, dict[int, int]] = {}
        # A concrete numbering instance owns its counters even when it shares a format.
        self._counters: dict[str, list[int | None]] = {}
        self._last_numbered: tuple[str, int] | None = None
        self._override_applied: set[tuple[str, int]] = set()
        if numbering_xml:
            self._load_numbering(numbering_xml)

    def _load_numbering(self, numbering_xml: bytes) -> None:
        root = ET.fromstring(numbering_xml)
        abstracts: dict[str, dict[int, LevelSpec]] = {}
        for ab in root.findall(f"{W}abstractNum"):
            aid = _attr(ab, "abstractNumId")
            levels: dict[int, LevelSpec] = {}
            for lvl in ab.findall(f"{W}lvl"):
                spec = _parse_level(lvl)
                levels[spec.ilvl] = spec
            abstracts[aid] = levels

        for num in root.findall(f"{W}num"):
            nid = _attr(num, "numId")
            aid = _attr(num.find(f"{W}abstractNumId"), "val")
            levels = dict(abstracts.get(aid, {}))
            overrides: dict[int, int] = {}
            for ov in num.findall(f"{W}lvlOverride"):
                ilvl = int(_attr(ov, "ilvl", "0"))
                so = ov.find(f"{W}startOverride")
                if so is not None:
                    sv = _attr(so, "val", "")
                    if sv.lstrip("-").isdigit():
                        overrides[ilvl] = int(sv)
                ov_lvl = ov.find(f"{W}lvl")
                if ov_lvl is not None:
                    levels[ilvl] = _parse_level(ov_lvl)
            self._num_levels[nid] = levels
            self._num_abstract[nid] = aid
            if overrides:
                self._start_overrides[nid] = overrides

    def _list_level(self, p: ET.Element) -> tuple[str, int] | None:
        """numId and level of the list of `p`, by its own properties or its style, if the list is defined."""
        ppr = p.find(f"{W}pPr")
        nid: str | None = None
        ilvl: int | None = None
        if ppr is not None:
            numpr = ppr.find(f"{W}numPr")
            if numpr is not None:
                nid = _attr(numpr.find(f"{W}numId"), "val") or None
                ilv_s = _attr(numpr.find(f"{W}ilvl"), "val")
                if ilv_s.isdigit():
                    ilvl = int(ilv_s)
            if nid is None:
                st = _attr(ppr.find(f"{W}pStyle"), "val")
                if st and st in self._style_numpr:
                    s_nid, s_ilv = self._style_numpr[st]
                    nid = s_nid
                    if ilvl is None:
                        ilvl = s_ilv
        level = ilvl or 0
        # numId 0 takes the paragraph out of the list of its style.
        if nid is None or nid == "0" or level not in self._num_levels.get(nid, {}):
            return None
        return nid, level

    def is_numbered(self, p: ET.Element) -> bool:
        """Whether Word prints a marker for `p`. Counters do not move."""
        position = self._list_level(p)
        return position is not None and self._is_visible(*position)

    def _is_visible(self, nid: str, ilvl: int) -> bool:
        """Whether the level prints anything. Without a counter Word still prints literal text, such as «4.1.»."""
        levels = self._num_levels[nid]

        def is_counted(m: re.Match[str]) -> str:
            ref_spec = levels.get(int(m.group(1)) - 1)
            return format_counter(1, ref_spec.num_fmt if ref_spec else "decimal")

        spec = levels[ilvl]
        return spec.num_fmt != "none" or bool(_PLACEHOLDER_RE.sub(is_counted, spec.lvl_text).strip())

    def next_marker(self, p: ET.Element) -> ListMarker | None:
        """Advance numbering state for paragraph `p` and return its rendered marker, if any."""
        if (position := self._list_level(p)) is None:
            return None
        nid, ilvl = position
        levels = self._num_levels[nid]
        spec = levels[ilvl]
        if nid not in self._counters:
            state: list[int | None] = [None] * 9
            if self._last_numbered is not None:
                parent, parent_level = self._last_numbered
                if parent_level == ilvl - 1 and self._num_abstract[parent] == self._num_abstract[nid]:
                    # A new instance can override formatting for children of the preceding item.
                    state[:ilvl] = self._counters[parent][:ilvl]
            self._counters[nid] = state
        state = self._counters[nid]
        self._last_numbered = (nid, ilvl)

        # Apply one-time startOverride for this (numId, ilvl)
        overrides = self._start_overrides.get(nid, {})
        cur = state[ilvl]
        if ilvl in overrides and (nid, ilvl) not in self._override_applied:
            state[ilvl] = overrides[ilvl]
            self._override_applied.add((nid, ilvl))
        elif cur is None:
            state[ilvl] = spec.start
        else:
            state[ilvl] = cur + 1

        # Reset deeper levels whose lvlRestart condition is triggered by incrementing `ilvl`.
        for deeper in range(ilvl + 1, 9):
            dspec = levels.get(deeper)
            if dspec is None:
                state[deeper] = None
                continue
            if dspec.lvl_restart == 0:
                continue
            trigger = (dspec.lvl_restart - 1) if dspec.lvl_restart is not None else (deeper - 1)
            if ilvl <= trigger:
                state[deeper] = None

        if spec.num_fmt == "bullet":
            is_dash = spec.lvl_text.strip() in _DASH_BULLETS
            return ListMarker(text="•", is_bullet=True, ilvl=ilvl, num_fmt="bullet", is_dash=is_dash)

        def _replace(m: re.Match[str]) -> str:
            ref_lvl = int(m.group(1)) - 1
            ref_spec = levels.get(ref_lvl)
            val = state[ref_lvl]
            if val is None:
                val = ref_spec.start if ref_spec else 1
                state[ref_lvl] = val
            fmt = ref_spec.num_fmt if ref_spec else "decimal"
            return format_counter(val, fmt)

        rendered = _PLACEHOLDER_RE.sub(_replace, spec.lvl_text).strip()
        if not self._is_visible(nid, ilvl):
            return None
        return ListMarker(text=rendered, is_bullet=False, ilvl=ilvl, num_fmt=spec.num_fmt)
