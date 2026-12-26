# TradeSession Backend Setup (Phase 0–3B.1: Supabase Foundation + Secure Functions)

This document covers the **deployed database foundation and secure Edge Function authentication layer** for TradeSession’s Global News Intelligence feature.
The hosted Supabase project already exists (`pzmlhylxczqqxkcmepit`, region `eu-west-1`); do **not** create another project.
The hosted database schema and RLS protections are deployed and verified. Edge Functions now enforce secret-key authentication and return HTTP 501 placeholders; no live provider integrations, OpenAI calls, notification delivery, database writes from functions, or scheduled jobs are enabled yet.

## 1) Architecture (confirmed)
- Frontend: existing Vite + React SPA deployed on Vercel (unchanged).
- Backend/data: Supabase (PostgreSQL + Edge Functions + Cron scheduler).
- **No Vercel API routes** and **no Vercel Cron jobs** for this feature.
- Scheduling target: **Supabase Cron** invoking **Supabase Edge Functions**.
- AI: OpenAI API (server-side only, later phase).
- Notifications: in-dashboard + browser Web Push (VAPID), later phase.
- Feature behavior: **suggestions only** (no auto-trading, no broker integration, no charting).

## 2) Security rules (critical)
- **Never expose secrets to the browser.** Any `VITE_` variable is bundled into frontend code and is public.
- **Never expose Supabase service-role/secret keys** to frontend code.
- Keep these server-only (Supabase Edge Function secrets / local function env): `OPENAI_API_KEY`, `OPENAI_MODEL`, `FINNHUB_API_KEY`, `ALPHAVANTAGE_API_KEY`, `TRADING_ECONOMICS_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and any Supabase service-role/secret key.
- Frontend-safe (public) values only: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable/anon key is still public; RLS must protect data).
- Do **not** store provider/OpenAI secrets in DB rows.
- `.env.example` is tracked (names only). Real `.env*` files are gitignored.

## 3) Environment variable setup

### Frontend (Vite / browser-exposed)
Configure in Vercel Project Settings (or local `.env.local` for frontend dev):
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

> These are intentionally `VITE_` prefixed because the browser client needs them. They are **not secrets** in the same way as service keys, but they are public. Use your Supabase project's publishable (anon) key value here; never use a service-role/secret key in frontend env.

### Server-only (Supabase Edge Function secrets)
Configure via Supabase CLI / Dashboard as function secrets (names from `.env.example`):
- `OPENAI_API_KEY`
- `OPENAI_MODEL`
- `FINNHUB_API_KEY`
- `ALPHAVANTAGE_API_KEY`
- `TRADING_ECONOMICS_API_KEY`
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT`

Also keep Supabase service-role/secret keys server-only (managed by Supabase; do not place in frontend env).

### Local vs production
- **Local frontend**: copy `.env.example` to `.env.local` (do not commit) and set only `VITE_*` values needed for local UI work.
- **Local Supabase functions**: use Supabase local secrets/env for function runtime (do not use `VITE_` prefix for server secrets).
- **Production frontend (Vercel)**: set `VITE_*` in Vercel environment variables.
- **Production backend (Supabase)**: set server-only secrets in Supabase Edge Function secrets.
- **Do not** put server secrets in Vercel frontend env vars unless a server-side Vercel runtime is intentionally introduced later (not planned).

## 4) Link the existing Supabase project
The hosted project **already exists** (`pzmlhylxczqqxkcmepit`, `eu-west-1`). Do not create a new one.
1. Install Supabase CLI (if not already installed) and authenticate: `supabase login`.
2. Link this repo to the existing project from the repo root:
   - `supabase link --project-ref pzmlhylxczqqxkcmepit`
3. Before applying migrations, verify the hosted database has **no pre-existing** copies of the 10 application tables.
4. (Optional local stack) Start local Supabase: `supabase start`.

## 5) Apply SQL migrations
Migrations are version-controlled in `supabase/migrations/`.

- Local (recommended for validation): `supabase db reset` (recreates local DB and applies migrations) or `supabase migration up`.
- Remote (after linking): `supabase db push` (applies local migrations to the linked project).
- Verify migration list/status: `supabase migration list`.

