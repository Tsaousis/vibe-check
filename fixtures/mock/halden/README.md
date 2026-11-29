# Halden: synthetic mock Brand

**Everything in this folder is fake.** Halden is a fictional ceramics and homeware studio in Copenhagen (Brand id `halden`). The people, addresses, IDs, URLs (`*.example`) and API responses are invented, so connectors can be built and demoed without real accounts. No file here comes from a real Notion, Canva or Figma account.

Regenerate it all (deterministic) with `npm run mock:generate` (`pip install -r scripts/mock/requirements.txt` first). The single source of truth is `scripts/mock/halden/brand.py`; edit there, not here.

## The Brand

| | |
| --- | --- |
| Line | Made slowly. Used daily. |
| Palette | Kiln Black `#2B2724`, Raw Clay `#E8DDD0`, Glaze White `#F6F3EE`, Fjord `#3F6B70`, Ember `#C2673E` (accent), Ash `#9C958C` |
| Type | Cormorant Garamond (display), Karla (text). Both SIL Open Font License, Google Fonts |
| Voice | Calm, plain, warm, a little dry. British English, sentence case, no exclamation marks, no "hygge" |
| Imagery | Daylight, pieces in use, hands not faces, Raw Clay backgrounds, no pure white |
| Current campaign | The Long Table (AW26, 16 Nov 2026 to 31 Jan 2027): "Room for one more." `#thelongtable` |
| Channels | Instagram `@haldenstudio`, newsletter "Letters from the studio", Pinterest |
| People | Ida Halberg (founder, brand book), Mads Kjær (Figma library), Sofie Lind (social, Canva) |

## Sources

| Folder | What it imitates | Consumed by |
| --- | --- | --- |
| `notion/api/` | Notion API responses: `search.json`, `pages/*.json` (page objects), `blocks/*.json` (block children), `databases/campaigns.json` and `databases/campaigns-query.json` (Campaigns database query). `notion/recording.json` maps request paths (`/v1/pages/{id}`, `/v1/blocks/{id}/children?page_size=100`, `/v1/databases/{id}/query`...) to those responses | Notion connector (VIB-29) |
| `notion/export/` | Notion "Export as Markdown" of the same pages: Halden Brand, Brand voice, Do and don't, Campaigns (+ one page per campaign) | Humans, Markdown import |
| `canva/api/` | Canva Connect API: `designs.json` (list), `designs/*.json` (design metadata), `brand-templates.json`, `brand-templates/*.json` (+ `.dataset.json`), `exports/*.json` (export jobs). `canva/recording.json` maps request paths to them | Canva connector (VIB-32) |
| `canva/exports/` | 4 exported PNGs (IG post, IG story, newsletter header, Pinterest pin), each < 100 KB | Canva connector, Assets |
| `canva/brand-kit.json` | The Canva Brand Kit as copied from the UI (the Connect API has no Brand Kit endpoint) | Reference |
| `brand-folder/` | A shared-drive brand folder: `Halden-Brand-Guidelines.pdf` (10 pages), `Halden-Social-Playbook.pdf` (6 pages), `logos/` (primary, mark, mono SVG), `fonts.txt`, and `halden-brand-folder.zip` with all of it | `brandbook-pdf` connector (tested in `tests/halden-mock.test.ts`) |
| `figma/halden-library.json` | Figma REST recording in the `fixtures/recordings/figma/` format: file, styles, nodes, local variables, SVG image exports | `figma` connector via `replayFigmaFetch` |

`npm run mock:halden` onboards Brand `halden` into the Brand home offline from the brand-book PDF and the Figma recording (needs ClickHouse and `npm run migrate`). The brand-book step replays `fixtures/recordings/gemini/3a3ab57a8fed2dfc.json`, a hand-authored extraction (not a real Gemini answer) written by `tsx scripts/mock/halden.ts --write-fixture`. It is not part of `demo:reset`.

## Deliberate Conflicts

The sources agree on everything except these, so Conflict handling can be demoed:

| Topic | Says A | Says B |
| --- | --- | --- |
| Accent colour | Ember `#C2673E`: brand book p5, Notion "Do and don't", Canva Brand Kit | Figma `Accent/Ember` and `palette/ember` are `#B5552F` ("darkened for contrast on Raw Clay") |
| Body typeface | Karla: brand book p6, Figma text styles, Notion, `fonts.txt` | Canva Brand Kit still lists Work Sans |
| Faces in imagery | Notion "Do and don't": never show faces; brand book p8: hands, not faces | Social playbook p3: "Meet the maker" portraits with faces visible |
| Emoji | Notion "Brand voice" and "Do and don't": never use emoji | Social playbook p4: one emoji per caption from an approved set |
