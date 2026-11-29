"""Halden: the single source of truth for the synthetic brand.

Every mock Source (Notion, Canva, brand folder, Figma) is rendered from this module so the
brand stays coherent. Deliberate Conflicts between Sources are listed in CONFLICTS and are
the only places where a Source departs from the canonical values below.
"""

SLUG = "halden"
NAME = "Halden"
LEGAL_NAME = "Halden Studio ApS"
WEBSITE = "https://halden.example"
INSTAGRAM = "@haldenstudio"
CITY = "Copenhagen"
STUDIO = "Rentemestervej 14, 2400 Copenhagen NV"
SHOP = "Jægersborggade 31, 2200 Copenhagen N"
FOUNDED = 2016
TAGLINE = "Made slowly. Used daily."
MISSION = "We make stoneware for tables that get used every day, not for shelves."
SUMMARY = (
    "Halden is a small ceramics and homeware studio in Copenhagen NV. Eight potters throw, glaze and fire "
    "stoneware tableware by hand: bowls, plates, cups and jugs meant for everyday use. The brand is calm, "
    "plain and warm, and it lets the clay and the table do the talking."
)

PEOPLE = {
    "ida": {"name": "Ida Halberg", "role": "Founder and head of brand", "email": "ida@halden.example"},
    "mads": {"name": "Mads Kjær", "role": "Designer (Figma library owner)", "email": "mads@halden.example"},
    "sofie": {"name": "Sofie Lind", "role": "Social and content (Canva)", "email": "sofie@halden.example"},
}

VALUES = [
    ("Use over display", "A bowl is finished when someone eats from it. We design for the dishwasher, not the shelf."),
    ("The hand shows", "Every piece is thrown by hand. Small differences in glaze and edge are the point, not a flaw."),
    ("Slow on purpose", "Two firings, three weeks from clay to table. We would rather make fewer pieces well."),
    ("Keep it local", "Clay from Bornholm, kilns in Copenhagen NV, packaging without plastic."),
]

# Canonical palette (brand book). Figma's Accent/Ember differs on purpose: see CONFLICTS.
PALETTE = [
    {"key": "kiln-black", "name": "Kiln Black", "hex": "#2B2724", "role": "Primary: logo, text and headlines", "share": 25},
    {"key": "raw-clay", "name": "Raw Clay", "hex": "#E8DDD0", "role": "Primary background for product and social", "share": 40},
    {"key": "glaze-white", "name": "Glaze White", "hex": "#F6F3EE", "role": "Paper, packaging and page backgrounds", "share": 20},
    {"key": "fjord", "name": "Fjord", "hex": "#3F6B70", "role": "Secondary: the Sø glaze, links and campaign panels", "share": 10},
    {"key": "ember", "name": "Ember", "hex": "#C2673E", "role": "Accent: at most one element per layout (price, call to action)", "share": 4},
    {"key": "ash", "name": "Ash", "hex": "#9C958C", "role": "Neutral: captions, dividers and secondary text", "share": 1},
]
COLOR = {c["key"]: c for c in PALETTE}

FIGMA_EMBER_HEX = "#B5552F"  # Conflict: Figma darkened Ember "for contrast on Raw Clay".

FONTS = {
    "display": {
        "family": "Cormorant Garamond",
        "weights": [400, 600],
        "use": "Headlines and the wordmark. SemiBold (600) for headlines, Regular (400) for pull quotes.",
        "url": "https://fonts.google.com/specimen/Cormorant+Garamond",
        "licence": "SIL Open Font License 1.1",
        "fallback": "Georgia, serif",
    },
    "text": {
        "family": "Karla",
        "weights": [400, 700],
        "use": "Body copy, captions, buttons and labels. Bold (700) only for eyebrows and labels.",
        "url": "https://fonts.google.com/specimen/Karla",
        "licence": "SIL Open Font License 1.1",
        "fallback": "Helvetica, Arial, sans-serif",
    },
}
CANVA_BODY_FONT = "Work Sans"  # Conflict: Canva Brand Kit still has the 2023 body font.

