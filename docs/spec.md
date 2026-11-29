# Spec: Vibe Check — Brand as Software

Qontext track "Brand as Software", Big Berlin Hack (28–29 Nov 2026). Submission Sun 29 Nov 14:00. Vocabulary follows `GLOSSARY.md`; storage follows ADR-0001.

## Problem Statement

Companies now let AI agents write posts, cut TikToks and draft campaigns, and the output is generic and off-brand. The brand lives in a PDF, a design file, a designer's head and a Slack thread from March. Taste isn't static either: "we don't show faces", "no alcohol", "bro, we don't do it this way" are said inside the company and never reach the agent. A head of brand has to choose between reviewing everything agents make and watching the brand drift. Existing materials also mix intentional choices with accidents, and a two-person startup with only a website has almost nothing written down at all.

## Solution

Vibe Check is the Brand home every agent reads before making anything public.

- **Onboarding**: give it a website (and optionally connect sources). In about a minute an agent researches the Brand, builds a Brand home of sourced Files and real Assets, and asks at most three questions where Sources conflict. It works for a mature Brand with a brand book (telli), a medium one with a coherent site and socials (Arbio), and a website-only startup (Qontext, onboarded live).
- **Brand home**: Qontext-style Files for identity, voice, direction, references, exemplary work and Skills. Every Rule shows its Source and Confidence; Conflicts are visible and resolvable; a README doubles as the new-joiner page.
- **Taste changes**: the Curator listens to Slack. When someone says "no faces, no alcohol", it replies in-thread "Add these 2 rules?" with Yes / Edit / No. Yes applies immediately, regenerates the Brand's Skills and every connected Client agent follows it. The same Change reviews appear in the web app for other triggers (Studio Keep this / Never this, new References).
- **Brand in action**: Client agents (Claude Desktop first, Claude Code as fallback) connect over MCP. They create content with their own Creation skills (Remotion for TikTok, a LinkedIn skill) and get this Brand's knowledge and Skills from us. Before returning anything public they call brand-police, which returns a Verdict with concrete fixes, each tied to the Rule and Source it comes from. Vibe Check never creates content itself.
- **Proof**: a TikTok that passed brand-police fails seconds after a Slack rule lands, the agent fixes it, and the Studio shows v1 vs v2 with the reason behind every choice. The same brief on different Brands gives visibly different results.

## User Stories

### Onboarding
1. As a head of brand, I want to enter only my website URL, so that I get a usable Brand home without preparing anything.
2. As a head of brand, I want to choose "Research me", "Connect my sources" or both, so that I control what Vibe Check reads.
3. As a head of brand of a website-only startup, I want a strong Brand home inferred from my site alone, so that I'm not penalised for having no brand book.
4. As a head of brand of a mature company, I want my existing brand book (site or PDF) imported, so that documented decisions carry over exactly.
5. As a head of brand, I want to watch a live log of what is being read and found, so that I trust the result and enjoy the wait.
6. As a head of brand, I want real colours, fonts, logo and photos to appear as they're found, so that I immediately recognise my Brand.
7. As a head of brand, I want at most three questions where Sources disagree (e.g. Instagram shows faces, Slack says no faces), so that intentional choices are separated from accidents without a long questionnaire.
8. As a head of brand, I want blocked Sources to be logged and skipped rather than bypassed, so that we stay within platforms' rules.
9. As a head of brand, I want a "Meet your brand" summary (Identity, Voice, References, Skills) at the end, so that I see what was built and what to do next.
10. As a head of brand, I want onboarding to finish in about 90 seconds, so that it works as a live demo and a real first-run experience.

