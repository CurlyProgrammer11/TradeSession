/**
 * TradeSession Edge Functions - shared server-to-server security (Phase 3B.1).
 *
 * Uses the official Supabase server wrapper (`npm:@supabase/server@1`) with
 * `auth: 'secret'` so only the project's `default` secret key (sent on the
 * `apikey` header) can reach a handler. The publishable key is never accepted
 * as backend authentication. CORS is disabled: these endpoints are strictly
 * service-to-service and must not be callable from a browser origin.
 *
 * No secret values are read, logged, or returned. Phase 3B.2+ handlers use
 * `ctx.supabaseAdmin` only for privileged server-side database work.
 */
import { withSupabase } from 'npm:@supabase/server@1';
import {
  errorResponse,
  jsonResponse,
  validateServiceRequest,
} from './request-validation.ts';

export { errorResponse, jsonResponse, validateServiceRequest };

export type AuthenticatedContext = { supabaseAdmin: unknown };

/** Wraps a handler with the official default-secret-key authentication gate. */
export function withServiceSecretAuth(
  handler: (req: Request, ctx: AuthenticatedContext) => Promise<Response>,
) {
  return withSupabase(
    {
      auth: 'secret',
      cors: 'disabled',
      errors: { detailed: false },
    },
    handler,
  );
}

/**
 * Validates method, size, content type, and JSON shape, then returns a safe
 * 501 placeholder response. Business logic is added in a later phase.
 */
export function createPlaceholderHandler(
  functionName: string,
): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const validation = await validateServiceRequest(req);
    if (!validation.ok) return validation.response;

    return jsonResponse(
      {
        code: 'NOT_IMPLEMENTED',
        status: 'not_implemented',
        function: functionName,
        message:
          'Authenticated service request received; business logic is not implemented yet.',
      },
      501,
    );
  };
}
