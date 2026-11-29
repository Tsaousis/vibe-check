/**
 * Copies every Brand's local-disk Assets (ASSETS_DIR) into the Google Drive Asset folder.
 *   npm run drive:upload-assets [-- <brand>...]
 * Skips Assets whose latest Drive copy already has the same SHA-256.
 */
import "../src/lib/load-env";
import { DiskAssets } from "../src/brand-store/assets";
import { DriveAssets } from "../src/brand-store/drive-assets";
import { assetsDir, driveAssetsConfig } from "../src/lib/env";
import { readdir } from "node:fs/promises";

const cfg = driveAssetsConfig();
if (!cfg) {
  console.error("Set GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_FOLDER and run npm run drive:auth first.");
  process.exit(1);
}
const disk = new DiskAssets(assetsDir());
const drive = new DriveAssets(cfg);
const brands = process.argv.slice(2).length
  ? process.argv.slice(2)
  : (await readdir(assetsDir(), { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => e.name);

for (const brand of brands) {
  const existing = new Map((await drive.list(brand)).map((m) => [m.path, m.sha256]));
  let uploaded = 0;
  const local = await disk.list(brand);
  for (const meta of local) {
    const asset = await disk.read(brand, meta.path);
    if (!asset || existing.get(meta.path) === asset.meta.sha256) continue;
    const { path, ...rest } = asset.meta;
    await drive.write(brand, path, asset.data, rest);
    uploaded++;
  }
  console.log(`${brand}: ${uploaded} uploaded, ${local.length - uploaded} already in Drive`);
}
