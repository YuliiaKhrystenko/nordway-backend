import { Store } from "../server/store.mjs";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const store = new Store();
try {
  const local = process.argv.includes("--local");
  const email =
    process.env.CMS_ADMIN_EMAIL || (local ? "admin@nordway.local" : null);
  const password =
    process.env.CMS_ADMIN_PASSWORD ||
    (local ? randomBytes(18).toString("base64url") : null);
  if (!email || !password)
    throw new Error(
      "Set CMS_ADMIN_EMAIL and CMS_ADMIN_PASSWORD (12+ characters), or use --local for generated local credentials.",
    );
  if (
    store.db
      .prepare("SELECT id FROM users WHERE email=?")
      .get(email.toLowerCase())
  ) {
    console.log(
      "This administrator already exists. The password was not changed.",
    );
  } else {
    store.createAdmin(email, password);
    if (local) {
      const path = join(store.directory, "local-login.txt");
      writeFileSync(path, `Email: ${email}\nPassword: ${password}\n`, {
        mode: 0o600,
      });
      console.log(`Local administrator created. Credentials: ${path}`);
    } else console.log("Administrator created.");
  }
} finally {
  store.close();
}