### Phase 1 / 3A.3 migration files (apply in this exact order)
- `20260408000100_initial_news_intelligence_schema.sql` — tables/indexes/constraints/triggers for news ingestion, AI analyses, trade suggestions, notifications, and push subscriptions. **RLS is enabled and anon/authenticated privileges are revoked immediately after each `create table` inside the same `begin; ... commit;` transaction**, so there is no unsecured interval. All 8 triggers use `drop trigger if exists` before `create trigger` for safe manual reruns. `news_articles.canonical_article_id` uses `on delete restrict`.
- `20260408000110_enable_rls_and_policies.sql` — idempotent defense-in-depth re-assertion of `enable row level security` + `revoke all ... from anon, authenticated` on all 10 app tables; intentionally creates no public policies and preserves migration ordering.

## 6) Database schema (Phase 1 foundation)
Tables created:
- `news_sources` — provider/publisher metadata (interchangeable providers; no secrets).
- `news_articles` — headline/url/publisher/provider IDs, `published_at`, `first_seen_at`, `processed_at`, fingerprint, metadata, duplicate linkage. **No full copyrighted article bodies stored.**
- `news_events` — underlying event grouping; supports multiple articles per event via `news_event_articles`.
- `news_asset_impacts` — maps event/article to affected asset (Forex/Gold/Indices/Cryptocurrency), instrument, direction, explanation.
- `news_analyses` — AI interpretation record (server-generated later): supporting/opposing evidence, freshness, analysis confidence (not profit probability), risk warnings.
- `trade_suggestions` — `BUY | SELL | WAIT | NO_CLEAR_OPPORTUNITY`, trading style (Scalping/Day Trading), rationale, supporting refs, risks, technical confirmation requirements, expiry. **No fabricated entry/SL/TP prices.**
- `notifications` — in-dashboard notification records (read/delivery status).
- `push_subscriptions` — Web Push subscription storage (endpoint/keys/subscription JSON) for future server-only use.

### Final article deduplication strategy (Phase 3A.3)
**Unique indexes (all in `20260408000100_initial_news_intelligence_schema.sql`):**
- `news_articles_provider_article_uidx`: `unique (provider, provider_article_id) where provider_article_id is not null`
- `news_articles_provider_source_url_uidx`: `unique (provider, source_url)` (non-partial)
- `news_articles_canonical_fingerprint_uidx`: `unique (content_fingerprint) where is_duplicate = false`
- Non-unique lookup indexes on `source_url` and `content_fingerprint`; `news_articles_duplicate_consistency` CHECK enforces `is_duplicate = false ⇔ canonical_article_id is null` (and `<> id`).

**Idempotent ingestion (to be implemented in Phase 3B, not in this phase):**
1. **Provider-native ID present** (`provider_article_id IS NOT NULL`): insert with `ON CONFLICT (provider, provider_article_id) WHERE provider_article_id IS NOT NULL DO NOTHING`. This matches the partial index predicate exactly. Never use this target when `provider_article_id IS NULL` — PostgreSQL raises `42P10` (no matching unique constraint).
2. **Provider-native ID NULL**: insert with `ON CONFLICT (provider, source_url) DO NOTHING`, matching `news_articles_provider_source_url_uidx`. On conflict, SELECT the existing row (idempotent no-op).
3. **Canonical fingerprint pre-check (required before inserting `is_duplicate = false`):** `ON CONFLICT (provider, source_url)` does **not** cover `news_articles_canonical_fingerprint_uidx`. Before creating a canonical row, SELECT an existing canonical by `content_fingerprint` (`where is_duplicate = false`). If found (or if the same URL belongs to a canonical), insert this provider’s row with `is_duplicate = true`, `canonical_article_id = existing.id`, and `duplicate_reason = 'fingerprint_match'` / `'same_url'`. Otherwise insert as canonical (`is_duplicate = false`, `canonical_article_id = null`).
4. **Concurrent ingestion / PostgreSQL `23505`:** inspect the violated constraint/index name. `news_articles_canonical_fingerprint_uidx` ⇒ another writer won canonical creation: re-SELECT canonical by `content_fingerprint` and retry the insert as `is_duplicate = true` with `canonical_article_id`. `news_articles_provider_source_url_uidx` or `news_articles_provider_article_uidx` ⇒ already ingested: SELECT existing row and stop.
5. **Invariant:** never insert two `is_duplicate = false` rows with the same `content_fingerprint`; the partial unique index enforces this even under concurrency. Every provider keeps its own row (`provider`, `provider_article_id`, `source_url`, `raw_payload`, `metadata`, `first_seen_at`), preserving provenance and duplicate relationships.

**Trade-offs:** preserves source provenance and duplicate tracking across providers; requires stable fingerprint normalization/versioning (fingerprint algorithm changes need versioning, and hash collisions would block a second canonical row).

