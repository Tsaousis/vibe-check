/**
 * True only for requests made straight to the local dev server (http://localhost:3000).
 * Requests through the cloudflared tunnel (`npm run tunnel`) carry the tunnel Host and
 * Cloudflare / proxy forwarding headers, so they count as remote.
 */
export function isLocalRequest(req: Request): boolean {
  const h = req.headers;
  if (h.get("cf-connecting-ip") || h.get("cf-ray") || h.get("x-forwarded-for") || h.get("forwarded") || h.get("x-real-ip")) {
    return false;
  }
  const host = (h.get("host") ?? new URL(req.url).host).toLowerCase();
  const hostname = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.split(":")[0];
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}
