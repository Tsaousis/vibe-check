import { NextResponse } from "next/server";
import { getBrandStore } from "@/brand-store";
import { forbiddenWrite, isLocalWriteRequest } from "@/lib/local-only";
import { buildDemoSeedEvents } from "@/lib/studio";

export const runtime = "nodejs";

/** Seeds real `brand_police` and Retrieval log events into ClickHouse for the Studio demo loop. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ brand: string }> },
) {
  if (!isLocalWriteRequest(req)) return forbiddenWrite();
  try {
    const { brand } = await params;
    const store = getBrandStore();
    const files = await store.listFiles(brand);
    if (files.length === 0) {
      return NextResponse.json({ error: `Brand "${brand}" not found` }, { status: 404 });
    }

    // Each run gets its own piece ids so repeated seeding doesn't pile v1/v2 onto one piece.
    const nowMs = Date.now();
    const events = buildDemoSeedEvents(brand, nowMs, nowMs.toString(36));
    if (events.length === 0) {
      return NextResponse.json({ error: `No Studio demo loop for Brand "${brand}"` }, { status: 404 });
    }
    for (const ev of events) {
      await store.logEvent(ev);
    }

    return NextResponse.json({ ok: true, brand, seeded: events.length }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to seed Studio demo loop";
    const status = /invalid brand/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