### Canonical article deletion restrictions (Phase 3A.3)
- `news_articles.canonical_article_id` uses `ON DELETE RESTRICT`. Deleting a canonical article while duplicate rows reference it is **blocked** by PostgreSQL (`23503`), preventing silent duplicate deletion or `SET NULL` violating `news_articles_duplicate_consistency`.
- **Explicit cleanup process:** first delete duplicate rows referencing the canonical (or repoint them to another valid non-duplicate canonical with the same fingerprint), then delete the canonical row. This preserves duplicate provenance and frees the `content_fingerprint` slot in `news_articles_canonical_fingerprint_uidx` only after a clean removal.
- Rationale vs alternatives: `ON DELETE CASCADE` would silently erase duplicate provenance and downstream evidence; `SET NULL` with a demote trigger would risk promoting multiple duplicates to canonical with the same fingerprint (`23505`) and adds trigger complexity.

## 7) RLS / access model (Phase 1 / 3A.3)
- RLS is enabled on all application tables **transactionally immediately after each `create table`** in `20260408000100_initial_news_intelligence_schema.sql`; `20260408000110_enable_rls_and_policies.sql` re-asserts it idempotently.
- **No unrestricted anon read/write policies** are created.
- `anon` and `authenticated` table privileges are revoked both immediately after table creation and in the re-assertion migration.
- Intended model now: **server-side only** access for ingestion/analysis/dispatch using Supabase secret/service-role keys (Edge Functions). These bypass RLS and must remain server-only.
- Before user-facing reads/writes are enabled, add explicit minimal RLS policies in a new migration (e.g., user can read/update only own notifications/subscriptions after auth exists).

### Notifications and push subscriptions — future access model
- **Server-side notification processing** (`dispatch-notifications`) creates `notifications` rows and sends Web Push using server-only credentials; the browser does not get direct table access in this phase.
- **Browser subscription management** (registering/updating `push_subscriptions`) stays separate and is deferred until authentication and user-ownership rules are defined.
- When auth is introduced, add `user_id → auth.users` FKs and narrowly scoped RLS policies bound to `auth.uid() = user_id` (e.g., select/update `is_read` on own notifications; insert/update/delete own push subscriptions), with least-privilege grants.
- **No public access policies** and **no `anon`/`authenticated` grants** are created now. Do not grant browser access before ownership rules and auth are in place.

## 8) Edge Functions (Phase 3B.1 security foundation / Phase 3B.2 ingestion)
Created under `supabase/functions/`:
- `collect-news` — server-side Finnhub Market News ingestion (Phase 3B.2), using `ctx.supabaseAdmin` inside the authenticated handler only.
- `analyze-news` — future server-side OpenAI analysis. Authenticated 501 placeholder.
- `dispatch-notifications` — future in-app/Web Push dispatch. Authenticated 501 placeholder.
- `_shared/security.ts` — shared `withSupabase` authentication wrapper, request validation, JSON error responses.
- `_shared/request-validation.ts` — Web-standard POST/64 KiB/content-type/UTF-8/JSON validation (unit-testable without Deno).
- `_shared/providers/finnhub.ts` — Finnhub adapter (`GET /api/v1/news`, `X-Finnhub-Token` header).
- `_shared/article-normalization.ts`, `_shared/news-ingestion.ts`, `_shared/collection-service.ts`, `_shared/news-types.ts` — normalization, duplicate-safe DB integration, and collection orchestration.
- `_shared/env.ts` — server-side env name documentation/types only.

No OpenAI calls, no provider calls in `analyze-news`/`dispatch-notifications`, no push delivery, and no fake analysis outputs are implemented. No public health endpoint exposes environment or database information.

### How server-to-server authentication works (Phase 3B.1)
- Each function uses the official `npm:@supabase/server@1` wrapper: `withSupabase({ auth: 'secret', cors: 'disabled', errors: { detailed: false } }, handler)` in `_shared/security.ts`.
- `auth: 'secret'` validates the project’s **`default` secret key** on the `apikey` header using timing-safe comparison. Publishable keys (`sb_publishable_...`), arbitrary keys, invalid keys, and legacy `eyJ...` anon/service-role JWTs are rejected with **401** (`{ code, message }`, no `hint`/`details` and no secret material).
- The Supabase Platform / CLI automatically injects `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS`, and `SUPABASE_SECRET_KEYS` into the function runtime. Function code never reads, prints, or hardcodes secret key values; no secret key is stored in `.env.local`, `.env.example`, or frontend code.
- `ctx.supabase` / `ctx.supabaseAdmin` are unused in the 501 placeholders (`analyze-news`, `dispatch-notifications`). `collect-news` uses `ctx.supabaseAdmin` strictly inside the authenticated handler for `public.news_articles` reads/inserts; every query must stay scoped because this client bypasses RLS.

