"""Small on-brand PNGs (the Canva exports): flat shapes, real brand fonts, palette-quantised."""

from io import BytesIO

from PIL import Image, ImageDraw, ImageFont

from . import brand
from .util import font, hex_to_rgb

C = {k: hex_to_rgb(v["hex"]) for k, v in brand.COLOR.items()}


def f(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(font(name)), size)


DISPLAY = "CormorantGaramond-SemiBold.ttf"
TEXT = "Karla-Regular.ttf"
LABEL = "Karla-Bold.ttf"


def mark(d: ImageDraw.ImageDraw, cx: int, cy: int, r: int, ring, disc) -> None:
    rr = r * 0.87
    d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=ring, width=max(2, round(r * 0.16)))
    dr = r * 0.36
    dx, dy = cx + r * 0.1, cy - r * 0.07
    d.ellipse([dx - dr, dy - dr, dx + dr, dy + dr], fill=disc)


def eyebrow(d, xy, text, fill, size=28):
    x, y = xy
    for ch in text.upper():
        d.text((x, y), ch, font=f(LABEL, size), fill=fill)
        x += d.textlength(ch, font=f(LABEL, size)) + size * 0.1


def bowl(d, cx, cy, w, glaze, rim):
    """A bowl from the side: half ellipse body and a rim line."""
    d.chord([cx - w / 2, cy - w * 0.45, cx + w / 2, cy + w * 0.45], 0, 180, fill=glaze)
    d.line([cx - w / 2, cy, cx + w / 2, cy], fill=rim, width=max(2, w // 40))
    d.rectangle([cx - w * 0.15, cy + w * 0.45, cx + w * 0.15, cy + w * 0.49], fill=glaze)


def plate(d, cx, cy, r, fill, ring):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill)
    d.ellipse([cx - r * 0.68, cy - r * 0.68, cx + r * 0.68, cy + r * 0.68], outline=ring, width=max(2, r // 30))


def candle(d, x, y, h, wax, flame):
    d.rectangle([x - 9, y - h, x + 9, y], fill=wax)
    d.ellipse([x - 7, y - h - 30, x + 7, y - h - 4], fill=flame)


def png(img: Image.Image) -> bytes:
    pal = Image.new("P", (1, 1))
    colours = [c for v in C.values() for c in v]
    pal.putpalette(colours + colours[:3] * (256 - len(C)))
    out = BytesIO()
    img.convert("RGB").quantize(palette=pal, dither=Image.Dither.NONE).save(out, "PNG", optimize=True)
    return out.getvalue()


def ig_post() -> bytes:
    """The Long Table, Instagram 4:5: overhead table, plates, one empty setting, one candle."""
    w, h = 1080, 1350
    im = Image.new("RGB", (w, h), C["fjord"])
    d = ImageDraw.Draw(im)
    d.rectangle([140, 0, 940, 900], fill=C["kiln-black"])
    for i, y in enumerate(range(130, 900, 260)):
        for x in (300, 780):
            empty = (i, x) == (1, 780)
            plate(d, x, y, 95, C["raw-clay"] if empty else C["glaze-white"], C["ash"])
            if not empty:
                d.ellipse([x - 40, y - 40, x + 40, y + 40], fill=C["fjord"])
    candle(d, 540, 520, 120, C["glaze-white"], C["ember"])
    d.text((96, 990), brand.CURRENT_CAMPAIGN["line"], font=f(DISPLAY, 104), fill=C["glaze-white"])
    eyebrow(d, (100, 1140), "The Long Table  ·  AW26", C["raw-clay"])
    d.text((100, 1190), "Sø bowls in Fjord glaze. Mørk plates, 27 cm.", font=f(TEXT, 32), fill=C["raw-clay"])
    mark(d, 960, 1240, 44, C["glaze-white"], C["raw-clay"])
    return png(im)


def ig_story() -> bytes:
    w, h = 1080, 1920
    im = Image.new("RGB", (w, h), C["raw-clay"])
    d = ImageDraw.Draw(im)
    d.rectangle([0, 1180, w, h], fill=C["kiln-black"])
    for i, x in enumerate((260, 540, 820)):
        plate(d, x, 1180, 150, C["glaze-white"] if i != 1 else C["fjord"], C["ash"])
    eyebrow(d, (100, 260), "The Long Table", C["kiln-black"])
    d.text((96, 320), "Plates for the", font=f(DISPLAY, 120), fill=C["kiln-black"])
    d.text((96, 450), "second helping.", font=f(DISPLAY, 120), fill=C["kiln-black"])
    d.text((100, 640), "Mørk dinner plates, thrown by Jonas.", font=f(TEXT, 38), fill=C["kiln-black"])
    d.text((100, 1500), "halden.example", font=f(TEXT, 36), fill=C["raw-clay"])
    mark(d, 960, 1800, 50, C["glaze-white"], C["fjord"])
    return png(im)


def newsletter_header() -> bytes:
    w, h = 1200, 400
    im = Image.new("RGB", (w, h), C["glaze-white"])
    d = ImageDraw.Draw(im)
    mark(d, 110, 200, 56, C["kiln-black"], C["fjord"])
    eyebrow(d, (200, 120), "Letters from the studio  ·  December", C["ash"], 22)
    d.text((196, 150), "Room for one more", font=f(DISPLAY, 84), fill=C["kiln-black"])
    d.line([200, 290, 1100, 290], fill=C["ash"], width=2)
    d.text((200, 310), "Ida and the studio, Copenhagen NV", font=f(TEXT, 26), fill=C["kiln-black"])
    return png(im)


def pinterest_pin() -> bytes:
    w, h = 1000, 1500
    im = Image.new("RGB", (w, h), C["raw-clay"])
    d = ImageDraw.Draw(im)
    d.rectangle([0, 980, w, h], fill=C["glaze-white"])
    bowl(d, 500, 700, 560, C["fjord"], C["kiln-black"])
    d.ellipse([330, 640, 670, 730], fill=C["glaze-white"])
    d.text((80, 1200), "Sø bowl, Sunday porridge", font=f(DISPLAY, 76), fill=C["kiln-black"])
    return png(im)


EXPORTS = {
    "the-long-table-ig-post.png": (ig_post, 1080, 1350),
    "the-long-table-ig-story.png": (ig_story, 1080, 1920),
    "letters-from-the-studio-header.png": (newsletter_header, 1200, 400),
    "so-bowl-pinterest-pin.png": (pinterest_pin, 1000, 1500),
}