### Brand home
11. As a head of brand, I want my Brand as a tree of Files (identity, voice, direction, exemplary, references, skills, assets), so that it mirrors how Qontext organises context.
12. As a head of brand, I want each File rendered visually (swatches, type specimen, logo), so that I can review it without reading Markdown.
13. As a head of brand, I want a "view as agent" toggle showing the raw File, so that I see exactly what agents receive.
14. As a head of brand, I want every Rule to show Source chips and a Confidence dot, so that I know why it exists and how sure we are.
15. As a head of brand, I want Conflicts surfaced with a Resolve action, so that contradictions don't silently reach agents.
16. As a head of brand, I want every File to open with "how agents use this", so that guidance and assets travel together.
17. As a new joiner, agency or freelancer, I want a README that explains the Brand in five minutes, so that I can work on-brand from day one.
18. As a head of brand, I want the Brand's colours to be the only colour on screen, so that the tool never competes with the Brand.
19. As a head of brand, I want to switch between my Brands, so that agencies and groups can manage several.

### References
20. As a head of brand, I want to add References (brands, posts, campaigns, books, films, philosophies), so that agents know what we borrow from.
21. As a head of brand, I want each Reference to have a weight, a scope, and what to borrow and avoid, so that influence is precise and bounded.
22. As a head of brand, I want a scout to suggest top Brands in my category, so that I discover References I didn't know.
23. As a Client agent, I want References returned in proportion to weight for my goal, with Brand Rules always winning, so that borrowing never overrides identity.

### Taste changes
24. As a head of brand, I want to state a rule in Slack in my own words, so that taste is captured where it's spoken.
25. As a head of brand, I want the bot to notice taste statements in watched channels even when not tagged, so that nothing said is lost.
26. As a head of brand, I want tagging @vibecheck to always get a reply, so that I can force a rule in.
27. As a head of brand, I want the bot to reply "Add this rule?" or "Agree with this update?" with Yes / Edit / No, so that changes are one tap.
28. As a head of brand, I want the reply to show which Files and Skills are affected and which Exemplary work now breaks the Rule, so that I understand the impact.
29. As a head of brand, I want Yes to apply instantly and confirm "Live. Skills regenerated", so that every Client agent follows it immediately.
30. As a head of brand, I want a Change reviews tab listing pending and past Proposals with their trigger, so that I can review changes from any Source in one place.
31. As a head of brand, I want full Version history for every File, so that I can see how the Brand evolved and who changed what.
32. As a head of brand, I want Client agents to propose changes but never edit directly, so that humans stay in control of the Brand.

### Brand in action (Client agents)
33. As a head of brand, I want to connect Claude through a consent screen listing scopes (read brand, read references, use skills, check outputs, propose changes; never edit), so that access is explicit.
34. As a head of brand, I want a copyable MCP URL per Brand, so that I can connect any MCP client (Claude, Cursor, n8n).
35. As a Client agent, I want to browse the Brand home with ls, cat, grep and search, so that I can find any detail like with Qontext.
36. As a Client agent, I want a compact `get_brand` summary (tokens, voice, top Rules), so that I start with the essentials in one call.
37. As a Client agent, I want `get_skill(channel)` to return this Brand's Skill for TikTok, LinkedIn or Instagram, so that my generic Creation skill produces work for this Brand specifically.
38. As a Client agent, I want `get_direction` for what the company is doing now, so that content is timely.
39. As a Client agent, I want to be told to call brand-police before returning anything public, so that checking is part of every flow even when my Creation skill knows nothing about Vibe Check.
40. As a Client agent, I want to submit text, images, an MP4 (file path or URL) or a scene spec to brand-police, so that any format can be checked.
41. As a Client agent, I want a Verdict with a score and issues, each with the Rule, Source and a concrete fix, so that I can fix myself without guessing.
42. As a head of brand, I want precise things (colours, fonts, banned words, caption case, hook timing, banned elements like faces or alcohol) checked strictly, so that hard rules are never broken.
43. As a head of brand, I want tone and "does this feel like us" judged against Rules and Exemplary work, so that soft qualities are evaluated too.
44. As a head of brand, I want uncertain outputs flagged "needs human" instead of passed or failed, so that I step in only when judgment is genuinely unclear.
45. As a marketer, I want to ask Claude "make a TikTok for our new Kreuzberg apartments" and get an on-brand MP4, so that agents do the everyday 80% of work.
46. As a marketer, I want the same flow to produce an on-brand LinkedIn post, so that every channel benefits.

