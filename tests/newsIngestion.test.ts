import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canonicalizeUrl,
  computeContentFingerprint,
  normalizeArticle,
} from '../supabase/functions/_shared/article-normalization.ts';
import { collectNews, parseCollectionOptions } from '../supabase/functions/_shared/collection-service.ts';
import {
  ingestArticles,
  type NewsArticleInsertRow,
  type NewsDbError,
  type NewsDbResult,
  type NewsQueryBuilder,
} from '../supabase/functions/_shared/news-ingestion.ts';
import { FinnhubNewsAdapter, parseRetryAfter } from '../supabase/functions/_shared/providers/finnhub.ts';
import { validateServiceRequest } from '../supabase/functions/_shared/request-validation.ts';
import type { NormalizedArticle } from '../supabase/functions/_shared/news-types.ts';

const RETRIEVED_AT = new Date('2026-12-26T12:00:00.000Z');

function sampleFinnhubArticle(overrides: Record<string, unknown> = {}) {
  return {
    category: 'technology',
    datetime: 1596589501,
    headline: 'Square surges after reporting 64% jump in revenue',
    id: 5085164,
    image: 'https://image.cnbcfm.com/api/v1/image/105569283.jpg',
    related: 'SQ, ABC',
    source: 'CNBC',
    summary: 'Shares soared on Tuesday.',
    url: 'https://www.cnbc.com/2020/08/04/square-sq-earnings-q2-2020.html',
    ...overrides,
  };
}

function uniqueError(index: string): NewsDbError {
  return {
    code: '23505',
    message: `duplicate key value violates unique constraint "${index}"`,
    details: 'Key already exists.',
  };
}

type StoredRow = NewsArticleInsertRow & { id: string };

class MockQuery<T> implements NewsQueryBuilder<T> {
  private eqFilters: Array<[string, unknown]> = [];
  private inFilters: Array<[string, readonly (string | number)[]]> = [];
  private db: MockNewsDatabase;
  private kind: 'select' | 'insert';
  private insertRows: readonly NewsArticleInsertRow[];

  constructor(
    db: MockNewsDatabase,
    kind: 'select' | 'insert',
    insertRows: readonly NewsArticleInsertRow[] = [],
  ) {
    this.db = db;
    this.kind = kind;
    this.insertRows = insertRows;
  }

  eq(column: string, value: string | number | boolean | null): this {
    this.eqFilters.push([column, value]);
    return this;
  }

  in(column: string, values: readonly (string | number)[]): this {
    this.inFilters.push([column, values]);
    return this;
  }

  private matches(row: StoredRow): boolean {
    return (
      this.eqFilters.every(
        ([column, value]) =>
          (row as unknown as Record<string, unknown>)[column] === value,
      ) &&
      this.inFilters.every(([column, values]) =>
        values.includes(
          (row as unknown as Record<string, unknown>)[column] as string | number,
        ),
      )
    );
  }

  private async execute(): Promise<NewsDbResult<readonly T[]>> {
    if (this.kind === 'select') {
      if (this.db.selectError !== null) {
        return { data: null, error: this.db.selectError };
      }
      const rows = this.db.rows.filter((row) => this.matches(row));
      return { data: rows as unknown as readonly T[], error: null };
    }

    const injected =
      this.db.insertInterceptor === null
        ? null
        : await this.db.insertInterceptor([...this.insertRows]);
    if (injected !== null) return { data: null, error: injected };

    const error = this.db.enforceConstraints(this.insertRows);
    if (error !== null) return { data: null, error };

    for (const row of this.insertRows) {
      this.db.rows.push({ ...row, id: `row-${this.db.rows.length + 1}` });
    }
    return { data: this.insertRows as unknown as readonly T[], error: null };
  }

