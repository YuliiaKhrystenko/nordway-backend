import http from "node:http";
import { readFile, rename, unlink, stat, open } from "node:fs/promises";
import { join, resolve, extname, basename } from "node:path";
import { randomUUID, scryptSync } from "node:crypto";
import formidable from "formidable";
import { Store, checkPassword, hashToken } from "./store.mjs";
import { cleanContent, validateContent } from "./validation.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};
const allowedLocales = new Set(["uk", "en"]);
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
async function jsonBody(req) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 1024 * 1024)
      throw fail("This content is too large. Use less than 1 MB of text.", 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString() || "{}");
  } catch {
    throw fail("The request could not be read.");
  }
}
function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}
const sessionCookie = process.env.CMS_SESSION_COOKIE || "nordway_session";
if (!/^[A-Za-z0-9_]+$/.test(sessionCookie))
  throw new Error("Invalid CMS session cookie name.");
function cookie(req) {
  const prefix = `${sessionCookie}=`;
  return (req.headers.cookie || "")
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(prefix))
    ?.slice(prefix.length);
}
const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
});
export function createApp({
  store = new Store(),
  frontendOrigin = process.env.FRONTEND_ORIGIN || "http://localhost:3000",
  adminOrigin = process.env.ADMIN_ORIGIN || "http://localhost:4175",
  production = process.env.NODE_ENV === "production",
} = {}) {
  const attempts = new Map();
  const origins = new Set([
    frontendOrigin,
    adminOrigin,
    "http://127.0.0.1:3000",
    "http://localhost:4175",
    "http://127.0.0.1:4175",
    "http://localhost:1337",
    "http://127.0.0.1:1337",
  ]);
  const cookieHeader = (token) =>
    `${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token ? 28800 : 0}${production ? "; Secure" : ""}`;
  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    const origin = req.headers.origin;
    if (origin && origins.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET,POST,PUT,DELETE,OPTIONS",
      );
    }
    if (req.method === "OPTIONS") {
      res.writeHead(origin && !origins.has(origin) ? 403 : 204);
      res.end();
      return;
    }
    try {
      const url = new URL(req.url, "http://localhost");
      const path = decodeURIComponent(url.pathname);
      const write = ["POST", "PUT", "DELETE"].includes(req.method);
      if (
        write &&
        (!origin ||
          (!origins.has(origin) &&
            origin !== `http${production ? "s" : ""}://${req.headers.host}`))
      )
        throw fail("This request came from an unrecognized website.", 403);
      if (path === "/api/health") {
        json(res, 200, { status: "ok", service: "Nordway CMS" });
        return;
      }
      if (path === "/api/auth/login" && req.method === "POST") {
        const ip = req.socket.remoteAddress;
        const now = Date.now();
        const rate = attempts.get(ip);
        if (rate && rate.until > now && rate.count >= 5)
          throw fail(
            "Too many sign-in attempts. Try again in 15 minutes.",
            429,
          );
        const body = await jsonBody(req);
        const user =
          typeof body.email === "string"
            ? store.db
                .prepare("SELECT * FROM users WHERE email=?")
                .get(body.email.trim().toLowerCase())
            : null;
        const valid =
          typeof body.password === "string" &&
          body.password.length <= 1024 &&
          checkPassword(
            body.password,
            user?.password ||
              "000000000000000000000000000000000000000000000000:" +
                "0".repeat(128),
          );
        if (!user || !valid) {
          attempts.set(ip, {
            count: rate?.until > now ? rate.count + 1 : 1,
            until: now + 15 * 60 * 1000,
          });
          throw fail("The email or password is incorrect.", 401);
        }
        attempts.delete(ip);
        res.setHeader("Set-Cookie", cookieHeader(store.createSession(user.id)));
        store.audit(user.id, "login");
        json(res, 200, { user: publicUser(user) });
        return;
      }
      const user = store.user(cookie(req));
      if (path === "/api/auth/me" && req.method === "GET") {
        if (!user) throw fail("Sign in to Nordway Studio.", 401);
        json(res, 200, { user });
        return;
      }
      if (path === "/api/auth/logout" && req.method === "POST") {
        if (user)
          store.db
            .prepare("DELETE FROM sessions WHERE token=?")
            .run(hashToken(cookie(req)));
        res.setHeader("Set-Cookie", cookieHeader(""));
        json(res, 200, { ok: true });
        return;
      }
      if (path.startsWith("/api/studio/") || path === "/api/upload") {
        if (!user)
          throw fail(
            "Your session has expired. Sign in again to continue.",
            401,
          );
        if (path === "/api/upload" && req.method === "POST") {
          const form = formidable({
            uploadDir: store.uploads,
            maxFiles: 1,
            maxFileSize: 10 * 1024 * 1024,
            maxTotalFileSize: 10 * 1024 * 1024,
            allowEmptyFiles: false,
            filter: (part) =>
              ["image/jpeg", "image/png", "image/webp"].includes(part.mimetype),
          });
          let uploaded;
          try {
            const [, files] = await form.parse(req);
            uploaded = Object.values(files).flat()[0];
            if (!uploaded) throw fail("Choose one JPG, PNG, or WebP image.");
            const file = await open(uploaded.filepath, "r");
            const head = Buffer.alloc(16);
            try {
              await file.read(head, 0, 16, 0);
            } finally {
              await file.close();
            }
            const detected = head
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
              ? "image/png"
              : head[0] === 255 && head[1] === 216 && head[2] === 255
                ? "image/jpeg"
                : head.toString("ascii", 0, 4) === "RIFF" &&
                    head.toString("ascii", 8, 12) === "WEBP"
                  ? "image/webp"
                  : null;
            if (!detected || detected !== uploaded.mimetype)
              throw fail("This file is not a valid JPG, PNG, or WebP image.");
            const filename = `${randomUUID()}.${detected === "image/jpeg" ? "jpg" : detected === "image/png" ? "png" : "webp"}`;
            await rename(uploaded.filepath, join(store.uploads, filename));
            uploaded = null;
            const media = store.addMedia({
              name: basename(
                Object.values(files).flat()[0].originalFilename || "Image",
              ).slice(0, 200),
              filename,
              mime: detected,
              size: Object.values(files).flat()[0].size,
            });
            store.audit(user.id, "upload");
            json(res, 201, [media]);
          } catch (error) {
            if (uploaded) await unlink(uploaded.filepath).catch(() => {});
            throw error;
          }
          return;
        }
        if (path === "/api/studio/media" && req.method === "GET") {
          const rows = store.db
            .prepare("SELECT id FROM media ORDER BY id DESC LIMIT 200")
            .all();
          json(res, 200, { results: rows.map((r) => store.media(r.id)) });
          return;
        }
        const match = path.match(
          /^\/api\/studio\/(products|articles)(?:\/([^/]+))?(?:\/actions\/(publish|unpublish))?$/,
        );
        if (!match) throw fail("Page not found.", 404);
        const kind = match[1] === "products" ? "product" : "article";
        const id = match[2],
          action = match[3];
        const body = write ? await jsonBody(req) : {};
        const locale = body.locale || url.searchParams.get("locale") || "uk";
        if (!allowedLocales.has(locale))
          throw fail("Choose Ukrainian or English.");
        if (req.method === "GET") {
          if (id) {
            const doc = store.document(store.row(kind, id, locale));
            if (!doc) throw fail("Content not found in this language.", 404);
            json(res, 200, { data: doc });
          } else {
            const all = store.list(kind, locale);
            const page = Math.max(1, Number(url.searchParams.get("page")) || 1),
              pageSize = Math.min(
                100,
                Math.max(1, Number(url.searchParams.get("pageSize")) || 100),
              );
            json(res, 200, {
              results: all.slice((page - 1) * pageSize, page * pageSize),
              pagination: {
                page,
                pageSize,
                pageCount: Math.ceil(all.length / pageSize),
                total: all.length,
              },
            });
          }
          return;
        }
        if (req.method === "POST" && action) {
          const row = store.row(kind, id, locale);
          if (!row) throw fail("Content not found.", 404);
          if (action === "publish")
            validateContent(kind, JSON.parse(row.draft), true, store);
          json(res, 200, {
            data:
              action === "publish"
                ? store.publish(kind, id, locale, user.id)
                : store.unpublish(kind, id, locale, user.id),
          });
          return;
        }
        if (
          (req.method === "POST" && !id) ||
          (req.method === "PUT" && id && !action)
        ) {
          const content = validateContent(
            kind,
            cleanContent(kind, body),
            false,
            store,
          );
          json(res, id ? 200 : 201, {
            data: store.save(
              kind,
              id,
              locale,
              content,
              user.id,
              body.expectedUpdatedAt,
            ),
          });
          return;
        }
        if (req.method === "DELETE" && id) {
          if (user.role !== "admin")
            throw fail(
              "Only an administrator can permanently delete content.",
              403,
            );
          store.delete(kind, id, locale, user.id);
          json(res, 200, { ok: true });
          return;
        }
        throw fail("This action is not supported.", 405);
      }
      const collection = path.match(
        /^\/api\/(products|articles)(?:\/([^/]+))?$/,
      );
      if (collection && req.method === "GET") {
        const kind = collection[1] === "products" ? "product" : "article";
        const locale = url.searchParams.get("locale") || "uk";
        if (!allowedLocales.has(locale)) throw fail("Unsupported language.");
        let items = store.list(kind, locale, true);
        if (kind === "product")
          items = items.filter((i) => i.isActive !== false);
        const slug = url.searchParams.get("filters[slug][$eq]");
        if (slug) items = items.filter((i) => i.slug === slug);
        if (url.searchParams.get("filters[isFeatured][$eq]") === "true")
          items = items.filter((i) => i.isFeatured);
        items.sort((a, b) =>
          kind === "product"
            ? url.searchParams.get("sort[0]") === "featuredOrder:asc"
              ? (a.featuredOrder ?? a.sortOrder ?? 0) -
                (b.featuredOrder ?? b.sortOrder ?? 0)
              : (a.sortOrder || 0) - (b.sortOrder || 0)
            : String(b.displayDate || b.publishedAt).localeCompare(
                String(a.displayDate || a.publishedAt),
              ),
        );
        if (kind === "product")
          items = items.map((i) => ({
            ...i,
            relatedProducts: (i.relatedProducts || [])
              .map((id) =>
                store.document(store.row("product", id, locale), true),
              )
              .filter((r) => r && r.isActive !== false)
              .map((r) => ({ ...r, relatedProducts: [] })),
          }));
        if (collection[2]) {
          const item = items.find((i) => i.documentId === collection[2]);
          if (!item) throw fail("Page not found.", 404);
          json(res, 200, { data: item });
          return;
        }
        const page = Math.max(
            1,
            Number(url.searchParams.get("pagination[page]")) || 1,
          ),
          pageSize = Math.min(
            100,
            Math.max(
              1,
              Number(url.searchParams.get("pagination[pageSize]")) || 100,
            ),
          );
        json(res, 200, {
          data: items.slice((page - 1) * pageSize, page * pageSize),
          meta: {
            pagination: {
              page,
              pageSize,
              pageCount: Math.ceil(items.length / pageSize),
              total: items.length,
            },
          },
        });
        return;
      }
      if (path.startsWith("/media/") && req.method === "GET") {
        const filename = path.slice(7);
        if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(filename))
          throw fail("Image not found.", 404);
        const media = store.db
          .prepare("SELECT * FROM media WHERE filename=?")
          .get(filename);
        if (!media) throw fail("Image not found.", 404);
        const buffer = await readFile(join(store.uploads, filename));
        res.writeHead(200, {
          "Content-Type": media.mime,
          "Cache-Control": "public, max-age=31536000, immutable",
        });
        res.end(buffer);
        return;
      }
      if (req.method === "GET" && !path.startsWith("/api/")) {
        const dist = resolve("dist");
        const candidate = resolve(dist, "." + path);
        if (candidate !== dist && !candidate.startsWith(dist + "/"))
          throw fail("Page not found.", 404);
        const file = extname(path) ? candidate : join(dist, "index.html");
        try {
          const data = await readFile(file);
          res.writeHead(200, {
            "Content-Type": MIME[extname(file)] || "application/octet-stream",
            "Cache-Control":
              extname(file) === ".html" ? "no-cache" : "public, max-age=3600",
          });
          res.end(data);
        } catch {
          throw fail(
            "Build Nordway Studio first with npm run build, or open the development Studio on port 4175.",
            404,
          );
        }
        return;
      }
      throw fail("Page not found.", 404);
    } catch (error) {
      const status = error.status || error.httpCode || 500;
      if (status === 500) console.error("[Nordway CMS]", error);
      json(res, status, {
        error: {
          message:
            status === 500
              ? "Something went wrong. Please try again."
              : error.message,
          fields: error.fields,
        },
      });
    }
  });
  return { server, store };
}