TYPE_SCALE = [
    # name, font key, weight, size px, line height px, letter spacing px, case, description
    ("Display/H1", "display", 600, 56, 60, -0.5, "ORIGINAL", "Headlines, sentence case"),
    ("Display/H2", "display", 600, 40, 44, -0.3, "ORIGINAL", "Section titles"),
    ("Display/Quote", "display", 400, 28, 34, 0, "ORIGINAL", "Pull quotes and campaign lines"),
    ("Body/Regular", "text", 400, 16, 24, 0, "ORIGINAL", "Body copy"),
    ("Label/Eyebrow", "text", 700, 12, 16, 1.2, "UPPER", "Eyebrows and labels: the only text in capitals"),
    ("Caption/Small", "text", 400, 13, 18, 0, "ORIGINAL", "Captions and product details"),
]

TYPE_RULES = [
    "Use only Cormorant Garamond and Karla. Never add a third typeface.",
    "Set headlines in Cormorant Garamond SemiBold, sentence case, never all caps.",
    "Set body copy in Karla Regular, 16 px minimum on screen and 9 pt in print.",
    "Only eyebrows and labels are in capitals: Karla Bold 12 px with 1.2 px letter spacing.",
    "Never set body copy in Cormorant Garamond and never italicise Karla.",
    "Left-align text. Centre only the wordmark and single campaign lines.",
]

VOICE_SUMMARY = "Calm, plain, warm, a little dry. We sound like a potter talking across the table, not a shop."
VOICE_PRINCIPLES = [
    ("Say it plainly", "Short sentences, everyday words.", "We fire it twice.", "Our artisanal double-firing process elevates every piece."),
    ("Talk about use", "Describe what the piece does on a Tuesday, not what it says about you.", "Big enough for soup, small enough to hold in one hand.", "A statement piece for the discerning home."),
    ("Warm, not sweet", "Kind and direct. No exclamation marks, no superlatives.", "This one took three tries. We like it.", "Our most perfect bowl ever!!"),
    ("A little dry", "Gentle humour is welcome, never at the customer's expense.", "Dishwasher safe. Toddler safe is up to you.", "LOL, oops, we did it again"),
]
VOICE_RULES = [
    "Write in British English (colour, grey, centre).",
    "Use sentence case for every headline, button and subject line.",
    "Never use exclamation marks.",
    "Never use the words hygge, artisanal, curated, elevate, luxury or must-have.",
    "Use Danish words only for product names (Sø, Eng, Mørk) and always keep the diacritics.",
    "Write numbers as numerals: 3 weeks, 2 firings, 450 ml.",
    "Name the potter when we know who made the piece.",
    "Never use emoji.",  # Conflict: the Social Playbook allows one per caption.
]
SAY = ["stoneware", "glaze", "thrown by hand", "studio", "table", "everyday", "seconds"]
AVOID = ["hygge", "artisanal", "curated", "elevate", "luxury", "must-have", "flawless", "perfect"]

LOGO = {
    "primary": "Bowl mark and lowercase 'halden' wordmark in Cormorant Garamond SemiBold, side by side.",
    "mark": "The bowl: a ring with a smaller, slightly off-centre disc, a thrown bowl seen from above.",
    "mono": "Single-colour version in Kiln Black or Glaze White for stamps, packaging and embossing.",
    "clear_space": "Keep clear space equal to the height of the disc (x) on every side.",
    "min_size": "Minimum size: primary 24 px tall on screen and 10 mm in print; the mark alone 16 px.",
}
LOGO_RULES = [
    "Use Kiln Black on light backgrounds and Glaze White on Fjord, Kiln Black or photos.",
    "Keep clear space equal to the height of the disc in the mark on every side.",
    "Never set the logo smaller than 24 px tall (16 px for the mark alone).",
    "Never recolour the logo in Ember, Ash or any colour outside the palette.",
    "Never stretch, rotate, outline or add shadows to the logo.",
    "Never retype the wordmark in another font; always use the supplied files.",
    "Never place the logo on a busy part of a photo.",
]

