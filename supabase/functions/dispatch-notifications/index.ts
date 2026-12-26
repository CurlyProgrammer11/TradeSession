// dispatch-notifications — Phase 3B.1 secure placeholder.
// Future work: create in-dashboard notifications and deliver Web Push using
// VAPID keys (server-only). No push calls, provider calls, or DB writes occur yet.

import {
  createPlaceholderHandler,
  withServiceSecretAuth,
} from '../_shared/security.ts';

export default {
  fetch: withServiceSecretAuth(createPlaceholderHandler('dispatch-notifications')),
};
