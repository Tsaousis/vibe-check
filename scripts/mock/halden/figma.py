"""Fake Figma file in the REST shape src/connectors/figma.ts consumes (same layout as arbio-library.json)."""

from urllib.parse import quote

from . import brand, logos
from .util import OUT, hex_to_rgba01, write_json

FILE_KEY = "HaLd3nBrandL1brary"
FILE_NAME = "Halden Brand Library"
MODIFIED = "2026-11-25T09:30:00Z"
IMG_HOST = "https://figma-alpha-api.s3.us-west-2.amazonaws.com/images"

FILL_STYLES = [
    # node id, style name, palette key, description
    ("1:2", "Brand/Kiln Black", "kiln-black", "Primary: logo, text, headlines"),
    ("1:3", "Brand/Raw Clay", "raw-clay", "Default background"),
    ("1:4", "Brand/Glaze White", "glaze-white", "Paper and page backgrounds"),
    ("1:5", "Secondary/Fjord", "fjord", "Sø glaze, links, campaign panels"),
    ("1:6", "Accent/Ember", "ember", "Darkened for contrast on Raw Clay (AW26). One element per layout"),
    ("1:7", "Neutral/Ash", "ash", "Captions and dividers"),
]
TEXT_IDS = ["1:8", "1:9", "1:10", "1:11", "1:12", "1:13"]
LOGOS = [("2:2", "Logo / Primary", "FRAME"), ("2:4", "Logomark", "COMPONENT"), ("2:6", "Logo / Mono", "COMPONENT")]


def hex_for(key: str) -> str:
    return brand.FIGMA_EMBER_HEX if key == "ember" else brand.COLOR[key]["hex"]


def node(id_: str, name: str, type_: str, children: list | None = None) -> dict:
    n = {"id": id_, "name": name, "type": type_}
    if children is not None:
        n["children"] = children
    return n


def document() -> dict:
    swatches = [node(f"2:{20 + i}", c["name"], "RECTANGLE") for i, c in enumerate(brand.PALETTE)]
    return node("0:0", "Document", "DOCUMENT", [
        node("0:1", "Brand", "CANVAS", [
            node("2:1", "Identity", "SECTION", [
                node("2:2", "Logo / Primary", "FRAME", [node("2:3", "halden", "VECTOR"), node("2:30", "Bowl", "GROUP")]),
                node("2:4", "Logomark", "COMPONENT", [node("2:5", "Ring", "ELLIPSE"), node("2:31", "Disc", "ELLIPSE")]),
                node("2:6", "Logo / Mono", "COMPONENT", [node("2:7", "halden mono", "VECTOR")]),
                node("2:8", "Colour swatches", "FRAME", swatches),
                node("2:9", "Type specimen", "FRAME", [node("2:10", "Room for one more.", "TEXT"), node("2:11", "Body sample", "TEXT")]),
            ]),
        ]),
        node("0:2", "Social", "CANVAS", [
            node("3:1", "The Long Table", "SECTION", [
                node("3:2", "IG post 4:5 / Room for one more", "FRAME", [node("3:3", "Mark", "INSTANCE"), node("3:4", "Headline", "TEXT")]),
                node("3:5", "IG story 9:16 / Plates for the second helping", "FRAME", [node("3:6", "Mark", "INSTANCE")]),
                node("3:7", "Newsletter header", "FRAME", [node("3:8", "Footer logo", "INSTANCE")]),
            ]),
        ]),
    ])


