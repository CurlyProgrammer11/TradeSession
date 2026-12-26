-- TradeSession Global News Intelligence - Initial schema (Phase 1 / Phase 3A.3 final remediation)
-- IMPORTANT:
-- - RLS is enabled and anon/authenticated privileges are revoked IMMEDIATELY after each
--   create table in this same transaction, eliminating any unsecured interval.
-- - No unrestricted anonymous read/write policies are created.
-- - 20260408000110_enable_rls_and_policies.sql re-asserts these protections idempotently.
-- - All triggers use DROP TRIGGER IF EXISTS before CREATE TRIGGER for safe manual reruns.
-- - news_articles.canonical_article_id uses ON DELETE RESTRICT: a canonical article cannot be
--   deleted while duplicate rows reference it (explicit duplicate cleanup is required first).
-- - Ingestion/analysis/dispatch should use server-side access (Supabase secret/service role / Edge Functions).
-- - Do NOT store provider secrets or OpenAI secrets in DB rows.

begin;

-- Extensions
create extension if not exists pgcrypto;

-- Shared updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- =========================
-- news_sources
-- =========================
create table if not exists public.news_sources (
  id uuid primary key default gen_random_uuid(),
  provider text not null,                       -- e.g. finnhub, alphavantage, tradingeconomics
  publisher text,                               -- publisher/source name from provider
  source_type text not null default 'news',     -- news | economic_calendar | press_release | other
  website_url text,
  license_notes text,                           -- attribution/storage/licensing notes
  attribution_text text,
  is_active boolean not null default true,
  config jsonb not null default '{}'::jsonb,    -- non-secret provider config/metadata
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint news_sources_provider_not_blank check (length(trim(provider)) > 0),
  constraint news_sources_source_type_not_blank check (length(trim(source_type)) > 0),
  constraint news_sources_source_type_check check (
    source_type in ('news', 'economic_calendar', 'press_release', 'other')
  ),
  constraint news_sources_provider_publisher_unique unique (provider, publisher)
);

-- Transactional security activation (immediately after table creation).
alter table public.news_sources enable row level security;
revoke all on table public.news_sources from anon, authenticated;

-- Prevent duplicate sources when publisher is NULL (SQL UNIQUE treats NULLs as distinct).
-- The (provider, publisher) unique constraint also serves provider-only lookups.
create unique index if not exists news_sources_provider_null_publisher_uidx
  on public.news_sources (provider)
  where publisher is null;

create index if not exists news_sources_active_idx on public.news_sources (is_active);

drop trigger if exists trg_news_sources_set_updated_at on public.news_sources;
create trigger trg_news_sources_set_updated_at
before update on public.news_sources
for each row execute function public.set_updated_at();

-- =========================
-- news_articles
-- =========================
create table if not exists public.news_articles (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.news_sources(id) on delete set null,
  provider text not null,                       -- denormalized for query/filter convenience
  publisher text,
  provider_article_id text,                     -- provider-native ID when available
  source_url text not null,                     -- original article URL
  headline text not null,
  summary text,                                 -- short provider summary/snippet if allowed
  language text,
  published_at timestamptz,                     -- provider/publisher publication time
  first_seen_at timestamptz not null default now(), -- first detected by our system
  processed_at timestamptz,                     -- when normalized/processed by pipeline
  content_fingerprint text not null,            -- normalized hash/fingerprint for dedupe
  raw_payload jsonb not null default '{}'::jsonb,    -- provider payload/metadata (no secrets)
  metadata jsonb not null default '{}'::jsonb,      -- normalized metadata (symbols, countries, etc.)
  -- ON DELETE RESTRICT: deleting a canonical article while duplicates reference it is blocked.
  -- Explicit cleanup first: delete/repoint duplicate rows, then delete the canonical row.
  -- This preserves duplicate provenance and avoids SET NULL violating duplicate_consistency.
  canonical_article_id uuid references public.news_articles(id) on delete restrict,
  duplicate_reason text,                        -- e.g. same_url, fingerprint_match, syndicated_copy
  is_duplicate boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint news_articles_provider_not_blank check (length(trim(provider)) > 0),
  constraint news_articles_headline_not_blank check (length(trim(headline)) > 0),
  constraint news_articles_source_url_not_blank check (length(trim(source_url)) > 0),
  constraint news_articles_fingerprint_not_blank check (length(trim(content_fingerprint)) > 0),
  constraint news_articles_duplicate_consistency check (
    (is_duplicate = false and canonical_article_id is null)
    or
    (is_duplicate = true and canonical_article_id is not null and canonical_article_id <> id)
  )
);

