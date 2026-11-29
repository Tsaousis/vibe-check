import { createHash } from "node:crypto";
import type { AssetMeta } from "@/domain";
import { assetPath, type AssetStore } from "./assets";
import { assertBrandId } from "./paths";

export interface DriveAssetsConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderId: string;
}

const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id";

interface DriveFile {
  id: string;
  description?: string;
  createdTime?: string;
  appProperties?: Record<string, string>;
}

/**
 * Assets as Google Drive files in one folder, append-only: every write creates a new Drive file named
 * "<brand>/<path>" with the metadata in its description; reads take the newest file for that path.
 */
export class DriveAssets implements AssetStore {
  private token: { value: string; expires: number } | null = null;

  constructor(
    private readonly cfg: DriveAssetsConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expires > Date.now() + 60_000) return this.token.value;
    const res = await this.fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
        refresh_token: this.cfg.refreshToken,
        grant_type: "refresh_token",
      }),
    });
    if (!res.ok) throw new Error(`Google token refresh failed: HTTP ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
    return body.access_token;
  }

  private async api(url: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.fetchFn(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${await this.accessToken()}` },
    });
    if (!res.ok) throw new Error(`Google Drive ${init.method ?? "GET"} failed: HTTP ${res.status} ${await res.text()}`);
    return res;
  }

  private async find(q: string, fields: string): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let pageToken = "";
    do {
      const params = new URLSearchParams({
        q: `'${this.cfg.folderId}' in parents and trashed = false and ${q}`,
        orderBy: "createdTime desc",
        pageSize: "1000",
        fields: `nextPageToken, files(${fields})`,
        ...(pageToken ? { pageToken } : {}),
      });
      const body = (await (await this.api(`${API}?${params}`)).json()) as { files: DriveFile[]; nextPageToken?: string };
      out.push(...body.files);
      pageToken = body.nextPageToken ?? "";
    } while (pageToken);
    return out;
  }

  async write(brand: string, p: string, data: Uint8Array, meta: Omit<AssetMeta, "path"> = {}): Promise<AssetMeta> {
    const rel = assetPath(p);
    const id = assertBrandId(brand);
    const full: AssetMeta = {
      ...meta,
      path: rel,
      sha256: createHash("sha256").update(data).digest("hex"),
      fetchedAt: meta.fetchedAt ?? new Date().toISOString(),
    };
    const metadata = {
      name: `${id}/${rel}`,
      parents: [this.cfg.folderId],
      mimeType: meta.contentType || "application/octet-stream",
      description: JSON.stringify(full),
      appProperties: { vc_brand: id, vc_key: pathKey(id, rel) },
    };
    const boundary = `vibe${createHash("sha1").update(full.sha256! + Date.now()).digest("hex")}`;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`),
      Buffer.from(`--${boundary}\r\ncontent-type: ${metadata.mimeType}\r\n\r\n`),
      Buffer.from(data),
      Buffer.from(`\r\n--${boundary}--`),
    ]);
    await this.api(UPLOAD, { method: "POST", headers: { "content-type": `multipart/related; boundary=${boundary}` }, body });
    return full;
  }

  async read(brand: string, p: string): Promise<{ data: Buffer; meta: AssetMeta } | null> {
    try {
      const rel = assetPath(p);
      const id = assertBrandId(brand);
      const [file] = await this.find(`appProperties has { key='vc_key' and value='${pathKey(id, rel)}' }`, "id, description");
      if (!file) return null;
      const res = await this.api(`${API}/${file.id}?alt=media`);
      return { data: Buffer.from(await res.arrayBuffer()), meta: parseMeta(file, rel) };
    } catch {
      return null;
    }
  }

  async list(brand: string): Promise<AssetMeta[]> {
    const id = assertBrandId(brand);
    const files = await this.find(`appProperties has { key='vc_brand' and value='${id}' }`, "id, description, appProperties");
    const latest = new Map<string, AssetMeta>();
    for (const f of files) {
      const meta = parseMeta(f, "");
      if (meta.path && !latest.has(meta.path)) latest.set(meta.path, meta);
    }
    return [...latest.values()].sort((a, b) => a.path.localeCompare(b.path));
  }
}

function pathKey(brand: string, rel: string): string {
  return createHash("sha1").update(`${brand}/${rel}`).digest("hex");
}

function parseMeta(f: DriveFile, rel: string): AssetMeta {
  try {
    return JSON.parse(f.description ?? "") as AssetMeta;
  } catch {
    return { path: rel };
  }
}
