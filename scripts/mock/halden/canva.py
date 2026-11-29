"""Fake Canva Connect API JSON (designs, brand templates, exports) plus the exported PNGs."""

from datetime import datetime, timezone

from . import brand, images
from .util import OUT, write_json

DIR = OUT / "canva"
TEAM = "OBAGx7Hh4lQ"
USERS = {"sofie": "oUA1sofieLnd", "ida": "oUA1idaHlbrg"}


def ts(s: str) -> int:
    return int(datetime.fromisoformat(s).replace(tzinfo=timezone.utc).timestamp())


DESIGNS = [
    # id, title, export file, owner, created, updated, pages, brand template id
    ("DAGhLt01Room", "The Long Table / IG post / Room for one more", "the-long-table-ig-post.png", "sofie", "2026-11-10T10:02:00", "2026-11-24T16:20:00", 1, "EAGhLtIgPost"),
    ("DAGhLt02Help", "The Long Table / IG story / Plates for the second helping", "the-long-table-ig-story.png", "sofie", "2026-11-11T09:15:00", "2026-11-25T08:41:00", 3, "EAGhLtStory9"),
    ("DAGhNl12Dec", "Letters from the studio / December header", "letters-from-the-studio-header.png", "ida", "2026-11-20T14:30:00", "2026-11-26T11:05:00", 1, None),
    ("DAGhPinSoBwl", "Pinterest / Sø bowl, Sunday porridge", "so-bowl-pinterest-pin.png", "sofie", "2026-10-02T12:00:00", "2026-11-18T13:12:00", 1, None),
]
TEMPLATES = [
    ("EAGhLtIgPost", "Halden / IG post 4:5 / The Long Table", 1080, 1350, {"headline": "text", "product_line": "text", "eyebrow": "text", "photo": "image"}),
    ("EAGhLtStory9", "Halden / IG story 9:16 / The Long Table", 1080, 1920, {"headline": "text", "maker": "text", "photo": "image", "chart": None}),
]


def design(id_, title, file, owner, created, updated, pages, _tpl) -> dict:
    _, w, h = images.EXPORTS[file]
    return {
        "id": id_,
        "title": title,
        "owner": {"user_id": USERS[owner], "team_id": TEAM},
        "thumbnail": {"width": 376, "height": round(376 * h / w), "url": f"https://document-export.canva.com/{id_}/thumbnail/0001.png"},
        "urls": {"edit_url": f"https://www.canva.com/api/design/{id_}/edit", "view_url": f"https://www.canva.com/api/design/{id_}/view"},
        "created_at": ts(created),
        "updated_at": ts(updated),
        "page_count": pages,
    }


def generate() -> None:
    api = DIR / "api"
    designs = [design(*d) for d in DESIGNS]
    listing = {"items": designs}
    write_json(api / "designs.json", listing)
    responses = {"/v1/designs?ownership=any&sort_by=modified_descending": {"json": listing}}
    for d, raw in zip(designs, DESIGNS):
        write_json(api / "designs" / f"{d['id']}.json", {"design": d})
        responses[f"/v1/designs/{d['id']}"] = {"json": {"design": d}}
        job_id = f"e{d['id'][3:]}x"
        url = f"https://export-download.canva.com/{d['id']}/0/0001-{raw[2]}"
        job = {"job": {"id": job_id, "status": "success", "urls": [url]}}
        write_json(api / "exports" / f"{job_id}.json", job)
        responses[f"POST /v1/exports {d['id']} png"] = {"json": {"job": {"id": job_id, "status": "in_progress"}}}
        responses[f"/v1/exports/{job_id}"] = {"json": job}
        responses[url] = {"file": f"exports/{raw[2]}", "contentType": "image/png"}

    templates = []
    for id_, title, w, h, fields in TEMPLATES:
        t = {
            "id": id_,
            "title": title,
            "view_url": f"https://www.canva.com/design/{id_}/view",
            "create_url": f"https://www.canva.com/design/{id_}/remix",
            "thumbnail": {"width": 376, "height": round(376 * h / w), "url": f"https://document-export.canva.com/{id_}/thumbnail/0001.png"},
            "created_at": ts("2026-11-03T09:00:00"),
            "updated_at": ts("2026-11-12T15:30:00"),
        }
        templates.append(t)
        dataset = {"dataset": {k: {"type": v} for k, v in fields.items() if v}}
        write_json(api / "brand-templates" / f"{id_}.json", {"brand_template": t})
        write_json(api / "brand-templates" / f"{id_}.dataset.json", dataset)
        responses[f"/v1/brand-templates/{id_}"] = {"json": {"brand_template": t}}
        responses[f"/v1/brand-templates/{id_}/dataset"] = {"json": dataset}
    write_json(api / "brand-templates.json", {"items": templates})
    responses["/v1/brand-templates"] = {"json": {"items": templates}}

    write_json(
        DIR / "brand-kit.json",
        {
            "_note": "SYNTHETIC and NOT a Connect API response: the Canva Connect API does not expose Brand Kits, so this is the Halden Brand Kit as a designer would copy it from the Canva UI. Body font is still Work Sans (Conflict: Karla everywhere else).",
            "name": "Halden",
            "colors": [{"name": c["name"], "hex": c["hex"]} for c in brand.PALETTE],
            "fonts": {
                "heading": {"family": brand.FONTS["display"]["family"], "weight": "SemiBold"},
                "subheading": {"family": brand.CANVA_BODY_FONT, "weight": "Medium"},
                "body": {"family": brand.CANVA_BODY_FONT, "weight": "Regular"},
            },
            "logos": ["halden-logo-primary.svg", "halden-mark.svg", "halden-logo-mono.svg"],
            "brand_voice": brand.VOICE_SUMMARY,
            "updated": "2023-05-14",
        },
    )

    for name, (fn, _, _) in images.EXPORTS.items():
        p = DIR / "exports" / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(fn())

    write_json(
        DIR / "recording.json",
        {
            "_note": "SYNTHETIC. Fake Canva Connect API responses for the fictional brand Halden, keyed by request path (host https://api.canva.com/rest). POST /v1/exports is keyed as 'POST /v1/exports <design_id> <format>'; export download URLs map to PNGs under canva/exports/. Generated by scripts/mock/generate_halden.py.",
            "team": TEAM,
            "responses": responses,
        },
    )
