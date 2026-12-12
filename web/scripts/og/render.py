# /// script
# requires-python = ">=3.13"
# dependencies = ["pillow==13.0.0"]
# ///

import json
import sys
import unicodedata
from functools import cache
from math import floor
from pathlib import Path
from typing import NotRequired, TypedDict

from PIL import Image, ImageDraw, ImageFont
from title import fit_title, wrap_title

WEB = Path(__file__).resolve().parents[2]
FONT_ROOT = WEB / "src/styles/fonts"
MATH_ROOT = WEB / "node_modules/katex/dist/fonts"
WIDTH, HEIGHT = 1200, 630
TOP, LEFT, RIGHT, BOTTOM = 64, 72, WIDTH - 72, HEIGHT - 64
LOGO_SIZE = 64
NOTE_GAP = 26
BACKGROUND = "#fafaf8"
TITLE_COLOR = "#1c1c1e"
SECONDARY_COLOR = "#5f5f63"
MATH_COLOR = "#727276"

type Weight = int | str
type MathRun = tuple[str, str, float, float, float]
type PositionedGlyph = tuple[str, Weight, float]

MATH_FONTS = {
    "ams": "KaTeX_AMS-Regular.woff2",
    "roman": "KaTeX_Main-Regular.woff2",
    "italic": "KaTeX_Math-Italic.woff2",
    "mono": "KaTeX_Typewriter-Regular.woff2",
    "operators": "KaTeX_Size1-Regular.woff2",
}


class Card(TypedDict):
    title: str
    note: str
    siteName: str
    brandNote: NotRequired[str]
    hideFooter: NotRequired[bool]
    isDocument: NotRequired[bool]
    offer: NotRequired[str]
    symbol: NotRequired[list[MathRun]]
    titleSize: NotRequired[int]


class Job(TypedDict):
    card: Card
    output: str


def nearest_int(value: float) -> int:
    return floor(value + 0.5)


@cache
def font(weight: Weight, size: float, *, shaped: bool = False) -> ImageFont.FreeTypeFont:
    path = (
        FONT_ROOT / f"hse-sans-{weight}.woff2" if isinstance(weight, int) else MATH_ROOT / MATH_FONTS[weight]
    )
    layout = ImageFont.Layout.RAQM if shaped else ImageFont.Layout.BASIC
    return ImageFont.truetype(path, size, layout_engine=layout)


@cache
def font_metrics(weight: int, size: int) -> tuple[int, int]:
    scale = 64
    ascent, descent = font(weight, size * scale).getmetrics()
    return nearest_int(ascent / scale), nearest_int(descent / scale)


@cache
def advance(weight: Weight, size: float, glyph: str) -> float:
    return font(weight, size).getlength(glyph)


@cache
def kern(weight: Weight, size: float, left: str, right: str) -> int:
    face = font(weight, size, shaped=True)
    return nearest_int(face.getlength(left + right) - face.getlength(left) - face.getlength(right))


@cache
def has_glyph(weight: Weight, glyph: str) -> bool:
    face = font(weight, 32)
    mask = face.getmask(glyph)
    missing = face.getmask("\U0010ffff")
    return mask.getbbox() is not None and (mask.size != missing.size or bytes(mask) != bytes(missing))


@cache
def glyph_face(weight: Weight, glyph: str) -> tuple[str, Weight]:
    if (
        isinstance(weight, str)
        or glyph.isspace()
        or unicodedata.category(glyph) == "Cf"
        or has_glyph(weight, glyph)
    ):
        return glyph, weight
    for fallback in ("roman", "italic", "ams", "operators"):
        if has_glyph(fallback, glyph):
            return glyph, fallback
    return "?", weight


def needs_fallback(value: str, weight: Weight) -> bool:
    return any(glyph_face(weight, glyph) != (glyph, weight) for glyph in value)


def glyph_positions(value: str, weight: Weight, size: float) -> tuple[float, list[PositionedGlyph]]:
    positions: list[PositionedGlyph] = []
    x = 0.0
    previous, previous_weight = "", weight
    for char in value:
        glyph, face_weight = glyph_face(weight, char)
        if previous and face_weight == previous_weight:
            x += kern(face_weight, size, previous, glyph)
        positions.append((glyph, face_weight, x))
        x += advance(face_weight, size, glyph)
        previous, previous_weight = glyph, face_weight
    return x, positions


def measure(value: str, weight: Weight, size: float, *, hinted: bool) -> float:
    if not hinted and not needs_fallback(value, weight):
        return font(weight, size, shaped=True).getlength(value)
    return glyph_positions(value, weight, size)[0]


