import React, { useCallback, useEffect, useRef, useState } from "react";
import { useFetchClient, useAuth } from "../client";
import { useBlocker } from "react-router-dom";
import { Icon } from "./icons";
import { Brand } from "../Brand";
import {
  Content,
  Kind,
  endpoint,
  errorMessage,
  imageOf,
  isPublished,
  newContent,
  payload,
  slugify,
  titleOf,
  validate,
} from "./content";
import { RichContent, RichText } from "./RichText";
import {
  Field,
  Status,
  Modal,
  Thumbnail,
  Empty,
  Upload,
  mediaSrc,
} from "./components";
import "./studio.css";

type View = "overview" | "product" | "article" | "help";
type Notice = { message: string; error?: boolean };
const date = (value?: string) =>
  value
    ? new Intl.DateTimeFormat("en", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(new Date(value))
    : "Not saved yet";

export default function Studio() {
  const client = useFetchClient();
  const { user, logout } = useAuth();
  const [view, setView] = useState<View>("overview");
  const [locale, setLocale] = useState("uk");
  const [items, setItems] = useState<Record<Kind, Content[]>>({
    product: [],
    article: [],
  });
  const [totals, setTotals] = useState<Record<Kind, number>>({
    product: 0,
    article: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("updated");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ kind: Kind; item: Content } | null>(
    null,
  );
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [tab, setTab] = useState("content");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmation, setConfirmation] = useState<{
    title: string;
    message: string;
    label: string;
    danger?: boolean;
    action: () => void;
  } | null>(null);
  const generation = useRef(0);
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state === "blocked")
      setConfirmation({
        title: "Leave without saving?",
        message:
          "Your latest changes have not been saved. You can stay and save them first.",
        label: "Leave editor",
        action: () => {
          setDirty(false);
          blocker.proceed();
        },
      });
  }, [blocker.state]);
  useEffect(() => {
    const listener = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", listener);
    return () => window.removeEventListener("beforeunload", listener);
  }, [dirty]);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    setLoadError("");
    try {
      const entries = await Promise.all(
        (["product", "article"] as Kind[]).map(async (kind) => {
          const all: Content[] = [];
          let next = 1,
            count = 1,
            total = 0;
          do {
            const { data } = await client.get<{
              results: Content[];
              pagination: { pageCount: number; total: number };
            }>(endpoint(kind), {
              params: {
                locale,
                page: next,
                pageSize: 100,
                sort: "updatedAt:desc",
              },
            });
            all.push(...data.results);
            count = data.pagination.pageCount;
            total = data.pagination.total;
            next++;
          } while (next <= count);
          return { kind, all, total };
        }),
      );
      if (current !== generation.current) return;
      setItems({ product: entries[0].all, article: entries[1].all });
      setTotals({ product: entries[0].total, article: entries[1].total });
    } catch (error) {
      if (current === generation.current) setLoadError(errorMessage(error));
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [locale, client.get]);
  useEffect(() => {
    void load();
  }, [load]);
  function guarded(action: () => void) {
    if (busy) return;
    if (dirty)
      setConfirmation({
        title: "Leave without saving?",
        message:
          "Your latest changes have not been saved. Stay here to save them, or leave and discard these changes.",
        label: "Discard changes",
        action: () => {
          setDirty(false);
          action();
        },
      });
    else action();
  }
  async function switchLanguage(next: string) {
    if (!editing?.item.documentId) {
      setEditing(null);
      setLocale(next);
      return;
    }
    setBusy(true);
    try {
      let translated: Content;
      try {
        const response = await client.get<{ data: Content }>(
          `${endpoint(editing.kind)}/${editing.item.documentId}`,
          { params: { locale: next } },
        );
        translated = response.data.data;
      } catch (error) {
        if (
          (error as { response?: { status: number } }).response?.status !== 404
        )
          throw error;
        translated = {
          ...editing.item,
          locale: next,
          status: "draft",
          publishedAt: null,
          updatedAt: undefined,
        };
        setNotice({
          message:
            "Translation started from your existing content. Update the text, then save or publish this language.",
        });
      }
      setLocale(next);
      setEditing({ ...editing, item: translated });
      setDirty(!translated.updatedAt);
      setErrors({});
    } catch (error) {
      setNotice({ message: errorMessage(error), error: true });
    } finally {
      setBusy(false);
    }
  }
  function navigate(next: View) {
    guarded(() => {
      setView(next);
      setEditing(null);
      setSearch("");
      setFilter("all");
      setCategory("all");
      setPage(1);
    });
  }
  function update(patch: Partial<Content>) {
    setEditing((old) => old && { ...old, item: { ...old.item, ...patch } });
    setDirty(true);
    setErrors({});
  }
  async function open(kind: Kind, item?: Content) {
    setErrors({});
    setTab("content");
    setPreview(false);
    if (!item?.documentId) {
      setEditing({ kind, item: newContent(kind) });
      setDirty(false);
      return;
    }
    setBusy(true);
    try {
      const { data } = await client.get<{ data: Content }>(
        `${endpoint(kind)}/${item.documentId}`,
        { params: { locale, status: "draft" } },
      );
      setEditing({ kind, item: data.data });
      setDirty(false);
    } catch (error) {
      setNotice({ message: errorMessage(error), error: true });
    } finally {
      setBusy(false);
    }
  }
  async function save(publish = false) {
    if (!editing) return;
    const validation = validate(editing.item, editing.kind, publish);
    if (Object.keys(validation).length) {
      setErrors(validation);
      setTab("content");
      setNotice({
        message:
          "A few details need your attention. Check the highlighted fields.",
        error: true,
      });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const { item, kind } = editing;
      if (item.documentId && item.updatedAt) {
        const latest = await client.get<{ data: Content }>(
          `${endpoint(kind)}/${item.documentId}`,
          { params: { locale, status: "draft" } },
        );
        if (latest.data.data.updatedAt !== item.updatedAt)
          throw new Error(
            "Someone else updated this content. Copy your changes, then reopen it to load the latest version.",
          );
      }
      const url =
        endpoint(kind) + (item.documentId ? `/${item.documentId}` : "");
      const result = item.documentId
        ? await client.put<{ data: Content }>(url, {
            ...payload(item, kind),
            locale,
            expectedUpdatedAt: item.updatedAt,
          })
        : await client.post<{ data: Content }>(url, {
            ...payload(item, kind),
            locale,
          });
      const saved = result.data.data as Content;
      setEditing({ kind, item: saved });
      setDirty(false);
      if (publish) {
        await client.post<{ data: Content }>(
          `${endpoint(kind)}/${saved.documentId}/actions/publish`,
          { locale },
        );
        const refreshed = await client.get<{ data: Content }>(
          `${endpoint(kind)}/${saved.documentId}`,
          { params: { locale, status: "draft" } },
        );
        setEditing({ kind, item: refreshed.data.data });
      }
      setNotice({
        message: publish
          ? "Published. Your content is now live on the website."
          : "Draft saved. Publish whenever you’re ready.",
      });
      await load();
    } catch (error) {
      setNotice({ message: errorMessage(error), error: true });
    } finally {
      setBusy(false);
    }
  }
  async function removeOrUnpublish(action: "delete" | "unpublish") {
    if (!editing?.item.documentId) return;
    setBusy(true);
    try {
      const url = `${endpoint(editing.kind)}/${editing.item.documentId}`;
      if (action === "delete") {
        await client.del(url, { params: { locale } });
        setEditing(null);
        setDirty(false);
      } else {
        const { data } = await client.post<{ data: Content }>(
          `${url}/actions/unpublish`,
          { locale },
        );
        const refreshed = await client.get<{ data: Content }>(url, {
          params: { locale, status: "draft" },
        });
        setEditing({ ...editing, item: refreshed.data.data });
        setDirty(false);
      }
      setNotice({
        message:
          action === "delete"
            ? "Content deleted."
            : "Content moved to draft and removed from the website.",
      });
      await load();
    } catch (error) {
      setNotice({ message: errorMessage(error), error: true });
    } finally {
      setBusy(false);
    }
  }
  const kind: Kind = view === "article" ? "article" : "product";
  const selected = items[kind];
  const filtered = selected
    .filter(
      (item) =>
        titleOf(item).toLowerCase().includes(search.toLowerCase()) &&
        (filter === "all" ||
          (filter === "published" ? isPublished(item) : !isPublished(item))) &&
        (category === "all" || (item.category || item.line) === category),
    )
    .sort((a, b) =>
      sort === "name"
        ? titleOf(a).localeCompare(titleOf(b))
        : (b.updatedAt || "").localeCompare(a.updatedAt || ""),
    );
  const published = [...items.product, ...items.article].filter(
    isPublished,
  ).length;
  const drafts = totals.product + totals.article - published;
  const recent = [
    ...items.product.map((item) => ({ kind: "product" as Kind, item })),
    ...items.article.map((item) => ({ kind: "article" as Kind, item })),
  ]
    .sort((a, b) =>
      (b.item.updatedAt || "").localeCompare(a.item.updatedAt || ""),
    )
    .slice(0, 5);
  const closeConfirmation = () => {
    setConfirmation(null);
    if (blocker.state === "blocked") blocker.reset();
  };

  return (
    <div className="nw-studio">
      <aside className="nw-sidebar">
        <a
          className="nw-brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate("overview");
          }}
        >
          <Brand />
        </a>
        <div className="nw-workspace">
          <span className="nw-workspace-icon">N</span>
          <div>
            Nordway website<small>Your content workspace</small>
          </div>
          <Icon name="chevron" size={15} />
        </div>
        <span className="nw-nav-label">WORKSPACE</span>
        <nav aria-label="Studio navigation">
          {[
            { id: "overview", label: "Overview", icon: "grid" },
            { id: "product", label: "Products", icon: "box" },
            { id: "article", label: "Journal", icon: "book" },
          ].map((nav) => (
            <button
              key={nav.id}
              className={view === nav.id ? "active" : ""}
              onClick={() => navigate(nav.id as View)}
            >
              <Icon name={nav.icon} />
              {nav.label}
              {nav.id !== "overview" && <span>{totals[nav.id as Kind]}</span>}
            </button>
          ))}
        </nav>
        <div className="nw-sidebar-bottom">
          <div className="nw-help-card">
            <span className="nw-help-icon">
              <Icon name="help" />
            </span>
            <h3>A little guidance?</h3>
            <p>Everything you need to feel at home with your content.</p>
            <button onClick={() => navigate("help")}>
              Explore the quick guide <Icon name="external" size={14} />
            </button>
          </div>
          <button
            className="nw-admin-link nw-signout"
            onClick={() =>
              guarded(() => {
                void logout();
              })
            }
          >
            <Icon name="external" size={18} />
            Sign out
          </button>
          <div className="nw-profile">
            <span>N</span>
            <div>
              {user?.name || "Nordway team"}
              <small>{user?.email}</small>
            </div>
          </div>
        </div>
      </aside>
      <div className="nw-main">
        <header className="nw-topbar">
          <div className="nw-breadcrumb">
            Workspace <Icon name="chevron" size={13} />
            <span>
              {editing
                ? editing.item.documentId
                  ? "Edit content"
                  : "Create content"
                : view === "product"
                  ? "Products"
                  : view === "article"
                    ? "Journal"
                    : view === "help"
                      ? "Quick guide"
                      : "Overview"}
            </span>
          </div>
          <div className="nw-topbar-actions">
            <label className="nw-locale">
              <span>Content language</span>
              <select
                aria-label="Content language"
                value={locale}
                disabled={busy}
                onChange={(e) => {
                  const next = e.target.value;
                  guarded(() => {
                    void switchLanguage(next);
                  });
                }}
              >
                <option value="uk">Українська</option>
                <option value="en">English</option>
              </select>
            </label>
            <a
              href={
                (import.meta as ImportMeta & { env: Record<string, string> })
                  .env.VITE_WEBSITE_URL || "http://localhost:3000"
              }
              target="_blank"
              rel="noopener noreferrer"
              className="nw-visit"
            >
              Visit website
              <Icon name="external" size={16} />
            </a>
          </div>
        </header>
        <main className="nw-content" id="studio-content">
          {notice && (
            <div
              className={`nw-notice ${notice.error ? "error" : ""}`}
              role={notice.error ? "alert" : "status"}
            >
              <Icon name={notice.error ? "help" : "check"} size={18} />
              <span>{notice.message}</span>
              <button
                aria-label="Dismiss notification"
                onClick={() => setNotice(null)}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
          {editing ? (
            <>
              <button
                className="nw-back"
                disabled={busy}
                onClick={() =>
                  guarded(() => {
                    setEditing(null);
                    setView(editing.kind);
                  })
                }
              >
                <Icon name="back" size={16} />
                Back to {editing.kind === "product" ? "products" : "journal"}
              </button>
              <div className="nw-page-heading">
                <div>
                  <div className="nw-eyebrow">
                    {editing.kind === "product"
                      ? "PRODUCT EDITOR"
                      : "JOURNAL EDITOR"}
                  </div>
                  <h1>
                    {editing.item.documentId
                      ? titleOf(editing.item)
                      : editing.kind === "product"
                        ? "A new addition."
                        : "A story worth sharing."}
                  </h1>
                  <p>
                    {dirty
                      ? "You have unsaved changes"
                      : `Last saved: ${date(editing.item.updatedAt)}`}{" "}
                    <span className="nw-inline-status">
                      <Status item={editing.item} />
                    </span>
                  </p>
                </div>
                <div className="nw-heading-actions">
                  <button
                    className="nw-button"
                    onClick={() => setPreview(!preview)}
                  >
                    <Icon name="eye" size={17} />
                    {preview ? "Hide preview" : "Live preview"}
                  </button>
                  <button
                    className="nw-button"
                    disabled={busy}
                    onClick={() => save(false)}
                  >
                    {busy ? "Saving…" : "Save draft"}
                  </button>
                  <button
                    className="nw-button primary"
                    disabled={busy}
                    onClick={() => {
                      const validation = validate(
                        editing.item,
                        editing.kind,
                        true,
                      );
                      if (Object.keys(validation).length) {
                        setErrors(validation);
                        setTab("content");
                        setNotice({
                          message:
                            "Complete the highlighted details before publishing.",
                          error: true,
                        });
                      } else
                        setConfirmation({
                          title: "Ready to go live?",
                          message:
                            "This version will be visible to everyone on your website. You can edit it or move it back to draft at any time.",
                          label: "Publish content",
                          action: () => {
                            void save(true);
                          },
                        });
                    }}
                  >
                    <Icon name="check" size={17} />
                    Publish
                  </button>
                </div>
              </div>
              {Object.keys(errors).length > 0 && (
                <div className="nw-validation-summary" role="alert">
                  <strong>Please check these details</strong>
                  <ul>
                    {Object.entries(errors).map(([key, message]) => (
                      <li key={key}>{message}</li>
                    ))}
                  </ul>
                  {editing.kind === "product" &&
                    ["composition", "packagingOptions", "buyUrl"].some(
                      (key) => errors[key],
                    ) && (
                      <button
                        className="nw-button"
                        onClick={() => setTab("details")}
                      >
                        Open product details
                      </button>
                    )}
                </div>
              )}
              <div className="nw-editor-layout">
                <div className="nw-editor-main">
                  <div
                    className="nw-tabs"
                    role="tablist"
                    aria-label="Editor sections"
                  >
                    {[
                      "content",
                      ...(editing.kind === "product" ? ["details"] : []),
                      "seo",
                    ].map((t) => (
                      <button
                        key={t}
                        role="tab"
                        aria-selected={tab === t}
                        onClick={() => setTab(t)}
                      >
                        {t === "seo"
                          ? "Search & sharing"
                          : t === "details"
                            ? "Product details"
                            : "Content"}
                      </button>
                    ))}
                  </div>
                  <fieldset disabled={busy} className="nw-editor-fields">
                    {tab === "content" && (
                      <>
                        <section className="nw-panel">
                          <div className="nw-section-heading">
                            <h2>The essentials</h2>
                            <p>
                              {editing.kind === "product"
                                ? "Help customers find their perfect fit."
                                : "Start with a title that invites people in."}
                            </p>
                          </div>
                          <Field
                            label={
                              editing.kind === "product"
                                ? "Product name"
                                : "Article title"
                            }
                            error={errors.title}
                          >
                            <input
                              value={
                                editing.item.name ?? editing.item.title ?? ""
                              }
                              placeholder={
                                editing.kind === "product"
                                  ? "e.g. Nordway Daily Omega-3"
                                  : "e.g. Small habits, a healthier you"
                              }
                              onChange={(e) => {
                                const title = e.target.value;
                                update({
                                  [editing.kind === "product"
                                    ? "name"
                                    : "title"]: title,
                                  ...(!editing.item.documentId &&
                                  (!editing.item.slug ||
                                    editing.item.slug ===
                                      slugify(titleOf(editing.item)))
                                    ? { slug: slugify(title) }
                                    : {}),
                                });
                              }}
                            />
                          </Field>
                          <Field
                            label="Page address"
                            hint={`Your website / ${editing.kind === "product" ? "product" : "blog"} / ${editing.item.slug || "your-page-name"}`}
                            error={errors.slug}
                          >
                            <input
                              value={editing.item.slug}
                              onChange={(e) => update({ slug: e.target.value })}
                            />
                          </Field>
                          <div className="nw-field-grid">
                            <Field label="Category" error={errors.category}>
                              {editing.kind === "product" ? (
                                <select
                                  value={editing.item.line}
                                  onChange={(e) =>
                                    update({ line: e.target.value })
                                  }
                                >
                                  <option value="daily">Daily wellness</option>
                                  <option value="cardio">Heart health</option>
                                </select>
                              ) : (
                                <input
                                  list="nw-categories"
                                  value={editing.item.category || ""}
                                  onChange={(e) =>
                                    update({ category: e.target.value })
                                  }
                                  placeholder="Choose or type a category"
                                />
                              )}
                            </Field>
                            <Field
                              label={
                                editing.kind === "product" ? "Dosage" : "Author"
                              }
                              error={errors.dosage}
                            >
                              <input
                                value={
                                  editing.kind === "product"
                                    ? editing.item.dosage || ""
                                    : editing.item.author || ""
                                }
                                onChange={(e) =>
                                  update({
                                    [editing.kind === "product"
                                      ? "dosage"
                                      : "author"]: e.target.value,
                                  })
                                }
                                placeholder={
                                  editing.kind === "product"
                                    ? "e.g. 1000 mg"
                                    : "Nordway team"
                                }
                              />
                            </Field>
                          </div>
                          {editing.kind === "article" && (
                            <div className="nw-field-grid">
                              <Field label="Reading time (minutes)">
                                <input
                                  type="number"
                                  min={1}
                                  max={120}
                                  value={editing.item.readingMinutes || 5}
                                  onChange={(e) =>
                                    update({
                                      readingMinutes: Math.max(
                                        1,
                                        Number(e.target.value),
                                      ),
                                    })
                                  }
                                />
                              </Field>
                              <Field
                                label="Article date"
                                hint="Leave blank to use the publication date."
                              >
                                <input
                                  type="date"
                                  value={editing.item.displayDate || ""}
                                  onChange={(e) =>
                                    update({
                                      displayDate: e.target.value || null,
                                    })
                                  }
                                />
                              </Field>
                            </div>
                          )}
                          <datalist id="nw-categories">
                            {[
                              ...new Set([
                                "Wellness",
                                "Science",
                                "Buyer’s guide",
                                "Omega-3 basics",
                                "Quality",
                                ...items.article
                                  .map((i) => i.category)
                                  .filter(Boolean),
                              ]),
                            ].map((c) => (
                              <option key={c} value={c} />
                            ))}
                          </datalist>
                          <Field
                            label="Short introduction"
                            hint="A brief summary shown on cards and listing pages."
                            error={errors.shortDescription || errors.excerpt}
                          >
                            <textarea
                              rows={3}
                              value={
                                editing.item.shortDescription ??
                                editing.item.excerpt ??
                                ""
                              }
                              onChange={(e) =>
                                update({
                                  [editing.kind === "product"
                                    ? "shortDescription"
                                    : "excerpt"]: e.target.value,
                                })
                              }
                            />
                          </Field>
                        </section>
                        <section className="nw-panel">
                          <div className="nw-section-heading">
                            <h2>
                              {editing.kind === "product"
                                ? "Product description"
                                : "Your story"}
                            </h2>
                            <p>
                              {editing.kind === "product"
                                ? "A clear, helpful description for the product page."
                                : "Make it useful, make it yours."}
                            </p>
                          </div>
                          {editing.kind === "product" ? (
                            <Field
                              label="Full description"
                              error={errors.fullDescription}
                            >
                              <RichText
                                disabled={busy}
                                id="product-description"
                                value={editing.item.fullDescription || ""}
                                onChange={(fullDescription) =>
                                  update({ fullDescription })
                                }
                              />
                            </Field>
                          ) : (
                            <Field label="Article content" error={errors.body}>
                              <RichText
                                disabled={busy}
                                id="article-body"
                                value={editing.item.body || ""}
                                onChange={(body) => update({ body })}
                              />
                            </Field>
                          )}
                        </section>
                      </>
                    )}
                    {tab === "details" && editing.kind === "product" && (
                      <>
                        <section className="nw-panel">
                          <div className="nw-section-heading">
                            <h2>Shopping & visibility</h2>
                            <p>
                              Connect your product to the right place to buy.
                            </p>
                          </div>
                          <Field label="Purchase link" error={errors.buyUrl}>
                            <input
                              type="url"
                              value={editing.item.buyUrl || ""}
                              onChange={(e) =>
                                update({ buyUrl: e.target.value })
                              }
                              placeholder="https://…"
                            />
                          </Field>
                          <label className="nw-check">
                            <input
                              type="checkbox"
                              checked={editing.item.isActive ?? true}
                              onChange={(e) =>
                                update({ isActive: e.target.checked })
                              }
                            />
                            Show in the product catalog
                          </label>
                          <label className="nw-check">
                            <input
                              type="checkbox"
                              checked={editing.item.isFeatured || false}
                              onChange={(e) =>
                                update({ isFeatured: e.target.checked })
                              }
                            />
                            Feature on the homepage
                          </label>
                          <div className="nw-field-grid">
                            <Field
                              label="Catalog position"
                              hint="Lower numbers appear first."
                            >
                              <input
                                type="number"
                                min={0}
                                value={editing.item.sortOrder ?? 0}
                                onChange={(e) =>
                                  update({ sortOrder: Number(e.target.value) })
                                }
                              />
                            </Field>
                            <Field label="Homepage position">
                              <input
                                type="number"
                                min={0}
                                value={editing.item.featuredOrder ?? 0}
                                onChange={(e) =>
                                  update({
                                    featuredOrder: Number(e.target.value),
                                  })
                                }
                              />
                            </Field>
                          </div>
                        </section>
                        <section className="nw-panel">
                          <div className="nw-section-heading">
                            <h2>Packaging options</h2>
                            <p>
                              Each pack can have its own image and shopping
                              link.
                            </p>
                          </div>
                          {errors.packagingOptions && (
                            <p className="nw-field-error">
                              {errors.packagingOptions}
                            </p>
                          )}
                          {editing.item.packagingOptions?.map((pack, index) => (
                            <div className="nw-repeat" key={index}>
                              <div className="nw-repeat-header">
                                <h3>Pack {index + 1}</h3>
                                <button
                                  type="button"
                                  className="nw-icon-button"
                                  aria-label={`Remove pack ${index + 1}`}
                                  onClick={() =>
                                    update({
                                      packagingOptions:
                                        editing.item.packagingOptions?.filter(
                                          (_, i) => i !== index,
                                        ),
                                    })
                                  }
                                >
                                  <Icon name="trash" size={17} />
                                </button>
                              </div>
                              <div className="nw-field-grid">
                                <Field label="Capsules">
                                  <input
                                    type="number"
                                    min={1}
                                    value={pack.capsules}
                                    onChange={(e) =>
                                      update({
                                        packagingOptions:
                                          editing.item.packagingOptions?.map(
                                            (p, i) =>
                                              i === index
                                                ? {
                                                    ...p,
                                                    capsules: Number(
                                                      e.target.value,
                                                    ),
                                                  }
                                                : p,
                                          ),
                                      })
                                    }
                                  />
                                </Field>
                                <Field label="Purchase link (optional)">
                                  <input
                                    type="url"
                                    value={pack.externalPurchaseUrl || ""}
                                    onChange={(e) =>
                                      update({
                                        packagingOptions:
                                          editing.item.packagingOptions?.map(
                                            (p, i) =>
                                              i === index
                                                ? {
                                                    ...p,
                                                    externalPurchaseUrl:
                                                      e.target.value,
                                                  }
                                                : p,
                                          ),
                                      })
                                    }
                                  />
                                </Field>
                              </div>
                              <Upload
                                onBusy={setBusy}
                                client={client}
                                value={
                                  typeof pack.image === "object"
                                    ? pack.image
                                    : undefined
                                }
                                onChange={(image) =>
                                  update({
                                    packagingOptions:
                                      editing.item.packagingOptions?.map(
                                        (p, i) =>
                                          i === index ? { ...p, image } : p,
                                      ),
                                  })
                                }
                                onError={(message) =>
                                  setNotice({ message, error: true })
                                }
                              />
                              <label className="nw-check">
                                <input
                                  type="checkbox"
                                  checked={pack.isActive}
                                  onChange={(e) =>
                                    update({
                                      packagingOptions:
                                        editing.item.packagingOptions?.map(
                                          (p, i) =>
                                            i === index
                                              ? {
                                                  ...p,
                                                  isActive: e.target.checked,
                                                }
                                              : p,
                                        ),
                                    })
                                  }
                                />
                                Offer this pack
                              </label>
                            </div>
                          ))}
                          <button
                            type="button"
                            className="nw-button"
                            onClick={() =>
                              update({
                                packagingOptions: [
                                  ...(editing.item.packagingOptions || []),
                                  {
                                    capsules: 30,
                                    sortOrder:
                                      editing.item.packagingOptions?.length ||
                                      0,
                                    isActive: true,
                                    image: editing.item.mainImage,
                                  },
                                ],
                              })
                            }
                          >
                            <Icon name="plus" size={16} />
                            Add packaging option
                          </button>
                        </section>
                        <section className="nw-panel">
                          <div className="nw-section-heading">
                            <h2>Composition</h2>
                            <p>
                              The ingredients and amounts shown on your product
                              page.
                            </p>
                          </div>
                          {errors.composition && (
                            <p className="nw-field-error">
                              {errors.composition}
                            </p>
                          )}
                          {editing.item.composition?.map((row, index) => (
                            <div className="nw-composition" key={index}>
                              <input
                                aria-label={`Ingredient ${index + 1}`}
                                placeholder="Ingredient"
                                value={row.label}
                                onChange={(e) =>
                                  update({
                                    composition: editing.item.composition?.map(
                                      (r, i) =>
                                        i === index
                                          ? { ...r, label: e.target.value }
                                          : r,
                                    ),
                                  })
                                }
                              />
                              <input
                                aria-label={`Amount ${index + 1}`}
                                placeholder="Amount"
                                value={row.amount}
                                onChange={(e) =>
                                  update({
                                    composition: editing.item.composition?.map(
                                      (r, i) =>
                                        i === index
                                          ? { ...r, amount: e.target.value }
                                          : r,
                                    ),
                                  })
                                }
                              />
                              <input
                                aria-label={`Daily intake ${index + 1}`}
                                placeholder="Daily intake"
                                value={row.rdi || ""}
                                onChange={(e) =>
                                  update({
                                    composition: editing.item.composition?.map(
                                      (r, i) =>
                                        i === index
                                          ? { ...r, rdi: e.target.value }
                                          : r,
                                    ),
                                  })
                                }
                              />
                              <button
                                type="button"
                                className="nw-icon-button"
                                aria-label={`Remove ingredient ${index + 1}`}
                                onClick={() =>
                                  update({
                                    composition:
                                      editing.item.composition?.filter(
                                        (_, i) => i !== index,
                                      ),
                                  })
                                }
                              >
                                <Icon name="close" size={16} />
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            className="nw-button"
                            onClick={() =>
                              update({
                                composition: [
                                  ...(editing.item.composition || []),
                                  {
                                    label: "",
                                    amount: "",
                                    sortOrder:
                                      editing.item.composition?.length || 0,
                                  },
                                ],
                              })
                            }
                          >
                            <Icon name="plus" size={16} />
                            Add ingredient
                          </button>
                        </section>
                        <section className="nw-panel">
                          <div className="nw-section-heading">
                            <h2>Related products</h2>
                            <p>
                              Recommend other products on this product page.
                            </p>
                          </div>
                          {items.product
                            .filter(
                              (p) => p.documentId !== editing.item.documentId,
                            )
                            .map((p) => (
                              <label className="nw-check" key={p.documentId}>
                                <input
                                  type="checkbox"
                                  checked={
                                    editing.item.relatedProducts?.includes(
                                      p.documentId!,
                                    ) || false
                                  }
                                  onChange={(e) =>
                                    update({
                                      relatedProducts: e.target.checked
                                        ? [
                                            ...(editing.item.relatedProducts ||
                                              []),
                                            p.documentId!,
                                          ]
                                        : editing.item.relatedProducts?.filter(
                                            (id) => id !== p.documentId,
                                          ),
                                    })
                                  }
                                />
                                {titleOf(p)}
                              </label>
                            ))}
                          {items.product.length < 2 && (
                            <p className="nw-muted">
                              Add another product to offer related
                              recommendations.
                            </p>
                          )}
                        </section>
                        <section className="nw-panel">
                          <div className="nw-section-heading">
                            <h2>Benefits & badges</h2>
                            <p>
                              One benefit or badge per line. Existing order is
                              preserved.
                            </p>
                          </div>
                          <Field label="Benefits">
                            <textarea
                              rows={4}
                              value={
                                editing.item.benefits
                                  ?.map((b) => b.text)
                                  .join("\n") || ""
                              }
                              onChange={(e) =>
                                update({
                                  benefits: e.target.value
                                    .split("\n")
                                    .map((text, sortOrder) => ({
                                      text,
                                      sortOrder,
                                    })),
                                })
                              }
                            />
                          </Field>
                          <Field label="Product badges">
                            <textarea
                              rows={3}
                              value={
                                editing.item.badges
                                  ?.map((b) => b.label)
                                  .join("\n") || ""
                              }
                              onChange={(e) =>
                                update({
                                  badges: e.target.value
                                    .split("\n")
                                    .map((label, sortOrder) => ({
                                      ...editing.item.badges?.[sortOrder],
                                      label,
                                      sortOrder,
                                    })),
                                })
                              }
                            />
                          </Field>
                        </section>
                      </>
                    )}
                    {tab === "seo" && (
                      <section className="nw-panel">
                        <div className="nw-section-heading">
                          <h2>Make a good first impression</h2>
                          <p>
                            Choose how this page appears in search results.
                            Leave these blank to use your title and
                            introduction.
                          </p>
                        </div>
                        <Field
                          label="Search title"
                          hint={`${(editing.item.seoTitle || "").length} / 60 recommended characters`}
                        >
                          <input
                            maxLength={100}
                            value={editing.item.seoTitle || ""}
                            onChange={(e) =>
                              update({ seoTitle: e.target.value })
                            }
                            placeholder={titleOf(editing.item)}
                          />
                        </Field>
                        <Field
                          label="Search description"
                          hint={`${(editing.item.seoDescription || "").length} / 160 recommended characters`}
                        >
                          <textarea
                            rows={4}
                            maxLength={300}
                            value={editing.item.seoDescription || ""}
                            onChange={(e) =>
                              update({ seoDescription: e.target.value })
                            }
                            placeholder={
                              editing.item.shortDescription ||
                              editing.item.excerpt
                            }
                          />
                        </Field>
                        <div className="nw-search-preview">
                          <small>SEARCH RESULT PREVIEW</small>
                          <p>
                            nordway.com /{" "}
                            {editing.kind === "product" ? "product" : "blog"} /{" "}
                            {editing.item.slug}
                          </p>
                          <h3>
                            {editing.item.seoTitle || titleOf(editing.item)} —
                            Nordway
                          </h3>
                          <p>
                            {editing.item.seoDescription ||
                              editing.item.shortDescription ||
                              editing.item.excerpt ||
                              "Your page description will appear here."}
                          </p>
                        </div>
                      </section>
                    )}
                  </fieldset>
                </div>
                <aside className="nw-editor-aside">
                  <section className="nw-panel">
                    <div className="nw-section-heading">
                      <h2>
                        {editing.kind === "product"
                          ? "Product image"
                          : "Cover image"}
                      </h2>
                      <p>
                        {editing.kind === "product"
                          ? "A clear image on a simple background works best."
                          : "Set the scene for your story."}
                      </p>
                    </div>
                    <Upload
                      onBusy={setBusy}
                      disabled={busy}
                      client={client}
                      value={imageOf(editing.item)}
                      onChange={(image) =>
                        update({
                          [editing.kind === "product"
                            ? "mainImage"
                            : "coverImage"]: image,
                        })
                      }
                      onError={(message) => setNotice({ message, error: true })}
                    />
                    {errors.image && (
                      <p className="nw-field-error">{errors.image}</p>
                    )}
                    <Field
                      label="Image description"
                      hint="Describe the image for people using screen readers."
                    >
                      <input
                        disabled={busy}
                        value={editing.item.imageAlt || ""}
                        onChange={(e) => update({ imageAlt: e.target.value })}
                      />
                    </Field>
                  </section>
                  <section className="nw-panel nw-publishing">
                    <h2>Publishing checklist</h2>
                    {[
                      [
                        !!(editing.item.name || editing.item.title),
                        "A clear title",
                      ],
                      [
                        !!(
                          editing.item.shortDescription || editing.item.excerpt
                        ),
                        "A helpful introduction",
                      ],
                      [!!imageOf(editing.item), "An eye-catching image"],
                      [
                        !!(editing.item.fullDescription || editing.item.body),
                        "Content ready to read",
                      ],
                    ].map(([done, label]) => (
                      <p key={String(label)} className={done ? "done" : ""}>
                        <span>
                          <Icon name={done ? "check" : "clock"} size={15} />
                        </span>
                        {label}
                      </p>
                    ))}
                    <div className="nw-tip">
                      Drafts are just for your team. Publish when everything
                      feels right.
                    </div>
                  </section>
                  {editing.item.documentId && (
                    <section className="nw-panel nw-manage">
                      <h2>Manage content</h2>
                      {isPublished(editing.item) && (
                        <button
                          disabled={busy || dirty}
                          className="nw-button"
                          onClick={() =>
                            setConfirmation({
                              title: "Move back to draft?",
                              message:
                                "This page will be removed from the website. Your content stays safely saved in Studio. Save any changes before continuing.",
                              label: "Move to draft",
                              action: () => {
                                void removeOrUnpublish("unpublish");
                              },
                            })
                          }
                        >
                          Move to draft
                        </button>
                      )}
                      <button
                        disabled={busy}
                        className="nw-danger-link"
                        onClick={() =>
                          setConfirmation({
                            title: "Delete this content?",
                            message:
                              "This permanently deletes this entry in the selected language, including its published version. This cannot be undone. Uploaded images remain in your media library.",
                            label: "Delete permanently",
                            danger: true,
                            action: () => {
                              void removeOrUnpublish("delete");
                            },
                          })
                        }
                      >
                        <Icon name="trash" size={16} />
                        Delete{" "}
                        {editing.kind === "product" ? "product" : "article"}
                      </button>
                    </section>
                  )}
                  {preview && (
                    <section className="nw-inline-preview">
                      <div className="nw-preview-label">
                        <Icon name="eye" size={16} />
                        Live preview
                        <button
                          aria-label="Hide preview"
                          onClick={() => setPreview(false)}
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </div>
                      <div className={`nw-live-preview ${editing.kind}`}>
                        <div className="nw-preview-brand">
                          NORDWAY <span>PREMIUM OMEGA</span>
                        </div>
                        <small>
                          {editing.item.category ||
                            (editing.item.line === "cardio"
                              ? "HEART HEALTH"
                              : "DAILY WELLNESS")}
                        </small>
                        <h1>{titleOf(editing.item)}</h1>
                        <p>
                          {editing.item.shortDescription ||
                            editing.item.excerpt}
                        </p>
                        {imageOf(editing.item) && (
                          <img
                            src={mediaSrc(imageOf(editing.item))}
                            alt={editing.item.imageAlt || ""}
                          />
                        )}
                        <RichContent
                          value={
                            editing.item.fullDescription ||
                            editing.item.body ||
                            ""
                          }
                        />
                        <div className="nw-preview-note">
                          Preview updates as you edit. Final layout follows your
                          website’s design.
                        </div>
                      </div>
                    </section>
                  )}
                </aside>
              </div>
            </>
          ) : view === "help" ? (
            <>
              <div className="nw-page-heading">
                <div className="nw-eyebrow">A LITTLE HELP</div>
                <h1>Make yourself at home.</h1>
                <p>A few simple steps. A website that’s always up to date.</p>
              </div>
              <div className="nw-guide-grid">
                {[
                  {
                    title: "Add your products",
                    text: "Open Products and select Add product. Fill in the essentials, upload an image, then add packaging and composition in Product details.",
                    icon: "box",
                  },
                  {
                    title: "Tell your story",
                    text: "Open Journal and select Write an article. Add a title, introduction, category, cover image, and story. Use the formatting toolbar to bring it to life.",
                    icon: "book",
                  },
                  {
                    title: "Save, preview, publish",
                    text: "Save a draft to keep working privately. Live preview lets you review the content. Publish makes your latest version visible on the website.",
                    icon: "eye",
                  },
                  {
                    title: "Update with confidence",
                    text: "Editing a published page creates a draft. The live version stays the same until you publish again. Move to draft takes a page offline.",
                    icon: "check",
                  },
                  {
                    title: "Manage both languages",
                    text: "Choose Ukrainian or English in the top bar. Each language has its own content and publishing state. Language changes prompt you to save unfinished work.",
                    icon: "settings",
                  },
                  {
                    title: "Images and search results",
                    text: "Drop a JPG, PNG, or WebP into an image area. Add a short image description for accessibility. Search & sharing helps your pages stand out in search.",
                    icon: "image",
                  },
                ].map((card) => (
                  <section className="nw-panel" key={card.title}>
                    <div className="nw-guide-icon">
                      <Icon name={card.icon} />
                    </div>
                    <h2>{card.title}</h2>
                    <p>{card.text}</p>
                  </section>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="nw-page-heading">
                <div>
                  <div className="nw-eyebrow">
                    YOUR WEBSITE, BEAUTIFULLY MANAGED
                  </div>
                  <h1>
                    {view === "overview"
                      ? "Good things start here."
                      : view === "product"
                        ? "Your products."
                        : "The Nordway journal."}
                  </h1>
                  <p>
                    {view === "overview"
                      ? "A little care for your content. A better experience for your customers."
                      : view === "product"
                        ? "Keep your collection fresh, helpful, and ready to discover."
                        : "Ideas, knowledge, and stories that bring your brand to life."}
                  </p>
                </div>
                <div className="nw-heading-actions">
                  {view === "overview" && (
                    <button
                      className="nw-button"
                      disabled={loading || !!loadError}
                      onClick={() => open("article")}
                    >
                      <Icon name="book" size={17} />
                      Write an article
                    </button>
                  )}
                  <button
                    className="nw-button primary"
                    disabled={busy || loading || !!loadError}
                    onClick={() => open(kind)}
                  >
                    <Icon name="plus" size={18} />
                    {kind === "product" ? "Add product" : "Write an article"}
                  </button>
                </div>
              </div>
              {loadError ? (
                <section className="nw-panel nw-empty" role="alert">
                  <Icon name="help" size={32} />
                  <h2>We couldn’t load your content</h2>
                  <p>{loadError}</p>
                  <button className="nw-button" onClick={() => load()}>
                    Try again
                  </button>
                </section>
              ) : loading ? (
                <div className="nw-loading" role="status" aria-live="polite">
                  <div className="nw-skeleton" />
                  <div className="nw-skeleton" />
                  <div className="nw-skeleton" />
                  <span>Loading your workspace…</span>
                </div>
              ) : view === "overview" ? (
                <>
                  <div className="nw-stats">
                    {[
                      {
                        label: "Products",
                        value: totals.product,
                        icon: "box",
                        note: "Made for everyday wellbeing",
                        target: "product",
                      },
                      {
                        label: "Journal articles",
                        value: totals.article,
                        icon: "book",
                        note: "Stories that inform and inspire",
                        target: "article",
                      },
                      {
                        label: "Published content",
                        value: published,
                        icon: "check",
                        note: "Live and ready to discover",
                        target: "overview",
                      },
                      {
                        label: "Drafts in progress",
                        value: drafts,
                        icon: "clock",
                        note: "Good ideas taking shape",
                        target: "overview",
                      },
                    ].map((stat) => (
                      <div className="nw-stat" key={stat.label}>
                        <div>
                          <span>{stat.label}</span>
                          <span className={`nw-stat-icon ${stat.icon}`}>
                            <Icon name={stat.icon} size={19} />
                          </span>
                        </div>
                        <strong>
                          {stat.value.toString().padStart(2, "0")}
                        </strong>
                        <p>{stat.note}</p>
                      </div>
                    ))}
                  </div>
                  <div className="nw-overview-grid">
                    <section className="nw-welcome">
                      <div className="nw-welcome-copy">
                        <span className="nw-eyebrow">GROW WITH INTENTION</span>
                        <h2>
                          A thoughtful brand.
                          <br />A story only you can tell.
                        </h2>
                        <p>
                          From your next product to your latest insight, keep
                          your website as considered as your brand.
                        </p>
                        <button
                          className="nw-button"
                          onClick={() => open("article")}
                        >
                          <Icon name="plus" size={17} />
                          Create your next story
                        </button>
                      </div>
                      <div className="nw-brand-art" aria-hidden="true">
                        <div className="nw-orbit one" />
                        <div className="nw-orbit two" />
                        <div className="nw-orbit three" />
                        <div className="nw-art-leaf">
                          <Icon name="leaf" size={100} />
                        </div>
                        <span>PURE BY NATURE.</span>
                      </div>
                    </section>
                    <section className="nw-panel nw-checklist">
                      <div className="nw-section-heading">
                        <span className="nw-eyebrow">A STRONG FOUNDATION</span>
                        <h2>A website that feels alive</h2>
                      </div>
                      {[
                        {
                          done: totals.product > 0,
                          title: "Build your collection",
                          text: "Add products your customers will love.",
                        },
                        {
                          done: totals.article > 0,
                          title: "Share something useful",
                          text: "A helpful article goes a long way.",
                        },
                        {
                          done: published > 0,
                          title: "Make it live",
                          text: "Preview, publish, and let it shine.",
                        },
                      ].map((row) => (
                        <div className="nw-checklist-row" key={row.title}>
                          <span className={row.done ? "done" : ""}>
                            <Icon
                              name={row.done ? "check" : "clock"}
                              size={16}
                            />
                          </span>
                          <div>
                            <h3>{row.title}</h3>
                            <p>{row.text}</p>
                          </div>
                        </div>
                      ))}
                      <button
                        className="nw-text-button"
                        onClick={() => navigate("help")}
                      >
                        Get to know your Studio
                        <Icon name="external" size={15} />
                      </button>
                    </section>
                  </div>
                  <section className="nw-panel nw-recent">
                    <div className="nw-section-heading horizontal">
                      <div>
                        <h2>Recently updated</h2>
                        <p>Pick up where you left off.</p>
                      </div>
                      <span className="nw-muted">
                        {locale === "uk"
                          ? "Ukrainian content"
                          : "English content"}
                      </span>
                    </div>
                    {recent.length ? (
                      <div className="nw-table-wrap">
                        <table className="nw-table">
                          <thead>
                            <tr>
                              <th>Content</th>
                              <th>Type</th>
                              <th>Status</th>
                              <th>Last updated</th>
                              <th>
                                <span className="nw-sr-only">Open</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {recent.map(({ kind, item }) => (
                              <tr key={`${kind}-${item.documentId}`}>
                                <td>
                                  <button
                                    className="nw-content-link"
                                    disabled={busy}
                                    onClick={() => open(kind, item)}
                                  >
                                    <Thumbnail item={item} kind={kind} />
                                    <span>
                                      {titleOf(item)}
                                      <small>
                                        {item.category ||
                                          (item.line === "cardio"
                                            ? "Heart health"
                                            : item.line === "daily"
                                              ? "Daily wellness"
                                              : "Journal")}
                                      </small>
                                    </span>
                                  </button>
                                </td>
                                <td>
                                  {kind === "product" ? "Product" : "Article"}
                                </td>
                                <td>
                                  <Status item={item} />
                                </td>
                                <td>{date(item.updatedAt)}</td>
                                <td>
                                  <Icon name="chevron" size={16} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <Empty kind="article" onCreate={() => open("article")} />
                    )}
                  </section>
                </>
              ) : (
                <section className="nw-panel nw-library">
                  <div className="nw-library-top">
                    <div
                      className="nw-filter-tabs"
                      role="group"
                      aria-label="Filter by status"
                    >
                      {["all", "published", "draft"].map((f) => (
                        <button
                          key={f}
                          aria-pressed={filter === f}
                          className={filter === f ? "active" : ""}
                          onClick={() => {
                            setFilter(f);
                            setPage(1);
                          }}
                        >
                          {f === "all"
                            ? `All ${kind === "product" ? "products" : "articles"}`
                            : f === "draft"
                              ? "Drafts"
                              : "Published"}
                          <span>
                            {
                              selected.filter(
                                (i) =>
                                  f === "all" ||
                                  (f === "published"
                                    ? isPublished(i)
                                    : !isPublished(i)),
                              ).length
                            }
                          </span>
                        </button>
                      ))}
                    </div>
                    <div className="nw-library-tools">
                      <div className="nw-search">
                        <Icon name="search" size={18} />
                        <input
                          aria-label="Search content"
                          placeholder={
                            kind === "product"
                              ? "Search products…"
                              : "Search articles…"
                          }
                          value={search}
                          onChange={(e) => {
                            setSearch(e.target.value);
                            setPage(1);
                          }}
                        />
                      </div>
                      <select
                        aria-label="Filter by category"
                        value={category}
                        onChange={(e) => {
                          setCategory(e.target.value);
                          setPage(1);
                        }}
                      >
                        <option value="all">All categories</option>
                        {[
                          ...new Set(
                            selected
                              .map((i) => i.category || i.line)
                              .filter(Boolean),
                          ),
                        ].map((c) => (
                          <option key={c} value={c}>
                            {c === "daily"
                              ? "Daily wellness"
                              : c === "cardio"
                                ? "Heart health"
                                : c}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Sort content"
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        <option value="updated">Recently updated</option>
                        <option value="name">Name A–Z</option>
                      </select>
                    </div>
                  </div>
                  {filtered.length ? (
                    <>
                      <div className="nw-card-grid">
                        {filtered
                          .slice((page - 1) * 9, page * 9)
                          .map((item) => (
                            <button
                              className={`nw-content-card ${kind}`}
                              key={item.documentId}
                              disabled={busy}
                              onClick={() => open(kind, item)}
                            >
                              <div className="nw-card-image">
                                {imageOf(item) ? (
                                  <img
                                    src={mediaSrc(imageOf(item))}
                                    alt={item.imageAlt || ""}
                                  />
                                ) : (
                                  <Icon
                                    name={kind === "product" ? "box" : "image"}
                                    size={44}
                                  />
                                )}
                                <span className="nw-card-edit">
                                  <Icon name="chevron" size={18} />
                                </span>
                              </div>
                              <div className="nw-card-body">
                                <div className="nw-card-meta">
                                  <span>
                                    {item.category ||
                                      (item.line === "cardio"
                                        ? "Heart health"
                                        : "Daily wellness")}
                                  </span>
                                  <Status item={item} />
                                </div>
                                <h2>{titleOf(item)}</h2>
                                <p>
                                  {item.shortDescription ||
                                    item.excerpt ||
                                    "Add an introduction to bring this content to life."}
                                </p>
                                <div className="nw-card-footer">
                                  <span>Updated {date(item.updatedAt)}</span>
                                  <span>
                                    Edit{" "}
                                    {kind === "product" ? "product" : "article"}
                                  </span>
                                </div>
                              </div>
                            </button>
                          ))}
                      </div>
                      <div className="nw-pagination">
                        <span>
                          Showing {(page - 1) * 9 + 1}–
                          {Math.min(page * 9, filtered.length)} of{" "}
                          {filtered.length}
                        </span>
                        <div>
                          <button
                            className="nw-button"
                            disabled={page === 1}
                            onClick={() => setPage((p) => p - 1)}
                          >
                            Previous
                          </button>
                          <span>
                            {page} / {Math.ceil(filtered.length / 9)}
                          </span>
                          <button
                            className="nw-button"
                            disabled={page * 9 >= filtered.length}
                            onClick={() => setPage((p) => p + 1)}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    </>
                  ) : search || filter !== "all" || category !== "all" ? (
                    <div className="nw-empty">
                      <Icon name="search" size={32} />
                      <h2>No matches just yet</h2>
                      <p>Try a different search or clear your filters.</p>
                      <button
                        className="nw-button"
                        onClick={() => {
                          setSearch("");
                          setFilter("all");
                          setCategory("all");
                        }}
                      >
                        Clear filters
                      </button>
                    </div>
                  ) : (
                    <Empty kind={kind} onCreate={() => open(kind)} />
                  )}
                </section>
              )}
              <footer className="nw-footer">
                <span>
                  <Icon name="leaf" size={15} />
                  Made with care. Managed by you.
                </span>
                <span>NORDWAY CONTENT STUDIO</span>
              </footer>
            </>
          )}
        </main>
      </div>
      {confirmation && (
        <Modal title={confirmation.title} onClose={closeConfirmation}>
          <p className="nw-confirm-copy">{confirmation.message}</p>
          <div className="nw-modal-actions">
            <button className="nw-button" onClick={closeConfirmation}>
              Keep editing
            </button>
            <button
              className={`nw-button ${confirmation.danger ? "danger" : "primary"}`}
              onClick={() => {
                const action = confirmation.action;
                setConfirmation(null);
                action();
              }}
            >
              {confirmation.label}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
