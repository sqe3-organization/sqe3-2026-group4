import { describe, expect, it } from 'vitest';
import {
  formatLoadTable,
  percentile,
  startLabelsMockServer,
  summarizeLoad,
  type LoadSample,
} from '@tests/support/labels-load.ts';

describe('Labels load helpers', () => {
  it('computes nearest-rank percentiles', () => {
    const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 90)).toBe(90);
    expect(percentile(values, 95)).toBe(100);
    expect(percentile(values, 0)).toBe(10);
    expect(percentile(values, 100)).toBe(100);
    expect(percentile([], 95)).toBe(0);
  });

  it('separates success, client errors, rate limits and transport failures', () => {
    const samples: LoadSample[] = [
      { statusCode: 200, durationMs: 10 },
      { statusCode: 200, durationMs: 20 },
      { statusCode: 404, durationMs: 30 },
      { statusCode: 429, durationMs: 40, retryAfter: '2' },
      { statusCode: 500, durationMs: 50 },
      { statusCode: 0, durationMs: 5 },
    ];

    const summary = summarizeLoad(samples, 1000);

    expect(summary.requests).toBe(6);
    expect(summary.ok).toBe(2);
    expect(summary.clientErrors).toBe(1);
    expect(summary.rateLimited).toBe(1);
    expect(summary.serverErrors).toBe(1);
    expect(summary.failures).toBe(1);
    expect(summary.throughputPerSecond).toBe(6);
    expect(summary.p50Ms).toBe(20);
    expect(summary.maxMs).toBe(50);
  });

  it('renders a markdown table with one row per level', () => {
    const summary = summarizeLoad([{ statusCode: 200, durationMs: 12 }], 500);
    const table = formatLoadTable([
      { shape: 'list', concurrency: 1, summary },
      { shape: 'list', concurrency: 10, summary },
    ]);

    expect(table.split('\n')).toHaveLength(4);
    expect(table).toContain('| list | 1 | 1 |');
    expect(table).toContain('| list | 10 | 1 |');
  });
});

describe('Labels mock server', () => {
  it('answers 429 with Retry-After and keeps normal responses at 200', async () => {
    const server = await startLabelsMockServer({ rateLimitEvery: 2 });

    try {
      const url = `${server.baseUrl}projects/42/labels`;
      const first = await fetch(url);
      const second = await fetch(url);

      expect(first.status).toBe(200);
      expect(second.status).toBe(429);
      expect(second.headers.get('retry-after')).toBe('1');
      expect(second.headers.get('ratelimit-remaining')).toBe('0');
      expect(server.requestCount()).toBe(2);
    } finally {
      await server.close();
    }
  });
});
