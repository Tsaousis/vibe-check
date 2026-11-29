/** Pulls the brand-guide PDF out of a dropped ZIP in the browser (stored or deflated entries, no dependency). */
export async function pdfFromZip(zip: Blob): Promise<File | null> {
  const buf = new Uint8Array(await zip.arrayBuffer());
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const pdfs: { name: string; method: number; size: number; offset: number }[] = [];
  for (let n = 0; n < count && view.getUint32(p, true) === 0x02014b50; n++) {
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const offset = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    const base = name.split("/").pop() ?? "";
    if (/\.pdf$/i.test(base) && !base.startsWith(".") && !name.includes("__MACOSX/") && (method === 0 || method === 8)) {
      pdfs.push({ name: base, method, size, offset });
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  const pick = pdfs.find((f) => /guide|brand.?book|identity/i.test(f.name)) ?? pdfs.sort((a, b) => b.size - a.size)[0];
  if (!pick) return null;
  const start = pick.offset + 30 + view.getUint16(pick.offset + 26, true) + view.getUint16(pick.offset + 28, true);
  const raw = buf.slice(start, start + pick.size);
  const data =
    pick.method === 0
      ? raw
      : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  return new File([data], pick.name, { type: "application/pdf" });
}
