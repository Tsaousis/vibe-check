# 2-Minute Demo Video Script & Submission Checklist

Target duration: **1:55** (strictly under **2:00**).
Record with Loom (or OBS/Screen Studio) at 1080p, 16:9, microphone clear, browser zoomed to 110% so Rules, Source chips, and `brand-police` Verdicts are legible.

---

## Pre-recording setup (5 minutes before)

1. Reset to the exact clean demo state (telli + Arbio seeded, Qontext absent):
   ```bash
   npm run demo:reset
   ```
2. Start services in separate terminals:
   - Terminal 1: `npm run dev` (`http://localhost:3000`)
   - Terminal 2: `npm run slack` (Slack Curator bot connected to `#marketing`)
   - Terminal 3 (if using Claude Desktop): `npm run tunnel` + custom connector configured for `arbio`
3. Open browser tabs in order:
   - Tab 1: Vibe Check Brands index (`http://localhost:3000`)
   - Tab 2: `http://localhost:3000/brands/telli`
   - Tab 3: `http://localhost:3000/brands/arbio`
   - Tab 4: Slack `#marketing`
   - Tab 5: Claude Desktop (or Claude Code) with Arbio MCP connected + Remotion & `linkedin-post` Creation skills enabled
4. **Backup take rule**: Record one clean backup clip of the two live-network beats (**live Qontext onboarding** and **Claude TikTok v1 → v2 render**) first, so if a live API stalls you can splice seamlessly.

---

## Shot-by-shot script (1:55 total)

### 0:00 – 0:15 · Multi-brand hook (15 s)
- **Screen**: Side-by-side comparison of the exact same brief (*"launch our winter update"*) generated for **Arbio** vs. **telli** — visibly different palette, typography, pacing, and tone.
- **Voiceover**: *"AI agents can already write posts and cut TikToks — and they all look generic, because your brand lives in a PDF, a Figma file, and a Slack thread from March. Vibe Check is the Brand home every AI agent reads before making anything public. Same brief, two brands — completely different taste."*

### 0:15 – 0:35 · Live Qontext onboarding (20 s)
- **Screen**: Click **Add Brand** → type `https://qontext.ai` → click **Research me**. Show the live progress log streaming crawled pages, real colours/fonts/logo appearing, one **Conflict** question resolved in one tap, and the *"Meet your brand"* summary.
- **Voiceover**: *"Even a startup with only a website gets a full Brand home in about a minute. Give Vibe Check a URL — it researches the site, extracts real assets and sourced Rules, asks at most three questions where sources disagree, and builds a versioned Brand home in ClickHouse."*

### 0:35 – 0:50 · telli Brand home & Arbio References (15 s)
- **Screen**: Switch to **telli** (imported from `brand.telli.com` — show visual colour swatches, `[src: brandbook:...]` chips, and flip **"View as agent"** to show raw Markdown with frontmatter). Switch to **Arbio → References** (Airbnb, citizenM, Hygge — show weight sliders, scope, borrow/avoid).
- **Voiceover**: *"Mature brands like telli import straight from their brand book or Figma with high-confidence Source tags — and 'View as agent' shows the exact Markdown agents read. For Arbio, References capture outside taste with explicit weights and what to borrow or avoid, while Brand Rules always win."*

### 0:50 – 1:05 · Slack Curator rule (15 s)
- **Screen**: Switch to Slack `#marketing`. Post: `"@vibecheck bro, we don't do it this way. No faces of guests, and no alcohol. Ever."` Show the Curator replying in-thread: *"Add these 2 rules?"* with affected Files & Skills + **Yes / Edit / No**. Click **Yes** → *"Live. Skills regenerated"*.
- **Voiceover**: *"Taste changes where teams actually talk. State a rule in Slack — our Gemini Curator proposes the exact File diff, flags affected Skills, and one tap makes it live for every connected agent."*

### 1:05 – 1:25 · TikTok v1 fails → v2 passes `brand-police` (20 s)
- **Screen**: Switch to Claude Desktop / Code. Show it reading Arbio via MCP (`get_brand`, `get_skill("tiktok")`, `get_direction`, `get_references`), rendering a Remotion TikTok v1, and calling **`brand_police`**. Highlight the **`fail`** Verdict citing the exact Slack Rule (`[src: slack:#marketing/...]`) and concrete fixes. Show the agent fixing the composition and re-calling `brand_police` → **`pass` (score ≥ 80)**.
- **Voiceover**: *"Vibe Check never renders content itself — Client agents bring their own Creation skills like Remotion. Before returning anything public, MCP instructions require `brand-police`. Version 1 fails immediately on our new Slack rule — citing the exact Source and fix. The agent fixes itself, re-checks, and Version 2 passes."*

### 1:25 – 1:40 · LinkedIn post (15 s)
- **Screen**: Same Client agent runs `creation-skills/linkedin-post` + `get_skill("linkedin")` for Arbio's Kreuzberg apartments → `brand_police` returns **`pass`** with zero banned words and Arbio's voice.
- **Voiceover**: *"The exact same MCP server powers every channel — swap in a LinkedIn Creation skill, pull `get_skill("linkedin")`, and get an on-brand post checked against the same Rules."*

### 1:40 – 1:55 · Studio & Retrieval log (15 s)
- **Screen**: Switch to Vibe Check **Studio** showing TikTok v1 vs. v2 side by side, **"why it looks like this"** chips tracing choices to Rules/References/Slack, and **Keep this / Never this** buttons. Click **Retrieval logs** showing every MCP call and `brand-police` score stored append-only in ClickHouse.
- **Voiceover**: *"In Studio, heads of brand inspect v1 versus v2, trace every choice back to a Rule or person, and turn Keep this or Never this into new Proposals — while ClickHouse logs every agent read and score. Vibe Check: Brand as Software."*

---

## Submission checklist (before Sun 29 Nov 14:00)

- [ ] All feature PRs merged into `main` and `npm test && npm run typecheck` passing
- [ ] `npm run demo:reset` verified from a fresh clone following `README.md` alone
- [ ] Aikido Security scan run on `main` with **0 unresolved Critical/High findings** (results updated in [`docs/security.md`](security.md))
- [ ] 2-minute video recorded, under 2:00, covering all 7 beats (+ backup take saved)
- [ ] Public repository pushed to `https://github.com/Costopoulos/vibe-check`
- [ ] Hackathon submission form completed with repo URL, video URL, and partner tech list
