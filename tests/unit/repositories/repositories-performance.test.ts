import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  percentile,
  runRepositoryLoad,
  summarizeVariant,
} from '@scripts/performance/repositories-load.ts';
import { LOOPBACK_BASE_URL, LOOPBACK_HOST } from '@tests/support/loopback.ts';

describe('Repositories performance load runner', () => {
  it('UNIT_REPO_PERF_001: computes median and p95 latency percentiles accurately', () => {
    const samples = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(samples, 50)).toBe(50);
    expect(percentile(samples, 95)).toBe(100);
    expect(percentile([], 95)).toBe(0);

    const summary = summarizeVariant('tree-shallow', [
      {
        variant: 'tree-shallow',
        statusCode: 200,
        durationMs: 120,
        payloadBytes: 512,
        ok: true,
      },
      {
        variant: 'tree-shallow',
        statusCode: 200,
        durationMs: 180,
        payloadBytes: 512,
        ok: true,
      },
    ]);
    expect(summary.requests).toBe(2);
    expect(summary.failed).toBe(0);
    expect(summary.payloadBytes).toBe(512);
    expect(summary.minMs).toBe(120);
    expect(summary.maxMs).toBe(180);
  });

  it('UNIT_REPO_PERF_002: aborts immediately after the first HTTP 429 response', async () => {
    let received = 0;
    const server = createServer((_req, res) => {
      received += 1;
      res.writeHead(429, {
        'content-type': 'application/json',
        'retry-after': '30',
        'ratelimit-remaining': '0',
        'x-request-id': 'unit-429-id',
      });
      res.end(JSON.stringify({ message: '429 Too Many Requests' }));
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, LOOPBACK_HOST, resolve);
    });

    try {
      const { port } = server.address() as AddressInfo;
      const report = await runRepositoryLoad({
        profile: 'rate-limit-429',
        baseUrl: `${LOOPBACK_BASE_URL}:${port}/api/v4`,
        projectId: '42',
        ref: 'main',
        readmeBlobSha: '0'.repeat(40),
        token: '',
        ratePerSec: 2,
        durationSec: 4,
      });

      expect(received).toBe(1);
      expect(report.totalRequests).toBe(1);
      expect(report.rateLimitedCount).toBe(1);
      expect(report.abortedByRateLimit).toBe(true);
      expect(report.thresholdsPassed).toBe(false);
      expect(report.rateLimitDetails?.retryAfter).toBe('30');
      expect(report.rateLimitDetails?.requestId).toBe('unit-429-id');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
