-- TradeSession Global News Intelligence - RLS re-assertion / defense in depth (Phase 1 / Phase 3A.1)
-- Primary activation now happens transactionally immediately after each create table in
-- 20260408000100_initial_news_intelligence_schema.sql (no unsecured interval).
-- This migration idempotently re-asserts the same protections and preserves migration ordering.
-- Security model (current phase, no end-user auth yet):
-- - RLS ENABLED on all application tables.
-- - NO anon/authenticated browser policies are created.
-- - No unrestricted read/write access for public roles.
-- - Server-side ingestion/analysis/dispatch should use Supabase secret/service role (Edge Functions),
--   which bypasses RLS for backend jobs. Secret/service-role keys MUST remain server-only.
-- - When user auth is introduced later, add explicit, minimal policies (e.g. users can read/update
--   only their own notifications/subscriptions) in a new migration.

begin;

alter table public.news_sources enable row level security;
alter table public.news_articles enable row level security;
alter table public.news_events enable row level security;
alter table public.news_event_articles enable row level security;
alter table public.news_asset_impacts enable row level security;
alter table public.news_analyses enable row level security;
alter table public.news_analysis_articles enable row level security;
alter table public.trade_suggestions enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;

-- Defense-in-depth hardening: ensure no direct privileges for anon/authenticated roles.
-- (Already applied transactionally in migration 100; RLS + privilege revocation are both active.)
revoke all on table public.news_sources from anon, authenticated;
revoke all on table public.news_articles from anon, authenticated;
revoke all on table public.news_events from anon, authenticated;
revoke all on table public.news_event_articles from anon, authenticated;
revoke all on table public.news_asset_impacts from anon, authenticated;
revoke all on table public.news_analyses from anon, authenticated;
revoke all on table public.news_analysis_articles from anon, authenticated;
revoke all on table public.trade_suggestions from anon, authenticated;
revoke all on table public.notifications from anon, authenticated;
revoke all on table public.push_subscriptions from anon, authenticated;

-- No policies created intentionally.
-- This means anon/authenticated clients have no RLS-permitted access.

commit;
