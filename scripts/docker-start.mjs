import { access, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

// Seed once per volume, so deleting a seeded product survives container restarts.
const marker = join(
  resolve(process.env.CMS_DATA_DIR || ".data"),
  ".docker-initialized-v1",
);
let initialized = false;
try {
  await access(marker);
  initialized = true;
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (!initialized) {
  execFileSync(process.execPath, ["scripts/seed.mjs"], { stdio: "inherit" });
  execFileSync(process.execPath, ["scripts/create-admin.mjs", "--local"], {
    stdio: "inherit",
  });
  await writeFile(marker, new Date().toISOString(), { mode: 0o600 });
}
await import("../server/index.mjs");
