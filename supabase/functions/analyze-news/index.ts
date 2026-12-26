// analyze-news — Phase 3B.1 secure placeholder.
// Future work: analyze stored news events with OpenAI (server-only) and persist
// evidence-grounded analyses/suggestions. No OpenAI calls or DB writes occur yet.

import {
  createPlaceholderHandler,
  withServiceSecretAuth,
} from '../_shared/security.ts';

export default {
  fetch: withServiceSecretAuth(createPlaceholderHandler('analyze-news')),
};
