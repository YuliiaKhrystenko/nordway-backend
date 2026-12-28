import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import Studio from "./studio/Studio";
import client, { AuthContext, User } from "./client";
import { Icon } from "./studio/icons";
import "./studio/studio.css";
import "./login.css";
import "./brand.css";
import "./studio/theme.css";
import { Brand } from "./Brand";
function App() {
  const [user, setUser] = useState<User | null>(null),
    [checking, setChecking] = useState(true),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    client
      .get<{ user: User }>("/api/auth/me")
      .then((r) => setUser(r.data.user))
      .catch(() => {})
      .finally(() => setChecking(false));
    const expired = () => {
      setUser(null);
      setError("Your session expired. Sign in to continue.");
    };
    window.addEventListener("nordway:session-expired", expired);
    return () => window.removeEventListener("nordway:session-expired", expired);
  }, []);
  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await client.post<{ user: User }>("/api/auth/login", {
        email,
        password,
      });
      setUser(data.user);
      setPassword("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await client.post("/api/auth/logout");
      setUser(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (checking)
    return (
      <div className="nw-signin">
        <p role="status">Opening your Studio…</p>
      </div>
    );
  if (!user)
    return (
      <main className="nw-signin">
        <div className="nw-login-story">
          <a
            href={import.meta.env.VITE_WEBSITE_URL || "http://localhost:3000"}
            className="nw-login-brand"
          >
            <Brand />
          </a>
          <div>
            <span className="nw-eyebrow">YOUR BRAND. YOUR SPACE.</span>
            <h1>
              Good things
              <br />
              start with care.
            </h1>
            <p>
              A considered home for your products, stories, and everything that
              makes Nordway yours.
            </p>
          </div>
          <span className="nw-login-footer">
            PURE BY NATURE. THOUGHTFULLY MANAGED.
          </span>
        </div>
        <section className="nw-login-form">
          <form onSubmit={login}>
            <div className="nw-login-leaf">
              <Icon name="leaf" size={30} />
            </div>
            <h2>Welcome to your Studio.</h2>
            <p>A little care for your content. A fresh start for your day.</p>
            {error && (
              <div className="nw-login-error" role="alert">
                {error}
              </div>
            )}
            <label htmlFor="login-email">Email address</label>
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@nordway.com"
              disabled={busy}
            />
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
            <button type="submit" disabled={busy}>
              {busy ? "Signing in…" : "Sign in to Studio"}
            </button>
            <small>Need access? Ask your website administrator.</small>
          </form>
          <a href={import.meta.env.VITE_WEBSITE_URL || "http://localhost:3000"}>
            Visit the Nordway website <Icon name="external" size={14} />
          </a>
        </section>
      </main>
    );
  return (
    <AuthContext.Provider value={{ user, logout }}>
      <Studio />
    </AuthContext.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  <RouterProvider
    router={createBrowserRouter([{ path: "*", element: <App /> }])}
  />,
);
