import { NextResponse } from "next/server";
import { getBrandStore } from "@/brand-store";
import { buildDemoSeedEvents } from "@/lib/studio";

export const runtime = "nodejs";

/** Seeds real `brand_police` and Retrieval log events into ClickHouse for the Studio demo loop. */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ brand: string }> },
) {
  const { brand } = await params;
  const store = getBrandStore();
  const files = await store.listFiles(brand);
  if (files.length === 0) {
    return NextResponse.json({ error: `Brand "${brand}" not found` }, { status: 404 });
  }

  const events = buildDemoSeedEvents(brand);
  for (const ev of events) {
    await store.logEvent(ev);
  }

  return NextResponse.json({ ok: true, brand, seeded: events.length }, { status: 201 });
}