IMAGERY_RULES = [
    "Shoot in natural daylight from the north window; no flash and no ring lights.",
    "Show pieces in use: food, coffee, flowers and tables that have been eaten at.",
    "Keep the clay texture and glaze drips visible; never retouch away the maker's marks.",
    "Grade muted and warm; never saturated, never filtered.",
    "Use Raw Clay or Glaze White for product shots, never pure white (#FFFFFF) seamless.",
    "Props are linen, wood and stone only: no plastic and no other brands' logos.",
    "Show people through their hands and their work, not their faces.",  # Conflict: Playbook's Meet the maker.
    "Crop 4:5 for Instagram feed, 9:16 for Stories, 2:3 for Pinterest.",
]

DOS = [
    "Show the piece in use, on a real table.",
    "Name the potter who made it.",
    "Keep one Ember element per layout, at most.",
    "Leave space: let Raw Clay breathe around the product.",
    "Write like you would speak to a customer in the shop on Jægersborggade.",
]
DONTS = [
    "Never show faces. Hands, tables and pots only.",  # Conflict with the Social Playbook.
    "Never use emoji, in any channel.",  # Conflict with the Social Playbook.
    "Never use the word hygge.",
    "No discounts language like 'SALE' or 'last chance'; seconds are 'seconds'.",
    "No pure white backgrounds and no stock photos.",
    "Never put the logo in Ember.",
]

CAMPAIGNS = [
    {
        "key": "the-long-table",
        "name": "The Long Table",
        "season": "AW26",
        "status": "Live",
        "start": "2026-11-16",
        "end": "2027-01-31",
        "channels": ["Instagram", "Newsletter", "Shop window", "Pinterest"],
        "owner": "ida",
        "line": "Room for one more.",
        "hashtag": "#thelongtable",
        "products": ["Sø bowls in Fjord glaze", "Mørk dinner plates"],
        "summary": "Winter dinners at one long table: low evening light, candles, shared dishes, the Sø collection in Fjord glaze and the new Mørk plates.",
        "visuals": [
            "Overhead and eye-level shots of one long table, mid-dinner, 3000 K evening light.",
            "Fjord and Kiln Black dominate; Ember appears only as a candle flame or the price.",
            "Hands passing dishes; chairs pulled out; at least one empty place setting.",
            "No faces in campaign images.",
        ],
        "messages": [
            "Room for one more.",
            "Plates for the second helping.",
            "Made for long dinners, not short shelves.",
        ],
    },
    {
        "key": "raw-edges",
        "name": "Raw Edges",
        "season": "SS26",
        "status": "Done",
        "start": "2026-04-01",
        "end": "2026-06-30",
        "channels": ["Instagram", "Newsletter"],
        "owner": "sofie",
        "line": "The edge shows the hand.",
        "hashtag": "#rawedges",
        "products": ["Eng cups", "Eng jugs"],
        "summary": "Close-ups of unglazed rims and foot rings on the Eng range, shot in spring daylight.",
        "visuals": ["Macro shots of rims and foot rings.", "Raw Clay backgrounds."],
        "messages": ["The edge shows the hand."],
    },
    {
        "key": "open-studio-days",
        "name": "Open Studio Days",
        "season": "SS27",
        "status": "Planned",
        "start": "2027-03-12",
        "end": "2027-03-14",
        "channels": ["Instagram", "Newsletter", "Shop window"],
        "owner": "ida",
        "line": "Come and get clay on your sleeves.",
        "hashtag": "#haldenopenstudio",
        "products": ["Seconds table"],
        "summary": "Three days with the studio doors open in Copenhagen NV: wheel demos, a seconds table and coffee from Sø cups.",
        "visuals": ["The studio as it is: shelves of greenware, the kiln, the wheel."],
        "messages": ["Come and get clay on your sleeves."],
    },
    {
        "key": "seconds",
        "name": "Seconds",
        "season": "Always on",
        "status": "Idea",
        "start": "2027-02-01",
        "end": None,
        "channels": ["Newsletter"],
        "owner": "sofie",
        "line": "Not perfect. Still a bowl.",
        "hashtag": "#haldenseconds",
        "products": ["All ranges"],
        "summary": "A monthly seconds drop for subscribers. Never framed as a sale.",
        "visuals": ["Show the flaw honestly, in daylight."],
        "messages": ["Not perfect. Still a bowl."],
    },
]
CURRENT_CAMPAIGN = CAMPAIGNS[0]