### Why `verify_jwt = false` is used
- The platform-level `verify_jwt` check expects a user JWT on `Authorization`. Cron jobs and other server-to-server callers send a secret API key on `apikey` and no user JWT, so `verify_jwt = false` is required to let those requests reach the function.
- **`verify_jwt = false` is NOT authentication.** The `withSupabase({ auth: 'secret' }, handler)` gate in `_shared/security.ts` is the sole authorization control. No other function has its security settings weakened.

### Why these functions must not be called from the browser
- They require the `default` secret key, which is strictly server-side; putting it in `VITE_*` or React code would expose full admin access to every visitor.
- `cors: 'disabled'` adds no `Access-Control-Allow-Origin` wildcard headers, so arbitrary browser origins cannot invoke and read these privileged endpoints.
- Browser-facing features must instead go through authenticated user endpoints with `auth: 'user'` and `auth.uid()`-scoped RLS policies in a later phase.

### Future scheduled job invocation
- Supabase Cron (`pg_cron` + `pg_net`, or scheduled Edge Function invocation) will call the function URL with `POST`, `apikey: <project default secret key>` supplied from server-only Supabase secrets, and optionally a small JSON body.
- Requests must stay within the 64 KiB body limit and use `application/json` when a body is present. Cron calls must originate from server-side Supabase infrastructure, never from Vercel frontend code or the React SPA.

### Current HTTP responses (after authentication gate)
- **401 Unauthorized** — missing, invalid, publishable, or legacy key (`@supabase/server` response, trimmed to `{ code, message }`).
- **405 Method Not Allowed** — any method other than `POST` (`Allow: POST`).
- **413 Payload Too Large** — body over 64 KiB (`Content-Length` or streamed).
- **415 Unsupported Media Type** — non-empty body with non-`application/json` content type.
- **400 Bad Request** — `INVALID_CONTENT_LENGTH`, `BODY_READ_FAILED`, invalid UTF-8, malformed JSON, or non-object JSON payload.
- **501 Not Implemented** — authenticated, valid `POST` (including empty body) to `analyze-news` or `dispatch-notifications`; safe JSON body with `code: 'NOT_IMPLEMENTED'`, `status`, and `function` name only.
- **200 / 429 / 502 / 503** — authenticated `POST` to `collect-news`; returns a structured ingestion summary (see below). Invalid body options return **400** `INVALID_OPTIONS`.

### `collect-news` ingestion contract (Phase 3B.2 / 3B.2.1 hardening)
- Server-only runtime secret: `FINNHUB_API_KEY` (set as a Supabase Edge Function secret; name-only empty placeholder in `.env.example`, never a real value there, and never in `VITE_*`, frontend, or logs). Missing key returns `503` `configuration_error` / `PROVIDER_NOT_CONFIGURED`.
- Verified provider docs: `https://finnhub.io/docs/api/market-news`, `https://finnhub.io/docs/api/authentication`, and `https://finnhub.io/static/swagger.json` (`MarketNews` schema). Endpoint: `GET https://finnhub.io/api/v1/news?category=...&minId=...` with `X-Finnhub-Token` header (never in URL).
- Optional JSON body: `{ "provider": "finnhub", "category": "general"|"forex"|"crypto"|"merger", "minId": <non-negative integer>, "maxArticles": 1..100 }`. Empty body defaults to `category: 'general'`, `maxArticles: 100`.
- Provider response is bounded to **2 MiB** via `Content-Length` check and cumulative stream read with reader cancellation (`PROVIDER_RESPONSE_TOO_LARGE`), with a 10s timeout (`PROVIDER_TIMEOUT`). HTTP 429 returns `429` / `PROVIDER_RATE_LIMITED` with a bounded `retry-after` header when parseable; other provider errors return `502` with stable codes only (`PROVIDER_AUTH_ERROR`, `PROVIDER_UNAVAILABLE`, `PROVIDER_HTTP_ERROR`, `PROVIDER_NETWORK_ERROR`, `PROVIDER_BODY_READ_FAILED`, `PROVIDER_INVALID_JSON`, `PROVIDER_INVALID_RESPONSE`). No provider response body or credential is echoed.
- Normalizes headline, `http(s)` URL (canonicalized for dedupe with tracking params stripped and query sorted), summary, publisher (`source`), author, UNIX-seconds `datetime` → `published_at`, `image`, `related` symbols, SHA-256 URL fingerprint, and raw provider metadata. Malformed articles are skipped safely and counted in `invalidArticlesSkipped`.
- Dedupe uses existing `news_articles` uniqueness indexes (`provider_article_uidx`, `provider_source_url_uidx`, `canonical_fingerprint_uidx`), batched pre-checks, and per-row `23505` conflict handling with canonical lookup/retry. Only recognized dedupe constraints count as duplicates; unknown `23505` constraints fail with `DB_UNIQUE_CONFLICT`. Mixed-provider batches are rejected with `MIXED_PROVIDER_BATCH`. `first_seen_at` and `processed_at` share the same retrieved timestamp. No schema or constraint changes.
- Summary fields: `status`, `provider`, `articlesFetched`, `articlesInserted`, `duplicatesSkipped`, `invalidArticlesSkipped`, `failedOperations`, `collectedAt`, `errors` (safe codes only).
- Unit tests: `node --test tests/newsIngestion.test.ts` (no Docker or Supabase runtime required).

