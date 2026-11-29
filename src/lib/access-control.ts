import { timingSafeEqual } from "node:crypto";
import { isLocalRequest } from "./local-request";

export const ACCESS_PERMISSIONS = [
  "brand:read",
  "brand:write",
  "brand:approve",
  "skills:write",
  "sources:write",
  "clients:read",
] as const;

export type AccessPermission = (typeof ACCESS_PERMISSIONS)[number];
export type AccessRole = "owner" | "manager" | "junior" | "intern" | "service";

export interface AccessPrincipal {
  subject: string;
  name: string;
  role: AccessRole;
  kind: "user" | "agent" | "service" | "guest";
  /** Agents and services require explicit delegated scopes; users may omit the scope claim to use their role policy. */
  scopes: AccessPermission[];
  /** Distinguishes an omitted scope claim from a supplied claim that contains no valid permissions. */
  scopeRestricted?: boolean;
}

const ROLE_PERMISSIONS: Record<AccessRole, readonly AccessPermission[]> = {
  owner: ACCESS_PERMISSIONS,
  manager: ACCESS_PERMISSIONS,
  junior: ["brand:read", "clients:read"],
  intern: ["brand:read"],
  service: ["brand:read"],
};

const ROLES = new Set<AccessRole>(["owner", "manager", "junior", "intern", "service"]);
const PERMISSIONS = new Set<AccessPermission>(ACCESS_PERMISSIONS);

function role(value: string | null | undefined, fallback: AccessRole = "intern"): AccessRole {
  return ROLES.has(value as AccessRole) ? (value as AccessRole) : fallback;
}

function scopes(value: unknown): AccessPermission[] {
  const items = Array.isArray(value) ? value : String(value ?? "").split(/[,\s]+/);
  return [...new Set(items.filter((item): item is AccessPermission => PERMISSIONS.has(item as AccessPermission)))];
}

function equalSecret(expected: string, received: string): boolean {
  return Boolean(expected) && expected.length === received.length &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

function tokenPrincipal(req: Request): AccessPrincipal | null {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!token) return null;
  let configured: Record<string, Partial<AccessPrincipal>>;
  try {
    configured = JSON.parse(process.env.VIBE_AUTH_TOKENS || "{}");
  } catch {
    return null;
  }
  const claim = configured[token];
  if (!claim) return null;
  const parsedRole = role(claim.role);
  return {
    subject: String(claim.subject ?? `token:${parsedRole}`),
    name: String(claim.name ?? claim.subject ?? parsedRole),
    role: parsedRole,
    kind: claim.kind === "agent" || claim.kind === "service" ? claim.kind : "user",
    scopes: scopes(claim.scopes),
    scopeRestricted: Object.prototype.hasOwnProperty.call(claim, "scopes"),
  };
}

function proxyPrincipal(req: Request): AccessPrincipal | null {
  const expected = (process.env.VIBE_AUTH_PROXY_SECRET || "").trim();
  const received = req.headers.get("x-vibe-auth-secret") ?? "";
  if (!equalSecret(expected, received)) return null;
  const parsedRole = role(req.headers.get("x-vibe-role"));
  const kind = req.headers.get("x-vibe-principal-kind");
  return {
    subject: req.headers.get("x-vibe-user-id") || "sso:user",
    name: req.headers.get("x-vibe-user-name") || req.headers.get("x-vibe-user-id") || "SSO user",
    role: parsedRole,
    kind: kind === "agent" || kind === "service" ? kind : "user",
    scopes: scopes(req.headers.get("x-vibe-scopes")),
    scopeRestricted: req.headers.has("x-vibe-scopes"),
  };
}

function localPrincipal(req: Request): AccessPrincipal | null {
  if (!isLocalRequest(req)) return null;
  const parsedRole = role(req.headers.get("x-vibe-demo-role"), "owner");
  const kind = req.headers.get("x-vibe-principal-kind");
  return {
    subject: req.headers.get("x-vibe-user-id") || `demo:${parsedRole}`,
    name: req.headers.get("x-vibe-user-name") || (parsedRole === "owner" ? "Head of Brand" : `Demo ${parsedRole}`),
    role: parsedRole,
    kind: kind === "agent" ? "agent" : "user",
    scopes: scopes(req.headers.get("x-vibe-scopes")),
    scopeRestricted: req.headers.has("x-vibe-scopes"),
  };
}

/** OAuth/SSO gateways inject signed trusted headers; local requests use explicit demo identities. */
export function authenticateRequest(req: Request): AccessPrincipal {
  return tokenPrincipal(req) ?? proxyPrincipal(req) ?? localPrincipal(req) ?? {
    subject: "guest",
    name: "Guest",
    role: "intern",
    kind: "guest",
    scopes: [],
  };
}

export function can(principal: AccessPrincipal, permission: AccessPermission): boolean {
  if (!ROLE_PERMISSIONS[principal.role].includes(permission)) return false;
  if (principal.kind === "agent" || principal.kind === "service") {
    return principal.scopes.includes(permission);
  }
  return !principal.scopeRestricted || principal.scopes.includes(permission);
}

export function requirePermission(
  req: Request,
  permission: AccessPermission,
): { principal: AccessPrincipal; response?: Response } {
  const principal = authenticateRequest(req);
  if (can(principal, permission)) return { principal };
  return {
    principal,
    response: Response.json(
      {
        error: "Forbidden",
        required: permission,
        role: principal.role,
        principal: principal.subject,
      },
      { status: 403 },
    ),
  };
}
