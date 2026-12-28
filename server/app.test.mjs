import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createApp } from "./app.mjs";
import { Store } from "./store.mjs";

test("standalone CMS: authentication, media, publishing, locales, conflicts and persistence", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "nordway-cms-test-"));
  const store = new Store(directory);
  store.createAdmin("test@nordway.local", "A-long-test-password-123");
  const { server } = createApp({ store });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const origin = "http://localhost:4175";
  let session = "";
  async function request(
    path,
    { method = "GET", body, auth = true, customOrigin = origin } = {},
  ) {
    const headers = { Origin: customOrigin };
    if (auth && session) headers.Cookie = session;
    if (body && !(body instanceof FormData))
      headers["Content-Type"] = "application/json";
    const response = await fetch(base + path, {
      method,
      headers,
      body:
        body instanceof FormData
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,
    });
    return {
      status: response.status,
      headers: response.headers,
      data: await response.json(),
    };
  }
  try {
    await t.test("content editing requires sign-in", async () => {
      assert.equal((await request("/api/studio/articles")).status, 401);
      assert.equal(
        (
          await request("/api/auth/login", {
            method: "POST",
            body: { email: "test@nordway.local", password: "wrong" },
          })
        ).status,
        401,
      );
    });
    await t.test("sign-in creates an HttpOnly session", async () => {
      const r = await request("/api/auth/login", {
        method: "POST",
        body: {
          email: "test@nordway.local",
          password: "A-long-test-password-123",
        },
      });
      assert.equal(r.status, 200);
      assert.match(r.headers.get("set-cookie"), /HttpOnly/);
      assert.match(r.headers.get("set-cookie"), /SameSite=Strict/);
      session = r.headers.get("set-cookie").split(";")[0];
      assert.equal(
        (await request("/api/auth/me")).data.user.email,
        "test@nordway.local",
      );
    });
    await t.test("cross-origin writes are rejected", async () => {
      assert.equal(
        (
          await request("/api/studio/articles", {
            method: "POST",
            body: {},
            customOrigin: "https://untrusted.example",
          })
        ).status,
        403,
      );
    });
    let id, updated;
    await t.test(
      "create an early draft without exposing it publicly",
      async () => {
        const r = await request("/api/studio/articles", {
          method: "POST",
          body: {
            title: "Test story",
            slug: "test-story",
            locale: "uk",
            category: "Wellness",
          },
        });
        assert.equal(r.status, 201);
        id = r.data.data.documentId;
        updated = r.data.data.updatedAt;
        assert.equal(
          (
            await request("/api/articles?locale=uk&status=draft", {
              auth: false,
            })
          ).data.data.length,
          0,
        );
      },
    );
    await t.test("incomplete content cannot publish", async () => {
      const r = await request(`/api/studio/articles/${id}/actions/publish`, {
        method: "POST",
        body: { locale: "uk" },
      });
      assert.equal(r.status, 422);
      assert.ok(r.data.error.fields.image);
    });
    let media;
    await t.test(
      "real multipart image upload persists a valid image",
      async () => {
        const bytes = await readFile(
          new URL("../seed/assets/aurora.jpg", import.meta.url),
        );
        const form = new FormData();
        form.append(
          "files",
          new Blob([bytes], { type: "image/jpeg" }),
          "cover.jpg",
        );
        const r = await request("/api/upload", { method: "POST", body: form });
        assert.equal(r.status, 201);
        media = r.data[0];
        assert.ok(media.id);
        const response = await fetch(base + media.url);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("content-type"), "image/jpeg");
        assert.equal((await response.arrayBuffer()).byteLength, bytes.length);
      },
    );
    await t.test("fake image files are rejected", async () => {
      const form = new FormData();
      form.append(
        "files",
        new Blob(["<script>bad()</script>"], { type: "image/jpeg" }),
        "fake.jpg",
      );
      assert.equal(
        (await request("/api/upload", { method: "POST", body: form })).status,
        400,
      );
    });
    const complete = {
      title: "Test story",
      slug: "test-story",
      locale: "uk",
      category: "Wellness",
      excerpt: "An introduction.",
      body: "## Heading\n\n**A useful story.**",
      coverImage: 0,
      author: "Nordway",
      readingMinutes: 5,
    };
    await t.test("publish a complete article", async () => {
      complete.coverImage = media.id;
      const r = await request(`/api/studio/articles/${id}`, {
        method: "PUT",
        body: { ...complete, expectedUpdatedAt: updated },
      });
      assert.equal(r.status, 200);
      updated = r.data.data.updatedAt;
      const pub = await request(`/api/studio/articles/${id}/actions/publish`, {
        method: "POST",
        body: { locale: "uk" },
      });
      assert.equal(pub.status, 200);
      const live = await request("/api/articles?locale=uk&status=draft", {
        auth: false,
      });
      assert.equal(live.data.data.length, 1);
      assert.equal(live.data.data[0].coverImage.id, media.id);
    });
    await t.test(
      "saving a draft leaves the published version unchanged",
      async () => {
        const latest = (await request(`/api/studio/articles/${id}?locale=uk`))
          .data.data;
        const r = await request(`/api/studio/articles/${id}`, {
          method: "PUT",
          body: {
            ...complete,
            title: "Unpublished title",
            expectedUpdatedAt: latest.updatedAt,
          },
        });
        assert.equal(r.status, 200);
        assert.equal(r.data.data.status, "modified");
        const live = await request("/api/articles?locale=uk&status=draft", {
          auth: false,
        });
        assert.equal(live.data.data[0].title, "Test story");
      },
    );
    await t.test(
      "stale edits and duplicate page addresses are rejected",
      async () => {
        assert.equal(
          (
            await request(`/api/studio/articles/${id}`, {
              method: "PUT",
              body: { ...complete, expectedUpdatedAt: "2000-01-01T00:00:00Z" },
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await request("/api/studio/articles", {
              method: "POST",
              body: complete,
            })
          ).status,
          409,
        );
      },
    );
    await t.test(
      "translations share a document ID but publish separately",
      async () => {
        const r = await request(`/api/studio/articles/${id}`, {
          method: "PUT",
          body: { ...complete, locale: "en", title: "English story" },
        });
        assert.equal(r.status, 200);
        assert.equal(r.data.data.documentId, id);
        assert.equal(
          (await request("/api/articles?locale=en", { auth: false })).data.data
            .length,
          0,
        );
        await request(`/api/studio/articles/${id}/actions/publish`, {
          method: "POST",
          body: { locale: "en" },
        });
        assert.equal(
          (await request("/api/articles?locale=en", { auth: false })).data
            .data[0].title,
          "English story",
        );
      },
    );
    await t.test("unpublishing removes only the selected locale", async () => {
      assert.equal(
        (
          await request(`/api/studio/articles/${id}/actions/unpublish`, {
            method: "POST",
            body: { locale: "uk" },
          })
        ).status,
        200,
      );
      assert.equal(
        (await request("/api/articles?locale=uk&status=draft", { auth: false }))
          .data.data.length,
        0,
      );
      assert.equal(
        (await request("/api/articles?locale=en", { auth: false })).data.data
          .length,
        1,
      );
    });
    await t.test(
      "content and sessions survive reopening the database",
      async () => {
        const reopened = new Store(directory);
        try {
          assert.equal(reopened.list("article", "en", true).length, 1);
          assert.ok(reopened.user(session.split("=")[1]));
        } finally {
          reopened.close();
        }
      },
    );
    await t.test(
      "product management preserves packs, ingredients, related products and live snapshots",
      async () => {
        const product = {
          name: "Daily Test",
          slug: "daily-test",
          locale: "en",
          line: "daily",
          dosage: "1000 mg",
          shortDescription: "Daily support.",
          fullDescription: "A complete product description.",
          buyUrl: "https://example.com/buy",
          mainImage: media.id,
          packagingOptions: [
            { capsules: 30, image: media.id, isActive: true, sortOrder: 0 },
          ],
          composition: [{ label: "EPA", amount: "300 mg", sortOrder: 0 }],
          isActive: true,
          isFeatured: true,
          sortOrder: 0,
          relatedProducts: [],
        };
        const created = await request("/api/studio/products", {
          method: "POST",
          body: product,
        });
        assert.equal(created.status, 201);
        const productId = created.data.data.documentId;
        assert.equal(
          (await request("/api/products?locale=en")).data.data.length,
          0,
        );
        assert.equal(
          (
            await request(`/api/studio/products/${productId}/actions/publish`, {
              method: "POST",
              body: { locale: "en" },
            })
          ).status,
          200,
        );
        const live = (await request("/api/products?locale=en")).data.data[0];
        assert.equal(live.packagingOptions[0].image.id, media.id);
        assert.equal(live.composition[0].label, "EPA");
        const second = await request("/api/studio/products", {
          method: "POST",
          body: {
            ...product,
            name: "Cardio Test",
            slug: "cardio-test",
            line: "cardio",
            relatedProducts: [productId],
          },
        });
        const secondId = second.data.data.documentId;
        await request(`/api/studio/products/${secondId}/actions/publish`, {
          method: "POST",
          body: { locale: "en" },
        });
        const related = (
          await request(
            "/api/products?locale=en&filters[slug][$eq]=cardio-test",
          )
        ).data.data[0];
        assert.equal(related.relatedProducts[0].documentId, productId);
        await request(`/api/studio/products/${productId}/actions/unpublish`, {
          method: "POST",
          body: { locale: "en" },
        });
        assert.equal(
          (
            await request(
              "/api/products?locale=en&filters[slug][$eq]=cardio-test",
            )
          ).data.data[0].relatedProducts.length,
          0,
        );
        const malformed = await request("/api/studio/products", {
          method: "POST",
          body: { ...product, slug: "invalid-packs", packagingOptions: [null] },
        });
        assert.equal(malformed.status, 422);
      },
    );
    await t.test(
      "delete removes an entry and logout revokes the session",
      async () => {
        assert.equal(
          (
            await request(`/api/studio/articles/${id}?locale=uk`, {
              method: "DELETE",
            })
          ).status,
          200,
        );
        assert.equal(
          (await request(`/api/studio/articles/${id}?locale=uk`)).status,
          404,
        );
        await request("/api/auth/logout", { method: "POST", body: {} });
        assert.equal((await request("/api/auth/me")).status, 401);
      },
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