-- Transactional security activation (immediately after table creation).
alter table public.news_articles enable row level security;
revoke all on table public.news_articles from anon, authenticated;

-- Provider-native ID dedupe: ON CONFLICT (provider, provider_article_id)
-- WHERE provider_article_id IS NOT NULL DO NOTHING. Only use this target when
-- provider_article_id IS NOT NULL (otherwise PostgreSQL reports 42P10).
create unique index if not exists news_articles_provider_article_uidx
  on public.news_articles (provider, provider_article_id)
  where provider_article_id is not null;

-- Per-provider URL uniqueness: use ON CONFLICT (provider, source_url) DO NOTHING
-- for re-ingestion, including when provider_article_id IS NULL. Allows multiple
-- providers to store separate provenance rows for the same URL.
create unique index if not exists news_articles_provider_source_url_uidx
  on public.news_articles (provider, source_url);

-- Non-unique lookup index on URL for cross-provider dedupe/reconciliation.
create index if not exists news_articles_source_url_idx
  on public.news_articles (source_url);

-- At most one canonical (non-duplicate) article per normalized content fingerprint.
-- ON CONFLICT (provider, source_url) does NOT cover this partial index: ingestion must
-- pre-check canonical by content_fingerprint before inserting a canonical row, and handle
-- 23505 on this index as a concurrent-ingestion race (retry as is_duplicate = true).
create unique index if not exists news_articles_canonical_fingerprint_uidx
  on public.news_articles (content_fingerprint)
  where is_duplicate = false;

create index if not exists news_articles_published_at_idx on public.news_articles (published_at desc);
create index if not exists news_articles_first_seen_at_idx on public.news_articles (first_seen_at desc);
create index if not exists news_articles_processed_at_idx on public.news_articles (processed_at desc);
create index if not exists news_articles_fingerprint_idx on public.news_articles (content_fingerprint);
create index if not exists news_articles_canonical_idx on public.news_articles (canonical_article_id);
create index if not exists news_articles_is_duplicate_idx on public.news_articles (is_duplicate);

drop trigger if exists trg_news_articles_set_updated_at on public.news_articles;
create trigger trg_news_articles_set_updated_at
before update on public.news_articles
for each row execute function public.set_updated_at();

-- =========================
-- news_events
-- =========================
create table if not exists public.news_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null,                      -- stable dedupe/grouping key
  event_type text not null,                     -- economic | financial | regulatory | geopolitical | other
  title text not null,
  summary text,
  status text not null default 'active',        -- active | updated | resolved | ignored
  first_published_at timestamptz,
  last_published_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary_article_id uuid references public.news_articles(id) on delete set null,
  confidence_context jsonb not null default '{}'::jsonb, -- freshness/conflict metadata (non-secret)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint news_events_event_key_not_blank check (length(trim(event_key)) > 0),
  constraint news_events_event_type_not_blank check (length(trim(event_type)) > 0),
  constraint news_events_title_not_blank check (length(trim(title)) > 0),
  constraint news_events_status_check check (status in ('active', 'updated', 'resolved', 'ignored')),
  constraint news_events_seen_at_order_check check (last_seen_at >= first_seen_at),
  constraint news_events_event_key_unique unique (event_key)
);

-- Transactional security activation (immediately after table creation).
alter table public.news_events enable row level security;
revoke all on table public.news_events from anon, authenticated;

create index if not exists news_events_last_seen_at_idx on public.news_events (last_seen_at desc);
create index if not exists news_events_type_idx on public.news_events (event_type);
create index if not exists news_events_status_idx on public.news_events (status);

drop trigger if exists trg_news_events_set_updated_at on public.news_events;
create trigger trg_news_events_set_updated_at
before update on public.news_events
for each row execute function public.set_updated_at();

