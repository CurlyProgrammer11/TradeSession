// collect-news — Phase 3B.1 secure placeholder.
// Future work: scheduled news ingestion via Supabase Cron (server-to-server only).
// No provider calls, OpenAI calls, or database writes occur here yet.

import {
  createPlaceholderHandler,
  withServiceSecretAuth,
} from '../_shared/security.ts';

export default {
  fetch: withServiceSecretAuth(createPlaceholderHandler('collect-news')),
};
