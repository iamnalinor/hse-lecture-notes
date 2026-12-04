"""HTML layouts for legal tables with paragraph-based lists and scores."""

import re
from dataclasses import dataclass
from itertools import groupby, pairwise

LIST_PREFIX = re.compile(r"^(?:[-–—•]\s+(?=\S)|[–—](?=[а-яёА-ЯЁ]))")
_SCORE = re.compile(r"^(?:\d+(?:[,.]\d+)?|[-–—])$")
_NUMBER_HEADER = re.compile(r"^№\s*№?\s*п\.?\s*п\.?$")
_FOOTNOTED_NUMBER = re.compile(r"^(\d+)(?:<sup>.*?</sup>)?$")


@dataclass(frozen=True)
class TableCell:
    parts: list[str]
    colspan: int
    rowspan: int
    source_number: str = ""

    def html(self, tag: str) -> str:
        attrs = f' colspan="{self.colspan}"' if self.colspan > 1 else ""
        if self.rowspan > 1:
            attrs += f' rowspan="{self.rowspan}"'
        if self.source_number:
            attrs += f' data-source-number="{self.source_number}"'
        return f"<{tag}{attrs}>{cell_content(self.parts)}</{tag}>"


def cell_content(parts: list[str]) -> str:
    blocks: list[str] = []
    for is_list, items in groupby(parts, lambda part: LIST_PREFIX.match(part) is not None):
        group = list(items)
        if is_list and (len(group) > 1 or group[0].startswith("• ")):
            blocks.append(
                "<ul>" + "".join(f"<li>{LIST_PREFIX.sub('', item)}</li>" for item in group) + "</ul>"
            )
        else:
            blocks.append("<br />".join(group))
    return "<br />".join(blocks).replace("<br /><ul>", "<ul>").replace("</ul><br />", "</ul>")


def _score_rows(criteria: list[str], columns: list[list[str]]) -> list[str] | None:
    if not criteria or not all(LIST_PREFIX.match(line) for line in criteria):
        return None
    if any(len(col) != len(criteria) or not all(_SCORE.fullmatch(x) for x in col) for col in columns):
        return None
    colspan = ' colspan="3"' if len(columns) == 1 else ""
    return [
        f'<tr><td></td><th scope="row">{LIST_PREFIX.sub("", criterion)}</th>'
        + "".join(f"<td{colspan}>{score}</td>" for score in scores)
        + "</tr>"
        for criterion, scores in zip(criteria, zip(*columns, strict=True), strict=True)
    ]


def _ordinal(cell: TableCell, ordinal: int) -> str | None:
    number = str(ordinal)
    if not cell.parts or len(cell.parts) > 2:
        return None
    last = _FOOTNOTED_NUMBER.fullmatch(cell.parts[-1])
    if not last or last[1] != number or (len(cell.parts) == 2 and cell.parts[0] != number):
        return None
    # Keep the second printed number available to the source-fidelity audit.
    duplicate = number if len(cell.parts) == 2 else ""
    return TableCell([cell.parts[-1]], 1, 1, duplicate).html("td")


def normalize_research_ordinals(rows: list[list[TableCell]]) -> None:
    """Resolve repeated digits when the merged cell's numbered children confirm the ordinal."""
    if len(rows[0]) != 3 or [cell.parts for cell in rows[0]] != [["№"], ["Критерии"], ["Баллы"]]:
        return
    for row, child in pairwise(rows[1:]):
        if len(row) != 2 or row[0].rowspan < 2 or row[1].colspan != 2 or not child or not child[0].parts:
            continue
        prefix = re.match(r"^(\d+)\.\d+\.", child[0].parts[0])
        if not prefix or not row[0].parts:
            continue
        number = prefix[1]
        cell = row[0]
        last = _FOOTNOTED_NUMBER.fullmatch(cell.parts[-1])
        if cell.parts == [number * 2]:
            row[0] = TableCell([number], cell.colspan, cell.rowspan, number * 2)
        elif len(cell.parts) == 2 and cell.parts[0] == number and last and last[1] == number:
            row[0] = TableCell([cell.parts[-1]], cell.colspan, cell.rowspan, number)


def scoring_table(rows: list[list[TableCell]]) -> str | None:
    """Turn aligned scoring paragraphs into rows when their source layout is unambiguous."""
    if len(rows) < 4 or [len(row) for row in rows[:3]] != [3, 5, 3]:
        return None
    header, first, numeric, *other = rows
    if (
        not _NUMBER_HEADER.fullmatch(" ".join(header[0].parts))
        or header[1].parts != ["Критерии"]
        or not header[2].parts
        or not header[2].parts[0].startswith("Баллы")
        or header[2].colspan != 3
        or any(cell.rowspan != 2 for cell in first[:2])
        or not all(rank.parts for rank in first[2:])
        or [first[2].parts[0], first[4].parts[0]] != ["Победитель", "Участник"]
        or not re.fullmatch(r"Призер(?:\s*\([^)]*\))?", first[3].parts[0])
        or not first[1].parts
    ):
        return None
    ordinal = _ordinal(first[0], 1)
    detail_rows = _score_rows(first[1].parts[1:], [col.parts for col in numeric])
    if ordinal is None or detail_rows is None:
        return None
    lines = [
        '<table class="legal-scoring">',
        '<colgroup><col /><col /><col span="3" /></colgroup>',
        "<thead><tr>" + "".join(cell.html("th") for cell in header) + "</tr></thead>",
        "<tbody>",
        f'<tr>{ordinal}<td colspan="4">{first[1].parts[0]}</td></tr>',
        "<tr><td></td><td></td>"
        + "".join(f'<th scope="col">{" ".join(cell.parts)}</th>' for cell in first[2:])
        + "</tr>",
        *detail_rows,
        "</tbody>",
    ]
    for index, row in enumerate(other, 2):
        if len(row) != 3 or row[2].colspan != 3 or not row[1].parts:
            return None
        ordinal = _ordinal(row[0], index)
        if ordinal is None:
            return None
        split = _score_rows(row[1].parts[1:], [row[2].parts])
        if split is None:
            lines.append("<tbody><tr>" + ordinal + row[1].html("td") + row[2].html("td") + "</tr></tbody>")
        else:
            lines.extend(
                ["<tbody>", f'<tr>{ordinal}<td colspan="4">{row[1].parts[0]}</td></tr>', *split, "</tbody>"]
            )
    return "\n".join([*lines, "</table>"])
