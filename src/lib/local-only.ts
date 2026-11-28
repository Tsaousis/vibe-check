const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function hostname(hostHeader: string | null): string | null {
  if (!hostHeader) return null;
  const host = hostHeader.split(",")[0].trim().toLowerCase();
  if (host.startsWith("[")) return host.slice(0, host.indexOf("]") + 1);
  return host.split(":")[0];
}

function extraHosts(): Set<string> {
  return new Set(
    (process.env.BRAND_WRITE_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Brand home writes (Proposals, Change reviews, demo seeding) are only accepted from the local app.
 * `npm run tunnel` exposes the whole app for MCP; tunnelled requests carry a public Host or
 * forwarding headers and are refused. Add hosts to `BRAND_WRITE_HOSTS` (comma-separated) to allow more.
 */
export function isLocalWriteRequest(req: Request): boolean {
  const extra = extraHosts();
  // Came through Cloudflare (the MCP tunnel): only explicitly allowed public hosts may write.
  if (req.headers.get("cf-connecting-ip") || req.headers.get("cf-ray")) {
    return extra.has(hostname(req.headers.get("x-forwarded-host") ?? req.headers.get("host")) ?? "");
  }
  const allowed = new Set([...LOCAL_HOSTS, ...extra]);
  const hosts = [req.headers.get("host"), req.headers.get("x-forwarded-host")].filter(
    (h): h is string => h !== null,
  );
  if (hosts.length === 0) return false;
  return hosts.every((h) => allowed.has(hostname(h) ?? ""));
}

export function forbiddenWrite(): Response {
  return Response.json(
    { error: "Brand home writes are only allowed from the local app" },
    { status: 403 },
  );
}

/** Parses a JSON body, returning undefined (not throwing) when it is malformed. */
export async function readJson(req: Request): Promise<unknown | undefined> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}
