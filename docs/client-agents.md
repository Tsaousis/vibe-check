# Connecting Client agents (Claude Desktop, Claude Code)

A Client agent reads a Brand from its MCP endpoint and makes the content itself with its own Creation skills. Vibe Check never creates content.

- Endpoint (Streamable HTTP, stateless): `<APP_BASE_URL>/api/mcp/<brand>`
- Optional `?client=<name>` (or header `x-vibe-client`) sets the Client agent name in the Retrieval log; otherwise the User-Agent is used.
- Access: every tool needs a permission. Read tools need `brand:read` (every caller, including guests); `propose_change` needs `brand:write` and `decide_change` needs `brand:approve`. The server lists only the tools the caller may use. Agents get a bearer token from `VIBE_AUTH_TOKENS` with delegated scopes; see [Access Control](technical-reference.md#3-access-control).

## MCP tools

| Tool | Permission | Args | Returns |
| --- | --- | --- | --- |
| `get_brand` | read | `max_rules?` (default 10, max 50) | One-liner, colour tokens, typography, voice, top Rules with Sources, list of Skills. Call first. |
| `get_brand_context` | read | `task`, `limit?` (default 8, max 20), `pillars?` | Only when `.system/approval.json` approves the current `.system/brand-graph.json`: the task-relevant grounded atoms (Rules first), each with Sources, Confidence, pillar/topic and File path. Otherwise empty with the reason. |
| `list_skills` | read | none | Every workflow Skill with its description, origin, path and Version. |
| `get_skill` | read | `workflow?`, legacy `channel?` | A customer-authored, imported or generated workflow Skill, ending with the `brand_police` instruction. |
| `get_direction` | read | none | `direction/*.md` (what the Brand pushes now). |
| `get_references` | read | `goal`, `k?` (default 3, max 20) | References ranked by weight x fit for the goal, with borrow/avoid. |
| `brand_police` | read | `kind` + exactly one of `text`, `image_base64` (+ `mime_type`), `path`, `url`, `scene` | `{ score, verdict, issues }` with a fix per issue. |
| `ls` / `cat` | read | `path?` / `path`, `version?` | List Files / read one File (or an older Version). |
| `grep` | read | `pattern`, `path?`, `ignore_case?` (default true), `limit?` (default 100) | `path:line: text` matches. |
| `search` | read | `query`, `limit?` (default 5) | Ranked Files with snippets. |
| `propose_change` | `brand:write` | `path`, `change`, `reason`, `source?` | A pending Proposal for Change review. |
| `decide_change` | `brand:approve` | `proposal_id`, `action` (`approve` / `reject`), `reason?` | Accepts (writes Versions, regenerates Skills) or rejects the Proposal. |

Full schemas: [`technical-reference.md`](technical-reference.md#1-mcp-tool-reference).

The server instructions tell every Client agent to read the Brand (get_brand, get_skill, get_direction, get_references) before creating and to call `brand_police` before returning anything public. Every `get_skill` response ends with the same instruction.

## Retrieval log

Every tool call (including errors) writes one Event to ClickHouse `events`: `ts, brand, client, tool, args (JSON), result_summary, score`.

```bash
npm run events -- arbio 20       # latest 20 Events for arbio
```

or in ClickHouse directly:

```sql
SELECT ts, client, tool, args, result_summary, score
FROM vibe_check.events WHERE brand = 'arbio' ORDER BY ts DESC LIMIT 20;
```

## Tunnel (needed for Claude Desktop)

Claude Desktop custom connectors are called from Anthropic's cloud, so `localhost` is not reachable; expose the app with a cloudflared quick tunnel (no Cloudflare account needed).

```bash
brew install cloudflared          # macOS; Linux: see Cloudflare's downloads page
npm run dev                       # terminal 1
npm run tunnel                    # terminal 2; BRANDS="arbio telli" npm run tunnel for several Brands
```

`npm run tunnel` waits until the endpoint answers through the tunnel and prints, per Brand, the custom-connector URL, the `claude mcp add` command and a smoke-test command. Quick-tunnel URLs change on every run: re-add the connector after a restart. Set `APP_BASE_URL` in `.env.local` to the tunnel URL if the UI should show it.

Check the tunnel with a real MCP client (lists tools, calls get_brand, get_skill("tiktok"), get_direction, search, get_references):

```bash
npm run mcp:smoke -- "https://<random>.trycloudflare.com/api/mcp/arbio"
npm run events -- arbio 5        # the smoke calls show up as client "mcp-smoke"
```

## Claude Desktop (custom connector)

1. Claude Desktop (or claude.ai) > Settings > Connectors > **Add custom connector**.
2. Name: `Vibe Check (arbio)`. Remote MCP server URL: `https://<random>.trycloudflare.com/api/mcp/arbio?client=claude-desktop`. Leave OAuth settings empty. Add.
3. In a chat, open the tools menu ("Search and tools") and make sure the connector and its tools are enabled.
4. Ask e.g. "Use Vibe Check to read the Arbio brand and make a TikTok about winter stays in Kreuzberg."

Custom connectors need a plan that allows them (Free plans are limited to one custom connector; Team/Enterprise owners may have to allow them first).

## Claude Code (fallback)

```bash
claude mcp add --transport http arbio "http://localhost:3000/api/mcp/arbio?client=claude-code"
# or through the tunnel:
claude mcp add --transport http arbio "https://<random>.trycloudflare.com/api/mcp/arbio?client=claude-code"
claude mcp list                  # arbio: ... (HTTP) - ✔ Connected
```

Claude Code runs on your laptop, so it can render Remotion locally and reach `localhost` without a tunnel.

## Creation skills for the demo

Creation skills know the format, not the Brand; the Brand's Skill (`get_skill`) tells them how this Brand does it.

### TikTok video: Remotion skills

Remotion's official Agent Skills: https://github.com/remotion-dev/skills (docs: https://www.remotion.dev/docs/agents/skills). Useful ones: `remotion-best-practices` (covers all), `remotion-create`, `remotion-markup`, `remotion-captions`, `remotion-render`.

- **Claude Code**: in the folder where the video project should live:
  ```bash
  npx create-video@latest --skills       # new Remotion project with the skills installed
  # or, in an existing folder:
  npx skills add remotion-dev/skills
  ```
  Render with `npx remotion render <CompositionId> out/video.mp4` (needs Node and downloads Chrome Headless Shell on first run).
- **Claude Desktop**: Settings > Capabilities: enable code execution, then under Skills upload each skill folder as a zip (e.g. zip `skills/remotion-best-practices` from the repo above). Whether a render works inside the Desktop sandbox depends on the plan's code execution; Claude Code renders locally.

Prompt: "Read the Arbio brand with Vibe Check (get_brand, get_skill tiktok, get_direction, get_references for the goal). Then use the Remotion skills to make a 20 s 9:16 TikTok about winter stays. Before showing it to me, call brand_police with kind tiktok and fix every issue."

### LinkedIn post: `creation-skills/linkedin-post`

A small generic LinkedIn Creation skill lives in this repo at [`creation-skills/linkedin-post/SKILL.md`](../creation-skills/linkedin-post/SKILL.md).

- **Claude Code**: `mkdir -p ~/.claude/skills && cp -r creation-skills/linkedin-post ~/.claude/skills/`
- **Claude Desktop**: `cd creation-skills && zip -r linkedin-post.zip linkedin-post`, then Settings > Capabilities > Skills > Upload skill.

Prompt: "Use the linkedin-post skill and Vibe Check to write an Arbio LinkedIn post about the new Kreuzberg apartments."
