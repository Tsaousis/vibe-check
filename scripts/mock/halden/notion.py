"""Fake Notion workspace: API JSON (pages, block children, database + query) and a Markdown export."""

from . import brand
from .util import OUT, uid, write_json, write_text

API = "https://api.notion.com"
DIR = OUT / "notion"
CREATED = "2025-09-02T08:14:00.000Z"
EDITED = "2026-11-24T15:42:00.000Z"
USERS = {k: uid("notion-user", k) for k in brand.PEOPLE}
WORKSPACE_PAGE = uid("notion-page", "halden-brand")


def user(key: str = "ida") -> dict:
    return {"object": "user", "id": USERS[key]}


def rt(text: str, bold: bool = False, italic: bool = False, code: bool = False, link: str | None = None) -> dict:
    return {
        "type": "text",
        "text": {"content": text, "link": {"url": link} if link else None},
        "annotations": {"bold": bold, "italic": italic, "strikethrough": False, "underline": False, "code": code, "color": "default"},
        "plain_text": text,
        "href": link,
    }


def rich(*parts) -> list[dict]:
    """Strings are plain; ("text", "b") is bold, ("text", "i") italic, ("text", "c") code."""
    out = []
    for p in parts:
        if isinstance(p, str):
            out.append(rt(p))
        else:
            t, f = p
            out.append(rt(t, bold="b" in f, italic="i" in f, code="c" in f))
    return out


def notion_url(title: str, id_: str) -> str:
    slug = "".join(c if c.isalnum() else "-" for c in title).strip("-")
    while "--" in slug:
        slug = slug.replace("--", "-")
    return f"https://www.notion.so/haldenstudio/{slug}-{id_.replace('-', '')}"


class Blocks:
    """Collects block objects for one page in Notion API shape."""

    def __init__(self, page_key: str, page_id: str, author: str = "ida"):
        self.page_key, self.page_id, self.author, self.items = page_key, page_id, author, []

    def _add(self, type_: str, body: dict, has_children: bool = False) -> dict:
        b = {
            "object": "block",
            "id": uid("notion-block", self.page_key, str(len(self.items))),
            "parent": {"type": "page_id", "page_id": self.page_id},
            "created_time": CREATED,
            "last_edited_time": EDITED,
            "created_by": user(self.author),
            "last_edited_by": user(self.author),
            "has_children": has_children,
            "archived": False,
            "in_trash": False,
            "type": type_,
            type_: body,
        }
        self.items.append(b)
        return b

    def h(self, level: int, *text):
        self._add(f"heading_{level}", {"rich_text": rich(*text), "is_toggleable": False, "color": "default"})

    def p(self, *text):
        self._add("paragraph", {"rich_text": rich(*text), "color": "default"})

    def li(self, *text):
        self._add("bulleted_list_item", {"rich_text": rich(*text), "color": "default"})

    def ol(self, *text):
        self._add("numbered_list_item", {"rich_text": rich(*text), "color": "default"})

    def quote(self, *text):
        self._add("quote", {"rich_text": rich(*text), "color": "default"})

    def callout(self, emoji: str, *text, color: str = "gray_background"):
        self._add("callout", {"rich_text": rich(*text), "icon": {"type": "emoji", "emoji": emoji}, "color": color})

    def divider(self):
        self._add("divider", {})

    def child_page(self, title: str, id_: str):
        b = self._add("child_page", {"title": title}, has_children=True)
        b["id"] = id_

    def child_database(self, title: str, id_: str):
        b = self._add("child_database", {"title": title})
        b["id"] = id_

    def table(self, header: list[str], rows: list[list[str]]):
        """Notion tables: the table block's children are table_row blocks (listed inline here under `children`)."""
        b = self._add("table", {"table_width": len(header), "has_column_header": True, "has_row_header": False}, has_children=True)
        b["children"] = [
            {
                "object": "block",
                "id": uid("notion-block", self.page_key, str(len(self.items) - 1), "row", str(i)),
                "parent": {"type": "block_id", "block_id": b["id"]},
                "type": "table_row",
                "table_row": {"cells": [[rt(c)] for c in row]},
            }
            for i, row in enumerate([header, *rows])
        ]

    def listing(self) -> dict:
        # The API returns table rows from GET /v1/blocks/{table_id}/children; keep them nested for readability.
        return {"object": "list", "results": self.items, "next_cursor": None, "has_more": False, "type": "block", "block": {}, "request_id": uid("notion-req", self.page_key)}


