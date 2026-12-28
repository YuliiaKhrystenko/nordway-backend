import { readFile } from "node:fs/promises";
const base = "http://127.0.0.1:1337";
const credential = await readFile(
  new URL("../.data/local-login.txt", import.meta.url),
  "utf8",
);
const email = /Email: (.+)/.exec(credential)?.[1],
  password = /Password: (.+)/.exec(credential)?.[1];
const response = await fetch(base + "/api/auth/login", {
  method: "POST",
  headers: {
    Origin: "http://localhost:4175",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ email, password }),
});
if (!response.ok) throw Error("Local sign-in failed.");
const cookie = response.headers.get("set-cookie").split(";")[0];
try {
  for (const locale of ["uk", "en"])
    for (const collection of ["products", "articles"]) {
      const publicResult = await fetch(
        `${base}/api/${collection}?locale=${locale}`,
      ).then((r) => r.json());
      const adminResult = await fetch(
        `${base}/api/studio/${collection}?locale=${locale}`,
        { headers: { Cookie: cookie } },
      ).then((r) => r.json());
      if (!Array.isArray(publicResult.data) || !adminResult.results)
        throw Error("Content read failed.");
      console.log(
        `${locale}: ${publicResult.data.length} published ${collection}; ${adminResult.results.length} editable ${collection}`,
      );
      for (const doc of publicResult.data) {
        const image = doc.mainImage || doc.coverImage;
        if (image) {
          const r = await fetch(base + image.url);
          if (!r.ok) throw Error("Image unavailable.");
        }
      }
    }
  for (const path of [
    "/",
    "/catalog",
    "/blog",
    "/product/omega-3-daily",
    "/blog/how-to-choose-omega-3",
  ]) {
    const r = await fetch("http://127.0.0.1:3000" + path);
    if (r.status !== 200) throw Error(`${path}: ${r.status}`);
    console.log(`Storefront ${path}: 200`);
  }
  for (const url of ["http://127.0.0.1:4175/", "http://127.0.0.1:1337/"]) {
    const r = await fetch(url);
    if (!r.ok) throw Error("Studio not available.");
    console.log(`${url}: ${r.status}`);
  }
} finally {
  await fetch(base + "/api/auth/logout", {
    method: "POST",
    headers: {
      Origin: "http://localhost:4175",
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
}