  then<TResult1 = NewsDbResult<readonly T[]>, TResult2 = never>(
    onfulfilled?:
      | ((value: NewsDbResult<readonly T[]>) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

class MockNewsDatabase {
  rows: StoredRow[] = [];
  selectError: NewsDbError | null = null;
  insertInterceptor:
    | ((rows: readonly NewsArticleInsertRow[]) => Promise<NewsDbError | null> | NewsDbError | null)
    | null = null;

  from(table: string) {
    assert.equal(table, 'news_articles');
    return {
      select: () => new MockQuery<Record<string, unknown>>(this, 'select'),
      insert: (rows: readonly NewsArticleInsertRow[]) =>
        new MockQuery<Record<string, unknown>>(this, 'insert', rows),
    };
  }

  enforceConstraints(rows: readonly NewsArticleInsertRow[]): NewsDbError | null {
    const seenProviderIds = new Set<string>();
    const seenUrls = new Set<string>();
    const seenCanonicalFingerprints = new Set<string>();

    for (const row of rows) {
      const idKey = row.provider_article_id === null ? null : `${row.provider}\u0000${row.provider_article_id}`;
      const urlKey = `${row.provider}\u0000${row.source_url}`;
      if (
        (idKey !== null && seenProviderIds.has(idKey)) ||
        (row.provider_article_id !== null &&
          this.rows.some(
            (existing) =>
              existing.provider === row.provider &&
              existing.provider_article_id === row.provider_article_id,
          ))
      ) {
        return uniqueError('news_articles_provider_article_uidx');
      }
      if (
        seenUrls.has(urlKey) ||
        this.rows.some(
          (existing) =>
            existing.provider === row.provider &&
            existing.source_url === row.source_url,
        )
      ) {
        return uniqueError('news_articles_provider_source_url_uidx');
      }
      if (
        !row.is_duplicate &&
        (seenCanonicalFingerprints.has(row.content_fingerprint) ||
          this.rows.some(
            (existing) =>
              !existing.is_duplicate &&
              existing.content_fingerprint === row.content_fingerprint,
          ))
      ) {
        return uniqueError('news_articles_canonical_fingerprint_uidx');
      }
      if (idKey !== null) seenProviderIds.add(idKey);
      seenUrls.add(urlKey);
      if (!row.is_duplicate) seenCanonicalFingerprints.add(row.content_fingerprint);
    }
    return null;
  }
}

async function makeNormalized(
  overrides: Partial<NormalizedArticle> = {},
): Promise<NormalizedArticle> {
  const result = await normalizeArticle(sampleFinnhubArticle(), 'finnhub', RETRIEVED_AT);
  assert.equal(result.status, 'valid');
  if (result.status !== 'valid') throw new Error('unreachable');
  return { ...result.article, ...overrides };
}

function mockFetch(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): typeof fetch {
  return (async () =>
    new Response(
      typeof body === 'string' ? body : JSON.stringify(body),
      {
        status,
        headers: { 'content-type': 'application/json', ...headers },
      },
    )) as typeof fetch;
}

function chunkedStream(
  chunks: Uint8Array[],
  onCancel?: () => void,
): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(chunks[index++]);
      } else {
        controller.close();
      }
    },
    cancel() {
      onCancel?.();
    },
  });
}

