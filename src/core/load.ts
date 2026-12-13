import { performance } from 'node:perf_hooks';

// Helpers for small load tests written with Vitest and the RequestManager.
// The scheduler sends requests at a fixed rate, like k6's
// constant-arrival-rate executor: a slow response does not delay the next
// request, so the measured times are not hidden by the test waiting.

export interface LoadSample {
  variant: string;
  statusCode: number;
  latencyMs: number;
  bytes: number;
  items?: number;
  serverMs?: number;
  firstByteMs?: number;
}

export interface LoadSummary {
  variant: string;
  requests: number;
  failed: number;
  throttled: number;
  errorRate: number;
  minMs: number;
  medianMs: number;
  p90Ms: number;
  p95Ms: number;
  maxMs: number;
  avgBytes: number;
  avgItems?: number;
  avgServerMs?: number;
  avgFirstByteMs?: number;
  statusCodes: Record<string, number>;
}

export interface FixedRateOptions {
  ratePerSecond: number;
  durationSeconds: number;
  // Requests allowed to wait for an answer at the same time. When all of them
  // are busy the iteration is dropped and counted, instead of queued.
  maxInFlight: number;
  task: (iteration: number) => Promise<void>;
  // Checked before each iteration. Returning true stops the run early, for
  // example after GitLab answers 429.
  shouldStop?: () => boolean;
}

export interface FixedRateResult {
  scheduled: number;
  started: number;
  dropped: number;
  stoppedEarly: boolean;
  elapsedMs: number;
}

const round = (value: number, digits = 2) => Number(value.toFixed(digits));

// Nearest-rank percentile on an already sorted list.
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  if (p <= 0) return sorted[0] as number;
  if (p >= 100) return sorted[sorted.length - 1] as number;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[rank - 1] as number;
}

function average(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  return round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function summarize(variant: string, samples: readonly LoadSample[]): LoadSummary {
  const own = samples.filter((sample) => sample.variant === variant);
  const latencies = own.map((sample) => sample.latencyMs).sort((a, b) => a - b);
  const failed = own.filter((sample) => sample.statusCode === 0 || sample.statusCode >= 400);
  const statusCodes: Record<string, number> = {};
  for (const sample of own) {
    const key = String(sample.statusCode);
    statusCodes[key] = (statusCodes[key] ?? 0) + 1;
  }
  const defined = (values: (number | undefined)[]) =>
    values.filter((value): value is number => value !== undefined);

  return {
    variant,
    requests: own.length,
    failed: failed.length,
    throttled: own.filter((sample) => sample.statusCode === 429).length,
    errorRate: own.length === 0 ? 0 : round((failed.length / own.length) * 100),
    minMs: round(latencies[0] ?? Number.NaN),
    medianMs: round(percentile(latencies, 50)),
    p90Ms: round(percentile(latencies, 90)),
    p95Ms: round(percentile(latencies, 95)),
    maxMs: round(latencies[latencies.length - 1] ?? Number.NaN),
    avgBytes: average(own.map((sample) => sample.bytes)) ?? 0,
    avgItems: average(defined(own.map((sample) => sample.items))),
    avgServerMs: average(defined(own.map((sample) => sample.serverMs))),
    avgFirstByteMs: average(defined(own.map((sample) => sample.firstByteMs))),
    statusCodes,
  };
}

// GitLab sends X-Runtime in seconds, for example "0.146430".
export function serverTimeMs(header: string | string[] | undefined): number | undefined {
  const value = Number(Array.isArray(header) ? header[0] : header);
  return Number.isFinite(value) && value >= 0 ? round(value * 1000) : undefined;
}

// Retry-After can be a number of seconds or an HTTP date.
export function retryAfterSeconds(
  header: string | string[] | undefined,
  now = Date.now(),
): number | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds));
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - now) / 1000));
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runAtFixedRate(options: FixedRateOptions): Promise<FixedRateResult> {
  const { ratePerSecond, durationSeconds, maxInFlight, task, shouldStop } = options;
  if (!(ratePerSecond > 0) || !(durationSeconds > 0) || !Number.isInteger(maxInFlight) || maxInFlight < 1) {
    throw new Error('ratePerSecond and durationSeconds must be positive and maxInFlight a positive integer');
  }

  const intervalMs = 1000 / ratePerSecond;
  const total = Math.round(ratePerSecond * durationSeconds);
  const start = performance.now();
  const running = new Set<Promise<void>>();
  let started = 0;
  let dropped = 0;
  let scheduled = 0;
  let stoppedEarly = false;

  for (let iteration = 0; iteration < total; iteration++) {
    const due = start + iteration * intervalMs;
    const delay = due - performance.now();
    if (delay > 0) await wait(delay);
    if (shouldStop?.()) {
      stoppedEarly = true;
      break;
    }
    scheduled++;
    if (running.size >= maxInFlight) {
      dropped++;
      continue;
    }
    started++;
    const job: Promise<void> = task(iteration)
      .catch(() => undefined)
      .finally(() => running.delete(job));
    running.add(job);
  }

  await Promise.all(running);
  return { scheduled, started, dropped, stoppedEarly, elapsedMs: round(performance.now() - start) };
}
