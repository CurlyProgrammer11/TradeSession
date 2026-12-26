/**
 * Database integration for TradeSession news ingestion.
 *
 * Uses only the existing `public.news_articles` schema and its uniqueness
 * constraints from 20260408000100_initial_news_intelligence_schema.sql:
 * - news_articles_provider_article_uidx (provider, provider_article_id)
 *   WHERE provider_article_id IS NOT NULL
 * - news_articles_provider_source_url_uidx (provider, source_url)
 * - news_articles_canonical_fingerprint_uidx (content_fingerprint)
 *   WHERE is_duplicate = false
 *
 * No ON CONFLICT hint is sent (PostgREST cannot target the partial unique
 * indexes reliably). Instead, existing rows are pre-checked in batches and
 * PostgreSQL 23505 races are handled per row with a bounded canonical retry.
 */
import type { NormalizedArticle } from './news-types.ts';

const LOOKUP_BATCH_SIZE = 50;
const INSERT_BATCH_SIZE = 25;

export interface NewsDbError {
  code?: string | null;
  message: string;
  details?: string | null;
  hint?: string | null;
}

export interface NewsDbResult<T> {
  data: T | null;
  error: NewsDbError | null;
}

export interface NewsQueryBuilder<T>
  extends PromiseLike<NewsDbResult<readonly T[]>> {
  eq(column: string, value: string | number | boolean | null): NewsQueryBuilder<T>;
  in(column: string, values: readonly (string | number)[]): NewsQueryBuilder<T>;
}

export interface NewsArticleInsertRow {
  provider: string;
  publisher: string | null;
  provider_article_id: string | null;
  source_url: string;
  headline: string;
  summary: string | null;
  published_at: string;
  first_seen_at: string;
  processed_at: string;
  content_fingerprint: string;
  raw_payload: Record<string, unknown>;
  metadata: Record<string, unknown>;
  is_duplicate: boolean;
  canonical_article_id: string | null;
  duplicate_reason: string | null;
}

export interface NewsTableClient {
  select(columns?: string): NewsQueryBuilder<Record<string, unknown>>;
  insert(
    rows: readonly NewsArticleInsertRow[],
  ): NewsQueryBuilder<Record<string, unknown>>;
}

export interface NewsDatabase {
  from(table: string): NewsTableClient;
}

export interface IngestionOutcome {
  inserted: number;
  duplicatesSkipped: number;
  failed: number;
  errorCodes: string[];
}

const CONSTRAINT_NAMES = [
  'news_articles_provider_article_uidx',
  'news_articles_provider_source_url_uidx',
  'news_articles_canonical_fingerprint_uidx',
] as const;

/** Runtime shape guard for `ctx.supabaseAdmin` before any query is issued. */
export function asNewsDatabase(admin: unknown): NewsDatabase | null {
  if (admin === null || typeof admin !== 'object') return null;
  const candidate = admin as { from?: unknown };
  return typeof candidate.from === 'function' ? (admin as NewsDatabase) : null;
}

function errorText(error: NewsDbError | null): string {
  if (error === null) return '';
  return `${error.code ?? ''} ${error.message} ${error.details ?? ''} ${error.hint ?? ''}`;
}

export function isUniqueViolation(error: NewsDbError | null): boolean {
  if (error === null) return false;
  return (
    error.code === '23505' ||
    /\b23505\b/.test(errorText(error)) ||
    CONSTRAINT_NAMES.some((name) => errorText(error).includes(name))
  );
}

export function uniqueIndexName(error: NewsDbError | null): string | null {
  const text = errorText(error);
  return (
    CONSTRAINT_NAMES.find((name) => text.includes(name)) ??
    (isUniqueViolation(error) ? 'UNKNOWN_UNIQUE_INDEX' : null)
  );
}

