"""Halden logo SVGs: the bowl mark plus the 'halden' wordmark outlined from Cormorant Garamond."""

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

from . import brand
from .util import font

KILN = brand.COLOR["kiln-black"]["hex"]
FJORD = brand.COLOR["fjord"]["hex"]


def _round_path(d: str) -> str:
    import re

    return re.sub(r"-?\d+\.\d+", lambda m: f"{float(m.group()):.1f}".rstrip("0").rstrip("."), d)


def text_path(text: str, size: float, x: float, baseline: float, font_file: str = "CormorantGaramond-SemiBold.ttf", tracking: float = 0) -> tuple[str, float]:
    """SVG path data for `text` set at `size` px with its baseline at y=`baseline`; returns (d, advance)."""
    tt = TTFont(font(font_file))
    glyphs = tt.getGlyphSet()
    cmap = tt.getBestCmap()
    scale = size / tt["head"].unitsPerEm
    pen = SVGPathPen(glyphs)
    cursor = x
    for ch in text:
        name = cmap[ord(ch)]
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, cursor, baseline)))
        cursor += glyphs[name].width * scale + tracking
    return _round_path(pen.getCommands()), cursor - x - tracking


def mark_shapes(cx: float, cy: float, r: float, ring: str, disc: str) -> str:
    return (
        f'<circle cx="{cx:g}" cy="{cy:g}" r="{r * 0.87:g}" fill="none" stroke="{ring}" stroke-width="{r * 0.16:g}"/>'
        f'<circle cx="{cx + r * 0.1:g}" cy="{cy - r * 0.07:g}" r="{r * 0.36:g}" fill="{disc}"/>'
    )


def mark_svg(ring: str = KILN, disc: str = FJORD) -> str:
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">'
        "<title>Halden mark</title>"
        f"{mark_shapes(32, 32, 32, ring, disc)}</svg>\n"
    )


def lockup_svg(ring: str = KILN, disc: str = FJORD, word: str = KILN, title: str = "Halden logo") -> str:
    d, advance = text_path("halden", 56, 84, 47)
    width = round(84 + advance + 4)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="64" viewBox="0 0 {width} 64">'
        f"<title>{title}</title>"
        f"{mark_shapes(32, 32, 32, ring, disc)}"
        f'<path fill="{word}" d="{d}"/></svg>\n'
    )


def primary_svg() -> str:
    return lockup_svg(title="Halden logo, primary")


def mono_svg(color: str = KILN) -> str:
    return lockup_svg(color, color, color, title="Halden logo, mono")