def page_object(key: str, title: str, emoji: str, parent: dict, author: str = "ida", properties: dict | None = None) -> dict:
    id_ = uid("notion-page", key)
    props = properties or {"title": {"id": "title", "type": "title", "title": [rt(title)]}}
    return {
        "object": "page",
        "id": id_,
        "created_time": CREATED,
        "last_edited_time": EDITED,
        "created_by": user(author),
        "last_edited_by": user(author),
        "cover": None,
        "icon": {"type": "emoji", "emoji": emoji},
        "parent": parent,
        "archived": False,
        "in_trash": False,
        "properties": props,
        "url": notion_url(title, id_),
        "public_url": None,
        "request_id": uid("notion-req", "page", key),
    }


# --- pages -------------------------------------------------------------------------------------

def brand_voice(page_id: str) -> Blocks:
    b = Blocks("brand-voice", page_id)
    b.callout("🗣️", "How Halden sounds. Owner: ", (brand.PEOPLE["ida"]["name"], "b"), ". Read this before writing anything public.")
    b.p((brand.VOICE_SUMMARY, "b"))
    b.h(2, "Principles")
    for name, desc, _, _ in brand.VOICE_PRINCIPLES:
        b.ol((name, "b"), f": {desc}")
    b.h(2, "Say this, not that")
    b.table(["Principle", "We say", "We don't say"], [[n, say, dont] for n, _, say, dont in brand.VOICE_PRINCIPLES])
    b.h(2, "Rules")
    for r in brand.VOICE_RULES:
        b.li(r)
    b.h(2, "Words")
    b.p(("Use: ", "b"), ", ".join(brand.SAY))
    b.p(("Avoid: ", "b"), ", ".join(brand.AVOID))
    b.h(2, "Channel notes")
    for ch in brand.CHANNELS.values():
        b.h(3, ch["name"])
        for n in ch["notes"]:
            b.li(n)
    b.divider()
    b.quote(brand.TAGLINE)
    return b


def do_and_dont(page_id: str) -> Blocks:
    b = Blocks("do-and-dont", page_id)
    b.callout("✅", "The short list. If something here disagrees with the brand book, ask Ida.")
    b.h(2, "Do")
    for d in brand.DOS:
        b.li(d)
    b.h(2, "Don't")
    for d in brand.DONTS:
        b.li(d)
    b.h(2, "Colours")
    for c in brand.PALETTE:
        b.li((c["name"], "b"), " ", (c["hex"], "c"), f": {c['role']}")
    b.h(2, "Type")
    for f in brand.FONTS.values():
        b.li((f["family"], "b"), f": {f['use']}")
    b.h(2, "Photos")
    for r in brand.IMAGERY_RULES:
        b.li(r)
    b.h(2, "Logo")
    for r in brand.LOGO_RULES:
        b.li(r)
    return b


def campaign_brief(c: dict, page_id: str) -> Blocks:
    b = Blocks(f"campaign-{c['key']}", page_id, author=c["owner"])
    b.callout("🕯️" if c["key"] == "the-long-table" else "📌", (c["line"], "b"), f"  {c['season']}, {c['start']} to {c['end'] or 'open'}")
    b.p(c["summary"])
    b.h(2, "Products")
    for p in c["products"]:
        b.li(p)
    b.h(2, "Visual direction")
    for v in c["visuals"]:
        b.li(v)
    b.h(2, "Key messages")
    for m in c["messages"]:
        b.li(m)
    b.h(2, "Channels")
    b.p(", ".join(c["channels"]), ". Hashtag ", (c["hashtag"], "c"), ", always with ", ("#haldenstudio", "c"), ".")
    return b


# --- database ----------------------------------------------------------------------------------

STATUS_COLORS = {"Idea": "gray", "Planned": "blue", "Live": "green", "Done": "brown"}
CHANNEL_COLORS = {"Instagram": "pink", "Newsletter": "yellow", "Shop window": "orange", "Pinterest": "red"}
PROP_IDS = {"Name": "title", "Status": "a%3Bst", "Season": "Ss%3Dn", "Dates": "D%7Bt%5E", "Channels": "chNl", "Owner": "0wnr", "Key message": "kMsg", "Hashtag": "h%23tg"}


def option(name: str, color: str) -> dict:
    return {"id": uid("notion-option", name)[:8], "name": name, "color": color}


