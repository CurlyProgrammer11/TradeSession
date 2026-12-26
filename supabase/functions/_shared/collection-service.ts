/**
 * Collection orchestration shared by the authenticated `collect-news` handler
 * and unit tests. Contains no Deno- or npm-specific imports.
 */
import { normalizeArticle } from './article-normalization.ts';
import { ingestArticles, type NewsDatabase } from './news-ingestion.ts';
import type {
  CollectionOptions,
  CollectionResult,
  CollectionSummary,
  NewsProviderAdapter,
  NormalizedArticle,
} from './news-types.ts';

const MAX_ARTICLES = 100;

export type ParsedCollectionOptions =
  | { ok: true; value: CollectionOptions }
  | { ok: false };

export function parseCollectionOptions(
  payload: Record<string, unknown> | null,
  adapter: NewsProviderAdapter,
): ParsedCollectionOptions {
  if (payload === null) return { ok: true, value: {} };

  if (payload.provider !== undefined && payload.provider !== adapter.name) {
    return { ok: false };
  }

  const options: CollectionOptions = {};

  if (payload.category !== undefined) {
    if (
      typeof payload.category !== 'string' ||
      !adapter.allowedCategories.includes(payload.category)
    ) {
      return { ok: false };
    }
    options.category = payload.category;
  }

  if (payload.minId !== undefined) {
    if (
      typeof payload.minId !== 'number' ||
      !Number.isSafeInteger(payload.minId) ||
      payload.minId < 0
    ) {
      return { ok: false };
    }
    options.minId = payload.minId;
  }

  if (payload.maxArticles !== undefined) {
    if (
      typeof payload.maxArticles !== 'number' ||
      !Number.isSafeInteger(payload.maxArticles) ||
      payload.maxArticles < 1 ||
      payload.maxArticles > MAX_ARTICLES
    ) {
      return { ok: false };
    }
    options.maxArticles = payload.maxArticles;
  }

  return { ok: true, value: options };
}

export type CollectNewsDependencies = {
  adapter: NewsProviderAdapter;
  apiKey: string | null | undefined;
  db: NewsDatabase;
  options?: CollectionOptions;
  timeoutMs?: number;
  now?: Date;
  fetchImpl?: typeof fetch;
};

export async function collectNews(
  deps: CollectNewsDependencies,
): Promise<CollectionResult> {
  const now = deps.now ?? new Date();
  const summary: CollectionSummary = {
    status: 'completed',
    provider: deps.adapter.name,
    articlesFetched: 0,
    articlesInserted: 0,
    duplicatesSkipped: 0,
    invalidArticlesSkipped: 0,
    failedOperations: 0,
    collectedAt: now.toISOString(),
    errors: [],
  };

  if (
    typeof deps.apiKey !== 'string' ||
    deps.apiKey.trim().length === 0
  ) {
    summary.status = 'configuration_error';
    summary.failedOperations = 1;
    summary.errors = ['PROVIDER_NOT_CONFIGURED'];
    return { httpStatus: 503, summary };
  }

  const fetched = await deps.adapter.fetchArticles({
    apiKey: deps.apiKey,
    category: deps.options?.category,
    minId: deps.options?.minId,
    maxArticles: deps.options?.maxArticles ?? MAX_ARTICLES,
    timeoutMs: deps.timeoutMs,
    fetchImpl: deps.fetchImpl,
  });

  if (!fetched.ok) {
    summary.status = 'provider_error';
    summary.failedOperations = 1;
    summary.errors = [fetched.code];
    return {
      httpStatus: fetched.code === 'PROVIDER_RATE_LIMITED' ? 429 : 502,
      summary,
      ...(fetched.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: fetched.retryAfterSeconds }
        : {}),
    };
  }

  summary.articlesFetched = fetched.rawArticles.length;

  const normalized: NormalizedArticle[] = [];
  for (const raw of fetched.rawArticles) {
    const result = await normalizeArticle(raw, deps.adapter.name, now);
    if (result.status === 'valid') {
      normalized.push(result.article);
    } else {
      summary.invalidArticlesSkipped += 1;
    }
  }

  const ingestion = await ingestArticles(deps.db, normalized);
  summary.articlesInserted = ingestion.inserted;
  summary.duplicatesSkipped = ingestion.duplicatesSkipped;
  summary.failedOperations = ingestion.failed;
  summary.errors = ingestion.errorCodes;
  if (ingestion.failed > 0) summary.status = 'completed_with_errors';

  return { httpStatus: 200, summary };
}
