/**
 * Internal news types shared by provider adapters, normalization,
 * ingestion, and collection orchestration.
 */

export type NormalizedArticle = {
  provider: string;
  providerArticleId: string | null;
  headline: string;
  summary: string | null;
  sourceUrl: string;
  originalUrl: string;
  publisher: string | null;
  author: string | null;
  publishedAt: string;
  retrievedAt: string;
  imageUrl: string | null;
  relatedSymbols: string[];
  contentFingerprint: string;
  rawMetadata: Record<string, unknown>;
};

export type NormalizationResult =
  | { status: 'valid'; article: NormalizedArticle }
  | { status: 'invalid'; reason: string };

export type ProviderFetchOptions = {
  apiKey: string;
  category?: string;
  minId?: number;
  maxArticles?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
};

export type ProviderFetchResult =
  | { ok: true; rawArticles: unknown[] }
  | {
      ok: false;
      code: string;
      status?: number;
      retryAfterSeconds?: number;
    };

export interface NewsProviderAdapter {
  readonly name: string;
  readonly allowedCategories: readonly string[];
  fetchArticles(options: ProviderFetchOptions): Promise<ProviderFetchResult>;
}

export type CollectionSummary = {
  status:
    | 'completed'
    | 'completed_with_errors'
    | 'provider_error'
    | 'configuration_error';
  provider: string;
  articlesFetched: number;
  articlesInserted: number;
  duplicatesSkipped: number;
  invalidArticlesSkipped: number;
  failedOperations: number;
  collectedAt: string;
  errors: string[];
};

export type CollectionResult = {
  httpStatus: number;
  summary: CollectionSummary;
  retryAfterSeconds?: number;
};

export type CollectionOptions = {
  category?: string;
  minId?: number;
  maxArticles?: number;
};
