import { performance } from 'node:perf_hooks';
import { createGitLabClient } from '@/core/client.ts';
import { repositoryEndpoints } from '@/domains/repositories/repository.endpoints.ts';

export type RepositoryLoadProfile =
  | 'baseline'
  | 'comparison'
  | 'local'
  | 'rate-limit-429';

export type RepositoryVariant =
  | 'tree-shallow'
  | 'tree-recursive'
  | 'blob-json'
  | 'blob-raw';

export interface VariantSample {
  variant: RepositoryVariant;
  statusCode: number;
  durationMs: number;
  payloadBytes: number;
  ok: boolean;
}

export interface VariantSummary {
  variant: RepositoryVariant;
  requests: number;
  failed: number;
  payloadBytes: number;
  minMs: number;
  medianMs: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface RateLimitDetails {
  variant: RepositoryVariant;
  statusCode: number;
  retryAfter: string;
  rateLimitRemaining: string;
  rateLimitResetTime: string;
  requestId: string;
}

export interface LoadRunReport {
  profile: RepositoryLoadProfile;
  target: string;
  ratePerSec: number;
  durationSec: number;
  totalRequests: number;
  failedRequests: number;
  rateLimitedCount: number;
  abortedByRateLimit: boolean;
  rateLimitDetails?: RateLimitDetails;
  thresholdsPassed: boolean;
  p95ThresholdMs: number;
  variants: VariantSummary[];
}

export interface LoadRunConfig {
  profile: RepositoryLoadProfile;
  baseUrl: string;
  projectId: string;
  ref: string;
  readmeBlobSha: string;
  token: string;
  ratePerSec: number;
  durationSec: number;
  p95ThresholdMs?: number;
}

export const REPOSITORY_VARIANTS: readonly RepositoryVariant[] = [
  'tree-shallow',
  'tree-recursive',
  'blob-json',
  'blob-raw',
];

export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, index))] ?? 0;
}

export function summarizeVariant(
  variant: RepositoryVariant,
  samples: readonly VariantSample[],
): VariantSummary {
  const durations = samples.map((s) => s.durationMs).sort((a, b) => a - b);
  const sum = durations.reduce((acc, value) => acc + value, 0);
  const lastBytes = samples.at(-1)?.payloadBytes ?? 0;

  return {
    variant,
    requests: samples.length,
    failed: samples.filter((s) => !s.ok).length,
    payloadBytes: lastBytes,
    minMs: Number((durations[0] ?? 0).toFixed(2)),
    medianMs: Number(percentile(durations, 50).toFixed(2)),
    avgMs: Number((durations.length ? sum / durations.length : 0).toFixed(2)),
    p95Ms: Number(percentile(durations, 95).toFixed(2)),
    maxMs: Number((durations.at(-1) ?? 0).toFixed(2)),
  };
}

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const value = headers[name.toLowerCase()];
  if (Array.isArray(value)) return value.join(', ');
  return value ?? 'unavailable';
}

export async function runRepositoryLoad(
  config: LoadRunConfig,
): Promise<LoadRunReport> {
  const p95ThresholdMs = config.p95ThresholdMs ?? 3_000;
  const client = createGitLabClient({
    baseUrl: config.baseUrl,
    token: config.token,
    userAgent: 'SQE3-GitLab-Test-Framework/1.0 (Repositories-Load)',
    timeoutMs: 8_000,
  });

  const totalScheduled = Math.max(
    1,
    Math.floor(config.ratePerSec * config.durationSec),
  );
  const intervalMs = 1_000 / config.ratePerSec;
  const samples: VariantSample[] = [];
  let rateLimitedCount = 0;
  let abortedByRateLimit = false;
  let rateLimitDetails: RateLimitDetails | undefined;

  const startTime = performance.now();
  const inFlight: Promise<void>[] = [];

  for (let i = 0; i < totalScheduled; i += 1) {
    if (abortedByRateLimit) break;

    const scheduledAt = startTime + i * intervalMs;
    const waitMs = scheduledAt - performance.now();
    if (waitMs > 0) {
      await Bun.sleep(waitMs);
    }
    if (abortedByRateLimit) break;

    const variant = REPOSITORY_VARIANTS[i % REPOSITORY_VARIANTS.length]!;
    const requestPromise = (async () => {
      const reqStart = performance.now();
      let endpoint = repositoryEndpoints.tree(config.projectId);
      let searchParams: Record<string, string> | undefined;

      if (variant === 'tree-shallow') {
        searchParams = { ref: config.ref, recursive: 'false' };
      } else if (variant === 'tree-recursive') {
        searchParams = { ref: config.ref, recursive: 'true' };
      } else if (variant === 'blob-json') {
        endpoint = repositoryEndpoints.blob(
          config.projectId,
          config.readmeBlobSha,
        );
      } else {
        endpoint = repositoryEndpoints.rawBlob(
          config.projectId,
          config.readmeBlobSha,
        );
      }

      try {
        const response = await client.get(endpoint, {
          searchParams,
          responseType: 'text',
          throwHttpErrors: false,
        });
        const durationMs = performance.now() - reqStart;
        const bodyText = typeof response.body === 'string' ? response.body : '';
        const payloadBytes = Buffer.byteLength(bodyText, 'utf8');

        if (response.statusCode === 429) {
          rateLimitedCount += 1;
          if (!abortedByRateLimit) {
            abortedByRateLimit = true;
            rateLimitDetails = {
              variant,
              statusCode: 429,
              retryAfter: headerValue(response.headers, 'retry-after'),
              rateLimitRemaining: headerValue(
                response.headers,
                'ratelimit-remaining',
              ),
              rateLimitResetTime: headerValue(
                response.headers,
                'ratelimit-resettime',
              ),
              requestId: headerValue(response.headers, 'x-request-id'),
            };
          }
        }

        samples.push({
          variant,
          statusCode: response.statusCode,
          durationMs,
          payloadBytes,
          ok: response.statusCode === 200,
        });
      } catch {
        const durationMs = performance.now() - reqStart;
        samples.push({
          variant,
          statusCode: 0,
          durationMs,
          payloadBytes: 0,
          ok: false,
        });
      }
    })();

    inFlight.push(requestPromise);

    // Wait for the first response when probing a rate-limit stub so abort triggers after 1 request.
    if (config.profile === 'rate-limit-429') {
      await requestPromise;
    }
  }

  await Promise.all(inFlight);

  const variants = REPOSITORY_VARIANTS.map((variant) =>
    summarizeVariant(
      variant,
      samples.filter((s) => s.variant === variant),
    ),
  );
  const failedRequests = samples.filter((s) => !s.ok).length;
  const thresholdsPassed =
    !abortedByRateLimit &&
    rateLimitedCount === 0 &&
    failedRequests === 0 &&
    variants.every((v) => v.requests > 0 && v.p95Ms < p95ThresholdMs);

  return {
    profile: config.profile,
    target: config.baseUrl,
    ratePerSec: config.ratePerSec,
    durationSec: config.durationSec,
    totalRequests: samples.length,
    failedRequests,
    rateLimitedCount,
    abortedByRateLimit,
    ...(rateLimitDetails ? { rateLimitDetails } : {}),
    thresholdsPassed,
    p95ThresholdMs,
    variants,
  };
}
