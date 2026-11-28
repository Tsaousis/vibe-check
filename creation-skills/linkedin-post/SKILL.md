---
name: linkedin-post
description: Write a LinkedIn post (text plus one optional image brief) for any company. Use when asked to draft or improve a LinkedIn post. Knows the format, not the Brand; pair it with the Brand's own Skill (e.g. from a Vibe Check MCP server via get_skill("linkedin")).
---

# LinkedIn post (Creation skill)

This skill knows the LinkedIn format. It does not know the Brand. If a Brand MCP server is connected (e.g. Vibe Check), the Brand's Rules and Skill always win over the defaults below.

## Steps

1. If a Brand server is connected, call `get_brand`, `get_skill("linkedin")` and `get_direction` first and follow them.
2. Pick one idea. A post makes one point.
3. Hook: the first line must work on its own above the "...see more" fold (about 140 characters). Concrete beats clever: a place, a number, a moment.
4. Body: short paragraphs of one or two sentences, blank line between them. 80-200 words unless the Brand says otherwise.
5. One call to action at the end (a question, a link, a next step). No more.
6. Hashtags: 0-3, at the very end, never inside sentences.
7. Image (optional): describe one image as a brief (subject, setting, light, framing, text overlay if any). 1200x1200 or 1080x1350.
8. Before returning the post: if the Brand server has `brand_police`, call it with kind `linkedin` and the full post text, fix every issue it returns and show the Verdict.

## Output

Return the post text exactly as it should be pasted, then the image brief (if any) under a `Image:` heading.
