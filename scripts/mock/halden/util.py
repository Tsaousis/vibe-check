import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "fixtures" / "mock" / "halden"
FONTS_DIR = Path(__file__).resolve().parent.parent / ".fonts"
_NS = uuid.UUID("6f1c2a52-9d0e-4a8b-9c47-48a1d3e0b0a1")

FONT_URLS = {
    "CormorantGaramond-Regular.ttf": "https://fonts.gstatic.com/s/cormorantgaramond/v21/co3umX5slCNuHLi8bLeY9MK7whWMhyjypVO7abI26QOD_v86GnM.ttf",
    "CormorantGaramond-SemiBold.ttf": "https://fonts.gstatic.com/s/cormorantgaramond/v21/co3umX5slCNuHLi8bLeY9MK7whWMhyjypVO7abI26QOD_iE9GnM.ttf",
    "Karla-Regular.ttf": "https://fonts.gstatic.com/s/karla/v33/qkBIXvYC6trAT55ZBi1ueQVIjQTD-JqqFA.ttf",
    "Karla-Bold.ttf": "https://fonts.gstatic.com/s/karla/v33/qkBIXvYC6trAT55ZBi1ueQVIjQTDH52qFA.ttf",
}


def uid(*parts: str) -> str:
    """Stable UUID for a mock object, so regenerating gives identical files."""
    return str(uuid.uuid5(_NS, "/".join(parts)))


def font(name: str) -> Path:
    """Path to a cached Google Fonts TTF (Cormorant Garamond, Karla), downloaded on first use."""
    FONTS_DIR.mkdir(parents=True, exist_ok=True)
    p = FONTS_DIR / name
    if not p.exists():
        import urllib.request

        urllib.request.urlretrieve(FONT_URLS[name], p)
    return p


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def hex_to_rgba01(h: str) -> dict:
    r, g, b = hex_to_rgb(h)
    return {"r": r / 255, "g": g / 255, "b": b / 255, "a": 1}