### Studio and observability
47. As a head of brand, I want to see v1 and v2 of an output side by side with red-pen annotations, so that I see what changed and why.
48. As a head of brand, I want "why it looks like this" chips tracing each creative choice to a Rule, Reference or person, so that output is explainable.
49. As a head of brand, I want Keep this / Never this on any output to become a sourced Proposal, so that my reactions teach the Brand.
50. As a head of brand, I want approved outputs saved as Exemplary work, so that later agents don't undo good decisions.
51. As a head of brand, I want a Retrieval log of what each Client agent read and how it scored, so that I know what shaped a given piece.
52. As a head of brand, I want the most common off-brand mistakes of the week, so that recurring problems become Rules.
53. As a head of brand, I want a list of connected Client agents with scopes, read counts and average score, so that I can govern access.
54. As a judge or prospect, I want one brief run on several Brands to produce visibly different outputs, so that I can see taste was captured, not generic AI style.

## Implementation Decisions

- **Single app**: one Next.js (App Router) TypeScript app with Tailwind serves the web UI, the internal API, and the MCP endpoint. The Slack bot runs alongside it in Socket Mode (`@slack/bolt`), so no public webhook is needed. Local-first; demo from a laptop; deployment later.
- **Storage (ADR-0001)**: ClickHouse only, append-only. Tables: `file_versions` (brand, path, version, content, frontmatter, source, author, deleted, ts), `proposal_events` (proposal id, brand, status transitions with payload), `events` (Retrieval log: ts, brand, client, tool, args, result summary, score). The current File is the latest Version per (brand, path). Assets live on local disk and later S3; Files reference them by path; original URL, date and hash per Asset are kept in `sources.json`.
- **Brand home layout**: README; identity (logo, colors, typography, imagery, motion); voice (tone, values, vocabulary); direction (now); exemplary; references; skills/<brand>-<channel>/SKILL.md for tiktok, linkedin and instagram; taste-log; sources.json. Every File has frontmatter `how_to_use`, `confidence`, `updated`. Every Rule ends with a source tag of the form `[src: kind:detail]` where kind is one of web, css, instagram, linkedin, tiktok, brandbook, slack, ref, human, studio.
- **Skills** follow the open Agent Skills format (as Qontext does): a folder named after the skill with a SKILL.md carrying name, description and instructions. They are generated from the approved Rules and always end with the brand-police step.
- **Module: brand-store** (deep module, the core seam). Interface: list files, read file (latest or a given version), write a new version, file history, grep, search, read and write Assets. Hides ClickHouse entirely.
- **Module: brand-service** (the second seam; what the UI, Slack bot and onboarding all call). Operations: `onboard(url, options)` streaming progress events and conflict questions; `answerConflict`; `propose(trigger, input)`; `accept(proposalId, edits?)` / `reject(proposalId)`; `police(kind, content)`; `scoutReferences`. Accepting a Proposal writes Versions and regenerates affected Skills in one step.
- **Connectors** produce a common `RawSource` shape (brand, kind, url, fetched_at, text, assets) and never interpret taste. Real: website and public socials (best-effort, no login), Tavily research, brand-book import (web crawl and PDF), Slack, Figma, Notion, and Canva. Notion reads pages and databases with a personal access token or internal connection token. Canva reads designs, exports, templates, and uploaded-image references through OAuth. Drive, SharePoint, email, and Discord are shown as tiles only.
- **Agents** (all Gemini; Pro for reasoning and judging, Flash for cheap steps): Onboarding agent (RawSources to Files with Sources and Confidence, conflict detection, at most three questions); Curator (message or feedback to Proposal with affected Files and Skills and conflicting Exemplary work); Skill writer (Rules to Skills); Reference scout (Tavily); brand-police.
- **brand-police contract**: input `kind` (tiktok, linkedin, instagram, text, image, video) plus content as text, base64 images, local file path, https URL or scene spec. For video, about six frames are extracted. Output `{score 0–100, verdict: pass | needs_human | fail, issues: [{rule, path, source, severity: hard | soft, fix}]}`. Any hard issue (banned element via vision, colour ΔE above 10 from the palette, font not in the Brand, caption case, banned word, hook timing) gives fail. Otherwise the judge score decides: 80 and above pass, 60–79 needs human, below 60 fail. Every call is logged.
- **MCP**: streamable HTTP endpoint per Brand. Tools: ls, cat, grep, search, get_brand, get_skill(channel), get_references(goal, k), get_direction, brand_police, propose_change. Server instructions and every get_skill response require calling brand_police before returning anything public. No real auth for the hackathon; the consent screen is a UI page that hands out the URL. Exposed through a cloudflared tunnel for Claude Desktop.
- **Rule updates**: always a Proposal confirmed by a human with one tap (Yes / Edit / No). No silent auto-apply. Yes applies immediately.
- **UI labels follow Qontext**: Context, Change reviews, Version history, Sources, Clients, Retrieval logs, plus Studio and References. Apple-style onboarding (white space, very large type, one idea per screen, pill buttons, toggles, glass cards); no three.js.
- **Demo brands**: telli (mature, brand.telli.com) and Arbio (medium, hero) are pre-built; Qontext is onboarded live from its website.
- **Client agent on stage**: Claude Desktop with Remotion Creation skills for the TikTok MP4 and a LinkedIn Creation skill; Claude Code is the fallback if the Desktop sandbox can't render or reach brand-police.
- **Partner tech**: Gemini, Tavily, ClickHouse, Aikido (security scan before submit). Gradium voiceover is optional.

