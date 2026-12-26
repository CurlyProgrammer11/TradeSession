/**
 * TradeSession Edge Functions - shared server-to-server security (Phase 3B.1).
 *
 * Uses the official Supabase server wrapper (`npm:@supabase/server@1`) with
 * `auth: 'secret'` so only the project's `default` secret key (sent on the
 * `apikey` header) can reach a handler. The publishable key is never accepted
 * as backend authentication. CORS is disabled: these endpoints are strictly
 * service-to-service and must not be callable from a browser origin.
 *
 * No secret values are read, logged, or returned. Context clients
 * (`ctx.supabase` / `ctx.supabaseAdmin`) are intentionally unused while these
 * functions remain placeholders; future Phase 3B logic must use
 * `ctx.supabaseAdmin` only for privileged database work.
 */
import { withSupabase } from 'npm:@supabase/server@1';

const MAX_BODY_BYTES = 64 * 1024; // 64 KiB
const ALLOWED_METHOD = 'POST';
const JSON_CONTENT_TYPE = 'application/json';

const BASE_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, ...extraHeaders },
  });
}

export function errorResponse(
  code: string,
  message: string,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  return jsonResponse({ code, message }, status, extraHeaders);
}

/** Wraps a handler with the official default-secret-key authentication gate. */
export function withServiceSecretAuth(
  handler: (req: Request) => Promise<Response>,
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

async function readBoundedBody(req: Request): Promise<Uint8Array | null> {
  if (req.body === null) return null;

  const declared = req.headers.get('content-length');
  if (declared !== null) {
    const parsed = Number(declared);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new Error('INVALID_CONTENT_LENGTH');
    }
    if (parsed > MAX_BODY_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error('PAYLOAD_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

/**
 * Validates method, size, content type, and JSON shape, then returns a safe
 * 501 placeholder response. Business logic is added in a later phase.
 */
export function createPlaceholderHandler(
  functionName: string,
): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    if (req.method !== ALLOWED_METHOD) {
      return errorResponse(
        'METHOD_NOT_ALLOWED',
        'Only POST is allowed for this service endpoint.',
        405,
        { allow: ALLOWED_METHOD },
      );
    }

    try {
      const body = await readBoundedBody(req);

      if (body !== null && body.byteLength > 0) {
        const contentType = (req.headers.get('content-type') ?? '')
          .toLowerCase()
          .split(';')[0]
          .trim();
        if (contentType !== JSON_CONTENT_TYPE) {
          return errorResponse(
            'UNSUPPORTED_MEDIA_TYPE',
            'Expected application/json for a non-empty request body.',
            415,
          );
        }

        let text: string;
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(body);
        } catch {
          return errorResponse(
            'INVALID_ENCODING',
            'Request body must be valid UTF-8.',
            400,
          );
        }

        if (text.trim().length > 0) {
          let payload: unknown;
          try {
            payload = JSON.parse(text);
          } catch {
            return errorResponse(
              'INVALID_JSON',
              'Malformed JSON request body.',
              400,
            );
          }
          if (
            payload === null ||
            typeof payload !== 'object' ||
            Array.isArray(payload)
          ) {
            return errorResponse(
              'INVALID_PAYLOAD',
              'JSON request body must be an object.',
              400,
            );
          }
        }
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : 'INVALID_REQUEST';
      if (code === 'PAYLOAD_TOO_LARGE') {
        return errorResponse(
          'PAYLOAD_TOO_LARGE',
          `Request body exceeds ${MAX_BODY_BYTES} bytes.`,
          413,
        );
      }
      return errorResponse(
        'INVALID_CONTENT_LENGTH',
        'Invalid Content-Length header.',
        400,
      );
    }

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