-- Link table: one event can have many articles; one article may be linked to one event (initial model)
create table if not exists public.news_event_articles (
  event_id uuid not null references public.news_events(id) on delete cascade,
  article_id uuid not null references public.news_articles(id) on delete cascade,
  relation_type text not null default 'primary', -- primary | follow_up | duplicate_source | related
  linked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (event_id, article_id),
  constraint news_event_articles_relation_not_blank check (length(trim(relation_type)) > 0),
  constraint news_event_articles_relation_check check (
    relation_type in ('primary', 'follow_up', 'duplicate_source', 'related')
  ),
  constraint news_event_articles_article_unique unique (article_id)
);

-- Transactional security activation (immediately after table creation).
alter table public.news_event_articles enable row level security;
revoke all on table public.news_event_articles from anon, authenticated;

-- event_id lookups are covered by the leading column of PK (event_id, article_id).
create index if not exists news_event_articles_linked_at_idx on public.news_event_articles (linked_at desc);

-- =========================
-- news_asset_impacts
-- =========================
create table if not exists public.news_asset_impacts (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references public.news_events(id) on delete cascade,
  article_id uuid references public.news_articles(id) on delete cascade,
  asset_class text not null,                    -- Forex | Gold | Indices | Cryptocurrency
  instrument text not null,                     -- e.g. EUR/USD, XAU/USD, NAS100, BTC/USD
  direction text not null,                      -- bullish | bearish | mixed | neutral | unclear
  impact_strength text,                         -- low | medium | high | unknown
  confidence_note text,                         -- qualitative confidence (not profit probability)
  explanation text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint news_asset_impacts_target_check check (event_id is not null or article_id is not null),
  constraint news_asset_impacts_asset_class_check check (asset_class in ('Forex', 'Gold', 'Indices', 'Cryptocurrency')),
  constraint news_asset_impacts_direction_check check (direction in ('bullish', 'bearish', 'mixed', 'neutral', 'unclear')),
  constraint news_asset_impacts_strength_check check (
    impact_strength is null or impact_strength in ('low', 'medium', 'high', 'unknown')
  ),
  constraint news_asset_impacts_instrument_not_blank check (length(trim(instrument)) > 0)
);

-- Transactional security activation (immediately after table creation).
alter table public.news_asset_impacts enable row level security;
revoke all on table public.news_asset_impacts from anon, authenticated;

-- Idempotency: prevent duplicate impact rows on repeated analysis of the same target/asset.
create unique index if not exists news_asset_impacts_event_asset_instrument_uidx
  on public.news_asset_impacts (event_id, asset_class, instrument)
  where event_id is not null;

create unique index if not exists news_asset_impacts_article_asset_instrument_uidx
  on public.news_asset_impacts (article_id, asset_class, instrument)
  where article_id is not null;

create index if not exists news_asset_impacts_event_idx on public.news_asset_impacts (event_id);
create index if not exists news_asset_impacts_article_idx on public.news_asset_impacts (article_id);
create index if not exists news_asset_impacts_asset_class_idx on public.news_asset_impacts (asset_class);
create index if not exists news_asset_impacts_instrument_idx on public.news_asset_impacts (instrument);

drop trigger if exists trg_news_asset_impacts_set_updated_at on public.news_asset_impacts;
create trigger trg_news_asset_impacts_set_updated_at
before update on public.news_asset_impacts
for each row execute function public.set_updated_at();

-- =========================
-- news_analyses
-- =========================
create table if not exists public.news_analyses (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.news_events(id) on delete cascade,
  model_provider text not null default 'openai',
  model_name text not null,
  prompt_version text,
  analysis_status text not null default 'completed', -- pending | completed | failed | skipped
  summary text,
  interpretation text not null,
  supporting_evidence jsonb not null default '[]'::jsonb, -- [{article_id, claim, quote_or_note, url}]
  opposing_evidence jsonb not null default '[]'::jsonb,
  uncertainty_notes text,
  event_freshness text,                           -- e.g. breaking | recent | stale | unknown
  analysis_confidence text,                       -- qualitative confidence in analysis quality (NOT profit probability)
  risk_warnings jsonb not null default '[]'::jsonb,
  market_alignment text not null default 'unknown', -- aligned | conflicting | mixed | unknown
  source_latency_ms integer,
  analyzed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint news_analyses_model_name_not_blank check (length(trim(model_name)) > 0),
  constraint news_analyses_interpretation_not_blank check (length(trim(interpretation)) > 0),
  constraint news_analyses_status_check check (analysis_status in ('pending', 'completed', 'failed', 'skipped')),
  constraint news_analyses_event_freshness_check check (
    event_freshness is null or event_freshness in ('breaking', 'recent', 'stale', 'unknown')
  ),
  constraint news_analyses_confidence_not_blank check (
    analysis_confidence is null or length(trim(analysis_confidence)) > 0
  ),
  constraint news_analyses_market_alignment_check check (market_alignment in ('aligned', 'conflicting', 'mixed', 'unknown')),
  constraint news_analyses_source_latency_check check (source_latency_ms is null or source_latency_ms >= 0),
  constraint news_analyses_evidence_json_check check (
    jsonb_typeof(supporting_evidence) = 'array'
    and jsonb_typeof(opposing_evidence) = 'array'
    and jsonb_typeof(risk_warnings) = 'array'
  ),
  constraint news_analyses_id_event_unique unique (id, event_id)
);

