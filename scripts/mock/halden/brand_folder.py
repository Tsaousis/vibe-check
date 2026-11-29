"""The 'shared drive' brand folder: guidelines + social playbook PDFs, logo SVGs, fonts.txt and a zip of it all."""

import zipfile

from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from . import brand, logos
from .util import OUT, font, hex_to_rgb

DIR = OUT / "brand-folder"
W, H = 842, 595  # A4 landscape, points
M = 56
C = brand.COLOR


def register_fonts() -> None:
    for name in ("CormorantGaramond-Regular", "CormorantGaramond-SemiBold", "Karla-Regular", "Karla-Bold"):
        if name not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont(name, str(font(f"{name}.ttf"))))


def rgb(key_or_hex: str):
    h = C[key_or_hex]["hex"] if key_or_hex in C else key_or_hex
    r, g, b = hex_to_rgb(h)
    return r / 255, g / 255, b / 255


class Doc:
    def __init__(self, path, title: str, subject: str):
        self.c = canvas.Canvas(str(path), pagesize=(W, H), invariant=1, pageCompression=1)
        self.c.setTitle(title)
        self.c.setAuthor(brand.LEGAL_NAME)
        self.c.setSubject(subject)
        self.c.setCreator("scripts/mock/generate_halden.py (synthetic mock data)")
        self.title, self.page = title, 0

    def start(self, bg: str = "glaze-white"):
        self.page += 1
        c = self.c
        c.setFillColorRGB(*rgb(bg))
        c.rect(0, 0, W, H, stroke=0, fill=1)

    def footer(self, dark: bool = False):
        c = self.c
        c.setFont("Karla-Regular", 8)
        c.setFillColorRGB(*rgb("glaze-white" if dark else "ash"))
        c.drawString(M, 28, f"{brand.NAME}  ·  {self.title}  ·  Synthetic mock data for Vibe Check")
        c.drawRightString(W - M, 28, str(self.page))

    def end(self, dark: bool = False):
        self.footer(dark)
        self.c.showPage()

    def mark(self, cx, cy, r, ring="kiln-black", disc="fjord"):
        c = self.c
        c.setStrokeColorRGB(*rgb(ring))
        c.setLineWidth(r * 0.16)
        c.circle(cx, cy, r * 0.87, stroke=1, fill=0)
        c.setFillColorRGB(*rgb(disc))
        c.circle(cx + r * 0.1, cy + r * 0.07, r * 0.36, stroke=0, fill=1)

    def lockup(self, x, y, r, ring="kiln-black", disc="fjord", word="kiln-black"):
        self.mark(x + r, y + r, r, ring, disc)
        self.c.setFillColorRGB(*rgb(word))
        self.c.setFont("CormorantGaramond-SemiBold", r * 1.75)
        self.c.drawString(x + r * 2.6, y + r * 0.45, "halden")

    def heading(self, eyebrow: str, title: str, color="kiln-black"):
        c = self.c
        c.setFillColorRGB(*rgb("ash" if color == "kiln-black" else color))
        c.setFont("Karla-Bold", 9)
        c.drawString(M, H - M, eyebrow.upper())
        c.setFillColorRGB(*rgb(color))
        c.setFont("CormorantGaramond-SemiBold", 34)
        c.drawString(M, H - M - 40, title)
        return H - M - 76

    def text(self, x, y, s: str, width: float, size: float = 10.5, fnt: str = "Karla-Regular", color="kiln-black", leading=None) -> float:
        c = self.c
        leading = leading or size * 1.45
        c.setFont(fnt, size)
        c.setFillColorRGB(*rgb(color))
        for line in simpleSplit(s, fnt, size, width):
            c.drawString(x, y, line)
            y -= leading
        return y

    def bullets(self, x, y, items, width, size=10.5, color="kiln-black", gap=4) -> float:
        for it in items:
            self.c.setFillColorRGB(*rgb(color))
            self.c.setFont("Karla-Regular", size)
            self.c.drawString(x, y, "–")
            y = self.text(x + 12, y, it, width - 12, size, color=color) - gap
        return y

    def label(self, x, y, s, color="ash"):
        self.c.setFont("Karla-Bold", 8)
        self.c.setFillColorRGB(*rgb(color))
        self.c.drawString(x, y, s.upper())

    def save(self):
        self.c.save()


