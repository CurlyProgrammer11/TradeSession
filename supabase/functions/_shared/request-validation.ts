/**
 * Shared Web-standard request validation for TradeSession service-to-service
 * Edge Functions. No Deno- or npm-specific imports so this module can be
 * unit-tested with `node --test` without Docker or a Supabase runtime.
 */
export const MAX_BODY_BYTES = 64 * 1024; // 64 KiB
export const ALLOWED_METHOD = 'POST';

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

export type ServiceRequestValidation =
  | { ok: true; payload: Record<string, unknown> | null }
  | { ok: false; response: Response };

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
      let readResult: ReadableStreamReadResult<Uint8Array>;
      try {
        readResult = await reader.read();
      } catch {
        throw new Error('BODY_READ_FAILED');
      }
      if (readResult.done) break;
      const value = readResult.value;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // Cancellation is best-effort; the limit is still enforced.
        }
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
 * Validates method, size, content type, UTF-8, and JSON object shape.
 * Returns a safe JSON error Response on any failure; internal exception
 * details are never exposed.
 */
export async function validateServiceRequest(
  req: Request,
): Promise<ServiceRequestValidation> {
  if (req.method !== ALLOWED_METHOD) {
    return {
      ok: false,
      response: errorResponse(
        'METHOD_NOT_ALLOWED',
        'Only POST is allowed for this service endpoint.',
        405,
        { allow: ALLOWED_METHOD },
      ),
    };
  }

  try {
    const body = await readBoundedBody(req);

    if (body !== null && body.byteLength > 0) {
      const contentType = (req.headers.get('content-type') ?? '')
        .toLowerCase()
        .split(';')[0]
        .trim();
      if (contentType !== JSON_CONTENT_TYPE) {
        return {
          ok: false,
          response: errorResponse(
            'UNSUPPORTED_MEDIA_TYPE',
            'Expected application/json for a non-empty request body.',
            415,
          ),
        };
      }

      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(body);
      } catch {
        return {
          ok: false,
          response: errorResponse(
            'INVALID_ENCODING',
            'Request body must be valid UTF-8.',
            400,
          ),
        };
      }

      if (text.trim().length > 0) {
        let payload: unknown;
        try {
          payload = JSON.parse(text);
        } catch {
          return {
            ok: false,
            response: errorResponse(
              'INVALID_JSON',
              'Malformed JSON request body.',
              400,
            ),
          };
        }
        if (
          payload === null ||
          typeof payload !== 'object' ||
          Array.isArray(payload)
        ) {
          return {
            ok: false,
            response: errorResponse(
              'INVALID_PAYLOAD',
              'JSON request body must be an object.',
              400,
            ),
          };
        }
        return { ok: true, payload: payload as Record<string, unknown> };
      }
    }
  } catch (err) {
    const code = err instanceof Error ? err.message : 'BODY_READ_FAILED';
    if (code === 'PAYLOAD_TOO_LARGE') {
      return {
        ok: false,
        response: errorResponse(
          'PAYLOAD_TOO_LARGE',
          `Request body exceeds ${MAX_BODY_BYTES} bytes.`,
          413,
        ),
      };
    }
    if (code === 'INVALID_CONTENT_LENGTH') {
      return {
        ok: false,
        response: errorResponse(
          'INVALID_CONTENT_LENGTH',
          'Invalid Content-Length header.',
          400,
        ),
      };
    }
    return {
      ok: false,
      response: errorResponse(
        'BODY_READ_FAILED',
        'Failed to read request body.',
        400,
      ),
    };
  }

  return { ok: true, payload: null };
}
