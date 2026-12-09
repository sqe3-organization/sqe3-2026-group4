import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LOOPBACK_HOST } from '@tests/support/loopback.ts';

// Shared helpers for the Lab 7 Labels load probe. They are Labels-specific so
// the other feature suites stay unchanged.

export interface LoadSample {
  statusCode: number; // 0 means the request failed before a response arrived
  durationMs: number;
  retryAfter?: string;
  rateLimitRemaining?: string;
}

export interface LoadSummary {
  requests: number;
  ok: number;
  clientErrors: number;
  serverErrors: number;
  rateLimited: number;
  failures: number;
  throughputPerSecond: number;
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

// Nearest-rank percentile: the value at the p% position of the sorted
// samples. It needs no interpolation, so a small run is still explainable.
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  if (p <= 0) return Math.min(...values);
  if (p >= 100) return Math.max(...values);
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  const index = Math.min(Math.max(rank - 1, 0), sorted.length - 1);
  return sorted[index] as number;
}

export function summarizeLoad(
  samples: LoadSample[],
  elapsedMs: number,
): LoadSummary {
  const durations = samples.map((sample) => sample.durationMs);
  const total = durations.reduce((sum, value) => sum + value, 0);
  const count = (status: (code: number) => boolean) =>
    samples.filter((sample) => status(sample.statusCode)).length;

  return {
    requests: samples.length,
    ok: count((code) => code >= 200 && code < 300),
    clientErrors: count((code) => code >= 400 && code < 500 && code !== 429),
    serverErrors: count((code) => code >= 500),
    rateLimited: count((code) => code === 429),
    failures: count((code) => code === 0),
    throughputPerSecond:
      elapsedMs > 0 ? Number(((samples.length / elapsedMs) * 1000).toFixed(2)) : 0,
    minMs: durations.length ? Math.min(...durations) : 0,
    avgMs: durations.length ? Number((total / durations.length).toFixed(1)) : 0,
    p50Ms: percentile(durations, 50),
    p90Ms: percentile(durations, 90),
    p95Ms: percentile(durations, 95),
    p99Ms: percentile(durations, 99),
    maxMs: durations.length ? Math.max(...durations) : 0,
  };
}

export function formatLoadRow(label: string, summary: LoadSummary): string {
  const cells = [
    label,
    String(summary.requests),
    summary.throughputPerSecond.toFixed(2),
    String(summary.p50Ms),
    String(summary.p95Ms),
    String(summary.p99Ms),
    String(summary.maxMs),
    `${summary.rateLimited}`,
    `${summary.clientErrors + summary.serverErrors + summary.failures}`,
  ];
  return `| ${cells.join(' | ')} |`;
}

export const LOAD_TABLE_HEADER = [
  '| Shape | Concurrency | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | HTTP 429 | Other errors |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
].join('\n');

export function formatLoadTable(
  rows: { shape: string; concurrency: number; summary: LoadSummary }[],
): string {
  const body = rows.map(
    ({ shape, concurrency, summary }) =>
      formatLoadRow(shape, summary).replace(
        `| ${shape} |`,
        `| ${shape} | ${concurrency} |`,
      ),
  );
  return [LOAD_TABLE_HEADER, ...body].join('\n');
}

export interface LabelsMockServer {
  baseUrl: string;
  close: () => Promise<void>;
  requestCount: () => number;
}

// A local HTTP stand-in for the Project labels endpoints. It sends real HTTP
// over loopback, can add a fixed delay to imitate an application doing work,
// and can answer 429 with Retry-After so the harness proves its rate-limit
// handling without touching GitLab.
export async function startLabelsMockServer(options: {
  latencyMs?: number;
  rateLimitEvery?: number;
  retryAfterSeconds?: number;
} = {}): Promise<LabelsMockServer> {
  const latencyMs = options.latencyMs ?? 0;
  const rateLimitEvery = options.rateLimitEvery ?? 0;
  const retryAfterSeconds = options.retryAfterSeconds ?? 1;
  let requests = 0;

  const server = createServer((request, response) => {
    requests += 1;
    const body = JSON.stringify([
      {
        id: 1,
        name: 'load-label',
        color: '#FFAA00',
        description: 'Mock label for the load probe',
        priority: 0,
        archived: false,
      },
    ]);

    const send = () => {
      if (rateLimitEvery > 0 && requests % rateLimitEvery === 0) {
        response.writeHead(429, {
          'content-type': 'text/plain',
          'retry-after': String(retryAfterSeconds),
          'ratelimit-remaining': '0',
        });
        response.end('Retry later');
        return;
      }
      response.writeHead(200, {
        'content-type': 'application/json',
        'ratelimit-remaining': '1000',
      });
      response.end(body);
    };

    if (latencyMs > 0) {
      setTimeout(send, latencyMs);
    } else {
      send();
    }
  });

  await new Promise<void>((resolve) => server.listen(0, LOOPBACK_HOST, resolve));
  const address = server.address() as AddressInfo;

  return {
    baseUrl: `http://${LOOPBACK_HOST}:${address.port}/api/v4/`,
    requestCount: () => requests,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