CHANNELS = {
    "instagram": {
        "name": "Instagram",
        "handle": INSTAGRAM,
        "notes": [
            "3 feed posts a week (Monday, Wednesday, Friday), 4:5 crop, Stories most days.",
            "Captions: 1-2 plain sentences, then one line of product detail (name, glaze, size).",
            "At most 3 hashtags; always #haldenstudio, plus the campaign hashtag when one is live.",
            "Stories: Karla on Raw Clay or Fjord panels, no stickers, no GIFs.",
        ],
    },
    "newsletter": {
        "name": "Newsletter: Letters from the studio",
        "notes": [
            "Monthly, first Sunday at 09:00 CET.",
            "150-250 words, one photo, one link.",
            "Subject line in sentence case, 45 characters maximum, no emoji.",
            "Signed 'Ida and the studio'.",
        ],
    },
    "pinterest": {
        "name": "Pinterest",
        "notes": [
            "2:3 pins of pieces in use; no text overlays except the product name.",
            "Pin title is the product plus its use, e.g. 'Sø bowl, Sunday porridge'.",
            "Boards follow the ranges: Sø, Eng, Mørk, and the live campaign.",
        ],
    },
}

# Social Playbook positions that deliberately contradict other Sources.
PLAYBOOK_MEET_THE_MAKER = (
    "Fridays are Meet the maker: one portrait of a potter in the studio, face visible, "
    "with their first name and what they made this week."
)
PLAYBOOK_EMOJI = "One emoji per caption is fine, from the approved set only: ear of rice, candle, fallen leaf, teapot."

CONFLICTS = [
    {
        "topic": "Accent colour (Ember)",
        "sources": {
            "brand-folder/Halden-Brand-Guidelines.pdf (p5)": COLOR["ember"]["hex"],
            "notion/Do and don't": COLOR["ember"]["hex"],
            "canva/brand-kit.json": COLOR["ember"]["hex"],
            "figma Accent/Ember style": FIGMA_EMBER_HEX,
        },
        "note": "Mads darkened Ember in Figma for contrast on Raw Clay; nobody updated the brand book.",
    },
    {
        "topic": "Faces in imagery",
        "sources": {
            "notion/Do and don't": "Never show faces. Hands, tables and pots only.",
            "brand-folder/Halden-Brand-Guidelines.pdf (p8)": "Show people through their hands and their work, not their faces.",
            "brand-folder/Halden-Social-Playbook.pdf (p3)": PLAYBOOK_MEET_THE_MAKER,
        },
        "note": "Sofie started Meet the maker in 2026; the brand book predates it.",
    },
    {
        "topic": "Emoji",
        "sources": {
            "notion/Brand voice": "Never use emoji.",
            "brand-folder/Halden-Social-Playbook.pdf (p4)": PLAYBOOK_EMOJI,
        },
        "note": "Voice says no emoji anywhere; the playbook allows one on Instagram.",
    },
    {
        "topic": "Body typeface",
        "sources": {
            "brand-folder/Halden-Brand-Guidelines.pdf (p6)": "Karla",
            "figma Body/Regular style": "Karla",
            "canva/brand-kit.json": CANVA_BODY_FONT,
        },
        "note": "The Canva Brand Kit still has the 2023 body font.",
    },
]
