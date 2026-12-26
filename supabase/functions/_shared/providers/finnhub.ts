/**
 * Finnhub Market News provider adapter (Phase 3B.2.1 hardened).
 *
 * Verified against official Finnhub documentation:
 * - https://finnhub.io/docs/api/market-news
 * - https://finnhub.io/docs/api/authentication
 * - https://finnhub.io/static/swagger.json (MarketNews schema)
 *
 * GET https://finnhub.io/api/v1/news?category=...&minId=...
 * Auth header: X-Finnhub-Token (also accepted as `token` query parameter;
 * the header is used here so credentials never appear in URLs or logs).
 * Response: JSON array of MarketNews objects with fields category, datetime,
 * headline, id, image, related, source, summary, url.
 */
import type {
  NewsProviderAdapter,
  ProviderFetchOptions,
  ProviderFetchResult,
} from '../news-types.ts';

const FINNHUB_BASE_URL = 'https://finnhub.io/api/v1/news';
const DEFAULT_MAX_ARTICLES = 100;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_RETRY_AFTER_SECONDS = 3600;

export const FINNHUB_CATEGORIES = [
  'general',
  'forex',
  'crypto',
  'merger',
] as const;

type BoundedJsonResult =
  | { ok: true; value: unknown }
  | { ok: false; code: string };

function providerErrorStatus(status: number): string {
  if (status === 401 || status === 403) return 'PROVIDER_AUTH_ERROR';
  if (status === 429) return 'PROVIDER_RATE_LIMITED';
  if (status >= 500) return 'PROVIDER_UNAVAILABLE';
  return 'PROVIDER_HTTP_ERROR';
}

/** Parses numeric or HTTP-date Retry-After into a bounded non-negative integer. */
export function parseRetryAfter(
  value: string | null,
  nowMs: number = Date.now(),
): number | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isSafeInteger(seconds)) return undefined;
    return Math.min(seconds, MAX_RETRY_AFTER_SECONDS);
  }

  if (trimmed.startsWith('-') || trimmed.startsWith('+')) return undefined;
  const dateMs = Date.parse(trimmed);
  if (!Number.isFinite(dateMs)) return undefined;
  const seconds = Math.ceil((dateMs - nowMs) / 1000);
  if (!Number.isFinite(seconds)) return undefined;
  return Math.max(0, Math.min(seconds, MAX_RETRY_AFTER_SECONDS));
}

function isTimeoutError(err: unknown, signal: AbortSignal): boolean {
  if (err instanceof Error && err.name === 'TimeoutError') return true;
  return signal.aborted && signal.reason instanceof Error &&
    signal.reason.name === 'TimeoutError';
}

async function readBoundedJson(
  response: Response,
  signal: AbortSignal,
): Promise<BoundedJsonResult> {
  const declared = response.headers.get('content-length');
  if (declared !== null) {
    const parsed = Number(declared);
    if (
      Number.isSafeInteger(parsed) &&
      parsed >= 0 &&
      parsed > MAX_RESPONSE_BYTES
    ) {
      return { ok: false, code: 'PROVIDER_RESPONSE_TOO_LARGE' };
    }
  }

  if (response.body === null) {
    return { ok: false, code: 'PROVIDER_INVALID_JSON' };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      let readResult: ReadableStreamReadResult<Uint8Array>;
      try {
        readResult = await reader.read();
      } catch (err) {
        return {
          ok: false,
          code: isTimeoutError(err, signal)
            ? 'PROVIDER_TIMEOUT'
            : 'PROVIDER_BODY_READ_FAILED',
        };
      }
      if (readResult.done) break;
      const value = readResult.value;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // Cancellation is best-effort; the limit is still enforced.
        }
        return { ok: false, code: 'PROVIDER_RESPONSE_TOO_LARGE' };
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

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(combined);
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, code: 'PROVIDER_INVALID_JSON' };
  }
}

export class FinnhubNewsAdapter implements NewsProviderAdapter {
  readonly name = 'finnhub';
  readonly allowedCategories: readonly string[] = FINNHUB_CATEGORIES;

  async fetchArticles(
    options: ProviderFetchOptions,
  ): Promise<ProviderFetchResult> {
    const url = new URL(FINNHUB_BASE_URL);
    url.searchParams.set('category', options.category ?? 'general');
    if (options.minId !== undefined) {
      url.searchParams.set('minId', String(options.minId));
    }

    const timeoutSignal = AbortSignal.timeout(
      options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    );
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeoutSignal])
      : timeoutSignal;

    let response: Response;
    try {
      response = await (options.fetchImpl ?? globalThis.fetch)(url.toString(), {
        method: 'GET',
        headers: {
          'X-Finnhub-Token': options.apiKey,
          accept: 'application/json',
        },
        signal,
      });
    } catch (err) {
      return {
        ok: false,
        code: isTimeoutError(err, signal)
          ? 'PROVIDER_TIMEOUT'
          : 'PROVIDER_NETWORK_ERROR',
      };
    }

    if (!response.ok) {
      const result: ProviderFetchResult = {
        ok: false,
        code: providerErrorStatus(response.status),
        status: response.status,
      };
      if (response.status === 429) {
        const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
        if (retryAfter !== undefined) result.retryAfterSeconds = retryAfter;
      }
      return result;
    }

    const body = await readBoundedJson(response, signal);
    if (!body.ok) return body;

    if (!Array.isArray(body.value)) {
      return {
        ok: false,
        code: 'PROVIDER_INVALID_RESPONSE',
        status: response.status,
      };
    }

    const maxArticles = options.maxArticles ?? DEFAULT_MAX_ARTICLES;
    return { ok: true, rawArticles: body.value.slice(0, maxArticles) };
  }
}