## Testing Decisions

- A good test exercises external behaviour only: what a caller sends and receives at a seam. It never asserts on internal calls, prompt wording or table layout.
- **Seam 1, MCP**: a real MCP client talks to the MCP endpoint over HTTP against a throwaway ClickHouse database seeded with a fixture Brand. Covers ls/cat/grep/search, get_brand, get_skill, get_references, brand_police and propose_change, and that each call lands in the Retrieval log.
- **Seam 2, brand-service**: the same fixture setup, calling onboard, propose, accept, reject and police directly. Key cases: onboarding a recorded website produces at least six sourced Files and at least one conflict question; accepting a Slack Proposal writes a new Version and regenerates the Skill; an output that passed before a Rule was added fails after it, citing that Rule's Source; hard issues always yield fail; judge scores map to the right Verdict band.
- Gemini and Tavily are replaced by recorded fixtures at both seams so tests are deterministic and offline. The UI isn't unit-tested; it is verified by the scripted demo run.
- No prior art exists in the repo yet (greenfield); these tests become the reference pattern.

## Out of Scope

- Vibe Check creating or rendering content itself. Client agents create; we provide knowledge and brand-police.
- Provider-specific OAuth login, multi-tenancy, billing, and administrative role-management UI. Provider-neutral role and scope enforcement is included.
- Posting to TikTok, Instagram, LinkedIn or any platform.
- Logging into or bypassing protections on social platforms; downloading social videos as a core path.
- Real connectors for Drive, SharePoint, email, Discord and Teams (tiles only).
- three.js / 3D onboarding.
- Silent auto-apply of Rules without a human tap.
- Production deployment and S3 (local disk for the hackathon).

## Further Notes

- Submission needs a 2-minute video, a public repo (github.com/Costopoulos/vibe-check), a README with setup, docs of all APIs, frameworks and tools, and technical docs for the jury. Finalists give a 5-minute live pitch.
- Judging: technical execution 30%, creativity and wow 30%, relevance 20%, taste 20%, vibes 10%.
- 2-minute script: multi-brand hook; live Qontext onboarding; telli Brand home and Arbio References; Slack rule; TikTok v1 fails after the rule and v2 passes; LinkedIn post; Studio and Retrieval log.
- Build and cut order: URL to Brand home; MCP; brand-police; content loop and Studio; Slack loop; onboarding UI; References and scout; Retrieval log stats; multi-brand wall; consent screen; Figma.
- Owners: Costo (MCP, connectors, Slack, tunnel), Costas (agents and brand-police), Jamil (UI, onboarding, Studio, demo video and docs).