-- Transactional security activation (immediately after table creation).
alter table public.news_analyses enable row level security;
revoke all on table public.news_analyses from anon, authenticated;

create index if not exists news_analyses_event_idx on public.news_analyses (event_id);
create index if not exists news_analyses_analyzed_at_idx on public.news_analyses (analyzed_at desc);
create index if not exists news_analyses_status_idx on public.news_analyses (analysis_status);

drop trigger if exists trg_news_analyses_set_updated_at on public.news_analyses;
create trigger trg_news_analyses_set_updated_at
before update on public.news_analyses
for each row execute function public.set_updated_at();

-- Join table to explicitly link analyses to supporting source articles
create table if not exists public.news_analysis_articles (
  analysis_id uuid not null references public.news_analyses(id) on delete cascade,
  article_id uuid not null references public.news_articles(id) on delete cascade,
  evidence_role text not null default 'supporting', -- supporting | opposing | context
  created_at timestamptz not null default now(),
  primary key (analysis_id, article_id, evidence_role),
  constraint news_analysis_articles_role_check check (evidence_role in ('supporting', 'opposing', 'context'))
);

-- Transactional security activation (immediately after table creation).
alter table public.news_analysis_articles enable row level security;
revoke all on table public.news_analysis_articles from anon, authenticated;

-- analysis_id lookups are covered by the leading column of PK (analysis_id, article_id, evidence_role).
create index if not exists news_analysis_articles_article_idx on public.news_analysis_articles (article_id);

-- =========================
-- trade_suggestions
-- =========================
create table if not exists public.trade_suggestions (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.news_analyses(id) on delete cascade,
  event_id uuid not null references public.news_events(id) on delete cascade,
  asset_class text not null,                    -- Forex | Gold | Indices | Cryptocurrency
  instrument text not null,
  trading_style text not null,                  -- Scalping | Day Trading
  action text not null,                         -- BUY | SELL | WAIT | NO_CLEAR_OPPORTUNITY
  rationale text not null,
  supporting_article_refs jsonb not null default '[]'::jsonb, -- array of article IDs/links/metadata references
  risk_factors jsonb not null default '[]'::jsonb,
  technical_confirmation_required jsonb not null default '[]'::jsonb,
  uncertainty_notes text,
  expires_at timestamptz,
  suggested_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trade_suggestions_asset_class_check check (asset_class in ('Forex', 'Gold', 'Indices', 'Cryptocurrency')),
  constraint trade_suggestions_trading_style_check check (trading_style in ('Scalping', 'Day Trading')),
  constraint trade_suggestions_action_check check (action in ('BUY', 'SELL', 'WAIT', 'NO_CLEAR_OPPORTUNITY')),
  constraint trade_suggestions_instrument_not_blank check (length(trim(instrument)) > 0),
  constraint trade_suggestions_rationale_not_blank check (length(trim(rationale)) > 0),
  constraint trade_suggestions_json_check check (
    jsonb_typeof(supporting_article_refs) = 'array'
    and jsonb_typeof(risk_factors) = 'array'
    and jsonb_typeof(technical_confirmation_required) = 'array'
  ),
  constraint trade_suggestions_analysis_event_fk
    foreign key (analysis_id, event_id)
    references public.news_analyses (id, event_id)
    on delete cascade
);

-- Transactional security activation (immediately after table creation).
alter table public.trade_suggestions enable row level security;
revoke all on table public.trade_suggestions from anon, authenticated;

