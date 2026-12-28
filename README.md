# Nordway CMS

Nordway's standalone admin and content backend. The running application does not use Strapi or Stripe. React powers the branded Studio; Node's HTTP server and SQLite handle authentication, content, publishing, and media. The original Strapi folder remains untouched as a migration archive and is not needed to run this app.

## Run locally

Requires Node 22.13 or newer. From this directory:

```sh
npm ci
npm run seed
npm run create-admin -- --local
npm run dev
```

- Studio: [localhost:4175](http://localhost:4175)
- API: [localhost:1337/api/health](http://localhost:1337/api/health)
- The existing storefront runs separately from `../omega-nordic-glow` with `npm run dev -- --host 127.0.0.1 --port 3000 --strictPort`.

Local credentials are generated once in [.data/local-login.txt](.data/local-login.txt), with owner-only file permissions. Re-running the account command does not change the password. Credentials, sessions, database files, and uploads are ignored by Git. There is no default production password or public account-registration route.

The initial import contains the website's two products and six articles in Ukrainian and English, including original images and article dates. It adds 16 localized entries and never overwrites an existing page address. These are the existing frontend source records, not an export of any separately hosted Strapi database. No remote database has been read, changed, or deleted.

The storefront is configured to use `VITE_CMS_API_URL=http://localhost:1337/api` and `VITE_CMS_ASSET_URL=http://localhost:1337`. These are public read URLs; no browser API token is used. Content comes from the custom CMS rather than a mock-data or Strapi adapter.

## Client workflows

Studio includes Products, Journal, search, status/category filters, sorting, pagination, guided creation/editing, visual rich text, image uploads, SEO, inline content preview, draft/published states, and confirmation dialogs. Product details include packaging, purchase links, composition, benefits, badges, homepage visibility/order, and related products.

Changing the content language while editing opens the linked translation. When it does not exist, Studio copies the current content into a new unpublished translation for editing. Publishing, unpublishing, and deletion apply only to the selected language. A page address must be unique within its content type and language.

Saving changes to a published entry updates its private draft. The public API keeps serving the previous published snapshot until Publish is confirmed. Requests for public drafts are ignored. Publishing validates required text, uploaded images, product packaging, ingredients, and links on the server. Optimistic concurrency checks reject stale updates. Delete is permanent and requires an administrator; images remain in storage.

Uploads accept one JPG, PNG, or WebP up to 10 MB. Server checks file signatures as well as MIME types and uses generated filenames. Text formatting is rendered as safe React elements, without executing authored HTML. Preview displays the content in Nordway's visual direction, rather than an iframe of the exact deployed page.

## Storage and authentication

`.data/nordway.sqlite` holds users, hashed sessions, localized content snapshots, media metadata, and an audit trail. Images live in `.data/uploads`. Passwords use scrypt and random salts; session cookies are HttpOnly and SameSite Strict, with eight-hour expiry. Production cookies are Secure. Login attempts are rate-limited and writes require a recognized origin. Credentials are never included in frontend bundles.

```sh
npm run backup
```

This creates a consistent database snapshot plus media copy in `.data/backups/<timestamp>`. Back up that directory to your normal protected backup storage. SQLite is appropriate for this single-host CMS; use one application instance with persistent local storage. A future multi-instance deployment needs a shared database/storage adapter rather than independent SQLite files.

## Production

```sh
npm ci
npm run build
npm start
```

The backend serves the built Studio and API together on port 1337. Set `NODE_ENV=production`, `ADMIN_ORIGIN` to the real HTTPS Studio origin, `FRONTEND_ORIGIN` to the website origin, and `CMS_DATA_DIR` to a persistent writable volume. Run behind HTTPS. Set environment variables in the process manager or shell; the server does not implicitly load `.env` files.

Create an account by passing `CMS_ADMIN_EMAIL` and a strong `CMS_ADMIN_PASSWORD` through the environment to `npm run create-admin`. The command only creates missing accounts and does not reset passwords. Keep `.data` private and out of static hosting. The generated local login file is for local development.

The legacy `nordway-strapi` directory is retained solely to preserve its source, schemas, configuration, and migration context. Do not start or deploy it as part of the new stack. If a hosted Strapi installation contains additional drafts, accounts, relations, or media, export and reconcile those records before decommissioning that installation. Local accounts are new; Strapi passwords and sessions have not been reused.

## Verification

```sh
npm test
npm run build
node scripts/smoke-local.mjs
```

Integration tests use a disposable database and real local HTTP requests. They cover authentication/session cookies, forbidden cross-origin writes, draft privacy, validation, multipart uploads, rejection of fake image files, publication snapshots, stale writes, duplicate slugs, linked translations, unpublishing, persistence, deletion, and logout. The local smoke check reads the generated local credentials without printing them, signs in, checks both content languages and images, verifies storefront routes, then signs out.

Both the API and the Studio are live local services; no test-only data adapter is used.