def guidelines(path) -> None:
    d = Doc(path, "Brand Guidelines", "Halden brand guidelines v2.1")
    c = d.c
    col = (W - 2 * M - 40) / 2

    # 1 Cover
    d.start("raw-clay")
    d.lockup(M, H - 190, 44)
    c.setFillColorRGB(*rgb("kiln-black"))
    c.setFont("CormorantGaramond-SemiBold", 54)
    c.drawString(M, 210, "Brand guidelines")
    c.setFont("CormorantGaramond-Regular", 26)
    c.drawString(M, 170, brand.TAGLINE)
    d.label(M, 120, "Version 2.1  ·  November 2026  ·  Owner: Ida Halberg, founder and head of brand", "kiln-black")
    c.setFillColorRGB(*rgb("fjord"))
    c.rect(W - 250, 0, 250, H, stroke=0, fill=1)
    d.mark(W - 125, H / 2, 70, "glaze-white", "raw-clay")
    d.end()

    # 2 About
    d.start()
    y = d.heading("01  About Halden", "Made slowly. Used daily.")
    y = d.text(M, y, brand.SUMMARY, col, 11)
    y = d.text(M, y - 10, f"Mission: {brand.MISSION}", col, 13, "CormorantGaramond-SemiBold")
    d.text(M, y - 10, f"Founded in {brand.FOUNDED} by Ida Halberg. Studio: {brand.STUDIO}. Shop: {brand.SHOP}.", col, 9.5, color="ash")
    y = H - M - 76
    for name, desc in brand.VALUES:
        d.label(M + col + 40, y, name, "fjord")
        y = d.text(M + col + 40, y - 14, desc, col) - 12
    d.end()

    # 3 Logo
    d.start()
    y = d.heading("02  Logo", "The bowl and the wordmark")
    boxes = [("Primary", brand.LOGO["primary"], "raw-clay"), ("Mark", brand.LOGO["mark"], "glaze-white"), ("Mono", brand.LOGO["mono"], "fjord")]
    bw = (W - 2 * M - 40) / 3
    for i, (name, desc, bg) in enumerate(boxes):
        x = M + i * (bw + 20)
        c.setFillColorRGB(*rgb(bg))
        c.setStrokeColorRGB(*rgb("raw-clay"))
        c.setLineWidth(1)
        c.rect(x, y - 150, bw, 150, stroke=1, fill=1)
        if name == "Primary":
            d.lockup(x + 30, y - 95, 20)
        elif name == "Mark":
            d.mark(x + bw / 2, y - 75, 34)
        else:
            d.lockup(x + 30, y - 95, 20, "glaze-white", "glaze-white", "glaze-white")
        d.label(x, y - 168, name, "kiln-black")
        d.text(x, y - 184, desc, bw, 9.5)
    yy = y - 260
    d.text(M, yy, brand.LOGO["clear_space"], W - 2 * M, 10.5)
    d.text(M, yy - 18, brand.LOGO["min_size"], W - 2 * M, 10.5)
    d.text(M, yy - 36, "Files: halden-logo-primary.svg, halden-mark.svg, halden-logo-mono.svg in the Logos folder.", W - 2 * M, 9.5, color="ash")
    d.end()

    # 4 Logo use
    d.start()
    y = d.heading("03  Logo use", "Using the logo")
    d.bullets(M, y, brand.LOGO_RULES, col + 80, 11, gap=8)
    c.setFillColorRGB(*rgb("kiln-black"))
    c.rect(W - M - 260, y - 130, 260, 130, stroke=0, fill=1)
    d.lockup(W - M - 230, y - 82, 18, "glaze-white", "glaze-white", "glaze-white")
    d.label(W - M - 260, y - 148, "Correct: Glaze White on Kiln Black", "kiln-black")
    d.end()

    # 5 Colour
    d.start()
    y = d.heading("04  Colour", "Palette")
    sw = (W - 2 * M - 5 * 14) / 6
    for i, col_ in enumerate(brand.PALETTE):
        x = M + i * (sw + 14)
        c.setFillColorRGB(*rgb(col_["hex"]))
        c.setStrokeColorRGB(*rgb("raw-clay"))
        c.rect(x, y - 120, sw, 120, stroke=1, fill=1)
        d.label(x, y - 138, col_["name"], "kiln-black")
        r, g, b = hex_to_rgb(col_["hex"])
        d.text(x, y - 152, f"{col_['hex']}  ·  RGB {r} {g} {b}", sw + 10, 8.5)
        d.text(x, y - 166, f"{col_['share']}% of a layout", sw, 8.5, color="ash")
        d.text(x, y - 182, col_["role"], sw, 8.5)
    ember = C["ember"]["hex"]
    d.bullets(M, y - 260, [
        "Raw Clay and Glaze White carry most of every layout; Kiln Black is for type and the logo.",
        f"Ember {ember} is the only accent. Use it for at most one element per layout, such as a price or a button.",
        "Never use gradients, tints below 100% or colours outside this palette.",
        "Text is Kiln Black on light colours and Glaze White on Fjord or Kiln Black.",
    ], W - 2 * M, 10.5)
    d.end()

    # 6 Typography
    d.start()
    y = d.heading("05  Typography", "Cormorant Garamond and Karla")
    c.setFillColorRGB(*rgb("kiln-black"))
    c.setFont("CormorantGaramond-SemiBold", 44)
    c.drawString(M, y - 30, "Room for one more.")
    c.setFont("Karla-Regular", 14)
    c.drawString(M, y - 60, "Big enough for soup, small enough to hold in one hand.")
    y -= 96
    for f in brand.FONTS.values():
        d.label(M, y, f"{f['family']}  ·  {', '.join(map(str, f['weights']))}  ·  {f['licence']}", "fjord")
        y = d.text(M, y - 14, f["use"], col, 10) - 8
    ty = H - M - 172
    for name, fk, weight, size, lh, ls, case, desc in brand.TYPE_SCALE:
        fam = brand.FONTS[fk]["family"]
        ty = d.text(M + col + 40, ty, f"{name}: {fam} {weight}, {size}/{lh} px{', +' + str(ls) + ' px tracking' if ls > 0 else ''}{', uppercase' if case == 'UPPER' else ''}. {desc}.", col, 9.5) - 4
    d.bullets(M, 170, brand.TYPE_RULES, W - 2 * M, 9.5, gap=2)
    d.end()

    # 7 Tone of voice
    d.start()
    y = d.heading("06  Tone of voice", "Calm, plain, warm, a little dry")
    y = d.text(M, y, brand.VOICE_SUMMARY, W - 2 * M, 12, "CormorantGaramond-SemiBold")
    y -= 8
    for name, desc, say, dont in brand.VOICE_PRINCIPLES:
        d.label(M, y, name, "fjord")
        d.text(M + 120, y, desc, 230, 9.5)
        d.text(M + 370, y, f"We say: “{say}”", 190, 9.5)
        d.text(M + 570, y, f"Not: “{dont}”", 160, 9.5, color="ash")
        y -= 44
    d.bullets(M, y - 4, brand.VOICE_RULES[:-1] + [f"Words to avoid: {', '.join(brand.AVOID)}."], W - 2 * M, 9.5, gap=1)
    d.end()

    # 8 Imagery
    d.start()
    y = d.heading("07  Imagery", "Daylight, use, the hand")
    d.bullets(M, y, brand.IMAGERY_RULES, col + 60, 10.5, gap=6)
    for i, key in enumerate(("raw-clay", "fjord", "kiln-black")):
        x = W - M - 220 + (i % 2) * 112
        yy = y - 10 - (i // 2) * 140 - 120
        c.setFillColorRGB(*rgb(key))
        c.rect(x, yy, 104, 130, stroke=0, fill=1)
    d.label(W - M - 220, y - 300, "Placeholder frames: photography lives in the Photos folder", "ash")
    d.end()

    # 9 Campaign
    camp = brand.CURRENT_CAMPAIGN
    d.start("fjord")
    y = d.heading(f"08  Current campaign  ·  {camp['season']}", camp["name"], "glaze-white")
    c.setFillColorRGB(*rgb("glaze-white"))
    c.setFont("CormorantGaramond-Regular", 30)
    c.drawString(M, y - 20, camp["line"])
    y = d.text(M, y - 50, f"{camp['summary']} Runs {camp['start']} to {camp['end']}.", col, 10.5, color="glaze-white")
    d.bullets(M, y - 10, camp["visuals"], col, 10, "glaze-white")
    y2 = H - M - 96
    d.label(M + col + 40, y2, "Key messages", "raw-clay")
    y2 = d.bullets(M + col + 40, y2 - 16, camp["messages"], col, 10.5, "glaze-white")
    d.label(M + col + 40, y2 - 10, "Channels", "raw-clay")
    d.text(M + col + 40, y2 - 26, f"{', '.join(camp['channels'])}. Hashtag {camp['hashtag']} with #haldenstudio.", col, 10.5, color="glaze-white")
    d.end(dark=True)

    # 10 Channels and contacts
    d.start()
    y = d.heading("09  Channels and contacts", "Where Halden speaks")
    x = M
    cw = (W - 2 * M - 40) / 3
    for ch in brand.CHANNELS.values():
        d.label(x, y, ch["name"], "fjord")
        d.bullets(x, y - 16, ch["notes"], cw, 9.5, gap=3)
        x += cw + 20
    yy = 140
    for p in brand.PEOPLE.values():
        d.text(M, yy, f"{p['name']}, {p['role']}: {p['email']}", W - 2 * M, 9.5)
        yy -= 16
    d.text(M, yy - 6, "The social playbook (Halden-Social-Playbook.pdf) has the channel detail.", W - 2 * M, 9.5, color="ash")
    d.end()
    d.save()


def playbook(path) -> None:
    d = Doc(path, "Social Playbook", "Halden social playbook, AW26")
    c = d.c
    col = (W - 2 * M - 40) / 2
    ig = brand.CHANNELS["instagram"]

    d.start("kiln-black")
    d.lockup(M, H - 170, 30, "glaze-white", "fjord", "glaze-white")
    c.setFillColorRGB(*rgb("glaze-white"))
    c.setFont("CormorantGaramond-SemiBold", 50)
    c.drawString(M, 200, "Social playbook")
    c.setFont("CormorantGaramond-Regular", 22)
    c.drawString(M, 165, "Instagram, newsletter and Pinterest, AW26")
    d.label(M, 120, "Owner: Sofie Lind, social and content  ·  Updated November 2026", "raw-clay")
    d.end(dark=True)

    d.start()
    y = d.heading("01  Instagram", f"Instagram {ig['handle']}")
    d.bullets(M, y, ig["notes"], col, 10.5, gap=6)
    d.label(M + col + 40, H - M - 76, "Weekly rhythm", "fjord")
    d.bullets(M + col + 40, H - M - 92, [
        "Monday: a piece in use, with the potter's name.",
        "Wednesday: the studio at work, hands and wheels.",
        "Friday: Meet the maker (see page 3).",
        f"While {brand.CURRENT_CAMPAIGN['name']} is live, Monday posts follow the campaign.",
    ], col, 10.5, gap=6)
    d.end()

    d.start("raw-clay")
    y = d.heading("02  Fridays", "Meet the maker")
    y = d.text(M, y, brand.PLAYBOOK_MEET_THE_MAKER, col, 12, "CormorantGaramond-SemiBold")
    d.bullets(M, y - 10, [
        "Ask the potter first; they can always say no.",
        "Daylight, in the studio, mid-work. No posed headshots.",
        "Caption: first name, how long they have been at Halden, what they made this week.",
    ], col, 10.5, gap=6)
    c.setFillColorRGB(*rgb("fjord"))
    c.rect(W - M - 240, 120, 240, 300, stroke=0, fill=1)
    d.label(W - M - 240, 104, "4:5 portrait placeholder", "kiln-black")
    d.end()

    d.start()
    y = d.heading("03  Captions", "Captions, hashtags and emoji")
    y = d.bullets(M, y, [
        "Two plain sentences, then one line of product detail: name, glaze, size.",
        "Sentence case, British English, no exclamation marks.",
        "At most 3 hashtags; always #haldenstudio, plus the campaign hashtag when one is live.",
        brand.PLAYBOOK_EMOJI,
    ], col, 10.5, gap=6)
    d.label(M + col + 40, H - M - 76, "Example", "fjord")
    d.text(M + col + 40, H - M - 94, "Room for one more. Our long table seats ten, but nobody counts. Sø bowl, Fjord glaze, 450 ml. #haldenstudio #thelongtable", col, 11, "CormorantGaramond-SemiBold")
    d.end()

    d.start()
    nl = brand.CHANNELS["newsletter"]
    y = d.heading("04  Newsletter", "Letters from the studio")
    d.bullets(M, y, nl["notes"], col, 10.5, gap=6)
    d.label(M + col + 40, H - M - 76, "December subject line", "fjord")
    d.text(M + col + 40, H - M - 94, "Room for one more at the table", col, 14, "CormorantGaramond-SemiBold")
    d.end()

    d.start()
    pin = brand.CHANNELS["pinterest"]
    y = d.heading("05  Pinterest and checklist", "Before you post")
    d.label(M, y, "Pinterest", "fjord")
    d.bullets(M, y - 16, pin["notes"], col, 10.5, gap=6)
    d.label(M + col + 40, y, "Checklist", "fjord")
    d.bullets(M + col + 40, y - 16, [
        "Is the piece in use, in daylight?",
        "Is there at most one Ember element?",
        "Did you name the potter?",
        "No hygge, no exclamation marks, no SALE.",
        "Is the logo Kiln Black or Glaze White, with clear space?",
    ], col, 10.5, gap=6)
    d.end()
    d.save()


FONTS_TXT = """Halden typefaces (SYNTHETIC mock brand for Vibe Check)

Display: {d[family]}, weights {dw}
  Use: {d[use]}
  Licence: {d[licence]}. Download: {d[url]}
  Fallback: {d[fallback]}

Text: {t[family]}, weights {tw}
  Use: {t[use]}
  Licence: {t[licence]}. Download: {t[url]}
  Fallback: {t[fallback]}

Never add a third typeface. The font files are not in this folder: install them from Google Fonts.
Note: the Canva Brand Kit still lists {canva} as the body font; that is out of date.
"""


def generate() -> None:
    register_fonts()
    DIR.mkdir(parents=True, exist_ok=True)
    guidelines(DIR / "Halden-Brand-Guidelines.pdf")
    playbook(DIR / "Halden-Social-Playbook.pdf")
    svgs = {"halden-logo-primary.svg": logos.primary_svg(), "halden-mark.svg": logos.mark_svg(), "halden-logo-mono.svg": logos.mono_svg()}
    for name, svg in svgs.items():
        (DIR / "logos").mkdir(exist_ok=True)
        (DIR / "logos" / name).write_text(svg, encoding="utf-8")
    d, t = brand.FONTS["display"], brand.FONTS["text"]
    (DIR / "fonts.txt").write_text(
        FONTS_TXT.format(d=d, t=t, dw=", ".join(map(str, d["weights"])), tw=", ".join(map(str, t["weights"])), canva=brand.CANVA_BODY_FONT), encoding="utf-8"
    )
    members = ["Halden-Brand-Guidelines.pdf", "Halden-Social-Playbook.pdf", "fonts.txt", *[f"logos/{n}" for n in svgs]]
    with zipfile.ZipFile(DIR / "halden-brand-folder.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for m in members:
            info = zipfile.ZipInfo(f"Halden Brand/{m}", date_time=(2026, 11, 26, 9, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, (DIR / m).read_bytes())