function infiniteChunkedResponse(
  chunk: Uint8Array,
  onCancel?: () => void,
): Response {
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(chunk);
    },
    cancel() {
      onCancel?.();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('article normalization', () => {
  it('normalizes a valid Finnhub MarketNews article', async () => {
    const result = await normalizeArticle(
      sampleFinnhubArticle(),
      'finnhub',
      RETRIEVED_AT,
    );
    assert.equal(result.status, 'valid');
    if (result.status !== 'valid') return;
    const article = result.article;
    assert.equal(article.provider, 'finnhub');
    assert.equal(article.providerArticleId, '5085164');
    assert.equal(
      article.headline,
      'Square surges after reporting 64% jump in revenue',
    );
    assert.equal(article.summary, 'Shares soared on Tuesday.');
    assert.equal(article.publisher, 'CNBC');
    assert.equal(article.author, null);
    assert.equal(article.publishedAt, '2020-08-05T01:05:01.000Z');
    assert.equal(article.retrievedAt, RETRIEVED_AT.toISOString());
    assert.equal(
      article.imageUrl,
      'https://image.cnbcfm.com/api/v1/image/105569283.jpg',
    );
    assert.deepEqual(article.relatedSymbols, ['SQ', 'ABC']);
    assert.equal(
      article.contentFingerprint,
      await computeContentFingerprint(article.sourceUrl),
    );
    assert.equal(article.rawMetadata.category, 'technology');
  });

  it('rejects missing required fields and invalid shapes', async () => {
    const cases: Array<[unknown, string]> = [
      [null, 'INVALID_ARTICLE_SHAPE'],
      [[], 'INVALID_ARTICLE_SHAPE'],
      [sampleFinnhubArticle({ headline: '   ' }), 'MISSING_HEADLINE'],
      [sampleFinnhubArticle({ url: '' }), 'MISSING_URL'],
      [sampleFinnhubArticle({ url: 'ftp://example.com/news' }), 'INVALID_URL'],
      [sampleFinnhubArticle({ datetime: undefined }), 'INVALID_PUBLISHED_AT'],
    ];
    for (const [raw, reason] of cases) {
      const result = await normalizeArticle(raw, 'finnhub', RETRIEVED_AT);
      assert.equal(result.status, 'invalid');
      if (result.status === 'invalid') assert.equal(result.reason, reason);
    }
  });

  it('rejects invalid publication dates', async () => {
    const invalidDates = ['2020-08-04', 0, -1, 1596589501.5, 4_200_000_000, null];
    for (const datetime of invalidDates) {
      const result = await normalizeArticle(
        sampleFinnhubArticle({ datetime }),
        'finnhub',
        RETRIEVED_AT,
      );
      assert.equal(result.status, 'invalid');
      if (result.status === 'invalid') {
        assert.equal(result.reason, 'INVALID_PUBLISHED_AT');
      }
    }
  });

  it('canonicalizes URLs and produces stable fingerprints', async () => {
    const a = canonicalizeUrl(
      'https://News.Example.com/story/?utm_source=x&b=2&a=1#section',
    );
    const b = canonicalizeUrl('https://news.example.com/story?a=1&b=2');
    assert.equal(a, 'https://news.example.com/story?a=1&b=2');
    assert.equal(b, a);
    assert.equal(await computeContentFingerprint(a ?? ''), await computeContentFingerprint(b ?? ''));
    assert.equal(canonicalizeUrl('javascript:alert(1)'), null);
  });
});

describe('database ingestion and duplicate handling', () => {
  it('skips duplicates by provider ID, URL, and canonical fingerprint', async () => {
    const db = new MockNewsDatabase();
    const canonical = await makeNormalized();
    const first = await ingestArticles(db, [canonical]);
    assert.deepEqual(first, {
      inserted: 1,
      duplicatesSkipped: 0,
      failed: 0,
      errorCodes: [],
    });
    assert.equal(db.rows[0].first_seen_at, RETRIEVED_AT.toISOString());
    assert.equal(db.rows[0].processed_at, db.rows[0].first_seen_at);

    const sameProviderId = await makeNormalized({
      sourceUrl: 'https://www.cnbc.com/2020/08/04/different-url.html',
      contentFingerprint: 'different-fingerprint',
    });
    const sameUrl = await makeNormalized({
      providerArticleId: '999',
      contentFingerprint: 'different-fingerprint',
    });
    const sameFingerprint = await makeNormalized({
      providerArticleId: '888',
      sourceUrl: 'https://syndicated.example.com/story',
    });

    const second = await ingestArticles(db, [
      canonical,
      sameProviderId,
      sameUrl,
      sameFingerprint,
    ]);
    assert.equal(second.inserted, 1);
    assert.equal(second.duplicatesSkipped, 3);
    assert.equal(second.failed, 0);
    assert.equal(db.rows[1].is_duplicate, true);
    assert.equal(db.rows[1].duplicate_reason, 'fingerprint_match');
    assert.equal(db.rows[1].canonical_article_id, db.rows[0].id);
  });

  it('handles 23505 uniqueness conflicts without crashing the collection', async () => {
    const db = new MockNewsDatabase();
    const interceptorCalls: number[] = [];
    db.insertInterceptor = (rows) => {
      interceptorCalls.push(rows.length);
      if (rows.length > 1) {
        return uniqueError('news_articles_provider_article_uidx');
      }
      if (rows[0].provider_article_id === '6000000') {
        return uniqueError('news_articles_provider_article_uidx');
      }
      return null;
    };

    const racedDuplicate = await makeNormalized({
      providerArticleId: '6000000',
      sourceUrl: 'https://www.cnbc.com/2020/08/05/raced.html',
      contentFingerprint: 'raced-fingerprint',
    });
    const fresh = await makeNormalized({
      providerArticleId: '6000001',
      sourceUrl: 'https://www.cnbc.com/2020/08/05/new-story.html',
      contentFingerprint: 'new-fingerprint',
    });

    const outcome = await ingestArticles(db, [racedDuplicate, fresh]);
    assert.equal(outcome.inserted, 1);
    assert.equal(outcome.duplicatesSkipped, 1);
    assert.equal(outcome.failed, 0);
    assert.ok(interceptorCalls.includes(2));
  });

  it('re-queries canonical article on fingerprint race and inserts as duplicate', async () => {
    const db = new MockNewsDatabase();
    const canonical = await makeNormalized({
      providerArticleId: '7000000',
      sourceUrl: 'https://canonical.example.com/story',
      contentFingerprint: 'shared-fingerprint',
    });
    const canonicalRow: StoredRow = {
      id: 'canonical-1',
      provider: canonical.provider,
      publisher: canonical.publisher,
      provider_article_id: canonical.providerArticleId,
      source_url: canonical.sourceUrl,
      headline: canonical.headline,
      summary: canonical.summary,
      published_at: canonical.publishedAt,
      first_seen_at: canonical.retrievedAt,
      processed_at: canonical.retrievedAt,
      content_fingerprint: canonical.contentFingerprint,
      raw_payload: canonical.rawMetadata,
      metadata: {},
      is_duplicate: false,
      canonical_article_id: null,
      duplicate_reason: null,
    };

    // Simulate another worker committing the canonical row after our lookup.
    let raceInjected = false;
    db.insertInterceptor = () => {
      if (raceInjected) return null;
      raceInjected = true;
      db.rows.push(canonicalRow);
      return uniqueError('news_articles_canonical_fingerprint_uidx');
    };

    const incoming = await makeNormalized({
      providerArticleId: '7000001',
      sourceUrl: 'https://other.example.com/story',
      contentFingerprint: 'shared-fingerprint',
    });
    const outcome = await ingestArticles(db, [incoming]);
    assert.equal(outcome.inserted, 1);
    assert.equal(outcome.failed, 0);
    assert.equal(db.rows[1].is_duplicate, true);
    assert.equal(db.rows[1].duplicate_reason, 'fingerprint_match');
    assert.equal(db.rows[1].canonical_article_id, 'canonical-1');
  });

  it('isolates partial batch failures and reports safe error codes', async () => {
    const db = new MockNewsDatabase();
    let batchErrorReturned = false;
    db.insertInterceptor = (rows) => {
      if (rows.length > 1 && !batchErrorReturned) {
        batchErrorReturned = true;
        return uniqueError('news_articles_provider_article_uidx');
      }
      if (rows.length === 1 && rows[0].headline === 'Bad row') {
        return { code: '23514', message: 'new row for relation violates check constraint' };
      }
      return null;
    };

    const good = await makeNormalized({ providerArticleId: '1' });
    const bad = await makeNormalized({ providerArticleId: '2', headline: 'Bad row' });
    const conflict = await makeNormalized({ providerArticleId: '3' });
    const outcome = await ingestArticles(db, [good, bad, conflict]);
    assert.equal(outcome.inserted, 1);
    assert.equal(outcome.duplicatesSkipped, 1);
    assert.equal(outcome.failed, 1);
    assert.deepEqual(outcome.errorCodes, ['DB_INSERT_FAILED']);
  });

  it('fails safely when lookup queries fail', async () => {
    const db = new MockNewsDatabase();
    db.selectError = { code: '08006', message: 'connection failure' };
    const article = await makeNormalized();
    const outcome = await ingestArticles(db, [article]);
    assert.equal(outcome.failed, 1);
    assert.deepEqual(outcome.errorCodes, ['DB_LOOKUP_FAILED']);
    assert.equal(db.rows.length, 0);
  });

  it('counts unknown 23505 constraints as failures, not duplicates', async () => {
    const db = new MockNewsDatabase();
    db.insertInterceptor = () =>
      uniqueError('news_articles_pkey');
    const article = await makeNormalized();
    const outcome = await ingestArticles(db, [article]);
    assert.equal(outcome.inserted, 0);
    assert.equal(outcome.duplicatesSkipped, 0);
    assert.equal(outcome.failed, 1);
    assert.deepEqual(outcome.errorCodes, ['DB_UNIQUE_CONFLICT']);
    assert.equal(db.rows.length, 0);
  });

  it('rejects mixed-provider batches without writing to the database', async () => {
    const db = new MockNewsDatabase();
    const finnhub = await makeNormalized();
    const other = await makeNormalized({ provider: 'other-provider' });
    const outcome = await ingestArticles(db, [finnhub, other]);
    assert.equal(outcome.inserted, 0);
    assert.equal(outcome.duplicatesSkipped, 0);
    assert.equal(outcome.failed, 2);
    assert.deepEqual(outcome.errorCodes, ['MIXED_PROVIDER_BATCH']);
    assert.equal(db.rows.length, 0);
  });
});

describe('collection service and provider errors', () => {
  const adapter = new FinnhubNewsAdapter();

  it('returns zeroed summary for an empty provider response', async () => {
    const db = new MockNewsDatabase();
    const result = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db,
      fetchImpl: mockFetch(200, []),
      now: RETRIEVED_AT,
    });
    assert.equal(result.httpStatus, 200);
    assert.equal(result.summary.provider, 'finnhub');
    assert.equal(result.summary.articlesFetched, 0);
    assert.equal(result.summary.articlesInserted, 0);
    assert.equal(result.summary.duplicatesSkipped, 0);
    assert.equal(result.summary.invalidArticlesSkipped, 0);
    assert.equal(result.summary.failedOperations, 0);
    assert.equal(result.summary.collectedAt, RETRIEVED_AT.toISOString());
  });

  it('collects valid articles, counts invalids and duplicates, and uses the auth header', async () => {
    const db = new MockNewsDatabase();
    let seenAuthHeader: string | null = null;
    let seenUrl = '';
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      const headers = new Headers(init?.headers);
      seenAuthHeader = headers.get('X-Finnhub-Token');
      return new Response(
        JSON.stringify([
          sampleFinnhubArticle(),
          sampleFinnhubArticle({ id: 5085164, url: 'https://www.cnbc.com/2020/08/04/square-sq-earnings-q2-2020.html?utm_source=x' }),
          sampleFinnhubArticle({ id: 5085165, headline: '' }),
          sampleFinnhubArticle({ id: 5085166, datetime: 'not-a-timestamp' }),
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const result = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db,
      options: { category: 'general', maxArticles: 10 },
      fetchImpl,
      now: RETRIEVED_AT,
    });

    assert.equal(result.httpStatus, 200);
    assert.equal(seenAuthHeader, 'test-key-not-a-real-secret');
    assert.ok(seenUrl.startsWith('https://finnhub.io/api/v1/news?category=general'));
    assert.ok(!seenUrl.includes('test-key-not-a-real-secret'));
    assert.equal(result.summary.articlesFetched, 4);
    assert.equal(result.summary.articlesInserted, 1);
    assert.equal(result.summary.duplicatesSkipped, 1);
    assert.equal(result.summary.invalidArticlesSkipped, 2);
    assert.equal(result.summary.failedOperations, 0);
    assert.equal(result.summary.status, 'completed');
    assert.ok(!JSON.stringify(result.summary).includes('test-key-not-a-real-secret'));
  });

  it('maps provider API errors and malformed responses to safe codes', async () => {
    const cases: Array<[number, unknown, string]> = [
      [401, { error: 'Invalid API key' }, 'PROVIDER_AUTH_ERROR'],
      [429, { error: 'API limit exceeded' }, 'PROVIDER_RATE_LIMITED'],
      [500, { error: 'Server error' }, 'PROVIDER_UNAVAILABLE'],
      [400, { error: 'Bad request' }, 'PROVIDER_HTTP_ERROR'],
      [200, { error: 'Invalid API key' }, 'PROVIDER_INVALID_RESPONSE'],
      [200, 'not-json', 'PROVIDER_INVALID_JSON'],
    ];
    for (const [status, body, code] of cases) {
      const result = await collectNews({
        adapter,
        apiKey: 'test-key-not-a-real-secret',
        db: new MockNewsDatabase(),
        fetchImpl: mockFetch(status, body),
        now: RETRIEVED_AT,
      });
      assert.equal(result.httpStatus, status === 429 ? 429 : 502);
      assert.equal(result.summary.status, 'provider_error');
      assert.equal(result.summary.failedOperations, 1);
      assert.deepEqual(result.summary.errors, [code]);
      assert.ok(!JSON.stringify(result.summary).includes('test-key'));
    }
  });

  it('distinguishes 429 rate limiting and handles Retry-After safely', async () => {
    const nowMs = Date.parse('2026-12-27T00:00:00.000Z');
    const numeric = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      fetchImpl: mockFetch(429, { error: 'limit' }, { 'retry-after': '120' }),
      now: new Date(nowMs),
    });
    assert.equal(numeric.httpStatus, 429);
    assert.equal(numeric.retryAfterSeconds, 120);
    assert.deepEqual(numeric.summary.errors, ['PROVIDER_RATE_LIMITED']);
    assert.ok(!JSON.stringify(numeric).includes('limit'));

    const clamped = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      fetchImpl: mockFetch(429, '{}', { 'retry-after': '999999999' }),
      now: new Date(nowMs),
    });
    assert.equal(clamped.retryAfterSeconds, 3600);

    const httpDate = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      fetchImpl: mockFetch(
        429,
        '{}',
        { 'retry-after': new Date(Date.now() + 60_000).toUTCString() },
      ),
      now: new Date(nowMs),
    });
    assert.ok(
      httpDate.retryAfterSeconds === 59 || httpDate.retryAfterSeconds === 60,
    );

    assert.equal(parseRetryAfter('bad-value', nowMs), undefined);
    assert.equal(parseRetryAfter(null, nowMs), undefined);
    assert.equal(parseRetryAfter('-5', nowMs), undefined);

    const invalidHeader = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      fetchImpl: mockFetch(429, '{}', { 'retry-after': 'bad-value' }),
      now: new Date(nowMs),
    });
    assert.equal(invalidHeader.httpStatus, 429);
    assert.equal(invalidHeader.retryAfterSeconds, undefined);
    assert.deepEqual(invalidHeader.summary.errors, ['PROVIDER_RATE_LIMITED']);
  });

  it('reports network failures without exposing internal error details', async () => {
    const result = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      fetchImpl: (async () => {
        throw new Error('internal socket failure with test-key-not-a-real-secret');
      }) as typeof fetch,
      now: RETRIEVED_AT,
    });
    assert.equal(result.httpStatus, 502);
    assert.deepEqual(result.summary.errors, ['PROVIDER_NETWORK_ERROR']);
    assert.ok(!JSON.stringify(result).includes('test-key-not-a-real-secret'));
    assert.ok(!JSON.stringify(result).includes('socket'));
  });

  it('reports provider timeouts safely', async () => {
    const result = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      timeoutMs: 5,
      fetchImpl: ((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('timed out', 'TimeoutError'));
          });
        })) as typeof fetch,
      now: RETRIEVED_AT,
    });
    assert.equal(result.httpStatus, 502);
    assert.deepEqual(result.summary.errors, ['PROVIDER_TIMEOUT']);
    assert.ok(!JSON.stringify(result).includes('timed out'));
  });

  it('rejects provider responses over 2 MiB by Content-Length', async () => {
    const result = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      fetchImpl: mockFetch(200, '[]', {
        'content-length': String(2 * 1024 * 1024 + 1),
      }),
      now: RETRIEVED_AT,
    });
    assert.equal(result.httpStatus, 502);
    assert.deepEqual(result.summary.errors, ['PROVIDER_RESPONSE_TOO_LARGE']);
    assert.equal(result.summary.articlesFetched, 0);
  });

  it('rejects oversized streamed provider responses without Content-Length and cancels reader', async () => {
    let cancelled = false;
    const chunk = new Uint8Array(1024 * 1024).fill(0x61);
    const fetchImpl = (async () =>
      infiniteChunkedResponse(chunk, () => {
        cancelled = true;
      })) as typeof fetch;

    const result = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      fetchImpl,
      now: RETRIEVED_AT,
    });
    assert.equal(result.httpStatus, 502);
    assert.deepEqual(result.summary.errors, ['PROVIDER_RESPONSE_TOO_LARGE']);
    assert.equal(cancelled, true);
  });

  it('rejects invalid UTF-8 in provider responses safely', async () => {
    const fetchImpl = (async () =>
      new Response(new Uint8Array([0xff, 0xfe, 0xfd]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;
    const result = await collectNews({
      adapter,
      apiKey: 'test-key-not-a-real-secret',
      db: new MockNewsDatabase(),
      fetchImpl,
      now: RETRIEVED_AT,
    });
    assert.equal(result.httpStatus, 502);
    assert.deepEqual(result.summary.errors, ['PROVIDER_INVALID_JSON']);
  });

  it('reports missing provider configuration without exposing env details', async () => {
    const result = await collectNews({
      adapter,
      apiKey: undefined,
      db: new MockNewsDatabase(),
      now: RETRIEVED_AT,
    });
    assert.equal(result.httpStatus, 503);
    assert.equal(result.summary.status, 'configuration_error');
    assert.deepEqual(result.summary.errors, ['PROVIDER_NOT_CONFIGURED']);
  });

  it('validates collection options safely', () => {
    assert.deepEqual(parseCollectionOptions(null, adapter), {
      ok: true,
      value: {},
    });
    assert.deepEqual(
      parseCollectionOptions({ provider: 'finnhub', category: 'forex', minId: 5, maxArticles: 20 }, adapter),
      { ok: true, value: { category: 'forex', minId: 5, maxArticles: 20 } },
    );
    for (const bad of [
      { provider: 'unknown' },
      { category: 'invalid' },
      { minId: -1 },
      { minId: 1.5 },
      { maxArticles: 0 },
      { maxArticles: 101 },
    ]) {
      assert.equal(parseCollectionOptions(bad, adapter).ok, false);
    }
  });
});

describe('retained request validation', () => {
  it('enforces POST-only, size, content-type, and JSON rules', async () => {
    const get = await validateServiceRequest(new Request('https://example.test/', { method: 'GET' }));
    assert.equal(get.ok, false);
    if (!get.ok) {
      assert.equal(get.response.status, 405);
      assert.equal(get.response.headers.get('allow'), 'POST');
    }

    const oversized = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': '65537' },
        body: '{}',
      }),
    );
    assert.equal(oversized.ok, false);
    if (!oversized.ok) assert.equal(oversized.response.status, 413);

    const wrongType = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'hello',
      }),
    );
    assert.equal(wrongType.ok, false);
    if (!wrongType.ok) assert.equal(wrongType.response.status, 415);

    const malformed = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{bad',
      }),
    );
    assert.equal(malformed.ok, false);
    if (!malformed.ok) {
      assert.equal(malformed.response.status, 400);
      assert.equal((await malformed.response.json()).code, 'INVALID_JSON');
    }

    const invalidLength = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': 'abc' },
        body: '{}',
      }),
    );
    assert.equal(invalidLength.ok, false);
    if (!invalidLength.ok) {
      assert.equal(invalidLength.response.status, 400);
      assert.equal((await invalidLength.response.json()).code, 'INVALID_CONTENT_LENGTH');
    }

    const invalidEncoding = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: new Uint8Array([0xff, 0xfe]),
      }),
    );
    assert.equal(invalidEncoding.ok, false);
    if (!invalidEncoding.ok) {
      assert.equal(invalidEncoding.response.status, 400);
      assert.equal((await invalidEncoding.response.json()).code, 'INVALID_ENCODING');
    }

    const nonObject = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '[1, 2, 3]',
      }),
    );
    assert.equal(nonObject.ok, false);
    if (!nonObject.ok) {
      assert.equal(nonObject.response.status, 400);
      assert.equal((await nonObject.response.json()).code, 'INVALID_PAYLOAD');
    }

    const streamedOversize = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: chunkedStream([
          new Uint8Array(40 * 1024),
          new Uint8Array(40 * 1024),
        ]),
        duplex: 'half',
      } as RequestInit),
    );
    assert.equal(streamedOversize.ok, false);
    if (!streamedOversize.ok) {
      assert.equal(streamedOversize.response.status, 413);
      assert.equal((await streamedOversize.response.json()).code, 'PAYLOAD_TOO_LARGE');
    }

    const failingBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error('stream failure detail'));
      },
    });
    const bodyReadFailed = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: failingBody,
        duplex: 'half',
      } as RequestInit),
    );
    assert.equal(bodyReadFailed.ok, false);
    if (!bodyReadFailed.ok) {
      assert.equal(bodyReadFailed.response.status, 400);
      const body = await bodyReadFailed.response.json();
      assert.equal(body.code, 'BODY_READ_FAILED');
      assert.ok(!JSON.stringify(body).includes('stream failure detail'));
    }

    const valid = await validateServiceRequest(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    assert.deepEqual(valid, { ok: true, payload: {} });
  });
});
