/**
 * Supabase Edge Functions shared notes (Phase 1)
 *
 * Server-only env vars to be configured later (NEVER VITE_ / NEVER in frontend):
 * - OPENAI_API_KEY
 * - OPENAI_MODEL
 * - FINNHUB_API_KEY
 * - ALPHAVANTAGE_API_KEY
 * - TRADING_ECONOMICS_API_KEY
 * - VAPID_PUBLIC_KEY
 * - VAPID_PRIVATE_KEY
 * - VAPID_SUBJECT
 *
 * Supabase secret/service-role keys are also server-only and must never be exposed to browser code.
 *
 * Edge Function authorization (Phase 3B.1, implemented in _shared/security.ts):
 * - supabase/config.toml sets verify_jwt = false; that setting does NOT authenticate callers.
 * - Each function uses npm:@supabase/server@1 withSupabase({ auth: 'secret', cors: 'disabled',
 *   errors: { detailed: false } }, handler) to validate the `default` secret key on `apikey`.
 * - Platform-injected SUPABASE_URL / SUPABASE_SECRET_KEYS are used by the wrapper;
 *   never read, log, or hardcode secret key values in function code.
 * - Frontend must only ever use VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
 */

export type NewsIntelligenceEnv = {
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  FINNHUB_API_KEY?: string;
  ALPHAVANTAGE_API_KEY?: string;
  TRADING_ECONOMICS_API_KEY?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
};