def campaigns_database(db_id: str) -> dict:
    return {
        "object": "database",
        "id": db_id,
        "cover": None,
        "icon": {"type": "emoji", "emoji": "📣"},
        "created_time": CREATED,
        "last_edited_time": EDITED,
        "created_by": user("ida"),
        "last_edited_by": user("sofie"),
        "title": [rt("Campaigns")],
        "description": [rt("Every Halden campaign, past and planned. The live one is the current direction.")],
        "is_inline": False,
        "properties": {
            "Name": {"id": "title", "name": "Name", "type": "title", "title": {}},
            "Status": {"id": PROP_IDS["Status"], "name": "Status", "type": "select", "select": {"options": [option(s, c) for s, c in STATUS_COLORS.items()]}},
            "Season": {"id": PROP_IDS["Season"], "name": "Season", "type": "select", "select": {"options": [option(s, "default") for s in sorted({c["season"] for c in brand.CAMPAIGNS})]}},
            "Dates": {"id": PROP_IDS["Dates"], "name": "Dates", "type": "date", "date": {}},
            "Channels": {"id": PROP_IDS["Channels"], "name": "Channels", "type": "multi_select", "multi_select": {"options": [option(s, c) for s, c in CHANNEL_COLORS.items()]}},
            "Owner": {"id": PROP_IDS["Owner"], "name": "Owner", "type": "people", "people": {}},
            "Key message": {"id": PROP_IDS["Key message"], "name": "Key message", "type": "rich_text", "rich_text": {}},
            "Hashtag": {"id": PROP_IDS["Hashtag"], "name": "Hashtag", "type": "rich_text", "rich_text": {}},
        },
        "parent": {"type": "page_id", "page_id": WORKSPACE_PAGE},
        "url": f"https://www.notion.so/haldenstudio/{db_id.replace('-', '')}",
        "public_url": None,
        "archived": False,
        "in_trash": False,
        "request_id": uid("notion-req", "database"),
    }


def campaign_row(c: dict, db_id: str) -> dict:
    props = {
        "Name": {"id": "title", "type": "title", "title": [rt(c["name"])]},
        "Status": {"id": PROP_IDS["Status"], "type": "select", "select": option(c["status"], STATUS_COLORS[c["status"]])},
        "Season": {"id": PROP_IDS["Season"], "type": "select", "select": option(c["season"], "default")},
        "Dates": {"id": PROP_IDS["Dates"], "type": "date", "date": {"start": c["start"], "end": c["end"], "time_zone": None}},
        "Channels": {"id": PROP_IDS["Channels"], "type": "multi_select", "multi_select": [option(ch, CHANNEL_COLORS[ch]) for ch in c["channels"]]},
        "Owner": {"id": PROP_IDS["Owner"], "type": "people", "people": [{"object": "user", "id": USERS[c["owner"]], "name": brand.PEOPLE[c["owner"]]["name"], "type": "person", "person": {"email": brand.PEOPLE[c["owner"]]["email"]}}]},
        "Key message": {"id": PROP_IDS["Key message"], "type": "rich_text", "rich_text": [rt(c["line"])]},
        "Hashtag": {"id": PROP_IDS["Hashtag"], "type": "rich_text", "rich_text": [rt(c["hashtag"])]},
    }
    p = page_object(f"campaign-{c['key']}", c["name"], "🕯️" if c["key"] == "the-long-table" else "📌", {"type": "database_id", "database_id": db_id}, c["owner"], props)
    del p["request_id"]
    return p


# --- Markdown export ---------------------------------------------------------------------------

def md_rich(parts: list[dict]) -> str:
    out = []
    for p in parts:
        t, a = p["plain_text"], p["annotations"]
        if a["code"]:
            t = f"`{t}`"
        if a["bold"]:
            t = f"**{t}**"
        if a["italic"]:
            t = f"_{t}_"
        out.append(t)
    return "".join(out)