## 9) Future scheduled news ingestion (design target)
- Supabase Cron triggers `collect-news` Edge Function on a schedule (still pending; no Cron configured yet).
- Ingestor uses the modular adapter interface (`NewsProviderAdapter`); Finnhub is implemented, Alpha Vantage/Trading Economics are future adapters.
- Normalize + dedupe using URL/provider ID/fingerprint; record `published_at`, `processed_at`.
- Store source metadata/links; do not treat old articles as breaking news.
- Trigger analysis/notification pipelines server-side only after their own phases.
- **Do not claim real-time or scalp-ready performance until source latency is tested.**

## 10) Local development workflow
- Frontend (existing): `npm run dev` (Vite). No Vercel API routes.
- Type/lint/build checks: `npx tsc --noEmit -p tsconfig.app.json`, `npm run lint`, `npm run build`.
- Supabase local (when needed): `supabase start`, `supabase functions serve` (for local function testing), `supabase db reset`.
- Keep Vite frontend and Supabase backend workflows separate; frontend must not contain server secrets.

### Integrity items deferred (Phase 3B+)
- **Canonical target validation:** PostgreSQL foreign keys cannot reference a partial unique index (`where is_duplicate = false`), so `canonical_article_id` is not DB-enforced to point to a non-duplicate row; ingestion must always point it at a canonical ID (a trigger or denormalized canonical key can be added later if duplicate chains appear).
- **`news_events.primary_article_id` ↔ `news_event_articles`:** enforcing that the primary article is linked to the event requires a circular/deferrable composite FK that complicates event creation and cascading deletes; application-level validation until a tested migration is added.
- **JSONB element validation:** top-level array shape is DB-checked (`news_analyses`, `trade_suggestions`), but element shape and `article_id` references inside JSONB are not FK-validated; normalized join tables (`news_analysis_articles`, `news_event_articles`) remain the source of truth for relational evidence.
- **`news_asset_impacts` dual partial unique indexes:** use the matching `ON CONFLICT` target for event-level vs article-level impacts; adding `event_id` to an existing article-only impact can collide with an existing event-level impact (`23505`) and must be handled explicitly.
- **Auth ownership:** `notifications.user_id` and `push_subscriptions.user_id` gain `auth.users` FKs and `auth.uid()`-scoped RLS policies only when authentication is introduced.

## 11) Remaining Phase 3B / external setup (not performed)
- Deploy `collect-news` and the two 501 placeholders only after local security testing is approved; `analyze-news` and `dispatch-notifications` still return 501.
- Keep provider keys server-side; configure `FINNHUB_API_KEY` as a Supabase Edge Function secret before live collection (not done here).
- Add additional provider adapters (Alpha Vantage/Trading Economics) when needed, following `NewsProviderAdapter`.
- Configure OpenAI API key/model server-side.
- Generate VAPID keys for Web Push (server-side private key) and define auth + `auth.uid()` ownership before browser notification/subscription access.
- Decide and test source freshness/latency before any “real-time/scalp-ready” claim.
- Configure Supabase Cron schedule with server-only credentials after ingestion function is implemented and tested.
