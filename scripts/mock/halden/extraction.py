"""Hand-authored BrandbookExtraction for Halden-Brand-Guidelines.pdf.

Stands in for the Gemini answer so `npm run mock:halden` and the tests can import the PDF offline.
Every item is text that appears on the cited page of the generated PDF (see brand_folder.guidelines).
scripts/mock/halden.ts --write-fixture turns it into a recorded Gemini fixture.
"""

from . import brand
from .util import write_json
from pathlib import Path

PDF = "Halden-Brand-Guidelines.pdf"
OUT = Path(__file__).resolve().parent / "brandbook-extraction.json"


def p(n: int) -> str:
    return f"{PDF}#p{n}"


def extraction() -> dict:
    ember = brand.COLOR["ember"]["hex"]
    rules = [
        ("voice/values.md", 2, brand.MISSION),
        *[("voice/values.md", 2, f"{name}: {desc}") for name, desc in brand.VALUES],
        ("identity/logo.md", 3, brand.LOGO["clear_space"]),
        ("identity/logo.md", 3, brand.LOGO["min_size"]),
        *[("identity/logo.md", 4, r) for r in brand.LOGO_RULES],
        ("identity/colors.md", 5, "Let Raw Clay and Glaze White carry most of every layout; Kiln Black is for type and the logo."),
        ("identity/colors.md", 5, f"Use Ember {ember} as the only accent, for at most one element per layout, such as a price or a button."),
        ("identity/colors.md", 5, "Never use gradients, tints below 100% or colours outside this palette."),
        ("identity/colors.md", 5, "Set text in Kiln Black on light colours and Glaze White on Fjord or Kiln Black."),
        *[("identity/typography.md", 6, r) for r in brand.TYPE_RULES],
        *[("voice/tone.md", 7, r) for r in brand.VOICE_RULES[:-1]],
        ("voice/tone.md", 7, f"Avoid these words: {', '.join(brand.AVOID)}."),
        *[("identity/imagery.md", 8, r) for r in brand.IMAGERY_RULES],
    ]
    return {
        "name": brand.NAME,
        "summary": brand.SUMMARY,
        "oneLine": {"text": brand.TAGLINE, "page": p(1)},
        "colors": [{"name": c["name"], "hex": c["hex"], "role": c["role"], "page": p(5)} for c in brand.PALETTE],
        "typefaces": [{"name": f["family"], "use": f["use"], "page": p(6)} for f in brand.FONTS.values()],
        "rules": [{"file": f, "text": t, "page": p(n)} for f, n, t in rules],
    }


def generate() -> None:
    write_json(OUT, extraction())
