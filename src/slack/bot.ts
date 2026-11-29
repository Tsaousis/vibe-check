import { App, LogLevel } from "@slack/bolt";
import type { BrandService } from "@/brand-service";
import type { BrandStore } from "@/brand-store";
import type { BrandId, Proposal } from "@/domain";
import { ACTIONS, EDIT_VIEW, editModal, editedTexts, type SlackBlock } from "./blocks";
import { createSlackClient } from "@/connectors/slack";
import { decideEdit, decideNo, decideYes, handleMessage, isMention, syncedReply } from "./flow";

export interface SlackBotConfig {
  botToken: string;
  appToken: string;
  brand: BrandId;
  /** Channel names read without a mention; "*" = every channel the bot is in. */
  watchChannels: string[];
  service: BrandService;
  /** Read-only, to keep posted proposals in sync with Change reviews. */
  store: BrandStore;
  syncIntervalMs?: number;
}

type Posted = { channel: string; ts: string };

/** Curator bot: Socket Mode, so no public URL is needed. */
export function createSlackBot(cfg: SlackBotConfig) {
  const app = new App({ token: cfg.botToken, appToken: cfg.appToken, socketMode: true, logLevel: LogLevel.INFO });
  const watched = new Set(cfg.watchChannels.map((c) => c.replace(/^#/, "").toLowerCase()));
  const isWatched = (name: string) => watched.has("*") || watched.has(name.toLowerCase());
  const posted = new Map<string, Posted>();
  const names = new Map<string, string>();
  let botUserId: string | undefined;
  const files = createSlackClient(cfg.botToken);

  async function userName(id: string): Promise<string> {
    if (names.has(id)) return names.get(id)!;
    try {
      const { user } = await app.client.users.info({ user: id });
      const name = user?.profile?.display_name || user?.real_name || user?.name || id;
      names.set(id, name);
      return name;
    } catch {
      return id;
    }
  }

  async function channelName(id: string): Promise<string> {
    if (names.has(id)) return names.get(id)!;
    try {
      const { channel } = await app.client.conversations.info({ channel: id });
      const name = channel?.name ?? id;
      names.set(id, name);
      return name;
    } catch {
      return id;
    }
  }

  async function update(where: Posted, reply: { text: string; blocks: SlackBlock[] }) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await app.client.chat.update({ channel: where.channel, ts: where.ts, text: reply.text, blocks: reply.blocks as any });
  }

  app.message(async ({ message, client, logger }) => {
    const m = message as {
      subtype?: string;
      bot_id?: string;
      text?: string;
      user?: string;
      channel: string;
      ts: string;
      thread_ts?: string;
      files?: { name?: string; mimetype?: string; url_private_download?: string; url_private?: string }[];
    };
    if ((m.subtype && m.subtype !== "thread_broadcast" && m.subtype !== "file_share") || m.bot_id || !m.user || !m.text) return;
    try {
      const result = await handleMessage(
        cfg.service,
        {
          brand: cfg.brand,
          text: m.text,
          user: m.user,
          userName: await userName(m.user),
          channel: m.channel,
          channelName: await channelName(m.channel),
          ts: m.ts,
          threadTs: m.thread_ts,
          botUserId,
          date: new Date(Number(m.ts) * 1000),
          files: (m.files ?? []).flatMap((f) => {
            const url = f.url_private_download ?? f.url_private;
            return url ? [{ name: f.name ?? "file", mimetype: f.mimetype ?? "", url }] : [];
          }),
        },
        { isWatched, store: cfg.store, download: (url) => files.download(url) },
      );
      if (result.kind === "ignore") return;
      const thread_ts = m.thread_ts ?? m.ts;
      if (result.kind === "reply") {
        await client.chat.postMessage({ channel: m.channel, thread_ts, text: result.text });
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await client.chat.postMessage({ channel: m.channel, thread_ts, text: result.text, blocks: result.blocks as any });
      if (res.ts) posted.set(result.proposal.id, { channel: m.channel, ts: res.ts });
    } catch (err) {
      logger.error("Curator failed", err);
      if (isMention(m.text, botUserId)) {
        await client.chat.postMessage({ channel: m.channel, thread_ts: m.thread_ts ?? m.ts, text: `Couldn't process that: ${(err as Error).message}` });
      }
    }
  });

  async function onDecision(
    body: { user: { id: string }; channel?: { id: string }; message?: { ts: string } },
    proposalId: string,
    decide: (by: string) => Promise<{ text: string; blocks: SlackBlock[] }>,
    logger: { error: (...a: unknown[]) => void },
  ) {
    const where = body.channel && body.message ? { channel: body.channel.id, ts: body.message.ts } : posted.get(proposalId);
    try {
      const reply = await decide(await userName(body.user.id));
      posted.delete(proposalId);
      if (where) await update(where, reply);
    } catch (err) {
      logger.error("Decision failed", err);
      if (where) await app.client.chat.postEphemeral({ channel: where.channel, user: body.user.id, text: `Couldn't apply: ${(err as Error).message}` });
    }
  }

  app.action(ACTIONS.yes, async ({ ack, body, action, logger }) => {
    await ack();
    const id = (action as { value: string }).value;
    await onDecision(body as never, id, (by) => decideYes(cfg.service, cfg.brand, id, by), logger);
  });

  app.action(ACTIONS.no, async ({ ack, body, action, logger }) => {
    await ack();
    const id = (action as { value: string }).value;
    await onDecision(body as never, id, (by) => decideNo(cfg.service, cfg.brand, id, by), logger);
  });

  app.action(ACTIONS.edit, async ({ ack, body, action, client }) => {
    await ack();
    const id = (action as { value: string }).value;
    const proposal = await cfg.store.getProposal(cfg.brand, id);
    const b = body as { trigger_id: string; channel?: { id: string }; message?: { ts: string } };
    if (!proposal || proposal.status !== "pending") return;
    const where = b.channel && b.message ? { channel: b.channel.id, ts: b.message.ts } : posted.get(id);
    if (where) posted.set(id, where);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await client.views.open({ trigger_id: b.trigger_id, view: editModal(proposal, JSON.stringify({ id, ...where })) as any });
  });

  app.view(EDIT_VIEW, async ({ ack, body, view, logger }) => {
    await ack();
    const { id, channel, ts } = JSON.parse(view.private_metadata) as { id: string; channel?: string; ts?: string };
    const original = await cfg.store.getProposal(cfg.brand, id);
    if (!original || original.status !== "pending") return;
    const texts = editedTexts(view.state.values as never, original.rules.map((r) => r.text));
    const where = channel && ts ? { channel: { id: channel }, message: { ts } } : {};
    await onDecision({ user: body.user, ...where }, id, (by) => decideEdit(cfg.service, cfg.brand, original, texts, by), logger);
  });

  /** Proposals decided in the Change reviews tab update their Slack message too. */
  let syncing = false;
  async function syncOnce() {
    if (syncing) return;
    syncing = true;
    try {
      await syncPosted();
    } finally {
      syncing = false;
    }
  }

  async function syncPosted() {
    for (const [id, where] of posted) {
      const p: Proposal | null = await cfg.store.getProposal(cfg.brand, id);
      if (p && p.status !== "pending") {
        posted.delete(id);
        await update(where, syncedReply(p));
      }
    }
  }

  let timer: NodeJS.Timeout | undefined;
  return {
    app,
    async start() {
      await app.start();
      botUserId = (await app.client.auth.test()).user_id;
      timer = setInterval(() => syncOnce().catch((e) => console.error("Slack sync failed", e)), cfg.syncIntervalMs ?? 5000);
      return { botUserId };
    },
    async stop() {
      clearInterval(timer);
      await app.stop();
    },
  };
}