def generate() -> None:
    styles = {}
    for id_, name, _, desc in FILL_STYLES:
        styles[id_] = {"key": f"k{id_.replace(':', '')}", "name": name, "styleType": "FILL", "remote": False, "description": desc}
    for id_, t in zip(TEXT_IDS, brand.TYPE_SCALE):
        styles[id_] = {"key": f"k{id_.replace(':', '')}", "name": t[0], "styleType": "TEXT", "remote": False, "description": t[7]}
    styles["1:14"] = {"key": "k114", "name": "Shadow/None (do not use)", "styleType": "EFFECT", "remote": False, "description": "Halden never uses drop shadows"}

    file = {
        "name": FILE_NAME,
        "lastModified": MODIFIED,
        "thumbnailUrl": f"{IMG_HOST}/halden-thumbnail.png",
        "version": "2051993817",
        "role": "viewer",
        "editorType": "figma",
        "linkAccess": "org_view",
        "document": document(),
        "components": {
            "2:4": {"key": "c24", "name": "Logomark", "description": "The bowl. Use alone at 16 px and up.", "remote": False, "documentationLinks": []},
            "2:6": {"key": "c26", "name": "Logo / Mono", "description": "Single colour: Kiln Black or Glaze White only.", "remote": False, "documentationLinks": []},
        },
        "componentSets": {},
        "styles": styles,
        "schemaVersion": 0,
    }

    published = {
        "status": 200,
        "error": False,
        "meta": {
            "styles": [
                {
                    "key": s["key"], "file_key": FILE_KEY, "node_id": id_, "style_type": s["styleType"], "name": s["name"],
                    "description": s["description"], "thumbnail_url": "", "created_at": "2025-10-01T00:00:00Z",
                    "updated_at": MODIFIED, "sort_position": "", "user": {"id": "1093", "handle": brand.PEOPLE["mads"]["name"], "img_url": ""},
                }
                for id_, s in styles.items() if s["styleType"] != "EFFECT"
            ]
        },
    }

    nodes = {}
    for id_, name, key, _ in FILL_STYLES:
        nodes[id_] = {"document": {"id": id_, "name": name, "type": "RECTANGLE", "fills": [{"blendMode": "NORMAL", "type": "SOLID", "color": hex_to_rgba01(hex_for(key))}]}, "components": {}, "styles": {}}
    for id_, (name, fkey, weight, size, lh, ls, case, _) in zip(TEXT_IDS, brand.TYPE_SCALE):
        family = brand.FONTS[fkey]["family"]
        style = {
            "fontFamily": family,
            "fontPostScriptName": f"{family.replace(' ', '')}-{ {400: 'Regular', 600: 'SemiBold', 700: 'Bold'}[weight] }",
            "fontWeight": weight,
            "fontSize": size,
            "lineHeightPx": lh,
            "letterSpacing": ls,
            "textAlignHorizontal": "LEFT",
        }
        if case != "ORIGINAL":
            style["textCase"] = case
        nodes[id_] = {"document": {"id": id_, "name": name, "type": "TEXT", "characters": "Ag", "style": style}, "components": {}, "styles": {}}
    wanted = [i for i, s in styles.items() if s["styleType"] in ("FILL", "TEXT")]

    coll = "VariableCollectionId:4:1"
    mode = "4:0"
    var = lambda n: f"VariableID:4:{n}"
    variables = {
        var(2): ("palette/ember", "COLOR", hex_to_rgba01(brand.FIGMA_EMBER_HEX)),
        var(3): ("palette/fjord", "COLOR", hex_to_rgba01(brand.COLOR["fjord"]["hex"])),
        var(4): ("palette/kiln-black", "COLOR", hex_to_rgba01(brand.COLOR["kiln-black"]["hex"])),
        var(5): ("palette/raw-clay", "COLOR", hex_to_rgba01(brand.COLOR["raw-clay"]["hex"])),
        var(6): ("color/accent", "COLOR", {"type": "VARIABLE_ALIAS", "id": var(2)}),
        var(7): ("color/background", "COLOR", {"type": "VARIABLE_ALIAS", "id": var(5)}),
        var(8): ("color/text", "COLOR", {"type": "VARIABLE_ALIAS", "id": var(4)}),
        var(9): ("radius/card", "FLOAT", 2),
        var(10): ("spacing/base", "FLOAT", 8),
        var(11): ("spacing/clear-space-ratio", "FLOAT", 0.36),
    }
    variables_json = {
        "status": 200,
        "error": False,
        "meta": {
            "variableCollections": {coll: {"id": coll, "name": "Halden tokens", "key": "vc41", "modes": [{"modeId": mode, "name": "Default"}], "defaultModeId": mode, "remote": False, "hiddenFromPublishing": False, "variableIds": list(variables)}},
            "variables": {
                id_: {"id": id_, "name": n, "key": f"v{id_[-1]}", "variableCollectionId": coll, "resolvedType": t, "valuesByMode": {mode: v}, "remote": False, "description": "", "hiddenFromPublishing": False, "scopes": ["ALL_SCOPES"], "codeSyntax": {}}
                for id_, (n, t, v) in variables.items()
            },
        },
    }

    svgs = {"2:2": logos.primary_svg(), "2:4": logos.mark_svg(), "2:6": logos.mono_svg()}
    images = {id_: f"{IMG_HOST}/halden-{name.lower().replace(' / ', '-').replace(' ', '-')}-{id_.replace(':', '-')}.svg" for id_, name, _ in LOGOS}

    responses = {
        f"/v1/files/{FILE_KEY}?depth=4": {"json": file},
        f"/v1/files/{FILE_KEY}/styles": {"json": published},
        f"/v1/files/{FILE_KEY}/nodes?ids={quote(','.join(wanted), safe='')}": {"json": {"name": FILE_NAME, "lastModified": MODIFIED, "nodes": nodes}},
        f"/v1/files/{FILE_KEY}/variables/local": {"json": variables_json},
        f"/v1/images/{FILE_KEY}?ids={quote(','.join(i for i, _, _ in LOGOS), safe='')}&format=svg": {"json": {"err": None, "images": images, "status": 200}},
    }
    for id_, url in images.items():
        responses[url] = {"text": svgs[id_], "contentType": "image/svg+xml"}

    rec = {
        "_note": "SYNTHETIC. Fake Figma REST responses for the fictional brand Halden (shapes from https://www.figma.com/developers/api). Accent/Ember is #B5552F here on purpose (the brand book says #C2673E): a deliberate Conflict. Generated by scripts/mock/generate_halden.py.",
        "fileKey": FILE_KEY,
        "responses": responses,
    }
    write_json(OUT / "figma" / "halden-library.json", rec)
