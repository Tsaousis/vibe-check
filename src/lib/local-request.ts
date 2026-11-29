import { localOwnerAccessEnabled } from "@/lib/env";

function hostname(value: string): string {
  const clean = value.trim().replace(/^"|"$/g, "").toLowerCase();
  if (clean.startsWith("[")) return clean.slice(1, clean.indexOf("]"));
  if (clean === "::1" || clean.startsWith("::ffff:")) return clean;
  return clean.split(":")[0];
}

function isLoopback(value: string): boolean {
  const host = hostname(value);
  return host === "localhost" || host === "::1" || host.startsWith("127.") || host.startsWith("::ffff:127.");
}

function forwardedAddresses(value: string): string[] {
  return value
    .split(",")
    .flatMap((entry) => entry.split(";"))
    .map((part) => part.trim())
    .filter((part) => /^for=/i.test(part))
    .map((part) => part.replace(/^for=/i, ""));
}

/**
 * True only for requests made straight to the local dev server (http://localhost:3000).
 * Next.js adds loopback forwarding headers even for local requests; remote proxy addresses
 * and Cloudflare headers still fail closed.
 */
export function isLocalRequest(req: Request): boolean {
  if (!localOwnerAccessEnabled()) return false;
  const h = req.headers;
  const host = h.get("host") ?? new URL(req.url).host;
  if (!isLoopback(host) || h.get("cf-connecting-ip") || h.get("cf-ray")) return false;

  const forwardedFor = (h.get("x-forwarded-for") ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  const realIp = h.get("x-real-ip");
  const forwarded = forwardedAddresses(h.get("forwarded") ?? "");
  return [...forwardedFor, ...(realIp ? [realIp] : []), ...forwarded].every(isLoopback);
}