create index if not exists trade_suggestions_analysis_idx on public.trade_suggestions (analysis_id);
create index if not exists trade_suggestions_event_idx on public.trade_suggestions (event_id);
create index if not exists trade_suggestions_suggested_at_idx on public.trade_suggestions (suggested_at desc);
create index if not exists trade_suggestions_instrument_idx on public.trade_suggestions (instrument);
create index if not exists trade_suggestions_action_idx on public.trade_suggestions (action);
create index if not exists trade_suggestions_style_idx on public.trade_suggestions (trading_style);

drop trigger if exists trg_trade_suggestions_set_updated_at on public.trade_suggestions;
create trigger trg_trade_suggestions_set_updated_at
before update on public.trade_suggestions
for each row execute function public.set_updated_at();

-- =========================
-- notifications (in-app/dashboard)
-- =========================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,                                 -- nullable for future auth; currently server-managed/global model TBD
  event_id uuid references public.news_events(id) on delete set null,
  article_id uuid references public.news_articles(id) on delete set null,
  suggestion_id uuid references public.trade_suggestions(id) on delete set null,
  notification_type text not null,              -- news_event | trade_suggestion | system
  title text not null,
  body text not null,
  severity text not null default 'info',        -- info | important | urgent
  is_read boolean not null default false,
  read_at timestamptz,
  delivery_status text not null default 'pending', -- pending | in_app_created | push_sent | push_failed | skipped
  delivered_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notifications_type_check check (notification_type in ('news_event', 'trade_suggestion', 'system')),
  constraint notifications_severity_check check (severity in ('info', 'important', 'urgent')),
  constraint notifications_delivery_status_check check (delivery_status in ('pending', 'in_app_created', 'push_sent', 'push_failed', 'skipped')),
  constraint notifications_read_consistency check (
    (is_read = false and read_at is null) or (is_read = true and read_at is not null)
  ),
  constraint notifications_delivered_at_consistency check (
    (delivery_status in ('pending', 'skipped') and delivered_at is null)
    or (delivery_status in ('in_app_created', 'push_sent') and delivered_at is not null)
    or delivery_status = 'push_failed'
  )
);

-- Transactional security activation (immediately after table creation).
alter table public.notifications enable row level security;
revoke all on table public.notifications from anon, authenticated;

create index if not exists notifications_created_at_idx on public.notifications (created_at desc);
create index if not exists notifications_user_idx on public.notifications (user_id);
create index if not exists notifications_is_read_idx on public.notifications (is_read);
create index if not exists notifications_event_idx on public.notifications (event_id);
create index if not exists notifications_suggestion_idx on public.notifications (suggestion_id);

drop trigger if exists trg_notifications_set_updated_at on public.notifications;
create trigger trg_notifications_set_updated_at
before update on public.notifications
for each row execute function public.set_updated_at();

-- =========================
-- push_subscriptions (future Web Push)
-- =========================
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,                                 -- nullable until auth is introduced
  endpoint text not null,
  p256dh_key text not null,
  auth_key text not null,
  subscription jsonb not null,                  -- full browser PushSubscription JSON (server-only access)
  user_agent text,
  is_active boolean not null default true,
  permission_state text,                        -- granted | denied | default | unknown
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_endpoint_not_blank check (length(trim(endpoint)) > 0),
  constraint push_subscriptions_p256dh_not_blank check (length(trim(p256dh_key)) > 0),
  constraint push_subscriptions_auth_not_blank check (length(trim(auth_key)) > 0),
  constraint push_subscriptions_endpoint_unique unique (endpoint),
  constraint push_subscriptions_permission_state_check check (
    permission_state is null or permission_state in ('granted', 'denied', 'default', 'unknown')
  )
);

-- Transactional security activation (immediately after table creation).
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from anon, authenticated;

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
create index if not exists push_subscriptions_active_idx on public.push_subscriptions (is_active);
create index if not exists push_subscriptions_last_seen_idx on public.push_subscriptions (last_seen_at desc);

drop trigger if exists trg_push_subscriptions_set_updated_at on public.push_subscriptions;
create trigger trg_push_subscriptions_set_updated_at
before update on public.push_subscriptions
for each row execute function public.set_updated_at();

commit;