def to_markdown(title: str, emoji: str, blocks: list[dict]) -> str:
    lines = [f"# {emoji} {title}", ""]
    n = 0
    for i, b in enumerate(blocks):
        t = b["type"]
        body = b[t]
        n = n + 1 if t == "numbered_list_item" else 0
        if t.startswith("heading_"):
            lines += ["#" * (int(t[-1]) + 1) + " " + md_rich(body["rich_text"]), ""]
        elif t == "paragraph":
            lines += [md_rich(body["rich_text"]), ""]
        elif t == "bulleted_list_item":
            lines.append("- " + md_rich(body["rich_text"]))
        elif t == "numbered_list_item":
            lines.append(f"{n}. " + md_rich(body["rich_text"]))
        elif t == "quote":
            lines += ["> " + md_rich(body["rich_text"]), ""]
        elif t == "callout":
            lines += [f"> {body['icon']['emoji']} " + md_rich(body["rich_text"]), ""]
        elif t == "divider":
            lines += ["---", ""]
        elif t in ("child_page", "child_database"):
            lines.append(f"- [{body['title']}]({body['title'].replace(' ', '%20')}.md)")
        elif t == "table":
            rows = [[md_rich(c) for c in r["table_row"]["cells"]] for r in b["children"]]
            lines += ["| " + " | ".join(rows[0]) + " |", "| " + " | ".join("---" for _ in rows[0]) + " |"]
            lines += ["| " + " | ".join(r) + " |" for r in rows[1:]] + [""]
        if t in ("bulleted_list_item", "numbered_list_item"):
            nxt = blocks[i + 1]["type"] if i + 1 < len(blocks) else None
            if nxt != t:
                lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def generate() -> dict:
    root = page_object("halden-brand", "Halden Brand", "🏺", {"type": "workspace", "workspace": True})
    voice = page_object("brand-voice", "Brand voice", "🗣️", {"type": "page_id", "page_id": root["id"]})
    dodont = page_object("do-and-dont", "Do and don't", "✅", {"type": "page_id", "page_id": root["id"]}, author="sofie")
    db_id = uid("notion-database", "campaigns")
    db = campaigns_database(db_id)

    root_blocks = Blocks("halden-brand", root["id"])
    root_blocks.p(brand.SUMMARY)
    root_blocks.quote(brand.MISSION)
    root_blocks.child_page("Brand voice", voice["id"])
    root_blocks.child_page("Do and don't", dodont["id"])
    root_blocks.child_database("Campaigns", db_id)
    root_blocks.callout("📁", "Logos, fonts and the brand book PDF live in the shared drive: Halden / Brand.")

    voice_blocks = brand_voice(voice["id"])
    dodont_blocks = do_and_dont(dodont["id"])
    rows = [campaign_row(c, db_id) for c in brand.CAMPAIGNS]
    briefs = {c["key"]: campaign_brief(c, r["id"]) for c, r in zip(brand.CAMPAIGNS, rows)}
    query = {"object": "list", "results": rows, "next_cursor": None, "has_more": False, "type": "page_or_database", "page_or_database": {}, "request_id": uid("notion-req", "query")}
    search = {
        "object": "list",
        "results": [{k: v for k, v in o.items() if k != "request_id"} for o in (root, voice, dodont, db)],
        "next_cursor": None,
        "has_more": False,
        "type": "page_or_database",
        "page_or_database": {},
        "request_id": uid("notion-req", "search"),
    }

    api = DIR / "api"
    pages = {"halden-brand": (root, root_blocks), "brand-voice": (voice, voice_blocks), "do-and-dont": (dodont, dodont_blocks)}
    for c, r in zip(brand.CAMPAIGNS, rows):
        pages[f"campaign-{c['key']}"] = (r, briefs[c["key"]])
    responses = {"/v1/search": {"method": "POST", "json": search}}
    for key, (page, blocks) in pages.items():
        write_json(api / "pages" / f"{key}.json", page)
        write_json(api / "blocks" / f"{key}.json", blocks.listing())
        responses[f"/v1/pages/{page['id']}"] = {"json": page}
        responses[f"/v1/blocks/{page['id']}/children?page_size=100"] = {"json": blocks.listing()}
    write_json(api / "databases" / "campaigns.json", db)
    write_json(api / "databases" / "campaigns-query.json", query)
    write_json(api / "search.json", search)
    responses[f"/v1/databases/{db_id}"] = {"json": db}
    responses[f"/v1/databases/{db_id}/query"] = {"method": "POST", "json": query}
    write_json(
        DIR / "recording.json",
        {
            "_note": "SYNTHETIC. Fake Notion API responses for the fictional brand Halden, keyed by request path (host https://api.notion.com, Notion-Version 2022-06-28). Generated by scripts/mock/generate_halden.py.",
            "workspace": "Halden Studio",
            "rootPageId": root["id"],
            "responses": responses,
        },
    )

    exp = DIR / "export"
    write_text(exp / "Halden Brand.md", to_markdown("Halden Brand", "🏺", root_blocks.items))
    write_text(exp / "Brand voice.md", to_markdown("Brand voice", "🗣️", voice_blocks.items))
    write_text(exp / "Do and don't.md", to_markdown("Do and don't", "✅", dodont_blocks.items))
    table = ["| Name | Status | Season | Dates | Channels | Owner | Key message | Hashtag |", "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    for c in brand.CAMPAIGNS:
        table.append(f"| [{c['name']}](Campaigns/{c['name'].replace(' ', '%20')}.md) | {c['status']} | {c['season']} | {c['start']} → {c['end'] or ''} | {', '.join(c['channels'])} | {brand.PEOPLE[c['owner']]['name']} | {c['line']} | {c['hashtag']} |")
    write_text(exp / "Campaigns.md", "# 📣 Campaigns\n\nEvery Halden campaign, past and planned. The live one is the current direction.\n\n" + "\n".join(table) + "\n")
    for c in brand.CAMPAIGNS:
        write_text(exp / "Campaigns" / f"{c['name']}.md", to_markdown(c["name"], "🕯️" if c["key"] == "the-long-table" else "📌", briefs[c["key"]].items))
    return {"rootPageId": root["id"], "databaseId": db_id}