def draw_text(
    draw: ImageDraw.ImageDraw,
    value: str,
    position: tuple[float, float],
    weight: Weight,
    size: float,
    color: str,
    *,
    hinted: bool,
) -> None:
    if not hinted and not needs_fallback(value, weight):
        draw.text(position, value, fill=color, font=font(weight, size, shaped=True), anchor="ls")
        return
    x, y = position
    _, positions = glyph_positions(value, weight, size)
    for glyph, face_weight, offset in positions:
        draw.text((x + offset, y), glyph, fill=color, font=font(face_weight, size), anchor="ls")


def draw_brand(draw: ImageDraw.ImageDraw, card: Card, *, hinted: bool) -> None:
    x, y = LEFT + LOGO_SIZE + 20, 107
    name = card["siteName"] + " ВШЭ"
    draw_text(draw, name, (x, y), 600, 30, SECONDARY_COLOR, hinted=hinted)
    if note := card.get("brandNote"):
        x += measure(name, 600, 30, hinted=hinted)
        draw_text(draw, f" ({note})", (x, y), 400, 30, MATH_COLOR, hinted=hinted)


def draw_symbol(draw: ImageDraw.ImageDraw, symbol: list[MathRun], *, hinted: bool) -> None:
    for value, weight, size, x, y in symbol:
        draw_text(draw, value, (x, y), weight, size, MATH_COLOR, hinted=hinted)


def footer_position() -> tuple[int, int]:
    ascent, descent = font_metrics(400, 28)
    y = BOTTOM - descent
    return y, y - ascent - 28


def draw_footer(draw: ImageDraw.ImageDraw, offer: str) -> None:
    y, rule = footer_position()
    draw.rectangle((LEFT, rule, RIGHT - 1, rule + 1), fill="#e4e4e1")
    draw_text(draw, "hse.nalinor.dev", (LEFT, y), 600, 28, "#0f2d69", hinted=False)
    x = RIGHT - measure(offer, 400, 28, hinted=False)
    if x < LEFT + measure("hse.nalinor.dev", 600, 28, hinted=False) + 48:
        # The offer line is built from the courses' contents; fail the build rather than overlap.
        raise ValueError(f"offer line does not fit next to the site address: {offer!r}")
    draw_text(draw, offer, (x, y), 400, 28, SECONDARY_COLOR, hinted=False)


def draw_content(draw: ImageDraw.ImageDraw, card: Card, *, hinted: bool) -> None:
    size = card.get("titleSize", 92)
    title = unicodedata.normalize("NFC", card["title"])

    def title_width(value: str, font_size: int) -> float:
        return measure(value, 900, font_size, hinted=hinted)

    if hinted:
        size, lines = fit_title(title, RIGHT - LEFT, size, title_width)
    else:
        lines = wrap_title(title, 900, lambda value: title_width(value, size))

    note = unicodedata.normalize("NFC", card["note"])
    notes = wrap_title(note, RIGHT - LEFT, lambda value: measure(value, 400, 34, hinted=hinted))
    note_ascent, note_descent = font_metrics(400, 34)
    note_height = note_ascent + note_descent
    note_offset = len(lines) * size + NOTE_GAP
    height = note_offset + len(notes) * note_height
    if hinted:
        top = (TOP + LOGO_SIZE + BOTTOM - height) / 2
    else:
        if not card.get("hideFooter", False):
            draw_footer(draw, card.get("offer", ""))
        _, rule = footer_position()
        top = rule - 48 - height
    ascent, descent = font_metrics(900, size)
    title_baseline = floor(top + (size + ascent - descent) / 2)
    for i, line in enumerate(lines):
        draw_text(draw, line, (LEFT, title_baseline + i * size), 900, size, TITLE_COLOR, hinted=hinted)
    for i, line in enumerate(notes):
        y = floor(top + note_offset + note_ascent + i * note_height)
        draw_text(draw, line, (LEFT, y), 400, 34, SECONDARY_COLOR, hinted=hinted)


def render_card(card: Card, logo: Image.Image) -> Image.Image:
    image = Image.new("RGB", (WIDTH, HEIGHT), BACKGROUND)
    image.paste(logo, (LEFT, TOP), logo)
    draw = ImageDraw.Draw(image)
    hinted = card.get("isDocument", False)
    draw_brand(draw, card, hinted=hinted)
    if symbol := card.get("symbol"):
        draw_symbol(draw, symbol, hinted=hinted)
    draw_content(draw, card, hinted=hinted)
    return image


def main() -> None:
    jobs: list[Job] = json.load(sys.stdin)
    with Image.open(WEB / "public/favicon-120.png") as icon:
        logo = icon.convert("RGBA").resize((LOGO_SIZE, LOGO_SIZE), Image.Resampling.LANCZOS)
    for job in jobs:
        output = Path(job["output"])
        output.parent.mkdir(parents=True, exist_ok=True)
        render_card(job["card"], logo).save(output)


if __name__ == "__main__":
    main()
