import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";

export const hashToken = (token) =>
  createHash("sha256").update(token).digest("hex");
export function hashPassword(password) {
  const salt = randomBytes(24).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function checkPassword(password, encoded) {
  try {
    const [salt, hash] = encoded.split(":");
    return timingSafeEqual(
      scryptSync(password, salt, 64),
      Buffer.from(hash, "hex"),
    );
  } catch {
    return false;
  }
}
export class Store {
  constructor(directory = process.env.CMS_DATA_DIR || resolve(".data")) {
    this.directory = resolve(directory);
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    this.uploads = join(this.directory, "uploads");
    mkdirSync(this.uploads, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(this.directory, "nordway.sqlite"));
    this.db
      .exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
   CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'admin');
   CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS documents(id TEXT NOT NULL,kind TEXT NOT NULL,locale TEXT NOT NULL,slug TEXT NOT NULL,draft TEXT NOT NULL,published TEXT,created TEXT NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(id,locale),UNIQUE(kind,locale,slug));
   CREATE TABLE IF NOT EXISTS media(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,filename TEXT UNIQUE NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,alt TEXT NOT NULL DEFAULT '');
   CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL,document_id TEXT,locale TEXT,created TEXT NOT NULL);
  `);
  }
  close() {
    this.db.close();
  }
  audit(actor, action, id, locale) {
    this.db
      .prepare(
        "INSERT INTO audit(actor,action,document_id,locale,created) VALUES(?,?,?,?,?)",
      )
      .run(actor, action, id || null, locale || null, new Date().toISOString());
  }
  createAdmin(email, password, name = "Nordway administrator") {
    if (!/^\S+@\S+\.\S+$/.test(email))
      throw new Error("Enter a valid email address.");
    if (password.length < 12)
      throw new Error("Use at least 12 characters for the password.");
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO users(id,email,name,password,role) VALUES(?,?,?,?,?)",
      )
      .run(id, email.toLowerCase(), name, hashPassword(password), "admin");
    return id;
  }
  createSession(userId) {
    const token = randomBytes(32).toString("hex");
    this.db.prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
    this.db
      .prepare("INSERT INTO sessions VALUES(?,?,?)")
      .run(hashToken(token), userId, Date.now() + 8 * 60 * 60 * 1000);
    return token;
  }
  user(token) {
    if (!token) return null;
    return (
      this.db
        .prepare(
          "SELECT u.id,u.email,u.name,u.role FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?",
        )
        .get(hashToken(token), Date.now()) || null
    );
  }
  media(id) {
    const row = this.db
      .prepare("SELECT * FROM media WHERE id=?")
      .get(Number(id) || 0);
    return row
      ? {
          id: row.id,
          name: row.name,
          url: `/media/${row.filename}`,
          alternativeText: row.alt,
          mime: row.mime,
          size: row.size,
        }
      : undefined;
  }
  addMedia({ name, filename, mime, size, alt = "" }) {
    const r = this.db
      .prepare(
        "INSERT INTO media(name,filename,mime,size,alt) VALUES(?,?,?,?,?)",
      )
      .run(name, filename, mime, size, alt);
    return this.media(r.lastInsertRowid);
  }
  row(kind, id, locale) {
    return this.db
      .prepare("SELECT * FROM documents WHERE kind=? AND id=? AND locale=?")
      .get(kind, id, locale);
  }
  hydrate(body) {
    const value = structuredClone(body);
    for (const key of ["mainImage", "coverImage"])
      if (value[key])
        value[key] =
          this.media(
            typeof value[key] === "object" ? value[key].id : value[key],
          ) || null;
    if (value.packagingOptions)
      value.packagingOptions = value.packagingOptions.map((p) => ({
        ...p,
        image:
          this.media(typeof p.image === "object" ? p.image?.id : p.image) ||
          null,
      }));
    return value;
  }
  document(row, published = false) {
    if (!row || (published && !row.published)) return undefined;
    const body = JSON.parse(published ? row.published : row.draft);
    return {
      ...this.hydrate(body),
      documentId: row.id,
      id: row.id,
      locale: row.locale,
      createdAt: row.created,
      updatedAt: row.updated,
      status: row.published
        ? row.draft === row.published
          ? "published"
          : "modified"
        : "draft",
      publishedAt: row.published ? JSON.parse(row.published).publishedAt : null,
    };
  }
  list(kind, locale, published = false) {
    return this.db
      .prepare(
        `SELECT * FROM documents WHERE kind=? AND locale=? ${published ? "AND published IS NOT NULL" : ""} ORDER BY updated DESC`,
      )
      .all(kind, locale)
      .map((r) => this.document(r, published));
  }
  save(kind, id, locale, body, actor, expected) {
    const existing = id ? this.row(kind, id, locale) : null;
    if (
      id &&
      !existing &&
      !this.db
        .prepare("SELECT id FROM documents WHERE kind=? AND id=?")
        .get(kind, id)
    )
      throw Object.assign(new Error("This content no longer exists."), {
        status: 404,
      });
    if (existing && expected && existing.updated !== expected)
      throw Object.assign(
        new Error(
          "Someone else updated this content. Reopen it to load the latest version.",
        ),
        { status: 409 },
      );
    if (
      this.db
        .prepare(
          "SELECT id FROM documents WHERE kind=? AND locale=? AND slug=? AND id<>?",
        )
        .get(kind, locale, body.slug, id || "")
    )
      throw Object.assign(
        new Error("That page address is already in use. Choose another."),
        { status: 409 },
      );
    id ||= randomUUID();
    const now = new Date(
      Math.max(Date.now(), existing ? Date.parse(existing.updated) + 1 : 0),
    ).toISOString();
    const data = { ...body };
    delete data.expectedUpdatedAt;
    const clean = JSON.stringify(data);
    this.db
      .prepare(
        "INSERT INTO documents(id,kind,locale,slug,draft,created,updated) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id,locale) DO UPDATE SET slug=excluded.slug,draft=excluded.draft,updated=excluded.updated",
      )
      .run(id, kind, locale, body.slug, clean, now, now);
    this.audit(actor, existing ? "update" : "create", id, locale);
    return this.document(this.row(kind, id, locale));
  }
  publish(kind, id, locale, actor) {
    const row = this.row(kind, id, locale);
    if (!row)
      throw Object.assign(new Error("Content not found."), { status: 404 });
    const body = JSON.parse(row.draft);
    const now = new Date().toISOString();
    body.publishedAt = now;
    const json = JSON.stringify(body);
    this.db
      .prepare(
        "UPDATE documents SET draft=?,published=?,updated=? WHERE id=? AND locale=?",
      )
      .run(json, json, now, id, locale);
    this.audit(actor, "publish", id, locale);
    return this.document(this.row(kind, id, locale));
  }
  unpublish(kind, id, locale, actor) {
    const row = this.row(kind, id, locale);
    if (!row)
      throw Object.assign(new Error("Content not found."), { status: 404 });
    const body = JSON.parse(row.draft);
    delete body.publishedAt;
    this.db
      .prepare(
        "UPDATE documents SET draft=?,published=NULL,updated=? WHERE id=? AND locale=?",
      )
      .run(JSON.stringify(body), new Date().toISOString(), id, locale);
    this.audit(actor, "unpublish", id, locale);
    return this.document(this.row(kind, id, locale));
  }
  delete(kind, id, locale, actor) {
    this.db
      .prepare("DELETE FROM documents WHERE kind=? AND id=? AND locale=?")
      .run(kind, id, locale);
    this.audit(actor, "delete", id, locale);
  }
}
