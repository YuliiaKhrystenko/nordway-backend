import { Store } from "../server/store.mjs";
import { mkdir, cp } from "node:fs/promises";
import { join } from "node:path";
const store = new Store();
try {
  const target = join(
    store.directory,
    "backups",
    new Date().toISOString().replaceAll(":", "-"),
  );
  await mkdir(target, { recursive: true, mode: 0o700 });
  store.db.prepare("VACUUM INTO ?").run(join(target, "nordway.sqlite"));
  await cp(store.uploads, join(target, "uploads"), { recursive: true });
  console.log(`Backup saved to ${target}`);
} finally {
  store.close();
}
