import { Store } from "../server/store.mjs";
import { readFile, copyFile } from "node:fs/promises";
import { resolve, basename, join } from "node:path";
import { randomUUID } from "node:crypto";
const store = new Store();
try {
  const posts = JSON.parse(
    await readFile(resolve("seed/articles.json"), "utf8"),
  );
  const products = JSON.parse(
    await readFile(resolve("seed/products.json"), "utf8"),
  );
  const media = new Map();
  async function image(asset, alt) {
    const name = basename(asset);
    if (media.has(name)) return media.get(name);
    let row = store.db.prepare("SELECT id FROM media WHERE name=?").get(name);
    if (row) {
      media.set(name, row.id);
      return row.id;
    }
    const ext = name.endsWith(".png") ? "png" : "jpg";
    const filename = `${randomUUID()}.${ext}`;
    const source = join(resolve("seed/assets"), name);
    const data = await readFile(source);
    await copyFile(source, join(store.uploads, filename));
    const saved = store.addMedia({
      name,
      filename,
      mime: ext === "png" ? "image/png" : "image/jpeg",
      size: data.length,
      alt,
    });
    media.set(name, saved.id);
    return saved.id;
  }
  let added = 0,
    skipped = 0;
  for (const product of products) {
    if (
      store.db
        .prepare(
          "SELECT id FROM documents WHERE kind=? AND locale=? AND slug=?",
        )
        .get("product", product.locale, product.slug)
    ) {
      skipped++;
      continue;
    }
    const mainImage = await image(
      product.image || Object.values(product.images)[0],
      product.name,
    );
    const packagingOptions = [];
    for (const p of product.packagingOptions)
      packagingOptions.push({
        ...p,
        image: await image(p.image, product.name),
      });
    const counterpart = store.db
      .prepare("SELECT id FROM documents WHERE kind=? AND slug=?")
      .get("product", product.slug);
    const body = {
      ...product,
      mainImage,
      packagingOptions,
      benefits: product.benefits.map((text, sortOrder) => ({
        text,
        sortOrder,
      })),
      badges: product.badges.map((label, sortOrder) => ({ label, sortOrder })),
      isActive: true,
      relatedProducts: [],
    };
    for (const key of ["id", "image", "images", "packs", "locale"])
      delete body[key];
    const doc = store.save(
      "product",
      counterpart?.id,
      product.locale,
      body,
      "initial-import",
    );
    store.publish("product", doc.documentId, product.locale, "initial-import");
    added++;
  }
  for (const post of posts) {
    if (
      store.db
        .prepare(
          "SELECT id FROM documents WHERE kind=? AND locale=? AND slug=?",
        )
        .get("article", post.locale, post.slug)
    ) {
      skipped++;
      continue;
    }
    const counterpart = store.db
      .prepare("SELECT id FROM documents WHERE kind=? AND slug=?")
      .get("article", post.slug);
    const english = posts.find(
      (p) => p.slug === post.slug && p.locale === "en",
    );
    const body = {
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt,
      category: post.category,
      author: "Nordway",
      readingMinutes: parseInt(post.readTime) || 5,
      displayDate: new Date(english.date).toISOString().slice(0, 10),
      coverImage: await image(post.image, post.title),
      imageAlt: post.title,
      body: [
        post.introduction,
        ...post.sections.map(
          (s) => `## ${s.heading}\n\n${s.paragraphs.join("\n\n")}`,
        ),
        `## ${post.locale === "uk" ? "Головне зі статті" : "Key takeaways"}\n\n${post.takeaways.map((t) => "- " + t).join("\n")}`,
      ].join("\n\n"),
    };
    const doc = store.save(
      "article",
      counterpart?.id,
      post.locale,
      body,
      "initial-import",
    );
    store.publish("article", doc.documentId, post.locale, "initial-import");
    added++;
  }
  console.log(
    `Imported ${added} localized entries; preserved ${skipped} existing entries. No content was overwritten.`,
  );
} finally {
  store.close();
}
