"""Regenerates the synthetic Halden mock brand under fixtures/mock/halden/ (deterministic).

    pip install -r scripts/mock/requirements.txt
    npm run mock:generate   # this script, then scripts/mock/halden.ts --write-fixture (offline Gemini fixture)

Fonts (Cormorant Garamond, Karla; OFL) are downloaded from Google Fonts into scripts/mock/.fonts/ on first run.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from halden import brand_folder, canva, extraction, figma, notion  # noqa: E402
from halden.util import OUT  # noqa: E402

if __name__ == "__main__":
    notion.generate()
    canva.generate()
    figma.generate()
    brand_folder.generate()
    extraction.generate()
    total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    print(f"Wrote {OUT.relative_to(Path.cwd()) if OUT.is_relative_to(Path.cwd()) else OUT} ({total / 1024:.0f} KB)")