function recordError(codes: Set<string>, code: string): void {
  codes.add(code);
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

async function lookupExisting(
  db: NewsDatabase,
  provider: string,
  articles: readonly NormalizedArticle[],
): Promise<{
  providerIds: Set<string>;
  urls: Set<string>;
  canonicalByFingerprint: Map<string, string>;
} | null> {
  const providerIds = new Set<string>();
  const urls = new Set<string>();
  const canonicalByFingerprint = new Map<string, string>();

  const ids = [
    ...new Set(
      articles
        .map((article) => article.providerArticleId)
        .filter((value): value is string => value !== null),
    ),
  ];
  const sourceUrls = [...new Set(articles.map((article) => article.sourceUrl))];
  const fingerprints = [
    ...new Set(articles.map((article) => article.contentFingerprint)),
  ];

  const table = db.from('news_articles');

  try {
    for (const batch of chunk(ids, LOOKUP_BATCH_SIZE)) {
      const { data, error } = await table
        .select('id, provider_article_id')
        .eq('provider', provider)
        .in('provider_article_id', batch);
      if (error) return null;
      for (const row of data ?? []) {
        const id = asString(row.provider_article_id);
        if (id !== null) providerIds.add(id);
      }
    }

    for (const batch of chunk(sourceUrls, LOOKUP_BATCH_SIZE)) {
      const { data, error } = await table
        .select('id, source_url')
        .eq('provider', provider)
        .in('source_url', batch);
      if (error) return null;
      for (const row of data ?? []) {
        const url = asString(row.source_url);
        if (url !== null) urls.add(url);
      }
    }

    for (const batch of chunk(fingerprints, LOOKUP_BATCH_SIZE)) {
      const { data, error } = await table
        .select('id, content_fingerprint')
        .eq('is_duplicate', false)
        .in('content_fingerprint', batch);
      if (error) return null;
      for (const row of data ?? []) {
        const fingerprint = asString(row.content_fingerprint);
        const id = asString(row.id);
        if (fingerprint !== null && id !== null) {
          canonicalByFingerprint.set(fingerprint, id);
        }
      }
    }
  } catch {
    return null;
  }

  return { providerIds, urls, canonicalByFingerprint };
}

async function findCanonicalId(
  db: NewsDatabase,
  fingerprint: string,
): Promise<string | null> {
  try {
    const { data, error } = await db
      .from('news_articles')
      .select('id')
      .eq('content_fingerprint', fingerprint)
      .eq('is_duplicate', false);
    if (error || data === null) return null;
    return asString(data[0]?.id ?? null);
  } catch {
    return null;
  }
}

function buildInsertRow(
  article: NormalizedArticle,
  canonicalId: string | null,
  duplicateReason: string | null,
): NewsArticleInsertRow {
  return {
    provider: article.provider,
    publisher: article.publisher,
    provider_article_id: article.providerArticleId,
    source_url: article.sourceUrl,
    headline: article.headline,
    summary: article.summary,
    published_at: article.publishedAt,
    first_seen_at: article.retrievedAt,
    processed_at: article.retrievedAt,
    content_fingerprint: article.contentFingerprint,
    raw_payload: article.rawMetadata,
    metadata: {
      author: article.author,
      image_url: article.imageUrl,
      related_symbols: article.relatedSymbols,
      original_url: article.originalUrl,
    },
    is_duplicate: duplicateReason !== null,
    canonical_article_id: canonicalId,
    duplicate_reason: duplicateReason,
  };
}

async function insertSingleRow(
  db: NewsDatabase,
  article: NormalizedArticle,
  row: NewsArticleInsertRow,
  errorCodes: Set<string>,
): Promise<'inserted' | 'duplicate' | 'failed'> {
  try {
    const { error } = await db.from('news_articles').insert([row]);
    if (error === null) return 'inserted';

    if (!isUniqueViolation(error)) {
      recordError(errorCodes, 'DB_INSERT_FAILED');
      return 'failed';
    }

    const index = uniqueIndexName(error);
    if (index === 'UNKNOWN_UNIQUE_INDEX') {
      recordError(errorCodes, 'DB_UNIQUE_CONFLICT');
      return 'failed';
    }
    if (index === 'news_articles_canonical_fingerprint_uidx') {
      const canonicalId = await findCanonicalId(
        db,
        article.contentFingerprint,
      );
      if (canonicalId === null) {
        recordError(errorCodes, 'DB_LOOKUP_FAILED');
        return 'failed';
      }
      const duplicateRow = buildInsertRow(article, canonicalId, 'fingerprint_match');
      try {
        const retry = await db.from('news_articles').insert([duplicateRow]);
        if (retry.error === null) return 'inserted';
        if (isUniqueViolation(retry.error)) return 'duplicate';
        recordError(errorCodes, 'DB_INSERT_FAILED');
        return 'failed';
      } catch {
        recordError(errorCodes, 'DB_INSERT_FAILED');
        return 'failed';
      }
    }

    // Provider ID / per-provider URL uniqueness already satisfied by another row.
    return 'duplicate';
  } catch {
    recordError(errorCodes, 'DB_INSERT_FAILED');
    return 'failed';
  }
}

/**
 * Pre-checks existing rows, inserts new canonical or duplicate rows in
 * batches, and isolates per-row failures and 23505 conflicts.
 */
export async function ingestArticles(
  db: NewsDatabase,
  articles: readonly NormalizedArticle[],
): Promise<IngestionOutcome> {
  const outcome: IngestionOutcome = {
    inserted: 0,
    duplicatesSkipped: 0,
    failed: 0,
    errorCodes: [],
  };
  if (articles.length === 0) return outcome;

  const errorCodes = new Set<string>();
  const provider = articles[0].provider;
  if (articles.some((article) => article.provider !== provider)) {
    return {
      inserted: 0,
      duplicatesSkipped: 0,
      failed: articles.length,
      errorCodes: ['MIXED_PROVIDER_BATCH'],
    };
  }
  const existing = await lookupExisting(db, provider, articles);
  if (existing === null) {
    recordError(errorCodes, 'DB_LOOKUP_FAILED');
    outcome.failed = articles.length;
    outcome.errorCodes = [...errorCodes];
    return outcome;
  }

  const rowsToInsert: {
    article: NormalizedArticle;
    row: NewsArticleInsertRow;
  }[] = [];
  for (const article of articles) {
    if (
      (article.providerArticleId !== null &&
        existing.providerIds.has(article.providerArticleId)) ||
      existing.urls.has(article.sourceUrl)
    ) {
      outcome.duplicatesSkipped += 1;
      continue;
    }

    const canonicalId = existing.canonicalByFingerprint.get(
      article.contentFingerprint,
    );
    rowsToInsert.push({
      article,
      row: buildInsertRow(
        article,
        canonicalId ?? null,
        canonicalId === undefined ? null : 'fingerprint_match',
      ),
    });
  }

  for (const batch of chunk(rowsToInsert, INSERT_BATCH_SIZE)) {
    let batchFailed = false;
    try {
      const { error } = await db
        .from('news_articles')
        .insert(batch.map((entry) => entry.row));
      if (error !== null) batchFailed = true;
    } catch {
      batchFailed = true;
    }

    if (!batchFailed) {
      outcome.inserted += batch.length;
      continue;
    }

    // Batch failed (23505 race or other DB error): isolate each row so one
    // bad or conflicting article never drops the rest of the batch.
    for (const entry of batch) {
      const result = await insertSingleRow(
        db,
        entry.article,
        entry.row,
        errorCodes,
      );
      if (result === 'inserted') outcome.inserted += 1;
      else if (result === 'duplicate') outcome.duplicatesSkipped += 1;
      else outcome.failed += 1;
    }
  }

  outcome.errorCodes = [...errorCodes];
  return outcome;
}
