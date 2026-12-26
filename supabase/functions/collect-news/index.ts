// collect-news — Phase 3B.2 server-side news ingestion.
// Authenticated via withSupabase({ auth: 'secret' }); uses ctx.supabaseAdmin
// only inside this privileged server-to-server handler.
/* global Deno */
import {
  errorResponse,
  jsonResponse,
  validateServiceRequest,
  withServiceSecretAuth,
} from '../_shared/security.ts';
import { collectNews, parseCollectionOptions } from '../_shared/collection-service.ts';
import { asNewsDatabase } from '../_shared/news-ingestion.ts';
import { FinnhubNewsAdapter } from '../_shared/providers/finnhub.ts';

const adapter = new FinnhubNewsAdapter();

export default {
  fetch: withServiceSecretAuth(async (req, ctx) => {
    const validation = await validateServiceRequest(req);
    if (!validation.ok) return validation.response;

    const options = parseCollectionOptions(validation.payload, adapter);
    if (!options.ok) {
      return errorResponse(
        'INVALID_OPTIONS',
        'Invalid collection options in request body.',
        400,
      );
    }

    const db = asNewsDatabase(ctx.supabaseAdmin);
    if (db === null) {
      return errorResponse(
        'SERVICE_UNAVAILABLE',
        'Privileged database client is unavailable.',
        503,
      );
    }

    // Server-only provider credential supplied by Supabase runtime; never
    // logged, returned, or forwarded to frontend/bundle code.
    const apiKey = Deno.env.get('FINNHUB_API_KEY');
    const result = await collectNews({
      adapter,
      apiKey,
      db,
      options: options.value,
    });
    return jsonResponse(
      result.summary,
      result.httpStatus,
      result.retryAfterSeconds !== undefined
        ? { 'retry-after': String(result.retryAfterSeconds) }
        : undefined,
    );
  }),
};
